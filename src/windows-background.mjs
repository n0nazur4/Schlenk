/**
 * Cross-platform headless worker supervisor & watchdog.
 *
 * Responsibilities:
 * 1. Hidden console execution on Windows (`CREATE_NO_WINDOW` via piped stdio + `.cmd`/`.bat` quoting).
 * 2. Verbatim log writing (`<worker>.<host>.log`) while tapping stdout/stderr lines in memory
 *    to update `.team/runs/live-workers.json` with real-time phase, action, PID, and token usage.
 * 3. Zombie-ticket watchdog: if the worker process exits while its Ticket is still `assigned`
 *    or `working` (crashed, hit 403/quota error, or forgot to call `ticket report`), automatically
 *    synthesizes a fallback `blocked` / `failed` report so tickets never hang forever.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { parseWorkerStreamLine, updateLiveWorker } from './live-stream.mjs';
import { loadTickets, reportTicket } from './router.mjs';
import { isQuotaError } from './host-router.mjs';
import { clipOneLine } from './writeback.mjs';
import { updateLedger } from './handoff-ledger.mjs';
import { recordHostFailure } from './circuit-breaker.mjs';
import { recordTelemetry } from './telemetry.mjs';

function findCommand(command) {
  const extensions = path.extname(command).match(/^\.(com|exe|bat|cmd)[. ]*$/iu)
    ? ['']
    : (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
  const folders = path.parse(command).dir
    ? [process.cwd()]
    : [process.cwd(), ...(process.env.Path || '').split(';')];
  for (const folder of folders) {
    for (const extension of extensions) {
      const candidate = path.resolve(folder.replace(/^"|"$/gu, ''), command + extension);
      if (fs.statSync(candidate, { throwIfNoEntry: false })?.isFile()) return candidate;
    }
  }
  throw new Error('找不到宿主命令：' + command);
}

function quoteBatchArg(arg) {
  if (/[\0\r\n]/u.test(arg)) throw new Error('批处理命令的参数不能包含换行或空字节');
  return '"' + arg
    .replace(/(\\*)"/gu, '$1$1""')
    .replace(/(\\+)$/u, '$1$1')
    .replace(/%/gu, '%%cd:~,%') + '"';
}

function commandFor([command, ...args]) {
  if (process.platform !== 'win32') {
    return { file: command, args };
  }
  const file = findCommand(command);
  if (!/\.(?:bat|cmd)[. ]*$/iu.test(file)) return { file, args };
  if (/["^%\r\n]/u.test(file)) throw new Error('不支持包含特殊字符的批处理路径：' + file);

  const commandLine = '""' + file + '"' + args.map((arg) => ' ' + quoteBatchArg(arg)).join('') + '"';
  return {
    file: path.join(process.env.SystemRoot, 'System32', 'cmd.exe'),
    args: ['/d', '/e:on', '/v:off', '/s', '/c', commandLine],
    windowsVerbatimArguments: true,
  };
}

function synthesizeWatchdogReport({ td, ticketId, host, code, tailText, lastError }) {
  if (!td || !ticketId) return;
  try {
    if (!fs.existsSync(path.join(td, 'tickets.json'))) return;
    const store = loadTickets(td);
    const ticket = (store.tickets || []).find((t) => t.id === ticketId);
    if (!ticket) return;
    // Worker already reported a terminal / review state — respect it!
    if (!['open', 'assigned', 'working'].includes(ticket.status)) return;

    const combined = `${lastError || ''}\n${tailText || ''}`;
    if (isQuotaError(combined)) {
      if (host) {
        recordHostFailure(td, host, { reason: clipOneLine(lastError || 'watchdog 429/403', 160) });
        recordTelemetry(td, { event: 'cooldown_open', host, ticketId, reason: 'watchdog-quota' });
      }
      reportTicket(td, {
        ticketId,
        kind: 'blocked',
        conclusion: clipOneLine(`看门狗：宿主 ${host || '?'} 额度或鉴权异常退出 (403/rate-limit)`),
        gap: clipOneLine(lastError || `exit=${code ?? 1}`),
      });
      return;
    }
    if (code && code !== 0) {
      reportTicket(td, {
        ticketId,
        kind: 'failed',
        conclusion: clipOneLine(`看门狗：Worker 进程异常退出 (exit=${code}) 且未回写`),
        gap: clipOneLine(lastError || '请检查运行日志或重试/改派'),
      });
      return;
    }
    reportTicket(td, {
      ticketId,
      kind: 'blocked',
      conclusion: '看门狗：Worker 进程已结束但未执行 ticket report 回写',
      gap: '请核查反应瓶工作树改动后验收或重启',
    });
  } catch {
    /* never crash supervisor exit path */
  }
}

