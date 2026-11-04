#!/usr/bin/env node
/**
 * Dry-run demo: create engagement, outbound brief for Codex, inbound accept.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rootPm = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(rootPm, 'skill', 'scripts', 'team.mjs');

function run(cwd, args) {
  const r = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) {
    console.error(r.stdout);
    console.error(r.stderr);
    process.exit(r.status || 1);
  }
  return r.stdout;
}

const demo = fs.mkdtempSync(path.join(os.tmpdir(), 'ptpm-engage-demo-'));
console.log('demo repo:', demo);
spawnSync('git', ['init'], { cwd: demo, windowsHide: true });
spawnSync('git', ['branch', '-M', 'main'], { cwd: demo, windowsHide: true });
spawnSync('git', ['config', 'user.email', 'demo@ptpm'], { cwd: demo, windowsHide: true });
spawnSync('git', ['config', 'user.name', 'demo'], { cwd: demo, windowsHide: true });
fs.writeFileSync(path.join(demo, 'README.md'), '# engage-demo\n');
fs.mkdirSync(path.join(demo, 'docs'));
fs.writeFileSync(path.join(demo, 'docs', 'slice.md'), 'todo\n');
spawnSync('git', ['add', '-A'], { cwd: demo, windowsHide: true });
spawnSync('git', ['commit', '-m', 'init'], { cwd: demo, windowsHide: true });

run(demo, ['init', '--base', 'main', '--gate', 'node -e "process.exit(0)"']);
fs.writeFileSync(path.join(demo, '.team', 'OWNERSHIP.json'), JSON.stringify({
  version: 1, modules: { 'm-docs': ['docs/**'] }, protected: ['.team/**'],
}, null, 2));
run(demo, ['task', 'add', '--id', 'T-100', '--title', 'docs slice', '--module', 'm-docs',
  '--write', 'docs/slice.md', '--verify', 'node -e "process.exit(0)"']);
spawnSync('git', ['add', '-A'], { cwd: demo, windowsHide: true });
spawnSync('git', ['commit', '-m', 'team task'], { cwd: demo, windowsHide: true });

console.log('\n--- engage new/out (dry-run outbound to Codex) ---\n');
console.log(run(demo, ['engage', 'new', '--title', 'Codex 外包写文档切片', '--to', 'codex', '--from', 'cursor',
  '--task', 'T-100']));
console.log(run(demo, ['engage', 'out', '--id', 'E-001', '--dry-run']));
console.log('\nBRIEF preview:\n');
console.log(fs.readFileSync(path.join(demo, '.team', 'engagements', 'E-001', 'BRIEF.md'), 'utf8').slice(0, 900));

console.log('\n--- inbound dry-run: start → deliver → accept ---\n');
console.log(run(demo, ['engage', 'start', '--id', 'E-001', '--by', 'codex']));
console.log(run(demo, ['engage', 'deliver', '--id', 'E-001', '--head', 'demo000', '--files', 'docs/slice.md',
  '--note', 'filled slice', '--dry-run']));
console.log(run(demo, ['engage', 'accept', '--id', 'E-001', '--dry-run', '--skip-gate']));

console.log('\n--- bulletin lineage ---\n');
const bul = fs.readFileSync(path.join(demo, '.team', 'BULLETIN.md'), 'utf8');
const start = bul.indexOf('外包');
console.log(start >= 0 ? bul.slice(start, start + 500) : '(no engagement section)');
console.log('\nOK. State machine exercised end-to-end (dry-run).');