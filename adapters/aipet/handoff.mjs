#!/usr/bin/env node
/**
 * ai-pet handoff bridge.
 * Does NOT import ai-pet product modules (bridge-only).
 *
 * Live IPC = same contract ai-pet/src/main/handoff.js already consumes:
 *   1. Write HANDOFF-*.md (optionally under ~/.handoff/cache)
 *   2. Append absolute path to ~/.handoff/latest.txt
 * Pet UI reads handoff.latest() → transfer picker / takeover prompt.
 *
 * Usage:
 *   node adapters/aipet/handoff.mjs out --brief <path> --host <tool> --id E-001 [--dry-run|--live]
 *   node adapters/aipet/handoff.mjs in  --id E-001 [--dry-run|--live]
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

const LATEST = path.join(os.homedir(), '.handoff', 'latest.txt');
const CACHE = path.join(os.homedir(), '.handoff', 'cache');

function argVal(args, flag) {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : '';
}

function isLive(args) {
  if (args.includes('--dry-run')) return false;
  return args.includes('--live');
}

function petProcessHint() {
  if (process.platform !== 'win32') return { checked: false, running: null };
  const r = spawnSync(
    'powershell',
    ['-NoProfile', '-Command', "Get-Process -Name 'ai-pet','AI Pet','electron' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty ProcessName"],
    { encoding: 'utf8', windowsHide: true },
  );
  const name = (r.stdout || '').trim();
  return { checked: true, running: !!name, processName: name || null };
}

function ensureHandoffDirs() {
  fs.mkdirSync(path.dirname(LATEST), { recursive: true });
  fs.mkdirSync(CACHE, { recursive: true });
}

function sanitize(name) {
  return String(name || 'engage')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .slice(0, 60);
}

/** Build HANDOFF md compatible with ai-pet goalOf / workspaceOf */
function writeLiveHandoff({ briefPath, id, host, repoRoot }) {
  ensureHandoffDirs();
  const brief = fs.readFileSync(briefPath, 'utf8');
  const title = sanitize(id || path.basename(path.dirname(briefPath)));
  const root = repoRoot && path.isAbsolute(repoRoot) ? repoRoot : null;
  const marker = root ? `<!-- ai-pet-project:${JSON.stringify({ root })} -->\n` : '';
  const body = [
    `# HANDOFF — ${title}`,
    marker.trimEnd(),
    '',
    `> project-team-pm engage handoff · host=${host} · id=${id}`,
    '',
    brief,
    '',
    '## 回传',
    '完成后通知发包方执行：`team engage deliver` → `team engage in`',
    '',
  ]
    .filter((line, i, arr) => !(line === '' && arr[i - 1] === ''))
    .join('\n');

  const target = path.join(CACHE, `HANDOFF-${title}.md`);
  fs.writeFileSync(target, body.replace(/\n{3,}/g, '\n\n'), 'utf8');
  fs.appendFileSync(LATEST, `${target}\n`, 'utf8');
  return { handoffFile: target, latestPath: LATEST };
}

function writeLiveReturn({ id }) {
  ensureHandoffDirs();
  const target = path.join(CACHE, `HANDOFF-RETURN-${sanitize(id)}.md`);
  const body = [
    `# HANDOFF — return ${id}`,
    '',
    `> project-team-pm engage return · id=${id}`,
    '',
    '外包切片已回传。发包方请执行：',
    '',
    '```',
    `team engage deliver --id ${id}`,
    `team engage in --id ${id}`,
    '```',
    '',
  ].join('\n');
  fs.writeFileSync(target, body, 'utf8');
  fs.appendFileSync(LATEST, `${target}\n`, 'utf8');
  return { handoffFile: target, latestPath: LATEST };
}

function guessRepoFromBrief(briefPath) {
  // .../repo/.team/engagements/E-001/BRIEF.md → repo
  const abs = path.resolve(briefPath);
  const parts = abs.split(path.sep);
  const idx = parts.lastIndexOf('.team');
  if (idx > 0) return parts.slice(0, idx).join(path.sep);
  return null;
}

function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const live = isLive(args);
  const dry = !live;

  if (cmd === 'out') {
    const brief = argVal(args, '--brief');
    const host = argVal(args, '--host') || 'generic';
    const id = argVal(args, '--id') || '';
    if (!brief || !fs.existsSync(brief)) {
      console.error('missing --brief path');
      process.exit(2);
    }
    const repoRoot = argVal(args, '--repo') || guessRepoFromBrief(brief);
    const pet = petProcessHint();
    let liveResult = null;
    if (live) {
      liveResult = writeLiveHandoff({ briefPath: brief, id, host, repoRoot });
    }
    const payload = {
      action: 'handoff.out',
      dryRun: dry,
      live: live,
      engageId: id,
      host,
      briefPath: path.resolve(brief),
      handoffVia: 'ai-pet',
      ipc: live
        ? {
            kind: 'handoff.latest.txt',
            ...liveResult,
            note: 'Wrote HANDOFF + appended ~/.handoff/latest.txt (ai-pet handoff.latest contract)',
          }
        : null,
      pet,
      note: dry
        ? 'DRY-RUN: would pass brief to ai-pet via ~/.handoff/latest.txt'
        : 'LIVE: file IPC committed; open transfer in pet if running',
    };
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  if (cmd === 'in') {
    const id = argVal(args, '--id');
    const pet = petProcessHint();
    let liveResult = null;
    if (live) {
      liveResult = writeLiveReturn({ id });
    }
    const payload = {
      action: 'handoff.in',
      dryRun: dry,
      live: live,
      engageId: id,
      handoffVia: 'ai-pet',
      ipc: live
        ? {
            kind: 'handoff.latest.txt',
            ...liveResult,
            note: 'Return marker appended to ~/.handoff/latest.txt',
          }
        : null,
      pet,
      note: dry
        ? 'DRY-RUN: would notify via latest.txt for team engage deliver/in'
        : 'LIVE: return marker written; run team engage deliver/in on sponsor side',
    };
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  console.log(`ai-pet handoff
  out --brief <BRIEF.md> --host <tool> --id E-xxx [--dry-run|--live]
  in  --id E-xxx [--dry-run|--live]
Progress shell must only read: team status --json
Live IPC: ~/.handoff/latest.txt (same as ai-pet/src/main/handoff.js)
`);
  process.exitCode = cmd ? 1 : 0;
}

main();
