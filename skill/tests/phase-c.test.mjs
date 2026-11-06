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

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-phase-c-'));
  fs.mkdirSync(path.join(dir, '.git'));
  // mimic pintu layout (no product code)
  for (const p of [
    'Host/vision', 'Host/puzzle_device', 'Host/GantryControl', 'Host/docs', 'tools',
  ]) {
    fs.mkdirSync(path.join(dir, p), { recursive: true });
  }
  return dir;
}

test('takeover pintu: L1+4 L2 + sessions.json', () => {
  const dir = fixture();
  assert.equal(run(dir, ['init']).status, 0);
  let r = run(dir, ['plan', '--mode', 'takeover', '--template', 'pintu']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const board = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'board.json'), 'utf8'));
  const titles = board.nodes.map((n) => n.title);
  assert.ok(titles.includes('决策者'));
  for (const t of ['视觉识别', '拼图求解', '龙门架执行拼图', '打分与学习']) {
    assert.ok(titles.includes(t), `missing ${t}`);
  }
  assert.equal(board.nodes.filter((n) => n.role === 'L2_workstream').length, 4);
  const sess = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'sessions.json'), 'utf8'));
  assert.ok(sess.sessions.some((s) => s.label === '视觉识别'));
  assert.ok(fs.existsSync(path.join(dir, '.team', 'OWNERSHIP.json')));

  r = run(dir, ['takeover', 'pintu', '--goal', 'optimize']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
});

test('takeover studyflow: L1+5 L2 (web/server/android/connectors/deploy)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-phase-c-sf-'));
  fs.mkdirSync(path.join(dir, '.git'));
  for (const p of ['src', 'server', 'android', 'chaoxing-connector', 'school-connector', 'deploy']) {
    fs.mkdirSync(path.join(dir, p), { recursive: true });
  }
  assert.equal(run(dir, ['init']).status, 0);
  const r = run(dir, ['plan', '--mode', 'takeover', '--template', 'studyflow']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const board = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'board.json'), 'utf8'));
  const titles = board.nodes.map((n) => n.title);
  assert.ok(titles.includes('决策者'));
  for (const t of ['网页前端', '服务与同步', '安卓小组件', '教务与学习通连接器', '部署与发布']) {
    assert.ok(titles.includes(t), `missing ${t}`);
  }
  assert.equal(board.nodes.filter((n) => n.role === 'L2_workstream').length, 5);
  const sess = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'sessions.json'), 'utf8'));
  assert.ok(sess.sessions.some((s) => s.label === '网页前端'));
  const ws = board.nodes.find((n) => n.id === 'ws-server');
  assert.deepEqual(ws.writeSet, ['server/**', 'start.mjs']);
  assert.equal(run(dir, ['takeover', 'studyflow', '--goal', 'optimize']).status, 0);
});

test('lease: overlapping write-sets conflict; disjoint parallel ok', () => {
  const dir = fixture();
  assert.equal(run(dir, ['init']).status, 0);
  assert.equal(run(dir, ['takeover', 'pintu']).status, 0);
  assert.equal(run(dir, ['confirm']).status, 0);

  // parallel disjoint: vision vs gantry
  let r = run(dir, ['claim', '--node', 'ws-vision', '--paths', 'Host/vision/**']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  r = run(dir, ['claim', '--node', 'ws-gantry', '--paths', 'Host/GantryControl/**']);
  assert.equal(r.status, 0, r.stderr + r.stdout);

  // overlap: second vision-like path against same tree
  r = run(dir, ['claim', '--node', 'ws-solver', '--paths', 'Host/vision/foo.js']);
  assert.notEqual(r.status, 0, 'expected lease conflict');
  assert.ok((r.stderr + r.stdout).toLowerCase().includes('conflict') || r.status === 3);

  r = run(dir, ['status', '--json']);
  assert.equal(r.status, 0);
  const j = JSON.parse(r.stdout);
  assert.equal(j.org.filter((n) => n.role === 'L2_workstream').length, 4);
  assert.ok(j.leases.length >= 2);
  assert.deepEqual(j.engagements, []);
});
