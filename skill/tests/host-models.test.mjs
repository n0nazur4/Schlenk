/**
 * 按宿主指定模型（T-011）：
 * - hosts.json 的 hosts.<id>.models[] 通用化：id / label / provider / tier / tags / context / inPrice / outPrice；
 *   没写的字段沿用宿主默认值，旧配置（只有 model）兼容
 * - 额度按模型判断：模型带 provider 时用该渠道的快照；耗尽时 --host auto 不选它
 * - 派工命令 --model <id> 显式指定，优先于 --tier；只在提供该模型的宿主里选
 * - 后台启动：模板 {model} 占位、models[].args 追加、models[].headless 覆盖整条命令
 * - team hosts 列出每个宿主的可选模型及额度；派工凭证与工单记录实际模型；subagent 返回值带模型
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEFAULT_HOSTS, loadHosts, selectModel, findHostModel, hostModelEntries, hostQuota, routeHost } from '../../src/host-router.mjs';
import { launchWorker, DEFAULT_HEADLESS, modelLaunchVia } from '../../src/host-launch.mjs';
import { resolveFlasksRoot } from '../../src/flasks.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = path.join(root, 'skill', 'scripts', 'team.mjs');
const NOW = Date.UTC(2026, 11, 7, 4, 0, 0);

function run(cwd, args, env = {}) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd, encoding: 'utf8', windowsHide: true,
    env: { ...process.env, TEAM_OPEN_DRY: '1', ...env },
  });
}

function json(cwd, args, env) {
  const r = run(cwd, args, env);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return JSON.parse(r.stdout);
}

function exhausted(host) {
  return { ...host, provider: '', providers: [], manualQuota: [{ name: '测试额度', tokens: 0 }], headless: [] };
}

/** 宿主 qoder：两个模型，一个走模板 {model}，一个靠 models[].headless 覆盖（模拟没有模型参数的宿主）。 */
const qoderHost = {
  label: 'Qoder',
  provider: 'qoder',
  tags: ['配置', '脚本'],
  context: 200000,
  nativeSubagent: true,
  parallel: 2,
  model: { id: 'qoder-auto', inPrice: 0, outPrice: 0, currency: 'CNY', unit: '当前会话额度' },
  models: [
    { id: 'minimax-m2.5', label: 'MiniMax M2.5', provider: 'minimax-plan', tier: 'standard' },
    { id: 'glm-5', label: 'GLM 5', provider: 'zhipu', tier: 'deep',
      args: ['--model', '{model}', '--model-label', '{modelLabel}'] },
    { id: 'profile-only', label: 'Profile 模型', tier: 'light', provider: 'kimi',
      headless: ['profile-host', '--profile', 'kimi', '{prompt}'] },
  ],
  headless: ['qoder', '--cwd', '{cwd}', '--model', '{model}', '{prompt}'],
};

