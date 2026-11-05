import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

export class TeamError extends Error {
  constructor(code, message, exit = 2, hint = '') {
    super(message);
    this.code = code;
    this.exit = exit;
    this.hint = hint;
  }
}

export const nowIso = () => new Date().toISOString();

export function sleepSync(ms) {
  const arr = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(arr, 0, 0, ms);
}

export function normPath(p) {
  return String(p).replace(/\\/g, '/').replace(/^\.\//, '');
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export function atomicWrite(file, text) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.tmp-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}

export function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

export function writeJson(file, value) {
  atomicWrite(file, `${JSON.stringify(value, null, 2)}\n`);
}

export function readText(file, fallback = '') {
  try { return fs.readFileSync(file, 'utf8'); } catch { return fallback; }
}

export function splitList(v) {
  if (!v) return [];
  const s = String(v);
  const parts = s.includes('{') ? s.split(';') : s.split(/[;,]/);
  return parts.map((x) => x.trim()).filter(Boolean);
}

export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) { out[a.slice(2, eq)] = a.slice(eq + 1); continue; }
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) { out[key] = next; i += 1; }
      else out[key] = true;
    } else out._.push(a);
  }
  return out;
}

export function must(v, name) {
  if (v === undefined || v === true || v === '') throw new TeamError('MISSING_ARG', `缺少参数 --${name}`);
  return String(v);
}

export function jsonOut(obj) {
  console.log(JSON.stringify(obj, null, 2));
}

function strWidth(s) {
  return [...String(s)].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e80 ? 2 : 1), 0);
}

function pad(s, w) {
  const n = strWidth(s);
  return n >= w ? s : s + ' '.repeat(w - n);
}

export function table(headers, rows) {
  const widths = headers.map((h, i) => Math.max(strWidth(h), ...rows.map((r) => strWidth(r[i] ?? ''))));
  const line = (cells) => cells.map((c, i) => pad(c ?? '', widths[i])).join('  ');
  console.log(line(headers));
  console.log(widths.map((w) => '─'.repeat(w)).join('  '));
  rows.forEach((r) => console.log(line(r)));
}

export function tmpFile(tag) {
  return path.join(os.tmpdir(), `team-${process.pid}-${tag}-${crypto.randomBytes(4).toString('hex')}`);
}

export function runCapture(cmd, args, cwd) {
  const outFile = tmpFile('out');
  const errFile = tmpFile('err');
  const fo = fs.openSync(outFile, 'w');
  const fe = fs.openSync(errFile, 'w');
  let r;
  try {
    r = spawnSync(cmd, args, { cwd, stdio: ['ignore', fo, fe], windowsHide: true });
  } finally {
    fs.closeSync(fo); fs.closeSync(fe);
  }
  const stdout = readText(outFile);
  const stderr = readText(errFile);
  fs.rmSync(outFile, { force: true });
  fs.rmSync(errFile, { force: true });
  return { status: r.status, signal: r.signal, error: r.error, stdout, stderr };
}

/** Gate runner salvaged from v1 */
export function runShellToLog(command, cwd, logFile) {
  ensureDir(path.dirname(logFile));
  const fo = fs.openSync(logFile, 'w');
  const fe = fs.openSync(logFile, 'a');
  let r;
  try {
    r = spawnSync(command, { cwd, shell: true, stdio: ['ignore', fo, fe], windowsHide: true });
  } finally {
    fs.closeSync(fo); fs.closeSync(fe);
  }
  const text = readText(logFile);
  const tail = text.split('\n').slice(-40).join('\n');
  if (tail.trim()) console.log(`\n--- 门禁输出（尾部） ---\n${tail}\n--- 结束 ---`);
  return { status: r.status, signal: r.signal, error: r.error, logFile };
}

export function git(args, cwd, { allowFail = false } = {}) {
  const r = runCapture('git', args, cwd);
  if (r.status !== 0 && !allowFail) {
    throw new TeamError('GIT_FAILED', `git ${args.join(' ')} 失败: ${(r.stderr || r.stdout).trim()}`);
  }
  return r.status === 0 ? r.stdout.trim() : '';
}

// --- write-set overlap (salvaged from v1) ---

function expandBraces(glob) {
  const m = glob.match(/\{([^{}]+)\}/);
  if (!m) return [glob];
  return m[1].split(',').flatMap((alt) => expandBraces(glob.slice(0, m.index) + alt + glob.slice(m.index + m[0].length)));
}

function globToRegExp(glob) {
  const s = normPath(glob).toLowerCase();
  let re = '^';
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (c === '*') {
      if (s[i + 1] === '*') {
        i += 1;
        if (s[i + 1] === '/') { i += 1; re += '(?:.*/)?'; }
        else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if ('/\\^$.|+()[]{}'.includes(c)) re += `\\${c}`;
    else re += c;
  }
  return new RegExp(`${re}$`);
}

function literalPrefix(glob) {
  const s = normPath(glob).toLowerCase();
  const idx = s.search(/[*?{]/);
  const head = idx === -1 ? s : s.slice(0, idx);
  const slash = head.lastIndexOf('/');
  return slash === -1 ? '' : head.slice(0, slash + 1);
}

export function globMayOverlap(a, b) {
  for (const x of expandBraces(a)) {
    for (const y of expandBraces(b)) {
      const A = normPath(x).toLowerCase();
      const B = normPath(y).toLowerCase();
      if (A === B) return true;
      const aWild = /[*?]/.test(A);
      const bWild = /[*?]/.test(B);
      if (!aWild && !bWild) return false;
      if (!aWild && globToRegExp(B).test(A)) return true;
      if (!bWild && globToRegExp(A).test(B)) return true;
      const pa = literalPrefix(A);
      const pb = literalPrefix(B);
      if (pa && pb && !pa.startsWith(pb) && !pb.startsWith(pa)) continue;
      return true;
    }
  }
  return false;
}

export function setsOverlap(a, b) {
  for (const x of a || []) {
    for (const y of b || []) {
      if (globMayOverlap(x, y)) return true;
    }
  }
  return false;
}
