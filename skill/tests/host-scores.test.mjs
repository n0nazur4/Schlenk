/**
 * 派工评分与能力学习（host-scores）：
 * - 类别：由工单标题/目标关键词归类（ui/后端/渲染/导入/打包/文档/测试）
 * - 评分：reached=好、gap=差；--score 手动覆盖；--fixups 管理员补修扣分
 * - 平滑：贝叶斯先验，样本少时历史分靠近中性，路由影响小
 * - 路由：同等能力/额度时，历史表现好的宿主优先，理由写出「历史 X 类 a/b 次达标」
 * - CLI：decide accept 自动落盘；hosts --scores 输出宿主×类别成绩表
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_SCORES,
  PRIOR_SCORE,
  classifyTask,
  formatScoreTable,
  historyFor,
  loadScores,
  recordScore,
  smoothedScore,
} from '../../src/host-scores.mjs';
import { routeHost } from '../../src/host-router.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = path.join(root, 'skill', 'scripts', 'team.mjs');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'team-host-scores-'));
}

function run(cwd, args, env = process.env) {
  return spawnSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8', windowsHide: true });
}

function json(cwd, args, env) {
  const r = run(cwd, args, env);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return JSON.parse(r.stdout);
}

/** 派一张 cursor 工单，返回工单号/workerId；日志写一行 token 用量。 */
function fixture() {
  const dir = tmpDir();
  fs.mkdirSync(path.join(dir, '.git'));
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    TEAM_OPEN_DRY: '1',
    TEAM_SPONSOR_HANDOFF: '0',
  };
  assert.equal(run(dir, ['init'], env).status, 0);
  json(dir, ['intake', '--goal', '评分学习', '--accept', '成绩落盘'], env);
  json(dir, ['decide', 'feasibility', '--verdict', 'do', '--reason', '做'], env);
  json(dir, ['modules', 'plan', '--title', '界面面板评分', '--deliverable', 'src/score.mjs'], env);
  assert.equal(run(dir, ['confirm'], env).status, 0);
  const dispatched = json(dir, ['modules', 'dispatch', '--host', 'cursor'], env).dispatched[0];
  fs.mkdirSync(path.join(dir, '.team', 'runs'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, '.team', 'runs', `${dispatched.workerId}.cursor.log`),
    'working\n\ntokens used\n12,345\n',
    'utf8',
  );
  return { dir, env, dispatched };
}

test('classifyTask：标题/目标关键词归类，ASCII 关键词按词边界', () => {
  assert.equal(classifyTask('主窗内可视化搭建面板，拖放组件的界面交互').id, 'ui');
  assert.equal(classifyTask('导出改后台线程并修复卡死 bug').id, 'backend');
  assert.equal(classifyTask('3D 模型渲染与材质着色').id, 'render');
  assert.equal(classifyTask('导入历史数据并迁移').id, 'import');
  assert.equal(classifyTask('打包构建并部署到服务器').id, 'build');
  assert.equal(classifyTask('更新 README 文档说明').id, 'docs');
  assert.equal(classifyTask('补回归用例和测试').id, 'test');
  assert.equal(classifyTask('随便改改').id, 'other');
  assert.equal(classifyTask('build pipeline').id, 'build', 'build 里的 ui 不应误判为 ui');
});

test('recordScore：reached 记好、gap 记差，样本与平滑分同步更新', () => {
  const td = tmpDir();
  const good = recordScore(td, { host: 'cursor', verdict: 'reached', task: '界面面板交互' });
  assert.equal(good.skipped, false);
  assert.equal(good.category.id, 'ui');
  assert.equal(good.entry.score, 4);
  assert.equal(good.entry.manual, false);

  const bad = recordScore(td, { host: 'cursor', verdict: 'gap', task: '界面面板交互' });
  assert.equal(bad.entry.score, 2);
  const store = loadScores(td);
  const cell = store.hosts.cursor.ui;
  assert.equal(cell.n, 2);
  assert.equal(cell.good, 1);
  assert.equal(cell.bad, 1);
  assert.equal(cell.sum, 6);
  assert.equal(store.entries.length, 2);
  assert.ok(fs.existsSync(path.join(td, 'host-scores.json')));
});