function fixture(t, { snapshots = {}, hosts = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-host-models-'));
  t.after(() => Promise.all([dir, resolveFlasksRoot(dir)].map((target) => fs.promises.rm(target, {
    recursive: true, force: true, maxRetries: 10,
  }))));
  fs.mkdirSync(path.join(dir, '.git'));
  assert.equal(run(dir, ['init']).status, 0);
  assert.equal(run(dir, ['plan', 'host models']).status, 0);
  const quotaFile = path.join(dir, 'state.json');
  // CLI 按真实时间判快照陈旧（staleMinutes）：写盘前刷成当前时间，纯函数断言仍用固定 NOW
  const fresh = Object.fromEntries(Object.entries(snapshots).map(([id, snap]) => [id, { ...snap, at: Date.now() }]));
  fs.writeFileSync(quotaFile, JSON.stringify({ snapshots: fresh }), 'utf8');
  const config = {
    hosts: {
      codex: exhausted({ label: 'Codex', tags: [], nativeSubagent: false, parallel: 2 }),
      cursor: exhausted({ label: 'Cursor', tags: [], nativeSubagent: false, parallel: 2 }),
      zcode: exhausted({ label: 'Zcode', tags: [], nativeSubagent: false, parallel: 2 }),
      claude: exhausted({ label: 'Claude', tags: [], nativeSubagent: false, parallel: 2 }),
      antigravity: exhausted({ label: 'Antigravity', tags: [], nativeSubagent: false, parallel: 3 }),
      ...hosts,
    },
  };
  fs.writeFileSync(path.join(dir, '.team', 'hosts.json'), JSON.stringify(config), 'utf8');
  return { dir, td: path.join(dir, '.team'), env: { ...process.env, TEAM_OPEN_DRY: '1', TEAM_QUOTA_FILE: quotaFile } };
}

const healthy = {
  qoder: { ok: true, at: NOW, windows: [{ label: '5小时', usedPercent: 10 }] },
  'minimax-plan': { ok: true, at: NOW, windows: [{ label: '每周', usedPercent: 10 }] },
  zhipu: { ok: true, at: NOW, windows: [{ label: '每周积分', usedPercent: 20 }] },
  kimi: { ok: true, at: NOW, windows: [{ label: '上下文', usedPercent: 5 }] },
};

test('models[] 通用化：缺字段沿用宿主默认值，旧配置（只有 model / model 为字符串）兼容', () => {
  const host = structuredClone(qoderHost);
  const entries = hostModelEntries(host);
  assert.deepEqual(entries.map((m) => m.id), ['minimax-m2.5', 'glm-5', 'profile-only', 'qoder-auto']);
  const mini = entries[0];
  assert.equal(mini.provider, 'minimax-plan', '模型自己的 provider');
  assert.equal(mini.context, 200000, '没写 context 沿用宿主');
  assert.equal(mini.inPrice, 0, '没写单价沿用宿主 model');
  assert.equal(mini.tier, 'standard');
  assert.deepEqual(mini.args, []);
  assert.equal(entries[3].source, 'host-default', '宿主默认模型也可被 --model 选中');
  assert.equal(entries[1].provider, 'zhipu');
  assert.equal(entries[2].headless.length, 4);

  // 旧配置：只有 model 对象 / model 为字符串 / 没写 models
  assert.equal(selectModel(structuredClone(DEFAULT_HOSTS.hosts.dsh), 'light').id, 'deepseek-chat');
  assert.equal(selectModel({ model: 'legacy-id', context: 1000 }, 'deep').id, 'legacy-id');
  assert.equal(selectModel({ model: 'legacy-id' }, 'deep').context, 0);
  assert.equal(selectModel(DEFAULT_HOSTS.hosts.codex, 'light').id, 'gpt-6.1-terra', '难度分档行为不变');
  assert.equal(selectModel(DEFAULT_HOSTS.hosts.codex, 'deep').effort, 'high');
});

test('selectModel：--model 按 id / label 显式指定，优先于 --tier；未知模型抛 BAD_MODEL', () => {
  const host = structuredClone(qoderHost);
  assert.equal(selectModel(host, 'light', { modelId: 'minimax-m2.5' }).id, 'minimax-m2.5');
  assert.equal(selectModel(host, 'light', { modelId: 'MiniMax M2.5' }).label, 'MiniMax M2.5', 'label 也可指定');
  assert.equal(selectModel(host, 'light', { modelId: 'GLM-5'.toUpperCase() }).id, 'glm-5', 'id 大小写不敏感');
  assert.equal(selectModel(host, 'light', { modelId: 'qoder-auto' }).source, 'host-default');
  assert.equal(selectModel(host, 'deep').id, 'glm-5', '不指定 --model 时按难度分档');
  assert.equal(selectModel(host, 'light').id, 'profile-only');
  assert.equal(findHostModel(host, 'nope'), null);
  assert.throws(() => selectModel(host, 'light', { modelId: 'nope' }),
    (e) => e.code === 'BAD_MODEL' && /宿主 Qoder 没有模型 nope；可选：minimax-m2\.5、glm-5、profile-only、qoder-auto/.test(e.message));
});

test('额度按模型判断：模型 provider 的渠道耗尽时不选它；宿主渠道耗尽但模型渠道有余量时仍可选', () => {
  const cfg = structuredClone(DEFAULT_HOSTS);
  const host = structuredClone(qoderHost);
  const snaps = {
    ...healthy,
    'minimax-plan': { ok: true, at: NOW, windows: [{ label: '每周', usedPercent: 100, resetsAt: NOW / 1000 + 3600 }] },
  };
  const mini = selectModel(host, 'standard', { modelId: 'minimax-m2.5' });
  const exhaustedMini = hostQuota(host, snaps, cfg, NOW, mini);
  assert.equal(exhaustedMini.state, 'exhausted');
  assert.match(exhaustedMini.note, /每周已用 100%/);
  assert.equal(exhaustedMini.source, 'minimax-plan');
  // 宿主自己的 provider 快照有余量，不能掩盖模型渠道的耗尽
  assert.equal(hostQuota(host, { ...snaps, 'minimax-plan': healthy['minimax-plan'] }, cfg, NOW, mini).state, 'ok');
  // 换成 zhipu 渠道的模型：按 zhipu 快照判断
  const glm = selectModel(host, 'standard', { modelId: 'glm-5' });
  assert.equal(hostQuota(host, snaps, cfg, NOW, glm).state, 'ok');
  assert.equal(hostQuota(host, snaps, cfg, NOW, glm).source, 'zhipu');

  // 宿主渠道耗尽、模型渠道有余量：模型仍可派（手工额度只对默认模型生效）
  const deadHost = { ...snaps, qoder: { ok: true, at: NOW, windows: [{ label: '5小时', usedPercent: 100 }] } };
  const auto = selectModel(host, 'standard', { modelId: 'qoder-auto' });
  assert.equal(hostQuota(host, deadHost, cfg, NOW, auto).state, 'exhausted');
  assert.equal(hostQuota(host, deadHost, cfg, NOW, glm).state, 'ok');
  const manual = { ...host, manualQuota: [{ name: '免费套餐', tokens: 100000000, free: true }] };
  assert.equal(hostQuota(manual, deadHost, cfg, NOW, auto).state, 'ok', '宿主级手工额度兜底默认模型');
  assert.equal(hostQuota(manual, deadHost, cfg, NOW, glm).state, 'ok', 'zhipu 渠道本身有余量');
  const deadBoth = { ...deadHost, zhipu: { ok: true, at: NOW, windows: [{ label: '每周积分', usedPercent: 100 }] } };
  assert.equal(hostQuota(manual, deadBoth, cfg, NOW, glm).state, 'exhausted', '模型额度耗尽时不拿宿主级手工额度兜底');
  assert.equal(hostQuota({ ...manual, manualQuota: [...manual.manualQuota, { name: 'GLM 手工额度', tokens: 100000000, model: 'glm-5' }] },
    deadBoth, cfg, NOW, glm).state, 'ok', 'manualQuota[].model 可给单个模型兜底');

  // 快照自带模型窗口时按模型窗口判断
  const geminiSnap = { ok: true, at: NOW, windows: [{ key: 'pro', label: 'Pro', usedPercent: 10 }],
    geminiModelWindows: [{ label: 'gemini-pro', group: 'pro', usedPercent: 98, resetsAt: NOW / 1000 + 600 }] };
  const gHost = { provider: 'gemini-official', model: { id: 'gemini-flash' } };
  assert.equal(hostQuota(gHost, { 'gemini-official': geminiSnap }, cfg, NOW, { id: 'gemini-pro', provider: 'gemini-official' }).state, 'exhausted');
  assert.equal(hostQuota(gHost, { 'gemini-official': geminiSnap }, cfg, NOW, { id: 'gemini-flash', provider: 'gemini-official' }).state, 'ok');
});

test('routeHost：--model 只在提供该模型的宿主里选；模型额度耗尽时不选它', (t) => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'team-route-model-'));
  t.after(() => fs.promises.rm(td, { recursive: true, force: true, maxRetries: 10 }));
  fs.writeFileSync(path.join(td, 'hosts.json'), JSON.stringify({
    hosts: {
      qoder: { ...structuredClone(qoderHost), provider: '', headless: ['qoder', '{prompt}'] },
      dsh: { ...structuredClone(DEFAULT_HOSTS.hosts.dsh), headless: ['dsh', '{prompt}'], manualQuota: [{ name: '免费', tokens: 100000000 }] },
      // loadHosts 会把没写的宿主补成默认档案；默认 zcode 也有 glm-5，这里显式排除
      zcode: { ...structuredClone(DEFAULT_HOSTS.hosts.zcode), models: [], model: 'zcode-only', provider: '', providers: [] },
    },
  }), 'utf8');
  const snaps = {
    ...healthy,
    'minimax-plan': { ok: true, at: NOW, windows: [{ label: '每周', usedPercent: 100 }] },
  };
  const picked = routeHost({ td, text: '配置脚本', model: 'glm-5', quota: { snapshots: snaps }, now: NOW });
  assert.equal(picked.host, 'qoder');
  assert.equal(picked.model, 'glm-5');
  assert.equal(picked.modelLabel, 'GLM 5');
  assert.equal(picked.modelSpec.provider, 'zhipu');
  assert.match(picked.reason, /显式模型 glm-5/);
  assert.deepEqual(picked.ranking.map((r) => r.host), ['qoder'], 'dsh 没有 glm-5，不进排名');

  // 模型额度耗尽：没有任何宿主可选（dsh 被模型过滤掉）
  const dead = { ...snaps, zhipu: { ok: true, at: NOW, windows: [{ label: '每周积分', usedPercent: 100 }] } };
  assert.throws(() => routeHost({ td, text: '配置脚本', model: 'glm-5', quota: { snapshots: dead }, now: NOW }), /没有额度可用的宿主/);
  assert.throws(() => routeHost({ td, text: 'x', model: 'nope', quota: { snapshots: snaps }, now: NOW }),
    (e) => e.code === 'BAD_MODEL' && /没有宿主提供模型 nope/.test(e.message));
  assert.throws(() => routeHost({ td, text: 'x', model: 'bad id', quota: { snapshots: snaps }, now: NOW }),
    (e) => e.code === 'BAD_MODEL' && /模型 id 只能包含/.test(e.message));
  // 不指定 --model：qoder 宿主级没有额度来源（unknown），按分档在两个宿主里照常排名
  const auto = routeHost({ td, text: '配置脚本', quota: { snapshots: snaps }, now: NOW });
  assert.ok(auto.ranking.some((r) => r.host === 'qoder' && r.model === 'minimax-m2.5'), '标准任务分档选中 standard 档模型');
});

