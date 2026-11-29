/**
 * Router one-shot dispatch: create Ticket → assign Worker → materialize named
 * session pack → best-effort host open / handoff takeover.
 *
 * Honest contract: Codex / ChatGPT / Zcode often cannot truly open a child
 * window — we always materialize PROMPT + write handoff, and return an explicit
 * "请新开 Worker 会话粘贴" next step when spawn is unavailable.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { addNode, loadBoard, saveBoard } from './board.mjs';
import { createTicket, assignTicket, reportTicket } from './router.mjs';
import { writeSessionsManifest } from './sessions-from-board.mjs';
import { materializeSessionPacks, openHosts } from './spawn-hosts.mjs';
import { loadCodex } from './codex-models.mjs';
import { CODEX_FORK_TURNS, DO_NOT_FORK_TRANSCRIPT, DO_NOT_READ_SKILL } from './exclusive-pack.mjs';
import { PM_WORKER_REL, PM_WORKER_TYPE, loadZcode, workerAgentExists } from './zcode-models.mjs';
import { takeoverLine } from '../adapters/aipet/handoff.mjs';

const PASTE_HOSTS = new Set(['codex', 'chatgpt', 'zcode', 'generic', 'claude']);

function nowIso() {
  return new Date().toISOString();
}

function sanitizeId(name) {
  return String(name || 'worker')
    .replace(/[<>:"/\\|?*\x00-\x1f\s]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'worker';
}

function needWorkerModel(hint, extra) {
  const err = new Error(`还没选执行模型。先 team decide set ${hint}，再派工。${extra}`);
  err.code = 'NEED_WORKER_MODEL';
  throw err;
}

function requireExecutionModel(repo, td, host) {
  if (host === 'codex') {
    const slot = loadCodex(td)?.worker;
    if (!slot?.model) {
      needWorkerModel(
        '--codex-worker <model>',
        '不要省略 model，不要用父会话模型。',
      );
    }
    return slot;
  }
  if (host === 'zcode') {
    const slot = loadZcode(td)?.worker;
    if (!slot?.model || !workerAgentExists(repo)) {
      needWorkerModel(
        '--zcode-worker <model>',
        '不要退回 general-purpose，不要继承父会话模型。',
      );
    }
    return slot;
  }
  return null;
}

function workerPromptHint({ ticketId, title, goal, sessionLabel }) {
  return [
    `你是命名 Worker 会话「${sessionLabel}」（非 Router）。`,
    `已分派 Ticket ${ticketId}：${title}`,
    goal ? `目标/验收：${goal}` : '',
    '第一步：team status --json；只在租约路径内改文件并 report。',
    '不要 push，不要合 main。提交信息由管理员收口。',
    `回写只许一行：team ticket report --id ${ticketId} --kind progress|ready --conclusion "结论" --gap "缺口" --deliverable 路径`,
    '禁止把实现过程、长日志、代码 diff 回写给 Router。禁止直聊赞助人。',
    '做完 report --kind ready。越界或加需求用 team decide request，不要 --attention 问赞助人。',
    DO_NOT_READ_SKILL,
    DO_NOT_FORK_TRANSCRIPT,
  ]
    .filter(Boolean)
    .join('\n');
}

function writeTicketHandoff({ repo, host, ticket, workerId, sessionLabel, promptFile }) {
  const home = process.env.HOME || process.env.USERPROFILE || os.homedir();
  const latest = path.join(home, '.handoff', 'latest.txt');
  const cache = path.join(home, '.handoff', 'cache');
  fs.mkdirSync(cache, { recursive: true });
  fs.mkdirSync(path.dirname(latest), { recursive: true });

  const takeover = takeoverLine(host, sessionLabel);
  const meta = {
    host: host || 'generic',
    kind: 'ticket-dispatch',
    ticketId: ticket.id,
    workerId,
    sessionLabel,
    promptPath: String(promptFile).replace(/\\/g, '/'),
    takeover,
  };
  const body = [
    `# HANDOFF — Worker ${sessionLabel}`,
    `<!-- ai-pet-project:${JSON.stringify({ root: path.resolve(repo) })} -->`,
    `<!-- ai-pet-handoff:${JSON.stringify(meta)} -->`,
    '',
    `> project-team-pm ticket dispatch · host=${meta.host} · ticket=${ticket.id}`,
    '',
    '## Takeover',
    '',
    '```',
    takeover,
    '```',
    '',
    `## 请新开 Worker 会话粘贴`,
    '',
    `在宿主里**新开**名为「${sessionLabel}」的 Worker 会话（不要在 Router/$pm 会话里继续实现），`,
    `打开并粘贴：\`${meta.promptPath}\``,
    '',
    `Ticket：${ticket.id} — ${ticket.title}`,
    ticket.goal ? `Goal：${ticket.goal}` : '',
    '',
    'Router 只盯 status / ask-sponsor；实现由本 Worker 完成。',
    '',
  ]
    .filter((line, i, arr) => !(line === '' && arr[i - 1] === ''))
    .join('\n');

  const target = path.join(cache, `HANDOFF-TICKET-${sanitizeId(ticket.id)}.md`);
  fs.writeFileSync(target, body.replace(/\n{3,}/g, '\n\n'), 'utf8');
  fs.appendFileSync(latest, `${target}\n`, 'utf8');

  const local = path.join(repo, '.team', 'handoff', `TICKET-${sanitizeId(ticket.id)}.md`);
  fs.mkdirSync(path.dirname(local), { recursive: true });
  fs.writeFileSync(local, body.replace(/\n{3,}/g, '\n\n'), 'utf8');

  return { handoffFile: target, localHandoff: local, latestPath: latest, meta, takeover };
}

/**
 * @param {string} repo
 * @param {string} td .team dir
 * @param {{
 *   title: string,
 *   goal?: string,
 *   worker?: string,
 *   session?: string,
 *   host?: string,
 *   parent?: string,
 *   paths?: string[],
 *   ticketId?: string,
 *   dryRun?: boolean,
 *   spawn?: boolean,
 * }} opts
 */
