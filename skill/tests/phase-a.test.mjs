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
  return spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
}

test('init plan status --json lease gate', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-phase-a-'));
  fs.mkdirSync(path.join(dir, '.git'));
  let r = run(dir, ['init']);
  assert.equal(r.status, 0, r.stderr);
  r = run(dir, ['plan', 'demo goal']);
  assert.equal(r.status, 0, r.stderr);
  r = run(dir, ['status', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.schemaVersion, 1);
  assert.ok(j.org.some((n) => n.role === 'L1_pm'));
  assert.ok(j.org.some((n) => n.title === '选型'));
  r = run(dir, ['lease-acquire', '--owner', 'ws-select', '--paths', 'src/a', '--reason', 't']);
  assert.equal(r.status, 0, r.stderr);
  r = run(dir, ['lease-acquire', '--owner', 'other', '--paths', 'src/a']);
  assert.notEqual(r.status, 0);
  r = run(dir, ['integrate-enqueue', '--node', 'ws-select', '--gate', 'node -e "process.exit(0)"']);
  assert.equal(r.status, 0, r.stderr);
  r = run(dir, ['integrate-run']);
  assert.equal(r.status, 0, r.stderr);
  const item = JSON.parse(r.stdout);
  assert.equal(item.state, 'accepted');
});