test('launchWorker：模型级 args 插在提示词前、headless 覆盖整条命令、空 --model 被清理', () => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'team-launch-model-'));
  fs.mkdirSync(td, { recursive: true });
  const base = { host: 'qoder', hostCfg: structuredClone(qoderHost), ticketId: 'T-911', workerId: 'w-model', promptFile: path.join(td, 'p.md'), td, teamCli: cli, dryRun: true };

  const placeholder = launchWorker({ ...base, model: selectModel(qoderHost, 'standard', { modelId: 'minimax-m2.5' }) });
  assert.deepEqual(placeholder.command, ['qoder', '--cwd', placeholder.cwd, '--model', 'minimax-m2.5', '<prompt>']);
  assert.equal(placeholder.model, 'minimax-m2.5');
  assert.equal(placeholder.modelLabel, 'MiniMax M2.5');
  assert.equal(placeholder.modelVia, 'model-placeholder');

  const withArgs = launchWorker({ ...base, model: selectModel(qoderHost, 'standard', { modelId: 'glm-5' }) });
  assert.deepEqual(withArgs.command, ['qoder', '--cwd', withArgs.cwd, '--model', 'glm-5', '--model', 'glm-5', '--model-label', 'GLM 5', '<prompt>'],
    'args 追加在 {prompt} 之前，占位符照常替换');
  assert.equal(withArgs.modelVia, 'args');

  const override = launchWorker({ ...base, model: selectModel(qoderHost, 'standard', { modelId: 'profile-only' }) });
  assert.deepEqual(override.command, ['profile-host', '--profile', 'kimi', '<prompt>']);
  assert.equal(override.modelVia, 'headless');
  assert.equal(modelLaunchVia(['x', '{prompt}'], selectModel(qoderHost, 'light', { modelId: 'profile-only' })), 'headless');
  assert.equal(modelLaunchVia(['x', '-m', '{model}'], null), 'model-placeholder');
  assert.equal(modelLaunchVia(DEFAULT_HEADLESS.zcode, null), 'none', 'zcode CLI 没有模型参数');

  // stdin 模板：args 插在末尾 "-" 之前；claude 默认模板空 --model 被清理
  const codex = launchWorker({ ...base, host: 'codex', hostCfg: { headless: ['codex', 'exec', '-m', '{model}', '-'] }, model: { id: 'gpt-x', args: ['--flag'] } });
  assert.deepEqual(codex.command, ['codex', 'exec', '-m', 'gpt-x', '--flag', '-']);
  const claude = launchWorker({ ...base, host: 'claude', hostCfg: {}, model: null });
  assert.deepEqual(claude.command.slice(1), ['--name=T-911', '-p', '--add-dir', td, '--', '<prompt>'], '没有模型时不留空 --model');
  const claudeModel = launchWorker({ ...base, host: 'claude', hostCfg: {}, model: { id: 'claude-sonnet' } });
  assert.ok(claudeModel.command.includes('--model') && claudeModel.command.includes('claude-sonnet'));
});

