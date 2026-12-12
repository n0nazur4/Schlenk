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
import { setTimeout } from 'node:timers/promises';
import { quotaState, hostQuota, routeHost, isQuotaError, DEFAULT_HOSTS, inferTier, selectModel } from '../../src/host-router.mjs';
import { recordSnapshots, loadHistory, burnFor } from '../../src/quota-history.mjs';
import { launchWorker } from '../../src/host-launch.mjs';
import { resolveFlasksRoot } from '../../src/flasks.mjs';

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
    antigravity: { ok: true, at, windows: [{ label: '配额窗口', usedPercent: 10 }] },
  };
}

function run(cwd, args, env = {}) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd, encoding: 'utf8', windowsHide: true,
    env: { ...process.env, TEAM_OPEN_DRY: '1', ...env },
  });
}

function fixture(snapshots, prefix = 'team-host-router-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  fs.mkdirSync(path.join(dir, '.git'));
  const quotaFile = path.join(dir, 'state.json');
  fs.writeFileSync(quotaFile, JSON.stringify({ snapshots }), 'utf8');
  const env = { TEAM_QUOTA_FILE: quotaFile };
  assert.equal(run(dir, ['init'], env).status, 0);
  assert.equal(run(dir, ['plan', 'host router'], env).status, 0);
  assert.equal(run(dir, ['confirm'], env).status, 0);
  // 显式 --host codex 要先选 worker 模型才放行派工（不继承父会话模型）
  assert.equal(run(dir, ['decide', 'set', '--codex-worker', 'vendor/test-worker'], env).status, 0);
  return { dir, env };
}

function writeAociFixture(dir, role) {
  fs.writeFileSync(path.join(dir, 'aoci.txt'), [
    '#AOCI-ROOT-MANIFEST: 1',
    '#Format-Version: cognition-volumes/v1',
    '#Volume: id=code kind=code path=aoci.code.txt format=object-fras-v2 depends=- state=enabled',
  ].join('\n'));
  fs.writeFileSync(path.join(dir, 'aoci.code.txt'), [
    '#AOCI-CODE-VOLUME: 1', '===/<repository>/===',
    'a.txt[IU7T]: F:' + role + ' | R:- | A:- | S:-',
    'future.txt[IU8T]: F:文件已过时 | R:- | A:- | S:-',
  ].join('\n'));
}

test('CLI：modules plan 的单个现有交付文件可提供只读 AOCI 背景', (t) => {
  const { dir, env } = fixture(healthySnapshots());
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.rmSync(path.join(dir, '.git'), { recursive: true, force: true });
  assert.equal(spawnSync('git', ['-C', dir, 'init', '-q'], { windowsHide: true }).status, 0);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'file');
  writeAociFixture(dir, '当前文件职责');
  const modules = [['existing', 'a.txt'], ['future', 'future.txt'], ['prose', '修改 a.txt']];
  for (const [id, deliverable] of modules) {
    const res = run(dir, ['modules', 'plan', '--id', id, '--title', id, '--deliverable', deliverable], env);
    assert.equal(res.status, 0, res.stderr);
  }
  assert.equal(run(dir, ['decide', 'feasibility', '--verdict', 'do', '--reason', 'ok'], env).status, 0);
  const res = run(dir, ['modules', 'dispatch', '--host', 'codex'], env);
  assert.equal(res.status, 0, res.stderr);
  for (const item of JSON.parse(res.stdout).dispatched) {
    const brief = JSON.parse(fs.readFileSync(item.briefFile, 'utf8'));
    assert.deepEqual(brief.workspace.writeSet, []);
    assert.ok(fs.readFileSync(item.promptFile, 'utf8').includes(item.briefFile));
    if (item.moduleId === 'existing') assert.deepEqual(brief.codeContext.files.map((file) => file.path), ['a.txt']);
    else assert.equal(brief.codeContext, undefined);
  }
});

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
  assert.equal(proof.mode, 'headless');
  assert.match(proof.routing.reason, /擅长/);
  const pack = fs.readFileSync(proof.worker.promptFile, 'utf8');
  assert.match(pack, /派工理由/);
  const brief = JSON.parse(fs.readFileSync(proof.worker.briefFile, 'utf8'));
  assert.equal(brief.ticket.id, proof.ticket.id);
  assert.equal(brief.markdown, proof.worker.promptFile);
  assert.equal(path.normalize(brief.workspace.cwd), dir);
  assert.equal(proof.handoff, null, 'headless 不需要人工粘贴交接');
  assert.equal(proof.ticket.execution.mode, 'headless');
  assert.doesNotMatch(JSON.stringify(brief), /派工理由|hostHistory/);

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
  const dispatched = JSON.parse(out.stdout).dispatched;
  const hosts = dispatched.map((x) => x.host);
  for (const item of dispatched) {
    assert.equal(JSON.parse(fs.readFileSync(item.briefFile, 'utf8')).ticket.id, item.ticketId);
  }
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

