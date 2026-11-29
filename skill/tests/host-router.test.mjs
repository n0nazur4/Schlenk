/**
 * 能力与成本感知派工（host-router）：
 * - 额度：窗口用满 / 余额低于阈值 → 排除；手工免费额度可兜底
 * - 能力：按擅长标签挑宿主，并给出一行理由
 * - 批量：modules dispatch --host auto 把模块分散到不同宿主
 * - 改派：Worker 回写 403 / 额度不足 → 自动换宿主且不回到用过的宿主
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { quotaState, hostQuota, routeHost, isQuotaError, DEFAULT_HOSTS } from '../../src/host-router.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = path.join(root, 'skill', 'scripts', 'team.mjs');
const NOW = Date.UTC(2026, 10, 29, 4, 0, 0);
const cfg = structuredClone(DEFAULT_HOSTS);

/** 全部宿主额度充足的快照 */
function healthySnapshots(at = Date.now()) {
  return {
    codex: { ok: true, at, windows: [{ label: '5小时', usedPercent: 10 }] },
    cursor: { ok: true, at, windows: [{ label: '周额度', usedPercent: 10 }] },
    zhipu: { ok: true, at, windows: [{ label: '每周积分', usedPercent: 10 }] },
    deepseek: { ok: true, at, balance: 80, currency: 'CNY' },
    relay: { ok: true, at, balance: 50, currency: 'USD' },
  };
}

function run(cwd, args, env = {}) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd, encoding: 'utf8', windowsHide: true,
    env: { ...process.env, TEAM_OPEN_DRY: '1', ...env },
  });
}

function fixture(snapshots) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-host-router-'));
  fs.mkdirSync(path.join(dir, '.git'));
  const quotaFile = path.join(dir, 'state.json');
  fs.writeFileSync(quotaFile, JSON.stringify({ snapshots }), 'utf8');
  const env = { TEAM_QUOTA_FILE: quotaFile };
  assert.equal(run(dir, ['init'], env).status, 0);
  assert.equal(run(dir, ['plan', 'host router'], env).status, 0);
  assert.equal(run(dir, ['confirm'], env).status, 0);
  return { dir, env };
}

test('quotaState：窗口用满判耗尽，过了重置时间的窗口不算', () => {
  const full = quotaState({ ok: true, at: NOW, windows: [{ label: '每日', usedPercent: 100, resetAt: NOW / 1000 + 3600 }] }, cfg, NOW);
  assert.equal(full.state, 'exhausted');
  const reset = quotaState({ ok: true, at: NOW, windows: [{ label: '每日', usedPercent: 100, resetAt: NOW / 1000 - 60 }] }, cfg, NOW);
  assert.notEqual(reset.state, 'exhausted');
  const half = quotaState({ ok: true, at: NOW, windows: [{ label: '5小时', usedPercent: 41 }] }, cfg, NOW);
  assert.equal(half.state, 'ok');
  assert.ok(half.headroom > 0.5);
});

test('quotaState：余额折算人民币低于阈值判耗尽，快照陈旧判未知', () => {
  assert.equal(quotaState({ ok: true, at: NOW, balance: 0.3, currency: 'USD' }, cfg, NOW).state, 'exhausted');
  assert.equal(quotaState({ ok: true, at: NOW, balance: 60, currency: 'USD' }, cfg, NOW).state, 'ok');
  const old = quotaState({ ok: true, at: NOW - 10 * 3600_000, balance: 60, currency: 'USD' }, cfg, NOW);
  assert.equal(old.state, 'unknown');
});

test('hostQuota：Coding Plan 周积分用满时，手工登记的免费套餐兜底且成本记为免费', () => {
  const q = hostQuota(cfg.hosts.zcode, { zhipu: { ok: true, at: NOW, windows: [{ label: '每周积分', usedPercent: 100 }] } }, cfg, NOW);
  assert.equal(q.state, 'ok');
  assert.equal(q.free, true);
  assert.match(q.note, /免费体验套餐/);
  assert.match(q.note, /已用 100%/);
  const none = hostQuota({ ...cfg.hosts.zcode, manualQuota: [{ name: '免费体验套餐', tokens: 0 }] },
    { zhipu: { ok: true, at: NOW, windows: [{ usedPercent: 100 }] } }, cfg, NOW);
  assert.equal(none.state, 'exhausted');
});

test('routeHost：按擅长标签挑宿主，耗尽的宿主即使最擅长也跳过并写进理由', () => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'team-route-'));
  const snaps = healthySnapshots(NOW);
  const ui = routeHost({ td, text: '主窗内可视化搭建面板，拖放组件的界面交互', quota: { snapshots: snaps }, now: NOW });
  assert.equal(ui.host, 'cursor');
  assert.match(ui.reason, /擅长/);

  const backend = routeHost({ td, text: '导出改后台线程并补测试，修复卡死 bug', quota: { snapshots: snaps }, now: NOW });
  assert.equal(backend.host, 'codex');

  snaps.cursor.windows = [{ label: '周额度', usedPercent: 99 }];
  const fallback = routeHost({ td, text: '主窗内可视化搭建面板，拖放组件的界面交互', quota: { snapshots: snaps }, now: NOW });
  assert.notEqual(fallback.host, 'cursor');
  assert.match(fallback.reason, /跳过 cursor/);
});

