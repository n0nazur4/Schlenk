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
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed\n${r.stdout}\n${r.stderr}`);
  return r.stdout.trim();
}

function run(cwd, args) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', windowsHide: true });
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-a-'));
  fs.writeFileSync(path.join(dir, 'README.md'), '# demo\n');
  sh(dir, 'git', ['init', '-q']);
  sh(dir, 'git', ['config', 'user.email', 'test@example.com']);
  sh(dir, 'git', ['config', 'user.name', 'Test']);
  sh(dir, 'git', ['add', '-A']);
  sh(dir, 'git', ['commit', '-qm', 'init']);
  ok(dir, ['init', '--gate', 'node --version', '--project', 'mini-fixture']);
  return dir;
}

test('init：骨架、默认 L1+L2 树、tools；重复 init 拒绝；--tools-only 可刷新', () => {
  const dir = initRepo();
  const team = path.join(dir, '.team');
  assert.ok(fs.existsSync(path.join(team, 'PROTOCOL.md')));
  assert.ok(fs.existsSync(path.join(team, 'CHARTER.md')));
  assert.ok(fs.existsSync(path.join(team, 'BULLETIN.md')));
  assert.ok(fs.existsSync(path.join(team, 'tools', 'team.mjs')));
  assert.ok(fs.existsSync(path.join(team, 'tools', 'lib', 'board.mjs')));
  const board = JSON.parse(fs.readFileSync(path.join(team, 'local', 'board.json'), 'utf8'));
  assert.equal(board.schema, 2);
  assert.equal(board.nodes['N-001'].role, 'L1');
  assert.equal(board.nodes['N-001'].title, '项目经理');
  assert.equal(board.nodes['N-002'].parentId, 'N-001');
  assert.equal(board.nodes['N-003'].title, '需求分析');
  assert.equal(board.nodes['N-004'].role, 'L2');
  const agents = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
  assert.ok(agents.includes('project-team:begin'));
  bad(dir, ['init'], 2);
  ok(dir, ['init', '--tools-only']);
});

test('status / status --json：人读 + schemaVersion=1 契约 stub', () => {
  const dir = initRepo();
  const human = ok(dir, ['status']);
  assert.ok(human.out.includes('项目经理'));
  assert.ok(human.out.includes('N-001'));

  const r = ok(dir, ['status', '--json']);
  const j = JSON.parse(r.out);
  assert.equal(j.schemaVersion, 1);
  assert.ok(j.generatedAt);
  assert.equal(j.repo.name, 'mini-fixture');
  assert.ok(j.repo.root);
  assert.equal(typeof j.charter.confirmed, 'boolean');
  assert.ok(Array.isArray(j.org));
  assert.equal(j.org[0].role, 'L1_pm');
  assert.equal(j.org[0].parentId, null);
  assert.ok(['ready', 'in_progress', 'blocked', 'done', 'cancelled'].includes(j.org[0].state));
  assert.ok(Array.isArray(j.leases));
  assert.ok(Array.isArray(j.integrateQueue));
  assert.ok(Array.isArray(j.engagements));
  assert.ok(Array.isArray(j.needsSponsor));
  const l2 = j.org.find((n) => n.id === 'N-003');
  assert.equal(l2.role, 'L2_workstream');
  assert.equal(l2.parentId, 'N-001');
  assert.equal(l2.sessionLabel, '需求分析');
});

test('plan：加 L3、设写集；树约束', () => {
  const dir = initRepo();
  ok(dir, ['plan', '--add', '--title', '写 README', '--role', 'L3', '--parent', 'N-003', '--write', 'README.md', '--id', 'N-010']);
  bad(dir, ['plan', '--add', '--title', '坏', '--role', 'L3', '--parent', 'N-001'], 2); // L3 under L1
  const board = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'local', 'board.json'), 'utf8'));
  assert.equal(board.nodes['N-010'].role, 'L3');
  assert.deepEqual(board.nodes['N-010'].writeSet, ['README.md']);
});

test('lease：发放 / 重叠拒绝 / 释放；TTL 字段存在', () => {
  const dir = initRepo();
  ok(dir, ['plan', '--set', '--id', 'N-003', '--write', 'docs/**']);
  ok(dir, ['plan', '--add', '--title', '执行A', '--role', 'L3', '--parent', 'N-003', '--write', 'docs/a.md', '--id', 'N-011']);
  ok(dir, ['plan', '--add', '--title', '执行B', '--role', 'L3', '--parent', 'N-003', '--write', 'docs/a.md', '--id', 'N-012']);
  ok(dir, ['lease', 'acquire', '--node', 'N-011', '--write', 'docs/a.md']);
  bad(dir, ['lease', 'acquire', '--node', 'N-012', '--write', 'docs/a.md'], 3);
  ok(dir, ['lease', 'release', '--node', 'N-011']);
  ok(dir, ['lease', 'acquire', '--node', 'N-012', '--write', 'docs/a.md', '--ttl-ms', '60000']);
  const j = JSON.parse(ok(dir, ['status', '--json']).out);
  assert.equal(j.leases.length, 1);
  assert.ok(j.leases[0].expiresAt);
  assert.deepEqual(j.leases[0].paths, ['docs/a.md']);
});

test('integrate：入队 + 门禁 accept；status JSON queue 形态', () => {
  const dir = initRepo();
  ok(dir, ['plan', '--add', '--title', '交付卡', '--role', 'L3', '--parent', 'N-002', '--write', 'README.md', '--id', 'N-020']);
  ok(dir, ['integrate', 'enqueue', '--node', 'N-020']);
  let j = JSON.parse(ok(dir, ['status', '--json']).out);
  assert.equal(j.integrateQueue.length, 1);
  assert.equal(j.integrateQueue[0].nodeId, 'N-020');
  assert.equal(j.integrateQueue[0].state, 'pending');
  assert.ok(j.integrateQueue[0].gate.includes('node'));
  ok(dir, ['integrate', 'accept']);
  j = JSON.parse(ok(dir, ['status', '--json']).out);
  const node = j.org.find((n) => n.id === 'N-020');
  assert.equal(node.state, 'done');
  assert.equal(j.integrateQueue[0].state, 'accepted');
});

test('engage schema stub + new；doctor / run smoke', () => {
  const dir = initRepo();
  const schema = JSON.parse(ok(dir, ['engage', 'schema']).out);
  assert.ok(schema.statuses.includes('draft'));
  ok(dir, ['engage', 'new', '--title', '外包切片', '--to', 'codex', '--write', 'src/x.js']);
  const j = JSON.parse(ok(dir, ['status', '--json']).out);
  assert.equal(j.engagements.length, 1);
  assert.equal(j.engagements[0].handoffVia, 'ai-pet');
  assert.equal(j.engagements[0].state, 'draft');
  assert.equal(j.engagements[0].host, 'codex');

  ok(dir, ['plan', '--confirm']);
  const j2 = JSON.parse(ok(dir, ['status', '--json']).out);
  assert.equal(j2.charter.confirmed, true);

  const doc = ok(dir, ['doctor']);
  assert.ok(doc.out.includes('OK'));

  const runStub = ok(dir, ['run']);
  assert.ok(runStub.out.includes('Phase A'));
});