function runWorker({ argv, promptFile, log, td = '', ticketId = '', workerId = '', host = '' }) {
  fs.mkdirSync(path.dirname(log), { recursive: true });
  const output = fs.createWriteStream(log, { flags: 'a' });
  const startedAt = Date.now();
  let child;
  let phase = 'starting';
  let lastAction = '启动宿主进程';
  let tokensUsed = null;
  let sessionId = '';
  let parentSessionId = '';
  const recentActions = [];
  let lastError = '';
  let recentTail = '';
  let lastFlushAt = 0;
  let lineBuf = '';

  function persistWorkerLedger() {
    if (!td || !ticketId) return;
    try {
      if (!fs.existsSync(path.join(td, 'tickets.json'))) return;
      updateLedger(td, ticketId, {
        ...(host ? { lastHost: host } : {}),
        ...(sessionId ? { lastSessionId: sessionId } : {}),
        ...(parentSessionId ? { lastParentSessionId: parentSessionId } : {}),
        recentActions,
        ...(lastError ? { failureReason: clipOneLine(lastError, 200) } : {}),
      });
    } catch { /* non-fatal */ }
  }

  function flushLive(extra = {}, force = false) {
    if (!td || !workerId) return;
    const now = Date.now();
    if (!force && now - lastFlushAt < 800) return;
    lastFlushAt = now;
    try {
      updateLiveWorker(td, workerId, {
        ticketId,
        host,
        log,
        supervisorPid: process.pid,
        childPid: child?.pid || null,
        state: 'running',
        phase,
        lastAction,
        tokensUsed,
        ...(sessionId ? { sessionId } : {}),
        ...(parentSessionId ? { parentSessionId } : {}),
        startedAt,
        heartbeatAt: now,
        ...extra,
      });
    } catch { /* non-fatal */ }
  }

  function tapChunk(chunk) {
    const str = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk || '');
    recentTail = (recentTail + str).slice(-4096);
    lineBuf += str;
    const parts = lineBuf.split(/\r?\n/);
    lineBuf = parts.pop() || '';
    let dirty = false;
    for (const line of parts) {
      const parsed = parseWorkerStreamLine(line);
      if (!parsed) continue;
      if (parsed.sessionId && parsed.sessionId !== sessionId) { sessionId = String(parsed.sessionId); dirty = true; }
      if (parsed.parentSessionId && parsed.parentSessionId !== parentSessionId) {
        parentSessionId = String(parsed.parentSessionId);
        dirty = true;
      }
      if (parsed.phase) { phase = parsed.phase; dirty = true; }
      if (parsed.action) {
        lastAction = parsed.action;
        if (recentActions.at(-1) !== parsed.action) {
          recentActions.push(parsed.action);
          if (recentActions.length > 8) recentActions.shift();
        }
        dirty = true;
      }
      if (parsed.tokensUsed != null) { tokensUsed = parsed.tokensUsed; dirty = true; }
      if (parsed.errorHint) lastError = parsed.errorHint;
    }
    if (dirty) flushLive();
  }

  function report(error) {
    lastError = error.message;
    output.write('[pm] ' + error.message + '\n');
    process.exitCode = 1;
  }

  try {
    const prompt = promptFile ? fs.readFileSync(promptFile) : null;
    const { file, args, windowsVerbatimArguments } = commandFor(argv);
    child = spawn(file, args, { windowsHide: true, windowsVerbatimArguments, stdio: 'pipe' });
    flushLive({ phase: 'running', lastAction: '已拉起宿主 CLI' }, true);

    child.stdout.on('data', (chunk) => {
      output.write(chunk);
      tapChunk(chunk);
    });
    child.stderr.on('data', (chunk) => {
      output.write(chunk);
      tapChunk(chunk);
    });
    child.stdin.on('error', (error) => {
      if (error.code !== 'EPIPE') report(error);
    });
    child.stdin.end(prompt);
    child.on('error', (err) => {
      report(err);
      persistWorkerLedger();
      flushLive({ state: 'exited', phase: 'failed', exitCode: 1, exitedAt: Date.now(), lastAction: clipOneLine(err.message, 100) }, true);
      synthesizeWatchdogReport({ td, ticketId, host, code: 1, tailText: recentTail, lastError });
    });
    child.on('close', (code) => {
      if (lineBuf) tapChunk('\n');
      if (code) process.exitCode = code;
      const exitCode = code ?? 0;
      persistWorkerLedger();
      flushLive({
        state: 'exited',
        phase: exitCode === 0 ? 'completed' : 'failed',
        exitCode,
        exitedAt: Date.now(),
      }, true);
      synthesizeWatchdogReport({ td, ticketId, host, code: exitCode, tailText: recentTail, lastError });
      output.end();
    });
  } catch (error) {
    report(error);
    persistWorkerLedger();
    flushLive({ state: 'exited', phase: 'failed', exitCode: 1, exitedAt: Date.now(), lastAction: clipOneLine(error.message, 100) }, true);
    synthesizeWatchdogReport({ td, ticketId, host, code: 1, tailText: recentTail, lastError });
    output.end();
  }
}

runWorker(JSON.parse(process.argv[2]));
