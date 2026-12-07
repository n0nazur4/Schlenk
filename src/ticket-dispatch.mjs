/**
 * Router one-shot dispatch: create Ticket → assign Worker → materialize named
 * session pack → best-effort host open / handoff takeover.
 *
 * Honest contract: Codex / ChatGPT / Zcode often cannot truly open a child
 * window — we always materialize PROMPT + write handoff, and return an explicit
 * "请新开 Worker 会话粘贴" next step when spawn is unavailable.
 */
import { routeHost, loadHosts, inferTier, selectModel } from './host-router.mjs';
import { launchWorker, workerBriefPath, workerSessionTitle, writeWorkerBrief } from './host-launch.mjs';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { addNode, loadBoard, saveBoard } from './board.mjs';
import { createTicket, assignTicket, reportTicket, loadTickets, saveTickets } from './router.mjs';
import { writeSessionsManifest } from './sessions-from-board.mjs';
import { materializeSessionPacks, openHosts } from './spawn-hosts.mjs';
import { takeoverLine } from '../adapters/aipet/handoff.mjs';

const teamCli = fileURLToPath(new URL('../bin/team.mjs', import.meta.url));
const PASTE_HOSTS = new Set(['codex', 'chatgpt', 'zcode', 'generic', 'claude']);

function nowIso() {
  return new Date().toISOString();
}

function saveHeadlessLaunch(td, ticketId, codeRepo, launch) {
  const store = loadTickets(td);
  const ticket = store.tickets.find((item) => item.id === ticketId);
  if (!ticket) return;
  ticket.launch = {
    codeRepo,
    ok: launch.ok,
    log: launch.log || '',
    cwd: launch.cwd || '',
    sessionTitle: launch.sessionTitle,
  };
  saveTickets(td, store);
}

