import fs from 'node:fs';
import path from 'node:path';
import {
  TeamError, nowIso, sleepSync, ensureDir, atomicWrite, readJson, writeJson, readText, setsOverlap,
} from './util.mjs';

export const TEAM = '.team';
export const LOCAL = 'local';
export const BOARD_SCHEMA = 2;
export const DEFAULT_TTL = 30 * 60 * 1000;

/** Internal Chinese board states */
export const NODE_STATUSES = ['草稿', '就绪', '进行中', '待合入', '已完成', '阻塞', '已取消'];
export const ROLES = ['L1', 'L2', 'L3'];

export const DEFAULT_PROTECTED = [
  'package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb',
  '.github/**', '**/*.lock', '.team/**',
];

/** Map board role → status-json role enum */
export function roleToJson(role) {
  if (role === 'L1') return 'L1_pm';
  if (role === 'L2') return 'L2_workstream';
  if (role === 'L3') return 'L3_executor';
  if (role === 'vendor') return 'vendor';
  return role;
}

/** Map board status → status-json state */
export function statusToJson(status) {
  const m = {
    草稿: 'ready',
    就绪: 'ready',
    进行中: 'in_progress',
    待合入: 'in_progress',
    已完成: 'done',
    阻塞: 'blocked',
    已取消: 'cancelled',
  };
  return m[status] || 'ready';
}

export function queueStateToJson(status) {
  const m = {
    queued: 'pending',
    pending: 'pending',
    running: 'running',
    'gate-failed': 'failed',
    failed: 'failed',
    accepted: 'accepted',
    rejected: 'failed',
  };
  return m[status] || 'pending';
}

export function resolveContext(git) {
  const cwd = process.cwd();
  let top;
  try {
    top = git(['rev-parse', '--show-toplevel'], cwd);
  } catch {
    throw new TeamError('NOT_GIT', '当前目录不在 git 仓库内。请先 git init 并提交一次。');
  }
  const commonRaw = git(['rev-parse', '--path-format=absolute', '--git-common-dir'], cwd);
  const common = path.resolve(cwd, commonRaw);
  const controlRoot = path.basename(common) === '.git' ? path.dirname(common) : path.resolve(top);
  return {
    cwd,
    top: path.resolve(top),
    controlRoot,
    teamDir: path.join(controlRoot, TEAM),
    localDir: path.join(controlRoot, TEAM, LOCAL),
  };
}

export function requireInitialized(ctx) {
  if (!fs.existsSync(path.join(ctx.teamDir, 'config.json'))) {
    throw new TeamError('NOT_INITIALIZED', '未初始化。先运行：team init', 2, 'team init');
  }
}

export function loadConfig(ctx) {
  const cfg = readJson(path.join(ctx.teamDir, 'config.json'));
  if (!cfg) throw new TeamError('NO_CONFIG', '缺少 .team/config.json');
  return cfg;
}

export function acquireMutex(ctx) {
  const lockDir = path.join(ctx.localDir, '.mutex');
  const deadline = Date.now() + 15000;
  for (;;) {
    try {
      fs.mkdirSync(lockDir);
      fs.writeFileSync(path.join(lockDir, 'owner.json'), JSON.stringify({ pid: process.pid, at: Date.now() }));
      return;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try {
        const st = fs.statSync(lockDir);
        if (Date.now() - st.mtimeMs > 60000) fs.rmSync(lockDir, { recursive: true, force: true });
      } catch { /* gone */ }
      if (Date.now() > deadline) throw new TeamError('MUTEX_TIMEOUT', `等待控制面互斥超时：${lockDir}`, 3);
      sleepSync(50);
    }
  }
}

export function releaseMutex(ctx) {
  fs.rmSync(path.join(ctx.localDir, '.mutex'), { recursive: true, force: true });
}

export function statePath(ctx) { return path.join(ctx.localDir, 'board.json'); }

export function emptyBoard() {
  return {
    schema: BOARD_SCHEMA,
    nodes: {},
    leases: {},
    integrateQueue: [],
    engagements: {},
    notes: [],
    needsSponsor: [],
    charterConfirmed: false,
    updatedAt: nowIso(),
  };
}