test('CLI：JSON 工单贯穿实际后台启动、原地重启和 403 改派', async (t) => {
  const { dir, env } = fixture(healthySnapshots(), 'team host 工作树 & ');
  t.after(() => Promise.all([dir, resolveFlasksRoot(dir)].map((target) => fs.promises.rm(target, {
    recursive: true, force: true, maxRetries: 10,
  }))));
  const git = (args) => {
    const result = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
  };
  fs.rmSync(path.join(dir, '.git'), { recursive: true, force: true });
  git(['init', '-q']);
  git(['config', 'user.email', 't@t']);
  git(['config', 'user.name', 't']);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'x');
  writeAociFixture(dir, '初始工作树职责');
  git(['add', 'a.txt', 'aoci.txt', 'aoci.code.txt']);
  git(['commit', '-q', '-m', 'init']);

  const td = path.join(dir, '.team');
  const fake = path.join(dir, 'fake host.mjs');
  fs.writeFileSync(fake, [
    "import fs from 'node:fs';",
    "const [title, prompt] = process.argv.slice(2);",
    "const input = prompt === '-' ? fs.readFileSync(0, 'utf8') : prompt;",
    "const briefFile = prompt === '-' ? input.split('\\n')[1] : /JSON：(.+)。执行及回写说明：/u.exec(input)[1];",
    "console.log(JSON.stringify({ title, cwd: process.cwd(), input, brief: JSON.parse(fs.readFileSync(briefFile, 'utf8')) }));",
  ].join('\n'));
  fs.writeFileSync(path.join(td, 'hosts.json'), JSON.stringify({
    hosts: Object.fromEntries(Object.keys(cfg.hosts).map((host) => [host, {
      headless: [process.execPath, fake, '{sessionTitle}', host === 'codex' ? '-' : '{prompt}'],
      privateMarker: 'fixture-secret-should-never-enter-the-brief',
    }])),
  }));
  const launchEnv = { ...env, TEAM_OPEN_DRY: '0' };
  const session = '导出修复 "双引号" & %PATH%';
  const title = '导出改后台线程 "原样"';
  const goal = '修复卡死并补测试。保留quota余额不足的说明示例。\n' + '请查阅长说明。'.repeat(40) + '仅 Markdown 保留此细节。';
  const dispatch = run(dir, ['ticket', 'dispatch', '--title', title, '--goal', goal,
    '--session', session, '--host', 'codex', '--launch', '--worker', 'w-exp', '--paths', 'a.txt,src/**'], launchEnv);
  assert.equal(dispatch.status, 0, dispatch.stderr);
  const proof = JSON.parse(dispatch.stdout);
  const { ticket, worker, headless } = proof;
  const assertBrief = (brief, current) => {
    assert.equal(brief.schemaVersion, 1);
    assert.deepEqual(brief.ticket, {
      id: ticket.id, title, goal: goal.replace('\n', ' ').slice(0, 200), goalHasDetails: true,
    });
    assert.deepEqual(brief.workspace, {
      cwd: current.headless.cwd, branch: current.headless.branch, writeSet: ['a.txt', 'src/**'],
    });
    assert.equal(brief.assignment.workerId, current.worker.id);
    assert.equal(brief.assignment.sessionLabel, session);
    assert.equal(brief.assignment.host, current.host);
    if (current.ticket?.assignment?.model || current.ticket?.execution?.model) {
      assert.equal(
        brief.assignment.model,
        current.ticket.assignment?.model || current.ticket.execution?.model,
      );
    }
    assert.deepEqual(brief.report.command.slice(-4), ['ticket', 'report', '--id', ticket.id]);
    assert.equal(path.normalize(brief.report.cwd), dir);
    assert.deepEqual(brief.report.kinds, ['ready', 'blocked']);
    assert.equal(brief.markdown, current.worker.promptFile);
    assert.match(fs.readFileSync(brief.markdown, 'utf8'), /仅 Markdown 保留此细节/);
    assert.doesNotMatch(JSON.stringify(brief), /仅 Markdown 保留此细节|fixture-secret|hostHistory|reports/);
  };
  async function waitForHost(log, runNumber) {
    const deadline = Date.now() + 8000;
    do {
      const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').slice(0, -1) : [];
      const line = lines.filter((entry) => entry.startsWith('{'))[runNumber - 1];
      if (line) return JSON.parse(line);
      assert.doesNotMatch(lines.join('\n'), /Error|could not/i);
      await setTimeout(30);
    } while (Date.now() < deadline);
    assert.fail('模拟宿主未读取 JSON 工单：' + log);
  }
  assert.ok(headless.ok);
  assert.equal(headless.branch, 'team/w-exp');
  assert.equal(headless.briefFile, worker.briefFile);
  const first = await waitForHost(headless.log, 1);
  assert.equal(first.title, session);
  assert.equal(path.normalize(first.cwd), path.normalize(headless.cwd));
  assertBrief(first.brief, proof);
  assert.equal(first.brief.codeContext.files[0].role, '初始工作树职责');
  assert.ok(first.input.includes(worker.briefFile));
  const firstExit = run(dir, ['wait', '--ids', worker.id, '--timeout-sec', '30'], launchEnv);
  assert.equal(firstExit.status, 0, firstExit.stderr || firstExit.stdout);
  const cooldownFile = path.join(td, 'host-cooldowns.json');
  const cooldownState = fs.existsSync(cooldownFile) ? fs.readFileSync(cooldownFile, 'utf8') : '{"hosts":{}}';
  assert.notEqual(JSON.parse(cooldownState).hosts.codex?.state, 'open', 'stdout echoed the prompt but did not report a quota failure');

  // An older dispatch can lack the JSON file. Relaunch derives it from the existing ticket.
  fs.unlinkSync(worker.briefFile);
  fs.writeFileSync(path.join(headless.cwd, 'a.txt'), 'existing edits');
  writeAociFixture(headless.cwd, '仅当前工作树索引改动');
  const restart = run(dir, ['ticket', 'relaunch', '--id', ticket.id], launchEnv);
  assert.equal(restart.status, 0, `cooldowns=${cooldownState}\nstdout=${restart.stdout}\nstderr=${restart.stderr}`);
  const relaunched = JSON.parse(restart.stdout);
  assert.equal(relaunched.ok, true);
  assert.equal(relaunched.cwd, headless.cwd);
  assert.deepEqual(relaunched.sessionTitle, headless.sessionTitle);
  assert.equal(fs.readFileSync(path.join(relaunched.cwd, 'a.txt'), 'utf8'), 'existing edits');
  const second = await waitForHost(headless.log, 2);
  assert.equal(second.brief.codeContext.files[0].role, '仅当前工作树索引改动');
  assert.equal(second.brief.codeContext.verification, 'advisory');
  assertBrief(second.brief, proof);

  const report = run(dir, ['ticket', 'report', '--id', ticket.id, '--kind', 'blocked',
    '--conclusion', '中断', '--gap', '403 预扣费额度失败'], launchEnv);
  assert.equal(report.status, 0, report.stderr);
  assert.match(report.stdout, /"rerouted": true/);
  const rerouted = JSON.parse(fs.readFileSync(path.join(td, 'dispatch-proof.json'), 'utf8'));
  assert.notEqual(rerouted.host, proof.host);
  assert.notEqual(rerouted.worker.briefFile, worker.briefFile);
  assert.equal(rerouted.ticket.id, ticket.id);
  const next = await waitForHost(rerouted.headless.log, 1);
  assert.equal(next.title, session);
  assert.ok(next.input.includes(rerouted.worker.briefFile));
  assert.equal(path.normalize(next.cwd), path.normalize(rerouted.headless.cwd));
  assertBrief(next.brief, rerouted);
  assert.equal(next.brief.codeContext.files[0].role, '初始工作树职责');
  const tickets = JSON.parse(fs.readFileSync(path.join(td, 'tickets.json'), 'utf8')).tickets;
  assert.equal(tickets.length, 1);
  assert.equal(tickets[0].launch.sessionTitle.title, session);
});

