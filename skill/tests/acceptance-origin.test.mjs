import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../../bin/team.mjs', import.meta.url));
const managerA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const managerB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const worker = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'team-accept-origin-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const home = path.join(tmp, 'home');
  fs.mkdirSync(home);
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    TEAM_OPEN_DRY: '1',
    TEAM_SPONSOR_HANDOFF: '1',
    npm_lifecycle_event: '',
  };
  function run(repo, args, sessionId = '', expected = 0) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: repo,
      env: { ...env, CODEX_THREAD_ID: sessionId },
      encoding: 'utf8',
    });
    assert.equal(result.status, expected, result.stderr || result.stdout);
    return result.stdout;
  }
  function repo(name) {
    const root = path.join(tmp, name);
    fs.mkdirSync(path.join(root, '.git'), { recursive: true });
    run(root, ['init']);
    return fs.realpathSync(root);
  }
  function notices(root, kind) {
    const dir = path.join(root, '.team', 'handoff');
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((name) => name.startsWith(`SPONSOR-${kind}-`)).map((name) => {
      const body = fs.readFileSync(path.join(dir, name), 'utf8');
      return JSON.parse(body.match(/<!-- ai-pet-handoff:(.*) -->/)[1]);
    });
  }
  return { run, repo, notices, home };
}

test('only Router commands assign origins, including independent projects with the same ticket id', (t) => {
  const { run, repo, notices, home } = fixture(t);
  const alpha = repo('Alpha');
  const beta = repo('Beta');
  for (const [root, manager] of [[alpha, managerA], [beta, managerB]]) {
    run(root, ['intake', '--goal', '验收'], manager);
    run(root, ['decide', 'feasibility', '--verdict', 'do'], manager);
    run(root, ['modules', 'plan', '--title', '共同工单'], manager);
    run(root, ['confirm'], manager);
    const assigned = JSON.parse(run(root, ['modules', 'dispatch', '--no-spawn'], manager));
    const ticketId = assigned.dispatched[0].ticketId;
    assert.equal(ticketId, 'T-001');
    run(root, ['ticket', 'report', '--id', ticketId, '--kind', 'ready', '--conclusion', '待审'], worker);
    run(root, ['status', '--json'], worker);
    run(root, ['status', '--json'], worker);
    const [meta] = notices(root, 'deliverable-ready');
    assert.deepEqual(meta, {
      host: 'sponsor', kind: 'deliverable-ready', repo: root, ticketId,
      managerTarget: { host: 'codex', sessionId: manager },
    });
    assert.equal(notices(root, 'deliverable-ready').length, 1);
  }
  const cache = path.join(home, '.handoff', 'cache');
  const cached = fs.readdirSync(cache).filter((name) => name.includes('deliverable-ready'));
  assert.equal(cached.length, 2, 'projects with equal sequence numbers use different files');
  assert.notDeepEqual(notices(alpha, 'deliverable-ready'), notices(beta, 'deliverable-ready'));
});

test('explicit per-ticket registration binds legacy and direct tickets while batches keep distinct origins', (t) => {
  const { run, repo, notices } = fixture(t);
  const root = repo('Alpha');
  const subdir = path.join(root, 'subdir');
  fs.mkdirSync(subdir);
  for (const title of ['Old A', 'Old B', 'Old C', 'No manager']) {
    const { id } = JSON.parse(run(root, ['ticket', 'create', '--title', title]));
    run(root, ['ticket', 'report', '--id', id, '--kind', 'ready', '--conclusion', '待审'], worker);
  }
  run(root, ['status', '--json'], worker);
  assert.equal(notices(root, 'deliverable-ready').length, 0);
  run(subdir, ['decide', 'manager', '--ticket', 'T-001'], managerA);
  run(root, ['decide', 'manager', '--ticket', 'T-002', '--session', managerA]);
  run(root, ['decide', 'manager', '--ticket', 'T-003'], managerB);
  run(root, ['decide', 'manager', '--ticket', 'T-004', '--session', 'invalid'], '', 1);
  run(root, ['status', '--json'], worker);
  const results = notices(root, 'deliverable-ready');
  assert.equal(results.length, 2);
  const batch = results.find((item) => item.managerTarget.sessionId === managerA);
  const single = results.find((item) => item.managerTarget.sessionId === managerB);
  assert.equal(batch.ticketId, undefined);
  assert.equal(single.ticketId, 'T-003');
  assert.ok(results.every((item) => item.repo === root));
});

test('historical review events work without a target and can be rebound once', (t) => {
  const { run, repo, notices } = fixture(t);
  const root = repo('Alpha');
  run(root, ['intake', '--goal', '历史验收']);
  run(root, ['decide', 'feasibility', '--verdict', 'do']);
  run(root, ['modules', 'plan', '--title', '历史工单']);
  run(root, ['confirm']);
  run(root, ['modules', 'dispatch', '--no-spawn']);
  run(root, ['ticket', 'report', '--id', 'T-001', '--kind', 'ready', '--conclusion', '待审'], worker);
  run(root, ['status', '--json'], worker);
  assert.equal(notices(root, 'deliverable-ready')[0].managerTarget, undefined);
  run(root, ['decide', 'manager', '--ticket', 'T-001'], managerA);
  run(root, ['status', '--json'], worker);
  run(root, ['status', '--json'], worker);
  const results = notices(root, 'deliverable-ready');
  assert.equal(results.length, 2);
  assert.equal(results.find((notice) => notice.managerTarget).managerTarget.sessionId, managerA);
});

test('an acceptance gap keeps the originating decision session across later report and status calls', (t) => {
  const { run, repo, notices } = fixture(t);
  const root = repo('Alpha');
  const { id } = JSON.parse(run(root, ['ticket', 'create', '--title', '待人工核对']));
  run(root, ['decide', 'manager', '--ticket', id], managerB);
  run(root, ['decide', 'accept', '--ticket', id, '--missing', '人工核对'], managerA);
  run(root, ['ticket', 'report', '--id', id, '--kind', 'progress', '--conclusion', '等待人工'], worker);
  run(root, ['status', '--json'], worker);
  const [notice] = notices(root, 'sponsor-gate');
  assert.equal(notice.ticketId, id);
  assert.deepEqual(notice.managerTarget, { host: 'codex', sessionId: managerA });
});
