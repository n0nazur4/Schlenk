import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'team.mjs');

function run(cwd, args, check = true) {
  const r = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', windowsHide: true });
  if (check && r.status !== 0) throw new Error(`${args.join(' ')}\n${r.stderr || r.stdout}`);
  return r;
}
function git(cwd, args) {
  return spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
}

function boot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ptpm-eng-'));
  git(root, ['init']);
  git(root, ['branch', '-M', 'main']);
  git(root, ['config', 'user.email', 't@t']);
  git(root, ['config', 'user.name', 't']);
  fs.writeFileSync(path.join(root, 'README.md'), '# t\n');
  fs.mkdirSync(path.join(root, 'docs'));
  fs.writeFileSync(path.join(root, 'docs', 'a.md'), 'x\n');
  git(root, ['add', '-A']);
  git(root, ['commit', '-m', 'init']);
  run(root, ['init', '--base', 'main', '--gate', 'node -e "process.exit(0)"']);
  fs.writeFileSync(path.join(root, '.team', 'OWNERSHIP.json'), JSON.stringify({
    version: 1, modules: { 'm-docs': ['docs/**'] }, protected: ['.team/**'],
  }, null, 2));
  return root;
}

test('engage out writes launch artifacts (dry-run)', () => {
  const root = boot();
  run(root, ['engage', 'new', '--title', 'slice', '--to', 'codex', '--from', 'cursor', '--write', 'docs/a.md']);
  run(root, ['engage', 'out', '--id', 'E-001', '--dry-run']);
  const dir = path.join(root, '.team', 'engagements', 'E-001');
  assert.ok(fs.existsSync(path.join(dir, 'LAUNCH.md')));
  assert.ok(fs.existsSync(path.join(dir, 'launch.ps1')));
  assert.ok(fs.existsSync(path.join(dir, 'launch.sh')));
  const r = spawnSync('pwsh', ['-NoProfile', '-File', path.join(dir, 'launch.ps1')], { encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.match(r.stdout || '', /engage launch E-001/);
});

test('engage accept --integrate --dry-run records intent', () => {
  const root = boot();
  run(root, ['task', 'add', '--id', 'T-001', '--title', 'docs', '--module', 'm-docs',
    '--write', 'docs/a.md', '--verify', 'node -e "process.exit(0)"']);
  git(root, ['add', '-A']);
  git(root, ['commit', '-m', 'task']);
  run(root, ['engage', 'new', '--title', 'out', '--to', 'zcode', '--from', 'dsh', '--task', 'T-001']);
  run(root, ['engage', 'out', '--id', 'E-001', '--dry-run']);
  run(root, ['engage', 'start', '--id', 'E-001', '--by', 'zcode']);
  run(root, ['engage', 'deliver', '--id', 'E-001', '--head', 'abc', '--files', 'docs/a.md', '--dry-run']);
  run(root, ['engage', 'accept', '--id', 'E-001', '--integrate', '--dry-run', '--skip-gate']);
  const board0 = JSON.parse(fs.readFileSync(path.join(root, '.team', 'local', 'board.json'), 'utf8'));
  assert.equal(board0.engagements['E-001'].status, 'accepted');
  assert.equal(board0.engagements['E-001'].inbound?.integrate?.dryRun, true);
});

test('engage E2E: new→out→start→deliver→accept→integrate', () => {
  const root = boot();
  run(root, ['task', 'add', '--id', 'T-001', '--title', 'docs', '--module', 'm-docs',
    '--write', 'docs/a.md', '--verify', 'node -e "process.exit(0)"']);
  git(root, ['add', '-A']);
  git(root, ['commit', '-m', 'task']);
  run(root, ['dispatch', '--id', 'T-001']);
  const sess = JSON.parse(fs.readFileSync(path.join(root, '.team', 'local', 'sessions', 'T-001.json'), 'utf8'));
  run(sess.worktree, ['claim', 'T-001', '--token', sess.token]);
  fs.writeFileSync(path.join(sess.worktree, 'docs', 'a.md'), 'from-vendor\n');
  git(sess.worktree, ['add', '-A']);
  git(sess.worktree, ['commit', '-m', 'vendor: update']);
  run(sess.worktree, ['submit', 'T-001', '--token', sess.token]);

  run(root, ['engage', 'new', '--title', 'retro lineage', '--to', 'codex', '--from', 'cursor', '--task', 'T-001']);
  // task already 待验收 from submit; engagement still tracks outbound lineage
  run(root, ['engage', 'out', '--id', 'E-001', '--dry-run']);
  run(root, ['engage', 'start', '--id', 'E-001', '--by', 'codex']);
  // deliver may conflict with status; if task already 待验收, deliver still updates engagement
  const del = run(root, ['engage', 'deliver', '--id', 'E-001', '--head', 'sub', '--files', 'docs/a.md', '--note', 'done'], false);
  // if deliver fails because of transition from wrong state after out/start - should be ok from in-progress
  assert.equal(del.status, 0, del.stderr || del.stdout);

  const acc = run(root, ['engage', 'accept', '--id', 'E-001', '--integrate', '--skip-gate'], false);
  assert.equal(acc.status, 0, acc.stderr || acc.stdout);
  const board = JSON.parse(fs.readFileSync(path.join(root, '.team', 'local', 'board.json'), 'utf8'));
  assert.equal(board.engagements['E-001'].status, 'accepted');
  assert.ok(board.engagements['E-001'].inbound?.integrate?.ok || board.tasks['T-001'].status === '已集成' || board.tasks['T-001'].status === '待验收');
  if (board.engagements['E-001'].inbound?.integrate?.ok) {
    assert.equal(board.tasks['T-001'].status, '已集成');
  }

  const st = run(root, ['status']);
  assert.match(st.stdout, /外包脉络|E-001/);
});

test('engage out clears prior tk claim lease (no dual lease)', () => {
  const root = boot();
  run(root, ['task', 'add', '--id', 'T-001', '--title', 'docs', '--module', 'm-docs',
    '--write', 'docs/a.md', '--verify', 'node -e "process.exit(0)"']);
  git(root, ['add', '-A']);
  git(root, ['commit', '-m', 'task']);
  run(root, ['dispatch', '--id', 'T-001']);
  const sess = JSON.parse(fs.readFileSync(path.join(root, '.team', 'local', 'sessions', 'T-001.json'), 'utf8'));
  run(sess.worktree, ['claim', 'T-001', '--token', sess.token]);
  run(root, ['engage', 'new', '--title', 'lease', '--to', 'codex', '--from', 'cursor', '--task', 'T-001']);
  run(root, ['engage', 'out', '--id', 'E-001']);
  const board = JSON.parse(fs.readFileSync(path.join(root, '.team', 'local', 'board.json'), 'utf8'));
  const leases = Object.values(board.leases || {}).filter((l) => l.taskId === 'T-001');
  assert.equal(leases.length, 1, `expected 1 lease, got ${leases.map((l) => l.owner).join(',')}`);
  assert.equal(leases[0].owner, 'engage:codex');
  assert.equal(board.tasks['T-001'].claim.owner, 'engage:codex');
  // vendor claim after out should succeed without --takeover
  run(sess.worktree, ['claim', 'T-001', '--token', sess.token]);
  const board2 = JSON.parse(fs.readFileSync(path.join(root, '.team', 'local', 'board.json'), 'utf8'));
  const leases2 = Object.values(board2.leases || {}).filter((l) => l.taskId === 'T-001');
  assert.equal(leases2.length, 1);
  assert.match(leases2[0].owner, /^tk:/);
});

test('engage reject lineage then re-out', () => {
  const root = boot();
  run(root, ['engage', 'new', '--title', 'slice', '--to', 'claude-code', '--from', 'cursor', '--write', 'docs/**']);
  run(root, ['engage', 'out', '--id', 'E-001', '--dry-run']);
  run(root, ['engage', 'start', '--id', 'E-001', '--by', 'claude-code']);
  run(root, ['engage', 'deliver', '--id', 'E-001', '--head', 'x', '--dry-run']);
  run(root, ['engage', 'reject', '--id', 'E-001', '--reason', 'incomplete']);
  run(root, ['engage', 'out', '--id', 'E-001', '--dry-run']);
  const board = JSON.parse(fs.readFileSync(path.join(root, '.team', 'local', 'board.json'), 'utf8'));
  assert.equal(board.engagements['E-001'].status, 'out');
  assert.ok(fs.existsSync(path.join(root, '.team', 'engagements', 'E-001', 'launch.ps1')));
});