test('CLI team hosts：列出每个宿主的可选模型及额度，--json 的 ranking[].models 带状态', (t) => {
  const { dir, env } = fixture(t, { snapshots: healthy, hosts: { qoder: structuredClone(qoderHost) } });
  const out = run(dir, ['hosts', '--task', '配置脚本'], env);
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /额度来源/);
  assert.match(out.stdout, /★ qoder/);
  assert.match(out.stdout, /minimax-m2\.5（MiniMax M2\.5）\s+standard\s+ok\s+每周已用 10%\s+渠道 minimax-plan\s+模板传模型/);
  assert.match(out.stdout, /glm-5（GLM 5）\s+deep\s+ok\s+每周积分已用 20%\s+渠道 zhipu\s+models\[\]\.args/);
  assert.match(out.stdout, /profile-only（Profile 模型）\s+light\s+ok\s+上下文已用 5%\s+渠道 kimi\s+models\[\]\.headless/);
  assert.match(out.stdout, /qoder-auto\s+standard\s+ok.*5小时已用 10%/, '宿主默认模型也列出');

  const data = json(dir, ['hosts', '--json', '--model', 'glm-5'], env);
  assert.equal(data.model, 'glm-5');
  const qoder = data.ranking.find((r) => r.host === 'qoder');
  assert.equal(qoder.model, 'glm-5');
  assert.deepEqual(qoder.models.map((m) => m.id), ['minimax-m2.5', 'glm-5', 'profile-only', 'qoder-auto']);
  assert.equal(qoder.models[2].launch, 'headless');

  const bad = run(dir, ['hosts', '--model', 'nope'], env);
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /没有宿主提供模型 nope/);
});