function sanitizeId(name) {
  return String(name || 'worker')
    .replace(/[<>:"/\\|?*\x00-\x1f\s]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'worker';
}

function workerPromptHint({ ticketId, title, goal, sessionLabel, briefFile }) {
  return [
    `你是命名 Worker 会话「${sessionLabel}」（非 Router）。`,
    `已分派 Ticket ${ticketId}：${title}`,
    `先读取结构化工单 JSON：${briefFile}`,
    goal ? `目标/验收：${goal}` : '',
    '第一步：team status --json；只在租约路径内改文件并 report。',
    '不要 push，不要合 main。提交信息由管理员收口。',
    `回写只许一行：team ticket report --id ${ticketId} --kind progress|ready --conclusion "结论" --gap "缺口" --deliverable 路径`,
    '禁止把实现过程、长日志、代码 diff 回写给 Router。禁止直聊赞助人。',
    '做完 report --kind ready。越界或加需求用 team decide request，不要 --attention 问赞助人。',
  ]
    .filter(Boolean)
    .join('\n');
}

function writeTicketHandoff({ repo, host, ticket, workerId, sessionLabel, promptFile }) {
  const home = process.env.HOME || process.env.USERPROFILE || os.homedir();
  const latest = path.join(home, '.handoff', 'latest.txt');
  const cache = path.join(home, '.handoff', 'cache');
  fs.mkdirSync(cache, { recursive: true });
  fs.mkdirSync(path.dirname(latest), { recursive: true });

  const takeover = takeoverLine(host, sessionLabel);
  const meta = {
    host: host || 'generic',
    kind: 'ticket-dispatch',
    ticketId: ticket.id,
    workerId,
    sessionLabel,
    promptPath: String(promptFile).replace(/\\/g, '/'),
    takeover,
  };
  const body = [
    `# HANDOFF — Worker ${sessionLabel}`,
    `<!-- ai-pet-project:${JSON.stringify({ root: path.resolve(repo) })} -->`,
    `<!-- ai-pet-handoff:${JSON.stringify(meta)} -->`,
    '',
    `> project-team-pm ticket dispatch · host=${meta.host} · ticket=${ticket.id}`,
    '',
    '## Takeover',
    '',
    '```',
    takeover,
    '```',
    '',
    `## 请新开 Worker 会话粘贴`,
    '',
    `在宿主里**新开**名为「${sessionLabel}」的 Worker 会话（不要在 Router/$pm 会话里继续实现），`,
    `打开并粘贴：\`${meta.promptPath}\``,
    '',
    `Ticket：${ticket.id} — ${ticket.title}`,
    ticket.goal ? `Goal：${ticket.goal}` : '',
    '',
    'Router 只盯 status / ask-sponsor；实现由本 Worker 完成。',
    '',
  ]
    .filter((line, i, arr) => !(line === '' && arr[i - 1] === ''))
    .join('\n');

  const target = path.join(cache, `HANDOFF-TICKET-${sanitizeId(ticket.id)}.md`);
  fs.writeFileSync(target, body.replace(/\n{3,}/g, '\n\n'), 'utf8');
  fs.appendFileSync(latest, `${target}\n`, 'utf8');

  const local = path.join(repo, '.team', 'handoff', `TICKET-${sanitizeId(ticket.id)}.md`);
  fs.mkdirSync(path.dirname(local), { recursive: true });
  fs.writeFileSync(local, body.replace(/\n{3,}/g, '\n\n'), 'utf8');

  return { handoffFile: target, localHandoff: local, latestPath: latest, meta, takeover };
}

/**
 * @param {string} repo
 * @param {string} td .team dir
 * @param {{
 *   title: string,
 *   goal?: string,
 *   worker?: string,
 *   session?: string,
 *   host?: string,
 *   parent?: string,
 *   paths?: string[],
 *   readPath?: string,
 *   ticketId?: string,
 *   dryRun?: boolean,
 *   spawn?: boolean,
 * }} opts
 */
function dispatchTicketInner(repo, td, opts = {}) {
  const title = (opts.title || '').trim();
  if (!title) {
    const err = new Error('ticket dispatch requires --title');
    err.code = 'BAD_TICKET';
    throw err;
  }

  const sessionLabel = workerSessionTitle(opts.session, title);
  const workerId = sanitizeId(opts.worker || `w-${sessionLabel}`);
  const paths = Array.isArray(opts.paths) ? opts.paths.filter(Boolean) : [];
  let host = String(opts.host || 'generic').toLowerCase();
  // 能力与成本感知：--host auto 按 能力/额度/重置时间/消耗速度/harness 选宿主（见 host-router.mjs）
  let routing = null;
  if (host === 'auto') {
    routing = routeHost({
      td,
      text: `${title} ${opts.goal || ''}`,
      paths,
      exclude: opts.exclude || [],
      load: opts.load || {},
      quota: opts.quota,
      tier: opts.tier,
    });
    host = routing.host;
  }
  // 非 auto 也按任务难度选模型档（codex 有 models 数组时生效）
  const tierInfo = routing?.tierInfo
    || (opts.tier ? { tier: opts.tier, reason: '显式指定', signals: [] } : inferTier({ text: `${title} ${opts.goal || ''}`, paths }));
  const modelSpec = routing
    ? { id: routing.model, tier: routing.tier, effort: routing.ranking.find((r) => r.host === host)?.effort || '' }
    : selectModel(loadHosts(td).hosts[host] || {}, tierInfo.tier);
  const parentId = opts.parent || 'pm';
  const envDry = process.env.TEAM_OPEN_DRY === '1';
  const dryRun = Boolean(opts.dryRun) || envDry;
  const doSpawn = dryRun ? false : opts.spawn !== false;

  // 改派（reroute）复用原工单，其余情况新建
  const ticket = opts.reuseTicket
    ? opts.reuseTicket
    : createTicket(td, {
      title,
      goal: opts.goal || '',
      id: opts.ticketId,
      mandate: 'router-dispatch',
      readPath: opts.readPath,
    });

  const board = loadBoard(td);
  let node = board.nodes.find((n) => n.id === workerId);
  if (!node) {
    if (!board.nodes.some((n) => n.id === parentId)) {
      const err = new Error(`missing parent session node: ${parentId} (run team init/plan first)`);
      err.code = 'BAD_DISPATCH';
      throw err;
    }
    node = addNode(board, {
      id: workerId,
      title: sessionLabel,
      role: 'L3_executor',
      parentId,
      writeSet: paths,
      state: 'ready',
    });
    node.sessionLabel = sessionLabel;
    saveBoard(td, board);
  } else {
    node.sessionLabel = sessionLabel;
    node.title = sessionLabel;
    if (paths.length) node.writeSet = [...paths];
    node.state = node.state === 'draft' ? 'ready' : node.state;
    saveBoard(td, board);
  }

  writeSessionsManifest(td);

  const assigned = assignTicket(td, {
    ticketId: ticket.id,
    workerId,
    sessionLabel,
  });

  // 记下宿主，供额度失败时改派排除
  {
    const store = loadTickets(td);
    const t = store.tickets.find((x) => x.id === ticket.id);
    if (t && t.assignment) {
      t.assignment.host = host;
      t.hostHistory = [...(t.hostHistory || []), host];
      saveTickets(td, store);
    }
  }

  const promptHint = workerPromptHint({
    ticketId: ticket.id,
    title: ticket.title,
    goal: ticket.goal,
    sessionLabel,
    briefFile: workerBriefPath(td, assigned),
  });

  const registry = materializeSessionPacks(
    repo,
    [
      {
        id: workerId,
        label: sessionLabel,
        role: 'L3_executor',
        promptHint,
      },
    ],
    {
      promptExtra: [
        '## Router 派工（只读）',
        '',
        `- Ticket: ${ticket.id}`,
        `- Worker: ${workerId}`,
        `- Host: ${host}`,
        ...(routing ? [`- 派工理由: ${routing.reason}`] : []),
        `- 派工时间: ${nowIso()}`,
        '',
        '本文件是 Worker 工作包。Router/$pm 会话禁止亲自执行本 Ticket。',
      ].join('\n'),
    },
  );

  const pack = registry.sessions[0];
  const promptFile = pack?.promptFile || path.join(repo, '.team', 'dsh-open', `${workerId}.md`);

  reportTicket(td, {
    ticketId: ticket.id,
    kind: 'note',
    summary: `Worker「${sessionLabel}」已派往 ${host}`.slice(0, 200),
  });

  const brief = { ticket: assigned, writeSet: node.writeSet || [] };
  let launch = null;
  let headless = null;
  const canNativeOpen = host === 'cursor' || host === 'dsh' || host === 'both';
  if (opts.launch) {
    // 无界面拉起：独立工作树 + 宿主 headless CLI 后台执行，不需要人去开会话
    const codeRepo = opts.codeRepo || repo;
    headless = launchWorker({
      host,
      hostCfg: loadHosts(td).hosts[host] || {},
      links: loadHosts(td).worktreeLinks || [],
      ticketId: ticket.id,
      workerId,
      sessionLabel: assigned.assignment.sessionLabel,
      promptFile,
      brief,
      td,
      codeRepo,
      teamCli,
      dryRun,
      model: modelSpec,
    });
    saveHeadlessLaunch(td, ticket.id, codeRepo, headless);
    launch = { skipped: !headless.ok, reason: headless.ok ? 'headless' : headless.reason, host };
  }

  const briefFile = headless?.briefFile || writeWorkerBrief({
    ...brief, td, host, cwd: repo, promptFile, teamCli,
  });
  if (!opts.launch && doSpawn && canNativeOpen) {
    launch = openHosts(repo, registry, {
      host: host === 'both' ? 'both' : host,
      spawn: true,
    });
  } else if (!opts.launch) {
    launch = {
      skipped: true,
      reason: dryRun
        ? 'dry-run / TEAM_OPEN_DRY'
        : PASTE_HOSTS.has(host) || !canNativeOpen
          ? 'host_cannot_open_window'
          : 'spawn_disabled',
      host,
    };
  }
  // dry-run 不写 ~/.handoff，也不落任何 .team 状态（由外层 dispatchTicket 回滚）。
  const handoff = dryRun ? null : writeTicketHandoff({
    repo,
    host,
    ticket: assigned,
    workerId,
    sessionLabel,
    promptFile,
  });

  const needsPaste = headless?.ok ? false :
    PASTE_HOSTS.has(host) ||
    launch?.skipped ||
    launch?.launches?.skipped ||
    !canNativeOpen;

  const ticketLabel = `「${sessionLabel}」（${ticket.id}）`;
  let humanNext;
  if (headless?.ok) {
    const start = dryRun ? '已预演后台派工' : '已提交后台启动';
    const naming = headless.sessionTitle.status === 'pm-only' ? '。标题已记录在 PM' : '';
    humanNext = `${ticketLabel}${start}到 ${host}${naming}。`;
  } else if (needsPaste) {
    humanNext = `${ticketLabel}请在 ${host} 新开同名 Worker 会话，粘贴工作包 ${promptFile} 中的指令。`;
  } else {
    humanNext = `${ticketLabel}已请求 ${host} 打开 Worker 窗口。`;
  }

  const proof = {
    ok: true,
    action: 'ticket.dispatch',
    role: 'router',
    routerMustNotImplement: true,
    ticket: assigned,
    worker: {
      id: workerId,
      sessionLabel,
      nodeId: workerId,
      promptFile,
      briefFile,
      dshSlot: pack?.dshSlot || null,
      cursorWorkspace: pack?.cursorWorkspace || null,
    },
    host,
    routing,
    tier: tierInfo,
    model: modelSpec,
    headless,
    dryRun,
    spawn: doSpawn && canNativeOpen,
    launch,
    handoff,
    humanNext,
    routerDuty: [
      'team status --json',
      'team ticket ask-sponsor',
      '禁止亲自写业务文件 / 开仿真 / 逛淘宝采购落地',
    ],
  };

  fs.writeFileSync(
    path.join(td, 'dispatch-proof.json'),
    JSON.stringify(proof, null, 2) + '\n',
    'utf8',
  );
  return proof;
}

/** dry-run 快照：记下 .team 现有文件内容（日志与超过 1MB 的大文件只记名字），派工结束后原样还原。 */
function snapshotTeam(td) {
  const files = new Map();
  const walk = (dir, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const r = rel ? path.join(rel, e.name) : e.name;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p, r); continue; }
      let size = 0;
      try { size = fs.statSync(p).size; } catch { /* ignore */ }
      if (/\.log$/i.test(e.name) || size > 1_000_000) files.set(r, null);
      else files.set(r, fs.readFileSync(p));
    }
  };
  walk(td, '');
  return files;
}

