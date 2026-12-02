import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

function findCommand(command) {
  const extensions = path.extname(command).match(/^\.(com|exe|bat|cmd)[. ]*$/iu)
    ? ['']
    : (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
  const folders = path.parse(command).dir
    ? [process.cwd()]
    : [process.cwd(), ...(process.env.Path || '').split(';')];
  for (const folder of folders) {
    for (const extension of extensions) {
      const candidate = path.resolve(folder.replace(/^"|"$/gu, ''), command + extension);
      if (fs.statSync(candidate, { throwIfNoEntry: false })?.isFile()) return candidate;
    }
  }
  throw new Error('找不到宿主命令：' + command);
}

function quoteBatchArg(arg) {
  if (/[\0\r\n]/u.test(arg)) throw new Error('批处理命令的参数不能包含换行或空字节');
  // Keep quotes balanced for cmd and its %* expansion, then preserve backslashes
  // for the native executable's argv parser. The empty cmd substring protects %.
  return '"' + arg
    .replace(/(\\*)"/gu, '$1$1""')
    .replace(/(\\+)$/u, '$1$1')
    .replace(/%/gu, '%%cd:~,%') + '"';
}

function commandFor([command, ...args]) {
  const file = findCommand(command);
  if (!/\.(?:bat|cmd)[. ]*$/iu.test(file)) return { file, args };
  if (/["^%\r\n]/u.test(file)) throw new Error('不支持包含特殊字符的批处理路径：' + file);

  // A .cmd/.bat shim needs cmd.exe. Explicitly quote each argument and disable
  // AutoRun and delayed expansion. Native .exe overrides never use a shell.
  const commandLine = '""' + file + '"' + args.map((arg) => ' ' + quoteBatchArg(arg)).join('') + '"';
  return {
    file: path.join(process.env.SystemRoot, 'System32', 'cmd.exe'),
    args: ['/d', '/e:on', '/v:off', '/s', '/c', commandLine],
    windowsVerbatimArguments: true,
  };
}

function runWorker({ argv, promptFile, log }) {
  const output = fs.createWriteStream(log, { flags: 'a' });
  let child;

  function report(error) {
    output.write('[pm] ' + error.message + '\n');
    process.exitCode = 1;
  }

  try {
    const prompt = promptFile ? fs.readFileSync(promptFile) : null;
    const { file, args, windowsVerbatimArguments } = commandFor(argv);
    // Redirect through pipes so libuv requests CREATE_NO_WINDOW. A detached
    // child would defeat that flag, so this supervisor stays alive until close.
    child = spawn(file, args, { windowsHide: true, windowsVerbatimArguments, stdio: 'pipe' });
    child.stdout.pipe(output, { end: false });
    child.stderr.pipe(output, { end: false });
    child.stdin.on('error', (error) => {
      if (error.code !== 'EPIPE') report(error);
    });
    child.stdin.end(prompt);
    child.on('error', report);
    child.on('close', (code) => {
      if (code) process.exitCode = code;
      output.end();
    });
  } catch (error) {
    report(error);
    output.end();
  }
}

runWorker(JSON.parse(process.argv[2]));