test('watchdog: structured stdout HTTP 429 still opens the host cooldown', async (t) => {
  const { dir, env } = fixture(healthySnapshots(), 'team structured 429 ');
  t.after(() => Promise.all([dir, resolveFlasksRoot(dir)].map((target) => fs.promises.rm(target, {
    recursive: true, force: true, maxRetries: 10,
  }))));
  const td = path.join(dir, '.team');
  const fake = path.join(dir, 'structured-429.mjs');
  fs.writeFileSync(fake, "console.log(JSON.stringify({type:'error',error:{message:'HTTP 429 rate limit exceeded'}})); process.exitCode=1;\n");
  fs.writeFileSync(path.join(td, 'hosts.json'), JSON.stringify({
    hosts: Object.fromEntries(Object.keys(cfg.hosts).map((host) => [host, {
      headless: host === 'codex' ? [process.execPath, fake] : [],
    }])) ,
  }));
  const launchEnv = { ...env, TEAM_OPEN_DRY: '0' };
  const dispatch = run(dir, ['ticket', 'dispatch', '--title', 'structured 429', '--goal', '回归结构化输出错误',
    '--host', 'codex', '--launch', '--worker', 'w-429'], launchEnv);
  assert.equal(dispatch.status, 0, dispatch.stderr);
  const proof = JSON.parse(dispatch.stdout);
  const waited = run(dir, ['wait', '--ids', proof.worker.id, '--timeout-sec', '30'], launchEnv);
  assert.equal(waited.status, 0, waited.stderr || waited.stdout);
  const cooldowns = JSON.parse(fs.readFileSync(path.join(td, 'host-cooldowns.json'), 'utf8'));
  assert.equal(cooldowns.hosts.codex?.state, 'open');
});

