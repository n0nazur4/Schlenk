import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { vacuumLandedBranch } from './flasks.mjs';
import { loadTickets, reportTicket } from './router.mjs';
import { atomicWriteJson, readJsonSafe, withStoreLock } from './store-lock.mjs';

export function fanoutsPath(td) {
  return path.join(td, 'fanouts.json');
}

export function loadFanouts(td) {
  return readJsonSafe(fanoutsPath(td), () => ({ version: 1, nextSeq: 1, groups: [] }));
}

export function createFanoutGroup(td, { mode = 'shard', title = '', goal = '', entries = [] } = {}) {
  return withStoreLock(td, 'fanouts', () => {
    const store = loadFanouts(td);
    const id = `FO-${String(store.nextSeq++).padStart(3, '0')}`;
    const now = new Date().toISOString();
    const group = { id, mode, title, goal, status: 'open', winnerTicketId: null, entries, createdAt: now, updatedAt: now };
    store.groups.push(group);
    atomicWriteJson(fanoutsPath(td), store);
    return group;
  });
}

export function listFanoutGroups(td) {
  const { version, groups } = loadFanouts(td);
  return { version, groups };
}

export function getFanoutGroup(td, groupId) {
  return loadFanouts(td).groups.find(group => group.id === groupId) ?? null;
}

function badFanout(message) {
  const error = new Error(message);
  error.code = 'BAD_FANOUT';
  return error;
}

function vacuumLoser(repo, branch) {
  const result = vacuumLandedBranch(repo, branch);
  if (!result.branchDeleted && branch.startsWith('team/')) {
    const deletion = spawnSync('git', ['-C', repo, 'branch', '-D', '--', branch], { encoding: 'utf8', windowsHide: true });
    result.branchDeleted = deletion.status === 0;
    if (!result.branchDeleted) result.reason ||= deletion.error?.message || deletion.stderr?.trim() || 'branch deletion failed';
  }
  return result;
}

export function pickFanoutWinner(repo, td, { groupId, winnerTicketId, vacuumLosers = true } = {}) {
  const entries = withStoreLock(td, 'fanouts', () => {
    const store = loadFanouts(td);
    const group = store.groups.find(item => item.id === groupId);
    if (!group) throw badFanout(`找不到竞争组 ${groupId}`);
    if (!winnerTicketId || !group.entries.some(entry => entry.ticketId === winnerTicketId)) {
      throw badFanout(`工单 ${winnerTicketId} 不属于竞争组 ${groupId}`);
    }
    if (group.winnerTicketId && group.winnerTicketId !== winnerTicketId) {
      throw badFanout(`竞争组 ${groupId} 已选定优胜工单 ${group.winnerTicketId}`);
    }
    group.winnerTicketId = winnerTicketId;
    group.status = 'resolved';
    group.updatedAt = new Date().toISOString();
    atomicWriteJson(fanoutsPath(td), store);
    return group.entries;
  });

  const droppedTickets = [];
  const vacuumed = [];
  for (const entry of entries) {
    if (entry.ticketId === winnerTicketId) continue;
    withStoreLock(td, 'tickets', () => {
      const ticket = loadTickets(td).tickets.find(item => item.id === entry.ticketId);
      if (ticket?.status === 'ended') return;
      reportTicket(td, { ticketId: entry.ticketId, kind: 'dropped', conclusion: `Best-of-N/分片竞争已选定优胜工单 ${winnerTicketId}` });
      droppedTickets.push(entry.ticketId);
    });
    if (vacuumLosers && entry.branch) {
      vacuumed.push({ ticketId: entry.ticketId, branch: entry.branch, ...vacuumLoser(repo, entry.branch) });
    }
  }
  return { ok: true, groupId, winnerTicketId, droppedTickets, vacuumed };
}
