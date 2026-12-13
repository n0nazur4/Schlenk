/**
 * Schlenk v0.4 End-to-End & Subsystem Verification Suite:
 * 1. Cross-process atomic store locking (`store-lock.mjs`): 6 real concurrent child processes
 *    reporting simultaneously into `.team/tickets.json` & `.team/inbox.json` with zero lost updates.
 * 2. Centralized `.flasks` reaction flasks (`flasks.mjs` + `git-maint.mjs`):
 *    - `Active/<repo>` resolves one level up to `<root>/.flasks/<repo>/<flaskId>`
 *    - Anti-nesting: dispatching from inside a flask still anchors to the main repo
 *    - Chinese/punctuation IDs map to deterministic pure-ASCII directory & branch names
 *    - `distill` (`git land`) executes gate inside an attached flask and auto-vacuums it on merge
 *    - `flasks prune` removes clean merged flasks while keeping dirty/unmerged flasks untouched
 * 3. Pending-Approval Barrier & Coalescing Inbox (`inbox.mjs`):
 *    - Multiple callbacks on the same ticket coalesce in-place
 *    - `ask-sponsor` pending activates barrier (`heldByBarrier: true`) so callbacks never flush over approvals
 *    - Resolving/flushing the sponsor ask lifts the barrier and drains the coalesced batch
 * 4. Supervisor Watchdog & Live Stream Tap (`windows-background.mjs` + `live-stream.mjs`):
 *    - Parses Codex/Claude JSONL stream events into `live-workers.json`
 *    - Crashed worker without `ticket report` is automatically caught and marked `failed` (or `blocked` on 403)
 * 5. 3D Routing Funnel & Antigravity Adapter:
 *    - `canRun: false` hard veto on command/test tasks
 *    - `routerHost` 15% safety reserve watermark
 *    - Expiring window (<60m) arbitrage boost
 *    - `_install.mjs --host antigravity --skill schlenk` links into `~/.agents/skills/pm` (aliases collapse)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

import {
  listFlasks,
  pruneFlasks,
  resolveFlaskPath,
  resolveFlasksRoot,
  resolveMainRepo,
  toAsciiFlaskId,
} from '../../src/flasks.mjs';
import { ensureWorktree, launchWorker } from '../../src/host-launch.mjs';
import { loadLiveWorkers, parseWorkerStreamLine } from '../../src/live-stream.mjs';
import { DEFAULT_HOSTS, routeHost } from '../../src/host-router.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const slkCli = path.join(root, 'bin', 'schlenk.mjs');
const installCli = path.join(root, 'adapters', '_install.mjs');

function runSlk(cwd, args, env = {}) {
  return spawnSync(process.execPath, [slkCli, ...args], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, TEAM_OPEN_DRY: '1', ...env },
  });
}

function git(cwd, args) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return r.stdout.trim();
}

test('Schlenk flasks: Active/<repo> layout, pure-ASCII slugs, anti-nesting, distill auto-GC & prune safety', (t) => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'schlenk-lab-'));
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true, maxRetries: 10 }));

  const activeDir = path.join(workspace, 'Active');
  const repo = path.join(activeDir, 'demo-app');
  fs.mkdirSync(repo, { recursive: true });
  git(repo, ['init', '-q', '-b', 'main']);
  git(repo, ['config', 'user.email', 'zinc@schlenk.local']);
  git(repo, ['config', 'user.name', 'Zinc']);
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src', 'core.mjs'), 'export const v = 1;\n', 'utf8');
  git(repo, ['add', '.']);
  git(repo, ['commit', '-q', '-m', 'init']);

  // 1. Active/<repo> puts `.flasks` one level above `Active` so `Active/` stays clean
  const expectedRack = path.join(workspace, '.flasks', 'demo-app');
  const rack = resolveFlasksRoot(repo);

  // 2. Chinese + punctuation worker ID converts to pure ASCII without collisions
  const idA = toAsciiFlaskId('w-m-跨端议程口径一致');
  const idB = toAsciiFlaskId('w-m-录音笔记进议程反查');
  assert.match(idA, /^[A-Za-z0-9._-]+$/);
  assert.match(idB, /^[A-Za-z0-9._-]+$/);
  assert.notEqual(idA, idB);
  assert.equal(toAsciiFlaskId('w-clean-english'), 'w-clean-english');

  // 3. Create flask and verify anti-nesting when called from inside that flask
  const wt1 = ensureWorktree(repo, 'w-m-跨端议程口径一致');
  assert.equal(wt1.ok, true);
  const realExpectedRack = fs.realpathSync.native(expectedRack);
  assert.equal(fs.realpathSync.native(rack), realExpectedRack);
  assert.equal(fs.realpathSync.native(path.dirname(wt1.cwd)), realExpectedRack);
  assert.deepEqual(fs.readdirSync(activeDir), ['demo-app'], 'Active/ must contain zero .wt clutter');

  const mainFromFlask = resolveMainRepo(wt1.cwd);
  assert.equal(mainFromFlask.ok, true);
  assert.equal(fs.realpathSync.native(mainFromFlask.mainRepo), fs.realpathSync.native(repo));

  const wtNestedCheck = resolveFlaskPath(wt1.cwd, 'w-second');
  assert.equal(fs.realpathSync.native(path.dirname(wtNestedCheck.cwd)), realExpectedRack, 'must never nest inside an existing flask');

  // 4. Real `distill` (`git land`) while branch is checked out in an attached flask:
  // runs gate inside flask, merges `--no-ff` into main, and automatically vacuums the clean flask!
  const env = { HOME: workspace, USERPROFILE: workspace };
  assert.equal(runSlk(repo, ['init'], env).status, 0);
  assert.equal(runSlk(repo, ['intake', '--goal', '测试反应瓶精馏合入', '--accept', '单测通过'], env).status, 0);
  assert.equal(runSlk(repo, ['decide', 'feasibility', '--verdict', 'do', '--reason', 'ok'], env).status, 0);
  assert.equal(runSlk(repo, ['modules', 'plan', '--id', 'm-chinese-模块', '--title', '中文模块', '--deliverable', 'src/core.mjs'], env).status, 0);
  assert.equal(runSlk(repo, ['confirm'], env).status, 0);

  const modSlug = toAsciiFlaskId('m-chinese-模块');
  const modFlask = ensureWorktree(repo, modSlug);
  assert.equal(modFlask.ok, true);
  fs.writeFileSync(path.join(modFlask.cwd, 'src', 'core.mjs'), 'export const v = 2;\n', 'utf8');
  git(modFlask.cwd, ['add', 'src/core.mjs']);
  git(modFlask.cwd, ['commit', '-q', '-m', 'T-001: update core']);

  assert.equal(runSlk(repo, ['decide', 'accept', '--module', 'm-chinese-模块', '--met', '单测通过', '--conclusion', '达标'], env).status, 0);
  const distillRes = runSlk(repo, ['distill', '--module', 'm-chinese-模块', '--gate', 'node -e "process.exit(0)"'], env);
  assert.equal(distillRes.status, 0, distillRes.stderr || distillRes.stdout);
  const landed = JSON.parse(distillRes.stdout);
  assert.equal(landed.merged, true);
  assert.equal(landed.vacuum.removed, true, 'clean landed flask should be auto-vacuumed');
  assert.equal(fs.existsSync(modFlask.cwd), false);

  // 5. `flasks prune`: dirty or unmerged flasks are protected; merged clean flasks are pruned
  const dirtyFlask = ensureWorktree(repo, 'w-dirty');
  fs.writeFileSync(path.join(dirtyFlask.cwd, 'uncommitted.txt'), 'wip\n', 'utf8');

  const unmergedFlask = ensureWorktree(repo, 'w-unmerged');
  fs.writeFileSync(path.join(unmergedFlask.cwd, 'feature.txt'), 'feat\n', 'utf8');
  git(unmergedFlask.cwd, ['add', 'feature.txt']);
  git(unmergedFlask.cwd, ['commit', '-q', '-m', 'wip commit']);

  // `wt1` has no extra commits ahead of initial main (already ancestor of main) and is clean -> prunable!
  const pruned = pruneFlasks(repo, { into: 'main' });
  assert.equal(pruned.ok, true);
  assert.ok(pruned.removed.some((r) => r.branch === wt1.branch), 'clean ancestor flask should be pruned');
  assert.ok(pruned.kept.some((k) => k.branch === dirtyFlask.branch && /dirty/.test(k.reason)), 'dirty flask must be kept');
  assert.ok(pruned.kept.some((k) => k.branch === unmergedFlask.branch && /unmerged/.test(k.reason)), 'unmerged flask must be kept');
  assert.equal(listFlasks(repo).flasks.length, 2);
});

test('Schlenk store-lock: 6 concurrent child processes reporting simultaneously lose zero updates', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'schlenk-lock-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10 }));
  fs.mkdirSync(path.join(dir, '.git'));
  assert.equal(runSlk(dir, ['init']).status, 0);

  for (let i = 1; i <= 6; i += 1) {
    assert.equal(runSlk(dir, ['ticket', 'create', '--id', `T-00${i}`, '--title', `并发工单 ${i}`]).status, 0);
  }

  // Launch 6 OS processes in parallel all mutating tickets.json & inbox.json at the exact same time
  const procs = Array.from({ length: 6 }, (_, idx) => {
    const id = `T-00${idx + 1}`;
    return new Promise((resolve, reject) => {
      const p = spawn(process.execPath, [
        slkCli, 'ticket', 'report', '--id', id, '--kind', 'ready',
        '--conclusion', `子进程 ${idx + 1} 完成`, '--deliverable', `src/m${idx + 1}.mjs`,
      ], { cwd: dir, windowsHide: true, stdio: 'pipe' });
      let err = '';
      p.stderr.on('data', (d) => { err += d; });
      p.on('error', reject);
      p.on('close', (code) => resolve({ id, code, err }));
    });
  });

  const outcomes = await Promise.all(procs);
  for (const o of outcomes) {
    assert.equal(o.code, 0, `${o.id} failed: ${o.err}`);
  }

  const tickets = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'tickets.json'), 'utf8')).tickets;
  assert.equal(tickets.filter((x) => x.status === 'ready').length, 6, 'all 6 concurrent updates must survive');
  const inbox = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'inbox.json'), 'utf8'));
  assert.equal(inbox.items.length, 6, 'all 6 concurrent inbox callbacks must survive');
  assert.equal(fs.existsSync(path.join(dir, '.team', '.locks')), false, 'empty .locks dir cleaned up after unlock');
});

test('Schlenk store-lock: 6 processes creating .locks together keep a single counter without lost updates', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'schlenk-lock-mkdir-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10 }));
  const td = path.join(dir, '.team');
  fs.mkdirSync(td, { recursive: true });
  const counterFile = path.join(td, 'counter.txt');
  fs.writeFileSync(counterFile, '0\n', 'utf8');
  const lockModule = pathToFileURL(path.join(root, 'src', 'store-lock.mjs')).href;
  const worker = path.join(dir, 'lock-worker.mjs');
  fs.writeFileSync(worker, [
    "import fs from 'node:fs';",
    `import { withStoreLock } from ${JSON.stringify(lockModule)};`,
    'const td = process.argv[2];',
    'const counterFile = process.argv[3];',
    'for (let i = 0; i < 15; i += 1) {',
    "  withStoreLock(td, 'counter', () => {",
    "    const n = Number(fs.readFileSync(counterFile, 'utf8')) || 0;",
    "    fs.writeFileSync(counterFile, String(n + 1) + '\\n', 'utf8');",
    '  }, { timeoutMs: 15000 });',
    '}',
  ].join('\n'));

  const procs = Array.from({ length: 6 }, () => new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [worker, td, counterFile], { windowsHide: true, stdio: 'pipe' });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => resolve({ code, err }));
  }));
  const outcomes = await Promise.all(procs);
  for (const o of outcomes) assert.equal(o.code, 0, o.err);
  assert.equal(Number(fs.readFileSync(counterFile, 'utf8')), 90, '6 processes x 15 increments must not lose updates');
  assert.equal(fs.existsSync(path.join(td, '.locks')), false, 'empty .locks dir cleaned up after unlock');
});

test('Schlenk approval barrier & inbox coalescing: blocks callback preemption until sponsor ask is resolved', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'schlenk-barrier-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, '.git'));
  const env = { HOME: dir, USERPROFILE: dir };

  assert.equal(runSlk(dir, ['init'], env).status, 0);
  assert.equal(runSlk(dir, ['intake', '--goal', '长任务防冲刷', '--accept', '审批不丢'], env).status, 0);
  assert.equal(runSlk(dir, ['decide', 'feasibility', '--verdict', 'do', '--reason', 'ok'], env).status, 0);
  assert.equal(runSlk(dir, ['modules', 'plan', '--id', 'm-1', '--title', '模块一', '--deliverable', 'a.mjs'], env).status, 0);
  // Note: NOT confirmed yet -> `plan-confirm` interrupt is pending on `personQueue`!

  assert.equal(runSlk(dir, ['ticket', 'create', '--id', 'T-001', '--title', '后台子任务 A'], env).status, 0);
  assert.equal(runSlk(dir, ['ticket', 'create', '--id', 'T-002', '--title', '后台子任务 B'], env).status, 0);

  // T-001 reports twice (blocked -> ready): should coalesce into 1 entry with coalescedCount=2
  assert.equal(runSlk(dir, ['ticket', 'report', '--id', 'T-001', '--kind', 'blocked', '--conclusion', '暂卡', '--gap', '等依赖'], env).status, 0);
  assert.equal(runSlk(dir, ['ticket', 'report', '--id', 'T-001', '--kind', 'ready', '--conclusion', '已修好'], env).status, 0);
  assert.equal(runSlk(dir, ['ticket', 'report', '--id', 'T-002', '--kind', 'ready', '--conclusion', 'B 就绪'], env).status, 0);

  const brief = runSlk(dir, ['status', '--brief'], env).stdout;
  assert.match(brief, /审批屏障.*已静默缓冲 2 条子 Agent 回调/);

  // Attempt to drain while approval barrier is active -> heldByBarrier!
  const held = JSON.parse(runSlk(dir, ['inbox', 'drain'], env).stdout);
  assert.equal(held.heldByBarrier, true);
  assert.equal(held.drained, 0);
  assert.equal(held.bufferedCount, 2);

  // Sponsor confirms plan -> barrier lifts -> drain returns coalesced batch in one shot!
  assert.equal(runSlk(dir, ['confirm'], env).status, 0);
  const drained = JSON.parse(runSlk(dir, ['inbox', 'drain'], env).stdout);
  assert.equal(drained.heldByBarrier, false);
  assert.equal(drained.drained, 2);
  assert.equal(drained.grouped.ready.length, 2);
  assert.equal(drained.items.find((x) => x.ticketId === 'T-001').coalescedCount, 2);
  assert.match(drained.digest, /合并回调 2 条/);
});

test('Schlenk watchdog & stream tap: parses JSONL events and rescues zombie / 403 crashed workers', async (t) => {
  // Unit check on stream parser
  const codexCmd = parseWorkerStreamLine(JSON.stringify({
    type: 'item.started',
    item: { type: 'command_execution', command: 'node --test' },
  }));
  assert.equal(codexCmd.phase, 'running_cmd');
  assert.match(codexCmd.action, /node --test/);

  const claudeEdit = parseWorkerStreamLine(JSON.stringify({
    message: {
      usage: { input_tokens: 1200, output_tokens: 300 },
      content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'src/app.mjs' } }],
    },
  }));
  assert.equal(claudeEdit.phase, 'editing');
  assert.equal(claudeEdit.tokensUsed, 1500);

  // Live supervisor watchdog test: worker crashes with 403 without calling `ticket report`
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'schlenk-watchdog-'));
  t.after(() => fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10 }));
  fs.mkdirSync(path.join(dir, '.git'));
  assert.equal(runSlk(dir, ['init']).status, 0);
  assert.equal(runSlk(dir, ['ticket', 'create', '--id', 'T-001', '--title', '会崩溃的工单']).status, 0);
  assert.equal(runSlk(dir, ['ticket', 'assign', '--id', 'T-001', '--worker', 'w-crash']).status, 0);

  const crashScript = path.join(dir, 'crash-worker.mjs');
  fs.writeFileSync(crashScript, [
    'console.log(JSON.stringify({ type: "item.started", item: { type: "command_execution", command: "npm test" }, usage: { total_tokens: 4096 } }));',
    'console.error("Fatal API Error: 403 rate limit quota exceeded");',
    'process.exit(2);',
  ].join('\n'), 'utf8');

  const td = path.join(dir, '.team');
  const launched = launchWorker({
    host: 'codex',
    hostCfg: { headless: [process.execPath, crashScript] },
    ticketId: 'T-001',
    workerId: 'w-crash',
    sessionLabel: '崩溃测试',
    promptFile: path.join(dir, 'dummy.md'),
    td,
    teamCli: slkCli,
  });
  assert.equal(launched.ok, true);

  const deadline = Date.now() + 10_000;
  let ticket = null;
  while (Date.now() < deadline) {
    const store = JSON.parse(fs.readFileSync(path.join(td, 'tickets.json'), 'utf8'));
    ticket = store.tickets.find((x) => x.id === 'T-001');
    if (ticket && ticket.status !== 'assigned') break;
    await delay(60);
  }

  assert.equal(ticket.status, 'blocked', '403 crash without report must be caught by watchdog as blocked');
  assert.match(ticket.reports.at(-1).conclusion, /看门狗.*额度或(?:鉴权|限流)异常退出/);

  const live = loadLiveWorkers(td).workers['w-crash'];
  assert.ok(live);
  assert.equal(live.state, 'exited');
  assert.equal(live.exitCode, 2);
  assert.equal(live.tokensUsed, 4096);
});

test('Schlenk 3D routing funnel & Antigravity adapter: canRun veto, routerHost reserve, expiring boost', (t) => {
  const NOW = Date.UTC(2026, 11, 8, 3, 0, 0);
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'schlenk-route3d-'));
  t.after(() => fs.rmSync(td, { recursive: true, force: true }));

  // 1. Task requiring commands/tests must hard-veto a host with `canRun: false` even when it is free
  fs.writeFileSync(path.join(td, 'hosts.json'), JSON.stringify({
    routerHost: 'antigravity',
    routerReservePercent: 15,
    hosts: {
      zcode: { ...DEFAULT_HOSTS.hosts.zcode, harness: { ...DEFAULT_HOSTS.hosts.zcode.harness, canRun: false }, manualQuota: [{ name: '免费套餐', tokens: 500_000_000, free: true }] },
      antigravity: { ...DEFAULT_HOSTS.hosts.antigravity },
      codex: { ...DEFAULT_HOSTS.hosts.codex },
      cursor: { ...DEFAULT_HOSTS.hosts.cursor },
      dsh: { ...DEFAULT_HOSTS.hosts.dsh },
      claude: { ...DEFAULT_HOSTS.hosts.claude },
    },
  }), 'utf8');

  const snaps = {
    zhipu: { ok: true, at: NOW, windows: [{ label: '周积分', usedPercent: 5 }] },
    // Antigravity is routerHost with only 10% left (used 90% >= 85% reserve watermark) -> vetoed for workers!
    antigravity: { ok: true, at: NOW, windows: [{ label: '5h', usedPercent: 90, resetAt: NOW / 1000 + 7200 }] },
    // Cursor resets in 25 minutes with 50% headroom left -> expiring arbitrage boost!
    cursor: { ok: true, at: NOW, windows: [{ label: '5h', usedPercent: 50, resetAt: NOW / 1000 + 25 * 60 }] },
    codex: { ok: true, at: NOW, windows: [{ label: '5h', usedPercent: 50, resetAt: NOW / 1000 + 4 * 3600 }] },
    deepseek: { ok: true, at: NOW, balance: 0, currency: 'CNY' },
    relay: { ok: true, at: NOW, balance: 0, currency: 'USD' },
  };

  const routed = routeHost({
    td,
    text: '修复模块并运行单元测试验证',
    quota: { snapshots: snaps },
    now: NOW,
  });

  const zcodeEntry = routed.ranking.find((r) => r.host === 'zcode');
  assert.equal(zcodeEntry.eligible, false);
  assert.match(zcodeEntry.vetoReason, /canRun=false/);

  const agyEntry = routed.ranking.find((r) => r.host === 'antigravity');
  assert.equal(agyEntry.eligible, false);
  assert.match(agyEntry.vetoReason, /保底水位/);

  const cursorEntry = routed.ranking.find((r) => r.host === 'cursor');
  assert.ok(cursorEntry.signals.some((s) => s.startsWith('临期套利[')));

  // 2. Antigravity skill adapter: `--skill schlenk` still installs the single `pm` entry
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'schlenk-agy-home-'));
  t.after(() => fs.rmSync(fakeHome, { recursive: true, force: true }));
  const inst = spawnSync(process.execPath, [installCli, '--host', 'antigravity', '--skill', 'schlenk'], {
    encoding: 'utf8',
    env: { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome },
  });
  assert.equal(inst.status, 0, inst.stderr || inst.stdout);
  const skillsRoot = path.join(fakeHome, '.agents', 'skills');
  assert.ok(fs.existsSync(path.join(skillsRoot, 'pm', 'SKILL.md')));
  assert.equal(fs.existsSync(path.join(skillsRoot, 'schlenk')), false);
  assert.deepEqual(fs.readdirSync(skillsRoot).sort(), ['pm']);
});
