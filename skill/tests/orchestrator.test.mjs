/**
 * Router orchestrator: admin decisions, task board, short writebacks.
 * Sponsor interrupts: plan-confirm, over-line decision, accept gap.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildStatusBrief, renderStatusBrief } from '../../src/status-brief.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = path.join(root, 'skill', 'scripts', 'team.mjs');

function run(cwd, args, env = process.env) {
  return spawnSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8' });
}

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-orch-'));
  fs.mkdirSync(path.join(dir, '.git'));
  assert.equal(run(dir, ['init']).status, 0);
  return dir;
}

function json(cwd, args, env) {
  const r = run(cwd, args, env);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return JSON.parse(r.stdout);
}

function homeEnv(dir) {
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });
  return {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    TEAM_OPEN_DRY: '1',
    TEAM_SPONSOR_HANDOFF: '1',
  };
}

function sponsorNames(dir, home) {
  const names = [];
  const local = path.join(dir, '.team', 'handoff');
  const cache = path.join(home, '.handoff', 'cache');
  if (fs.existsSync(local)) {
    names.push(...fs.readdirSync(local).filter((n) => n.startsWith('SPONSOR-')));
  }
  if (fs.existsSync(cache)) {
    names.push(...fs.readdirSync(cache).filter((n) => n.startsWith('HANDOFF-SPONSOR-')));
  }
  return names.sort();
}

test('UNIVERSAL + SKILL: admin gates, short writeback, three interrupts', () => {
  const universal = fs.readFileSync(path.join(root, 'skill', 'UNIVERSAL.md'), 'utf8');
  const skill = fs.readFileSync(path.join(root, 'skill', 'SKILL.md'), 'utf8');
  for (const body of [universal, skill]) {
    assert.match(body, /intake/);
    assert.match(body, /decide feasibility|feasibility/);
    assert.match(body, /modules plan|modules dispatch/);
    assert.match(body, /deliver pack/);
    assert.match(body, /decision\.json/);
    assert.match(body, /writebacks|短回写|短结构/);
    assert.match(body, /queued/);
    assert.match(body, /plan-confirm|确认计划/);
  }
  assert.match(universal, /禁止回灌|不得回灌|禁止把实现|读实现 diff/);
  assert.match(universal, /sponsor-gate/);
  assert.match(universal, /deliverable-ready/);
  assert.match(universal, /心跳/);
  assert.match(skill, /passLine/);
  assert.match(skill, /all-criteria/);
});

test('intake once, scan stays out of src, modules are children of the goal', () => {
  const dir = fixture();
  const src = path.join(dir, 'src', 'keep.mjs');
  fs.mkdirSync(path.dirname(src), { recursive: true });
  fs.writeFileSync(src, 'export const n = 1;\n');
  const before = fs.readFileSync(src, 'utf8');

  const intake = json(dir, ['intake', '--goal', '做一个可验收的切片', '--accept', '结果可核对']);
  assert.equal(intake.confirmed, false);
  assert.equal(intake.routerMustNotImplement, true);
  assert.equal(run(dir, ['confirm']).status, 0);
  const revised = json(dir, ['intake', '--revise', '--goal', '做一个可验收的切片', '--accept', '结果可核对']);
  assert.equal(revised.confirmed, false);

  const scan = json(dir, ['scan']);
  assert.equal(fs.readFileSync(src, 'utf8'), before);
  assert.ok(fs.existsSync(path.join(dir, '.team', 'ARCHITECTURE.md')));
  assert.ok(scan.gaps.some((g) => /测试/.test(g)));
  assert.doesNotMatch(scan.summary, /\n/);
  fs.writeFileSync(path.join(dir, 'README.md'), '# x\n');
  fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'tests', 'a.test.mjs'), 'test\n');
  const again = json(dir, ['scan']);
  assert.equal(again.gaps.some((g) => /测试/.test(g)), false);

  json(dir, ['decide', 'feasibility', '--verdict', 'do', '--reason', '范围清楚']);
  const planned = json(dir, ['modules', 'plan', '--title', '切片甲', '--deliverable', 'src/keep.mjs']);
  assert.equal(planned.module.status, 'queued');
  fs.writeFileSync(path.join(dir, 'src', 'context.mjs'), 'export const context = true;\n');
  const scoped = json(dir, ['modules', 'plan', '--title', '范围模块', '--paths', 'src/**,skill/scripts/team.mjs', '--read', 'src/context.mjs']);
  assert.deepEqual(scoped.module.paths, ['src/**', 'skill/scripts/team.mjs']);
  assert.equal(scoped.module.readPath, 'src/context.mjs');
  assert.notEqual(run(dir, ['modules', 'plan', '--title', '坏写集', '--paths', '../outside.mjs']).status, 0);
  assert.notEqual(run(dir, ['modules', 'plan', '--title', '坏读取', '--read', 'missing.mjs']).status, 0);
  json(dir, ['modules', 'plan', '--title', '切片乙', '--deliverable', 'src/b.mjs', '--deps', '切片甲']);
  const listed = json(dir, ['modules', 'list']);
  assert.equal(listed.parent.id, 'goal');
  assert.equal(listed.parent.status, 'queued');
  assert.equal(listed.modules.length, 3);
  assert.ok(listed.modules.every((m) => m.parentId === 'goal'));
  assert.deepEqual(listed.modules.find((m) => m.id === 'm-切片乙').deps, ['m-切片甲']);
});

test('three sponsor interrupts only; under-line requests stay with the admin', () => {
  const dir = fixture();
  json(dir, ['intake', '--goal', '交付切片', '--accept', '结果可核对', '--accept', '路径存在']);
  const feas = json(dir, ['decide', 'feasibility']);
  assert.equal(feas.verdict, 'do');
  assert.equal(feas.escalated, false);
  json(dir, ['modules', 'plan', '--title', '甲', '--deliverable', 'src/a.mjs']);
  const waiting = json(dir, ['status', '--json']);
  assert.ok(waiting.personQueue.some((p) => p.interrupt === 'plan-confirm'));
  assert.equal(waiting.personQueue.filter((p) => p.source !== 'engage').length, 1);
  const brief = json(dir, ['status', '--brief', '--json']);
  assert.equal(brief.progress.queued, 1);
  assert.equal(brief.attention.decisions.items[0].kind, 'plan-confirm');
  assert.doesNotMatch(JSON.stringify(brief), /personQueue|longform|writebacks/);
  assert.match(run(dir, ['status', '--brief']).stdout, /待你处理 · 交付切片 · 确认一次计划/);

  const dont = json(dir, ['decide', 'feasibility', '--verdict', 'dont', '--reason', '先不做']);
  assert.equal(dont.verdict, 'dont');
  assert.equal(dont.escalated, false);
  json(dir, ['decide', 'feasibility', '--verdict', 'do', '--reason', '改为做']);

  const blocked = run(dir, ['modules', 'dispatch', '--dry-run']);
  assert.notEqual(blocked.status, 0);
  assert.match(blocked.stderr, /章程未确认/);
  assert.equal(run(dir, ['confirm']).status, 0);
  const after = json(dir, ['status', '--json']);
  assert.equal(after.personQueue.some((p) => p.interrupt === 'plan-confirm'), false);

  const lease = json(dir, ['decide', 'request', '--module', 'm-甲', '--kind', 'lease', '--summary', '续租 src/a.mjs']);
  assert.equal(lease.verdict, 'pending-admin');
  assert.equal(lease.escalated, false);
  const approved = json(dir, ['decide', 'request', '--id', lease.id, '--verdict', 'approve', '--reason', '准予续租']);
  assert.equal(approved.verdict, 'approve');
  const still = json(dir, ['status', '--json']);
  assert.equal(still.personQueue.some((p) => p.interrupt === 'decision-escalation'), false);

  const line = json(dir, ['decide', 'feasibility', '--verdict', 'do', '--reason', '要删数据', '--irreversible']);
  assert.equal(line.verdict, 'pending-sponsor');
  assert.equal(line.interrupt, 'decision-escalation');
  const escalated = json(dir, ['status', '--json']);
  assert.ok(escalated.personQueue.some((p) => p.interrupt === 'decision-escalation'));

  json(dir, ['decide', 'set', '--pass-line', '2']);
  const scope = json(dir, ['decide', 'request', '--module', 'm-甲', '--kind', 'out-of-scope', '--summary', '要改包清单']);
  assert.equal(scope.escalated, true);
  const quiet = json(dir, ['decide', 'set', '--pass-line', '4']);
  assert.equal(quiet.passLine, 4);
  const policy = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'decision.json'), 'utf8'));
  assert.ok(policy.mustAsk.includes('irreversible'));
  assert.equal(policy.acceptanceThreshold, 'all-criteria');
});

test('brief counts linked work once and bounds the list of urgent items', () => {
  const tickets = Array.from({ length: 6 }, (_, i) => ({
    id: 'T-' + i,
    title: '工单 ' + i,
    status: 'blocked',
  }));
  const brief = buildStatusBrief({
    repo: { name: 'Fixture' },
    board: { parent: { title: '交付 PM' } },
    modules: [{ id: 'm-a', ticketId: 'T-0', title: '模块甲', status: 'in-progress', gap: '缺验收材料' }],
    writebacks: [{ ticketId: 'T-1', stage: 'in-progress', gap: '缺权限' }],
    personQueue: [
      { id: 'D-1', ticketId: 'T-1', waitingOn: 'sponsor', kind: 'decision-escalation', question: '确认范围' },
      { id: 'E-1', title: '待交回', waitingOn: 'vendor' },
      { id: 'E-2', title: '交回测试', waitingOn: 'sponsor-in', kind: 'engage-returned' },
    ],
  }, tickets);
  assert.equal(brief.progress['in-progress'], 6);
  assert.equal(brief.attention.blocked.remaining, 2);
  assert.equal(brief.attention.decisions.items[0].title, '工单 1');
  assert.equal(brief.attention.returned.items[0].title, '交回测试');
  const text = renderStatusBrief(brief);
  assert.match(text, /阻塞 · 模块甲 · 缺验收材料/);
  assert.match(text, /阻塞另有 2 项/);
  assert.doesNotMatch(text, /T-1|待交回/);
});

test('dispatch one worker per module; accept gap bounces, reached packs; parent waits', () => {
  const dir = fixture();
  const env = homeEnv(dir);
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'a.mjs'), 'export const a = 1;\n');
  const gitInit = spawnSync('git', ['-C', dir, 'init', '--quiet', '--initial-branch=main'], { encoding: 'utf8' });
  assert.equal(gitInit.status, 0, gitInit.stderr);
  assert.equal(spawnSync('git', ['-C', dir, 'config', 'user.name', 'Test'], { encoding: 'utf8' }).status, 0);
  assert.equal(spawnSync('git', ['-C', dir, 'config', 'user.email', 'test@example.invalid'], { encoding: 'utf8' }).status, 0);
  assert.equal(spawnSync('git', ['-C', dir, 'add', 'src/a.mjs'], { encoding: 'utf8' }).status, 0);
  assert.equal(spawnSync('git', ['-C', dir, 'commit', '--quiet', '-m', 'fixture'], { encoding: 'utf8' }).status, 0);
  json(dir, ['intake', '--goal', '两个切片', '--accept', '结果可核对'], env);
  json(dir, ['decide', 'feasibility', '--verdict', 'do', '--reason', '做'], env);
  json(dir, ['atlas', 'scan', '--json'], env);
  json(dir, ['atlas', 'set', '--path', 'src/a.mjs', '--f', '模块入口', '--s', '导出 a 是验收接口'], env);
  json(dir, ['modules', 'plan', '--title', '甲', '--deliverable', 'src/a.mjs', '--paths', 'src/a.mjs', '--read', 'src/a.mjs'], env);
  json(dir, ['modules', 'plan', '--title', '乙', '--deliverable', 'src/b.mjs', '--deps', '甲'], env);
  assert.equal(run(dir, ['confirm'], env).status, 0);
  const dispatched = json(dir, ['modules', 'dispatch', '--host', 'chatgpt', '--mode', 'manual', '--force'], env);
  assert.equal(dispatched.routerMustNotImplement, true);
  assert.equal(dispatched.dispatched.length, 2);
  assert.equal(dispatched.dispatched[0].mode, 'manual');
  const workerBrief = JSON.parse(fs.readFileSync(dispatched.dispatched[0].briefFile, 'utf8'));
  assert.deepEqual(workerBrief.workspace.writeSet, ['src/a.mjs']);
  assert.equal(workerBrief.ticket.readPath, 'src/a.mjs');
  assert.equal(workerBrief.codeContext.source, '.team/atlas.jsonl');
  assert.ok(workerBrief.codeContext.files.some((entry) => entry.path === 'src/a.mjs' && /模块入口/.test(entry.role)));
  assert.equal(dispatched.dispatched[0].sessionLabel, '甲');
  assert.equal(dispatched.dispatched[1].sessionLabel, '乙');
  assert.notEqual(dispatched.dispatched[0].workerId, dispatched.dispatched[1].workerId);
  assert.doesNotMatch(JSON.stringify(dispatched), /diff --git|我来写|正在实现/);

  const board = json(dir, ['status', '--json'], env);
  assert.equal(board.modules.every((m) => m.status === 'in-progress'), true);
  assert.equal(board.board.parent.status, 'in-progress');
  assert.ok(board.longform.includes('.team/CHARTER.md'));
  assert.equal(board.modules.some((m) => m.status === 'done'), false);

  const ids = dispatched.dispatched.map((d) => d.ticketId);
  json(dir, ['ticket', 'report', '--id', ids[0], '--kind', 'ready', '--conclusion', '甲可核对', '--deliverable', 'src/a.mjs'], env);
  const gap = json(dir, ['decide', 'accept', '--module', 'm-甲', '--missing', '结果未核对'], env);
  assert.equal(gap.verdict, 'gap');
  assert.equal(gap.interrupt, 'accept-gap');
  assert.doesNotMatch(gap.gap, /\n/);
  const bounced = json(dir, ['status', '--json'], env);
  const modA = bounced.modules.find((m) => m.id === 'm-甲');
  assert.equal(modA.status, 'in-progress');
  assert.ok(modA.gap);
  assert.equal(bounced.board.parent.status === 'done', false);
  assert.ok(bounced.personQueue.some((p) => p.interrupt === 'accept-gap'));
  const early = json(dir, ['deliver', 'pack'], env);
  assert.equal(early.modules.some((m) => m.id === 'm-甲'), false);
  assert.doesNotMatch(JSON.stringify(early), /diff --git/);

  json(dir, ['decide', 'accept', '--module', 'm-甲', '--met', '结果可核对', '--deliverable', 'src/a.mjs'], env);
  const mid = json(dir, ['status', '--json'], env);
  assert.equal(mid.modules.find((m) => m.id === 'm-甲').status, 'done');
  assert.notEqual(mid.board.parent.status, 'done');
  assert.equal(mid.personQueue.some((p) => p.interrupt === 'accept-gap'), false);
  json(dir, ['ticket', 'report', '--id', ids[1], '--kind', 'ready', '--conclusion', '乙可核对'], env);
  json(dir, ['decide', 'accept', '--module', 'm-乙', '--met', '结果可核对'], env);
  const done = json(dir, ['status', '--json'], env);
  assert.equal(done.board.parent.status, 'done');
  const pack = json(dir, ['deliver', 'pack'], env);
  assert.ok(pack.modules.some((m) => m.id === 'm-甲'));
  assert.ok(pack.paths.includes('src/a.mjs'));
  assert.ok(pack.paths.includes('.team/DELIVER.md'));
});

test('canceled child does not block the parent', () => {
  const dir = fixture();
  const env = homeEnv(dir);
  json(dir, ['intake', '--goal', '可取消', '--accept', '结果可核对'], env);
  json(dir, ['decide', 'feasibility', '--verdict', 'narrow', '--reason', '只留一条'], env);
  json(dir, ['modules', 'plan', '--title', '留', '--deliverable', 'docs/x.md'], env);
  json(dir, ['modules', 'plan', '--title', '弃', '--deliverable', 'docs/y.md'], env);
  assert.equal(run(dir, ['confirm'], env).status, 0);
  json(dir, ['modules', 'dispatch', '--no-spawn'], env);
  json(dir, ['modules', 'cancel', '--id', 'm-弃'], env);
  json(dir, ['decide', 'accept', '--module', 'm-留', '--met', '结果可核对'], env);
  const snap = json(dir, ['status', '--json'], env);
  assert.equal(snap.modules.find((m) => m.id === 'm-弃').status, 'canceled');
  assert.equal(snap.board.parent.status, 'done');
});

test('writeback rejects logs and diffs; status card stays one line', () => {
  const dir = fixture();
  assert.equal(run(dir, ['ticket', 'create', '--title', '短卡', '--goal', '一行']).status, 0);
  const dirty = run(dir, ['ticket', 'report', '--id', 'T-001', '--kind', 'progress', '--summary', 'diff --git a/x b/x']);
  assert.notEqual(dirty.status, 0);
  assert.match(dirty.stderr, /禁止回灌|diff/);
  const stored = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'tickets.json'), 'utf8'));
  assert.equal(stored.tickets[0].reports.length, 0);

  const multiline = run(dir, ['ticket', 'report', '--id', 'T-001', '--kind', 'progress', '--summary', '第一行\n第二行日志']);
  assert.notEqual(multiline.status, 0);

  const ok = json(dir, ['ticket', 'report', '--id', 'T-001', '--kind', 'progress', '--conclusion', '写到一半', '--gap', '缺测试', '--deliverable', 'src/a.mjs']);
  assert.deepEqual(Object.keys(ok.writeback).sort(), ['conclusion', 'deliverable', 'gap', 'stage', 'ticketId']);
  assert.equal(ok.writeback.stage, 'in-progress');
  assert.equal(ok.sponsorInterrupt, false);
  assert.equal(ok.ticket, undefined);
  const snap = json(dir, ['status', '--json']);
  const card = snap.writebacks[0];
  assert.deepEqual(Object.keys(card).sort(), ['conclusion', 'deliverable', 'gap', 'stage', 'ticketId']);
  assert.equal(card.conclusion, '写到一半');
  assert.equal(card.gap, '缺测试');
  assert.doesNotMatch(JSON.stringify(snap.writebacks), /diff --git|\n第二行/);
  const listed = json(dir, ['ticket', 'list']);
  assert.equal(listed.tickets[0].reports, undefined);
  assert.equal(listed.tickets[0].writeback.conclusion, '写到一半');
});

test('HANDOFF is not rewritten on progress heartbeats', () => {
  const dir = fixture();
  const env = homeEnv(dir);
  const home = env.HOME;
  json(dir, ['intake', '--goal', '心跳', '--accept', '结果可核对'], env);
  json(dir, ['decide', 'feasibility', '--verdict', 'do', '--reason', '做'], env);
  json(dir, ['modules', 'plan', '--title', '甲', '--deliverable', 'src/a.mjs'], env);
  assert.equal(run(dir, ['confirm'], env).status, 0);
  assert.equal(run(dir, ['decide', 'set', '--codex-worker', 'vendor/exec-model'], env).status, 0);
  const dispatched = json(dir, ['modules', 'dispatch', '--host', 'codex', '--no-spawn'], env);
  json(dir, ['status', '--json'], env);
  json(dir, ['status', '--json'], env);
  const baseline = sponsorNames(dir, home);
  const id = dispatched.dispatched[0].ticketId;
  json(dir, ['ticket', 'report', '--id', id, '--kind', 'progress', '--conclusion', '还在写'], env);
  json(dir, ['status', '--json'], env);
  json(dir, ['status', '--json'], env);
  assert.deepEqual(sponsorNames(dir, home), baseline);

  json(dir, ['ticket', 'report', '--id', id, '--kind', 'ready', '--conclusion', '请审'], env);
  json(dir, ['status', '--json'], env);
  const reviewed = sponsorNames(dir, home);
  assert.ok(reviewed.some((n) => n.includes('deliverable-ready')));
  json(dir, ['status', '--json'], env);
  assert.deepEqual(sponsorNames(dir, home), reviewed);
  const body = fs.readFileSync(
    path.join(dir, '.team', 'handoff', reviewed.find((n) => n.startsWith('SPONSOR-deliverable-ready'))),
    'utf8',
  );
  assert.match(body, /"kind":"deliverable-ready"/);

  assert.equal(run(dir, ['engage', 'new', '--id', 'E-1', '--title', '外包', '--host', 'codex', '--write', 'vendor/**'], env).status, 0);
  assert.equal(run(dir, ['engage', 'out', '--id', 'E-1'], env).status, 0);
  json(dir, ['status', '--json'], env);
  const beforeReturn = sponsorNames(dir, home);
  const marker = path.join(dir, '.team', 'engagements', 'E-1', 'RETURNED.md');
  fs.mkdirSync(path.dirname(marker), { recursive: true });
  fs.writeFileSync(marker, '# 已交回\n', 'utf8');
  json(dir, ['status', '--json'], env);
  const returned = sponsorNames(dir, home);
  assert.ok(returned.some((n) => n.includes('returned')));
  assert.ok(returned.length > beforeReturn.length);
  json(dir, ['status', '--json'], env);
  assert.deepEqual(sponsorNames(dir, home), returned);
  const returnedBody = fs.readFileSync(
    path.join(dir, '.team', 'handoff', returned.find((n) => n.startsWith('SPONSOR-returned'))),
    'utf8',
  );
  assert.match(returnedBody, /"kind":"returned"/);
  assert.doesNotMatch(returnedBody, /diff --git/);
});
