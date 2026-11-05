import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = path.join(root, 'skill', 'scripts', 'team.mjs');
const handoff = path.join(root, 'adapters', 'aipet', 'handoff.mjs');

function run(cwd, args) {
  return spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', windowsHide: true });
}

test('status human four blocks + json sync; engage new→out→deliver→in', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-phase-d-'));
  fs.mkdirSync(path.join(dir, '.git'));
  assert.equal(run(dir, ['init']).status, 0);
  assert.equal(run(dir, ['plan', 'd goal']).status, 0);
  assert.equal(run(dir, ['confirm']).status, 0);

  let r = run(dir, ['status']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(r.stdout.includes('## 1. 架构树'));
  assert.ok(r.stdout.includes('## 2. 进度'));
  assert.ok(r.stdout.includes('## 3. 领域'));
  assert.ok(r.stdout.includes('## 4. 外包'));

  r = run(dir, [
    'engage', 'new', '--id', 'E-001', '--title', '外包切片', '--host', 'codex', '--write', 'vendor/**',
  ]);
  assert.equal(r.status, 0, r.stderr + r.stdout);

  r = run(dir, ['engage', 'out', '--id', 'E-001']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const out = JSON.parse(r.stdout);
  assert.equal(out.engage.state, 'out');
  assert.equal(out.engage.handoffVia, 'ai-pet');
  assert.ok(out.aipetHandoff?.dryRun);
  assert.ok(fs.existsSync(path.join(dir, '.team', 'engagements', 'E-001', 'BRIEF.md')));

  r = run(dir, ['engage', 'start', '--id', 'E-001']);
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).state, 'in_progress');

  r = run(dir, ['engage', 'deliver', '--id', 'E-001']);
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).state, 'delivered');

  r = run(dir, ['engage', 'in', '--id', 'E-001', '--gate', 'node -e "process.exit(0)"']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(JSON.parse(r.stdout).state, 'accepted');

  const j = JSON.parse(run(dir, ['status', '--json']).stdout);
  assert.equal(j.schemaVersion, 1);
  assert.equal(j.engagements.length, 1);
  assert.equal(j.engagements[0].state, 'accepted');
  assert.equal(j.engagements[0].handoffVia, 'ai-pet');
  assert.equal(j.engagements[0].host, 'codex');
});

test('aipet handoff stub dry-run', () => {
  const brief = path.join(os.tmpdir(), 'brief-d.md');
  fs.writeFileSync(brief, '# b\n');
  const r = spawnSync(
    process.execPath,
    [handoff, 'out', '--brief', brief, '--host', 'codex', '--id', 'E-9', '--dry-run'],
    { encoding: 'utf8', windowsHide: true },
  );
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.handoffVia, 'ai-pet');
  assert.equal(j.dryRun, true);
});

test('aipet handoff --live writes ~/.handoff/latest.txt IPC', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-e-live-'));
  const brief = path.join(dir, 'BRIEF.md');
  fs.writeFileSync(brief, '# engage brief\n');
  const r = spawnSync(
    process.execPath,
    [handoff, 'out', '--brief', brief, '--host', 'codex', '--id', 'E-LIVE', '--live', '--repo', dir],
    { encoding: 'utf8', windowsHide: true },
  );
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const j = JSON.parse(r.stdout);
  assert.equal(j.live, true);
  assert.equal(j.dryRun, false);
  assert.ok(j.ipc?.handoffFile);
  assert.ok(fs.existsSync(j.ipc.handoffFile));
  const latest = fs.readFileSync(j.ipc.latestPath, 'utf8');
  assert.ok(latest.includes(j.ipc.handoffFile));
});
