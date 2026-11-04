#!/usr/bin/env node
/**
 * Append host adapter block into a product repo's AGENTS.md / CLAUDE.md.
 * Does not overwrite existing project-team managed blocks.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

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
  cursor: { file: 'AGENTS.md', snippet: 'cursor/AGENTS.snippet.md' },
  codex: { file: 'AGENTS.md', snippet: 'codex/AGENTS.snippet.md' },
  'claude-code': { file: 'CLAUDE.md', snippet: 'claude-code/CLAUDE.snippet.md' },
  zcode: { file: 'AGENTS.md', snippet: 'zcode/AGENTS.snippet.md' },
  dsh: { file: 'AGENTS.md', snippet: 'dsh/AGENTS.snippet.md' },
  generic: { file: 'AGENTS.md', snippet: 'generic/AGENTS.snippet.md' },
};

const opts = parseArgs(process.argv.slice(2));
const host = opts.host || opts._[0];
const repo = path.resolve(opts.repo || opts._[1] || process.cwd());
if (!host || !HOSTS[host]) {
  console.error(`Usage: node adapters/_install.mjs --host <${Object.keys(HOSTS).join('|')}> --repo <path>`);
  process.exit(2);
}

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
