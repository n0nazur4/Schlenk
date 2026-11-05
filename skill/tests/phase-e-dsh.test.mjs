import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = path.join(root, 'skill', 'scripts', 'team.mjs');
const sync = path.join(root, 'adapters', 'dsh', 'sync-sessions.mjs');

function run(cwd, args) {
  return spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', windowsHide: true });
}

test('dsh sync-sessions export + sync (nativeApi false)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-e-dsh-'));
  fs.mkdirSync(path.join(dir, '.git'));
  assert.equal(run(dir, ['init']).status, 0);
  assert.equal(run(dir, ['plan', 'dsh sync']).status, 0);

  const outDir = path.join(dir, '_consumer');
  let r = spawnSync(process.execPath, [sync, 'export', '--repo', dir], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(fs.existsSync(path.join(dir, '.team', 'SESSIONS.md')));

  r = spawnSync(process.execPath, [sync, 'sync', '--repo', dir, '--out', outDir], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const j = JSON.parse(r.stdout);
  assert.equal(j.nativeApi, false);
  assert.ok(fs.existsSync(path.join(outDir, 'sessions.json')));
  assert.ok(fs.existsSync(path.join(outDir, 'open-hints.json')));
  const hints = JSON.parse(fs.readFileSync(path.join(outDir, 'open-hints.json'), 'utf8'));
  assert.equal(hints.nativeApi, false);
  assert.ok(hints.openHints.some((h) => h.title === '决策者'));
});
