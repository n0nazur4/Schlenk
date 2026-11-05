/** team status --json schemaVersion 1 for ai-pet */
import fs from 'node:fs';
import path from 'node:path';
import { loadBoard } from './board.mjs';
import { loadLeases, pruneExpired } from './lease.mjs';
import { loadQueue } from './gate.mjs';

/** Board may use draft|pending_integrate; JSON contract is ready|in_progress|blocked|done|cancelled */
function mapOrgState(state) {
  if (state === 'draft') return 'ready';
  if (state === 'pending_integrate') return 'in_progress';
  if (['ready', 'in_progress', 'blocked', 'done', 'cancelled'].includes(state)) return state;
  return 'ready';
}

export function loadEngagements(teamDir) {
  const p = path.join(teamDir, 'engagements.json');
  if (!fs.existsSync(p)) return { version: 1, items: [] };
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

export function buildStatusJson(repoRoot, teamDir) {
  const board = loadBoard(teamDir);
  const leases = pruneExpired(loadLeases(teamDir));
  const queue = loadQueue(teamDir);
  const engagements = loadEngagements(teamDir);
  const charterPath = path.join(teamDir, 'CHARTER.md');
  let charter = { confirmed: false, title: '', goal: '' };
  if (fs.existsSync(path.join(teamDir, 'charter.json'))) {
    charter = JSON.parse(fs.readFileSync(path.join(teamDir, 'charter.json'), 'utf8'));
  } else if (fs.existsSync(charterPath)) {
    charter = { confirmed: false, title: path.basename(repoRoot), goal: '(see CHARTER.md)' };
  }
  const needsSponsor = board.nodes
    .filter((n) => n.state === 'blocked' && n.role === 'L1_pm')
    .map((n) => ({
      id: n.id,
      summary: n.blocker || 'blocked',
      from: n.title,
    }));
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    repo: { root: repoRoot, name: path.basename(repoRoot) },
    charter,
    org: board.nodes.map((n) => ({
      id: n.id,
      parentId: n.parentId,
      title: n.title,
      role: n.role,
      state: mapOrgState(n.state),
      writeSet: n.writeSet || [],
      blocker: n.blocker,
      sessionLabel: n.sessionLabel || n.title,
    })),
    leases: leases.leases.map((l) => ({
      paths: l.paths,
      ownerId: l.ownerId,
      expiresAt: l.expiresAt,
      reason: l.reason,
    })),
    integrateQueue: queue.items.map((i) => ({
      nodeId: i.nodeId,
      state: i.state,
      gate: i.gate,
    })),
    engagements: (engagements.items || []).map((e) => ({
      id: e.id,
      title: e.title,
      host: e.host || '',
      writeSet: e.writeSet || [],
      state: e.state,
      handoffVia: e.handoffVia || 'ai-pet',
    })),
    needsSponsor,
  };
}
