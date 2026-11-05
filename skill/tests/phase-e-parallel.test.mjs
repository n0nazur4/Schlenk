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

function git(cwd, args) {
  return spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true });
}

test('parallel arrange: disjoint ok, overlap skipped with lease proof', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-e-par-'));
  for (const p of ['mod-a', 'mod-b']) {
    fs.mkdirSync(path.join(dir, p), { recursive: true });
    fs.writeFileSync(path.join(dir, p, 'x.js'), '1\n');
  }
  git(dir, ['init']);
  git(dir, ['add', '-A']);
  git(dir, ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', 'i']);

  assert.equal(run(dir, ['init']).status, 0);
  assert.equal(run(dir, ['plan', 'par']).status, 0);
  assert.equal(run(dir, ['confirm']).status, 0);
  assert.equal(run(dir, ['add', '--id', 'ex-a', '--title', 'A', '--role', 'L3_executor', '--parent', 'ws-select', '--write', 'mod-a/**']).status, 0);
  assert.equal(run(dir, ['add', '--id', 'ex-b', '--title', 'B', '--role', 'L3_executor', '--parent', 'ws-req', '--write', 'mod-b/**']).status, 0);
  assert.equal(run(dir, ['add', '--id', 'ex-c', '--title', 'C', '--role', 'L3_executor', '--parent', 'ws-sched', '--write', 'mod-a/**']).status, 0);

  const base = path.join(dir, '_wt');
  const r = run(dir, ['parallel', 'arrange', '--base', base, '--nodes', 'ex-a,ex-b,ex-c']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const proof = JSON.parse(r.stdout);
  assert.ok(proof.arranged.some((a) => a.nodeId === 'ex-a'));
  assert.ok(proof.arranged.some((a) => a.nodeId === 'ex-b'));
  assert.ok(proof.skipped.some((s) => s.nodeId === 'ex-c' && s.reason === 'LEASE_CONFLICT'));
  assert.ok(fs.existsSync(path.join(dir, '.team', 'parallel', 'proof.json')));
  assert.ok(proof.activeLeases.length >= 2);
});
