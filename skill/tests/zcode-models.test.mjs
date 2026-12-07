/**
 * Admin records Zcode router/worker models on decision.json.
 * Worker model projects to .zcode/agents/pm-worker.md.
 * Router model is one successor line, not a live-session switch.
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

const ROUTER_MODEL = 'acme/grok-4.5:xhigh';
const WORKER_MODEL = 'anthropic/claude-sonnet-4.5';

function run(cwd, args, env = process.env) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd,
    env,
    encoding: 'utf8',
    windowsHide: true,
  });
}

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-zcode-models-'));
  fs.mkdirSync(path.join(dir, '.git'));
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });
  const env = { ...process.env, HOME: home, USERPROFILE: home, TEAM_OPEN_DRY: '1' };
  assert.equal(run(dir, ['init'], env).status, 0);
  assert.equal(run(dir, ['plan', 'zcode models'], env).status, 0);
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

function agentFile(dir) {
  return path.join(dir, '.zcode', 'agents', 'pm-worker.md');
}

/** 预演回滚 .team 后 tickets.json 可能不存在：不存在按 0 计 */
function ticketCount(dir) {
  const file = path.join(dir, '.team', 'tickets.json');
  if (!fs.existsSync(file)) return 0;
  return JSON.parse(fs.readFileSync(file, 'utf8')).tickets.length;
}

function frontmatter(text) {
  const match = /^---\n([\s\S]*?)\n---\n$/.exec(text);
  assert.ok(match, text);
  const fields = {};
  const keys = [];
  for (const line of match[1].split('\n')) {
    const i = line.indexOf(':');
    assert.ok(i > 0, line);
    const key = line.slice(0, i);
    let value = line.slice(i + 1).trim();
    assert.equal(value[0], '"');
    assert.equal(value.at(-1), '"');
    value = value.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    fields[key] = value;
    keys.push(key);
  }
  return { fields, keys };
}

test('one decide set stores router and worker models whole', () => {
  const { dir, env } = fixture();
  const set = json(dir, [
    'decide', 'set',
    '--zcode-router', ROUTER_MODEL,
    '--zcode-router-thought', 'high',
    '--zcode-worker', WORKER_MODEL,
    '--zcode-worker-thought', 'medium',
  ], env);
  assert.equal(set.hotSwitch, false);
  assert.equal(set.workerAgent, '.zcode/agents/pm-worker.md');
  assert.equal(set.zcode.router.model, ROUTER_MODEL);
  assert.equal(set.zcode.router.thoughtLevel, 'high');
  assert.equal(set.zcode.worker.model, WORKER_MODEL);
  assert.equal(set.zcode.worker.thoughtLevel, 'medium');
  assert.doesNotMatch(JSON.stringify(set), /已切换|热切换成功/);

  const saved = policy(dir);
  assert.equal(saved.zcode.router.model, ROUTER_MODEL);
  assert.equal(saved.zcode.worker.model, WORKER_MODEL);
  assert.deepEqual(Object.keys(saved.zcode.router), ['model', 'thoughtLevel']);
  assert.deepEqual(Object.keys(saved.zcode.worker), ['model', 'thoughtLevel']);
  assert.equal(saved.providerId, undefined);
  assert.equal(saved.zcode.router.providerId, undefined);
  assert.equal(saved.zcode.router.modelId, undefined);
  assert.equal(saved.passLine, 4);

  const agent = fs.readFileSync(agentFile(dir), 'utf8');
  const parsed = frontmatter(agent);
  assert.deepEqual(parsed.keys, ['model', 'thoughtLevel']);
  assert.equal(parsed.fields.model, WORKER_MODEL);
  assert.equal(parsed.fields.thoughtLevel, 'medium');
  assert.doesNotMatch(agent, /reasoningLevel|providerId|modelId/);
  assert.equal(fs.existsSync(path.join(dir, '.zcode', 'agents', 'pm-router.md')), false);

  const before = fs.readFileSync(agentFile(dir), 'utf8');
  const quiet = json(dir, ['decide', 'set', '--pass-line', '2'], env);
  assert.equal(quiet.passLine, 2);
  assert.equal(quiet.zcode.worker.model, WORKER_MODEL);
  assert.equal(quiet.hotSwitch, false);
  assert.equal(fs.readFileSync(agentFile(dir), 'utf8'), before);
  assert.equal(policy(dir).zcode.router.model, ROUTER_MODEL);
  assert.equal(policy(dir).acceptanceThreshold, 'all-criteria');
});