function restoreTeam(td, snap) {
  const walk = (dir, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const r = rel ? path.join(rel, e.name) : e.name;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p, r); continue; }
      if (!snap.has(r)) { try { fs.rmSync(p, { force: true }); } catch { /* ignore */ } }
    }
  };
  walk(td, '');
  for (const [r, buf] of snap) {
    if (buf === null) continue;
    const p = path.join(td, r);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, buf);
  }
}

/**
 * Router one-shot dispatch。dry-run 真正不落盘：跑完把 .team 恢复原状，
 * 只返回将要发生的派工凭证（宿主、理由、工作包路径）。
 */
export function dispatchTicket(repo, td, opts = {}) {
  const dry = Boolean(opts.dryRun) || process.env.TEAM_OPEN_DRY === '1';
  if (!dry) return dispatchTicketInner(repo, td, opts);
  const snap = snapshotTeam(td);
  try {
    const proof = dispatchTicketInner(repo, td, opts);
    return { ...proof, dryRun: true, dryRunNote: '预演：.team 状态已回滚，未创建工单与工作包' };
  } finally {
    restoreTeam(td, snap);
  }
}

function workerWriteSet(td, ticket) {
  return loadBoard(td).nodes.find((node) => node.id === ticket.assignment?.workerId)?.writeSet || [];
}