test('routeHost：所有宿主都没额度时报 NO_HOST', () => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'team-route-'));
  fs.writeFileSync(path.join(td, 'hosts.json'), JSON.stringify({
    hosts: Object.fromEntries(Object.entries(DEFAULT_HOSTS.hosts).map(([k, h]) => [k, { ...h, manualQuota: [] }])),
  }), 'utf8');
  const dead = Object.fromEntries(Object.keys(healthySnapshots()).map((k) => [k, { ok: true, at: NOW, balance: 0, currency: 'CNY' }]));
  assert.throws(() => routeHost({ td, text: 'x', quota: { snapshots: dead }, now: NOW }), /没有额度可用的宿主/);
});

test('isQuotaError：识别 403、额度、预扣费、rate limit', () => {
  assert.ok(isQuotaError('API Error: 403 预扣费额度失败'));
  assert.ok(isQuotaError('用户额度不足'));
  assert.ok(isQuotaError('429 rate limit exceeded'));
  assert.ok(!isQuotaError('接口可调用'));
});

test('CLI：ticket dispatch --host auto 写入宿主与理由；回写 403 自动改派到别的宿主', () => {
  const { dir, env } = fixture(healthySnapshots());
  const d = run(dir, ['ticket', 'dispatch', '--title', '可视化搭建面板', '--goal', '主窗内拖放组件的界面交互', '--host', 'auto'], env);
  assert.equal(d.status, 0, d.stderr);
  const proof = JSON.parse(d.stdout);
  assert.equal(proof.host, 'cursor');
  assert.match(proof.routing.reason, /擅长/);
  const pack = fs.readFileSync(proof.worker.promptFile, 'utf8');
  assert.match(pack, /派工理由/);

  const r = run(dir, ['ticket', 'report', '--id', proof.ticket.id, '--kind', 'blocked',
    '--conclusion', '中断', '--gap', 'API Error: 403 用户额度不足'], env);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /"rerouted": true/);
  const tickets = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'tickets.json'), 'utf8')).tickets;
  const t = tickets.find((x) => x.id === proof.ticket.id);
  assert.equal(t.hostHistory.length, 2);
  assert.notEqual(t.hostHistory[1], 'cursor');
  assert.equal(tickets.length, 1, '改派复用原工单，不新建');
});

test('CLI：modules dispatch --host auto 把并行模块分散到不同宿主', () => {
  const { dir, env } = fixture(healthySnapshots());
  for (const title of ['可视化搭建界面', '主窗面板交互样式', '前端布局向导']) {
    assert.equal(run(dir, ['modules', 'plan', '--title', title, '--deliverable', `src/${title}.mjs`], env).status, 0);
  }
  assert.equal(run(dir, ['decide', 'feasibility', '--verdict', 'do', '--reason', 'ok'], env).status, 0);
  const out = run(dir, ['modules', 'dispatch', '--host', 'auto'], env);
  assert.equal(out.status, 0, out.stderr);
  const hosts = JSON.parse(out.stdout).dispatched.map((x) => x.host);
  assert.equal(hosts.length, 3);
  assert.ok(new Set(hosts).size >= 2, `都是 UI 任务也不该全压给一个宿主：${hosts}`);
});

test('CLI：team hosts 列出额度来源与排名', () => {
  const { dir, env } = fixture(healthySnapshots());
  const out = run(dir, ['hosts', '--task', '后台线程修复'], env);
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /额度来源/);
  assert.match(out.stdout, /★ codex/);
});

test('CLI：--launch 为工单建独立工作树并生成 headless 命令；额度改派沿用无界面拉起', () => {
  const { dir, env } = fixture(healthySnapshots());
  const g = (args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', windowsHide: true });
  fs.rmSync(path.join(dir, '.git'), { recursive: true, force: true });
  g(['init', '-q']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't']);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'x'); g(['add', 'a.txt']); g(['commit', '-q', '-m', 'init']);
  const d = run(dir, ['ticket', 'dispatch', '--title', '导出改后台线程', '--goal', '修复卡死并补测试',
    '--host', 'auto', '--launch', '--worker', 'w-exp'], env);
  assert.equal(d.status, 0, d.stderr);
  const proof = JSON.parse(d.stdout);
  assert.equal(proof.host, 'codex');
  assert.ok(proof.headless.ok, JSON.stringify(proof.headless));
  assert.ok(fs.existsSync(proof.headless.cwd), '工作树已创建');
  assert.equal(proof.headless.branch, 'team/w-exp');
  assert.equal(proof.headless.command[0], 'codex');
  assert.ok(proof.headless.command.includes('<prompt>') || proof.headless.command.at(-1) === '-');
  assert.match(fs.readFileSync(path.join(dir, '.team', 'runs', 'w-exp.prompt.md'), 'utf8'), /独立 git 工作树/);

  const r = run(dir, ['ticket', 'report', '--id', proof.ticket.id, '--kind', 'blocked',
    '--conclusion', '中断', '--gap', '403 预扣费额度失败'], env);
  assert.match(r.stdout, /"rerouted": true/);
  assert.match(r.stdout, /已在后台拉起/);
});
