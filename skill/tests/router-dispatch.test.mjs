/**
 * Router must spawn Worker — acceptance:
 * - ticket dispatch = create + assign + materialize PROMPT + handoff
 * - Codex/ChatGPT/Zcode path returns explicit paste instruction
 * - skill contract forbids Router self-execution wording
 * - dispatch proof never claims Router implements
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
  return spawnSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8', windowsHide: true });
}

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-router-dispatch-'));
  fs.mkdirSync(path.join(dir, '.git'));
  assert.equal(run(dir, ['init']).status, 0);
  assert.equal(run(dir, ['plan', 'router spawn']).status, 0);
  assert.equal(run(dir, ['confirm']).status, 0);
  return dir;
}

test('UNIVERSAL + SKILL: $pm default Router + ban list + dispatch flow', () => {
  const universal = fs.readFileSync(path.join(root, 'skill', 'UNIVERSAL.md'), 'utf8');
  const skill = fs.readFileSync(path.join(root, 'skill', 'SKILL.md'), 'utf8');
  for (const body of [universal, skill]) {
    assert.match(body, /\$pm|\/pm/);
    assert.match(body, /默认.*Router|Router（L1）|角色 = Router/i);
    assert.match(body, /禁止/);
    assert.match(body, /淘宝|仿真|业务/);
    assert.match(body, /ticket dispatch|dispatch/);
    assert.match(body, /ask-sponsor/);
  }
  assert.match(universal, /请新开 Worker 会话粘贴/);
  assert.doesNotMatch(skill, /默认角色\s*=\s*Worker/i);
});

test('ticket dispatch: create+assign+PROMPT+handoff; Router must not implement', () => {
  const dir = fixture();
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });
  const env = { ...process.env, HOME: home, USERPROFILE: home, TEAM_OPEN_DRY: '1' };

  const r = run(
    dir,
    [
      'ticket',
      'dispatch',
      '--title',
      '淘宝选型',
      '--goal',
      '列出候选配件',
      '--session',
      '淘宝选型',
      '--worker',
      'w-taobao',
      '--host',
      'chatgpt',
      '--mode',
      'manual',
    ],
    env,
  );
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const j = JSON.parse(r.stdout);

  assert.equal(j.ok, true);
  assert.equal(j.action, 'ticket.dispatch');
  assert.equal(j.role, 'router');
  assert.equal(j.routerMustNotImplement, true);
  assert.equal(j.mode, 'manual');
  assert.equal(j.ticket.id, 'T-001');
  assert.equal(j.ticket.status, 'assigned');
  assert.equal(j.ticket.assignment.workerId, 'w-taobao');
  assert.equal(j.ticket.assignment.sessionLabel, '淘宝选型');
  assert.equal(j.ticket.assignment.mode, 'manual');
  assert.equal(j.ticket.execution.mode, 'manual');
  assert.equal(j.ticket.execution.host, 'chatgpt');
  assert.equal(j.worker.sessionLabel, '淘宝选型');

  assert.ok(j.worker.promptFile);
  assert.ok(fs.existsSync(j.worker.promptFile));
  const prompt = fs.readFileSync(j.worker.promptFile, 'utf8');
  assert.match(prompt, /Worker|淘宝选型/);
  assert.match(prompt, /T-001/);
  assert.match(prompt, /执行模式: manual/);
  assert.match(prompt, /禁止亲自执行|非 Router|Router\/\$pm 会话禁止/i);

  assert.ok(j.handoff?.handoffFile);
  assert.ok(fs.existsSync(j.handoff.handoffFile));
  const handoffBody = fs.readFileSync(j.handoff.handoffFile, 'utf8');
  assert.match(handoffBody, /请新开 Worker 会话粘贴/);
  assert.match(handoffBody, /\$takeover/);
  assert.match(handoffBody, /ai-pet-handoff:/);

  assert.match(j.humanNext, /降级人工/);
  assert.match(j.humanNext, /请在 chatgpt 新开同名 Worker 会话/);
  assert.equal(j.spawn, false);

  // Router path must never claim self-execution steps
  const blob = JSON.stringify(j);
  assert.doesNotMatch(blob, /"routerAction"\s*:\s*"implement"/i);
  assert.doesNotMatch(j.humanNext, /我(先|去)?(实现|写代码|逛淘宝|开仿真)/);
  assert.ok(Array.isArray(j.routerDuty));
  assert.ok(j.routerDuty.some((d) => /禁止/i.test(d)));

  assert.ok(fs.existsSync(path.join(dir, '.team', 'dispatch-proof.json')));
  assert.ok(fs.existsSync(path.join(dir, '.team', 'handoff', 'TICKET-T-001.md')));

  const board = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'board.json'), 'utf8'));
  assert.ok(board.nodes.some((n) => n.id === 'w-taobao' && n.role === 'L3_executor'));
});

test('ticket dispatch --host codex --mode manual also requires paste next-step', () => {
  const dir = fixture();
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });
  const env = { ...process.env, HOME: home, USERPROFILE: home, TEAM_OPEN_DRY: '1' };
  assert.equal(run(dir, ['decide', 'set', '--codex-worker', 'vendor/exec-model'], env).status, 0);

  const r = run(
    dir,
    [
      'ticket',
      'dispatch',
      '--title',
      '仿真',
      '--session',
      '仿真Worker',
      '--host',
      'codex',
      '--mode',
      'manual',
    ],
    env,
  );
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const j = JSON.parse(r.stdout);
  assert.equal(j.routerMustNotImplement, true);
  assert.equal(j.mode, 'manual');
  assert.match(j.humanNext, /请在 codex 新开同名 Worker 会话/);
  assert.match(j.handoff.takeover, /\$takeover/);
  // 合并后 proof.launch 按执行模式给出（manual 不开窗）；原 host_cannot_open_window 语义 = 不开窗
  assert.equal(j.launch?.skipped, true);
  assert.equal(j.codex.fork_turns, 'none');
  assert.equal(j.codex.model, 'vendor/exec-model');
  assert.equal(j.codex.message, 'short-pack');
  assert.equal(j.spawn, false);
});

test('Router acceptance: dispatch output never narrates self-implementation', () => {
  const dir = fixture();
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });
  const env = { ...process.env, HOME: home, USERPROFILE: home, TEAM_OPEN_DRY: '1' };
  assert.equal(run(dir, ['decide', 'set', '--zcode-worker', 'vendor/exec-model'], env).status, 0);
  const r = run(
    dir,
    ['ticket', 'dispatch', '--title', '落地', '--session', '执行', '--host', 'zcode', '--dry-run'],
    env,
  );
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const text = r.stdout;
  // Forbidden Router self-claim patterns in machine output
  assert.doesNotMatch(text, /正在实现|我来写代码|开始改 src|打开淘宝|启动仿真环境/);
  assert.match(text, /routerMustNotImplement": true/);
  assert.match(text, /humanNext/);
});
