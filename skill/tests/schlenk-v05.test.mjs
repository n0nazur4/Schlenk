/**
 * Schlenk v0.5 End-to-End Verification Suite:
 * 1. Circuit Breaker (`circuit-breaker.mjs` + `host-router.mjs`): cooldown vetoes, half-open exclusive probe & clear.
 * 2. Cognitive Handoff Ledger & `--seed` Fork (`handoff-ledger.mjs` + `ticket-dispatch.mjs` + `router.mjs`):
 *    `ticket report --verified --dead-end --next-step --artifact` flows into `rerouteTicket` & `--seed` brief.
 * 3. Dormant Flask Resume (`ticket wake` + `parseWorkerStreamLine` + `buildResumeCommand`):
 *    extracts `thread_id`, builds native `codex exec resume`, records `wake` telemetry.
 * 4. Anti-Tamper Guard & Toyota WIP Gate (`anti-tamper.mjs` + `git-maint.mjs`):
 *    detects `.skip` / removed `assert.` without interrupting sponsor; `--max-wip` blocks until `--force`.
 * 5. `slk fanout` (`fanout.mjs` + `team.mjs`): `--slices` shard & `--race 2` + `fanout pick` vacuums loser flask/branch.
 * 6. Experiment Telemetry (`telemetry.mjs`): `slk telemetry` summarizes all events cleanly.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  checkHostCooldown,
  claimHalfOpenProbe,
  recordHostFailure,
  recordHostSuccess,
} from '../../src/circuit-breaker.mjs';
import { inspectTestTampering, checkWipGate } from '../../src/anti-tamper.mjs';
import { parseWorkerStreamLine } from '../../src/live-stream.mjs';
import { routeHost } from '../../src/host-router.mjs';
import { rerouteTicket } from '../../src/ticket-dispatch.mjs';
import { resolveFlasksRoot } from '../../src/flasks.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const slkCli = path.join(root, 'bin', 'schlenk.mjs');

function git(cwd, args) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return r.stdout.trim();
}

function runSlk(cwd, args, env = {}) {
  return spawnSync(process.execPath, [slkCli, ...args], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, TEAM_OPEN_DRY: '1', ...env },
  });
}

function initGitRepo(dir) {
  git(dir, ['init', '-b', 'main', '-q']);
  git(dir, ['config', 'user.email', 'test@schlenk.local']);
  git(dir, ['config', 'user.name', 'Test']);
}

test('Schlenk v0.5 Circuit Breaker: cooldown vetoes cooling host, enters half-open probe & resets via CLI', (t) => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'schlenk-cb-'));
  t.after(() => fs.rmSync(td, { recursive: true, force: true }));

  const repo = path.join(td, 'repo');
  const teamDir = path.join(repo, '.team');
  fs.mkdirSync(teamDir, { recursive: true });
  fs.writeFileSync(path.join(teamDir, 'hosts.json'), JSON.stringify({
    hosts: {
      zcode: { label: 'Zcode', parallel: 2, tags: ['code'], model: { id: 'glm-5', tier: 'standard' } },
      cursor: { label: 'Cursor', parallel: 2, tags: ['code'], model: { id: 'auto', tier: 'standard' } },
    },
  }));

  const now = 1_700_000_000_000;
  recordHostFailure(teamDir, 'zcode', { reason: 'HTTP 429 rate-limit', baseCooldownMs: 60_000, now });

  const routed = routeHost({
    td: teamDir,
    text: 'implement feature',
    quota: { snapshots: {} },
    now: now + 5_000,
  });
  const zcodeRank = routed.ranking.find((r) => r.host === 'zcode');
  assert.equal(zcodeRank.eligible, false);
  assert.match(zcodeRank.vetoReason, /熔断冷却/);

  // After cooldown expires -> half-open probe allows one ticket and blocks a second concurrent probe
  const probeView = checkHostCooldown(teamDir, 'zcode', { now: now + 65_000, ticketId: 'T-1' });
  assert.equal(probeView.blocked, false);
  assert.equal(probeView.state, 'half-open');
  assert.equal(claimHalfOpenProbe(teamDir, 'zcode', 'T-1', { now: now + 65_000 }), true);
  assert.equal(checkHostCooldown(teamDir, 'zcode', { now: now + 65_100, ticketId: 'T-2' }).blocked, true);

  // Success / CLI clear closes breaker
  recordHostSuccess(teamDir, 'zcode', { now: now + 70_000 });
  assert.equal(checkHostCooldown(teamDir, 'zcode', { now: now + 70_100 }).state, 'closed');

  recordHostFailure(teamDir, 'cursor', { reason: '403', baseCooldownMs: 60_000, now });
  const clr = runSlk(repo, ['cooldowns', 'clear', '--host', 'cursor']);
  assert.equal(clr.status, 0, clr.stderr || clr.stdout);
  assert.equal(checkHostCooldown(teamDir, 'cursor').state, 'closed');
});

test('Schlenk v0.5 Cognitive Handoff Ledger & --seed Fork & Dormant Resume (ticket wake)', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'schlenk-ledger-v05-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'docs', 'step.png'), 'png');
  fs.writeFileSync(path.join(dir, 'app.mjs'), 'export const x = 1;\n');
  initGitRepo(dir);
  git(dir, ['add', '.']);
  git(dir, ['commit', '-q', '-m', 'init']);

  const env = { TEAM_OPEN_DRY: '1', TEAM_QUOTA_FILE: path.join(dir, 'no-quota.json') };
  assert.equal(runSlk(dir, ['init'], env).status, 0);
  const td = path.join(dir, '.team');
  fs.writeFileSync(path.join(td, 'hosts.json'), JSON.stringify({
    hosts: {
      codex: { label: 'Codex', tags: ['code'], model: { id: 'gpt-6.2-astra', tier: 'standard' } },
      cursor: { label: 'Cursor', tags: ['code'], model: { id: 'auto', tier: 'standard' } },
    },
  }));
  assert.equal(runSlk(dir, ['decide', 'set', '--codex-worker', 'gpt-6.2-astra'], env).status, 0);

  // Dispatch T-001 on Codex
  const d1 = runSlk(dir, ['ticket', 'dispatch', '--title', '探路任务', '--goal', '验证方案', '--host', 'codex', '--mode', 'headless', '--paths', 'app.mjs'], env);
  assert.equal(d1.status, 0, d1.stderr || d1.stdout);
  const p1 = JSON.parse(d1.stdout);
  const tid1 = p1.ticket.id;

  // Verify JSONL thread_id extraction
  const evt = parseWorkerStreamLine('{"type":"thread.started","thread_id":"01a25542-dead-beef"}');
  assert.equal(evt.sessionId, '01a25542-dead-beef');

  // Worker reports progress with cognitive ledger flags + session-id
  const rep = runSlk(dir, [
    'ticket', 'report',
    '--id', tid1,
    '--kind', 'blocked',
    '--conclusion', '需跨宿主接力',
    '--gap', '429 rate-limit reached',
    '--verified', 'app.mjs 导出签名已对齐',
    '--dead-end', '正则方案回溯超时',
    '--next-step', '改用状态机解析器',
    '--artifact', '阶跃图::docs/step.png',
    '--session-id', '01a25542-dead-beef',
    '--no-reroute',
  ], env);
  assert.equal(rep.status, 0, rep.stderr || rep.stdout);

  const cooledWake = runSlk(dir, ['ticket', 'wake', '--id', tid1, '--note', '冷却期间不应重启宿主'], env);
  assert.notEqual(cooledWake.status, 0);
  assert.match(cooledWake.stderr, /429 rate-limit reached/);
  assert.equal(runSlk(dir, ['cooldowns', 'clear', '--host', 'codex'], env).status, 0);

  // Dormant wake builds native `codex exec resume --json 01a25542-dead-beef -`
  const wake = runSlk(dir, ['ticket', 'wake', '--id', tid1, '--note', '重点补边界测试'], env);
  assert.equal(wake.status, 0, wake.stderr || wake.stdout);
  const wakeOut = JSON.parse(wake.stdout);
  assert.equal(wakeOut.action, 'ticket.wake');
  assert.equal(wakeOut.resumedSessionId, '01a25542-dead-beef');
  assert.deepEqual(wakeOut.command, ['codex', 'exec', 'resume', '--json', '01a25542-dead-beef', '-']);

  // Reroute inherits ledger into brief.handoffLedger.
  // Direct in-process reroute does not inherit runSlk's child env, so pin dry-run
  // here to keep Cursor/Codex from launching a real host.
  const prevDry = process.env.TEAM_OPEN_DRY;
  process.env.TEAM_OPEN_DRY = '1';
  let rerouted;
  try {
    rerouted = rerouteTicket(dir, td, { ticketId: tid1, exclude: ['codex'], mode: 'headless' });
  } finally {
    if (prevDry === undefined) delete process.env.TEAM_OPEN_DRY;
    else process.env.TEAM_OPEN_DRY = prevDry;
  }
  assert.equal(rerouted.noProcess, true, 'in-process reroute must stay dry and skip real hosts');
  const rerouteBrief = JSON.parse(fs.readFileSync(rerouted.worker.briefFile, 'utf8'));
  assert.ok(rerouteBrief.handoffLedger.verified.includes('app.mjs 导出签名已对齐'));
  assert.ok(rerouteBrief.handoffLedger.deadEnds.includes('正则方案回溯超时'));
  assert.equal(rerouteBrief.handoffLedger.artifacts[0].path, 'docs/step.png');

  // New ticket forked via --seed inherits T-001's verified + nextSteps + artifacts
  const d2 = runSlk(dir, ['ticket', 'dispatch', '--title', '并行实现', '--goal', '基于探路结果开发', '--host', 'cursor', '--mode', 'headless', '--seed', tid1, '--force'], env);
  assert.equal(d2.status, 0, d2.stderr || d2.stdout);
  const p2 = JSON.parse(d2.stdout);
  const seedBrief = JSON.parse(fs.readFileSync(p2.worker.briefFile, 'utf8'));
  assert.equal(seedBrief.handoffLedger.seededFrom, tid1);
  assert.ok(seedBrief.handoffLedger.verified.includes('app.mjs 导出签名已对齐'));
  assert.ok(seedBrief.handoffLedger.nextSteps.includes('改用状态机解析器'));

  // Telemetry recorded dispatch, wake, reroute, cooldown_open
  const tel = JSON.parse(runSlk(dir, ['telemetry'], env).stdout).telemetry;
  assert.ok(tel.dispatches >= 2);
  assert.ok(tel.wakes >= 1);
  assert.ok(tel.reroutes >= 1);
  assert.ok(tel.cooldownTrips >= 1);
});

test('Schlenk v0.5 Anti-Tamper, WIP Gate & Fanout Winner Validation', (t) => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'schlenk-v05-e2e-'));
  const repo = path.join(workspace, 'Active', 'demo-v05');
  const flasksDir = resolveFlasksRoot(repo);
  t.after(() => {
    fs.rmSync(flasksDir, { recursive: true, force: true });
    fs.rmSync(workspace, { recursive: true, force: true });
  });

  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'tests'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src', 'a.mjs'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(repo, 'src', 'b.mjs'), 'export const b = 2;\n');
  fs.writeFileSync(path.join(repo, 'tests', 'core.test.mjs'), [
    "import test from 'node:test';",
    "import assert from 'node:assert/strict';",
    "test('ok', () => {",
    '  assert.equal(1, 1);',
    '  assert.equal(2, 2);',
    '});',
  ].join('\n') + '\n');
  initGitRepo(repo);
  git(repo, ['add', '.']);
  git(repo, ['commit', '-q', '-m', 'init']);

  const env = { TEAM_OPEN_DRY: '1', TEAM_QUOTA_FILE: path.join(workspace, 'no-quota.json') };
  assert.equal(runSlk(repo, ['init'], env).status, 0);
  const td = path.join(repo, '.team');
  const fakeHeadless = [process.execPath, '-e', 'process.exit(0)'];
  const fakeHosts = Object.fromEntries(
    ['codex', 'cursor', 'zcode', 'dsh', 'claude', 'gemini', 'antigravity'].map((id) => [
      id,
      { tags: ['code'], parallel: 2, headless: fakeHeadless },
    ]),
  );
  fs.writeFileSync(path.join(td, 'hosts.json'), JSON.stringify({ hosts: fakeHosts }));
  assert.equal(runSlk(repo, ['intake', '--goal', 'v0.5全流程测试', '--accept', '通过', '--verdict', 'do'], env).status, 0);
  assert.equal(runSlk(repo, ['modules', 'plan', '--id', 'm-tamper', '--title', '篡改测试门禁验证', '--deliverable', 'src/a.mjs'], env).status, 0);
  assert.equal(runSlk(repo, ['confirm'], env).status, 0);

  // Dispatch module into real centralized flask, tamper test file by replacing assert with test.skip
  const dMod = runSlk(repo, ['modules', 'dispatch', '--host', 'cursor', '--mode', 'headless'], { ...env, TEAM_OPEN_DRY: '0' });
  assert.equal(dMod.status, 0, dMod.stderr || dMod.stdout);
  const dModOut = JSON.parse(dMod.stdout);
  assert.equal(dModOut.dispatched[0].headless?.ok, true);
  const tidTamper = dModOut.dispatched[0].ticketId;
  const hostsCfg = JSON.parse(fs.readFileSync(path.join(td, 'hosts.json'), 'utf8'));
  assert.equal(hostsCfg.hosts.cursor.headless[0], process.execPath, 'tamper flask must launch the fake node host');
  for (const [id, host] of Object.entries(hostsCfg.hosts)) {
    assert.equal(host.headless[0], process.execPath, `${id} must not keep a real AI CLI template`);
  }
  const launched = JSON.parse(fs.readFileSync(path.join(td, 'tickets.json'), 'utf8')).tickets.find((x) => x.id === tidTamper);
  assert.equal(launched.launch?.ok, true);
  assert.match(String(launched.launch?.log || ''), /\.cursor\.log$/);
  const brief = JSON.parse(fs.readFileSync(dModOut.dispatched[0].briefFile, 'utf8'));
  const flaskCwd = brief.workspace.cwd;
  fs.writeFileSync(path.join(flaskCwd, 'tests', 'core.test.mjs'), [
    "import test from 'node:test';",
    "import assert from 'node:assert/strict';",
    "test.skip('ok', () => {",
    '  assert.equal(1, 1);',
    '});',
  ].join('\n') + '\n');
  git(flaskCwd, ['add', 'tests/core.test.mjs']);
  git(flaskCwd, ['commit', '-q', '-m', `${tidTamper}: skip test`]);
  assert.equal(runSlk(repo, ['ticket', 'report', '--id', tidTamper, '--kind', 'ready', '--conclusion', '完成'], env).status, 0);

  // Check Toyota WIP gate: ready=1 -> --max-wip 1 blocks normal dispatch; --force overrides
  assert.equal(checkWipGate(td, { maxPendingReview: 1 }).blocked, true);
  const blockedDisp = runSlk(repo, ['ticket', 'dispatch', '--title', '超限新工单', '--max-wip', '1', '--host', 'cursor', '--mode', 'manual'], env);
  assert.notEqual(blockedDisp.status, 0);
  assert.match(blockedDisp.stderr, /在制品已达上限/);
  const blockedFanout = runSlk(repo, ['fanout', '--title', '不应绕过WIP', '--slices', 'src/a.mjs,src/b.mjs', '--max-wip', '1'], env);
  assert.notEqual(blockedFanout.status, 0);
  assert.match(blockedFanout.stderr, /在制品已达上限/);

  const shard = runSlk(repo, ['fanout', '--title', '分片保护', '--slices', 'src/a.mjs,src/b.mjs', '--mode', 'manual'], env);
  assert.equal(shard.status, 0, shard.stderr || shard.stdout);
  const shardGroup = JSON.parse(shard.stdout).group;
  const invalidPick = runSlk(repo, ['fanout', 'pick', '--group', shardGroup.id, '--winner', shardGroup.entries[0].ticketId], env);
  assert.notEqual(invalidPick.status, 0);
  assert.match(invalidPick.stderr, /分片组.*不允许/);

  // Accept & distill -> tamperAlerts present, ask-sponsor NOT interrupted
  assert.equal(runSlk(repo, ['decide', 'accept', '--module', 'm-tamper', '--met', '通过', '--conclusion', 'ok'], env).status, 0);
  const landRes = runSlk(repo, ['distill', '--module', 'm-tamper', '--gate', 'node -e "process.exit(0)"', '--message', 'land tamper'], env);
  assert.equal(landRes.status, 0, landRes.stderr || landRes.stdout);
  const landed = JSON.parse(landRes.stdout);
  assert.equal(landed.tamperAlerts.tampered, true);
  assert.equal(landed.tamperAlerts.findings[0].file, 'tests/core.test.mjs');
  const sponsorAsk = JSON.parse(fs.readFileSync(path.join(td, 'ask-sponsor.json'), 'utf8'));
  assert.equal((sponsorAsk.pending || []).length, 0);

  // inspectTestTampering direct verify on HEAD~1..HEAD
  assert.equal(inspectTestTampering(repo, 'HEAD~1', 'HEAD', { writeSet: ['src/a.mjs'] }).tampered, true);

  // Best-of-N Race Fanout across 2 hosts with real flask worktrees -> --wait waits for child exit -> pick winner vacuums loser
  const race = runSlk(repo, ['fanout', '--title', '竞速优化', '--goal', '比拼实现质量', '--race', '2', '--mode', 'headless', '--wait', '--force'], { ...env, TEAM_OPEN_DRY: '0' });
  assert.equal(race.status, 0, race.stderr || race.stdout);
  const group = JSON.parse(race.stdout).group;
  assert.equal(group.mode, 'race');
  assert.equal(group.entries.length, 2);
  assert.notEqual(group.entries[0].host, group.entries[1].host);
  const raceTickets = JSON.parse(fs.readFileSync(path.join(td, 'tickets.json'), 'utf8')).tickets;
  for (const entry of group.entries) {
    const ticket = raceTickets.find((x) => x.id === entry.ticketId);
    assert.equal(ticket.launch?.ok, true, `${entry.ticketId} should launch the fixture host`);
    assert.match(String(ticket.launch?.log || ''), new RegExp(`\\.${entry.host}\\.log$`));
    assert.equal(hostsCfg.hosts[entry.host].headless[0], process.execPath, `${entry.host} must stay on the fake node host`);
  }
  const [winner, loser] = group.entries;
  assert.ok(fs.existsSync(loser.cwd));
  const loserResult = path.join(loser.cwd, 'unmerged-result.txt');
  fs.writeFileSync(loserResult, '保留落选工作树成果\n');

  const prematurePick = runSlk(repo, ['fanout', 'pick', '--group', group.id, '--winner', winner.ticketId], env);
  assert.notEqual(prematurePick.status, 0);
  assert.match(prematurePick.stderr, /最新 ready 或 done/);
  assert.equal(fs.existsSync(loserResult), true);
  assert.equal(git(repo, ['branch', '--list', loser.branch]).trim().replace(/^\+\s*/u, ''), loser.branch);

  assert.equal(runSlk(repo, ['ticket', 'report', '--id', winner.ticketId, '--kind', 'ready', '--conclusion', '竞速候选通过验收门'], env).status, 0);

  const picked = runSlk(repo, ['fanout', 'pick', '--group', group.id, '--winner', winner.ticketId], env);
  assert.equal(picked.status, 0, picked.stderr || picked.stdout);
  const pickedOut = JSON.parse(picked.stdout);
  assert.deepEqual(pickedOut.droppedTickets, [loser.ticketId]);
  assert.equal(fs.existsSync(loserResult), true, 'unmerged loser result should be preserved');
  assert.equal(git(repo, ['branch', '--list', loser.branch]).trim().replace(/^\+\s*/u, ''), loser.branch, 'unmerged loser branch should be preserved');

  // Clean up winner flask before temp dir teardown
  runSlk(repo, ['ticket', 'report', '--id', winner.ticketId, '--kind', 'dropped', '--conclusion', 'test cleanup'], env);
  git(repo, ['worktree', 'remove', '--force', winner.cwd]);
});
