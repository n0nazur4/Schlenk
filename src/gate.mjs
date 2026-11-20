/** Integrate queue + gate hook */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const DEFAULT_GATE = 'node -e "process.exit(0)"';

export function queuePath(teamDir) {
  return path.join(teamDir, 'integrate-queue.json');
}

export function loadQueue(teamDir) {
  const p = queuePath(teamDir);
  if (!fs.existsSync(p)) return { version: 1, items: [] };
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

export function saveQueue(teamDir, q) {
  fs.mkdirSync(teamDir, { recursive: true });
  fs.writeFileSync(queuePath(teamDir), JSON.stringify(q, null, 2) + '\n');
}

export function enqueue(teamDir, nodeId, gateCmd = DEFAULT_GATE) {
  const q = loadQueue(teamDir);
  if (q.items.some((i) => i.state === 'running')) {
    const err = new Error('integrate queue busy');
    err.code = 'QUEUE_BUSY';
    throw err;
  }
  const item = {
    nodeId,
    state: 'pending',
    gate: gateCmd,
    enqueuedAt: new Date().toISOString(),
  };
  q.items.push(item);
  saveQueue(teamDir, q);
  return item;
}

/** Run head of queue: gateCmd in repoRoot; on success mark accepted */
export function runHead(teamDir, repoRoot) {
  const q = loadQueue(teamDir);
  const item = q.items.find((i) => i.state === 'pending');
  if (!item) return null;
  item.state = 'running';
  saveQueue(teamDir, q);
  const r = spawnSync(item.gate, { shell: true, cwd: repoRoot, encoding: 'utf8' });
  if (r.status !== 0) {
    item.state = 'failed';
    item.error = (r.stderr || r.stdout || '').slice(0, 500);
    saveQueue(teamDir, q);
    return item;
  }
  item.state = 'accepted';
  item.finishedAt = new Date().toISOString();
  saveQueue(teamDir, q);
  return item;
}

/** Run one gate now. Refuses while an older pending or running item is in the queue. */
export function runGate(teamDir, repoRoot, nodeId, gateCmd = DEFAULT_GATE) {
  const q = loadQueue(teamDir);
  if (q.items.some((i) => i.state === 'running' || i.state === 'pending')) {
    const err = new Error('integrate queue busy');
    err.code = 'QUEUE_BUSY';
    throw err;
  }
  enqueue(teamDir, nodeId, gateCmd);
  return runHead(teamDir, repoRoot);
}
