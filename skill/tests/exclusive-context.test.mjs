/**
 * Exclusive worker packs stay short.
 * Codex text requires fork_turns "none" (host default all copies the parent).
 * Zcode text uses the Agent tool prompt and never forks.
 * Cursor, DSH, and Claude share that short pack and get no new spawn API.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { materializeSessionPacks } from '../../src/spawn-hosts.mjs';
import {
  CODEX_DELIVERY_NOTE,
  CODEX_FORK_TURNS,
  DO_NOT_FORK_TRANSCRIPT,
  DO_NOT_READ_SKILL,
  ZCODE_DELIVERY_NOTE,
} from '../../src/exclusive-pack.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = path.join(root, 'skill', 'scripts', 'team.mjs');

function run(cwd, args, env = process.env) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd,
    env,
    encoding: 'utf8',
    windowsHide: true,
  });
}

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-exclusive-'));
  fs.mkdirSync(path.join(dir, '.git'));
  assert.equal(run(dir, ['init']).status, 0);
  assert.equal(run(dir, ['plan', 'exclusive pack']).status, 0);
  assert.equal(run(dir, ['confirm']).status, 0);
  return dir;
}

function dispatch(host) {
  const dir = fixture();
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });
  const env = { ...process.env, HOME: home, USERPROFILE: home, TEAM_OPEN_DRY: '1' };
  if (host === 'codex' || host === 'zcode') {
    const flag = host === 'codex' ? '--codex-worker' : '--zcode-worker';
    assert.equal(run(dir, ['decide', 'set', flag, 'vendor/exec-model'], env).status, 0);
  }
  const r = run(
    dir,
    [
      'ticket',
      'dispatch',
      '--title',
      '切片',
      '--goal',
      '验收一条',
      '--session',
      '切片',
      '--worker',
      'w-slice',
      '--host',
      host,
      '--dry-run',
    ],
    env,
  );
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const proof = JSON.parse(r.stdout);
  const prompt = fs.readFileSync(proof.worker.promptFile, 'utf8');
  return { proof, prompt };
}

function normalize(prompt) {
  return prompt
    .replace(/^- Host:.*$/m, '- Host: HOST')
    .replace(/^- 派工时间:.*$/m, '- 派工时间: TIME')
    // 合入路由后工作包多了模式/模型/理由与 brief 路径：按宿主与临时目录不同，只比规则与禁令
    .replace(/^- 执行模式:.*$/m, '- 执行模式: MODE')
    .replace(/^- 模型:.*$/m, '- 模型: MODEL')
    .replace(/^- 模式理由:.*$/m, '- 模式理由: REASON')
    .replace(/^- 派工理由:.*$/m, '- 派工理由: ROUTING')
    .replace(/^先读取结构化工单 JSON：.*$/m, '先读取结构化工单 JSON：BRIEF');
}

function walkMjs(dir, acc = []) {
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walkMjs(p, acc);
    else if (name.endsWith('.mjs')) acc.push(p);
  }
  return acc;
}

test('materialized worker packs name the exclusive rules and stay short', () => {
  const hosts = ['cursor', 'dsh', 'claude'];
  const prompts = hosts.map((host) => dispatch(host).prompt);
  for (const prompt of prompts) {
    assert.match(prompt, new RegExp(DO_NOT_READ_SKILL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(prompt, /不要 fork，也不要复制父会话转录。/);
    assert.equal(prompt.split(DO_NOT_READ_SKILL).length - 1, 1);
    assert.equal(prompt.split(DO_NOT_FORK_TRANSCRIPT).length - 1, 1);
    assert.doesNotMatch(prompt, /fork_turns/);
    assert.doesNotMatch(prompt, /spawn_agent/);
    assert.doesNotMatch(prompt, /executeTurn/);
    assert.doesNotMatch(prompt, /forkAssistant/);
    assert.doesNotMatch(prompt, /forkStableConversationAtMessage/);
    assert.ok(prompt.length < 1800, `pack length ${prompt.length}`);
  }
  assert.equal(normalize(prompts[0]), normalize(prompts[1]));
  assert.equal(normalize(prompts[1]), normalize(prompts[2]));
});

test('Codex pack and adapter require fork_turns none', () => {
  assert.equal(CODEX_FORK_TURNS, 'none');
  const { prompt, proof } = dispatch('codex');
  assert.match(prompt, /fork_turns:\s*"none"/);
  assert.match(prompt, /缺省 all/);
  assert.match(prompt, /spawn_agent/);
  assert.doesNotMatch(prompt, /fork_turns:\s*"all"/);
  assert.match(prompt, /不要读 UNIVERSAL\.md，也不要读 SKILL\.md。/);
  assert.match(prompt, /不要 fork，也不要复制父会话转录。/);
  assert.ok(proof.routerDuty.some((line) => /sponsor-handoff\.json/.test(line) && /seq/.test(line)));
  assert.ok(prompt.length < 1800, `pack length ${prompt.length}`);

  const snippet = fs.readFileSync(path.join(root, 'adapters', 'codex', 'AGENTS.snippet.md'), 'utf8');
  const readme = fs.readFileSync(path.join(root, 'adapters', 'codex', 'README.md'), 'utf8');
  for (const body of [snippet, readme, CODEX_DELIVERY_NOTE]) {
    assert.match(body, /fork_turns:\s*"none"/);
    assert.match(body, /不要用 `?all|缺省 `?all/);
    assert.doesNotMatch(body, /fork_turns:\s*"all"/);
    assert.match(body, /spawn_agent/);
  }
  assert.match(snippet, /不要读 UNIVERSAL\.md，也不要读 SKILL\.md/);
  assert.match(snippet, /sponsor-handoff\.json/);
});

test('Zcode pack and adapter pass the Agent prompt and never fork', () => {
  const { prompt } = dispatch('zcode');
  assert.match(prompt, /Agent 工具的 prompt（新会话 \/ executeTurn）/);
  assert.match(prompt, /不要 forkAssistant，不要 forkStableConversationAtMessage。/);
  assert.match(prompt, /不要读 UNIVERSAL\.md，也不要读 SKILL\.md。/);
  assert.match(prompt, /不要 fork，也不要复制父会话转录。/);
  assert.doesNotMatch(prompt, /fork_turns/);
  assert.ok(prompt.length < 1800, `pack length ${prompt.length}`);

  const snippet = fs.readFileSync(path.join(root, 'adapters', 'zcode', 'AGENTS.snippet.md'), 'utf8');
  const readme = fs.readFileSync(path.join(root, 'adapters', 'zcode', 'README.md'), 'utf8');
  for (const body of [snippet, readme, ZCODE_DELIVERY_NOTE]) {
    assert.match(body, /executeTurn/);
    assert.match(body, /不要 `?forkAssistant/);
    assert.match(body, /forkStableConversationAtMessage/);
    assert.match(body, /Agent 工具的 prompt/);
  }
  assert.match(snippet, /不要读 UNIVERSAL\.md，也不要读 SKILL\.md/);
});

test('Cursor, DSH, and Claude instructions use the same short pack', () => {
  const files = [
    'adapters/cursor/AGENTS.snippet.md',
    'adapters/cursor/README.md',
    'adapters/dsh/AGENTS.snippet.md',
    'adapters/dsh/README.md',
    'adapters/claude-code/CLAUDE.snippet.md',
    'adapters/claude-code/README.md',
  ];
  for (const rel of files) {
    const body = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.match(body, /\.team\/dsh-open\//);
    assert.match(body, /不要读 UNIVERSAL\.md/);
    assert.match(body, /不要 fork|不要复制父会话转录|不要复制父转录/);
    assert.doesNotMatch(body, /spawn_agent\s*\(/);
    assert.doesNotMatch(body, /forkAssistant\s*\(/);
    assert.doesNotMatch(body, /forkStableConversationAtMessage\s*\(/);
  }
});

test('dispatch.md no longer tells the parent to paste the full brief', () => {
  const body = fs.readFileSync(path.join(root, 'skill', 'references', 'dispatch.md'), 'utf8');
  assert.doesNotMatch(body, /prompt=<dispatch 打印的 prompt \+ 简报全文>/);
  assert.match(body, /不要把简报全文放进 `subagent\(prompt=\.\.\.\)`/);
  assert.match(body, /\.team\/dsh-open\//);
  assert.match(body, /不要读 `UNIVERSAL\.md` 或 `SKILL\.md`/);
  assert.match(body, /fork_turns:\s*"none"/);
  assert.match(body, /不要 `forkAssistant`，不要 `forkStableConversationAtMessage`/);
  assert.match(body, /sponsor-handoff\.json` 的 `seq`/);
});

test('router guidance points at sponsor-handoff seq, not the status JSON body', () => {
  const universal = fs.readFileSync(path.join(root, 'skill', 'UNIVERSAL.md'), 'utf8');
  const skill = fs.readFileSync(path.join(root, 'skill', 'SKILL.md'), 'utf8');
  for (const body of [universal, skill]) {
    assert.match(body, /不要粘贴整份 `team status --json`/);
    assert.match(body, /\.team\/sponsor-handoff\.json` 的 `seq`/);
    assert.match(body, /\.team\/handoff\/SPONSOR-\*\.md/);
  }
});

test('this repo does not call spawn_agent or Zcode fork APIs', () => {
  const files = [...walkMjs(path.join(root, 'src')), ...walkMjs(path.join(root, 'adapters'))];
  assert.ok(files.length > 5);
  for (const file of files) {
    const body = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(body, /spawn_agent\s*\(/, file);
    assert.doesNotMatch(body, /forkAssistant\s*\(/, file);
    assert.doesNotMatch(body, /forkStableConversationAtMessage\s*\(/, file);
  }
});

test('router packs do not forbid UNIVERSAL; worker packs without a hint still get it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-exclusive-pack-'));
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });
  const prevHome = process.env.HOME;
  const prevProfile = process.env.USERPROFILE;
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  try {
    const registry = materializeSessionPacks(
      dir,
      [
        { id: 'pm', label: '决策者', role: 'L1_pm', promptHint: '你是 Router。' },
        { id: 'ex', label: '执行', role: 'L3_executor', promptHint: '只改写集。' },
      ],
      { host: 'cursor' },
    );
    const pm = fs.readFileSync(registry.sessions[0].promptFile, 'utf8');
    const ex = fs.readFileSync(registry.sessions[1].promptFile, 'utf8');
    assert.match(pm, /SESSIONS\.md/);
    assert.doesNotMatch(pm, /不要读 UNIVERSAL\.md/);
    assert.match(ex, /不要读 UNIVERSAL\.md，也不要读 SKILL\.md。/);
    assert.match(ex, /不要 fork，也不要复制父会话转录。/);
    assert.doesNotMatch(ex, /fork_turns/);
    assert.doesNotMatch(ex, /executeTurn/);

    const codex = materializeSessionPacks(
      dir,
      [{ id: 'cx', label: 'CodexWorker', role: 'L3_executor', promptHint: `${DO_NOT_READ_SKILL}\n${DO_NOT_FORK_TRANSCRIPT}` }],
      { host: 'codex' },
    );
    const codexPrompt = fs.readFileSync(codex.sessions[0].promptFile, 'utf8');
    assert.equal(codexPrompt.split(DO_NOT_READ_SKILL).length - 1, 1);
    assert.match(codexPrompt, /fork_turns:\s*"none"/);

    const zcode = materializeSessionPacks(
      dir,
      [{ id: 'zc', label: 'ZcodeWorker', role: 'L3_executor', promptHint: '只改写集。' }],
      { host: 'zcode' },
    );
    const zcodePrompt = fs.readFileSync(zcode.sessions[0].promptFile, 'utf8');
    assert.match(zcodePrompt, /不要 forkAssistant，不要 forkStableConversationAtMessage。/);
    assert.match(zcodePrompt, /executeTurn/);
  } finally {
    if (prevHome === undefined) delete process.env.HOME;
    else process.env.HOME = prevHome;
    if (prevProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = prevProfile;
  }
});