export function readState(ctx) {
  const st = readJson(statePath(ctx));
  if (!st) throw new TeamError('NO_STATE', '缺少 .team/local/board.json；先跑 doctor 或重新 init');
  st.schema ??= BOARD_SCHEMA;
  st.nodes ??= {};
  st.leases ??= {};
  st.integrateQueue ??= [];
  st.engagements ??= {};
  st.notes ??= [];
  st.needsSponsor ??= [];
  st.charterConfirmed ??= false;
  return st;
}

export function writeState(ctx, st) {
  st.updatedAt = nowIso();
  writeJson(statePath(ctx), st);
}

export function appendEvent(ctx, event) {
  ensureDir(ctx.localDir);
  fs.appendFileSync(path.join(ctx.localDir, 'events.jsonl'), `${JSON.stringify({ at: nowIso(), ...event })}\n`);
}

export function pruneLeases(st) {
  const now = Date.now();
  for (const [id, lease] of Object.entries(st.leases)) {
    if (!lease || Number(lease.expiresAt) <= now) delete st.leases[id];
  }
}

export function nextNodeId(st, prefix = 'N') {
  let max = 0;
  for (const id of Object.keys(st.nodes)) {
    const m = new RegExp(`^${prefix}-(\\d+)$`).exec(id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}-${String(max + 1).padStart(3, '0')}`;
}

export function mustNode(st, id) {
  const n = st.nodes[id];
  if (!n) throw new TeamError('NO_NODE', `找不到看板节点 ${id}`);
  return n;
}

export function assertRole(role) {
  if (!ROLES.includes(role)) throw new TeamError('BAD_ROLE', `角色必须是 ${ROLES.join('|')}，收到：${role}`);
}

export function assertStatus(status) {
  if (!NODE_STATUSES.includes(status)) {
    throw new TeamError('BAD_STATUS', `状态必须是 ${NODE_STATUSES.join('|')}，收到：${status}`);
  }
}

export function assertParentRole(st, parentId, childRole) {
  if (!parentId) {
    if (childRole !== 'L1') throw new TeamError('BAD_TREE', '只有 L1（项目经理）可以没有 parentId');
    return;
  }
  const p = mustNode(st, parentId);
  if (childRole === 'L2' && p.role !== 'L1') throw new TeamError('BAD_TREE', 'L2 必须挂在 L1 下');
  if (childRole === 'L3' && p.role !== 'L2') throw new TeamError('BAD_TREE', 'L3 必须挂在 L2 下');
  if (childRole === 'L1') throw new TeamError('BAD_TREE', 'L1 不应挂在其他节点下');
}

export function childrenOf(st, parentId) {
  return Object.values(st.nodes).filter((n) => (n.parentId || null) === (parentId || null));
}

export function walkTree(st, parentId = null, depth = 0, acc = []) {
  const kids = childrenOf(st, parentId).sort((a, b) => a.id.localeCompare(b.id));
  for (const n of kids) {
    acc.push({ node: n, depth });
    walkTree(st, n.id, depth + 1, acc);
  }
  return acc;
}

export function seedDefaultPlan(st) {
  const pmId = 'N-001';
  st.nodes[pmId] = {
    id: pmId,
    title: '项目经理',
    role: 'L1',
    parentId: null,
    status: '进行中',
    writeSet: [],
    decisionOwner: '赞助人',
    deliveryOwner: pmId,
    sessionLabel: '项目经理',
    blocker: null,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  for (const [id, title] of [['N-002', '选型'], ['N-003', '需求分析'], ['N-004', '工期']]) {
    st.nodes[id] = {
      id,
      title,
      role: 'L2',
      parentId: pmId,
      status: '就绪',
      writeSet: [],
      decisionOwner: pmId,
      deliveryOwner: id,
      sessionLabel: title,
      blocker: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
  }
}

export function writeBulletin(ctx, st) {
  const lines = [
    '# 团队看板（CLI 生成，禁止手改）',
    '',
    `> 真相：\`.team/local/board.json\` · 更新：${st.updatedAt}`,
    '',
    '## 组织树',
    '',
    '| 层级 | Id | 标题 | 角色 | 状态 | 写集 |',
    '|---|---|---|---|---|---|',
  ];
  for (const { node: n, depth } of walkTree(st)) {
    const indent = '—'.repeat(depth);
    const ws = (n.writeSet || []).join('; ') || '—';
    lines.push(`| ${indent || '·'} | ${n.id} | ${n.title} | ${n.role} | ${n.status} | \`${ws}\` |`);
  }
  lines.push('', '## 路径租约', '');
  const leases = Object.values(st.leases);
  if (!leases.length) lines.push('（无）');
  else {
    lines.push('| Id | 节点 | 路径 | 到期 |', '|---|---|---|---|');
    for (const l of leases) {
      lines.push(`| ${l.id} | ${l.nodeId} | \`${(l.paths || []).join('; ')}\` | ${new Date(l.expiresAt).toISOString()} |`);
    }
  }
  lines.push('', '## 合入队列', '');
  if (!st.integrateQueue.length) lines.push('（空）');
  else {
    lines.push('| # | 节点 | 状态 | 入队 |', '|---|---|---|---|');
    st.integrateQueue.forEach((q, i) => {
      lines.push(`| ${i + 1} | ${q.nodeId} | ${q.status} | ${q.enqueuedAt} |`);
    });
  }
  lines.push('', '## 外包（schema stub）', '');
  const engs = Object.values(st.engagements);
  if (!engs.length) lines.push('（无）');
  else {
    lines.push('| Id | 标题 | 状态 |', '|---|---|---|');
    for (const e of engs) lines.push(`| ${e.id} | ${e.title} | ${e.state || e.status} |`);
  }
  lines.push('');
  atomicWrite(path.join(ctx.teamDir, 'BULLETIN.md'), lines.join('\n'));
}

