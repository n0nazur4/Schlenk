#!/usr/bin/env node
/**
 * Offline, host-isolated test runner for `npm test`.
 * Keeps real AI CLIs, quota snapshots, and the real user home out of the suite,
 * while still covering skill/tests and services.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isolatedHome = fs.mkdtempSync(path.join(os.tmpdir(), 'schlenk-test-home-'));
const stubBin = path.join(isolatedHome, 'host-cli-stubs');
const hostLog = path.join(isolatedHome, 'blocked-host-cli.log');
const quotaFile = path.join(isolatedHome, 'quota.json');
const HOST_CLIS = ['codex', 'cursor-agent', 'cursor', 'zcode', 'dsh', 'claude', 'gemini', 'agy'];

function listTests(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith('.test.mjs'))
    .map((name) => path.join(dir, name))
    .sort();
}

function writeHostStubs() {
  fs.mkdirSync(stubBin, { recursive: true });
  const unix = process.platform !== 'win32';
  for (const name of HOST_CLIS) {
    if (unix) {
      const file = path.join(stubBin, name);
      fs.writeFileSync(file, [
        '#!/bin/sh',
        `printf '%s %s\\n' "$(basename "$0")" "$*" >> "$SCHLENK_HOST_CLI_LOG"`,
        'exit 127',
        '',
      ].join('\n'), { mode: 0o755 });
    } else {
      const file = path.join(stubBin, `${name}.cmd`);
      fs.writeFileSync(file, [
        '@echo off',
        'echo %~n0 %*>>"%SCHLENK_HOST_CLI_LOG%"',
        'exit /b 127',
        '',
      ].join('\r\n'));
    }
  }
}

writeHostStubs();
fs.writeFileSync(quotaFile, JSON.stringify({ snapshots: {} }) + '\n', 'utf8');
fs.writeFileSync(hostLog, '', 'utf8');

const tests = [
  ...listTests(path.join(root, 'skill', 'tests')),
  ...listTests(path.join(root, 'services')),
];
if (!tests.length) {
  console.error('test-isolated: no *.test.mjs files found');
  process.exit(1);
}

const env = {
  ...process.env,
  HOME: isolatedHome,
  USERPROFILE: isolatedHome,
  APPDATA: path.join(isolatedHome, 'AppData', 'Roaming'),
  LOCALAPPDATA: path.join(isolatedHome, 'AppData', 'Local'),
  TEAM_OPEN_DRY: '1',
  TEAM_QUOTA_FILE: quotaFile,
  SCHLENK_HOST_CLI_LOG: hostLog,
  PATH: `${stubBin}${path.delimiter}${process.env.PATH || ''}`,
  npm_config_offline: 'true',
  CI: '1',
};
fs.mkdirSync(env.APPDATA, { recursive: true });
fs.mkdirSync(env.LOCALAPPDATA, { recursive: true });

let status = 1;
try {
  const result = spawnSync(process.execPath, ['--test', ...tests], {
    cwd: root,
    env,
    stdio: 'inherit',
    windowsHide: true,
  });
  if (result.error) throw result.error;
  status = result.status ?? 1;
  const attempted = fs.readFileSync(hostLog, 'utf8').trim();
  if (attempted) {
    console.error('test-isolated: real host CLI was invoked:\n' + attempted);
    status = status || 1;
  }
} finally {
  fs.rmSync(isolatedHome, { recursive: true, force: true, maxRetries: 10 });
}
process.exit(status);
