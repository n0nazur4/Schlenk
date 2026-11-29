/**
 * 无界面拉起 Worker：每张工单一个独立 git 工作树，用各宿主的 headless CLI 后台执行。
 *
 * 宿主命令模板在 .team/hosts.json 的 hosts.<id>.headless（数组，支持占位符）：
 *   {cwd}     工单工作树目录      {team}    .team 目录
 *   {gitdir}  主仓 .git 目录      {prompt}  提示词文本
 *   {promptFile} 提示词文件路径
 * 模板里用 "-" 表示从 stdin 读提示词（codex / dsh），否则把 {prompt} 当参数传。
 *
 * 只负责「拉起 + 留痕」：Worker 完成后自行 team ticket report；额度失败由 report 自动改派。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

/** 默认 headless 模板（与 DEFAULT_HOSTS 的宿主 id 对应；可在 hosts.json 覆盖） */
export const DEFAULT_HEADLESS = {
  codex: ['codex', 'exec', '-C', '{cwd}', '--add-dir', '{team}', '--add-dir', '{gitdir}',
    '-s', 'workspace-write', '-c', 'approval_policy="never"', '-'],
  cursor: ['cursor-agent', '-p', '--force', '--trust', '--output-format', 'text',
    '--workspace', '{cwd}', '--add-dir', '{team}', '{prompt}'],
  zcode: ['zcode', '--cwd', '{cwd}', '--mode', 'edit', '-p', '{prompt}'],
  dsh: ['dsh', '--profile', 'headless', '--approval-policy', 'never', '--add-dir', '{team}', '-'],
  claude: ['claude', '-p', '--add-dir', '{team}', '{prompt}'],
};

function git(repo, args) {
  const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', windowsHide: true });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}

/** 为工单建工作树（已存在则复用）：<repo>.wt/<workerId>，分支 team/<workerId> */
export function ensureWorktree(codeRepo, workerId, base = 'HEAD') {
  const top = git(codeRepo, ['rev-parse', '--show-toplevel']);
  if (!top.ok) return { ok: false, reason: 'not a git repo', cwd: codeRepo };
  const root = top.out;
  const dir = `${root}.wt/${workerId}`;
  const branch = `team/${workerId}`;
  if (!fs.existsSync(dir)) {
    const exists = git(root, ['rev-parse', '--verify', '--quiet', branch]).ok;
    const add = exists
      ? git(root, ['worktree', 'add', dir, branch])
      : git(root, ['worktree', 'add', '-b', branch, dir, base]);
    if (!add.ok) return { ok: false, reason: add.err, cwd: root };
  }
  const gitdir = git(root, ['rev-parse', '--git-common-dir']).out;
  return { ok: true, cwd: dir, branch, gitdir: path.resolve(root, gitdir) };
}

function fill(template, vars) {
  return template.map((a) => a.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? `{${k}}`)));
}

/** Worker 启动提示：指向工作包 + 工作树 / 回写约定 */
export function workerPrompt({ ticketId, promptFile, cwd, branch, teamRoot, teamCli }) {
  return [
    `你是 Worker（不是 Router），负责工单 ${ticketId}。先完整读工作包并严格按目标与验收执行：`,
    `  ${promptFile}`,
    '',
    `1. 代码目录是独立 git 工作树：${cwd}（分支 ${branch}）。只在这里改；不要 push / merge / 切分支；完成后在本分支 commit（信息以 "${ticketId}:" 开头），提交失败就把改动留在工作树。`,
    '2. 不要在用户桌面弹出窗口：GUI 代码与测试用离屏模式（如 QT_QPA_PLATFORM=offscreen）。',
    `3. 完成或卡住时在 ${teamRoot} 执行一行回写：`,
    `   node ${teamCli} ticket report --id ${ticketId} --kind ready|blocked --conclusion "一行(<200字)" --gap "未完成项或空" --deliverable "主要文件"`,
    '   遇到额度/403 也照此回写（--kind blocked），系统会自动改派。',
    '4. 只做本工单范围。',
  ].join('\n');
}

/**
 * 后台拉起一个 Worker。
 * @returns {{ok:boolean, pid?:number, log?:string, command?:string[], reason?:string, cwd?:string}}
 */
export function launchWorker({ host, hostCfg = {}, ticketId, workerId, promptFile, td, codeRepo, teamCli, dryRun = false }) {
  const template = hostCfg.headless || DEFAULT_HEADLESS[host];
  if (!template) return { ok: false, reason: `宿主 ${host} 未配置 headless 命令` };
  const wt = codeRepo ? ensureWorktree(codeRepo, workerId) : { ok: true, cwd: path.dirname(td), branch: '', gitdir: '' };
  if (!wt.ok) return { ok: false, reason: `工作树创建失败：${wt.reason}` };
  const runs = path.join(td, 'runs');
  fs.mkdirSync(runs, { recursive: true });
  const prompt = workerPrompt({
    ticketId, promptFile, cwd: wt.cwd, branch: wt.branch,
    teamRoot: path.dirname(td), teamCli,
  });
  const pFile = path.join(runs, `${workerId}.prompt.md`);
  fs.writeFileSync(pFile, prompt, 'utf8');
  const vars = { cwd: wt.cwd, team: td, gitdir: wt.gitdir, prompt, promptFile: pFile };
  const argv = fill(template, vars);
  const log = path.join(runs, `${workerId}.${host}.log`);
  const viaStdin = argv[argv.length - 1] === '-';
  const record = { ok: true, host, ticketId, workerId, cwd: wt.cwd, branch: wt.branch, log,
    command: argv.map((a) => (a === prompt ? '<prompt>' : a)) };
  if (dryRun) return { ...record, dryRun: true };
  const out = fs.openSync(log, 'a');
  const child = spawn(argv[0], argv.slice(1), {
    cwd: wt.cwd,
    detached: true,
    windowsHide: true,
    shell: process.platform === 'win32',      // npm 全局命令在 Windows 上是 .cmd
    stdio: [viaStdin ? 'pipe' : 'ignore', out, out],
  });
  if (viaStdin) { child.stdin.end(prompt); }
  child.unref();
  return { ...record, pid: child.pid };
}
