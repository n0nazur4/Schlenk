#!/usr/bin/env node
/**
 * Convenience entry: always runs the canonical CLI under skill/scripts.
 * Host projects after `init` use `.team/tools/team.mjs` (copied at init time).
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, '..', 'skill', 'scripts', 'team.mjs');
const r = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
  stdio: 'inherit',
  windowsHide: true,
});
process.exit(r.status ?? 1);