test('launchWorker: Claude plans a native title and configured wrappers get a single title argument', (t) => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-launch-title-'));
  t.after(() => fs.rmSync(td, { recursive: true, force: true }));
  const sessionLabel = '--会话标题 "双引号" %PATH% & more';
  const base = { host: 'claude', ticketId: 'T-901', workerId: 'w-title', sessionLabel,
    promptFile: path.join(td, 'p.md'), td, teamCli: cli, dryRun: true };
  const native = launchWorker(base);
  assert.deepEqual(native.sessionTitle, { title: sessionLabel, via: 'claude-name', status: 'planned' });
  assert.deepEqual(native.command.slice(1), [`--name=${sessionLabel}`, '-p', '--add-dir', td, '--', '<prompt>']);
  const wrapped = launchWorker({
    ...base,
    hostCfg: { headless: ['wrapper', '--verified-title', '{sessionTitle}', '{prompt}'] },
  });
  assert.deepEqual(wrapped.sessionTitle, { title: sessionLabel, via: 'configured-argument', status: 'planned' });
  assert.deepEqual(wrapped.command, ['wrapper', '--verified-title', sessionLabel, '<prompt>']);
});

test('quotaState：返回已用比例与重置剩余分钟', () => {
  const s = quotaState({ ok: true, at: NOW, windows: [{ label: '5小时', usedPercent: 87, resetAt: NOW / 1000 + 1800 }] }, cfg, NOW);
  assert.equal(s.usedPercent, 87);
  assert.equal(s.resetInMin, 30);
  assert.ok(s.resetAt > NOW);
  const bal = quotaState({ ok: true, at: NOW, balance: 80, currency: 'CNY' }, cfg, NOW);
  assert.equal(bal.balance, 80);
  assert.equal(bal.currency, 'CNY');
});

test('quotaState：识别 ai-pet 的 resetsAt（复数、秒）', () => {
  const s = quotaState({ ok: true, at: NOW, windows: [{ label: '5小时', usedPercent: 100, resetsAt: NOW / 1000 + 3 * 3600 }] }, cfg, NOW);
  assert.equal(s.state, 'exhausted');
  assert.equal(s.resetInMin, 180);
  assert.ok(s.resetAt > NOW);
});