test('CLI ticket dispatch --dry-run：同一宿主两个模型分别派工，命令带对应的模型参数', (t) => {
  const { dir, env } = fixture(t, { snapshots: healthy, hosts: { qoder: structuredClone(qoderHost) } });
  const a = json(dir, ['ticket', 'dispatch', '--title', '配置脚本修复', '--host', 'qoder', '--mode', 'headless', '--model', 'minimax-m2.5', '--dry-run'], env);
  assert.equal(a.dryRun, true);
  assert.equal(a.host, 'qoder');
  assert.equal(a.model.id, 'minimax-m2.5');
  assert.equal(a.model.label, 'MiniMax M2.5');
  assert.equal(a.model.provider, 'minimax-plan');
  assert.ok(a.headless.command.includes('--model') && a.headless.command.includes('minimax-m2.5'));
  assert.equal(a.headless.modelVia, 'model-placeholder');
  assert.equal(a.headless.model, 'minimax-m2.5');

  const b = json(dir, ['ticket', 'dispatch', '--title', '配置脚本修复', '--host', 'qoder', '--mode', 'headless', '--model', 'profile-only', '--dry-run'], env);
  assert.equal(b.model.id, 'profile-only');
  assert.deepEqual(b.headless.command, ['profile-host', '--profile', 'kimi', '<prompt>']);
  assert.equal(b.headless.modelVia, 'headless');

  const c = json(dir, ['ticket', 'dispatch', '--title', '配置脚本修复', '--host', 'qoder', '--mode', 'headless', '--model', 'glm-5', '--tier', 'light', '--dry-run'], env);
  assert.equal(c.model.id, 'glm-5', '--model 优先于 --tier');
  assert.equal(c.tier.tier, 'light', '--tier 仍记录在难度档里');
  assert.ok(c.headless.command.join(' ').includes('--model glm-5 --model glm-5 --model-label GLM 5'));

  // --host auto + --model：只在提供该模型的宿主里选
  const auto = json(dir, ['ticket', 'dispatch', '--title', '配置脚本修复', '--host', 'auto', '--mode', 'headless', '--model', 'glm-5', '--dry-run'], env);
  assert.equal(auto.host, 'qoder');
  assert.equal(auto.model.id, 'glm-5');

  // 未指定：按难度分档；宿主没有该模型 / 没有任何宿主有该模型 → 报错
  const plain = json(dir, ['ticket', 'dispatch', '--title', '核对配置文档', '--host', 'qoder', '--mode', 'headless', '--dry-run'], env);
  assert.equal(plain.model.id, 'profile-only', '轻任务分档选中 light');
  const nope = run(dir, ['ticket', 'dispatch', '--title', 'x', '--host', 'qoder', '--model', 'nope', '--dry-run'], env);
  assert.notEqual(nope.status, 0);
  assert.match(nope.stderr, /qoder 没有模型 nope/);
  const nowhere = run(dir, ['ticket', 'dispatch', '--title', 'x', '--model', 'not-anywhere', '--dry-run'], env);
  assert.notEqual(nowhere.status, 0);
  assert.match(nowhere.stderr, /没有宿主提供模型 not-anywhere/);
  assert.equal(fs.existsSync(path.join(dir, '.team', 'tickets.json')), false, 'dry-run 不落盘');
});

