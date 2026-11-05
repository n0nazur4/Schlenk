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

test('sessions.json + confirm + claim/submit', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-phase-b-'));
  fs.mkdirSync(path.join(dir, '.git'));

  assert.equal(run(dir, ['init']).status, 0);
  assert.equal(run(dir, ['plan', 'b goal']).status, 0);

  const sess = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'sessions.json'), 'utf8'));
  assert.equal(sess.version, 1);
  assert.ok(sess.sessions.some((s) => s.label === '决策者' && s.role === 'L1_pm'));
  assert.ok(sess.sessions.some((s) => s.label === '选型'));
  assert.ok(sess.sessions.every((s) => typeof s.promptHint === 'string' && s.promptHint.length > 0));

  assert.equal(run(dir, ['confirm']).status, 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, '.team', 'charter.json'), 'utf8')).confirmed, true);

  let r = run(dir, [
    'add', '--id', 'ex-1', '--title', '改 README', '--role', 'L3_executor',
    '--parent', 'ws-select', '--write', 'README.md',
  ]);
  assert.equal(r.status, 0, r.stderr + r.stdout);

  r = run(dir, ['claim', '--node', 'ex-1', '--paths', 'README.md']);
  assert.equal(r.status, 0, r.stderr + r.stdout);

  fs.writeFileSync(path.join(dir, 'README.md'), 'done\n');
  r = run(dir, ['submit', '--node', 'ex-1', '--gate', 'node -e "process.exit(0)"']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const item = JSON.parse(r.stdout);
  assert.equal(item.state, 'accepted');

  const j = JSON.parse(run(dir, ['status', '--json']).stdout);
  assert.equal(j.schemaVersion, 1);
  assert.equal(j.charter.confirmed, true);
  assert.equal(j.org.find((n) => n.id === 'ex-1').state, 'done');
});