test('worker model without thoughtLevel omits that field; aliases and splits are refused', () => {
  const { dir, env } = fixture();
  const spaced = 'vendor/model name';
  const set = json(dir, ['decide', 'set', '--zcode-worker', spaced], env);
  assert.equal(set.zcode.worker.model, spaced);
  assert.equal(set.zcode.worker.thoughtLevel, undefined);
  assert.equal(set.zcode.router, undefined);
  const parsed = frontmatter(fs.readFileSync(agentFile(dir), 'utf8'));
  assert.deepEqual(parsed.keys, ['model']);
  assert.equal(parsed.fields.model, spaced);

  const kept = json(dir, ['decide', 'set', '--zcode-worker', 'anthropic/claude-sonnet-4.5'], env);
  assert.equal(kept.zcode.worker.model, 'anthropic/claude-sonnet-4.5');
  assert.deepEqual(frontmatter(fs.readFileSync(agentFile(dir), 'utf8')).keys, ['model']);

  for (const alias of ['inherit', 'main', 'sonnet', 'opus', 'haiku', 'Sonnet']) {
    const r = run(dir, ['decide', 'set', '--zcode-router', alias], env);
    assert.notEqual(r.status, 0, alias);
    assert.match(r.stderr, /inherit、main、sonnet、opus、haiku/);
  }
  assert.equal(policy(dir).zcode.router, undefined);
  assert.equal(policy(dir).zcode.worker.model, 'anthropic/claude-sonnet-4.5');

  const thoughtOnly = run(dir, ['decide', 'set', '--zcode-router-thought', 'high'], env);
  assert.notEqual(thoughtOnly.status, 0);
  assert.match(thoughtOnly.stderr, /先写 Router 的 model/);

  const both = run(dir, ['decide', 'set', '--zcode-worker', 'other/model', '--clear-zcode-worker'], env);
  assert.notEqual(both.status, 0);
  assert.match(both.stderr, /不能同时写和清 Worker 模型/);
  assert.equal(policy(dir).zcode.worker.model, 'anthropic/claude-sonnet-4.5');
  assert.equal(fs.existsSync(agentFile(dir)), true);
});

