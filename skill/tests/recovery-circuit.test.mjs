/**
 * T-009 离线专项：429/权限分流、watchdog 单次计数、半开单探针、旧账本、seed 死路、唤醒降级。
 * 不启动真实宿主，也不跑旧套件。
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
  listCooldowns,
  recordHostFailure,
  releaseHalfOpenProbe,
} from '../../src/circuit-breaker.mjs';
import { isPermissionError, isQuotaError } from '../../src/host-router.mjs';
import { buildHandoffContext, loadLedger, updateLedger } from '../../src/handoff-ledger.mjs';
import { assignTicket, createTicket, mutateTicket, reportTicket } from '../../src/router.mjs';
import { synthesizeWatchdogReport } from '../../src/windows-background.mjs';
import { dispatchTicket, relaunchTicket } from '../../src/ticket-dispatch.mjs';
import { launchWorker } from '../../src/host-launch.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = path.join(root, 'skill', 'scripts', 'team.mjs');

function tempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function assignedTicket(td, { id = 'T-001', host = 'cursor' } = {}) {
  createTicket(td, { id, title: 'recovery' });
  assignTicket(td, { ticketId: id, workerId: 'w-recovery', sessionLabel: 'recovery' });
  mutateTicket(td, id, (ticket) => {
    ticket.assignment.host = host;
    ticket.hostHistory = [host];
  });
}

function initRepo(t) {
  const dir = tempDir(t, 'schlenk-recovery-');
  fs.mkdirSync(path.join(dir, '.git'));
  const env = {
    ...process.env,
    TEAM_OPEN_DRY: '1',
    TEAM_QUOTA_FILE: path.join(dir, 'no-quota.json'),
  };
  const run = (args) => spawnSync(process.execPath, [cli, ...args], {
    cwd: dir, encoding: 'utf8', windowsHide: true, env,
  });
  assert.equal(run(['init']).status, 0);
  assert.equal(run(['plan', 'recovery']).status, 0);
  const td = path.join(dir, '.team');
  const fake = path.join(dir, 'fake-host.mjs');
  fs.writeFileSync(fake, 'process.exit(0)\n');
  fs.writeFileSync(path.join(td, 'hosts.json'), JSON.stringify({
    routerHost: '',
    hosts: {
      cursor: {
        label: 'Cursor',
        tags: ['code'],
        parallel: 2,
        nativeSubagent: false,
        manualQuota: [{ name: 'test', tokens: 1e8, free: true }],
        headless: [process.execPath, fake, '{prompt}'],
        model: { id: 'auto', tier: 'standard' },
      },
    },
  }));
  return { dir, td, env };
}

test('429/额度与裸 403 权限分流', () => {
  assert.equal(isQuotaError('HTTP 429 rate-limit'), true);
  assert.equal(isQuotaError('403 insufficient balance'), true);
  assert.equal(isQuotaError('API Error: 403 预扣费额度失败'), true);
  assert.equal(isQuotaError('403 Forbidden'), false);
  assert.equal(isPermissionError('403 Forbidden'), true);
  assert.equal(isPermissionError('permission denied'), true);
  assert.equal(isPermissionError('403 insufficient balance'), false);
});

test('权限 blocked 不熔断；429 只计一次', (t) => {
  const td = tempDir(t, 'schlenk-quota-');
  assignedTicket(td, { host: 'cursor' });

  reportTicket(td, {
    ticketId: 'T-001',
    kind: 'blocked',
    conclusion: '中断',
    gap: '403 Forbidden',
  });
  assert.equal(listCooldowns(td).length, 0);

  assignedTicket(td, { id: 'T-002', host: 'cursor' });
  reportTicket(td, {
    ticketId: 'T-002',
    kind: 'blocked',
    conclusion: '中断',
    gap: 'HTTP 429 rate-limit',
  });
  assert.equal(listCooldowns(td)[0].consecutiveFailures, 1);
});

test('watchdog 额度失败不重复计数，权限失败不熔断', (t) => {
  const td = tempDir(t, 'schlenk-watchdog-');
  assignedTicket(td, { host: 'zcode' });
  synthesizeWatchdogReport({
    td,
    ticketId: 'T-001',
    host: 'zcode',
    code: 1,
    lastError: 'HTTP 429 rate-limit',
    tailText: '',
  });
  assert.equal(listCooldowns(td)[0].consecutiveFailures, 1);

  assignedTicket(td, { id: 'T-002', host: 'zcode' });
  synthesizeWatchdogReport({
    td,
    ticketId: 'T-002',
    host: 'zcode',
    code: 1,
    lastError: '403 Forbidden',
    tailText: 'permission denied',
  });
  assert.equal(listCooldowns(td)[0].consecutiveFailures, 1);
});

test('半开探针先占且并发只有一张工单成功，异常可释放', (t) => {
  const td = tempDir(t, 'schlenk-probe-');
  const now = 1_700_000_000_000;
  recordHostFailure(td, 'cursor', { reason: '429', baseCooldownMs: 60_000, now });
  assert.equal(checkHostCooldown(td, 'cursor', { now: now + 65_000, ticketId: 'T-1' }).probe, true);
  assert.equal(claimHalfOpenProbe(td, 'cursor', 'T-1', { now: now + 65_000 }), true);
  assert.equal(claimHalfOpenProbe(td, 'cursor', 'T-2', { now: now + 65_100 }), false);
  assert.equal(checkHostCooldown(td, 'cursor', { now: now + 65_200, ticketId: 'T-2' }).blocked, true);
  assert.equal(releaseHalfOpenProbe(td, 'cursor', 'T-1', { now: now + 65_300 }), true);
  assert.equal(claimHalfOpenProbe(td, 'cursor', 'T-2', { now: now + 65_400 }), true);
});

test('旧账本缺 parent 仍可读；seed 合并死路', (t) => {
  const td = tempDir(t, 'schlenk-ledger-');
  fs.mkdirSync(path.join(td, 'ledgers'), { recursive: true });
  fs.writeFileSync(path.join(td, 'ledgers', 'T-001.json'), JSON.stringify({
    ticketId: 'T-001',
    updatedAt: '2026-01-01T00:00:00.000Z',
    verified: ['旧签名已对齐'],
    deadEnds: ['正则回溯超时'],
    nextSteps: ['改状态机'],
    recentActions: [],
    lastHost: 'codex',
    lastModel: 'gpt',
    lastSessionId: 'sess-1',
    failureReason: '429',
    artifacts: [],
  }));
  const ledger = loadLedger(td, 'T-001');
  assert.equal(ledger.lastSessionId, 'sess-1');
  assert.equal(ledger.lastParentSessionId, '');
  assert.deepEqual(ledger.deadEnds, ['正则回溯超时']);

  updateLedger(td, 'T-002', { verified: ['新验证'] });
  const seeded = buildHandoffContext(td, 'T-002', { seedTicketId: 'T-001' });
  assert.equal(seeded.seededFrom, 'T-001');
  assert.ok(seeded.deadEnds.includes('正则回溯超时'));
  assert.ok(seeded.verified.includes('旧签名已对齐'));
});

test('唤醒缺会话或宿主不支持 resume 时标记降级', (t) => {
  const { dir, td } = initRepo(t);
  process.env.TEAM_OPEN_DRY = '1';
  const proof = dispatchTicket(dir, td, {
    title: '休眠工单',
    goal: '验证唤醒',
    host: 'cursor',
    mode: 'headless',
    worker: 'w-wake',
    force: true,
  });
  const ticketId = proof.ticket.id;
  const missing = relaunchTicket(dir, td, { ticketId, resume: true, note: '无会话' });
  assert.equal(missing.action, 'ticket.wake');
  assert.equal(missing.degraded, true);
  assert.equal(missing.degradeReason, 'missing-session');

  updateLedger(td, ticketId, { lastSessionId: 'sess-wake' });
  const launched = launchWorker({
    host: 'zcode',
    hostCfg: { headless: [process.execPath, '-e', 'process.exit(0)', '{prompt}'] },
    ticketId,
    workerId: 'w-wake',
    sessionLabel: 'wake',
    promptFile: proof.worker.promptFile,
    td,
    codeRepo: dir,
    teamCli: cli,
    dryRun: true,
    resumeSessionId: 'sess-wake',
  });
  assert.equal(launched.degraded, true);
  assert.equal(launched.resumeFallback, 'unsupported-host');
});

test('半开后派工先占探针，第二张并发工单被挡住', (t) => {
  const { dir, td } = initRepo(t);
  const now = Date.now();
  recordHostFailure(td, 'cursor', { reason: '429', baseCooldownMs: 1, now: now - 10 });
  process.env.TEAM_OPEN_DRY = '1';
  const first = dispatchTicket(dir, td, {
    title: '探针一',
    host: 'cursor',
    mode: 'headless',
    worker: 'w-probe-1',
    force: true,
  });
  assert.equal(listCooldowns(td)[0].halfOpenProbeTicketId, first.ticket.id);
  assert.throws(() => dispatchTicket(dir, td, {
    title: '探针二',
    host: 'cursor',
    mode: 'headless',
    worker: 'w-probe-2',
    force: true,
  }), /没有|熔断|宿主|额度/);
});
