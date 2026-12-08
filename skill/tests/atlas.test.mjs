/**
 * Schlenk Atlas (`.team/atlas.jsonl`) Verification Suite:
 * 1. Zero-token static scanner (`R` imports, `A` exports), CRLF/LF blob invariance vs `git hash-object`, and deleted-file pruning.
 * 2. Dispatch `codeContext` slicing: `scope`, forward `dependency`, reverse `dependent` carrying `S` invariants, live `stale: true`, and fallback to `aoci.txt`.
 * 3. End-to-end centralized `.flasks` worktree dispatch -> worker `ticket report --atlas` -> `slk distill` syncing post-merge `semanticBlob`,
 *    emitting `atlas.invariantAlerts` to Router without interrupting `ask-sponsor.json`.
 * 4. Main Admin self-resolution via `slk atlas set` restoring `freshSemantic`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  atlasStatus,
  computeBlobHash,
  loadAtlasEntries,
  parseAtlasNotes,
  readAtlasCodeContext,
  scanAtlas,
} from '../../src/atlas.mjs';
import { resolveFlasksRoot } from '../../src/flasks.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const slkCli = path.join(root, 'bin', 'schlenk.mjs');

function git(cwd, args) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return r.stdout.trim();
}

function runSlk(cwd, args, env = {}) {
  return spawnSync(process.execPath, [slkCli, ...args], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, TEAM_OPEN_DRY: '1', ...env },
  });
}

function initGitRepo(dir) {
  git(dir, ['init', '-b', 'main', '-q']);
  git(dir, ['config', 'user.email', 'test@schlenk.local']);
  git(dir, ['config', 'user.name', 'Test']);
}

test('Schlenk Atlas: static R/A extraction, CRLF/LF git blob invariance & deleted-file pruning', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'schlenk-atlas-scan-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.team'), { recursive: true });

  const coreLf = "export function computeGain(kp) {\n  return kp * 2;\n}\nexport const SCALE = 2;\n";
  const coreCrlf = coreLf.replace(/\n/g, '\r\n');
  fs.writeFileSync(path.join(dir, 'src', 'core.mjs'), coreCrlf, 'utf8');
  fs.writeFileSync(
    path.join(dir, 'src', 'app.mjs'),
    "// import './fake.mjs'\nimport { computeGain, SCALE } from './core.mjs';\nexport { computeGain };\nexport default function main() { return computeGain(SCALE); }\n",
    'utf8',
  );
  fs.writeFileSync(path.join(dir, 'src', 'obsolete.mjs'), 'export const old = 1;\n', 'utf8');

  // Verify CRLF blob hash matches LF git hash-object bit-for-bit
  const lfTmp = path.join(dir, 'src', 'core.lf.tmp');
  fs.writeFileSync(lfTmp, coreLf, 'utf8');
  initGitRepo(dir);
  const gitHash = git(dir, ['hash-object', 'src/core.lf.tmp']);
  fs.rmSync(lfTmp);
  git(dir, ['add', 'src/core.mjs', 'src/app.mjs', 'src/obsolete.mjs']);
  git(dir, ['commit', '-q', '-m', 'init']);

  assert.equal(computeBlobHash(dir, 'src/core.mjs'), gitHash);

  const td = path.join(dir, '.team');
  const first = scanAtlas(dir, td);
  assert.equal(first.ok, true);
  assert.equal(first.total, 3);
  assert.equal(first.skeletonOnly, 3);

  const entries = loadAtlasEntries(path.join(td, 'atlas.jsonl'));
  const appEntry = entries.get('src/app.mjs');
  assert.deepEqual(appEntry.R, ['src/core.mjs']);
  assert.deepEqual(appEntry.A, ['main', 'computeGain']);
  assert.deepEqual(entries.get('src/core.mjs').A, ['computeGain', 'SCALE']);

  // Remove obsolete file and re-scan -> pruned cleanly
  git(dir, ['rm', '-q', 'src/obsolete.mjs']);
  git(dir, ['commit', '-q', '-m', 'remove obsolete']);
  const second = scanAtlas(dir, td);
  assert.equal(second.total, 2);
  assert.equal(second.removed, 1);
  assert.equal(loadAtlasEntries(path.join(td, 'atlas.jsonl')).has('src/obsolete.mjs'), false);
});

test('Schlenk Atlas: codeContext injects forward dependency, reverse dependent invariants, live stale & aoci fallback', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'schlenk-atlas-ctx-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.team'), { recursive: true });
  const td = path.join(dir, '.team');

  fs.writeFileSync(path.join(dir, 'src', 'base.mjs'), 'export const VER = 1;\n');
  fs.writeFileSync(path.join(dir, 'src', 'core.mjs'), "import { VER } from './base.mjs';\nexport function run() { return VER; }\n");
  fs.writeFileSync(path.join(dir, 'src', 'consumer.mjs'), "import { run } from './core.mjs';\nexport function entry() { return run(); }\n");
  fs.writeFileSync(path.join(dir, 'aoci.txt'), '#AOCI-ROOT-MANIFEST: 1\n#Format-Version: cognition-volumes/v1\n#Volume: id=code kind=code path=aoci.code.txt format=object-fras-v2 depends=- state=enabled\n');
  fs.writeFileSync(path.join(dir, 'aoci.code.txt'), '#AOCI-CODE-VOLUME: 1\n===/<repository>/===\nsrc/core.mjs[RR5S]: F:AOCI旧摘要 | R:- | A:- | S:-\n');

  // Without atlas.jsonl, readAtlasCodeContext returns null (fallback to aoci.txt works)
  assert.equal(readAtlasCodeContext(dir, td, ['src/core.mjs'], null), null);

  scanAtlas(dir, td);
  // Set invariant S on downstream consumer.mjs
  const setConsumer = runSlk(dir, ['atlas', 'set', '--path', 'src/consumer.mjs', '--f', 'CLI 消费入口', '--s', 'run() 必须返回有限数值']);
  assert.equal(setConsumer.status, 0, setConsumer.stderr || setConsumer.stdout);

  // Edit core.mjs without refreshing semantics -> stale: true on core.mjs, dependent consumer.mjs still surfaced!
  fs.writeFileSync(path.join(dir, 'src', 'core.mjs'), "import { VER } from './base.mjs';\nexport function run() { return VER + 1; }\n");
  const ctx = readAtlasCodeContext(dir, td, ['src/core.mjs'], null);
  assert.ok(ctx);
  assert.equal(ctx.source, '.team/atlas.jsonl');
  assert.equal(ctx.staleCount, 1);

  const byPath = Object.fromEntries(ctx.files.map((f) => [f.path, f]));
  assert.equal(byPath['src/core.mjs'].relation, 'scope');
  assert.equal(byPath['src/core.mjs'].stale, true);
  assert.equal(byPath['src/core.mjs'].skeleton, true);
  assert.equal(byPath['src/base.mjs'].relation, 'dependency');
  assert.equal(byPath['src/consumer.mjs'].relation, 'dependent');
  assert.equal(byPath['src/consumer.mjs'].invariants, 'run() 必须返回有限数值');
});

test('Schlenk Atlas end-to-end: flask worktree dispatch -> report --atlas -> distill alerts & admin self-resolution', (t) => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'schlenk-atlas-e2e-'));
  const repo = path.join(workspace, 'Active', 'pid-atlas');
  const flasksDir = resolveFlasksRoot(repo);
  t.after(() => {
    fs.rmSync(flasksDir, { recursive: true, force: true });
    fs.rmSync(workspace, { recursive: true, force: true });
  });

  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src', 'core.mjs'), 'export function step(x) { return x; }\n');
  fs.writeFileSync(path.join(repo, 'src', 'loop.mjs'), "import { step } from './core.mjs';\nexport function tick() { return step(1); }\n");
  initGitRepo(repo);
  git(repo, ['add', 'src/core.mjs', 'src/loop.mjs']);
  git(repo, ['commit', '-q', '-m', 'init']);

  const env = { TEAM_OPEN_DRY: '1', TEAM_QUOTA_FILE: path.join(workspace, 'no-quota.json') };
  assert.equal(runSlk(repo, ['init']).status, 0);
  assert.equal(runSlk(repo, ['intake', '--goal', 'Atlas闭环测试', '--accept', '过门禁', '--verdict', 'do']).status, 0);
  assert.equal(runSlk(repo, ['atlas', 'scan']).status, 0);
  assert.equal(
    runSlk(repo, ['atlas', 'set', '--path', 'src/loop.mjs', '--f', '闭环控制主入口', '--s', 'step() 返回值不可为 NaN']).status,
    0,
  );

  // Plan module -> confirm -> dispatch -> read brief JSON from centralized flask flow
  assert.equal(runSlk(repo, ['modules', 'plan', '--id', 'm-core', '--title', '更新核心步进', '--deliverable', 'src/core.mjs']).status, 0);
  assert.equal(runSlk(repo, ['confirm']).status, 0);

  // Use TEAM_OPEN_DRY=0 with an inline fake headless host to create a real centralized flask worktree
  const td = path.join(repo, '.team');
  fs.writeFileSync(path.join(td, 'hosts.json'), JSON.stringify({
    hosts: {
      cursor: {
        tags: ['code'],
        headless: [process.execPath, '-e', 'process.exit(0)'],
      },
    },
  }));
  const disp = runSlk(repo, ['modules', 'dispatch', '--host', 'cursor', '--mode', 'headless'], {
    ...env,
    TEAM_OPEN_DRY: '0',
  });
  assert.equal(disp.status, 0, disp.stderr || disp.stdout);
  const dispOut = JSON.parse(disp.stdout);
  const ticketId = dispOut.dispatched[0].ticketId;
  const brief = JSON.parse(fs.readFileSync(dispOut.dispatched[0].briefFile, 'utf8'));
  const flaskCwd = brief.workspace.cwd;
  assert.match(flaskCwd, /\.flasks[\\/]/);
  assert.ok(brief.report.flags.includes('--atlas'));
  // Downstream loop.mjs invariant was surfaced into worker codeContext via readAtlasCodeContext(flaskCwd, td, ...)
  assert.ok(brief.codeContext.files.some((f) => f.path === 'src/loop.mjs' && f.relation === 'dependent'));

  // Worker edits src/core.mjs inside flask worktree, commits, and reports with --atlas
  fs.writeFileSync(path.join(flaskCwd, 'src', 'core.mjs'), 'export function step(x) { return Number(x) || 0; }\nexport const SAFE = true;\n');
  git(flaskCwd, ['add', 'src/core.mjs']);
  git(flaskCwd, ['commit', '-q', '-m', `${ticketId}: guard NaN in step`]);

  const rep = runSlk(repo, [
    'ticket', 'report',
    '--id', ticketId,
    '--kind', 'ready',
    '--conclusion', 'step 增加数值兜底',
    '--deliverable', 'src/core.mjs',
    '--atlas', 'src/core.mjs::步进核心数值计算::入参异常时必须回退有限数值',
  ]);
  assert.equal(rep.status, 0, rep.stderr || rep.stdout);

  // Manager accepts and distills into main
  assert.equal(runSlk(repo, ['decide', 'accept', '--module', 'm-core', '--met', '过门禁', '--conclusion', '通过']).status, 0);
  const distill = runSlk(repo, ['distill', '--module', 'm-core', '--gate', 'node -e "process.exit(0)"', '--message', 'land core'], env);
  assert.equal(distill.status, 0, distill.stderr || distill.stdout);
  const landed = JSON.parse(distill.stdout);
  assert.equal(landed.merged, true);
  assert.equal(landed.atlas.synced, true);
  assert.equal(landed.atlas.appliedNotes, 1);
  assert.equal(landed.atlas.invariantAlerts.length, 1);
  assert.equal(landed.atlas.invariantAlerts[0].dependent, 'src/loop.mjs');
  assert.equal(landed.atlas.invariantAlerts[0].touched, 'src/core.mjs');
  assert.match(landed.atlas.routerHint, /主管理员/);

  // Non-blocking: Sponsor approval queue must NOT be interrupted
  const sponsorAsk = JSON.parse(fs.readFileSync(path.join(td, 'ask-sponsor.json'), 'utf8'));
  assert.equal((sponsorAsk.pending || []).length, 0, 'Atlas invariant alerts never interrupt sponsor');

  // Verify post-merge semanticBlob for src/core.mjs matches main disk blob -> freshSemantic === 2
  const st1 = atlasStatus(repo, td);
  assert.equal(st1.freshSemantic, 2);
  assert.equal(st1.staleSemantic, 0);

  // Simulate main admin manually fixing semantic drift after editing loop.mjs
  fs.writeFileSync(path.join(repo, 'src', 'loop.mjs'), "import { step } from './core.mjs';\nexport function tick() { return step(2); }\n");
  assert.equal(atlasStatus(repo, td).staleSemantic, 1);
  const adminFix = runSlk(repo, ['atlas', 'set', '--path', 'src/loop.mjs', '--f', '闭环控制主入口(已调步长)']);
  assert.equal(adminFix.status, 0, adminFix.stderr || adminFix.stdout);
  assert.equal(atlasStatus(repo, td).staleSemantic, 0);
  assert.equal(atlasStatus(repo, td).freshSemantic, 2);
});

test('Schlenk Atlas: parseAtlasNotes supports shorthand, JSON and @file cleanly', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'schlenk-atlas-notes-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'notes.json'), JSON.stringify([{ path: 'src/c.mjs', F: '来自文件', S: '不变量C' }]));

  const parsed = parseAtlasNotes([
    'src/a.mjs::职责A::不变量A',
    '{"path":"src/b.mjs","F":"职责B"}',
    '@notes.json',
    '../escape.mjs::非法::越界',
  ], { baseDir: dir });

  assert.deepEqual(parsed, [
    { path: 'src/a.mjs', F: '职责A', S: '不变量A' },
    { path: 'src/b.mjs', F: '职责B', S: '' },
    { path: 'src/c.mjs', F: '来自文件', S: '不变量C' },
  ]);
});
