/**
 * 派工执行模式（T-008）：
 * - 默认 auto：原生子智能体 → 后台 CLI → 人工兜底
 * - 默认不开窗；--spawn 才保留旧行为
 * - headless 启动失败按排名顺延并列出失败原因
 * - subagent 只建工作树 / brief / 提示词，不启动进程、不写“请新开会话粘贴”交接
 * - relaunch 返回子智能体启动参数；reroute 沿用同一顺序
 * - --dry-run 不落盘、不建工作树、不启动进程
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout } from 'node:timers/promises';
import { DEFAULT_HOSTS, loadHosts, selectDispatchMode } from '../../src/host-router.mjs';
import { resolveFlasksRoot } from '../../src/flasks.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = path.join(root, 'skill', 'scripts', 'team.mjs');

function run(cwd, args, env = {}) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, TEAM_OPEN_DRY: '1', ...env },
  });
}

function json(cwd, args, env) {
  const r = run(cwd, args, env);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return JSON.parse(r.stdout);
}

function fakeHost(dir, name = 'fake-host.mjs') {
  const file = path.join(dir, name);
  fs.writeFileSync(file, [
    "import fs from 'node:fs';",
    "const [title, prompt] = process.argv.slice(2);",
    "const input = prompt === '-' ? fs.readFileSync(0, 'utf8') : prompt;",
    "if (process.env.FAKE_HOST_OUT) fs.appendFileSync(process.env.FAKE_HOST_OUT, JSON.stringify({ title, cwd: process.cwd(), input }) + '\\n');",
  ].join('\n'));
  return file;
}

function exhausted(host) {
  return { ...host, provider: '', providers: [], manualQuota: [{ name: '测试额度', tokens: 0 }], headless: [] };
}

function freeHost(fake) {
  return { manualQuota: [{ name: '测试额度', tokens: 100000000, free: true }], headless: [process.execPath, fake, '{sessionTitle}', '{prompt}'] };
}

function fixture(t, { routerHost = '', hosts } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-dispatch-modes-'));
  const flasksDir = resolveFlasksRoot(dir);
  t.after(() => Promise.all([dir, flasksDir].map((target) => fs.promises.rm(target, {
    recursive: true, force: true, maxRetries: 10,
  }))));
  fs.mkdirSync(path.join(dir, '.git'));
  assert.equal(run(dir, ['init']).status, 0);
  assert.equal(run(dir, ['plan', 'dispatch modes']).status, 0);
  const fake = fakeHost(dir);
  const free = freeHost(fake);
  const entries = typeof hosts === 'function' ? hosts(fake, free) : (hosts || {});
  const config = {
    routerHost,
    hosts: {
      codex: exhausted({ label: 'Codex', tags: [], nativeSubagent: false, parallel: 2 }),
      cursor: exhausted({ label: 'Cursor', tags: [], nativeSubagent: false, parallel: 2 }),
      zcode: exhausted({ label: 'Zcode', tags: [], nativeSubagent: false, parallel: 2 }),
      claude: exhausted({ label: 'Claude', tags: [], nativeSubagent: false, parallel: 2 }),
      antigravity: exhausted({ label: 'Antigravity', tags: [], nativeSubagent: false, parallel: 3 }),
      ...entries,
    },
  };
  fs.mkdirSync(path.join(dir, '.team'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.team', 'hosts.json'), JSON.stringify(config), 'utf8');
  return { dir, fake, free, env: { ...process.env, TEAM_OPEN_DRY: '1' } };
}

test('DEFAULT_HOSTS / loadHosts：routerHost 默认空，nativeSubagent 默认 false，旧 hosts.json 兼容', (t) => {
  assert.equal(DEFAULT_HOSTS.routerHost, '');
  for (const host of Object.values(DEFAULT_HOSTS.hosts)) assert.equal(host.nativeSubagent, false);

  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'team-hosts-legacy-'));
  t.after(() => fs.rmSync(td, { recursive: true, force: true }));
  fs.writeFileSync(path.join(td, 'hosts.json'), JSON.stringify({ hosts: { codex: { headless: ['x'] } } }), 'utf8');
  const cfg = loadHosts(td);
  assert.equal(cfg.routerHost, '');
  assert.equal(cfg.hosts.codex.nativeSubagent, false);
  assert.equal(cfg.hosts.codex.parallel, 2, '旧配置仍继承默认字段');
});

test('selectDispatchMode：auto 优先 subagent；并发已满时降级并记录原因', (t) => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'team-select-mode-'));
  t.after(() => fs.rmSync(td, { recursive: true, force: true }));
  fs.writeFileSync(path.join(td, 'hosts.json'), JSON.stringify({
    routerHost: 'dsh',
    hosts: {
      dsh: {
        label: 'DSH', provider: 'p', nativeSubagent: true, parallel: 2,
        manualQuota: [{ name: '额度', tokens: 100000000 }],
        headless: ['dsh', '{prompt}'],
      },
    },
  }), 'utf8');
  const picked = selectDispatchMode({
    td, mode: 'auto', text: '配置修复', host: 'generic',
    background: (id) => id === 'dsh',
  });
  assert.equal(picked.mode, 'subagent');
  assert.equal(picked.host, 'dsh');
  assert.match(picked.reason, /nativeSubagent/);

  const busy = selectDispatchMode({
    td, mode: 'auto', text: '配置修复', host: 'generic', load: { dsh: 2 },
    background: (id) => id === 'dsh',
  });
  assert.equal(busy.mode, 'headless');
  assert.ok(busy.skipped.some((s) => s.mode === 'subagent' && /并发已满/.test(s.reason)));

  assert.throws(() => selectDispatchMode({ td, mode: 'teleport' }), /--mode 只能是/);
});

test('subagent：--dry-run 返回启动参数且不落盘、不建工作树、不写交接', (t) => {
  const { dir, free } = fixture(t, { routerHost: 'dsh', hosts: (fake, host) => ({ dsh: { label: 'DSH', nativeSubagent: true, parallel: 2, ...host } }) });
  const env = { ...process.env, TEAM_OPEN_DRY: '1' };
  const proof = json(dir, ['ticket', 'dispatch', '--title', '配置修复', '--goal', '改配置', '--dry-run'], env);

  assert.equal(proof.dryRun, true);
  assert.equal(proof.mode, 'subagent');
  assert.equal(proof.host, 'dsh');
  assert.equal(proof.spawn, false);
  assert.equal(proof.headless, null);
  assert.equal(proof.handoff, null);
  assert.ok(proof.subagent);
  for (const key of ['promptFile', 'prompt', 'cwd', 'briefFile', 'workerId', 'ticketId', 'next']) {
    assert.ok(proof.subagent[key], `subagent.${key} 缺失`);
  }
  assert.match(proof.subagent.cwd, /\.flasks[\\/]/);
  assert.match(proof.subagent.prompt, new RegExp(proof.subagent.briefFile.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')));
  assert.equal(fs.existsSync(proof.subagent.promptFile), false, 'dry-run 不写子智能体提示词');
  assert.equal(fs.existsSync(resolveFlasksRoot(dir)), false, 'dry-run 不建工作树');
  assert.equal(fs.existsSync(path.join(dir, '.team', 'tickets.json')), false, 'dry-run 不建工单');
  assert.equal(fs.existsSync(path.join(dir, '.team', 'handoff')), false, 'dry-run 不写交接');
});

test('subagent：默认不启动进程、不写“请新开会话粘贴”；relaunch 重新返回启动参数', (t) => {
  const { dir, free } = fixture(t, { routerHost: 'dsh', hosts: (fake, host) => ({ dsh: { label: 'DSH', nativeSubagent: true, parallel: 2, ...host } }) });
  const env = { ...process.env, TEAM_OPEN_DRY: '1' };
  const proof = json(dir, ['ticket', 'dispatch', '--title', '配置修复', '--goal', '改配置'], env);

  assert.equal(proof.mode, 'subagent');
  assert.ok(fs.existsSync(proof.subagent.promptFile));
  assert.ok(fs.existsSync(proof.subagent.briefFile));
  assert.equal(proof.ticket.execution.mode, 'subagent');
  assert.equal(proof.ticket.assignment.mode, 'subagent');
  assert.equal(proof.handoff, null);
  assert.equal(proof.spawn, false);
  assert.equal(proof.spawnProof, null);
  assert.equal(fs.existsSync(path.join(dir, '.team', 'handoff', 'TICKET-T-001.md')), false);
  const handoffBody = proof.subagent.prompt;
  assert.doesNotMatch(handoffBody, /请新开 Worker 会话粘贴/);

  const status = json(dir, ['status', '--json'], env);
  assert.equal(status.dispatch.defaultMode, 'auto');
  assert.equal(status.dispatch.routerHost, 'dsh');
  assert.deepEqual(status.dispatch.nativeSubagentHosts, ['dsh']);
  assert.equal(status.workers.find((w) => w.ticketId === proof.ticket.id).mode, 'subagent');

  const relaunched = json(dir, ['ticket', 'relaunch', '--id', proof.ticket.id], env);
  assert.equal(relaunched.ok, true);
  assert.equal(relaunched.mode, 'subagent');
  assert.equal(relaunched.subagent.promptFile, relaunched.promptFile);
  assert.ok(relaunched.subagent.prompt);
  assert.equal(relaunched.subagent.cwd, proof.subagent.cwd);
});

test('headless：命令不存在时按排名顺延，返回值列出失败原因', async (t) => {
  const { dir, fake, free } = fixture(t, {
    hosts: (fakeHostPath, host) => ({
      codex: {
        label: 'Codex', tags: ['后台', '线程', '配置'], nativeSubagent: false, parallel: 2,
        manualQuota: [{ name: '测试额度', tokens: 100000000, free: true }],
        headless: ['definitely-not-a-real-command-xyz', '{prompt}'],
      },
      dsh: { label: 'DSH', tags: [], nativeSubagent: false, parallel: 2, ...host },
    }),
  });
  const outFile = path.join(dir, 'fake-out.jsonl');
  const env = { ...process.env, TEAM_OPEN_DRY: '0', FAKE_HOST_OUT: outFile };
  const proof = json(dir, ['ticket', 'dispatch', '--title', '后台线程配置修复', '--goal', '改配置并补测试'], env);

  assert.equal(proof.mode, 'headless');
  assert.equal(proof.host, 'dsh');
  assert.equal(proof.headless.ok, true);
  assert.ok(proof.headlessAttempts.some((a) => a.host === 'codex' && /命令不存在/.test(a.reason)));
  assert.equal(proof.spawn, false, 'headless 不开可见窗口');
  assert.equal(proof.handoff, null);

  const deadline = Date.now() + 8000;
  while (!fs.existsSync(outFile) && Date.now() < deadline) await setTimeout(50);
  assert.ok(fs.existsSync(outFile), '后台宿主进程应被拉起');
  const line = JSON.parse(fs.readFileSync(outFile, 'utf8').trim().split(/\r?\n/)[0]);
  assert.match(line.input, new RegExp(proof.worker.briefFile.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')));
});

test('默认不调用开窗逻辑：headless 派工 spawnProof 为空、无粘贴交接', (t) => {
  const { dir } = fixture(t, {
    hosts: (fake, host) => ({ dsh: { label: 'DSH', tags: ['配置'], nativeSubagent: false, parallel: 2, ...host } }),
  });
  const proof = json(dir, ['ticket', 'dispatch', '--title', '配置修复', '--host', 'dsh'], { ...process.env, TEAM_OPEN_DRY: '1' });
  assert.equal(proof.mode, 'headless');
  assert.equal(proof.spawn, false);
  assert.equal(proof.spawnProof, null);
  assert.equal(proof.handoff, null);
  assert.equal(proof.launch.skipped, false);
  assert.equal(fs.existsSync(path.join(dir, '.team', 'handoff', 'TICKET-T-001.md')), false);
});

test('reroute：沿用 auto 顺序，subagent 宿主已用过时顺延到后台宿主', (t) => {
  const { dir, free } = fixture(t, {
    routerHost: 'dsh',
    hosts: (fake, host) => ({
      dsh: { label: 'DSH', nativeSubagent: true, parallel: 2, ...host },
      codex: { label: 'Codex', tags: [], nativeSubagent: false, parallel: 2, ...host },
    }),
  });
  const env = { ...process.env, TEAM_OPEN_DRY: '1' };
  const first = json(dir, ['ticket', 'dispatch', '--title', '配置修复'], env);
  assert.equal(first.mode, 'subagent');

  const rerouted = json(dir, ['ticket', 'reroute', '--id', first.ticket.id], env);
  assert.equal(rerouted.mode, 'headless');
  assert.equal(rerouted.host, 'codex');
  assert.ok(rerouted.reason || rerouted.modeReason);
  const tickets = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'tickets.json'), 'utf8')).tickets;
  assert.equal(tickets.length, 1, '改派复用原工单');
  assert.deepEqual(tickets[0].hostHistory, ['dsh', 'codex']);
});

test('modules dispatch --dry-run：返回模式与理由，不落盘、不建工作树', (t) => {
  const { dir } = fixture(t, {
    hosts: (fake, host) => ({ dsh: { label: 'DSH', tags: ['配置'], nativeSubagent: false, parallel: 2, ...host } }),
  });
  const env = { ...process.env, TEAM_OPEN_DRY: '1' };
  assert.equal(run(dir, ['intake', '--goal', '配置'], env).status, 0);
  assert.equal(run(dir, ['decide', 'feasibility', '--verdict', 'do', '--reason', '做'], env).status, 0);
  assert.equal(run(dir, ['modules', 'plan', '--title', '配置修复', '--deliverable', 'README.md'], env).status, 0);
  assert.equal(run(dir, ['confirm'], env).status, 0);
  const proof = json(dir, ['modules', 'dispatch', '--dry-run'], env);
  assert.equal(proof.dispatched.length, 1);
  assert.equal(proof.dispatched[0].mode, 'headless');
  assert.ok(proof.dispatched[0].modeReason);
  assert.equal(fs.existsSync(resolveFlasksRoot(dir)), false);
  const mods = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'modules.json'), 'utf8'));
  assert.equal(mods.modules[0].ticketId, null, 'dry-run 不回写模块工单号');
  assert.equal(fs.existsSync(path.join(dir, '.team', 'tickets.json')), false, 'dry-run 不建工单');
});

test('--mode manual 显式人工兜底；非法模式直接报错', (t) => {
  const { dir } = fixture(t, {
    hosts: (fake, host) => ({ dsh: { label: 'DSH', tags: [], nativeSubagent: false, parallel: 2, ...host } }),
  });
  const env = { ...process.env, TEAM_OPEN_DRY: '1' };
  const manual = json(dir, ['ticket', 'dispatch', '--title', '人工任务', '--mode', 'manual', '--host', 'generic'], env);
  assert.equal(manual.mode, 'manual');
  assert.equal(manual.spawn, false);
  assert.equal(manual.humanNext.includes('降级人工'), true);
  assert.ok(manual.handoff?.handoffFile);

  const bad = run(dir, ['ticket', 'dispatch', '--title', '坏模式', '--mode', 'teleport'], env);
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /--mode 只能是/);
});
