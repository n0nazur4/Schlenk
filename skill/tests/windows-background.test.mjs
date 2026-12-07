import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';

const launcher = new URL('../../src/host-launch.mjs', import.meta.url).href;

test('Windows launches silent workers and passes titles and prompts after dispatch exits', {
  skip: process.platform !== 'win32',
  timeout: 30_000,
}, async (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'pm quiet 工作树 & '));
  t.after(() => fs.promises.rm(cwd, { recursive: true, force: true, maxRetries: 10 }));
  const td = path.join(cwd, '.team');
  const release = path.join(cwd, 'dispatch-exited');
  const worker = path.join(cwd, 'synthetic worker.mjs');
  const shim = path.join(cwd, 'synthetic-shim.cmd');
  const claudeShim = path.join(cwd, 'claude.cmd');
  const probe = path.join(cwd, 'console-probe.cs');
  const options = {
    td, host: 'codex', ticketId: 'T-001', promptFile: path.join(td, '指示.md'), teamCli: 'team.mjs',
    sessionLabel: '--中文 标题 "原样" & (raw) ! %PATH% \\',
  };
  const special = ['approval_policy="never"', '文档 & more (raw) !', 'literal %PATH%', '', 'tail\\'];
  fs.writeFileSync(path.join(cwd, 'synthetic-shim'), '#!/bin/sh\n');
  fs.writeFileSync(shim, '@echo off\r\n"' + process.execPath + '" "%~dp0synthetic worker.mjs" %*\r\n');
  fs.copyFileSync(shim, claudeShim);
  fs.writeFileSync(probe, [
    'using System;',
    'using System.Runtime.InteropServices;',
    'public class ConsoleProbe {',
    '  [DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow();',
    '  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);',
    '  public static void Main() {',
    '    IntPtr window = GetConsoleWindow();',
    '    Console.WriteLine("{0} {1}", window.ToInt64(), IsWindowVisible(window));',
    '  }',
    '}',
  ].join('\r\n'));
  const powershell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const compile = spawnSync(powershell, ['-NoProfile', '-Command', [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -Path 'console-probe.cs' -OutputType ConsoleApplication -OutputAssembly 'console-probe.exe'",
  ].join('; ')], { cwd, windowsHide: true, encoding: 'utf8', timeout: 10_000 });
  assert.equal(compile.status, 0, compile.error?.message ?? compile.stderr);

  fs.writeFileSync(worker, [
    "import fs from 'node:fs';",
    "import { setTimeout } from 'node:timers/promises';",
    "import { spawnSync } from 'node:child_process';",
    "import path from 'node:path';",
    "const argv = process.argv.slice(2);",
    "const input = fs.readFileSync(0, 'utf8');",
    "const deadline = Date.now() + 15000;",
    "while (!fs.existsSync('dispatch-exited')) {",
    "  if (Date.now() > deadline) throw new Error('dispatch did not exit');",
    "  await setTimeout(25);",
    "}",
    "const probe = spawnSync(path.resolve('console-probe.exe'), [], { encoding: 'utf8' });",
    "if (probe.status !== 0) throw new Error(probe.stderr || probe.error?.message);",
    "console.error('worker stderr');",
    "const [hwnd, visible] = probe.stdout.trim().split(' ');",
    "console.log(JSON.stringify({ cwd: process.cwd(), argv, input, probe: { hwnd, visible } }));",
  ].join('\n'));

  const dispatch = spawnSync(process.execPath, ['--input-type=module', '-e', [
    "import { launchWorker } from " + JSON.stringify(launcher) + ";",
    "const [options, special, executable, worker, claudeShim] = JSON.parse(process.argv[1]);",
    "const launched = [0, 1, 2, 3].map((i) => launchWorker({",
    "  ...options, workerId: 'worker-' + i, hostCfg: {",
    "    headless: [...(i < 2 ? [executable, worker] : ['synthetic-shim']), ...special, i % 2 ? '{prompt}' : '-'],",
    "  },",
    "}));",
    "launched.push(launchWorker({",
    "  ...options, host: 'claude', workerId: 'worker-native',",
    "  hostCfg: { headless: [claudeShim, '-p', '--dangerously-skip-permissions', '--add-dir', '{team}', '<', '{promptFile}'] },",
    "}));",
    "console.log(JSON.stringify(launched));",
  ].join('\n'), JSON.stringify([options, special, process.execPath, worker, claudeShim])], {
    cwd, windowsHide: true, encoding: 'utf8', timeout: 10_000,
  });
  assert.equal(dispatch.status, 0, dispatch.error?.message ?? dispatch.stderr);
  const launches = JSON.parse(dispatch.stdout);
  assert.equal(launches.length, 5);
  assert.equal(new Set(launches.map(({ pid }) => pid)).size, 5);
  assert.ok(launches.every(({ ok, pid }) => ok && pid > 0));
  fs.writeFileSync(release, 'go');

  const deadline = Date.now() + 18_000;
  const readLogs = () => launches.map(({ log }) => fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '');
  let logs = readLogs();
  while (logs.some((log) => !/\}\r?\n/u.test(log) || !/^worker stderr$/mu.test(log)) && Date.now() < deadline) {
    await setTimeout(50);
    logs = readLogs();
  }

  for (const [index, log] of logs.entries()) {
    assert.match(log, /^worker stderr$/m);
    const result = JSON.parse(log.split(/\r?\n/).find((line) => line.startsWith('{')));
    assert.equal(result.cwd, cwd);
    assert.equal(result.probe.visible, 'False', 'Windows console handle ' + result.probe.hwnd);
    if (index === 4) {
      assert.deepEqual(launches[index].sessionTitle, { title: options.sessionLabel, via: 'claude-name', status: 'requested' });
      assert.deepEqual(result.argv, [`--name=${options.sessionLabel}`, '-p', '--dangerously-skip-permissions', '--add-dir', td]);
      assert.equal(result.input, fs.readFileSync(path.join(td, 'runs', 'worker-native.prompt.md'), 'utf8'));
      assert.ok(result.input.includes(options.sessionLabel));
      continue;
    }
    assert.deepEqual(result.argv.slice(0, special.length), special);
    if (index % 2) {
      assert.equal(result.input, '');
      assert.match(result.argv.at(-1), /Worker 工作包.*worker-\d\.prompt\.md/u);
    } else {
      assert.equal(result.argv.at(-1), '-');
      assert.equal(result.input, fs.readFileSync(path.join(td, 'runs', 'worker-' + index + '.prompt.md'), 'utf8'));
    }
  }
});