test('hostQuota：手工额度兜底时，重置时间从其它来源补上', () => {
  const q = hostQuota(cfg.hosts.zcode, { zhipu: { ok: true, at: NOW, windows: [{ label: '每周积分', usedPercent: 100, resetsAt: NOW / 1000 + 3600 }] } }, cfg, NOW);
  assert.equal(q.state, 'ok');
  assert.ok(q.resetAt > NOW, '应从 zhipu 来源补 resetAt');
  assert.equal(q.resetInMin, 60);
});

test('routeHost：没有历史时用 todayUsage 估余额 runway', () => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'team-today-'));
  const snaps = { deepseek: { ok: true, at: NOW, balance: 100, currency: 'CNY', todayUsage: 50 } };
  const r = routeHost({ td, text: '配置核对', exclude: ['codex', 'cursor', 'zcode', 'claude'], quota: { snapshots: snaps }, now: NOW });
  assert.equal(r.host, 'dsh');
  const burn = r.ranking[0].burn;
  assert.equal(burn.source, 'todayUsage');
  assert.ok(burn.runwayHours > 40 && burn.runwayHours < 60, `100/50 天≈48h，实际 ${burn.runwayHours}`);
});

test('quota-history：按快照首尾差算余额消耗速度与 runway', () => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'team-burn-'));
  recordSnapshots(td, { deepseek: { ok: true, at: NOW, balance: 100, currency: 'CNY' } }, NOW);
  recordSnapshots(td, { deepseek: { ok: true, at: NOW + 3600_000, balance: 70, currency: 'CNY' } }, NOW + 3600_000);
  const store = loadHistory(td);
  const b = burnFor(store, 'deepseek', NOW + 3600_000);
  assert.ok(b, '两个样本应能估速率');
  assert.equal(b.balanceDropPerHour, 30);
  assert.ok(b.runwayHours > 2.2 && b.runwayHours < 2.5, `runway 70/30≈2.3h，实际 ${b.runwayHours}`);
  assert.equal(b.samples, 2);
});

test('inferTier/selectModel：轻任务走轻量档，版本整合走强档', () => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'team-tier-'));
  const light = inferTier({ text: '核对文档清单与文案', paths: ['README.md'] });
  assert.equal(light.tier, 'light');
  const deep = inferTier({ text: '版本整合与发布说明', paths: [] });
  assert.equal(deep.tier, 'deep');
  const ui = inferTier({ text: '界面交互优化与视觉核对', paths: ['src/renderer/panel.js'], category: { id: 'ui' } });
  assert.equal(ui.tier, 'standard', 'UI 任务虽有“核对”也不降到轻量档');
  assert.equal(selectModel(DEFAULT_HOSTS.hosts.codex, 'light').id, 'gpt-6.1-terra');
  assert.equal(selectModel(DEFAULT_HOSTS.hosts.codex, 'light').effort, 'low');
  assert.equal(selectModel(DEFAULT_HOSTS.hosts.codex, 'deep').id, 'gpt-6.2-sol');
  assert.equal(selectModel(DEFAULT_HOSTS.hosts.codex, 'deep').effort, 'high');
  assert.equal(selectModel(DEFAULT_HOSTS.hosts.dsh, 'light').id, 'deepseek-chat');
  assert.ok(fs.existsSync(path.join(td)), '临时目录可用');
});

test('routeHost：按难度选模型档；显式 --tier 覆盖推断', () => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'team-tier-route-'));
  const snaps = healthySnapshots(NOW);
  const light = routeHost({ td, text: '核对文档清单与文案', paths: ['README.md'], exclude: ['cursor', 'zcode', 'dsh', 'claude'], quota: { snapshots: snaps }, now: NOW });
  assert.equal(light.host, 'codex');
  assert.equal(light.model, 'gpt-6.1-terra');
  assert.equal(light.tier, 'light');
  const deep = routeHost({ td, text: '版本整合与发布说明', exclude: ['cursor', 'zcode', 'dsh', 'claude'], quota: { snapshots: snaps }, now: NOW });
  assert.equal(deep.model, 'gpt-6.2-sol');
  assert.equal(deep.tier, 'deep');
  const forced = routeHost({ td, text: '核对文档清单', tier: 'deep', exclude: ['cursor', 'zcode', 'dsh', 'claude'], quota: { snapshots: snaps }, now: NOW });
  assert.equal(forced.tier, 'deep');
  assert.match(forced.reason, /显式指定/);
});

