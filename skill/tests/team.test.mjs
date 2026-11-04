import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(HERE, '..', 'scripts', 'team.mjs');

function sh(cwd, cmd, args = []) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed in ${cwd}\n${r.stdout}\n${r.stderr}`);
  return r.stdout.trim();
}

function run(cwd, args, opts = {}) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', windowsHide: true, ...opts });
  return { code: r.status, out: r.stdout, err: r.stderr, all: `${r.stdout}\n${r.stderr}` };
}

function ok(cwd, args) {
  const r = run(cwd, args);
  assert.equal(r.code, 0, `expected success: ${args.join(' ')}\n${r.all}`);
  return r;
}

function bad(cwd, args, code = 2) {
  const r = run(cwd, args);
  assert.equal(r.code, code, `expected exit ${code}: ${args.join(' ')}\n${r.all}`);
  return r;
}

function initRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-'));
  fs.writeFileSync(path.join(dir, 'README.md'), '# demo\n');
  sh(dir, 'git', ['init', '-q']);
  sh(dir, 'git', ['config', 'user.email', 'test@example.com']);
  sh(dir, 'git', ['config', 'user.name', 'Test']);
  sh(dir, 'git', ['add', '-A']);
  sh(dir, 'git', ['commit', '-qm', 'init']);
  ok(dir, ['init', '--gate', 'node --version']);
  const ownership = {
    version: 1,
    modules: { 'm-core': ['src/core/**'], 'm-cli': ['src/cli/**'] },
    protected: ['package.json', '.github/**', '**/*.lock', '.team/**'],
    serial: ['.team/**'],
  };
  fs.writeFileSync(path.join(dir, '.team', 'OWNERSHIP.json'), JSON.stringify(ownership, null, 2));
  return dir;
}

function commit(dir, msg = 'chore: update') {
  sh(dir, 'git', ['add', '-A']);
  sh(dir, 'git', ['commit', '-qm', msg]);
}

function addTask(dir, id, title, write, extra = []) {
  return ok(dir, ['task', 'add', '--id', id, '--title', title, '--module', 'm-core', '--write', write, '--verify', 'node --version', ...extra]);
}

function session(dir, id) {
  return JSON.parse(fs.readFileSync(path.join(dir, '.team', 'local', 'sessions', `${id}.json`), 'utf8'));
}

function status(dir) {
  const r = ok(dir, ['status', '--json']);
  return JSON.parse(r.out);
}

function dispatchAndClaim(dir, id) {
  ok(dir, ['dispatch', '--id', id]);
  const s = session(dir, id);
  ok(s.worktree, ['claim', id, '--token', s.token]);
  return s;
}

function writeCommit(wt, rel, content, msg = 'task: work') {
  const file = path.join(wt, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  commit(wt, msg);
}

// ---------------------------------------------------------------- 1. init

test('init：生成骨架、受管块、集成分支与工作树；重复 init 拒绝；--tools-only 可刷新', () => {
  const dir = initRepo();
  const team = path.join(dir, '.team');
  assert.ok(fs.existsSync(path.join(team, 'PROTOCOL.md')));
  assert.ok(fs.existsSync(path.join(team, 'BULLETIN.md')));
  assert.ok(fs.existsSync(path.join(team, 'MANAGER.md')));
  assert.ok(fs.readFileSync(path.join(team, 'MANAGER.md'), 'utf8').includes('管理层'));
  assert.ok(fs.existsSync(path.join(team, 'tools', 'team.mjs')));
  assert.ok(fs.existsSync(path.join(team, 'tools', 'templates', 'TASK.md')));
  const agents = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
  assert.ok(agents.includes('project-team:begin'));
  assert.ok(agents.includes('claim'));
  bad(dir, ['init'], 2);
  ok(dir, ['init', '--tools-only']);
  const cfg = JSON.parse(fs.readFileSync(path.join(team, 'config.json'), 'utf8'));
  assert.equal(cfg.integrationBranch, 'team/integration');
});

test('linkDirs：dispatch 把 node_modules 链进工作树，clean 不删目标', () => {
  const dir = initRepo();
  const cfgFile = path.join(dir, '.team', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  cfg.linkDirs = ['node_modules'];
  fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2));
  addTask(dir, 'T-001', 'core', 'src/core/**');
  commit(dir);
  fs.mkdirSync(path.join(dir, 'node_modules', 'dep'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'node_modules', 'dep', 'index.js'), 'module.exports = 1;\n');
  ok(dir, ['dispatch', '--id', 'T-001']);
  const s = session(dir, 'T-001');
  const link = path.join(s.worktree, 'node_modules');
  assert.ok(fs.existsSync(link), 'node_modules link missing');
  assert.ok(fs.lstatSync(link).isSymbolicLink(), 'node_modules should be a junction/symlink');
  assert.ok(fs.existsSync(path.join(link, 'dep', 'index.js')));
  ok(dir, ['clean', '--id', 'T-001', '--force']);
  assert.ok(!fs.existsSync(s.worktree));
  assert.ok(fs.existsSync(path.join(dir, 'node_modules', 'dep', 'index.js')), 'clean must not delete link target');
});

// ---------------------------------------------------------------- 2/3. task
test('task add：写任务书与公告栏；未提交时 dispatch 拒绝', () => {
  const dir = initRepo();
  addTask(dir, 'T-001', 'core work', 'src/core/**');
  const taskFile = path.join(dir, '.team', 'TASKS', 'T-001.md');
  assert.ok(fs.existsSync(taskFile));
  const bulletin = fs.readFileSync(path.join(dir, '.team', 'BULLETIN.md'), 'utf8');
  assert.ok(bulletin.includes('T-001'));
  assert.ok(bulletin.includes('待认领'));
  bad(dir, ['dispatch', '--id', 'T-001'], 2); // 任务书未提交
  commit(dir);
  ok(dir, ['dispatch', '--id', 'T-001']);
});

test('task add：模块外写集与未知模块被拒', () => {
  const dir = initRepo();
  bad(dir, ['task', 'add', '--title', 'x', '--module', 'm-core', '--write', 'src/cli/**', '--verify', 'node --version'], 2);
  bad(dir, ['task', 'add', '--title', 'x', '--module', 'nope', '--write', 'src/core/**', '--verify', 'node --version'], 2);
  // 多模块：写集落在并集内即可（现有项目常见：主代码 + 测试脚本）
  ok(dir, ['task', 'add', '--id', 'T-009', '--title', 'core+cli', '--module', 'm-core,m-cli',
    '--write', 'src/core/a.js;src/cli/b.js', '--verify', 'node --version']);
});

// ---------------------------------------------------------------- 4/5/6. dispatch/claim

test('dispatch：建独立工作树与分支；写集重叠默认拒绝', () => {
  const dir = initRepo();
  addTask(dir, 'T-001', 'core a', 'src/core/**');
  addTask(dir, 'T-002', 'core b', 'src/core/**');
  commit(dir);
  const r = ok(dir, ['dispatch', '--id', 'T-001']);
  assert.ok(r.out.includes('team-worktrees'));
  const wt = session(dir, 'T-001').worktree;
  assert.ok(fs.existsSync(wt));
  bad(dir, ['dispatch', '--id', 'T-002'], 3);
});

test('dispatch：同目录不同具体文件可并行', () => {
  const dir = initRepo();
  addTask(dir, 'T-001', 'core a', 'src/core/a.js');
  addTask(dir, 'T-002', 'core b', 'src/core/b.js');
  commit(dir);
  ok(dir, ['dispatch', '--id', 'T-001']);
  ok(dir, ['dispatch', '--id', 'T-002']);
  assert.ok(fs.existsSync(session(dir, 'T-001').worktree));
  assert.ok(fs.existsSync(session(dir, 'T-002').worktree));
});

test('claim：错目录、错 token 被拒；正确后进入进行中', () => {
  const dir = initRepo();
  addTask(dir, 'T-001', 'core', 'src/core/**');
  commit(dir);
  ok(dir, ['dispatch', '--id', 'T-001']);
  const s = session(dir, 'T-001');
  bad(dir, ['claim', 'T-001', '--token', s.token], 3); // 主检出
  bad(s.worktree, ['claim', 'T-001', '--token', 'deadbeef'], 3);
  ok(s.worktree, ['claim', 'T-001', '--token', s.token]);
  assert.equal(status(dir).tasks['T-001'].status, '进行中');
});

test('happy path：claim → submit → integrate → accept', () => {
  const dir = initRepo();
  addTask(dir, 'T-001', 'core', 'src/core/**');
  commit(dir);
  const s = dispatchAndClaim(dir, 'T-001');
  writeCommit(s.worktree, 'src/core/a.js', 'export const a = 1;\n');
  ok(s.worktree, ['submit', 'T-001', '--token', s.token]);
  assert.equal(status(dir).tasks['T-001'].status, '待验收');
  ok(dir, ['integrate', '--id', 'T-001']);
  assert.equal(status(dir).tasks['T-001'].status, '已集成');
  ok(dir, ['accept', '--id', 'T-001']);
  assert.equal(status(dir).tasks['T-001'].status, '已完成');
  const log = sh(dir, 'git', ['log', '--oneline', 'team/integration']);
  assert.ok(log.includes('merge(task): T-001'));
});

// ---------------------------------------------------------------- 7/8. submit 校验

test('submit：写集外文件被拒', () => {
  const dir = initRepo();
  addTask(dir, 'T-001', 'core', 'src/core/**');
  commit(dir);
  const s = dispatchAndClaim(dir, 'T-001');
  writeCommit(s.worktree, 'src/other/x.js', 'x\n');
  const r = bad(s.worktree, ['submit', 'T-001', '--token', s.token], 3);
  assert.ok(r.all.includes('WRITE_VIOLATION'));
  assert.equal(status(dir).tasks['T-001'].status, '进行中');
});

test('submit：门禁失败退出码 4，状态留在进行中并记录证据', () => {
  const dir = initRepo();
  ok(dir, ['task', 'add', '--id', 'T-001', '--title', 'core', '--module', 'm-core', '--write', 'src/core/**', '--verify', 'node src/core/fail.mjs']);
  commit(dir);
  const s = dispatchAndClaim(dir, 'T-001');
  writeCommit(s.worktree, 'src/core/fail.mjs', 'process.exit(1);\n');
  const r = bad(s.worktree, ['submit', 'T-001', '--token', s.token], 4);
  assert.ok(r.all.includes('GATE_FAILED'));
  const st = status(dir);
  assert.equal(st.tasks['T-001'].status, '进行中');
  assert.ok(st.tasks['T-001'].evidence.length >= 1);
});

test('submit：未提交工作树被拒', () => {
  const dir = initRepo();
  addTask(dir, 'T-001', 'core', 'src/core/**');
  commit(dir);
  const s = dispatchAndClaim(dir, 'T-001');
  const file = path.join(s.worktree, 'src/core/a.js');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'dirty\n');
  bad(s.worktree, ['submit', 'T-001', '--token', s.token], 3);
});

// ---------------------------------------------------------------- 9. 冲突与仲裁

test('integrate：同文件并行修改产生冲突 → abort + ARB + 待仲裁；工作树保持干净', () => {
  const dir = initRepo();
  addTask(dir, 'T-001', 'core a', 'src/core/**');
  addTask(dir, 'T-002', 'core b', 'src/core/**');
  commit(dir);
  ok(dir, ['dispatch', '--id', 'T-001']);
  ok(dir, ['dispatch', '--id', 'T-002', '--override-overlap', '--reason', 'test conflict']);
  const s1 = session(dir, 'T-001');
  const s2 = session(dir, 'T-002');
  ok(s1.worktree, ['claim', 'T-001', '--token', s1.token]);
  ok(s2.worktree, ['claim', 'T-002', '--token', s2.token]);
  writeCommit(s1.worktree, 'src/core/shared.js', 'export const v = "A";\n');
  writeCommit(s2.worktree, 'src/core/shared.js', 'export const v = "B";\n');
  ok(s1.worktree, ['submit', 'T-001', '--token', s1.token]);
  ok(s2.worktree, ['submit', 'T-002', '--token', s2.token]);
  ok(dir, ['integrate', '--id', 'T-001']);
  const r = bad(dir, ['integrate', '--id', 'T-002'], 4);
  assert.ok(r.all.includes('MERGE_CONFLICT'));
  const st = status(dir);
  assert.equal(st.tasks['T-002'].status, '待仲裁');
  const arbFile = path.join(dir, '.team', 'ARBITRATIONS', `${st.tasks['T-002'].arb}.md`);
  assert.ok(fs.existsSync(arbFile));
  const intWt = path.join(path.dirname(dir), `${path.basename(dir)}.team-worktrees`, 'integration');
  assert.equal(sh(intWt, 'git', ['status', '--porcelain']), '');

  // 裁决后：后到者 rebase 到集成分支，解决冲突再提交；submit 只校验任务写集
  const rb = spawnSync('git', ['rebase', 'team/integration'], { cwd: s2.worktree, encoding: 'utf8' });
  assert.notEqual(rb.status, 0, 'expected rebase conflict');
  fs.writeFileSync(path.join(s2.worktree, 'src/core/shared.js'), 'export const v = "A+B";\n');
  sh(s2.worktree, 'git', ['add', 'src/core/shared.js']);
  sh(s2.worktree, 'git', ['-c', 'core.editor=true', 'rebase', '--continue']);
  ok(dir, ['reopen', '--id', 'T-002', '--reason', 'rebase 后重提']);
  ok(s2.worktree, ['claim', 'T-002', '--token', s2.token]);
  ok(s2.worktree, ['submit', 'T-002', '--token', s2.token, '--test', 'node --version']);
  ok(dir, ['integrate', '--id', 'T-002', '--gate', 'node --version']);
  ok(dir, ['accept', '--id', 'T-002']);
  assert.equal(fs.readFileSync(path.join(intWt, 'src/core/shared.js'), 'utf8').trim(), 'export const v = "A+B";');
});

test('override-overlap：派单同时生成 ARB 记录', () => {
  const dir = initRepo();
  addTask(dir, 'T-001', 'a', 'src/core/**');
  addTask(dir, 'T-002', 'b', 'src/core/**');
  commit(dir);
  ok(dir, ['dispatch', '--id', 'T-001']);
  ok(dir, ['dispatch', '--id', 'T-002', '--override-overlap', '--reason', 'same file']);
  const files = fs.readdirSync(path.join(dir, '.team', 'ARBITRATIONS'));
  assert.ok(files.some((f) => f.startsWith('ARB-')));
});

// ---------------------------------------------------------------- 10/11. 验收与返工

test('needsHuman：未 --human-ok 不能 accept', () => {
  const dir = initRepo();
  addTask(dir, 'T-001', 'ui', 'src/core/**');
  commit(dir);
  const s = dispatchAndClaim(dir, 'T-001');
  writeCommit(s.worktree, 'src/core/ui.js', '1\n');
  ok(s.worktree, ['submit', 'T-001', '--token', s.token, '--needs-human']);
  ok(dir, ['integrate', '--id', 'T-001']);
  bad(dir, ['accept', '--id', 'T-001'], 3);
  ok(dir, ['accept', '--id', 'T-001', '--human-ok']);
});

test('reject：退回进行中并记 rework，公告栏保留原因', () => {
  const dir = initRepo();
  addTask(dir, 'T-001', 'core', 'src/core/**');
  commit(dir);
  const s = dispatchAndClaim(dir, 'T-001');
  writeCommit(s.worktree, 'src/core/a.js', '1\n');
  ok(s.worktree, ['submit', 'T-001', '--token', s.token]);
  ok(dir, ['reject', '--id', 'T-001', '--reason', '缺测试']);
  const st = status(dir);
  assert.equal(st.tasks['T-001'].status, '进行中');
  assert.equal(st.tasks['T-001'].rework, 1);
  const bulletin = fs.readFileSync(path.join(dir, '.team', 'BULLETIN.md'), 'utf8');
  assert.ok(bulletin.includes('缺测试'));
});

// ---------------------------------------------------------------- 12. 租约

test('租约：TTL 到期后可重新 claim', () => {
  const dir = initRepo();
  addTask(dir, 'T-001', 'core', 'src/core/**');
  commit(dir);
  ok(dir, ['dispatch', '--id', 'T-001']);
  const s = session(dir, 'T-001');
  ok(s.worktree, ['claim', 'T-001', '--token', s.token, '--ttl-ms', '60']);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150);
  ok(s.worktree, ['claim', 'T-001', '--token', s.token]);
  assert.equal(status(dir).tasks['T-001'].status, '进行中');
});

// ---------------------------------------------------------------- 13. CR

test('CR：impact 只命中写集相交任务；modify 不改其他任务', () => {
  const dir = initRepo();
  addTask(dir, 'T-001', 'core', 'src/core/**');
  ok(dir, ['task', 'add', '--id', 'T-002', '--title', 'cli', '--module', 'm-cli', '--write', 'src/cli/**', '--verify', 'node --version']);
  commit(dir);
  ok(dir, ['cr', 'new', '--title', '改 core', '--need', '新增 core 能力', '--touches', 'src/core/**']);
  const impact = ok(dir, ['cr', 'impact', '--id', 'CR-001']);
  assert.ok(impact.out.includes('T-001'));
  assert.ok(!impact.out.includes('T-002'));
  ok(dir, ['cr', 'apply', '--id', 'CR-001', '--mode', 'modify', '--tasks', 'T-001']);
  const st = status(dir);
  assert.equal(st.tasks['T-002'].status, '待认领');
  assert.equal(st.tasks['T-001'].rework, 1);
  assert.ok(fs.readFileSync(path.join(dir, '.team', 'TASKS', 'T-001.md'), 'utf8').includes('变更追加'));
});

// ---------------------------------------------------------------- 14. 公告栏 / 状态 / doctor

test('bulletin/note/status/doctor：公告追加、状态可读、doctor 无 error', () => {
  const dir = initRepo();
  addTask(dir, 'T-001', 'core', 'src/core/**');
  commit(dir);
  ok(dir, ['note', '--text', '冻结集成 1 小时', '--by', 'manager']);
  const bulletin = fs.readFileSync(path.join(dir, '.team', 'BULLETIN.md'), 'utf8');
  assert.ok(bulletin.includes('冻结集成'));
  assert.ok(ok(dir, ['status']).out.includes('T-001'));
  const doc = run(dir, ['doctor']);
  assert.ok(!doc.all.includes('error'), doc.all);
});

test('clean：完成的任务可移除工作树', () => {
  const dir = initRepo();
  addTask(dir, 'T-001', 'core', 'src/core/**');
  commit(dir);
  const s = dispatchAndClaim(dir, 'T-001');
  writeCommit(s.worktree, 'src/core/a.js', '1\n');
  ok(s.worktree, ['submit', 'T-001', '--token', s.token]);
  ok(dir, ['integrate', '--id', 'T-001']);
  ok(dir, ['accept', '--id', 'T-001']);
  ok(dir, ['clean', '--id', 'T-001']);
  assert.ok(!fs.existsSync(s.worktree));
});
