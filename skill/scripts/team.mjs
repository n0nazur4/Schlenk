#!/usr/bin/env node
/**
 * project-team CLI — Phase A control plane
 * Nested board (parentId, human titles, L1/L2/L3) + path leases + integrate queue + status JSON v1
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  TeamError, nowIso, ensureDir, atomicWrite, writeJson, readText, splitList,
  parseArgs, must, jsonOut, table, git as gitRaw, runShellToLog, setsOverlap,
} from './lib/util.mjs';
import {
  BOARD_SCHEMA, DEFAULT_TTL, DEFAULT_PROTECTED, NODE_STATUSES, ROLES,
  resolveContext as resolveCtx, requireInitialized, loadConfig,
  emptyBoard, readState, writeState, appendEvent, pruneLeases, mutate,
  nextNodeId, mustNode, assertRole, assertStatus, assertParentRole, walkTree,
  seedDefaultPlan, writeBulletin, buildStatusJson, checkLeaseOverlaps, LOCAL,
} from './lib/board.mjs';
import {
  ENGAGE_STATUSES, ENGAGE_SCHEMA_VERSION, createEngageStub, nextEngageId,
} from './engagement.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(__dirname, '..');
const TEMPLATE_ROOT = path.join(SKILL_ROOT, 'templates');

function git(args, cwd, opts) { return gitRaw(args, cwd, opts); }
function resolveContext() { return resolveCtx(git); }

function renderTemplate(name, vars) {
  let text = readText(path.join(TEMPLATE_ROOT, name), '');
  if (!text) return '';
  for (const [k, v] of Object.entries(vars)) text = text.split(`{{${k}}}`).join(String(v ?? ''));
  return text;
}

function copyTools(ctx) {
  const toolsDir = path.join(ctx.teamDir, 'tools');
  ensureDir(toolsDir);
  fs.copyFileSync(path.join(__dirname, 'team.mjs'), path.join(toolsDir, 'team.mjs'));
  fs.copyFileSync(path.join(__dirname, 'engagement.mjs'), path.join(toolsDir, 'engagement.mjs'));
  const libSrc = path.join(__dirname, 'lib');
  const libDest = path.join(toolsDir, 'lib');
  ensureDir(libDest);
  for (const name of fs.readdirSync(libSrc)) {
    fs.copyFileSync(path.join(libSrc, name), path.join(libDest, name));
  }
  const tplDest = path.join(toolsDir, 'templates');
  ensureDir(tplDest);
  if (fs.existsSync(TEMPLATE_ROOT)) {
    for (const name of fs.readdirSync(TEMPLATE_ROOT)) {
      const src = path.join(TEMPLATE_ROOT, name);
      if (fs.statSync(src).isFile()) fs.copyFileSync(src, path.join(tplDest, name));
    }
  }
}

function printHumanStatus(ctx, st, cfg) {
  console.log(`项目：${cfg.project || path.basename(ctx.controlRoot)}`);
  console.log(`基线：${cfg.baseBranch || 'main'} · 门禁：${cfg.gateCommand || '（未设置）'}`);
  console.log(`看板 schema：${st.schema} · 更新：${st.updatedAt}`);
  console.log('');
  table(
    ['层级', 'Id', '标题', '角色', '状态'],
    walkTree(st).map(({ node: n, depth }) => [
      '  '.repeat(depth) + (depth ? '└' : '·'), n.id, n.title, n.role, n.status,
    ]),
  );
  console.log('');
  const leases = Object.values(st.leases);
  console.log(`租约：${leases.length} · 合入队列：${st.integrateQueue.length} · 外包卡：${Object.keys(st.engagements).length}`);
}

function cmdInit(opts) {
  const ctx = resolveContext();
  const cfgPath = path.join(ctx.teamDir, 'config.json');
  if (opts['tools-only']) {
    requireInitialized(ctx);
    copyTools(ctx);
    console.log('已刷新 .team/tools/');
    return;
  }
  if (fs.existsSync(cfgPath) && !opts.repair) {
    throw new TeamError('ALREADY_INIT', '已初始化。用 --tools-only 刷新工具，或 --repair 修复骨架。');
  }

  const project = opts.project || path.basename(ctx.controlRoot);
  const baseBranch = opts.base || git(['rev-parse', '--abbrev-ref', 'HEAD'], ctx.controlRoot, { allowFail: true }) || 'main';
  const gate = opts.gate ? String(opts.gate) : '';

  ensureDir(ctx.teamDir);
  ensureDir(ctx.localDir);
  ensureDir(path.join(ctx.teamDir, 'engagements'));
  ensureDir(path.join(ctx.localDir, 'logs'));

  writeJson(cfgPath, {
    version: 2,
    project,
    baseBranch,
    gateCommand: gate,
    leaseTtlMs: DEFAULT_TTL,
    protected: DEFAULT_PROTECTED,
    controlPlane: { phase: 'A', home: SKILL_ROOT },
    createdAt: nowIso(),
  });

  const vars = {
    PROJECT: project,
    DATE: nowIso().slice(0, 10),
    BASE_BRANCH: baseBranch,
    GATE: gate || '（未设置）',
    INTEGRATION_BRANCH: 'team/integration',
  };
  for (const name of ['PROTOCOL.md', 'CHARTER.md', 'ARCHITECTURE.md']) {
    const p = path.join(ctx.teamDir, name);
    if (!fs.existsSync(p) || opts.repair) {
      atomicWrite(p, renderTemplate(name, vars) || `# ${name}\n\n项目：${project}\n`);
    }
  }
  const ownershipPath = path.join(ctx.teamDir, 'OWNERSHIP.json');
  if (!fs.existsSync(ownershipPath) || opts.repair) {
    writeJson(ownershipPath, {
      version: 2,
      modules: {},
      protected: DEFAULT_PROTECTED,
      serial: ['.team/**'],
      note: '能力线 ↔ 路径写集；并行只看写集是否相交',
    });
  }

  const agentsPath = path.join(ctx.controlRoot, 'AGENTS.md');
  const block = [
    '<!-- project-team:begin -->',
    '## project-team（控制面）',
    '',
    '- 真相在 `.team/local/board.json`；人读 `team status` / `.team/BULLETIN.md`。',
    '- 指挥链：赞助人 → L1 项目经理 → L2 能力线 → L3 执行。只有 L1 可汇总问赞助人。',
    '- 先拿路径租约，再改文件；写集重叠未仲裁前禁止并行写。',
    '- 合入走队列 + 门禁：`team integrate enqueue|accept`。',
    '- CLI：`node .team/tools/team.mjs <cmd>`',
    '<!-- project-team:end -->',
    '',
  ].join('\n');
  let agents = readText(agentsPath, '');
  if (agents.includes('<!-- project-team:begin -->')) {
    agents = agents.replace(/<!-- project-team:begin -->[\s\S]*?<!-- project-team:end -->\n?/, block);
  } else {
    agents = `${agents.trimEnd()}${agents ? '\n\n' : ''}${block}`;
  }
  atomicWrite(agentsPath, agents);

  const gi = path.join(ctx.controlRoot, '.gitignore');
  let giText = readText(gi, '');
  if (!giText.includes('.team/local/')) {
    atomicWrite(gi, `${giText.trimEnd()}${giText ? '\n' : ''}# project-team\n.team/local/\n`);
  }

  copyTools(ctx);
  const board = emptyBoard();
  seedDefaultPlan(board);
  writeState(ctx, board);
  writeBulletin(ctx, board);
  appendEvent(ctx, { event: 'init', project, baseBranch });

  console.log('已初始化 project-team 控制面（Phase A）');
  console.log(`  项目：${project}`);
  console.log(`  基线：${baseBranch}`);
  console.log(`  门禁：${gate || '（未设置）'}`);
  console.log('  默认树：项目经理 + 选型 / 需求分析 / 工期（L2）');
}

function cmdStatus(opts) {
  const ctx = resolveContext();
  requireInitialized(ctx);
  const st = readState(ctx);
  pruneLeases(st);
  const cfg = loadConfig(ctx);
  if (opts.json) {
    jsonOut(buildStatusJson(ctx, st, cfg));
    return;
  }
  printHumanStatus(ctx, st, cfg);
}

function cmdPlan(opts) {
  const ctx = resolveContext();
  requireInitialized(ctx);

  if (opts.seed || opts.reset) {
    mutate(ctx, (st) => {
      if (opts.reset) st.nodes = {};
      if (!Object.keys(st.nodes).length || opts.reset) seedDefaultPlan(st);
      else if (opts.seed && !Object.values(st.nodes).some((n) => n.role === 'L1')) seedDefaultPlan(st);
      appendEvent(ctx, { event: 'plan.seed' });
    });
  }

  if (opts.confirm) {
    mutate(ctx, (st) => {
      st.charterConfirmed = true;
      appendEvent(ctx, { event: 'charter.confirm' });
    });
    console.log('章程已标记确认（charter.confirmed=true）');
  }

  if (opts.add) {
    const title = must(opts.title || opts.add, 'title');
    const role = must(opts.role, 'role');
    assertRole(role);
    const parentId = opts.parent || opts.parentId || null;
    const writeSet = splitList(opts.write);
    const id = mutate(ctx, (st) => {
      assertParentRole(st, parentId, role);
      const nid = opts.id ? String(opts.id) : nextNodeId(st);
      if (st.nodes[nid]) throw new TeamError('DUP_NODE', `节点已存在：${nid}`);
      st.nodes[nid] = {
        id: nid,
        title,
        role,
        parentId,
        status: opts.status ? String(opts.status) : (role === 'L1' ? '进行中' : '草稿'),
        writeSet,
        decisionOwner: opts['decision-owner'] || parentId || '赞助人',
        deliveryOwner: opts['delivery-owner'] || nid,
        sessionLabel: title,
        blocker: null,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      if (opts.status) assertStatus(st.nodes[nid].status);
      appendEvent(ctx, { event: 'node.add', id: nid, role, title });
      return nid;
    });
    console.log(`已添加节点 ${id}（${role}） ${title}`);
  }

  if (opts.set) {
    const id = must(opts.id || opts.set, 'id');
    mutate(ctx, (st) => {
      const n = mustNode(st, id);
      if (opts.title && opts.title !== true) n.title = String(opts.title);
      if (opts.status && opts.status !== true) {
        assertStatus(String(opts.status));
        n.status = String(opts.status);
      }
      if (opts.write !== undefined && opts.write !== true) n.writeSet = splitList(opts.write);
      n.updatedAt = nowIso();
      appendEvent(ctx, { event: 'node.set', id });
    });
    console.log(`已更新节点 ${id}`);
  }

  const st = readState(ctx);
  console.log('计划 / 组织树：');
  table(
    ['Id', '标题', '角色', '父节点', '状态', '写集'],
    walkTree(st).map(({ node: n }) => [
      n.id, n.title, n.role, n.parentId || '—', n.status, (n.writeSet || []).join(';') || '—',
    ]),
  );
}

function cmdLease(opts, sub) {
  const ctx = resolveContext();
  requireInitialized(ctx);
  const cfg = loadConfig(ctx);
  const action = sub || 'list';

  if (action === 'list') {
    const st = readState(ctx);
    pruneLeases(st);
    const rows = Object.values(st.leases);
    if (!rows.length) { console.log('（无有效租约）'); return; }
    table(
      ['Id', '节点', '所有者', '路径', '到期'],
      rows.map((l) => [l.id, l.nodeId, l.owner || '—', (l.paths || []).join(';'), new Date(l.expiresAt).toISOString()]),
    );
    return;
  }

  if (action === 'acquire') {
    const nodeId = must(opts.node || opts.id, 'node');
    const paths = splitList(opts.write || opts.paths);
    if (!paths.length) throw new TeamError('NO_PATHS', 'acquire 需要 --write 路径 glob');
    const owner = opts.owner ? String(opts.owner) : `session:${os.userInfo().username || 'local'}`;
    const ttl = Number(opts['ttl-ms'] || cfg.leaseTtlMs || DEFAULT_TTL);
    const lease = mutate(ctx, (st) => {
      const n = mustNode(st, nodeId);
      if (n.writeSet?.length && !opts.override) {
        for (const p of paths) {
          if (!setsOverlap([p], n.writeSet)) {
            throw new TeamError('OUTSIDE_WRITESET', `路径 ${p} 不在节点 ${nodeId} 写集内`, 2, '扩大写集或 --override');
          }
        }
      }
      for (const [lid, existing] of Object.entries(st.leases)) {
        if (existing.nodeId === nodeId) continue;
        if (setsOverlap(existing.paths, paths) && !opts.override) {
          throw new TeamError('LEASE_OVERLAP', `与租约 ${lid}（节点 ${existing.nodeId}）写集重叠`, 3);
        }
      }
      for (const [lid, existing] of Object.entries(st.leases)) {
        if (existing.nodeId === nodeId) delete st.leases[lid];
      }
      const id = `L-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
      const rec = {
        id, nodeId, owner, paths,
        reason: opts.reason ? String(opts.reason) : `work on ${nodeId}`,
        createdAt: nowIso(),
        expiresAt: Date.now() + ttl,
      };
      st.leases[id] = rec;
      if (n.status === '草稿' || n.status === '就绪') n.status = '进行中';
      n.updatedAt = nowIso();
      appendEvent(ctx, { event: 'lease.acquire', id, nodeId, paths });
      return rec;
    });
    console.log(`租约已发放 ${lease.id}`);
    console.log(`  节点：${lease.nodeId} · 路径：${lease.paths.join('; ')}`);
    console.log(`  到期：${new Date(lease.expiresAt).toISOString()}`);
    return;
  }

  if (action === 'renew') {
    const nodeId = must(opts.node || opts.id, 'node');
    const ttl = Number(opts['ttl-ms'] || cfg.leaseTtlMs || DEFAULT_TTL);
    const exp = mutate(ctx, (st) => {
      const lease = Object.values(st.leases).find((l) => l.nodeId === nodeId);
      if (!lease) throw new TeamError('NO_LEASE', `节点 ${nodeId} 没有租约`);
      lease.expiresAt = Date.now() + ttl;
      appendEvent(ctx, { event: 'lease.renew', id: lease.id, nodeId });
      return lease.expiresAt;
    });
    console.log(`已续约 ${nodeId} → ${new Date(exp).toISOString()}`);
    return;
  }

  if (action === 'release') {
    const nodeId = must(opts.node || opts.id, 'node');
    mutate(ctx, (st) => {
      let n = 0;
      for (const [lid, l] of Object.entries(st.leases)) {
        if (l.nodeId === nodeId || lid === nodeId) { delete st.leases[lid]; n += 1; }
      }
      if (!n) throw new TeamError('NO_LEASE', `没有可释放的租约：${nodeId}`);
      appendEvent(ctx, { event: 'lease.release', nodeId });
    });
    console.log(`已释放租约：${nodeId}`);
    return;
  }

  throw new TeamError('BAD_USAGE', `lease 子命令：list|acquire|renew|release（收到：${action}）`);
}

function cmdIntegrate(opts, sub) {
  const ctx = resolveContext();
  requireInitialized(ctx);
  const cfg = loadConfig(ctx);
  const action = sub || 'list';

  if (action === 'list') {
    const st = readState(ctx);
    if (!st.integrateQueue.length) { console.log('合入队列为空'); return; }
    table(
      ['#', '节点', '状态', '入队时间', '备注'],
      st.integrateQueue.map((q, i) => [String(i + 1), q.nodeId, q.status, q.enqueuedAt, q.note || '']),
    );
    return;
  }

  if (action === 'enqueue') {
    const nodeId = must(opts.node || opts.id, 'node');
    mutate(ctx, (st) => {
      mustNode(st, nodeId);
      if (st.integrateQueue.some((q) => q.nodeId === nodeId && q.status === 'queued')) {
        throw new TeamError('DUP_QUEUE', `${nodeId} 已在合入队列`);
      }
      st.nodes[nodeId].status = '待合入';
      st.nodes[nodeId].updatedAt = nowIso();
      st.integrateQueue.push({
        nodeId,
        status: 'queued',
        gate: cfg.gateCommand || '',
        enqueuedAt: nowIso(),
        note: opts.note ? String(opts.note) : '',
      });
      appendEvent(ctx, { event: 'integrate.enqueue', nodeId });
    });
    console.log(`已入队合入：${nodeId}`);
    return;
  }

  if (action === 'accept') {
    const st0 = readState(ctx);
    const head = st0.integrateQueue.find((q) => q.status === 'queued');
    const nodeId = opts.node || opts.id || head?.nodeId;
    if (!nodeId) throw new TeamError('EMPTY_QUEUE', '合入队列为空');

    if (cfg.gateCommand && !opts['skip-gate']) {
      const logFile = path.join(ctx.localDir, 'logs', `gate-${Date.now().toString(36)}.log`);
      console.log(`运行门禁：${cfg.gateCommand}`);
      const gateResult = runShellToLog(cfg.gateCommand, ctx.controlRoot, logFile);
      if (gateResult.status !== 0) {
        mutate(ctx, (st) => {
          const item = st.integrateQueue.find((q) => q.nodeId === nodeId);
          if (item) {
            item.status = 'gate-failed';
            item.gate = cfg.gateCommand;
            item.note = `门禁失败 exit ${gateResult.status}`;
          }
          if (st.nodes[nodeId]) {
            st.nodes[nodeId].status = '阻塞';
            st.nodes[nodeId].blocker = `gate failed: ${cfg.gateCommand}`;
            st.nodes[nodeId].updatedAt = nowIso();
          }
          appendEvent(ctx, { event: 'integrate.gate_failed', nodeId, exit: gateResult.status });
        });
        throw new TeamError('GATE_FAILED', `门禁失败（exit ${gateResult.status}）`, 3, logFile);
      }
    } else if (!cfg.gateCommand) {
      console.log('（未配置 gateCommand，跳过门禁）');
    }

    mutate(ctx, (st) => {
      const idx = st.integrateQueue.findIndex((q) => q.nodeId === nodeId && (q.status === 'queued' || q.status === 'gate-failed'));
      if (idx === -1) throw new TeamError('NOT_IN_QUEUE', `${nodeId} 不在合入队列`);
      st.integrateQueue[idx].status = 'accepted';
      st.integrateQueue[idx].acceptedAt = nowIso();
      const n = mustNode(st, nodeId);
      n.status = '已完成';
      n.blocker = null;
      n.updatedAt = nowIso();
      for (const [lid, l] of Object.entries(st.leases)) {
        if (l.nodeId === nodeId) delete st.leases[lid];
      }
      appendEvent(ctx, { event: 'integrate.accept', nodeId });
    });
    console.log(`已合入接受：${nodeId}`);
    return;
  }

  if (action === 'reject') {
    const nodeId = must(opts.node || opts.id, 'node');
    const reason = must(opts.reason, 'reason');
    mutate(ctx, (st) => {
      const idx = st.integrateQueue.findIndex((q) => q.nodeId === nodeId && q.status === 'queued');
      if (idx === -1) throw new TeamError('NOT_IN_QUEUE', `${nodeId} 不在合入队列`);
      st.integrateQueue[idx].status = 'rejected';
      st.integrateQueue[idx].note = reason;
      const n = mustNode(st, nodeId);
      n.status = '阻塞';
      n.blocker = reason;
      n.updatedAt = nowIso();
      appendEvent(ctx, { event: 'integrate.reject', nodeId, reason });
    });
    console.log(`已打回：${nodeId} — ${reason}`);
    return;
  }

  throw new TeamError('BAD_USAGE', 'integrate 子命令：list|enqueue|accept|reject');
}

function cmdEngage(opts, sub) {
  const ctx = resolveContext();
  requireInitialized(ctx);
  const action = sub || 'schema';

  if (action === 'schema') {
    jsonOut({
      version: ENGAGE_SCHEMA_VERSION,
      statuses: ENGAGE_STATUSES,
      note: 'Phase A schema stub — full handoff Phase D',
      example: createEngageStub({ title: '示例外包', toHost: 'codex' }),
    });
    return;
  }

  if (action === 'new') {
    const title = must(opts.title, 'title');
    const id = mutate(ctx, (st) => {
      const eid = opts.id ? String(opts.id) : nextEngageId(st);
      if (st.engagements[eid]) throw new TeamError('DUP_ENGAGE', `外包卡已存在：${eid}`);
      const stub = createEngageStub({
        id: eid,
        title,
        toHost: opts.to || 'generic',
        fromHost: opts.from || 'dsh',
        write: splitList(opts.write),
        nodeId: opts.node || null,
      });
      st.engagements[eid] = stub;
      const dir = path.join(ctx.teamDir, 'engagements', eid);
      ensureDir(dir);
      atomicWrite(path.join(dir, 'BRIEF.md'), `# ${eid} · ${title}\n\n> Phase A stub\n`);
      writeJson(path.join(dir, 'meta.json'), stub);
      appendEvent(ctx, { event: 'engage.new', id: eid });
      return eid;
    });
    console.log(`已创建外包卡 stub：${id}`);
    return;
  }

  if (action === 'list') {
    const st = readState(ctx);
    const rows = Object.values(st.engagements);
    if (!rows.length) { console.log('（无外包卡）'); return; }
    table(
      ['Id', '标题', '状态', '接包宿主'],
      rows.map((e) => [e.id, e.title, e.state || e.status, e.host || e.toHost || '—']),
    );
    return;
  }

  throw new TeamError('BAD_USAGE', 'engage 子命令：schema|new|list');
}

function cmdDoctor() {
  const ctx = resolveContext();
  requireInitialized(ctx);
  const cfg = loadConfig(ctx);
  const issues = [];
  const st = readState(ctx);
  pruneLeases(st);

  if (st.schema !== BOARD_SCHEMA) issues.push(`board schema=${st.schema}（期望 ${BOARD_SCHEMA}）`);
  if (!Object.values(st.nodes).some((n) => n.role === 'L1')) issues.push('缺少 L1 项目经理节点');
  for (const n of Object.values(st.nodes)) {
    if (!ROLES.includes(n.role)) issues.push(`节点 ${n.id} 角色非法：${n.role}`);
    if (!NODE_STATUSES.includes(n.status)) issues.push(`节点 ${n.id} 状态非法：${n.status}`);
    if (n.parentId && !st.nodes[n.parentId]) issues.push(`节点 ${n.id} 父节点缺失：${n.parentId}`);
  }
  issues.push(...checkLeaseOverlaps(st));
  if (!fs.existsSync(path.join(ctx.teamDir, 'tools', 'team.mjs'))) issues.push('缺少 .team/tools/team.mjs');
  if (!fs.existsSync(path.join(ctx.teamDir, 'CHARTER.md'))) issues.push('缺少 CHARTER.md');
  if (!cfg.gateCommand) issues.push('未配置 gateCommand（integrate accept 将跳过门禁）');

  if (issues.length) {
    console.log(`doctor：发现 ${issues.length} 个问题`);
    issues.forEach((x) => console.log(`  - ${x}`));
    process.exitCode = 1;
  } else {
    console.log('doctor：OK');
    console.log(`  节点 ${Object.keys(st.nodes).length} · 租约 ${Object.keys(st.leases).length} · 合入队列 ${st.integrateQueue.length}`);
  }
}

function cmdRun() {
  console.log('team run：Phase A 未实现完整派单/执行闭环。');
  console.log('请用：team plan / team lease acquire / team integrate …');
  console.log('完整 L3 执行会话编排见阶段 B（DSH skill）。');
}

function cmdHelp() {
  console.log(`project-team CLI (Phase A)

用法:
  team init [--gate <cmd>] [--base <branch>] [--project <name>]
  team init --tools-only
  team status [--json]
  team plan [--seed|--reset|--confirm] [--add --title <t> --role L1|L2|L3 --parent <id> --write <globs>]
  team lease list|acquire|renew|release
  team integrate list|enqueue|accept|reject
  team engage schema|new|list
  team doctor
  team run

English:
  team init --gate "npm test"
  team status --json
  team plan --seed
  team lease acquire --node N-003 --write "src/**"
  team integrate enqueue --node N-005 && team integrate accept
  team doctor
`);
}

function main(argv) {
  const args = parseArgs(argv);
  const cmd = args._[0] || 'help';
  const rest = args._.slice(1);
  try {
    switch (cmd) {
      case 'init': cmdInit(args); break;
      case 'status': cmdStatus(args); break;
      case 'plan': cmdPlan(args); break;
      case 'lease': cmdLease({ ...args, _: rest.slice(1) }, rest[0]); break;
      case 'integrate': cmdIntegrate({ ...args, _: rest.slice(1) }, rest[0]); break;
      case 'engage': cmdEngage({ ...args, _: rest.slice(1) }, rest[0]); break;
      case 'doctor': cmdDoctor(); break;
      case 'run': cmdRun(); break;
      case 'help': case '--help': case '-h': cmdHelp(); break;
      default: throw new TeamError('UNKNOWN_CMD', `未知命令：${cmd}`, 2, 'team help');
    }
  } catch (e) {
    if (e instanceof TeamError) {
      console.error(`错误[${e.code}]：${e.message}`);
      if (e.hint) console.error(`提示：${e.hint}`);
      process.exit(e.exit);
    }
    console.error(e.stack || e.message || e);
    process.exit(1);
  }
}

main(process.argv.slice(2));