test('CLI：工单记录实际模型；subagent 返回值带模型；relaunch 沿用记录的模型，--model 可换', (t) => {
  const { dir, env } = fixture(t, {
    snapshots: healthy,
    hosts: { qoder: { ...structuredClone(qoderHost), routerHost: 'qoder' } },
  });
  fs.writeFileSync(path.join(dir, '.team', 'hosts.json'), JSON.stringify({
    routerHost: 'qoder',
    hosts: { ...JSON.parse(fs.readFileSync(path.join(dir, '.team', 'hosts.json'), 'utf8')).hosts },
  }), 'utf8');

  const headless = json(dir, ['ticket', 'dispatch', '--title', '配置脚本修复', '--mode', 'headless', '--model', 'glm-5', '--worker', 'w-glm'], env);
  assert.equal(headless.mode, 'headless');
  assert.equal(headless.model.id, 'glm-5');
  assert.equal(headless.ticket.execution.model, 'glm-5');
  assert.equal(headless.ticket.execution.modelProvider, 'zhipu');
  assert.equal(headless.ticket.assignment.model, 'glm-5');
  assert.match(fs.readFileSync(headless.worker.promptFile, 'utf8'), /- 模型: glm-5（GLM 5）/);

  const relaunched = json(dir, ['ticket', 'relaunch', '--id', headless.ticket.id], env);
  assert.equal(relaunched.model, 'glm-5', 'relaunch 沿用工单记录的模型');
  assert.ok(relaunched.command.includes('glm-5'));
  assert.equal(json(dir, ['status', '--json'], env).workers.find((w) => w.ticketId === headless.ticket.id).model, 'glm-5');
  const switched = json(dir, ['ticket', 'relaunch', '--id', headless.ticket.id, '--model', 'minimax-m2.5'], env);
  assert.equal(switched.model, 'minimax-m2.5');
  assert.ok(switched.command.includes('minimax-m2.5'));

  const sub = json(dir, ['ticket', 'dispatch', '--title', '配置脚本修复', '--model', 'minimax-m2.5', '--worker', 'w-sub'], env);
  assert.equal(sub.mode, 'subagent');
  assert.equal(sub.host, 'qoder');
  assert.equal(sub.model.id, 'minimax-m2.5');
  assert.equal(sub.subagent.model, 'minimax-m2.5');
  assert.equal(sub.subagent.modelLabel, 'MiniMax M2.5');
  assert.match(sub.subagent.next, /模型 minimax-m2\.5/);
  assert.equal(sub.ticket.execution.model, 'minimax-m2.5');

  const status = json(dir, ['status', '--json'], env);
  const qoder = status.hosts.find((h) => h.host === 'qoder');
  assert.deepEqual(qoder.models.map((m) => m.id), ['minimax-m2.5', 'glm-5', 'profile-only', 'qoder-auto']);
  assert.equal(status.workers.find((w) => w.ticketId === headless.ticket.id).model, 'minimax-m2.5', '最后一次 relaunch --model 换了模型，看板跟着更新');
});

