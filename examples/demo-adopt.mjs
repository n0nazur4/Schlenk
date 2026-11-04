#!/usr/bin/env node
/**
 * End-to-end smoke: empty repo → init → 2 parallel tasks → dispatch both.
 * Does not open AI sessions; prints the prompts/cwds a Manager would use.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const teamCli = path.join(root, 'skill', 'scripts', 'team.mjs');

function run(cmd, args, cwd, check = true) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', windowsHide: true });
  if (check && r.status !== 0) {
    console.error(r.stdout || '');
    console.error(r.stderr || '');
    throw new Error(`${cmd} ${args.join(' ')} exited ${r.status}`);
  }
  return r;
}

function team(args, cwd) {
  return run(process.execPath, [teamCli, ...args], cwd);
}

const demoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ptpm-demo-'));
console.log(`demo repo: ${demoRoot}`);

run('git', ['init'], demoRoot);
run('git', ['branch', '-M', 'main'], demoRoot);
run('git', ['config', 'user.email', 'demo@project-team-pm.local'], demoRoot);
run('git', ['config', 'user.name', 'demo'], demoRoot);
fs.writeFileSync(path.join(demoRoot, 'README.md'), '# demo-app\n', 'utf8');
fs.mkdirSync(path.join(demoRoot, 'docs'), { recursive: true });
fs.writeFileSync(path.join(demoRoot, 'docs', '.gitkeep'), '', 'utf8');
run('git', ['add', '-A'], demoRoot);
run('git', ['commit', '-m', 'init'], demoRoot);

team(['init', '--base', 'main', '--gate', 'node -e "process.exit(0)"'], demoRoot);

// Minimal architecture so task add accepts module
const arch = `# Architecture
## 模块
| id | 路径 | 说明 |
|---|---|---|
| m-docs | docs/** | 文档 |
`;
fs.writeFileSync(path.join(demoRoot, '.team', 'ARCHITECTURE.md'), arch, 'utf8');
fs.writeFileSync(
  path.join(demoRoot, '.team', 'OWNERSHIP.json'),
  JSON.stringify({
    version: 1,
    modules: { 'm-docs': ['docs/**'] },
    protected: ['.team/**', 'package.json'],
  }, null, 2) + '\n',
  'utf8',
);

team([
  'task', 'add',
  '--id', 'T-001', '--title', 'docs A', '--module', 'm-docs',
  '--write', 'docs/a.md', '--verify', 'node -e "process.exit(0)"',
], demoRoot);
team([
  'task', 'add',
  '--id', 'T-002', '--title', 'docs B', '--module', 'm-docs',
  '--write', 'docs/b.md', '--verify', 'node -e "process.exit(0)"',
], demoRoot);

run('git', ['add', '-A'], demoRoot);
run('git', ['commit', '-m', 'team: bootstrap + T-001 T-002'], demoRoot);

const d1 = team(['dispatch', '--id', 'T-001', '--json'], demoRoot);
const d2 = team(['dispatch', '--id', 'T-002', '--json'], demoRoot);

console.log('\n=== Manager: two parallel dispatches ready ===\n');
console.log('T-001:', d1.stdout.trim());
console.log('T-002:', d2.stdout.trim());
console.log(`\nOpen two executor sessions with cwd = each worktree.`);
console.log(`Session briefs: ${path.join(demoRoot, '.team', 'local', 'sessions')}`);
console.log(`\nOptional daemon:`);
console.log(`  node ${path.join(root, 'services', 'manager-daemon.mjs')} start --cwd ${demoRoot} --once`);
