/**
 * Codex GPT ticket metadata contract for status/workers readers (Spectretta / ToolPerch).
 * Real Desktop rollouts expose child thread id + parent_thread_id; Schlenk must surface them.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { parseWorkerStreamLine } from '../../src/live-stream.mjs';
import { loadLedger } from '../../src/handoff-ledger.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = path.join(root, 'skill', 'scripts', 'team.mjs');

const CHILD = '01a2564f-68cb-7462-a8f8-09ae501c87ab';
const PARENT = '01a253aa-777a-7333-a77b-493998ac88ec';
const MODEL = 'gpt-6.2-sol';

function run(cwd, args, env = process.env) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd,
    env,
    encoding: 'utf8',
    windowsHide: true,
  });
}

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-codex-meta-'));
  fs.mkdirSync(path.join(dir, '.git'));
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });
  const env = { ...process.env, HOME: home, USERPROFILE: home, TEAM_OPEN_DRY: '1' };
  assert.equal(run(dir, ['init'], env).status, 0);
  assert.equal(run(dir, ['plan', 'codex meta'], env).status, 0);
  assert.equal(run(dir, ['confirm'], env).status, 0);
  assert.equal(run(dir, ['decide', 'set', '--codex-worker', MODEL], env).status, 0);
  return { dir, env };
}

function json(dir, args, env) {
  const r = run(dir, args, env);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return JSON.parse(r.stdout);
}

test('parseWorkerStreamLine reads Codex Desktop session_meta child/parent ids', () => {
  const line = JSON.stringify({
    type: 'session_meta',
    payload: {
      session_id: PARENT,
      id: CHILD,
      parent_thread_id: PARENT,
      model: MODEL,
    },
  });
  const parsed = parseWorkerStreamLine(line);
  assert.equal(parsed.sessionId, CHILD);
  assert.equal(parsed.parentSessionId, PARENT);
});

test('parseWorkerStreamLine keeps thread.started child id without inventing a parent', () => {
  const parsed = parseWorkerStreamLine(JSON.stringify({
    type: 'thread.started',
    thread_id: CHILD,
  }));
  assert.equal(parsed.sessionId, CHILD);
  assert.equal(parsed.parentSessionId, undefined);
});

test('status workers expose host/model/session/parent for Codex GPT tickets', () => {
  const { dir, env } = fixture();
  const dispatched = json(dir, [
    'ticket', 'dispatch',
    '--title', '实票 Codex GPT',
    '--goal', '记录 host/model/session/parent',
    '--session', '实票 Codex GPT',
    '--worker', 'w-codex-meta',
    '--host', 'codex',
    '--mode', 'manual',
  ], env);
  assert.equal(dispatched.host, 'codex');
  assert.equal(dispatched.model?.id || dispatched.codex?.model, MODEL);

  const brief = JSON.parse(fs.readFileSync(dispatched.worker.briefFile, 'utf8'));
  assert.equal(brief.assignment.host, 'codex');
  assert.equal(brief.assignment.model, MODEL);
  assert.equal(brief.assignment.sessionLabel, '实票 Codex GPT');

  json(dir, [
    'ticket', 'report',
    '--id', dispatched.ticket.id,
    '--kind', 'progress',
    '--conclusion', '已记录父子会话',
    '--session-id', CHILD,
    '--parent-session-id', PARENT,
  ], env);

  const ledger = loadLedger(path.join(dir, '.team'), dispatched.ticket.id);
  assert.equal(ledger.lastSessionId, CHILD);
  assert.equal(ledger.lastParentSessionId, PARENT);
  assert.equal(ledger.lastModel, MODEL);
  assert.equal(ledger.lastHost, 'codex');

  const status = json(dir, ['status', '--json'], env);
  const worker = status.workers.find((w) => w.ticketId === dispatched.ticket.id);
  assert.ok(worker);
  assert.equal(worker.host, 'codex');
  assert.equal(worker.model, MODEL);
  assert.equal(worker.sessionLabel, '实票 Codex GPT');
  assert.equal(worker.sessionId, CHILD);
  assert.equal(worker.parentSessionId, PARENT);
  assert.equal(worker.parentSession, PARENT);
  assert.equal(worker.workerId, 'w-codex-meta');
});