test('CLI：routerHost 没有指定模型时 auto 顺延到提供该模型的后台宿主，不改变模式顺序', (t) => {
  const { dir, env } = fixture(t, {
    snapshots: healthy,
    hosts: {
      qoder: { ...structuredClone(qoderHost), nativeSubagent: true },
      dsh: { ...structuredClone(DEFAULT_HOSTS.hosts.dsh), nativeSubagent: true, manualQuota: [{ name: '免费', tokens: 100000000 }],
        headless: ['dsh', '{prompt}'], models: [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner', label: 'Reasoner', tier: 'deep' }] },
    },
  });
  fs.writeFileSync(path.join(dir, '.team', 'hosts.json'), JSON.stringify({
    routerHost: 'dsh',
    hosts: JSON.parse(fs.readFileSync(path.join(dir, '.team', 'hosts.json'), 'utf8')).hosts,
  }), 'utf8');

  const plain = json(dir, ['ticket', 'dispatch', '--title', '配置脚本修复', '--worker', 'w-auto'], env);
  assert.equal(plain.mode, 'subagent');
  assert.equal(plain.host, 'dsh');
  assert.equal(plain.model.id, 'deepseek-chat', '不指定 --model 时用宿主默认模型');

  const byModel = json(dir, ['ticket', 'dispatch', '--title', '配置脚本修复', '--model', 'deepseek-reasoner', '--worker', 'w-model'], env);
  assert.equal(byModel.mode, 'subagent');
  assert.equal(byModel.model.id, 'deepseek-reasoner');
  assert.equal(byModel.model.label, 'Reasoner');

  const elsewhere = json(dir, ['ticket', 'dispatch', '--title', '配置脚本修复', '--model', 'glm-5', '--worker', 'w-else'], env);
  assert.equal(elsewhere.mode, 'headless', 'routerHost=dsh 没有 glm-5，顺延到后台 CLI');
  assert.equal(elsewhere.host, 'qoder');
  assert.equal(elsewhere.model.id, 'glm-5');
  assert.ok(elsewhere.modeSkipped.some((s) => s.mode === 'subagent' && /没有模型 glm-5/.test(s.reason)));
});

test('CLI modules dispatch --model --dry-run：返回模型且不落盘', (t) => {
  const { dir, env } = fixture(t, { snapshots: healthy, hosts: { qoder: structuredClone(qoderHost) } });
  assert.equal(run(dir, ['intake', '--goal', '配置'], env).status, 0);
  assert.equal(run(dir, ['decide', 'feasibility', '--verdict', 'do', '--reason', '做'], env).status, 0);
  assert.equal(run(dir, ['modules', 'plan', '--title', '配置修复', '--deliverable', 'README.md'], env).status, 0);
  assert.equal(run(dir, ['confirm'], env).status, 0);
  const proof = json(dir, ['modules', 'dispatch', '--dry-run', '--mode', 'headless', '--model', 'glm-5'], env);
  assert.equal(proof.dispatched.length, 1);
  assert.equal(proof.dispatched[0].model, 'glm-5');
  assert.equal(proof.dispatched[0].host, 'qoder');
  assert.equal(fs.existsSync(path.join(dir, '.team', 'tickets.json')), false);
});

test('launchWorker：旧式 stdin 模板（"<" + "{promptFile}"）下 models[].args 插在 "<" 之前，"<" 被去掉、提示词走 stdin', () => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'team-launch-legacy-'));
  const base = { host: 'claude', ticketId: 'T-912', workerId: 'w-legacy', promptFile: path.join(td, 'p.md'), td, teamCli: cli, dryRun: true };
  const hostCfg = { headless: ['claude', '-p', '--add-dir', '{team}', '<', '{promptFile}'] };

  const res = launchWorker({ ...base, hostCfg, model: { id: '模型B', label: '模型 B', args: ['--effort', 'high'] } });
  assert.deepEqual(res.command, ['claude', '--name=T-912', '-p', '--add-dir', td, '--effort', 'high'],
    'args 插在 "<" 之前，"<" 与 "{promptFile}" 被去掉，由启动器喂 stdin');
  assert.equal(res.command.includes('<'), false, '没有字面 "<"');
  assert.equal(res.model, '模型B');

  // 没有 args 时旧式模板同样去掉尾部两个元素
  const plain = launchWorker({ ...base, hostCfg, model: null });
  assert.deepEqual(plain.command, ['claude', '--name=T-912', '-p', '--add-dir', td]);
});

test('launchWorker：以 "-" 结尾的 stdin 模板（codex）下 models[].args 插在 "-" 之前，"-" 保持最后', () => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'team-launch-dash-'));
  const base = { host: 'codex', hostCfg: { headless: ['codex', 'exec', '-C', '{cwd}', '-'] }, ticketId: 'T-913', workerId: 'w-dash', promptFile: path.join(td, 'p.md'), td, teamCli: cli, dryRun: true };
  const res = launchWorker({ ...base, model: { id: 'gpt-x', args: ['--effort', 'high', '-c', 'x="1"'] } });
  assert.deepEqual(res.command, ['codex', 'exec', '-C', res.cwd, '--effort', 'high', '-c', 'x="1"', '-']);
  assert.equal(res.command.at(-1), '-', '"-" 仍是最后一个参数');
  assert.equal(res.command.includes('<'), false);
  assert.equal(res.modelVia, 'none', '模板与 args 都没有 {model}');
  assert.equal(res.modelNotPassed.reason, 'template-missing-model-placeholder');
});

