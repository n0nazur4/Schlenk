/**
 * Isolated pre-merge checks. No host launch, no full suite, no publish.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { classifyGate, enqueue, runGate, runHead } from '../../src/gate.mjs';
import { recordTelemetry, summarizeTelemetry, telemetryPath } from '../../src/telemetry.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = path.join(root, 'skill', 'scripts', 'team.mjs');
const REAL_GATE = 'node -e "require(\'fs\').accessSync(\'README.md\')"';

function run(cwd, args, env = process.env) {
  return spawnSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8' });
}

function git(cwd, args) {
  return spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
}

function json(cwd, args, env) {
  const r = run(cwd, args, env);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return JSON.parse(r.stdout);
}

function homeEnv() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'team-quality-home-'));
  return {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    TEAM_OPEN_DRY: '1',
    TEAM_SPONSOR_HANDOFF: '0',
  };
}

function sha(dir, ref = 'HEAD') {
  const r = git(dir, ['rev-parse', ref]);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-quality-'));
  assert.equal(git(dir, ['init', '-b', 'main']).status, 0);
  assert.equal(git(dir, ['config', 'user.email', 't@t']).status, 0);
  assert.equal(git(dir, ['config', 'user.name', 't']).status, 0);
  assert.equal(git(dir, ['config', 'core.autocrlf', 'false']).status, 0);
  fs.writeFileSync(path.join(dir, 'README.md'), '# t\n');
  assert.equal(git(dir, ['add', 'README.md']).status, 0);
  assert.equal(git(dir, ['commit', '-m', 'init']).status, 0);
  assert.equal(run(dir, ['init']).status, 0);
  return dir;
}

function arm(dir, env) {
  json(dir, ['intake', '--goal', '合入切片', '--accept', '结果可核对'], env);
  json(dir, ['decide', 'feasibility', '--verdict', 'do', '--reason', '做'], env);
  json(dir, ['modules', 'plan', '--id', 'm-slice', '--title', 'slice', '--deliverable', 'src/a.mjs'], env);
  assert.equal(run(dir, ['confirm'], env).status, 0);
  json(dir, ['modules', 'dispatch', '--no-spawn'], env);
}

function commitSlice(dir) {
  assert.equal(git(dir, ['checkout', 'team/m-slice']).status, 0);
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'a.mjs'), 'export const a = 1;\n');
  assert.equal(git(dir, ['add', 'src/a.mjs']).status, 0);
  assert.equal(git(dir, ['commit', '-m', 'slice']).status, 0);
  assert.equal(git(dir, ['checkout', 'main']).status, 0);
}

function readTelemetry(dir) {
  return summarizeTelemetry(path.join(dir, '.team'));
}

test('gate classifies missing, placeholder, and real commands', () => {
  assert.equal(classifyGate(''), 'unconfigured');
  assert.equal(classifyGate('node -e "process.exit(0)"'), 'placeholder');
  assert.equal(classifyGate(REAL_GATE), 'configured');
});

test('empty gate is unchecked; placeholder exit 0 is not verified', () => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'team-gate-q-'));
  fs.writeFileSync(path.join(td, 'README.md'), '# t\n');
  enqueue(td, 'm-empty', '');
  const empty = runHead(td, td);
  assert.equal(empty.state, 'unconfigured');
  assert.equal(empty.check, 'skipped');
  assert.equal(empty.verified, false);

  const placeholder = runGate(td, td, 'm-fake', 'node -e "process.exit(0)"');
  assert.equal(placeholder.state, 'accepted');
  assert.equal(placeholder.check, 'placeholder');
  assert.equal(placeholder.verified, false);

  const ok = runGate(td, td, 'm-real', REAL_GATE);
  assert.equal(ok.state, 'accepted');
  assert.equal(ok.verified, true);
  assert.equal(ok.check, 'executed');

  const bad = runGate(td, td, 'm-fail', 'node -e "process.exit(1)"');
  assert.equal(bad.state, 'failed');
  assert.equal(bad.verified, false);
});

test('gate spawn failure is an exception, not a silent pass', () => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'team-gate-ex-'));
  const missing = path.join(td, 'missing-cwd');
  const item = runGate(td, missing, 'm-ex', REAL_GATE);
  assert.equal(item.state, 'failed');
  assert.equal(item.exception, true);
  assert.equal(item.verified, false);
  assert.equal(item.check, 'exception');
});

test('telemetry keeps history and separates fake, fail, retry, first pass', () => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'team-tel-'));
  fs.writeFileSync(telemetryPath(td), [
    JSON.stringify({ ts: '2026-01-01T00:00:00.000Z', event: 'dispatch', host: 'cursor' }),
    JSON.stringify({ ts: '2026-01-01T00:00:01.000Z', event: 'distill', firstPass: true, host: 'cursor' }),
    'not-json',
    JSON.stringify({ event: 'gate_check', result: 'passed', verified: true, attempt: 1, firstPass: true }),
    JSON.stringify({ event: 'gate_check', result: 'failed', verified: false, attempt: 1, retry: false }),
    JSON.stringify({ event: 'gate_check', result: 'passed', verified: true, attempt: 2, retry: true, firstPass: false }),
    JSON.stringify({ event: 'gate_check', result: 'fake', verified: false, attempt: 1 }),
    JSON.stringify({ event: 'gate_check', result: 'unchecked', verified: false, attempt: 1 }),
    JSON.stringify({ event: 'gate_check', result: 'exception', verified: false, attempt: 1 }),
    '',
  ].join('\n'));

  const stats = summarizeTelemetry(td);
  assert.equal(stats.dispatches, 1);
  assert.equal(stats.distills, 1);
  assert.equal(stats.firstPassDistills, 1);
  assert.equal(stats.gateChecks, 6);
  assert.equal(stats.gatePassed, 2);
  assert.equal(stats.gateFailed, 1);
  assert.equal(stats.gateFakePasses, 1);
  assert.equal(stats.gateUnchecked, 1);
  assert.equal(stats.gateExceptions, 1);
  assert.equal(stats.gateRetries, 1);
  assert.equal(stats.firstPassChecks, 1);
  assert.equal(stats.firstAttemptChecks, 3);
  assert.equal(stats.firstPassCheckRate, 0.333);
  assert.equal(stats.byHost.cursor.dispatches, 1);
});

test('git land without a real gate stays unverified and does not merge', () => {
  const dir = repo();
  const env = homeEnv();
  arm(dir, env);
  commitSlice(dir);
  json(dir, ['decide', 'accept', '--module', 'm-slice', '--met', '结果可核对'], env);
  const before = sha(dir, 'main');

  const unchecked = run(dir, ['git', 'land', '--module', 'm-slice'], env);
  assert.notEqual(unchecked.status, 0);
  const body = JSON.parse(unchecked.stdout);
  assert.equal(body.ok, false);
  assert.equal(body.refused, 'gate-unchecked');
  assert.equal(body.merged, false);
  assert.equal(body.disposition, 'admin');
  assert.equal(sha(dir, 'main'), before);

  const tel = readTelemetry(dir);
  assert.ok(tel.gateUnchecked >= 1);
  assert.equal(tel.gatePassed, 0);
  assert.equal(tel.distills, 0);
});

test('fail then real pass records retry; first pass rate uses verified checks', () => {
  const dir = repo();
  const env = homeEnv();
  arm(dir, env);
  commitSlice(dir);
  json(dir, ['decide', 'accept', '--module', 'm-slice', '--met', '结果可核对'], env);
  const before = sha(dir, 'main');

  const failed = run(dir, ['git', 'land', '--module', 'm-slice', '--gate', 'node -e "process.exit(1)"'], env);
  assert.notEqual(failed.status, 0);
  assert.equal(JSON.parse(failed.stdout).refused, 'gate');
  assert.equal(sha(dir, 'main'), before);

  const landed = json(dir, ['git', 'land', '--module', 'm-slice', '--gate', REAL_GATE, '--message', 'land m-slice: 验收达到预期'], env);
  assert.equal(landed.merged, true);
  assert.equal(landed.gate, 'accepted');

  const tel = readTelemetry(dir);
  assert.equal(tel.gateFailed, 1);
  assert.equal(tel.gatePassed, 1);
  assert.equal(tel.gateRetries, 1);
  assert.equal(tel.firstPassChecks, 0);
  assert.equal(tel.firstPassCheckRate, 0);
  assert.equal(tel.distills, 1);
});

test('corrupt queue throws to admin instead of merging', () => {
  const dir = repo();
  const env = homeEnv();
  arm(dir, env);
  commitSlice(dir);
  json(dir, ['decide', 'accept', '--module', 'm-slice', '--met', '结果可核对'], env);
  const before = sha(dir, 'main');
  fs.writeFileSync(path.join(dir, '.team', 'integrate-queue.json'), '{not-json');

  const broken = run(dir, ['git', 'land', '--module', 'm-slice', '--gate', REAL_GATE], env);
  assert.notEqual(broken.status, 0);
  const body = JSON.parse(broken.stdout);
  assert.equal(body.merged, false);
  assert.equal(body.disposition, 'admin');
  assert.match(body.hint, /合入前检查异常/);
  assert.equal(sha(dir, 'main'), before);
  assert.ok(readTelemetry(dir).gateExceptions >= 1);
});