test('routeHost：额度消耗过快（runway 不足）的宿主被降分', () => {
  const make = () => fs.mkdtempSync(path.join(os.tmpdir(), 'team-runway-'));
  const empty = make();
  const burned = make();
  const snap = { codex: { ok: true, at: NOW, windows: [{ label: '5小时', usedPercent: 90, resetAt: NOW / 1000 + 6 * 3600 }] } };
  const excl = ['cursor', 'zcode', 'dsh', 'claude', 'antigravity'];
  const a = routeHost({ td: empty, text: '后台线程修复', exclude: excl, quota: { snapshots: snap }, now: NOW });
  // 预先灌入 2 小时涨 50% 的历史，runway ≈ 0.4h
  recordSnapshots(burned, { codex: { ok: true, at: NOW - 2 * 3600_000, windows: [{ label: '5小时', usedPercent: 40, resetAt: NOW / 1000 + 8 * 3600 }] } }, NOW - 2 * 3600_000);
  recordSnapshots(burned, { codex: { ok: true, at: NOW, windows: [{ label: '5小时', usedPercent: 90, resetAt: NOW / 1000 + 6 * 3600 }] } }, NOW);
  const b = routeHost({ td: burned, text: '后台线程修复', exclude: excl, quota: { snapshots: snap }, now: NOW });
  assert.equal(a.host, 'codex');
  assert.equal(b.host, 'codex');
  assert.ok(b.ranking[0].burn.runwayHours < 1, `应识别短 runway，实际 ${b.ranking[0].burn.runwayHours}`);
  assert.ok(b.ranking[0].score < a.ranking[0].score, `短 runway 应降分：${b.ranking[0].score} vs ${a.ranking[0].score}`);
});

test('routeHost：全部耗尽时错误里带最早重置时间', () => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'team-retry-'));
  fs.writeFileSync(path.join(td, 'hosts.json'), JSON.stringify({
    hosts: Object.fromEntries(Object.entries(DEFAULT_HOSTS.hosts).map(([k, h]) => [k, { ...h, manualQuota: [] }])),
  }), 'utf8');
  const dead = Object.fromEntries(Object.keys(healthySnapshots()).map((k) => [k, {
    ok: true, at: NOW, windows: [{ label: '窗口', usedPercent: 100, resetAt: NOW / 1000 + 3600 }],
  }]));
  let err;
  try {
    routeHost({ td, text: 'x', quota: { snapshots: dead }, now: NOW });
  } catch (e) { err = e; }
  assert.ok(err);
  assert.equal(err.code, 'NO_HOST');
  assert.equal(err.retryInMin, 60);
  assert.match(err.message, /恢复/);
});

test('launchWorker：模型档填入 headless 模板，空 effort 不留下空参数', () => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'team-launch-'));
  fs.mkdirSync(td, { recursive: true });
  const base = {
    host: 'codex', ticketId: 'T-900', workerId: 'w-model', promptFile: path.join(td, 'p.md'), td, teamCli: cli, dryRun: true,
  };
  const full = launchWorker({ ...base, hostCfg: { headless: ['codex', 'exec', '-m', '{model}', '-c', 'model_reasoning_effort="{effort}"', '-'] }, model: { id: 'gpt-6.1-terra', effort: 'low', tier: 'light' } });
  assert.ok(full.command.join(' ').includes('-m gpt-6.1-terra'));
  assert.ok(full.command.join(' ').includes('model_reasoning_effort="low"'));
  const noEffort = launchWorker({ ...base, hostCfg: { headless: ['codex', 'exec', '-m', '{model}', '-c', 'model_reasoning_effort="{effort}"', '-'] }, model: { id: 'deepseek-chat', effort: '', tier: 'standard' } });
  assert.ok(!noEffort.command.includes('model_reasoning_effort=""'), '空 effort 应被清理');
  assert.ok(noEffort.command.join(' ').includes('-m deepseek-chat'));
});
