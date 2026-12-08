/**
 * Dual-CLI non-destructive project upgrade: bridge, status ambiguity, idempotency, rollback.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const upgrade = path.join(root, 'adapters', 'project-upgrade.mjs');
const install = path.join(root, 'adapters', '_install.mjs');
const pmCli = path.join(root, 'bin', 'team.mjs');

const LEGACY_STUB = `#!/usr/bin/env node
// synthetic legacy board CLI with D-024/D-025 markers
const HOST_IDS = new Set(['codex', 'cursor']);
function normalizeHost() {}
function main() {
  const cmd = process.argv[2] || '';
  const args = process.argv.slice(2);
  switch (cmd) {
    case 'task':
      console.log(JSON.stringify({ ok: true, legacy: true, cmd: 'task', args }));
      return;
    case 'bulletin':
      console.log(JSON.stringify({ ok: true, legacy: true, cmd: 'bulletin' }));
      return;
    case 'status':
      console.log(JSON.stringify({ ok: true, legacy: true, board: 'local' }));
      return;
    case 'link':
      if (args.includes('bogus') || args.includes('--host') && args[args.indexOf('--host') + 1] === 'bogus') {
        console.error('BAD_HOST: 未知宿主：bogus');
        process.exit(2);
      }
      console.log(JSON.stringify({ ok: true, legacy: true, cmd: 'link' }));
      return;
    case 'init':
      console.log(JSON.stringify({ ok: true, legacy: true, toolsOnly: args.includes('--tools-only') }));
      return;
    default:
      throw Object.assign(new Error('UNKNOWN_CMD: ' + cmd), { code: 'UNKNOWN_CMD' });
  }
}
try { main(); } catch (e) {
  console.error(e.message || e);
  process.exit(2);
}
// merge-base', baseTip  (D-025 fingerprint)
`;

function sha(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function makeProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'schlenk-upgrade-'));
  const tools = path.join(dir, '.team', 'tools');
  fs.mkdirSync(tools, { recursive: true });
  fs.mkdirSync(path.join(dir, '.team', 'local'), { recursive: true });
  fs.writeFileSync(path.join(tools, 'team.mjs'), LEGACY_STUB);
  fs.writeFileSync(path.join(dir, '.team', 'board.json'), JSON.stringify({ version: 1, nodes: [] }));
  fs.writeFileSync(path.join(dir, '.team', 'tickets.json'), JSON.stringify({ tickets: [] }));
  fs.writeFileSync(path.join(dir, '.team', 'local', 'board.json'), JSON.stringify({ tickets: [{ id: 'T-001' }] }));
  fs.writeFileSync(path.join(dir, '.team', 'config.json'), JSON.stringify({
    controlPlane: { cli: pmCli.split(path.sep).join('/'), note: 'test' },
  }, null, 2));
  return dir;
}

function runNode(args, cwd) {
  return spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
}

test('project-upgrade bridges rules to PM and task to legacy without touching boards', () => {
  const dir = makeProject();
  const board = path.join(dir, '.team', 'board.json');
  const local = path.join(dir, '.team', 'local', 'board.json');
  const b1 = sha(board);
  const l1 = sha(local);
  const legacySha = sha(path.join(dir, '.team', 'tools', 'team.mjs'));

  const up = runNode([upgrade, '--repo', dir, '--pm-cli', pmCli, '--json'], dir);
  assert.equal(up.status, 0, up.stderr || up.stdout);
  const info = JSON.parse(up.stdout);
  assert.equal(info.ok, true);
  assert.equal(info.boardsUnchanged, true);
  assert.equal(sha(board), b1);
  assert.equal(sha(local), l1);
  assert.ok(fs.existsSync(path.join(dir, '.team', 'tools', 'team.legacy.mjs')));
  assert.equal(sha(path.join(dir, '.team', 'tools', 'team.legacy.mjs')), legacySha);
  assert.match(fs.readFileSync(path.join(dir, '.team', 'tools', 'team.mjs'), 'utf8'), /schlenk-dual-cli-bridge/);

  const rules = runNode([path.join(dir, '.team', 'tools', 'team.mjs'), 'rules', '--json'], dir);
  assert.equal(rules.status, 0, rules.stderr);
  assert.equal(JSON.parse(rules.stdout).schemaVersion, 1);

  const task = runNode([path.join(dir, '.team', 'tools', 'team.mjs'), 'task', 'list'], dir);
  assert.equal(task.status, 0, task.stderr);
  assert.equal(JSON.parse(task.stdout).legacy, true);

  const amb = runNode([path.join(dir, '.team', 'tools', 'team.mjs'), 'status'], dir);
  assert.notEqual(amb.status, 0);
  assert.match(amb.stderr, /STATUS_AMBIGUOUS/);

  const localStatus = runNode([path.join(dir, '.team', 'tools', 'team.mjs'), 'status', '--local'], dir);
  assert.equal(localStatus.status, 0, localStatus.stderr);
  assert.equal(JSON.parse(localStatus.stdout).board, 'local');

  const pmStatus = runNode([path.join(dir, '.team', 'tools', 'team.mjs'), 'status', '--pm', '--json'], dir);
  assert.equal(pmStatus.status, 0, pmStatus.stderr);
  const pmJson = JSON.parse(pmStatus.stdout);
  assert.ok(pmJson.repo || pmJson.schemaVersion || pmJson.board || pmJson.ticketSummary);

  // D-024-style BAD_HOST still reachable via legacy family
  const badHost = runNode([
    path.join(dir, '.team', 'tools', 'team.mjs'), 'link', '--id', 'T-001', '--session', 'x', '--host', 'bogus',
  ], dir);
  assert.notEqual(badHost.status, 0);
  assert.match(badHost.stderr, /BAD_HOST/);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('project-upgrade is idempotent and rollback restores legacy entry', () => {
  const dir = makeProject();
  const entry = path.join(dir, '.team', 'tools', 'team.mjs');
  const original = fs.readFileSync(entry, 'utf8');

  assert.equal(runNode([upgrade, '--repo', dir, '--pm-cli', pmCli], dir).status, 0);
  const mid = fs.readFileSync(entry, 'utf8');
  assert.match(mid, /schlenk-dual-cli-bridge/);

  const again = runNode([upgrade, '--repo', dir, '--pm-cli', pmCli, '--json'], dir);
  assert.equal(again.status, 0, again.stderr);
  assert.equal(JSON.parse(again.stdout).idempotent, true);
  assert.equal(JSON.parse(again.stdout).action, 'refresh');

  const rb = runNode([upgrade, '--repo', dir, '--rollback', '--json'], dir);
  assert.equal(rb.status, 0, rb.stderr);
  assert.equal(JSON.parse(rb.stdout).ok, true);
  assert.equal(fs.readFileSync(entry, 'utf8'), original);
  assert.ok(!fs.existsSync(path.join(dir, '.team', 'tools', 'bridge.json')));
  assert.ok(!fs.existsSync(path.join(dir, '.team', 'tools', 'team.legacy.mjs')));

  // after rollback, rules is UNKNOWN again
  const rules = runNode([entry, 'rules', '--json'], dir);
  assert.notEqual(rules.status, 0);
  assert.match(rules.stderr, /UNKNOWN_CMD/);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('_install.mjs --upgrade delegates to project-upgrade', () => {
  const dir = makeProject();
  const r = runNode([install, '--upgrade', '--repo', dir, '--pm-cli', pmCli, '--json'], dir);
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.match(fs.readFileSync(path.join(dir, '.team', 'tools', 'team.mjs'), 'utf8'), /schlenk-dual-cli-bridge/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('team project-upgrade CLI forwards', () => {
  const dir = makeProject();
  const r = runNode([pmCli, 'project-upgrade', '--repo', dir, '--pm-cli', pmCli, '--json'], dir);
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.equal(JSON.parse(r.stdout).ok, true);
  fs.rmSync(dir, { recursive: true, force: true });
});
