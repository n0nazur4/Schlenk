#!/usr/bin/env node
/**
 * Install host adapter block and/or skill package.
 *
 *   node adapters/_install.mjs --host <host> --repo <product-repo>
 *   node adapters/_install.mjs --host <host> --skill          # deploy skill into host skills dir
 *   node adapters/_install.mjs --host <host> --repo <r> --skill
 *
 * Hosts: generic | cursor | codex | claude-code | zcode | dsh
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pmRoot = path.resolve(here, '..');
const skillSrc = path.join(pmRoot, 'skill');

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const n = argv[i + 1];
      if (!n || n.startsWith('--')) out[k] = true;
      else { out[k] = n; i++; }
    } else out._.push(a);
  }
  return out;
}

const HOSTS = {
  generic: {
    file: 'AGENTS.md',
    snippet: 'generic/AGENTS.snippet.md',
    skillsDir: null,
  },
  cursor: {
    file: 'AGENTS.md',
    snippet: 'cursor/AGENTS.snippet.md',
    skillsDir: () => path.join(os.homedir(), '.cursor', 'skills'),
  },
  codex: {
    file: 'AGENTS.md',
    snippet: 'codex/AGENTS.snippet.md',
    skillsDir: () => path.join(os.homedir(), '.codex', 'skills'),
  },
  'claude-code': {
    file: 'CLAUDE.md',
    snippet: 'claude-code/CLAUDE.snippet.md',
    skillsDir: () => path.join(os.homedir(), '.claude', 'skills'),
  },
  zcode: {
    file: 'AGENTS.md',
    snippet: 'zcode/AGENTS.snippet.md',
    skillsDir: () => path.join(os.homedir(), '.zcode', 'skills'),
  },
  dsh: {
    file: 'AGENTS.md',
    snippet: 'dsh/AGENTS.snippet.md',
    skillsDir: () => path.join(os.homedir(), '.dsh', 'skills'),
  },
};

function writeSnippet(host, repo) {
  const conf = HOSTS[host];
  const snippetPath = path.join(here, conf.snippet);
  const target = path.join(repo, conf.file);
  const marker = `<!-- project-team-pm:${host}:begin -->`;
  const endMarker = `<!-- project-team-pm:${host}:end -->`;
  let snippet = fs.readFileSync(snippetPath, 'utf8');
  snippet = `${marker}\n${snippet.trim()}\n${endMarker}\n`;
  let existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
  if (existing.includes(marker)) {
    existing = existing.replace(new RegExp(`${marker}[\\s\\S]*?${endMarker}\\n?`), snippet);
  } else {
    existing = existing.trimEnd() + (existing ? '\n\n' : '') + snippet;
  }
  fs.writeFileSync(target, existing, 'utf8');
  console.log(`[adapters] wrote ${host} block → ${target}`);
}

function deploySkill(host) {
  const conf = HOSTS[host];
  if (!conf.skillsDir) {
    console.log(`[adapters] ${host}: no global skills dir (CLI-only); skip --skill`);
    return null;
  }
  const root = conf.skillsDir();
  fs.mkdirSync(root, { recursive: true });
  const dest = path.join(root, 'project-team');
  if (fs.existsSync(dest)) {
    try {
      const st = fs.lstatSync(dest);
      if (st.isSymbolicLink() || (process.platform === 'win32' && st.isDirectory())) {
        // replace junction/symlink
        if (process.platform === 'win32') {
          spawnSync('cmd', ['/c', 'rmdir', dest], { stdio: 'inherit', windowsHide: true });
        } else {
          fs.unlinkSync(dest);
        }
      } else {
        fs.rmSync(dest, { recursive: true, force: true });
      }
    } catch (e) {
      console.warn(`[adapters] could not remove old skill at ${dest}: ${e.message}`);
    }
  }
  if (process.platform === 'win32') {
    const r = spawnSync('cmd', ['/c', 'mklink', '/J', dest, skillSrc], { encoding: 'utf8', windowsHide: true });
    if (r.status !== 0) {
      console.error(r.stdout || '');
      console.error(r.stderr || '');
      throw new Error(`mklink failed for ${dest}`);
    }
  } else {
    fs.symlinkSync(skillSrc, dest, 'dir');
  }
  console.log(`[adapters] skill junction ${dest} → ${skillSrc}`);
  return dest;
}

const opts = parseArgs(process.argv.slice(2));
const host = opts.host || opts._[0];
if (!host || !HOSTS[host]) {
  console.error(`Usage: node adapters/_install.mjs --host <${Object.keys(HOSTS).join('|')}> [--repo <path>] [--skill]`);
  process.exit(2);
}
const wantSkill = opts.skill === true;
const wantRepo = opts.repo || opts._[1];
if (!wantSkill && !wantRepo) {
  console.error('Provide --repo <product> and/or --skill');
  process.exit(2);
}
if (wantRepo) writeSnippet(host, path.resolve(wantRepo));
if (wantSkill) deploySkill(host);