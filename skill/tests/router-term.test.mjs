/**
 * Router term writes an in-session remainder and a successor pack.
 * Neither file is a status dump, a parent transcript, or a model summary.
 * Codex text requires fork_turns "none". Zcode uses the Agent prompt and never forks.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  NO_SUMMARIZER,
  ROUTER_TERM_MAX_REPORTS,
  STOP_QUOTING,
} from '../../src/router-term.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = path.join(root, 'skill', 'scripts', 'team.mjs');

function run(cwd, args, env = process.env) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd,
    env,
    encoding: 'utf8',
    windowsHide: true,
  });
}

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-router-term-'));
  fs.mkdirSync(path.join(dir, '.git'));
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });
  const env = { ...process.env, HOME: home, USERPROFILE: home, TEAM_OPEN_DRY: '1' };
  const ok = (args) => {
    const r = run(dir, args, env);
    assert.equal(r.status, 0, `${args.join(' ')}\n${r.stderr}\n${r.stdout}`);
    return r;
  };
  ok(['init']);
  ok(['intake', '--goal', '任期章程目标甲', '--accept', '验收甲']);
  ok(['decide', 'feasibility']);
  ok(['modules', 'plan', '--title', 'open-slice', '--deliverable', 'src/open.mjs']);
  ok(['modules', 'plan', '--title', 'done-slice', '--deliverable', 'src/done.mjs']);
  ok(['status', '--json']);
  ok(['confirm']);
  // 不用 --dry-run：合入后预演会回滚 .team，工单不落盘；TEAM_OPEN_DRY=1 已抑制进程与工作树
  ok(['modules', 'dispatch', '--host', 'cursor', '--no-spawn']);
  fs.writeFileSync(
    path.join(dir, '.team', 'dsh-open', 'chatter.md'),
    'WORKER_CHATTER_MARKER\n父会话转录如下：不要把这段带进下一任。\n',
    'utf8',
  );
  ok(['ticket', 'report', '--id', 'T-001', '--kind', 'progress', '--conclusion', '旧结论不该出现']);
  ok(['ticket', 'report', '--id', 'T-001', '--kind', 'progress', '--conclusion', '新结论留在卡上']);
  ok(['decide', 'accept', '--module', 'm-done-slice', '--met', '验收甲', '--conclusion', '已验收不进包']);
  ok(['ticket', 'create', '--id', 'T-009', '--title', '丢掉']);
  ok(['ticket', 'report', '--id', 'T-009', '--kind', 'dropped', '--conclusion', '丢掉的结论丙']);
  ok(['status', '--json']);
  return { dir, env };
}

function handoff(dir, env, host) {
  const r = run(dir, ['router', 'handoff', '--host', host], env);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const proof = JSON.parse(r.stdout);
  const remainder = fs.readFileSync(proof.remainder.path, 'utf8');
  const successor = fs.readFileSync(proof.successor.promptFile, 'utf8');
  const slotPrompt = fs.readFileSync(path.join(proof.successor.dshSlot, 'PROMPT.md'), 'utf8');
  return { proof, stdout: r.stdout, remainder, successor, slotPrompt };
}

function assertSharedBody(text, seq) {
  assert.match(text, /任期章程目标甲/);
  assert.match(text, /## 章程/);
  assert.match(text, /## 未完成 Ticket/);
  assert.match(text, /T-001 in-progress 新结论留在卡上/);
  assert.doesNotMatch(text, /旧结论不该出现/);
  assert.doesNotMatch(text, /已验收不进包/);
  assert.doesNotMatch(text, /T-002/);
  assert.doesNotMatch(text, /丢掉的结论丙/);
  assert.match(text, new RegExp(`seq: ${seq}`));
  assert.match(text, /游标：\.team\/sponsor-handoff\.json/);
  assert.match(text, /赞助人文件：\.team\/handoff\/SPONSOR-/);
  assert.doesNotMatch(text, /schemaVersion/);
  assert.doesNotMatch(text, /personQueue/);
  assert.doesNotMatch(text, /"writebacks"/);
  assert.doesNotMatch(text, /跨宿主行为契约/);
  assert.doesNotMatch(text, /WORKER_CHATTER_MARKER/);
  assert.doesNotMatch(text, /父会话转录如下/);
  assert.doesNotMatch(text, /Router dispatched/);
}

test('handoff writes the remainder and the successor pack from the same three fields', () => {
  const { dir, env } = fixture();
  const seq = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'sponsor-handoff.json'), 'utf8')).seq;
  assert.ok(seq >= 1);

  const before = fs.readFileSync(path.join(dir, '.team', 'opened-sessions.json'), 'utf8');
  const codex = handoff(dir, env, 'codex');
  const after = fs.readFileSync(path.join(dir, '.team', 'opened-sessions.json'), 'utf8');
  assert.equal(after, before);

  assert.equal(codex.proof.action, 'router.handoff');
  assert.equal(codex.proof.apply, 'successor');
  assert.equal(codex.proof.oldRouterStops, true);
  assert.equal(codex.proof.canDropHistory, false);
  assert.equal(codex.proof.term.maxReports, ROUTER_TERM_MAX_REPORTS);
  assert.equal(codex.proof.term.due, false);
  assert.equal(codex.proof.term.tokenCounter, false);
  assert.equal(codex.proof.term.trigger, 'explicit');
  assert.equal(codex.proof.sponsorSeq, seq);
  assert.equal(codex.successor, codex.slotPrompt);
  assert.doesNotMatch(codex.stdout, /任期章程目标甲/);

  for (const text of [codex.remainder, codex.successor]) assertSharedBody(text, seq);

  assert.match(codex.remainder, new RegExp(STOP_QUOTING.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(codex.remainder, /不调用摘要模型/);
  assert.match(codex.remainder, /继续当 Router/);
  assert.doesNotMatch(codex.remainder, /fork_turns/);
  assert.doesNotMatch(codex.remainder, /spawn_agent/);
  assert.doesNotMatch(codex.remainder, /executeTurn/);
  assert.doesNotMatch(codex.remainder, /forkAssistant/);

  assert.match(codex.successor, /旧 Router 停止，不再派工/);
  assert.match(codex.successor, /本文件是新会话的首条消息/);
  assert.match(codex.successor, /fork_turns:\s*"none"/);
  assert.match(codex.successor, /spawn_agent/);
  assert.match(codex.successor, /缺省 all/);
  assert.doesNotMatch(codex.successor, /fork_turns:\s*"all"/);
  assert.match(codex.successor, /不要读 UNIVERSAL\.md，也不要读 SKILL\.md。/);
  assert.match(codex.successor, /不要 fork，也不要复制父会话转录。/);
  assert.equal(codex.successor.split('fork_turns: "none"').length - 1, 1);
  assert.equal(codex.proof.successor.rel, '.team/dsh-open/router-next.md');
  assert.equal(codex.proof.remainder.rel, '.team/router-remainder.md');

  const zcode = handoff(dir, env, 'zcode');
  assert.equal(zcode.remainder, codex.remainder);
  assert.equal(zcode.proof.apply, 'successor');
  assert.equal(zcode.proof.oldRouterStops, true);
  assert.match(zcode.successor, /Agent 工具的 prompt（新会话 \/ executeTurn）/);
  assert.match(zcode.successor, /不要 forkAssistant，不要 forkStableConversationAtMessage。/);
  assert.match(zcode.successor, /旧 Router 停止/);
  assert.doesNotMatch(zcode.successor, /fork_turns/);
  assert.equal(zcode.successor.split('executeTurn').length - 1, 1);
  assertSharedBody(zcode.successor, seq);

  const cursor = handoff(dir, env, 'cursor');
  assert.equal(cursor.proof.apply, 'self-clean');
  assert.equal(cursor.proof.canDropHistory, true);
  assert.equal(cursor.proof.oldRouterStops, false);
  assert.equal(cursor.proof.successorStillWritten, true);
  assert.match(cursor.proof.next, /router-remainder\.md/);
  assert.match(cursor.remainder, new RegExp(STOP_QUOTING.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(cursor.successor, /本文件是新会话的首条消息/);
  assert.match(cursor.successor, /旧 Router 停止/);
  assert.doesNotMatch(cursor.successor, /fork_turns/);
  assert.doesNotMatch(cursor.successor, /spawn_agent/);
  assert.doesNotMatch(cursor.successor, /executeTurn/);
  assert.doesNotMatch(cursor.successor, /forkAssistant/);
  assert.doesNotMatch(cursor.successor, /forkStableConversationAtMessage/);
  assertSharedBody(cursor.successor, seq);
  assertSharedBody(cursor.remainder, seq);
});

test('term is the kept-report count, and an early handoff still writes both files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-router-term-count-'));
  fs.mkdirSync(path.join(dir, '.git'));
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  assert.equal(run(dir, ['init'], env).status, 0);
  fs.writeFileSync(path.join(dir, '.team', 'CHARTER.md'), '# 章程\n\n目标：计数章程\n', 'utf8');

  function seed(n) {
    const reports = Array.from({ length: n }, (_, i) => ({
      kind: 'progress',
      stage: 'in-progress',
      conclusion: `r${i}`,
      gap: '',
      deliverable: '',
      summary: `r${i}`,
    }));
    fs.writeFileSync(path.join(dir, '.team', 'tickets.json'), JSON.stringify({
      version: 1,
      tickets: [{ id: 'T-100', title: 'bulk', status: 'working', reports }],
    }));
  }

  seed(ROUTER_TERM_MAX_REPORTS - 1);
  const early = handoff(dir, env, 'codex');
  assert.equal(early.proof.term.due, false);
  assert.equal(early.proof.term.keptReports, ROUTER_TERM_MAX_REPORTS - 1);
  assert.equal(early.proof.term.maxReports, 24);
  assert.match(early.remainder, /计数章程/);
  assert.match(early.successor, /T-100 in-progress r22/);
  assert.doesNotMatch(early.successor, /\br0\b/);
  assert.doesNotMatch(early.remainder, /\br0\b/);

  seed(ROUTER_TERM_MAX_REPORTS);
  const due = handoff(dir, env, '');
  assert.equal(due.proof.term.due, true);
  assert.equal(due.proof.term.keptReports, ROUTER_TERM_MAX_REPORTS);
  assert.equal(due.proof.apply, 'successor');
  assert.equal(due.proof.oldRouterStops, true);
  assert.equal(due.proof.term.tokenCounter, false);
  assert.match(due.successor, /T-100 in-progress r23/);
  assert.doesNotMatch(due.successor, /\br0\b/);
  assert.match(due.remainder, /seq: 0/);
  assert.match(due.remainder, /赞助人文件：（尚无）/);
});

test('skill states the term trigger, the self-clean rule, and the host lines', () => {
  const skill = fs.readFileSync(path.join(root, 'skill', 'SKILL.md'), 'utf8');
  const universal = fs.readFileSync(path.join(root, 'skill', 'UNIVERSAL.md'), 'utf8');
  for (const body of [skill, universal]) {
    assert.match(body, /team router handoff/);
    assert.match(body, new RegExp(`ROUTER_TERM_MAX_REPORTS\` = ${ROUTER_TERM_MAX_REPORTS}`));
    assert.match(body, /\.team\/router-remainder\.md/);
    assert.match(body, /\.team\/dsh-open\/router-next\.md/);
    assert.match(body, /fork_turns:\s*"none"/);
    assert.match(body, /executeTurn/);
    assert.match(body, /不要 `?forkAssistant/);
    assert.match(body, new RegExp(STOP_QUOTING.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(body, /不调用摘要模型/);
    assert.match(body, /没有宿主 token 计数器/);
    assert.doesNotMatch(body, /fork_turns:\s*"all"/);
  }
  assert.equal(NO_SUMMARIZER, '不调用摘要模型。');
  const src = fs.readFileSync(path.join(root, 'src', 'router-term.mjs'), 'utf8');
  assert.doesNotMatch(src, /buildStatusJson/);
  assert.doesNotMatch(src, /spawn_agent\s*\(/);
  assert.doesNotMatch(src, /forkAssistant\s*\(/);
  assert.doesNotMatch(src, /forkStableConversationAtMessage\s*\(/);
  assert.doesNotMatch(src, /fetch\s*\(/);
  assert.doesNotMatch(src, /deepseek|COMPACT_PROMPT|openai/i);
});
