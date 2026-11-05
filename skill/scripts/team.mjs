#!/usr/bin/env node
/**
 * Phase A team CLI — init | status | plan | run(stub)
 * Truth: .team/ ; status --json for ai-pet
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addNode, loadBoard, saveBoard, treeLines, setState } from '../../src/board.mjs';
import { acquire, release, loadLeases } from '../../src/lease.mjs';
import { enqueue, runHead, loadQueue } from '../../src/gate.mjs';
import { buildStatusJson } from '../../src/status-json.mjs';
import { ensureEngagements } from '../../src/engage-schema.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function findRepo(cwd = process.cwd()) {
  let d = cwd;
  for (;;) {
    if (fs.existsSync(path.join(d, '.git')) || fs.existsSync(path.join(d, '.team'))) return d;
    const parent = path.dirname(d);
    if (parent === d) return cwd;
    d = parent;
  }
}

function teamDir(repo) {
  return path.join(repo, '.team');
}

function usage() {
  console.log(`team <command>
  init [--force]
  status [--json]
  plan "<goal>"
  run          (Phase A stub — use claim/submit flow in later phases)
  lease-acquire --owner <id> --paths a,b [--reason ...]
  lease-release --owner <id>
  integrate-enqueue --node <id> [--gate cmd]
  integrate-run
`);
}

function cmdInit(repo, args) {
  const td = teamDir(repo);
  if (fs.existsSync(td) && !args.includes('--force')) {
    console.log('.team already exists');
    return;
  }
  fs.mkdirSync(td, { recursive: true });
  const board = { version: 2, nodes: [] };
  addNode(board, { id: 'pm', title: '决策者', role: 'L1_pm', state: 'ready' });
  saveBoard(td, board);
  ensureEngagements(td);
  fs.writeFileSync(
    path.join(td, 'charter.json'),
    JSON.stringify({ confirmed: false, title: path.basename(repo), goal: '' }, null, 2) + '\n',
  );
  fs.writeFileSync(
    path.join(td, 'CHARTER.md'),
    `# 章程\n\n目标：（待填）\n\n非目标：\n\n验收：\n`,
  );
  console.log('initialized', td);
}

function cmdStatus(repo, args) {
  const td = teamDir(repo);
  if (!fs.existsSync(td)) {
    console.error('no .team — run team init');
    process.exitCode = 1;
    return;
  }
  if (args.includes('--json')) {
    console.log(JSON.stringify(buildStatusJson(repo, td), null, 2));
    return;
  }
  const board = loadBoard(td);
  const charter = JSON.parse(fs.readFileSync(path.join(td, 'charter.json'), 'utf8'));
  console.log(`仓库: ${repo}`);
  console.log(`章程确认: ${charter.confirmed}  目标: ${charter.goal || '(空)'}`);
  console.log('组织树:');
  console.log(treeLines(board) || '(空)');
  const leases = loadLeases(td).leases || [];
  console.log(`租约: ${leases.length}`);
  const q = loadQueue(td).items || [];
  console.log(`合入队列: ${q.length}`);
  const eng = ensureEngagements(td).items || [];
  console.log(`外包卡: ${eng.length}`);
}

function cmdPlan(repo, goal) {
  const td = teamDir(repo);
  if (!fs.existsSync(td)) cmdInit(repo, []);
  const board = loadBoard(td);
  const charter = JSON.parse(fs.readFileSync(path.join(td, 'charter.json'), 'utf8'));
  charter.goal = goal;
  charter.title = path.basename(repo);
  charter.confirmed = false;
  fs.writeFileSync(path.join(td, 'charter.json'), JSON.stringify(charter, null, 2) + '\n');
  const streams = [
    { id: 'ws-select', title: '选型', role: 'L2_workstream' },
    { id: 'ws-req', title: '需求分析', role: 'L2_workstream' },
    { id: 'ws-sched', title: '工期排期', role: 'L2_workstream' },
  ];
  for (const s of streams) {
    if (!board.nodes.some((n) => n.id === s.id)) {
      addNode(board, { ...s, parentId: 'pm', state: 'ready' });
    }
  }
  saveBoard(td, board);
  console.log('已规划团队（待赞助人确认章程）:');
  console.log(treeLines(board));
  console.log('确认后请将 .team/charter.json 的 confirmed 设为 true');
}

function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const repo = findRepo();
  if (!cmd || cmd === '-h' || cmd === '--help') return usage();
  if (cmd === 'init') return cmdInit(repo, args.slice(1));
  if (cmd === 'status') return cmdStatus(repo, args.slice(1));
  if (cmd === 'plan') {
    const goal = args.slice(1).join(' ').replace(/^["']|["']$/g, '');
    if (!goal) {
      console.error('usage: team plan "<goal>"');
      process.exitCode = 1;
      return;
    }
    return cmdPlan(repo, goal);
  }
  if (cmd === 'run') {
    console.log('Phase A: team run 尚未实现自动推进；请用 status 查看看板，后续 Phase B 接通 DSH。');
    return;
  }
  if (cmd === 'lease-acquire') {
    const owner = argVal(args, '--owner');
    const paths = (argVal(args, '--paths') || '').split(',').filter(Boolean);
    const reason = argVal(args, '--reason') || '';
    const lease = acquire(teamDir(repo), { ownerId: owner, paths, reason });
    console.log(JSON.stringify(lease, null, 2));
    return;
  }
  if (cmd === 'lease-release') {
    release(teamDir(repo), argVal(args, '--owner'));
    console.log('released');
    return;
  }
  if (cmd === 'integrate-enqueue') {
    const item = enqueue(
      teamDir(repo),
      argVal(args, '--node'),
      argVal(args, '--gate') || 'node -e "process.exit(0)"',
    );
    console.log(JSON.stringify(item, null, 2));
    return;
  }
  if (cmd === 'integrate-run') {
    const item = runHead(teamDir(repo), repo);
    console.log(JSON.stringify(item, null, 2));
    if (item?.state === 'accepted') {
      const board = loadBoard(teamDir(repo));
      try {
        setState(board, item.nodeId, 'done');
        saveBoard(teamDir(repo), board);
      } catch {
        /* node may be synthetic in tests */
      }
    }
    return;
  }
  usage();
  process.exitCode = 1;
}

function argVal(args, flag) {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : '';
}

main();
