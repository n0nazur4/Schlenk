/**
 * Admin records Codex router/worker models on decision.json.
 * Dispatch spawn must carry the worker model. Missing worker model stops dispatch.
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

const ROUTER_MODEL = 'acme/admin-router:high';
const WORKER_MODEL = 'vendor/exec-model name';

function run(cwd, args, env = process.env) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd,
    env,
    encoding: 'utf8',
    windowsHide: true,
  });
}

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-codex-models-'));
  fs.mkdirSync(path.join(dir, '.git'));
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });
  const env = { ...process.env, HOME: home, USERPROFILE: home, TEAM_OPEN_DRY: '1' };
  assert.equal(run(dir, ['init'], env).status, 0);
  assert.equal(run(dir, ['plan', 'codex models'], env).status, 0);
  assert.equal(run(dir, ['confirm'], env).status, 0);
  return { dir, env };
}

function json(dir, args, env) {
  const r = run(dir, args, env);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return JSON.parse(r.stdout);
}

function policy(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, '.team', 'decision.json'), 'utf8'));
}

function ticketCount(dir) {
  const file = path.join(dir, '.team', 'tickets.json');
  if (!fs.existsSync(file)) return 0;
  return JSON.parse(fs.readFileSync(file, 'utf8')).tickets.length;
}

test('one decide set stores codex router and worker strings whole', () => {
  const { dir, env } = fixture();
  const set = json(dir, [
    'decide', 'set',
    '--codex-router', ROUTER_MODEL,
    '--codex-router-thought', 'high',
    '--codex-worker', WORKER_MODEL,
    '--codex-worker-thought', 'custom-effort',
  ], env);
  assert.equal(set.hotSwitch, false);
  assert.equal(set.codex.router.model, ROUTER_MODEL);
  assert.equal(set.codex.router.reasoning_effort, 'high');
  assert.equal(set.codex.worker.model, WORKER_MODEL);
  assert.equal(set.codex.worker.reasoning_effort, 'custom-effort');
  assert.equal(set.codex.router.thoughtLevel, undefined);
  assert.equal(set.workerAgent, null);
  assert.doesNotMatch(JSON.stringify(set), /已切换|热切换成功/);

  const saved = policy(dir);
  assert.equal(saved.codex.router.model, ROUTER_MODEL);
  assert.equal(saved.codex.worker.model, WORKER_MODEL);
  assert.deepEqual(Object.keys(saved.codex.router), ['model', 'reasoning_effort']);
  assert.deepEqual(Object.keys(saved.codex.worker), ['model', 'reasoning_effort']);
  assert.equal(saved.codex.router.providerId, undefined);
  assert.equal(saved.codex.router.modelId, undefined);
  assert.equal(saved.zcode, undefined);
  assert.equal(saved.passLine, 4);
  assert.equal(fs.existsSync(path.join(dir, '.zcode', 'agents', 'pm-worker.md')), false);
  assert.equal(fs.existsSync(path.join(dir, '.codex')), false);

  const quiet = json(dir, ['decide', 'set', '--pass-line', '2'], env);
  assert.equal(quiet.passLine, 2);
  assert.equal(quiet.codex.worker.model, WORKER_MODEL);
  assert.equal(quiet.codex.worker.reasoning_effort, 'custom-effort');
  assert.equal(policy(dir).codex.router.model, ROUTER_MODEL);
});

test('worker model without reasoning_effort omits that field; aliases and same string are refused', () => {
  const { dir, env } = fixture();
  const set = json(dir, ['decide', 'set', '--codex-worker', WORKER_MODEL], env);
  assert.equal(set.codex.worker.model, WORKER_MODEL);
  assert.equal(set.codex.worker.reasoning_effort, undefined);
  assert.equal(set.codex.router, undefined);

  for (const alias of ['inherit', 'main', 'sonnet', 'opus', 'haiku', 'Sonnet']) {
    const r = run(dir, ['decide', 'set', '--codex-router', alias], env);
    assert.notEqual(r.status, 0, alias);
    assert.match(r.stderr, /inherit、main、sonnet、opus、haiku/);
  }
  assert.equal(policy(dir).codex.router, undefined);
  assert.equal(policy(dir).codex.worker.model, WORKER_MODEL);

  const thoughtOnly = run(dir, ['decide', 'set', '--codex-router-thought', 'high'], env);
  assert.notEqual(thoughtOnly.status, 0);
  assert.match(thoughtOnly.stderr, /先写 Codex Router 的 model/);

  const bothFlags = run(dir, [
    'decide', 'set',
    '--codex-worker', 'other/model',
    '--clear-codex-worker',
  ], env);
  assert.notEqual(bothFlags.status, 0);
  assert.match(bothFlags.stderr, /不能同时写和清 Codex Worker 模型/);
  assert.equal(policy(dir).codex.worker.model, WORKER_MODEL);

  const same = run(dir, [
    'decide', 'set',
    '--codex-router', WORKER_MODEL,
    '--codex-worker', WORKER_MODEL,
  ], env);
  assert.notEqual(same.status, 0);
  assert.match(same.stderr, /不能是同一个字符串/);
  assert.equal(policy(dir).codex.router, undefined);
  assert.equal(policy(dir).codex.worker.model, WORKER_MODEL);

  json(dir, ['decide', 'set', '--zcode-worker', WORKER_MODEL], env);
  assert.equal(policy(dir).zcode.worker.model, WORKER_MODEL);
  assert.equal(policy(dir).codex.worker.model, WORKER_MODEL);
});

test('codex dispatch spawn carries the worker model and stops when it is missing', () => {
  const { dir, env } = fixture();
  const blocked = run(dir, [
    'ticket', 'dispatch',
    '--title', '未选',
    '--session', '未选',
    '--host', 'codex',
    '--dry-run',
  ], env);
  assert.notEqual(blocked.status, 0);
  assert.match(blocked.stderr, /还没选执行模型/);
  assert.match(blocked.stderr, /--codex-worker/);
  assert.match(blocked.stderr, /不要省略 model/);
  assert.equal(ticketCount(dir), 0);

  json(dir, ['decide', 'set', '--codex-router', ROUTER_MODEL], env);
  const routerOnly = run(dir, [
    'ticket', 'dispatch',
    '--title', '只有管理员',
    '--session', '只有管理员',
    '--host', 'codex',
    '--dry-run',
  ], env);
  assert.notEqual(routerOnly.status, 0);
  assert.equal(ticketCount(dir), 0);

  json(dir, [
    'decide', 'set',
    '--codex-worker', WORKER_MODEL,
    '--codex-worker-thought', 'medium',
  ], env);
  const dispatched = json(dir, [
    'ticket', 'dispatch',
    '--title', '切片',
    '--goal', '验收一条',
    '--session', '切片',
    '--worker', 'w-slice',
    '--host', 'codex',
    '--dry-run',
  ], env);
  assert.deepEqual(Object.keys(dispatched.codex), ['fork_turns', 'model', 'message', 'reasoning_effort']);
  assert.equal(dispatched.codex.fork_turns, 'none');
  assert.equal(dispatched.codex.model, WORKER_MODEL);
  assert.equal(dispatched.codex.message, 'short-pack');
  assert.equal(dispatched.codex.reasoning_effort, 'medium');
  assert.match(dispatched.humanNext, /fork_turns "none"/);
  assert.match(dispatched.humanNext, new RegExp(WORKER_MODEL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(dispatched.humanNext, /reasoning_effort medium/);
  assert.match(dispatched.humanNext, /禁止省略 model/);
  const prompt = fs.readFileSync(dispatched.worker.promptFile, 'utf8');
  assert.match(prompt, /fork_turns:\s*"none"/);
  assert.doesNotMatch(prompt, new RegExp(WORKER_MODEL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.doesNotMatch(JSON.stringify(dispatched), /spawn_agent\s*\(/);

  const cleared = json(dir, ['decide', 'set', '--clear-codex-worker'], env);
  assert.equal(cleared.codex.worker, undefined);
  assert.equal(cleared.codex.router.model, ROUTER_MODEL);
  const after = run(dir, [
    'ticket', 'dispatch',
    '--title', '清掉了',
    '--session', '清掉了',
    '--host', 'codex',
    '--dry-run',
  ], env);
  assert.notEqual(after.status, 0);
  assert.match(after.stderr, /还没选执行模型/);
  assert.equal(ticketCount(dir), 0, '预演回滚 .team：工单不落盘');

  const noRouter = json(dir, ['decide', 'set', '--clear-codex-router'], env);
  assert.equal(noRouter.codex, null);
  assert.equal(policy(dir).codex, undefined);
});

test('codex router model is one successor line and does not leak into zcode', () => {
  const { dir, env } = fixture();
  json(dir, [
    'decide', 'set',
    '--codex-router', ROUTER_MODEL,
    '--codex-router-thought', 'xhigh',
    '--codex-worker', WORKER_MODEL,
  ], env);
  const codex = json(dir, ['router', 'handoff', '--host', 'codex'], env);
  assert.equal(codex.successor.routerModel.model, ROUTER_MODEL);
  assert.equal(codex.successor.routerModel.reasoning_effort, 'xhigh');
  assert.equal(codex.successor.routerModel.thoughtLevel, undefined);
  assert.equal(codex.successor.routerModel.hotSwitch, false);
  const successor = fs.readFileSync(codex.successor.promptFile, 'utf8');
  const remainder = fs.readFileSync(codex.remainder.path, 'utf8');
  const line = `下一任 Router 模型：${ROUTER_MODEL}（reasoning_effort: xhigh）。活着的父会话切不了模型，不要热切换。`;
  assert.equal(successor.split(line).length - 1, 1);
  assert.doesNotMatch(remainder, /下一任 Router 模型|admin-router/);
  assert.doesNotMatch(JSON.stringify(codex), /已切换/);

  const zcode = json(dir, ['router', 'handoff', '--host', 'zcode'], env);
  assert.equal(zcode.successor.routerModel, undefined);
  assert.doesNotMatch(fs.readFileSync(zcode.successor.promptFile, 'utf8'), /admin-router|reasoning_effort/);
});

test('skill names the spawn fields; UNIVERSAL stays free of the model record', () => {
  const skill = fs.readFileSync(path.join(root, 'skill', 'SKILL.md'), 'utf8');
  const dispatch = fs.readFileSync(path.join(root, 'skill', 'references', 'dispatch.md'), 'utf8');
  const universal = fs.readFileSync(path.join(root, 'skill', 'UNIVERSAL.md'), 'utf8');
  assert.match(skill, /露娜和当前管理员会话模型只做管理员/);
  assert.match(skill, /必须和该宿主的 router 模型不同/);
  assert.match(skill, /spawn_agent\(\{ fork_turns: "none", model: <worker 模型>, message: <短包> \}\)/);
  assert.match(skill, /team decide set --codex-router <model> --codex-worker <model>/);
  assert.match(dispatch, /--codex-router/);
  assert.match(dispatch, /--codex-worker/);
  assert.match(dispatch, /--codex-router-thought/);
  assert.match(dispatch, /--codex-worker-thought/);
  assert.match(dispatch, /--clear-codex-router/);
  assert.match(dispatch, /--clear-codex-worker/);
  assert.match(dispatch, /reasoning_effort/);
  assert.match(dispatch, /fork_turns: "none", model: "<worker model>", message: "<短包正文>"/);
  assert.match(dispatch, /不能是同一个字符串/);
  assert.doesNotMatch(universal, /露娜|reasoning_effort|--codex-worker|--zcode-worker/);
  const src = fs.readFileSync(path.join(root, 'src', 'ticket-dispatch.mjs'), 'utf8');
  assert.doesNotMatch(src, /spawn_agent\s*\(/);
  assert.doesNotMatch(src, /gpt-5|luna|露娜/i);
});
