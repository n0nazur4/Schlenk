#!/usr/bin/env node
import { spawnSync } from 'node:child_process';

const cli = process.argv[2];
if (!cli) {
  console.error('usage: smoke-check-status.mjs <team.mjs>');
  process.exit(2);
}
const r = spawnSync(process.execPath, [cli, 'status', '--json'], { encoding: 'utf8' });
if (r.status) {
  console.error(r.stderr || r.stdout);
  process.exit(r.status ?? 1);
}
const j = JSON.parse(r.stdout);
if (j.schemaVersion !== 1) throw new Error('bad schemaVersion');
const n = j.org.find((x) => x.id === 'ex-readme');
if (!n || n.state !== 'done') throw new Error(`ex-readme not done: ${n?.state}`);
console.log('SMOKE OK');