export function mutate(ctx, fn) {
  acquireMutex(ctx);
  try {
    const st = readState(ctx);
    pruneLeases(st);
    const result = fn(st);
    writeState(ctx, st);
    writeBulletin(ctx, st);
    return result;
  } finally {
    releaseMutex(ctx);
  }
}

function parseCharterStub(ctx) {
  const text = readText(path.join(ctx.teamDir, 'CHARTER.md'), '');
  const titleM = text.match(/^#\s+(.+)$/m);
  const goalM = text.match(/##\s*1\.\s*一句话目标\s*\n+([^\n#]+)/);
  return {
    title: titleM ? titleM[1].trim() : '项目章程',
    goal: goalM ? goalM[1].trim() : '',
  };
}

/** Contract: docs/team-status-json-v1.md */
export function buildStatusJson(ctx, st, cfg) {
  pruneLeases(st);
  const charterMeta = parseCharterStub(ctx);
  return {
    schemaVersion: 1,
    generatedAt: nowIso(),
    repo: {
      root: ctx.controlRoot.replace(/\\/g, '/'),
      name: cfg.project || path.basename(ctx.controlRoot),
    },
    charter: {
      confirmed: Boolean(st.charterConfirmed),
      title: charterMeta.title,
      goal: charterMeta.goal || cfg.project || '',
    },
    org: walkTree(st).map(({ node: n }) => ({
      id: n.id,
      parentId: n.parentId ?? null,
      title: n.title,
      role: roleToJson(n.role),
      state: statusToJson(n.status),
      writeSet: n.writeSet || [],
      blocker: n.blocker ?? null,
      sessionLabel: n.sessionLabel || n.title,
    })),
    leases: Object.values(st.leases).map((l) => ({
      paths: l.paths || [],
      ownerId: l.owner || l.nodeId,
      expiresAt: new Date(l.expiresAt).toISOString(),
      reason: l.reason || '',
    })),
    integrateQueue: (st.integrateQueue || []).map((q) => ({
      nodeId: q.nodeId,
      state: queueStateToJson(q.status),
      gate: q.gate || cfg.gateCommand || '',
    })),
    engagements: Object.values(st.engagements || {}).map((e) => ({
      id: e.id,
      title: e.title,
      host: e.host || e.toHost || 'generic',
      writeSet: e.writeSet || e.scope?.write || [],
      state: e.state || e.status || 'draft',
      handoffVia: e.handoffVia || 'ai-pet',
    })),
    needsSponsor: (st.needsSponsor || []).map((x) => ({
      id: x.id,
      summary: x.summary,
      from: x.from || '决策者',
    })),
  };
}

export function checkLeaseOverlaps(st) {
  const issues = [];
  const leases = Object.values(st.leases);
  for (let i = 0; i < leases.length; i += 1) {
    for (let j = i + 1; j < leases.length; j += 1) {
      if (setsOverlap(leases[i].paths, leases[j].paths)) {
        issues.push(`租约重叠：${leases[i].id} × ${leases[j].id}`);
      }
    }
  }
  return issues;
}
