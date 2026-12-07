/**
 * Ticket id allocation: nextId must take max across tickets.json and legacy local/board.json.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTicket, loadTickets, saveTickets } from '../../src/router.mjs';

function tempTeam() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-router-nextid-'));
  const td = path.join(dir, '.team');
  fs.mkdirSync(td, { recursive: true });
  return td;
}

test('nextId skips legacy local/board.json task numbers (cross-store max)', () => {
  const td = tempTeam();
  saveTickets(td, {
    version: 1,
    tickets: [
      {
        id: 'T-002',
        title: 'existing',
        goal: '',
        mandate: 'sponsor-goal',
        nodeId: null,
        status: 'open',
        assignment: null,
        reports: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    updatedAt: null,
  });
  fs.mkdirSync(path.join(td, 'local'), { recursive: true });
  fs.writeFileSync(
    path.join(td, 'local', 'board.json'),
    JSON.stringify({ tasks: { 'T-137': { title: 'legacy' }, 'T-010': { title: 'old' } } }, null, 2),
  );

  const ticket = createTicket(td, { title: 'avoid collision' });
  assert.equal(ticket.id, 'T-138');
  const store = loadTickets(td);
  assert.ok(store.tickets.some((t) => t.id === 'T-138'));
});

test('nextId without local board uses max ticket number (not length)', () => {
  const td = tempTeam();
  const a = createTicket(td, { title: 'first' });
  assert.equal(a.id, 'T-001');
  const b = createTicket(td, { title: 'second' });
  assert.equal(b.id, 'T-002');
});

test('nextId ignores missing or invalid local/board.json', () => {
  const td = tempTeam();
  fs.mkdirSync(path.join(td, 'local'), { recursive: true });
  fs.writeFileSync(path.join(td, 'local', 'board.json'), '{not-json');
  const ticket = createTicket(td, { title: 'still works' });
  assert.equal(ticket.id, 'T-001');
});