export function dispatchTicket(repo, td, opts = {}) {
  const title = (opts.title || '').trim();
  if (!title) {
    const err = new Error('ticket dispatch requires --title');
    err.code = 'BAD_TICKET';
    throw err;
  }

  const sessionLabel = (opts.session || title).trim();
  const workerId = sanitizeId(opts.worker || `w-${sessionLabel}`);
  const host = String(opts.host || 'generic').toLowerCase();
  const execution = requireExecutionModel(repo, td, host);
  const parentId = opts.parent || 'pm';
  const paths = Array.isArray(opts.paths) ? opts.paths.filter(Boolean) : [];
  const envDry = process.env.TEAM_OPEN_DRY === '1';
  const dryRun = Boolean(opts.dryRun) || envDry;
  const doSpawn = dryRun ? false : opts.spawn !== false;

  const ticket = createTicket(td, {
    title,
    goal: opts.goal || '',
    id: opts.ticketId,
    mandate: 'router-dispatch',
  });

  const board = loadBoard(td);
  let node = board.nodes.find((n) => n.id === workerId);
  if (!node) {
    if (!board.nodes.some((n) => n.id === parentId)) {
      const err = new Error(`missing parent session node: ${parentId} (run team init/plan first)`);
      err.code = 'BAD_DISPATCH';
      throw err;
    }
    node = addNode(board, {
      id: workerId,
      title: sessionLabel,
      role: 'L3_executor',
      parentId,
      writeSet: paths,
      state: 'ready',
    });
    node.sessionLabel = sessionLabel;
    saveBoard(td, board);
  } else {
    node.sessionLabel = sessionLabel;
    node.title = sessionLabel;
    if (paths.length) node.writeSet = [...paths];
    node.state = node.state === 'draft' ? 'ready' : node.state;
    saveBoard(td, board);
  }

  writeSessionsManifest(td);

  const assigned = assignTicket(td, {
    ticketId: ticket.id,
    workerId,
    sessionLabel,
  });

  const promptHint = workerPromptHint({
    ticketId: ticket.id,
    title: ticket.title,
    goal: ticket.goal,
    sessionLabel,
  });

  const registry = materializeSessionPacks(
    repo,
    [
      {
        id: workerId,
        label: sessionLabel,
        role: 'L3_executor',
        promptHint,
      },
    ],
    {
      host,
      promptExtra: [
        '## Router 派工（只读）',
        '',
        `- Ticket: ${ticket.id}`,
        `- Worker: ${workerId}`,
        `- Host: ${host}`,
        `- 派工时间: ${nowIso()}`,
        '',
        '本文件是 Worker 工作包。Router/$pm 会话禁止亲自执行本 Ticket。',
      ].join('\n'),
    },
  );

  const pack = registry.sessions[0];
  const promptFile = pack?.promptFile || path.join(repo, '.team', 'dsh-open', `${workerId}.md`);

  reportTicket(td, {
    ticketId: ticket.id,
    kind: 'note',
    summary: `Router dispatched Worker「${sessionLabel}」(${workerId}); prompt=${promptFile}`,
  });

  let launch = null;
  const canNativeOpen = host === 'cursor' || host === 'dsh' || host === 'both';
  if (doSpawn && canNativeOpen) {
    launch = openHosts(repo, registry, {
      host: host === 'both' ? 'both' : host,
      spawn: true,
    });
  } else {
    launch = {
      skipped: true,
      reason: dryRun
        ? 'dry-run / TEAM_OPEN_DRY'
        : PASTE_HOSTS.has(host) || !canNativeOpen
          ? 'host_cannot_open_window'
          : 'spawn_disabled',
      host,
    };
  }

  const handoff = writeTicketHandoff({
    repo,
    host,
    ticket: assigned,
    workerId,
    sessionLabel,
    promptFile,
  });

  const needsPaste =
    PASTE_HOSTS.has(host) ||
    launch?.skipped ||
    launch?.launches?.skipped ||
    !canNativeOpen;

  let humanNext = needsPaste
    ? `请新开名为「${sessionLabel}」的 Worker 会话，粘贴 PROMPT：${promptFile}（takeover: ${handoff.takeover}）。Router/$pm 本会话禁止继续实现，只盯 team status / ticket ask-sponsor。`
    : `已尝试拉起宿主窗口「${sessionLabel}」。Router/$pm 本会话禁止继续实现，只盯 team status / ticket ask-sponsor。`;

  const usePmWorker = host === 'zcode';
  if (usePmWorker) {
    humanNext += ` Agent 的 subagent_type 用 ${PM_WORKER_TYPE}，prompt 仍是该短包，不要 forkAssistant。`;
  }
  let codexSpawn = null;
  if (host === 'codex') {
    const effort = execution.reasoning_effort ? `、reasoning_effort ${execution.reasoning_effort}` : '';
    humanNext += ` spawn 必须带 fork_turns "${CODEX_FORK_TURNS}"、model ${execution.model}${effort}、message 该短包。禁止省略 model，禁止用父会话模型。`;
    codexSpawn = {
      fork_turns: CODEX_FORK_TURNS,
      model: execution.model,
      message: 'short-pack',
    };
    if (execution.reasoning_effort) codexSpawn.reasoning_effort = execution.reasoning_effort;
  }

  const proof = {
    ok: true,
    action: 'ticket.dispatch',
    role: 'router',
    routerMustNotImplement: true,
    ticket: assigned,
    worker: {
      id: workerId,
      sessionLabel,
      nodeId: workerId,
      promptFile,
      dshSlot: pack?.dshSlot || null,
      cursorWorkspace: pack?.cursorWorkspace || null,
      ...(usePmWorker ? { subagentType: PM_WORKER_TYPE, agentFile: PM_WORKER_REL } : {}),
    },
    ...(usePmWorker
      ? {
          zcode: {
            subagentType: PM_WORKER_TYPE,
            prompt: 'short-pack',
            forkAssistant: false,
          },
        }
      : {}),
    ...(codexSpawn ? { codex: codexSpawn } : {}),
    host,
    dryRun,
    spawn: doSpawn && canNativeOpen,
    launch,
    handoff,
    humanNext,
    routerDuty: [
      'team status --json',
      '回复不要粘贴整份 status JSON；看 .team/sponsor-handoff.json 的 seq 与 .team/handoff/SPONSOR-*.md',
      'team ticket ask-sponsor',
      '禁止亲自写业务文件 / 开仿真 / 逛淘宝采购落地',
    ],
  };

  fs.writeFileSync(
    path.join(td, 'dispatch-proof.json'),
    JSON.stringify(proof, null, 2) + '\n',
    'utf8',
  );
  return proof;
}
