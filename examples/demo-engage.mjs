#!/usr/bin/env node
/**
 * Multi-host dry-run/E2E demo:
 *   new → out (+launch) → start → deliver → accept --integrate
 * Simulates Cursor(发包) → Codex(接包).
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rootPm = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(rootPm, 'skill', 'scripts', 'team.mjs');
const daemon = path.join(rootPm, 'services', 'manager-daemon.mjs');

function run(cwd, args) {
  const r = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) {
    console.error(r.stdout); console.error(r.stderr); process.exit(r.status || 1);
  }
  return r.stdout;
}
function git(cwd, args) {
  spawnSync('git', args, { cwd, windowsHide: true });
}

const demo = fs.mkdtempSync(path.join(os.tmpdir(), 'ptpm-engage-demo-'));
console.log('demo repo:', demo);
git(demo, ['init']); git(demo, ['branch', '-M', 'main']);
git(demo, ['config', 'user.email', 'demo@ptpm']); git(demo, ['config', 'user.name', 'demo']);
fs.writeFileSync(path.join(demo, 'README.md'), '# engage-demo\n');
fs.mkdirSync(path.join(demo, 'docs'));
fs.writeFileSync(path.join(demo, 'docs', 'slice.md'), 'todo\n');
git(demo, ['add', '-A']); git(demo, ['commit', '-m', 'init']);

run(demo, ['init', '--base', 'main', '--gate', 'node -e "process.exit(0)"']);
fs.writeFileSync(path.join(demo, '.team', 'OWNERSHIP.json'), JSON.stringify({
  version: 1, modules: { 'm-docs': ['docs/**'] }, protected: ['.team/**'],
}, null, 2));
// wake hook placeholder
fs.mkdirSync(path.join(demo, '.team', 'hooks'), { recursive: true });
fs.writeFileSync(path.join(demo, '.team', 'hooks', 'manager-wake.ps1'),
  "Write-Host \"[wake] payload=$env:TEAM_WAKE_PAYLOAD\"\n");

run(demo, ['task', 'add', '--id', 'T-100', '--title', 'docs slice', '--module', 'm-docs',
  '--write', 'docs/slice.md', '--verify', 'node -e "process.exit(0)"']);
git(demo, ['add', '-A']); git(demo, ['commit', '-m', 'team task']);
run(demo, ['dispatch', '--id', 'T-100']);
const sess = JSON.parse(fs.readFileSync(path.join(demo, '.team', 'local', 'sessions', 'T-100.json'), 'utf8'));
run(sess.worktree, ['claim', 'T-100', '--token', sess.token]);
fs.writeFileSync(path.join(sess.worktree, 'docs', 'slice.md'), 'filled by codex sim\n');
git(sess.worktree, ['add', '-A']); git(sess.worktree, ['commit', '-m', 'codex: fill']);
run(sess.worktree, ['submit', 'T-100', '--token', sess.token]);

console.log('\n=== Cursor→Codex engagement ===\n');
console.log(run(demo, ['engage', 'new', '--title', 'Codex 外包写文档', '--to', 'codex', '--from', 'cursor', '--task', 'T-100']));
console.log(run(demo, ['engage', 'out', '--id', 'E-001', '--dry-run']));
const launchPs1 = path.join(demo, '.team', 'engagements', 'E-001', 'launch.ps1');
const lr = spawnSync('pwsh', ['-NoProfile', '-File', launchPs1], { encoding: 'utf8', windowsHide: true });
console.log('launch.ps1 exit', lr.status);
console.log((lr.stdout || '').split('\n').slice(0, 8).join('\n'));

console.log(run(demo, ['engage', 'start', '--id', 'E-001', '--by', 'codex']));
console.log(run(demo, ['engage', 'deliver', '--id', 'E-001', '--head', 'sim', '--files', 'docs/slice.md', '--note', 'filled']));
console.log(run(demo, ['engage', 'accept', '--id', 'E-001', '--integrate', '--skip-gate']));

console.log('\n=== status / engage list ===\n');
console.log(run(demo, ['status']));
console.log(run(demo, ['engage', 'list']));

console.log('\n=== managerd once (engagement queue + wake) ===\n');
const d = spawnSync(process.execPath, [daemon, 'start', '--cwd', demo, '--once'], { encoding: 'utf8', windowsHide: true });
console.log(d.stdout || d.stderr);
const st = spawnSync(process.execPath, [daemon, 'status', '--cwd', demo], { encoding: 'utf8', windowsHide: true });
console.log(st.stdout);

console.log('\nOK — multi-host simulated E2E complete.');
