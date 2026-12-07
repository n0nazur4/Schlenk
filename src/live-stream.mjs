/**
 * Structured Worker Stream Tap & Live Heartbeat Store (`.team/runs/live-workers.json`).
 *
 * Parses JSONL / stream-json (Codex, Claude Code, Cursor, Gemini) as well as plain text
 * lines emitted by headless workers, maintaining a throttled real-time snapshot per worker
 * for `schlenk status` and `ToolPerch` without polling OS process tables.
 */
import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteJson, isProcessAlive, withStoreLock } from './store-lock.mjs';
import { clipOneLine } from './writeback.mjs';

export function liveWorkersPath(td) {
  return path.join(td, 'runs', 'live-workers.json');
}

export function loadLiveWorkers(td) {
  const p = liveWorkersPath(td);
  if (!fs.existsSync(p)) return { version: 1, workers: {}, updatedAt: null };
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return { version: 1, workers: {}, updatedAt: null };
  }
}

export function updateLiveWorker(td, workerId, patch) {
  if (!td || !workerId) return null;
  return withStoreLock(td, 'live-workers', () => {
    const store = loadLiveWorkers(td);
    const prev = store.workers[workerId] || {};
    const next = {
      ...prev,
      ...patch,
      workerId,
      heartbeatAt: patch.heartbeatAt || Date.now(),
    };
    store.workers[workerId] = next;
    store.updatedAt = new Date().toISOString();
    atomicWriteJson(liveWorkersPath(td), store);
    return next;
  });
}

/**
 * Inspect a single stdout/stderr line from a worker CLI and extract semantic
 * `{ phase, action, tokensUsed, errorHint }` if recognizable.
 */
export function parseWorkerStreamLine(rawLine) {
  const line = String(rawLine || '').trim();
  if (!line) return null;

  // 1. Structured JSONL / stream-json (Codex `exec --json`, Claude `--output-format stream-json`, ACP)
  if (line.startsWith('{') && line.endsWith('}')) {
    try {
      const evt = JSON.parse(line);
      // Token usage extraction across schemas
      let tokensUsed = null;
      const u = evt.usage || evt.message?.usage || evt.result?.usage;
      if (u) {
        const total = Number(u.total_tokens) || ((Number(u.input_tokens) || 0) + (Number(u.output_tokens) || 0));
        if (total > 0) tokensUsed = total;
      }

      // Codex JSONL events
      if (evt.type === 'item.started' || evt.type === 'item.completed') {
        const item = evt.item || {};
        if (item.type === 'command_execution' && item.command) {
          return { phase: 'running_cmd', action: clipOneLine(`运行 ${item.command}`, 100), tokensUsed };
        }
        if (item.type === 'file_change' || item.changes) {
          const first = Array.isArray(item.changes) ? item.changes[0]?.path : item.path;
          return { phase: 'editing', action: clipOneLine(`修改 ${first || '文件'}`, 100), tokensUsed };
        }
        if (item.type === 'reasoning' || item.type === 'agent_message') {
          const text = item.text || '';
          return { phase: 'thinking', action: text ? clipOneLine(text, 100) : '推理中', tokensUsed };
        }
      }

      // Claude stream-json tool_use blocks
      const content = evt.message?.content;
      if (Array.isArray(content)) {
        for (const block of content) {
          if (block?.type === 'tool_use' && block.name) {
            const target = block.input?.file_path || block.input?.path || block.input?.command || '';
            const phase = /bash|cmd|shell|exec/i.test(block.name) ? 'running_cmd' : (/edit|write|patch/i.test(block.name) ? 'editing' : 'thinking');
            return { phase, action: clipOneLine(`${block.name} ${target}`.trim(), 100), tokensUsed };
          }
        }
      }

      if (evt.error || evt.type === 'error') {
        const msg = typeof evt.error === 'string' ? evt.error : (evt.error?.message || evt.message || '');
        return { phase: 'error', action: clipOneLine(msg, 120), tokensUsed, errorHint: msg };
      }

      if (tokensUsed) return { phase: null, action: null, tokensUsed };
    } catch {
      /* fall through to plain text heuristics */
    }
  }

  // 2. Plain text heuristics
  const tokMatch = /tokens?\s*used[\s:]*([\d,]+)/i.exec(line);
  if (tokMatch) {
    return { phase: null, action: null, tokensUsed: Number(tokMatch[1].replace(/,/g, '')) };
  }
  if (/^(ZCode Built-in|Retry attempt|\[1;33m)/.test(line)) return null;

  let phase = null;
  if (/\b(apply_patch|editing|wrote|modified|create file)\b/i.test(line)) phase = 'editing';
  else if (/\b(running|npm test|node --test|git commit|pytest|cargo)\b/i.test(line)) phase = 'running_cmd';
  else if (/\b(error|exception|fatal|403|rate.?limit|quota|余额不足)\b/i.test(line)) phase = 'error';

  return {
    phase,
    action: clipOneLine(line, 110),
    tokensUsed: null,
    errorHint: phase === 'error' ? clipOneLine(line, 160) : null,
  };
}

/** Check whether a recorded live worker entry still has an active OS process. */
export function isLiveWorkerRunning(entry) {
  if (!entry || entry.state === 'exited') return false;
  if (entry.childPid && isProcessAlive(entry.childPid)) return true;
  if (entry.supervisorPid && isProcessAlive(entry.supervisorPid)) return true;
  return false;
}