test('recordScore：--score 手动覆盖、--fixups 扣分，元数据（改派/耗时/token）入账', () => {
  const td = tmpDir();
  const manual = recordScore(td, {
    host: 'codex',
    verdict: 'reached',
    task: '后端接口',
    score: 5,
    fixups: 2,
    rerouted: true,
    durationMs: 90000,
    tokensUsed: 12345,
    ticketId: 'T-009',
    moduleId: 'm-x',
  });
  assert.equal(manual.entry.score, 5, '手动分覆盖补修扣分');
  assert.equal(manual.entry.manual, true);
  assert.equal(manual.entry.fixups, 2);
  assert.equal(manual.entry.rerouted, true);
  assert.equal(manual.entry.durationMs, 90000);
  assert.equal(manual.entry.tokensUsed, 12345);
  assert.equal(manual.entry.ticketId, 'T-009');

  const penalized = recordScore(td, { host: 'codex', verdict: 'reached', task: '后端接口', fixups: 2 });
  assert.equal(penalized.entry.score, 3);
  assert.throws(() => recordScore(td, { host: 'codex', verdict: 'reached', score: 9 }), /1-5/);
  assert.throws(() => recordScore(td, { host: 'codex', verdict: 'reached', fixups: -1 }), /非负整数/);
});

test('smoothedScore：贝叶斯平滑，样本少时靠近先验、样本多时贴近真实', () => {
  const prior = { score: PRIOR_SCORE, weight: 4 };
  assert.equal(smoothedScore(null, prior), 3.5);
  assert.equal(smoothedScore({ n: 4, sum: 20 }, prior), 4.25);
  const few = smoothedScore({ n: 1, sum: 5 }, prior);
  const many = smoothedScore({ n: 20, sum: 100 }, prior);
  assert.ok(few < many, '同样满分，样本多的平滑分更高');
  assert.ok(few < 4, '单次满分仍被先验压回中性附近');
  assert.ok(many > 4.5);
});

test('routeHost：能力/额度相同时，历史表现好的宿主优先，理由带历史战绩', () => {
  const td = tmpDir();
  const host = (label) => ({
    label,
    provider: `p-${label}`,
    tags: ['ui', '界面'],
    context: 100000,
    canOpenWindow: false,
    parallel: 1,
    model: { id: label, inPrice: 0, outPrice: 0, currency: 'CNY', unit: '1M tokens' },
    manualQuota: [{ name: `${label} 免费`, tokens: 100000000, free: true }],
  });
  fs.writeFileSync(path.join(td, 'hosts.json'), JSON.stringify({
    hosts: { alpha: host('Alpha'), beta: host('Beta') },
    fx: { USD: 7.2, CNY: 1 },
    lowBalanceCny: 5,
    windowCutoffPercent: 95,
    staleMinutes: 180,
  }), 'utf8');
  recordScore(td, { host: 'alpha', verdict: 'reached', task: '界面面板', score: 5 });
  recordScore(td, { host: 'alpha', verdict: 'reached', task: '界面面板', score: 5 });
  recordScore(td, { host: 'beta', verdict: 'gap', task: '界面面板', score: 1 });

  const r = routeHost({
    td,
    text: '界面面板',
    exclude: ['codex', 'cursor', 'zcode', 'dsh', 'claude', 'antigravity'],   // 只看本测试的两个宿主
    quota: { snapshots: {} },
  });
  assert.equal(r.ranking.length, 2);
  assert.equal(r.host, 'alpha');
  assert.equal(r.category.id, 'ui');
  assert.match(r.reason, /历史 ui 类 2\/2 次达标/);
  const alpha = r.ranking.find((x) => x.host === 'alpha');
  const beta = r.ranking.find((x) => x.host === 'beta');
  assert.ok(alpha.history.boost > 0);
  assert.ok(beta.history.boost < 0);
  assert.ok(alpha.score > beta.score);
  assert.equal(historyFor(loadScores(td), 'alpha', 'ui').good, 2);
});

