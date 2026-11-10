import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dshWorkspaceKey } from '../../src/spawn-hosts.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = path.join(root, 'skill', 'scripts', 'team.mjs');
const open = path.join(root, 'adapters', 'dsh', 'open-sessions.mjs');

function run(cwd, args) {
  return spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', windowsHide: true });
}

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-f-open-'));
  fs.mkdirSync(path.join(dir, '.git'));
  assert.equal(run(dir, ['init']).status, 0);
  assert.equal(run(dir, ['plan', 'phase f']).status, 0);
  assert.equal(run(dir, ['confirm']).status, 0);
  return dir;
}

test('dshWorkspaceKey encodes path like ~/.dsh/sessions', () => {
  if (process.platform === 'win32') {
    assert.equal(dshWorkspaceKey('D:\\01_Projects\\Active\\demo-repo'), '--D-01_Projects-Active-demo-repo--');
  } else {
    assert.equal(dshWorkspaceKey('/tmp/demo-repo'), '--tmp-demo-repo--');
  }
});

test('sessions open --dry-run materializes packs + registry (no spawn)', () => {
  const dir = fixture();
  const r = run(dir, ['sessions', 'open', '--dry-run', '--host', 'dsh']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const j = JSON.parse(r.stdout);
  assert.equal(j.ok, true);
  assert.equal(j.dryRun, true);
  assert.equal(j.spawn, false);
  assert.ok(j.count >= 1);
  assert.ok(fs.existsSync(path.join(dir, '.team', 'opened-sessions.json')));
  assert.ok(fs.existsSync(path.join(dir, '.team', 'dsh-open', 'pm.md')));
  assert.ok(fs.existsSync(path.join(dir, '.team', 'cursor-sessions', 'pm.code-workspace')));
  assert.ok(fs.existsSync(path.join(dir, '.team', 'open-sessions-proof.json')));

  const reg = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'opened-sessions.json'), 'utf8'));
  assert.equal(reg.workspaceKey, dshWorkspaceKey(dir));
  assert.ok(reg.sessions.some((s) => s.title === '决策者'));
  assert.ok(fs.existsSync(path.join(reg.sessions[0].dshSlot, 'title.txt')));
});

test('open-sessions.mjs --ids filters', () => {
  const dir = fixture();
  const r = spawnSync(
    process.execPath,
    [open, '--repo', dir, '--dry-run', '--ids', 'pm'],
    { encoding: 'utf8', windowsHide: true },
  );
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const j = JSON.parse(r.stdout);
  assert.equal(j.count, 1);
  assert.deepEqual(j.titles, ['决策者']);
});

test('team run --spawn --once attaches spawn proof (TEAM_OPEN_DRY=1 hermetic)', () => {
  const dir = fixture();
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  assert.equal(
    run(dir, [
      'add', '--id', 'ex-f', '--title', 'spawn-me', '--role', 'L3_executor',
      '--parent', 'ws-select', '--write', 'docs/**',
    ]).status,
    0,
  );

  const r = spawnSync(process.execPath, [cli, 'run', '--once', '--spawn', '--host', 'dsh', '--json'], {
    cwd: dir,
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, TEAM_OPEN_DRY: '1' },
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const j = JSON.parse(r.stdout);
  const claim = j.steps.find((s) => s.nodeId === 'ex-f' && (s.action === 'claim' || s.action === 'claim_work_submit'));
  assert.ok(claim, JSON.stringify(j.steps));
  assert.ok(claim.spawn?.ok);
  assert.equal(claim.spawn.spawn, false);
  assert.ok(fs.existsSync(path.join(dir, '.team', 'dsh-open', 'ex-f.md')));
  assert.match(fs.readFileSync(path.join(dir, '.team', 'dsh-open', 'ex-f.md'), 'utf8'), /spawn-me/);
});
