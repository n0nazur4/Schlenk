/**
 * Weekend checklist + engage loop acceptance (tests first):
 * (a) worker attention 不进 ask-sponsor；过线 decide 才 flush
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

function run(cwd, args, env = process.env) {
  return spawnSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8', windowsHide: true });
}

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-weekend-'));
  fs.mkdirSync(path.join(dir, '.git'));
  assert.equal(run(dir, ['init']).status, 0);
  assert.equal(run(dir, ['plan', 'weekend checklist']).status, 0);
  assert.equal(run(dir, ['confirm']).status, 0);
  return dir;
}

test('engage reserves paths before dispatch and can publish a staged handoff', () => {
  const dir = fixture();
  const env = { ...process.env, HOME: dir, USERPROFILE: dir };
  const exec = (...args) => run(dir, args, env);
  const id = 'E-901';
  const file = 'src/shared.mjs';
  const owner = `engage:codex:${id}`;
  const latest = path.join(dir, '.handoff', 'latest.txt');

  assert.equal(exec('engage', 'new', '--id', id, '--host', 'codex', '--write', file).status, 0);
  assert.equal(exec('lease-acquire', '--owner', 'worker', '--paths', file).status, 0);
  assert.equal(exec('engage', 'out', '--id', id, '--live').status, 3);
  assert.equal(JSON.parse(exec('status', '--json').stdout).engagements[0].state, 'draft');
  assert.ok(!fs.existsSync(path.join(dir, '.team', 'engagements', id, 'BRIEF.md')));
  assert.ok(!fs.existsSync(latest));

  assert.equal(exec('lease-release', '--owner', 'worker').status, 0);
  assert.equal(exec('engage', 'out', '--id', id).status, 0);
  assert.equal(exec('lease-release', '--owner', owner).status, 0);
  assert.equal(exec('engage', 'start', '--id', id).status, 3);
  assert.equal(exec('engage', 'out', '--id', id, '--live').status, 3);
  assert.ok(!fs.existsSync(latest));

  assert.equal(exec('lease-acquire', '--owner', owner, '--paths', file).status, 0);
  const handoffDir = path.dirname(latest);
  fs.writeFileSync(handoffDir, 'block the IPC directory');
  assert.equal(exec('engage', 'out', '--id', id, '--live').status, 2);
  assert.equal(JSON.parse(exec('status', '--json').stdout).engagements[0].state, 'out');
  fs.unlinkSync(handoffDir);
  const published = exec('engage', 'out', '--id', id, '--live');
  assert.equal(published.status, 0, published.stderr + published.stdout);
  assert.ok(JSON.parse(published.stdout).engage.handoffFile);
  assert.ok(fs.existsSync(latest));
  assert.equal(exec('engage', 'start', '--id', id).status, 0);
});

test('(a) worker attention stays off the sponsor queue; over-line decide flushes', () => {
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
  const card = JSON.parse(rep.stdout);
  assert.equal(card.sponsorInterrupt, false);
  assert.equal(card.writeback.gap, '选 A 还是 B？');

  const quiet = run(dir, ['ticket', 'ask-sponsor', '--peek', '--json']);
  assert.equal(quiet.status, 0, quiet.stderr + quiet.stdout);
  assert.equal(JSON.parse(quiet.stdout).count, 0);

  const line = run(dir, [
    'decide',
    'request',
    '--kind',
    'goal-conflict',
    '--summary',
    '选 A 还是 B？',
  ]);
  assert.equal(line.status, 0, line.stderr + line.stdout);
  assert.equal(JSON.parse(line.stdout).escalated, true);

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
  // Worker --attention is a one-line gap, not a sponsor interrupt.
  assert.equal(j.personQueue.some((p) => p.ticketId === 'T-001'), false);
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

test('T-003: status distinguishes open/working/ready; note keeps stage; done closes', () => {
  const dir = fixture();
  const exec = (...args) => run(dir, args);
  assert.equal(exec('ticket', 'create', '--title', '待办卡', '--goal', 'x').status, 0);
  assert.equal(exec('ticket', 'create', '--title', '执行卡', '--goal', 'x').status, 0);
  assert.equal(exec('ticket', 'create', '--title', '待验收卡', '--goal', 'x').status, 0);
  assert.equal(exec('ticket', 'assign', '--id', 'T-002', '--worker', 'w1').status, 0);
  assert.equal(exec('ticket', 'report', '--id', 'T-002', '--kind', 'progress', '--summary', '干活中').status, 0);
  assert.equal(exec('ticket', 'report', '--id', 'T-003', '--kind', 'ready', '--summary', '完工待验收').status, 0);

  const snap = JSON.parse(exec('status', '--json').stdout);
  assert.equal(snap.ticketSummary.total, 3);
  assert.equal(snap.ticketSummary.counts.open, 1);
  assert.equal(snap.ticketSummary.counts.working, 1);
  assert.equal(snap.ticketSummary.counts.ready, 1);
  assert.deepEqual(snap.ticketSummary.ids.ready, ['T-003']);
  assert.equal(snap.ticketSummary.labels.ready, '待验收');
  const ticketItems = snap.personQueue.filter((p) => p.source === 'ticket');
  assert.equal(ticketItems.length, 0);

  const human = exec('status').stdout;
  assert.match(human, /Tickets: 待办 1 · 执行中 1 · 待验收 1 \(共 3\)/);
  assert.match(human, /待验收: T-003/);

  // note: append-only addendum must not clobber the stage (Router disclosure case)
  assert.equal(exec('ticket', 'report', '--id', 'T-003', '--kind', 'note', '--summary', 'Router 披露').status, 0);
  const afterNote = JSON.parse(exec('status', '--json').stdout);
  assert.deepEqual(afterNote.ticketSummary.ids.ready, ['T-003']);
  assert.deepEqual(afterNote.ticketSummary.ids.working, ['T-002']);

  // done: sponsor verdict closes the ticket and leaves personQueue
  assert.equal(exec('ticket', 'report', '--id', 'T-003', '--kind', 'done', '--summary', '赞助人通过').status, 0);
  const afterDone = JSON.parse(exec('status', '--json').stdout);
  assert.equal(afterDone.ticketSummary.counts.done, 1);
  assert.equal(afterDone.ticketSummary.counts.ready, 0);
  assert.equal(afterDone.personQueue.filter((p) => p.source === 'ticket').length, 0);

  const humanAfterDone = exec('status').stdout;
  assert.match(humanAfterDone, /Tickets: 待办 1 · 执行中 1 · 完成 1 \(共 3\)/);
  assert.doesNotMatch(humanAfterDone, /待验收/);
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