test('CLI：decide accept 自动评分落盘，hosts --scores 展示成绩表', () => {
  const { dir, env, dispatched } = fixture();
  json(dir, ['ticket', 'report', '--id', dispatched.ticketId, '--kind', 'ready',
    '--conclusion', '界面完成', '--deliverable', 'src/score.mjs'], env);
  const accepted = json(dir, ['decide', 'accept', '--module', dispatched.moduleId,
    '--met', '成绩落盘', '--deliverable', 'src/score.mjs', '--score', '5', '--fixups', '1'], env);
  assert.equal(accepted.verdict, 'reached');
  assert.equal(accepted.scoring.host, 'cursor');
  assert.equal(accepted.scoring.category, 'ui');
  assert.equal(accepted.scoring.score, 5);
  assert.equal(accepted.scoring.manual, true);
  assert.equal(accepted.scoring.fixups, 1);
  assert.equal(accepted.scoring.tokensUsed, 12345);
  assert.ok(accepted.scoring.durationMs >= 0);

  const store = loadScores(path.join(dir, '.team'));
  assert.equal(store.entries.length, 1);
  assert.equal(store.entries[0].host, 'cursor');
  assert.equal(store.entries[0].verdict, 'reached');
  assert.equal(store.entries[0].ticketId, dispatched.ticketId);
  assert.equal(store.hosts.cursor.ui.good, 1);

  const table = run(dir, ['hosts', '--scores'], env);
  assert.equal(table.status, 0, table.stderr);
  assert.match(table.stdout, /成绩表/);
  assert.match(table.stdout, /cursor/);
  assert.match(table.stdout, /1\/1/);

  const raw = json(dir, ['hosts', '--scores', '--json'], env);
  assert.equal(raw.entries.length, 1);
});

test('CLI：模块未绑定 ticketId 时按标题回退找在办工单评分', () => {
  const dir = tmpDir();
  fs.mkdirSync(path.join(dir, '.git'));
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    TEAM_OPEN_DRY: '1',
    TEAM_SPONSOR_HANDOFF: '0',
  };
  assert.equal(run(dir, ['init'], env).status, 0);
  json(dir, ['intake', '--goal', '评分学习', '--accept', '成绩落盘'], env);
  json(dir, ['decide', 'feasibility', '--verdict', 'do', '--reason', '做'], env);
  json(dir, ['modules', 'plan', '--title', '界面面板评分', '--deliverable', 'src/score.mjs'], env);
  assert.equal(run(dir, ['confirm'], env).status, 0);
  const d = json(dir, ['ticket', 'dispatch', '--title', '界面面板评分', '--goal', '界面面板',
    '--host', 'cursor', '--worker', 'w-fallback'], env);
  json(dir, ['ticket', 'report', '--id', d.ticket.id, '--kind', 'ready', '--conclusion', '界面完成'], env);
  const accepted = json(dir, ['decide', 'accept', '--module', 'm-界面面板评分', '--met', '成绩落盘'], env);
  assert.equal(accepted.verdict, 'reached');
  assert.equal(accepted.scoring.host, 'cursor');
  assert.equal(accepted.scoring.category, 'ui');
  const store = loadScores(path.join(dir, '.team'));
  assert.equal(store.entries.at(-1).ticketId, d.ticket.id);
});

test('CLI：验收 gap 记差；--score 越界/--fixups 非法直接报错', () => {
  const { dir, env, dispatched } = fixture();
  json(dir, ['ticket', 'report', '--id', dispatched.ticketId, '--kind', 'ready',
    '--conclusion', '界面完成', '--deliverable', 'src/score.mjs'], env);
  const gap = json(dir, ['decide', 'accept', '--module', dispatched.moduleId, '--missing', '结果未核对'], env);
  assert.equal(gap.verdict, 'gap');
  assert.equal(gap.scoring.score, 2);
  const store = loadScores(path.join(dir, '.team'));
  assert.equal(store.hosts.cursor.ui.bad, 1);

  const badScore = run(dir, ['decide', 'accept', '--module', dispatched.moduleId, '--score', '9'], env);
  assert.notEqual(badScore.status, 0);
  assert.match(badScore.stderr, /1-5/);
  const badFixups = run(dir, ['decide', 'accept', '--module', dispatched.moduleId, '--fixups', '-1'], env);
  assert.notEqual(badFixups.status, 0);
  assert.match(badFixups.stderr, /非负整数/);
});

test('formatScoreTable：空表给提示，有成绩时宿主/类别/达标样本齐全', () => {
  assert.match(formatScoreTable(DEFAULT_SCORES), /还没有评分/);
  const td = tmpDir();
  recordScore(td, { host: 'zcode', verdict: 'reached', task: '3D 渲染' });
  const text = formatScoreTable(loadScores(td));
  assert.match(text, /zcode/);
  assert.match(text, /渲染/);
  assert.match(text, /1\/1/);
});
