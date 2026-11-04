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
  if (check && r.status !== 0) {
    throw new Error(`${args.join(' ')}\n${r.stderr || r.stdout}`);
  }
  return r;
}

function git(cwd, args) {
  return spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
}

test('engage dry-run: draft→out→start→deliver→accept with bulletin lineage', () => {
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
    version: 1,
    modules: { 'm-docs': ['docs/**'] },
    protected: ['.team/**'],
  }, null, 2));
  fs.writeFileSync(path.join(root, '.team', 'ARCHITECTURE.md'), '# A\n| m-docs | docs/** |\n');

  run(root, ['task', 'add', '--id', 'T-001', '--title', 'docs', '--module', 'm-docs',
    '--write', 'docs/a.md', '--verify', 'node -e "process.exit(0)"']);
  git(root, ['add', '-A']);
  git(root, ['commit', '-m', 'task']);

  run(root, ['engage', 'new', '--title', 'outsource docs', '--to', 'codex', '--from', 'cursor',
    '--task', 'T-001', '--verify', 'node -e "process.exit(0)"']);
  run(root, ['engage', 'out', '--id', 'E-001', '--dry-run']);
  assert.ok(fs.existsSync(path.join(root, '.team', 'engagements', 'E-001', 'BRIEF.md')));
  assert.ok(fs.existsSync(path.join(root, '.team', 'engagements', 'E-001', 'ADAPTER.md')));

  run(root, ['engage', 'start', '--id', 'E-001', '--by', 'codex']);
  run(root, ['engage', 'deliver', '--id', 'E-001', '--head', 'deadbeef', '--files', 'docs/a.md',
    '--note', 'updated', '--dry-run']);
  run(root, ['engage', 'accept', '--id', 'E-001', '--dry-run', '--skip-gate']);

  const bulletin = fs.readFileSync(path.join(root, '.team', 'BULLETIN.md'), 'utf8');
  assert.match(bulletin, /外包 \/ 血缘/);
  assert.match(bulletin, /E-001/);
  assert.match(bulletin, /cursor→codex/);

  const board = JSON.parse(fs.readFileSync(path.join(root, '.team', 'local', 'board.json'), 'utf8'));
  assert.equal(board.engagements['E-001'].status, 'accepted');
  assert.equal(board.tasks['T-001'].status, '待验收');
});

test('engage reject keeps lineage and allows re-out', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ptpm-eng2-'));
  git(root, ['init']);
  git(root, ['branch', '-M', 'main']);
  git(root, ['config', 'user.email', 't@t']);
  git(root, ['config', 'user.name', 't']);
  fs.writeFileSync(path.join(root, 'README.md'), '# t\n');
  git(root, ['add', '-A']);
  git(root, ['commit', '-m', 'init']);
  run(root, ['init', '--base', 'main', '--gate', 'node -e "process.exit(0)"']);
  run(root, ['engage', 'new', '--title', 'slice', '--to', 'zcode', '--from', 'dsh', '--write', 'docs/**']);
  run(root, ['engage', 'out', '--id', 'E-001', '--dry-run']);
  run(root, ['engage', 'start', '--id', 'E-001', '--by', 'zcode']);
  run(root, ['engage', 'deliver', '--id', 'E-001', '--head', 'abc', '--dry-run']);
  run(root, ['engage', 'reject', '--id', 'E-001', '--reason', 'incomplete']);
  const eng = fs.readFileSync(path.join(root, '.team', 'engagements', 'E-001', 'ENGAGEMENT.md'), 'utf8');
  assert.match(eng, /rejected/);
  assert.match(eng, /incomplete/);
  run(root, ['engage', 'out', '--id', 'E-001', '--dry-run']);
  const board = JSON.parse(fs.readFileSync(path.join(root, '.team', 'local', 'board.json'), 'utf8'));
  assert.equal(board.engagements['E-001'].status, 'out');
});