/**
 * 改派：把工单交给下一个可用宿主（排除历史上用过的宿主），复用原 Ticket。
 * Worker 回写额度失败（403 / 额度不足）时由 ticket report 自动调用。
 */
export function rerouteTicket(repo, td, { ticketId, exclude = [], dryRun = false, spawn = true, quota, launch } = {}) {
  const store = loadTickets(td);
  const t = store.tickets.find((x) => x.id === ticketId);
  if (!t) {
    const err = new Error(`ticket not found: ${ticketId}`);
    err.code = 'BAD_TICKET';
    throw err;
  }
  const tried = [...new Set([...(t.hostHistory || []), ...exclude])];
  return dispatchTicket(repo, td, {
    title: t.title,
    goal: t.goal,
    host: 'auto',
    exclude: tried,
    reuseTicket: t,
    worker: `${t.assignment?.workerId || 'w-' + t.id}-r${tried.length}`,
    session: t.assignment?.sessionLabel || t.title,
    paths: workerWriteSet(td, t),
    dryRun,
    spawn,
    quota,
    launch: launch ?? Boolean(t.launch),
    codeRepo: t.launch?.codeRepo,
  });
}

/** 原地重启：同一宿主、同一工作树（保留已有改动）重新拉起 Worker，提示其接着做。 */
export function relaunchTicket(repo, td, { ticketId, dryRun = false } = {}) {
  const store = loadTickets(td);
  const t = store.tickets.find((x) => x.id === ticketId);
  if (!t || !t.assignment) {
    const err = new Error(`ticket not assigned: ${ticketId}`);
    err.code = 'BAD_TICKET';
    throw err;
  }
  const host = t.assignment.host || (t.hostHistory || []).at(-1);
  const workerId = t.assignment.workerId;
  const promptFile = path.join(td, 'dsh-open', `${workerId}.md`);
  const hostCfg = loadHosts(td).hosts[host] || {};
  const writeSet = workerWriteSet(td, t);
  const tierInfo = inferTier({ text: `${t.title} ${t.goal || ''}`, paths: [] });
  const model = selectModel(hostCfg, t.assignment.tier || tierInfo.tier);
  const codeRepo = t.launch?.codeRepo || repo;
  const res = launchWorker({
    host, hostCfg, model, ticketId, workerId, sessionLabel: t.assignment.sessionLabel || t.title, promptFile, td,
    brief: { ticket: t, writeSet }, codeRepo, teamCli, dryRun, links: loadHosts(td).worktreeLinks || [],
  });
  if (!dryRun) saveHeadlessLaunch(td, ticketId, codeRepo, res);
  reportTicket(td, { ticketId, kind: 'note', summary: `relaunch ${host} in ${res.cwd || '?'}`.slice(0, 200) });
  return res;
}