test('clearing the worker model deletes pm-worker.md and zcode dispatch stops', () => {
  const { dir, env } = fixture();
  json(dir, [
    'decide', 'set',
    '--zcode-router', ROUTER_MODEL,
    '--zcode-worker', WORKER_MODEL,
    '--zcode-worker-thought', 'low',
  ], env);

  const dispatched = json(dir, [
    'ticket', 'dispatch',
    '--title', '切片',
    '--goal', '验收一条',
    '--session', '切片',
    '--worker', 'w-slice',
    '--host', 'zcode',
    '--dry-run',
  ], env);
  assert.equal(dispatched.worker.subagentType, 'pm-worker');
  assert.equal(dispatched.worker.agentFile, '.zcode/agents/pm-worker.md');
  assert.equal(dispatched.zcode.subagentType, 'pm-worker');
  assert.equal(dispatched.zcode.prompt, 'short-pack');
  assert.equal(dispatched.zcode.forkAssistant, false);
  assert.match(dispatched.humanNext, /subagent_type 用 pm-worker/);
  assert.match(dispatched.humanNext, /不要 forkAssistant/);
  const prompt = fs.readFileSync(dispatched.worker.promptFile, 'utf8');
  assert.match(prompt, /Agent 工具的 prompt（新会话 \/ executeTurn）/);
  assert.match(prompt, /不要 forkAssistant，不要 forkStableConversationAtMessage。/);
  assert.doesNotMatch(prompt, /subagent_type|pm-worker|forkAssistant\s*\(/);
  assert.doesNotMatch(prompt, new RegExp(WORKER_MODEL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.doesNotMatch(JSON.stringify(dispatched), /forkAssistant\s*\(/);

  const cursor = json(dir, [
    'ticket', 'dispatch',
    '--title', '光标',
    '--session', '光标',
    '--host', 'cursor',
    '--dry-run',
  ], env);
  assert.equal(cursor.worker.subagentType, undefined);
  assert.equal(cursor.zcode, undefined);
  assert.doesNotMatch(cursor.humanNext, /pm-worker/);

  const cleared = json(dir, ['decide', 'set', '--clear-zcode-worker'], env);
  assert.equal(cleared.workerAgent, null);
  assert.equal(cleared.hotSwitch, false);
  assert.equal(cleared.zcode.router.model, ROUTER_MODEL);
  assert.equal(cleared.zcode.worker, undefined);
  assert.equal(fs.existsSync(agentFile(dir)), false);

  const ticketsBefore = ticketCount(dir);
  const again = run(dir, [
    'ticket', 'dispatch',
    '--title', '继承',
    '--session', '继承',
    '--host', 'zcode',
    '--dry-run',
  ], env);
  assert.notEqual(again.status, 0);
  assert.match(again.stderr, /还没选执行模型/);
  assert.match(again.stderr, /--zcode-worker/);
  assert.match(again.stderr, /general-purpose/);
  assert.equal(ticketCount(dir), ticketsBefore);
  const cursorAfter = json(dir, [
    'ticket', 'dispatch',
    '--title', '光标仍可派',
    '--session', '光标仍可派',
    '--host', 'cursor',
    '--dry-run',
  ], env);
  assert.equal(cursorAfter.zcode, undefined);
  assert.equal(cursorAfter.worker.subagentType, undefined);

  const noRouter = json(dir, ['decide', 'set', '--clear-zcode-router'], env);
  assert.equal(noRouter.zcode, null);
  assert.equal(policy(dir).zcode, undefined);
});

test('router and worker models cannot be the same string', () => {
  const { dir, env } = fixture();
  json(dir, ['decide', 'set', '--zcode-router', ROUTER_MODEL], env);
  const same = run(dir, ['decide', 'set', '--zcode-worker', ROUTER_MODEL], env);
  assert.notEqual(same.status, 0);
  assert.match(same.stderr, /不能是同一个字符串/);
  assert.equal(policy(dir).zcode.worker, undefined);
  assert.equal(fs.existsSync(agentFile(dir)), false);
  const both = run(dir, [
    'decide', 'set',
    '--zcode-router', WORKER_MODEL,
    '--zcode-worker', WORKER_MODEL,
  ], env);
  assert.notEqual(both.status, 0);
  assert.equal(policy(dir).zcode.router.model, ROUTER_MODEL);
  assert.equal(fs.existsSync(agentFile(dir)), false);
});

test('router model is one successor line and does not change the live remainder', () => {
  const { dir, env } = fixture();
  json(dir, ['decide', 'set', '--zcode-worker', WORKER_MODEL], env);
  const workerOnly = json(dir, ['router', 'handoff', '--host', 'zcode'], env);
  assert.equal(workerOnly.successor.routerModel, undefined);
  const workerSuccessor = fs.readFileSync(workerOnly.successor.promptFile, 'utf8');
  assert.doesNotMatch(workerSuccessor, /下一任 Router 模型/);
  assert.equal(workerSuccessor.split('executeTurn').length - 1, 1);

  json(dir, [
    'decide', 'set',
    '--zcode-router', ROUTER_MODEL,
    '--zcode-router-thought', 'xhigh',
  ], env);
  const zcode = json(dir, ['router', 'handoff', '--host', 'zcode'], env);
  assert.equal(zcode.successor.routerModel.model, ROUTER_MODEL);
  assert.equal(zcode.successor.routerModel.thoughtLevel, 'xhigh');
  assert.equal(zcode.successor.routerModel.hotSwitch, false);
  assert.equal(zcode.canDropHistory, false);
  assert.equal(zcode.oldRouterStops, true);
  const successor = fs.readFileSync(zcode.successor.promptFile, 'utf8');
  const remainder = fs.readFileSync(zcode.remainder.path, 'utf8');
  const line = `下一任 Router 模型：${ROUTER_MODEL}（thoughtLevel: xhigh）。活着的父会话切不了模型，不要热切换。`;
  assert.equal(successor.split(line).length - 1, 1);
  assert.doesNotMatch(remainder, /下一任 Router 模型|热切换|grok-4\.5/);
  assert.equal(successor.split('executeTurn').length - 1, 1);
  assert.doesNotMatch(successor, /forkAssistant\s*\(|已切换/);
  assert.doesNotMatch(JSON.stringify(zcode), /已切换/);

  const codex = json(dir, ['router', 'handoff', '--host', 'codex'], env);
  assert.equal(codex.successor.routerModel, undefined);
  const codexSuccessor = fs.readFileSync(codex.successor.promptFile, 'utf8');
  const codexRemainder = fs.readFileSync(codex.remainder.path, 'utf8');
  assert.doesNotMatch(codexSuccessor, /下一任 Router 模型|grok-4\.5/);
  assert.equal(codexRemainder, remainder);

  json(dir, ['decide', 'set', '--zcode-router', 'plain/router-model'], env);
  const plain = json(dir, ['router', 'handoff', '--host', 'zcode'], env);
  assert.equal(plain.successor.routerModel.thoughtLevel, undefined);
  assert.equal(plain.successor.routerModel.hotSwitch, false);
  const plainText = fs.readFileSync(plain.successor.promptFile, 'utf8');
  assert.match(plainText, /下一任 Router 模型：plain\/router-model。活着的父会话切不了模型，不要热切换。/);
  assert.doesNotMatch(plainText, /thoughtLevel/);
  assert.doesNotMatch(fs.readFileSync(plain.remainder.path, 'utf8'), /plain\/router-model/);
});

test('skill dispatch stays short; command and fields live in dispatch.md, not UNIVERSAL', () => {
  const skill = fs.readFileSync(path.join(root, 'skill', 'SKILL.md'), 'utf8');
  const dispatch = fs.readFileSync(path.join(root, 'skill', 'references', 'dispatch.md'), 'utf8');
  const universal = fs.readFileSync(path.join(root, 'skill', 'UNIVERSAL.md'), 'utf8');
  assert.match(skill, /subagent_type` 用 `pm-worker`/);
  assert.match(skill, /不要退回 general-purpose/);
  assert.match(skill, /露娜/);
  assert.match(skill, /禁止 `forkAssistant`/);
  assert.match(skill, /team decide set --zcode-router <model> --zcode-worker <model>/);
  assert.match(skill, /不能热切换/);
  assert.match(dispatch, /--zcode-router/);
  assert.match(dispatch, /--zcode-worker/);
  assert.match(dispatch, /--zcode-router-thought/);
  assert.match(dispatch, /--zcode-worker-thought/);
  assert.match(dispatch, /--clear-zcode-worker/);
  assert.match(dispatch, /thoughtLevel/);
  assert.match(dispatch, /providerId/);
  assert.match(dispatch, /subagent_type` 用 `pm-worker`/);
  assert.match(dispatch, /不要热切换/);
  assert.match(dispatch, /不改成工作流/);
  assert.doesNotMatch(universal, /pm-worker|--zcode-worker|thoughtLevel|露娜|reasoning_effort|--codex-worker/);
});