test('launchWorker：模板没有 {model} 时返回 modelNotPassed 说明；模型经占位 / args / headless 传递时为 null', () => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'team-launch-nopass-'));
  const base = { host: 'qoder', hostCfg: { headless: ['qoder', '--cwd', '{cwd}', '{prompt}'] }, ticketId: 'T-914', workerId: 'w-nopass', promptFile: path.join(td, 'p.md'), td, teamCli: cli, dryRun: true };

  const missing = launchWorker({ ...base, model: { id: 'minimax-m2.5', label: 'MiniMax M2.5', args: ['--effort', 'high'] } });
  assert.equal(missing.modelVia, 'none');
  assert.equal(missing.modelNotPassed.model, 'minimax-m2.5');
  assert.equal(missing.modelNotPassed.reason, 'template-missing-model-placeholder');
  assert.equal(missing.modelNotPassed.templateVia, 'host', '说明模板来源是 hosts.qoder.headless');
  assert.match(missing.modelNotPassed.note, /模型 minimax-m2\.5 未传给命令行.*没有 \{model\} 占位符/);
  assert.equal(missing.command.includes('minimax-m2.5'), false);

  // 内置默认模板没有 {model} 的宿主（zcode）
  const zcode = launchWorker({ ...base, host: 'zcode', hostCfg: {}, model: { id: 'glm-5' } });
  assert.equal(zcode.modelNotPassed.templateVia, 'default');

  // 没有选中模型：不需要说明
  const none = launchWorker({ ...base, model: null });
  assert.equal(none.modelNotPassed, null);

  // 三种真正传了模型的方式
  const viaArgs = launchWorker({ ...base, model: { id: 'glm-5', args: ['--model', '{model}'] } });
  assert.equal(viaArgs.modelVia, 'args');
  assert.equal(viaArgs.modelNotPassed, null);
  const viaPlaceholder = launchWorker({ ...base, hostCfg: structuredClone(qoderHost), model: { id: 'minimax-m2.5' } });
  assert.equal(viaPlaceholder.modelVia, 'model-placeholder');
  assert.equal(viaPlaceholder.modelNotPassed, null);
  const viaHeadless = launchWorker({ ...base, model: { id: 'profile-only', headless: ['profile-host', '--profile', 'kimi', '{prompt}'] } });
  assert.equal(viaHeadless.modelVia, 'headless');
  assert.equal(viaHeadless.modelNotPassed, null);

  assert.equal(modelLaunchVia(['x', '{model}', '{prompt}'], { args: ['--effort', 'high'] }), 'model-placeholder');
  assert.equal(modelLaunchVia(['x', '{prompt}'], { args: ['--effort', 'high'] }), 'none', 'args 不含 {model} 不算传模型');
});

test('CLI：模板没有 {model} 时派工返回 modelNotPassed、humanNext 提示模型未生效；team hosts 如实显示模板未带模型参数', (t) => {
  const noModelHost = {
    ...structuredClone(qoderHost),
    headless: ['claude', '-p', '--add-dir', '{team}', '<', '{promptFile}'],
    models: [
      { id: 'minimax-m2.5', label: 'MiniMax M2.5', provider: 'minimax-plan', tier: 'standard', args: ['--effort', 'high'] },
    ],
  };
  const { dir, env } = fixture(t, { snapshots: healthy, hosts: { qoder: noModelHost } });

  const res = json(dir, ['ticket', 'dispatch', '--title', '配置脚本修复', '--host', 'qoder', '--mode', 'headless', '--model', 'minimax-m2.5', '--dry-run'], env);
  assert.equal(res.host, 'qoder');
  assert.equal(res.model.id, 'minimax-m2.5');
  assert.equal(res.modelVia, 'none');
  assert.equal(res.modelNotPassed.reason, 'template-missing-model-placeholder');
  assert.equal(res.modelNotPassed.model, 'minimax-m2.5');
  assert.match(res.modelNotPassed.note, /未传给命令行.*没有 \{model\} 占位符/);
  assert.match(res.humanNext, /模型未生效|未传给命令行/);
  assert.equal(res.headless.modelNotPassed.reason, 'template-missing-model-placeholder');
  assert.equal(res.headless.command.includes('<'), false, '旧式 stdin 模板的 "<" 不出现在命令里');
  assert.equal(res.headless.command.includes('minimax-m2.5'), false, '模板没有 {model}，模型确实没有传给 CLI');

  // team hosts：「模型如何到达 CLI」一列不能显示成「模板传模型」
  const out = run(dir, ['hosts', '--task', '配置脚本'], env);
  assert.equal(out.status, 0, out.stderr);
  const line = out.stdout.split('\n').find((l) => l.includes('minimax-m2.5'));
  assert.ok(line, '列出模型行');
  assert.match(line, /模板未带模型参数/);
  assert.doesNotMatch(line, /模板传模型|models\[\]\.args/);
  const data = json(dir, ['hosts', '--json'], env);
  assert.equal(data.ranking.find((r) => r.host === 'qoder').models[0].launch, 'none');
});

test('工作包：Markdown 工作包要求 Worker 在工作树分支提交且提交信息以工单号开头，不再写「提交信息由管理员收口」', (t) => {
  const { dir, env } = fixture(t, { snapshots: healthy, hosts: { qoder: structuredClone(qoderHost) } });
  const res = json(dir, ['ticket', 'dispatch', '--title', '配置脚本修复', '--host', 'qoder', '--mode', 'headless', '--dry-run'], env);
  const pack = fs.readFileSync(res.worker.promptFile, 'utf8');
  const id = res.ticket.id;
  assert.match(pack, new RegExp(`在本工作树分支提交，提交信息以 "${id}:" 开头。不要 push，不要合并到 main。`));
  assert.doesNotMatch(pack, /提交信息由管理员收口/);
  const brief = fs.readFileSync(res.briefFile, 'utf8');
  assert.match(brief, new RegExp(`提交信息以 "${id}:" 开头`), '与结构化工单一致');
});
