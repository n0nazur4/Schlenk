import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = path.join(root, 'skill', 'scripts', 'team.mjs');

function run(cwd, args) {
  return spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', windowsHide: true });
}

test('init plan status --json lease gate run', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-phase-a-'));
  fs.mkdirSync(path.join(dir, '.git'));

  let r = run(dir, ['init']);
  assert.equal(r.status, 0, r.stderr + r.stdout);

  r = run(dir, ['plan', 'demo goal']);
  assert.equal(r.status, 0, r.stderr + r.stdout);

  r = run(dir, ['status', '--json']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const j = JSON.parse(r.stdout);
  assert.equal(j.schemaVersion, 1);
  assert.ok(j.generatedAt);
  assert.equal(j.repo.name, path.basename(dir));
  assert.equal(typeof j.charter.confirmed, 'boolean');
  assert.ok(Array.isArray(j.org));
  assert.ok(j.org.some((n) => n.role === 'L1_pm'));
  assert.ok(j.org.some((n) => n.title === '选型'));
  assert.ok(j.org.every((n) =>
    ['ready', 'in_progress', 'blocked', 'done', 'cancelled'].includes(n.state)));
  assert.ok(Array.isArray(j.leases));
  assert.ok(Array.isArray(j.integrateQueue));
  assert.ok(Array.isArray(j.engagements));
  assert.ok(Array.isArray(j.needsSponsor));

  r = run(dir, ['lease-acquire', '--owner', 'ws-select', '--paths', 'src/a', '--reason', 't']);
  assert.equal(r.status, 0, r.stderr + r.stdout);

  r = run(dir, ['lease-acquire', '--owner', 'other', '--paths', 'src/a']);
  assert.notEqual(r.status, 0);

  const gateOk = 'node -e "process.exit(0)"';
  r = run(dir, ['integrate-enqueue', '--node', 'ws-select', '--gate', gateOk]);
  assert.equal(r.status, 0, r.stderr + r.stdout);

  r = run(dir, ['integrate-run']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const item = JSON.parse(r.stdout);
  assert.equal(item.state, 'accepted', JSON.stringify(item));

  r = run(dir, ['run']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(r.stdout.includes('Phase A'));

  r = run(dir, ['status']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(r.stdout.includes('决策者') || r.stdout.includes('组织树'));
});

test('src modules: board lease engage schema', async () => {
  const { pathToFileURL } = await import('node:url');
  const { addNode, loadBoard, saveBoard } = await import(pathToFileURL(path.join(root, 'src', 'board.mjs')).href);
  const { acquire, loadLeases } = await import(pathToFileURL(path.join(root, 'src', 'lease.mjs')).href);
  const { ensureEngagements, addDraft, ENGAGE_STATES } = await import(
    pathToFileURL(path.join(root, 'src', 'engage-schema.mjs')).href
  );

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-src-'));
  const td = path.join(dir, '.team');
  fs.mkdirSync(td);
  const board = { version: 2, nodes: [] };
  addNode(board, { id: 'pm', title: '决策者', role: 'L1_pm', state: 'ready' });
  addNode(board, { id: 'ex', title: '执行', role: 'L3_executor', parentId: 'pm', writeSet: ['a.js'] });
  saveBoard(td, board);
  assert.equal(loadBoard(td).nodes.length, 2);

  acquire(td, { ownerId: 'ex', paths: ['a.js'], reason: 'w' });
  assert.equal(loadLeases(td).leases.length, 1);

  assert.ok(ENGAGE_STATES.includes('draft'));
  ensureEngagements(td);
  addDraft(td, { id: 'E-001', title: '外包', writeSet: ['x'], host: 'codex' });
});
