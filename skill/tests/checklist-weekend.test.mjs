/**
 * Weekend checklist + engage loop acceptance (tests first):
 * (a) ticket → ask-sponsor
 * (b) engage out --live → HANDOFF has host/engageId/brief/takeover; state matches file
 * (c) status --json personQueue（ticket 等人 + 外包中）
 * (d) handoff in → 已交回标记 + deliver/in 提示
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findDshApp, resolveDshCandidates } from '../../src/spawn-hosts.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = path.join(root, 'skill', 'scripts', 'team.mjs');
const handoff = path.join(root, 'adapters', 'aipet', 'handoff.mjs');

function run(cwd, args) {
  return spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', windowsHide: true });
}

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-weekend-'));
  fs.mkdirSync(path.join(dir, '.git'));
  assert.equal(run(dir, ['init']).status, 0);
  assert.equal(run(dir, ['plan', 'weekend checklist']).status, 0);
  assert.equal(run(dir, ['confirm']).status, 0);
  return dir;
}

test('(a) ticket create → report attention → ask-sponsor flush', () => {
  const dir = fixture();
  const c = run(dir, ['ticket', 'create', '--title', '验收 Ticket', '--goal', 'ask-sponsor']);
  assert.equal(c.status, 0, c.stderr + c.stdout);
  const ticket = JSON.parse(c.stdout);
  assert.equal(ticket.id, 'T-001');

  assert.equal(
    run(dir, ['ticket', 'assign', '--id', 'T-001', '--worker', 'w1', '--session', '执行']).status,
    0,
  );
  const rep = run(dir, [
    'ticket',
    'report',
    '--id',
    'T-001',
    '--kind',
    'blocked',
    '--summary',
    '缺拍板',
    '--attention',
    '选 A 还是 B？',
  ]);
  assert.equal(rep.status, 0, rep.stderr + rep.stdout);

  const ask = run(dir, ['ticket', 'ask-sponsor', '--json']);
  assert.equal(ask.status, 0, ask.stderr + ask.stdout);
  const j = JSON.parse(ask.stdout);
  assert.equal(j.action, 'flush');
  assert.equal(j.count, 1);
  assert.match(j.message, /选 A 还是 B/);
  assert.ok(fs.existsSync(path.join(dir, '.team', 'tickets.json')));
  assert.ok(fs.existsSync(path.join(dir, '.team', 'ask-sponsor.json')));
});

test('(b) engage out --live: HANDOFF meta + engage state consistent', () => {
  const dir = fixture();
  assert.equal(
    run(dir, [
      'engage',
      'new',
      '--id',
      'E-HOST',
      '--title',
      '外包切片',
      '--host',
      'codex',
      '--write',
      'vendor/**',
    ]).status,
    0,
  );

  const r = run(dir, ['engage', 'out', '--id', 'E-HOST', '--live']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const out = JSON.parse(r.stdout);
  assert.equal(out.engage.state, 'out');
  assert.equal(out.engage.host, 'codex');
  assert.ok(out.engage.briefPath);
  assert.ok(out.engage.handoffFile, 'engage must record handoffFile after live');
  assert.equal(out.aipetHandoff?.live, true);
  assert.equal(out.aipetHandoff?.host, 'codex');
  assert.equal(out.aipetHandoff?.engageId, 'E-HOST');

  const body = fs.readFileSync(out.engage.handoffFile, 'utf8');
  assert.match(body, /ai-pet-handoff:/);
  assert.match(body, /"host"\s*:\s*"codex"/);
  assert.match(body, /"engageId"\s*:\s*"E-HOST"/);
  assert.match(body, /"briefPath"/);
  assert.match(body, /## Takeover/i);
  assert.match(body, /\$takeover/);
});

test('(c) status --json personQueue lists ticket + engage waiting', () => {
  const dir = fixture();
  assert.equal(run(dir, ['ticket', 'create', '--title', '等人工单']).status, 0);
  assert.equal(
    run(dir, [
      'ticket',
      'report',
      '--id',
      'T-001',
      '--kind',
      'blocked',
      '--summary',
      'blocked',
      '--attention',
      '赞助人批一下？',
    ]).status,
    0,
  );
  assert.equal(
    run(dir, [
      'engage',
      'new',
      '--id',
      'E-Q',
      '--title',
      '外包中',
      '--host',
      'cursor',
      '--write',
      'out/**',
    ]).status,
    0,
  );
  assert.equal(run(dir, ['engage', 'out', '--id', 'E-Q']).status, 0);

  const r = run(dir, ['status', '--json']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const j = JSON.parse(r.stdout);
  assert.equal(j.schemaVersion, 1);
  assert.ok(Array.isArray(j.personQueue), 'personQueue must be an array');
  assert.ok(j.personQueue.some((p) => p.ticketId === 'T-001' || p.id === 'T-001'));
  assert.ok(j.personQueue.some((p) => p.engageId === 'E-Q' || (p.id === 'E-Q' && p.source === 'engage')));
  assert.ok(j.engagements.some((e) => e.id === 'E-Q' && e.state === 'out'));
});

test('(d) handoff in writes 已交回 marker + next-step hints', () => {
  const dir = fixture();
  assert.equal(
    run(dir, [
      'engage',
      'new',
      '--id',
      'E-RET',
      '--title',
      '回传',
      '--host',
      'codex',
      '--write',
      'vendor/**',
    ]).status,
    0,
  );
  assert.equal(run(dir, ['engage', 'out', '--id', 'E-RET']).status, 0);

  const r = spawnSync(
    process.execPath,
    [handoff, 'in', '--id', 'E-RET', '--live', '--repo', dir],
    { encoding: 'utf8', windowsHide: true },
  );
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const j = JSON.parse(r.stdout);
  assert.equal(j.live, true);
  assert.ok(j.ipc?.handoffFile);
  const body = fs.readFileSync(j.ipc.handoffFile, 'utf8');
  assert.match(body, /已交回|RETURN|return/i);
  assert.match(body, /team engage deliver/);
  assert.match(body, /team engage in/);

  const marker = path.join(dir, '.team', 'engagements', 'E-RET', 'RETURNED.md');
  assert.ok(fs.existsSync(marker), 'repo-side RETURNED.md marker');

  const status = JSON.parse(run(dir, ['status', '--json']).stdout);
  const eng = status.engagements.find((e) => e.id === 'E-RET');
  assert.ok(eng?.returnedAt, 'engage.returnedAt stamped');
  assert.ok(
    status.personQueue.some((p) => (p.engageId === 'E-RET' || p.id === 'E-RET') && /return|交回/i.test(p.kind + p.summary)),
  );
});

test('(e) pet RETURNED.md writeback → status stamps returnedAt + personQueue', () => {
  const dir = fixture();
  assert.equal(
    run(dir, [
      'engage',
      'new',
      '--id',
      'E-PET',
      '--title',
      '桌宠回执',
      '--host',
      'codex',
      '--write',
      'vendor/**',
    ]).status,
    0,
  );
  assert.equal(run(dir, ['engage', 'out', '--id', 'E-PET']).status, 0);

  // Simulate ai-pet writeReturnReceipt: receipt file only, no engagements.json mutate.
  const marker = path.join(dir, '.team', 'engagements', 'E-PET', 'RETURNED.md');
  fs.mkdirSync(path.dirname(marker), { recursive: true });
  fs.writeFileSync(
    marker,
    ['# 已交回 · E-PET', '', `at: ${new Date().toISOString()}`, 'source: ai-pet', ''].join('\n'),
    'utf8',
  );
  const before = JSON.parse(fs.readFileSync(path.join(dir, '.team', 'engagements.json'), 'utf8'));
  assert.ok(!before.items.find((x) => x.id === 'E-PET')?.returnedAt);

  const status = JSON.parse(run(dir, ['status', '--json']).stdout);
  const eng = status.engagements.find((e) => e.id === 'E-PET');
  assert.ok(eng?.returnedAt, 'status must consume RETURNED.md → returnedAt');
  assert.ok(
    status.personQueue.some(
      (p) => (p.engageId === 'E-PET' || p.id === 'E-PET') && /return|交回/i.test(String(p.kind) + String(p.summary)),
    ),
  );

  assert.equal(run(dir, ['engage', 'deliver', '--id', 'E-PET']).status, 0);
  assert.equal(run(dir, ['engage', 'in', '--id', 'E-PET', '--reject']).status, 0);
  assert.equal(run(dir, ['engage', 'out', '--id', 'E-PET']).status, 0);
  for (let check = 0; check < 2; check++) {
    const redispatched = JSON.parse(run(dir, ['status', '--json']).stdout);
    assert.equal(redispatched.engagements[0].returnedAt, null);
    assert.equal(redispatched.personQueue[0].kind, 'engage-out');
  }
  fs.writeFileSync(marker, '# 第二次交回\n', 'utf8');
  const returned = JSON.parse(run(dir, ['status', '--json']).stdout);
  assert.ok(returned.engagements[0].returnedAt);
  assert.equal(returned.personQueue[0].kind, 'engage-returned');
  const repeated = JSON.parse(run(dir, ['status', '--json']).stdout);
  assert.equal(repeated.engagements[0].returnedAt, returned.engagements[0].returnedAt);
});

test('spawn-hosts: DSH path configurable via env; discoverable candidates', () => {
  const prev = process.env.TEAM_DSH_EXE;
  const fake = path.join(os.tmpdir(), `fake-dsh-${Date.now()}.exe`);
  fs.writeFileSync(fake, '');
  try {
    process.env.TEAM_DSH_EXE = fake;
    const app = findDshApp();
    assert.ok(app);
    assert.equal(app.exe, fake);
    assert.equal(app.kind, 'env');
    const candidates = resolveDshCandidates();
    assert.ok(candidates.includes(fake));
  } finally {
    if (prev === undefined) delete process.env.TEAM_DSH_EXE;
    else process.env.TEAM_DSH_EXE = prev;
    try {
      fs.unlinkSync(fake);
    } catch {
      /* ignore */
    }
  }
});
