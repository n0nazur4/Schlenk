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

test('team run --once claims and writes work hint', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-e-run-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'docs', 'x.md'), 'x\n');

  assert.equal(run(dir, ['init']).status, 0);
  assert.equal(run(dir, ['plan', 'e run']).status, 0);
  assert.equal(run(dir, ['confirm']).status, 0);
  assert.equal(
    run(dir, [
      'add', '--id', 'ex-1', '--title', '改 docs', '--role', 'L3_executor',
      '--parent', 'ws-select', '--write', 'docs/**',
    ]).status,
    0,
  );

  const r = run(dir, ['run', '--once', '--json']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const j = JSON.parse(r.stdout);
  assert.equal(j.ok, true);
  assert.ok(j.advanced >= 1);
  assert.ok(j.steps.some((s) => s.action === 'claim' && s.nodeId === 'ex-1'));
  assert.ok(fs.existsSync(path.join(dir, '.team', 'run', 'ex-1.md')));
  assert.ok(fs.existsSync(path.join(dir, '.team', 'run', 'current.json')));

  const board = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'board.json'), 'utf8'));
  assert.equal(board.nodes.find((n) => n.id === 'ex-1').state, 'in_progress');
});

test('team run --auto hook then submit to done', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-e-auto-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'docs', 'a.md'), 'todo\n');

  assert.equal(run(dir, ['init']).status, 0);
  assert.equal(run(dir, ['plan', 'e auto']).status, 0);
  assert.equal(run(dir, ['confirm']).status, 0);
  assert.equal(
    run(dir, [
      'add', '--id', 'ex-a', '--title', 'auto', '--role', 'L3_executor',
      '--parent', 'ws-select', '--write', 'docs/**',
    ]).status,
    0,
  );

  const hook = `node -e "require('fs').writeFileSync('docs/a.md','done\\n')"`;
  const r = run(dir, ['run', '--auto', '--hook', hook, '--gate', 'node -e "process.exit(0)"', '--json']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const j = JSON.parse(r.stdout);
  assert.equal(j.ok, true);
  assert.ok(j.steps.some((s) => s.submit?.state === 'accepted' || s.action === 'claim_work_submit'));
  const board = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'board.json'), 'utf8'));
  assert.equal(board.nodes.find((n) => n.id === 'ex-a').state, 'done');
  assert.match(fs.readFileSync(path.join(dir, 'docs', 'a.md'), 'utf8'), /done/);
});
