/**
 * Admin owns git. Land is refused until decide accept = reached.
 * Dirty trees, unleased paths, and a large split stay with the admin.
 * Force-push / history delete asks the sponsor and does not run.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = path.join(root, 'skill', 'scripts', 'team.mjs');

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
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'team-git-home-'));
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-git-'));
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
  return json(dir, ['modules', 'dispatch', '--no-spawn'], env);
}

function commitSlice(dir) {
  assert.equal(git(dir, ['checkout', 'team/m-slice']).status, 0, git(dir, ['checkout', 'team/m-slice']).stderr);
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'a.mjs'), 'export const a = 1;\n');
  assert.equal(git(dir, ['add', 'src/a.mjs']).status, 0);
  assert.equal(git(dir, ['commit', '-m', 'slice']).status, 0);
  assert.equal(git(dir, ['checkout', 'main']).status, 0);
}

test('UNIVERSAL + SKILL: admin commits, workers stay inside the lease', () => {
  const universal = fs.readFileSync(path.join(root, 'skill', 'UNIVERSAL.md'), 'utf8');
  const skill = fs.readFileSync(path.join(root, 'skill', 'SKILL.md'), 'utf8');
  assert.match(universal, /只在租约覆盖的路径里改文件/);
  assert.match(universal, /提交信息由管理员/);
  assert.match(universal, /不 `push`|不 push/);
  assert.match(universal, /decide accept/);
  assert.match(universal, /reached/);
  assert.match(universal, /已有 gate/);
  assert.match(universal, /ask-sponsor/);
  assert.match(skill, /team git land/);
  assert.match(skill, /team git status/);
  assert.match(skill, /提交信息由管理员收口/);
});

test('dispatch records a branch; status git is one line and not a diff', () => {
  const dir = repo();
  const env = homeEnv(dir);
  const dispatched = arm(dir, env);
  assert.equal(dispatched.dispatched[0].branch, 'team/m-slice');
  assert.equal(git(dir, ['show-ref', '--verify', '--quiet', 'refs/heads/team/m-slice']).status, 0);

  const line = json(dir, ['git', 'status'], env);
  const snap = json(dir, ['status', '--json'], env);
  assert.equal(snap.git, line.line);
  assert.equal(snap.git.includes('\n'), false);
  assert.doesNotMatch(snap.git, /diff|\+\+\+|@@/);
  assert.match(snap.git, /^main · clean · ahead \d+ behind \d+$/);
  assert.equal(snap.modules[0].branch, 'team/m-slice');
  const prompt = fs.readFileSync(dispatched.dispatched[0].promptFile, 'utf8');
  assert.match(prompt, /租约路径内改文件/);
  // 工作包与结构化工单一致：Worker 在工作树分支提交，提交信息以工单号开头（不再写「提交信息由管理员收口」）
  assert.match(prompt, new RegExp(`在本工作树分支提交，提交信息以 "${dispatched.dispatched[0].ticketId}:" 开头。不要 push，不要合并到 main。`));
  assert.doesNotMatch(prompt, /提交信息由管理员收口/);
});

test('git land rejects a module that is not decide-accept reached', () => {
  const dir = repo();
  const env = homeEnv(dir);
  arm(dir, env);
  commitSlice(dir);
  const before = sha(dir, 'main');

  const early = run(dir, ['git', 'land', '--module', 'm-slice'], env);
  assert.notEqual(early.status, 0);
  const earlyBody = JSON.parse(early.stdout);
  assert.equal(earlyBody.ok, false);
  assert.equal(earlyBody.refused, 'not-accepted');
  assert.equal(earlyBody.merged, false);
  assert.equal(earlyBody.escalated, false);
  assert.equal(earlyBody.interrupt, null);
  assert.equal(sha(dir, 'main'), before);
  assert.doesNotMatch(early.stdout, /diff --git/);

  const gap = json(dir, ['decide', 'accept', '--module', 'm-slice', '--missing', '结果未核对'], env);
  assert.equal(gap.verdict, 'gap');
  const still = run(dir, ['git', 'land', '--module', 'm-slice'], env);
  assert.notEqual(still.status, 0);
  assert.equal(JSON.parse(still.stdout).refused, 'not-accepted');
  assert.equal(sha(dir, 'main'), before);
  assert.equal(fs.existsSync(path.join(dir, 'src', 'a.mjs')), false);
});

test('git land merges only after reached, and a failing gate does not merge', () => {
  const dir = repo();
  const env = homeEnv(dir);
  arm(dir, env);
  commitSlice(dir);
  const before = sha(dir, 'main');
  json(dir, ['decide', 'accept', '--module', 'm-slice', '--met', '结果可核对', '--conclusion', '验收达到预期'], env);

  const failed = run(dir, ['git', 'land', '--module', 'm-slice', '--gate', 'node -e "process.exit(1)"'], env);
  assert.notEqual(failed.status, 0);
  const failedBody = JSON.parse(failed.stdout);
  assert.equal(failedBody.refused, 'gate');
  assert.equal(failedBody.merged, false);
  assert.equal(failedBody.escalated, false);
  assert.equal(sha(dir, 'main'), before);

  const landed = json(dir, ['git', 'land', '--module', 'm-slice', '--gate', 'node -e "require(\'fs\').accessSync(\'README.md\')"', '--message', 'land m-slice: 验收达到预期'], env);
  assert.equal(landed.merged, true);
  assert.equal(landed.verdict, 'reached');
  assert.equal(landed.gate, 'accepted');
  assert.equal(landed.into, 'main');
  assert.equal(landed.branch, 'team/m-slice');
  assert.equal(landed.message, 'land m-slice: 验收达到预期');
  assert.equal(landed.escalated, false);
  assert.equal(sha(dir, 'main'), landed.sha);
  assert.notEqual(landed.sha, before);
  assert.equal(fs.readFileSync(path.join(dir, 'src', 'a.mjs'), 'utf8').replace(/\r\n/g, '\n'), 'export const a = 1;\n');
  assert.equal(git(dir, ['log', '-1', '--format=%s']).stdout.trim(), 'land m-slice: 验收达到预期');
  const queue = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'integrate-queue.json'), 'utf8'));
  assert.ok(queue.items.some((item) => item.nodeId === 'm-slice' && item.state === 'accepted'));
});

test('dirty, unleased, and divergence stay with the admin; force asks the sponsor', () => {
  const dir = repo();
  const env = homeEnv(dir);
  arm(dir, env);
  commitSlice(dir);
  json(dir, ['decide', 'accept', '--module', 'm-slice', '--met', '结果可核对'], env);
  const before = sha(dir, 'main');

  const diverged = run(dir, ['git', 'land', '--module', 'm-slice', '--max-diverge', '0'], env);
  assert.notEqual(diverged.status, 0);
  const divergedBody = JSON.parse(diverged.stdout);
  assert.equal(divergedBody.refused, 'diverged');
  assert.equal(divergedBody.disposition, 'admin');
  assert.equal(divergedBody.escalated, false);
  assert.equal(sha(dir, 'main'), before);

  fs.writeFileSync(path.join(dir, 'sneak.mjs'), 'export const sneak = 1;\n');
  const unleased = run(dir, ['git', 'land', '--module', 'm-slice'], env);
  assert.equal(JSON.parse(unleased.stdout).refused, 'unleased');
  assert.equal(JSON.parse(unleased.stdout).escalated, false);
  assert.equal(sha(dir, 'main'), before);
  fs.unlinkSync(path.join(dir, 'sneak.mjs'));

  fs.writeFileSync(path.join(dir, 'extra.mjs'), 'export const extra = 1;\n');
  json(dir, ['lease-acquire', '--owner', 'w-m-slice', '--paths', 'extra.mjs'], env);
  const dirty = run(dir, ['git', 'land', '--module', 'm-slice'], env);
  assert.equal(JSON.parse(dirty.stdout).refused, 'dirty');
  assert.equal(JSON.parse(dirty.stdout).disposition, 'admin');
  assert.equal(JSON.parse(dirty.stdout).escalated, false);
  fs.unlinkSync(path.join(dir, 'extra.mjs'));

  fs.writeFileSync(path.join(dir, 'sneak.mjs'), 'export const sneak = 1;\n');
  const bounced = run(dir, ['git', 'land', '--module', 'm-slice', '--bounce'], env);
  const bouncedBody = JSON.parse(bounced.stdout);
  assert.equal(bouncedBody.refused, 'unleased');
  assert.equal(bouncedBody.disposition, 'bounce');
  assert.equal(bouncedBody.bounced, true);
  assert.equal(bouncedBody.escalated, false);
  const tickets = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'tickets.json'), 'utf8'));
  assert.match(tickets.tickets[0].reports.at(-1).conclusion, /打回/);
  fs.unlinkSync(path.join(dir, 'sneak.mjs'));
  assert.equal(sha(dir, 'main'), before);

  const forced = run(dir, ['git', 'land', '--module', 'm-slice', '--force'], env);
  const forcedBody = JSON.parse(forced.stdout);
  assert.equal(forcedBody.refused, 'irreversible');
  assert.equal(forcedBody.escalated, true);
  assert.equal(forcedBody.interrupt, 'decision-escalation');
  assert.equal(forcedBody.merged, false);
  assert.equal(sha(dir, 'main'), before);
  const snap = json(dir, ['status', '--json'], env);
  assert.ok(snap.personQueue.some((p) => p.interrupt === 'decision-escalation'));
  assert.doesNotMatch(JSON.stringify(snap.git), /diff/);
});
