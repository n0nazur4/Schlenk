/**
 * 能力与成本感知派工：按「能力匹配 > 额度余量 > 单价」为工单挑选宿主。
 *
 * - 宿主档案与价目表：<repo>/.team/hosts.json（首次使用写入默认值，可手改）
 * - 额度来源：AI 桌宠（ai-pet）落盘的渠道快照 state.json（只读，不联网、不碰密钥）。
 *   路径优先级：TEAM_QUOTA_FILE > hosts.json quotaFile > %APPDATA%/AI 桌宠/state.json
 * - 输出：选中的宿主、一行理由与完整排名，供 dispatch-proof 留痕。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadScores, classifyTask, historyFor, historyBoost, DEFAULT_SCORES } from './host-scores.mjs';

/** 默认宿主档案：tags 是擅长领域关键词，provider 对应 ai-pet 渠道 id。 */
export const DEFAULT_HOSTS = {
  version: 1,
  quotaFile: '',
  /** 建 Worker 工作树时从主仓链接过去的未跟踪大目录（相对代码仓根），如 ["assets/robots"] */
  worktreeLinks: [],
  hosts: {
    codex: {
      label: 'Codex',
      provider: 'codex',
      tags: ['后端', '线程', '并发', '重构', '测试', '打包', '构建', '性能', 'bug', '修复', 'backend', 'refactor', 'test', 'build', 'node', 'python'],
      context: 400000,
      canOpenWindow: false,
      parallel: 2,
      model: { id: 'gpt-5-codex', inPrice: 1.25, outPrice: 10, currency: 'USD', unit: '1M tokens' },
    },
    cursor: {
      label: 'Cursor',
      provider: 'cursor',
      tags: ['ui', '界面', '前端', '交互', '可视化', '布局', '样式', '设计', '向导', '面板', 'frontend', 'react', 'qt'],
      context: 200000,
      canOpenWindow: true,
      parallel: 2,
      model: { id: 'cursor-auto', inPrice: 0, outPrice: 0, currency: 'USD', unit: '订阅' },
    },
    zcode: {
      label: 'Zcode（智谱 GLM）',
      provider: 'zhipu',
      tags: ['渲染', '3d', '图形', '文档', '文案', '翻译', '批量', 'render', 'docs'],
      context: 200000,
      canOpenWindow: false,
      parallel: 2,
      model: { id: 'glm-5', inPrice: 0, outPrice: 0, currency: 'CNY', unit: 'Coding Plan' },
      // Coding Plan 周积分之外的手工额度（ai-pet 快照看不到）；tokens 用完把它改成 0
      manualQuota: [{ name: '免费体验套餐', tokens: 300000000, free: true }],
    },
    dsh: {
      label: 'DSH（DeepSeek）',
      provider: 'deepseek',
      tags: ['小改动', '多处', '脚本', '配置', '启动', '路径', '兜底', 'cli', 'script', 'config'],
      context: 128000,
      canOpenWindow: true,
      parallel: 2,
      model: { id: 'deepseek-chat', inPrice: 2, outPrice: 8, currency: 'CNY', unit: '1M tokens' },
    },
    claude: {
      label: 'Claude Code（中转站）',
      provider: 'relay',
      tags: ['架构', '设计', '审查', '疑难', '多文件', '规划', 'review', 'architecture'],
      context: 1000000,
      canOpenWindow: false,
      parallel: 1,
      model: { id: 'claude-opus', inPrice: 5, outPrice: 25, currency: 'USD', unit: '1M tokens' },
    },
  },
  /** 汇率：把单价折成同一币种比较 */
  fx: { USD: 7.2, CNY: 1 },
  /** 低于该余额（CNY 折算）视为额度不足 */
  lowBalanceCny: 5,
  /** 窗口用量（%）达到该值视为额度耗尽，直到 resetAt */
  windowCutoffPercent: 95,
  /** 快照超过该分钟数视为陈旧，额度按「未知」处理 */
  staleMinutes: 180,
};

const QUOTA_ERROR_RE = /\b403\b|额度|余额不足|quota|insufficient|rate.?limit|预扣费|credit/i;

export function isQuotaError(text) {
  return QUOTA_ERROR_RE.test(String(text || ''));
}

function hostsFile(td) {
  return path.join(td, 'hosts.json');
}

/** 读宿主档案；不存在时写入默认值（便于用户直接编辑）。 */
export function loadHosts(td) {
  const file = hostsFile(td);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(td, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(DEFAULT_HOSTS, null, 2) + '\n', 'utf8');
    return structuredClone(DEFAULT_HOSTS);
  }
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  return {
    ...structuredClone(DEFAULT_HOSTS),
    ...data,
    hosts: { ...structuredClone(DEFAULT_HOSTS.hosts), ...(data.hosts || {}) },
  };
}

function defaultQuotaFile() {
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'AI 桌宠', 'state.json');
}

/** 读 ai-pet 快照：返回 providerId → snapshot；读不到返回 {}。 */
export function loadQuotaSnapshots(cfg = {}) {
  const file = process.env.TEAM_QUOTA_FILE || cfg.quotaFile || defaultQuotaFile();
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { file, snapshots: data.snapshots || {} };
  } catch {
    return { file, snapshots: {} };
  }
}

/**
 * 把一个渠道快照折算成额度状态。
 * @returns {{state:'ok'|'low'|'exhausted'|'unknown', headroom:number, note:string}}
 *   headroom ∈ [0,1]：剩余比例（余额类按阈值的倍数折算）
 */
export function quotaState(snap, cfg, now = Date.now()) {
  if (!snap) return { state: 'unknown', headroom: 0.5, note: '无快照' };
  if (!snap.ok) return { state: 'unknown', headroom: 0.4, note: `快照失败：${String(snap.error || '').slice(0, 40)}` };
  const ageMin = snap.at ? (now - snap.at) / 60000 : Infinity;
  const stale = snap.stale || ageMin > cfg.staleMinutes;
  const windows = Array.isArray(snap.windows) ? snap.windows : [];
  let worst = null;
  for (const w of windows) {
    const used = Number(w.usedPercent ?? w.percent);
    if (!Number.isFinite(used)) continue;
    const resetMs = w.resetAt ? Number(w.resetAt) * (Number(w.resetAt) < 1e12 ? 1000 : 1) : null;
    if (resetMs && resetMs < now) continue;               // 已过重置时间的窗口不算
    if (!worst || used > worst.used) worst = { used, label: w.label || w.name || '窗口', resetMs };
  }
  if (worst) {
    const headroom = Math.max(0, (100 - worst.used) / 100);
    if (worst.used >= cfg.windowCutoffPercent) {
      const until = worst.resetMs ? new Date(worst.resetMs).toLocaleString('zh-CN', { hour12: false }) : '重置前';
      return { state: 'exhausted', headroom: 0, note: `${worst.label}已用 ${Math.round(worst.used)}%，${until}恢复` };
    }
    return { state: stale ? 'unknown' : worst.used >= 80 ? 'low' : 'ok', headroom, note: `${worst.label}已用 ${Math.round(worst.used)}%${stale ? '（快照陈旧）' : ''}` };
  }
  const bal = Number(snap.balance);
  if (Number.isFinite(bal)) {
    const cny = bal * (cfg.fx[snap.currency] || 1);
    const headroom = Math.min(1, cny / (cfg.lowBalanceCny * 10));
    const note = `余额 ${bal.toFixed(2)} ${snap.currency || ''}`.trim() + (stale ? '（快照陈旧）' : '');
    if (cny < cfg.lowBalanceCny) return { state: 'exhausted', headroom: 0, note: `${note}，低于阈值` };
    return { state: stale ? 'unknown' : cny < cfg.lowBalanceCny * 3 ? 'low' : 'ok', headroom, note };
  }
  return { state: stale ? 'unknown' : 'ok', headroom: 0.6, note: '有效（无余额字段）' };
}

/**
 * 宿主额度：合并 ai-pet 渠道快照（provider / providers）与手工额度（manualQuota），
 * 取余量最好的一份——任一来源有额度即可派。免费额度标记 free，用于成本归零。
 */
export function hostQuota(host, snapshots, cfg, now = Date.now()) {
  const sources = [];
  const ids = [...(host.providers || []), ...(host.provider ? [host.provider] : [])];
  for (const id of [...new Set(ids)]) {
    sources.push({ ...quotaState(snapshots[id], cfg, now), source: id, free: false });
  }
  for (const m of host.manualQuota || []) {
    const tokens = Number(m.tokens) || 0;
    const ok = tokens > 0;
    sources.push({
      state: ok ? 'ok' : 'exhausted',
      headroom: ok ? Math.min(1, tokens / 5e7) : 0,
      note: ok ? `${m.name}约 ${(tokens / 1e8).toFixed(1)} 亿 token` : `${m.name}已用完`,
      source: m.name,
      free: !!m.free,
    });
  }
  if (!sources.length) return { state: 'unknown', headroom: 0.5, note: '未配置额度来源', free: false, all: [] };
  const rank = { ok: 3, low: 2, unknown: 1, exhausted: 0 };
  sources.sort((a, b) => (rank[b.state] - rank[a.state]) || (b.free - a.free) || (b.headroom - a.headroom));
  const best = sources[0];
  const others = sources.slice(1).filter((x) => x.state === 'exhausted').map((x) => x.note);
  return {
    ...best,
    note: best.note + (others.length ? `（另：${others.join('；')}）` : ''),
    all: sources,
  };
}

/** 能力匹配：工单文字命中宿主 tags 的个数（大小写不敏感）。 */
export function capabilityScore(host, text) {
  const t = String(text || '').toLowerCase();
  let hits = 0;
  const matched = [];
  for (const tag of host.tags || []) {
    if (tag && t.includes(String(tag).toLowerCase())) { hits += 1; matched.push(tag); }
  }
  return { hits, matched };
}

/** 估算工单成本（CNY）：按目标文字长度粗估输入输出 token。 */
export function estimateCostCny(host, text, cfg) {
  const m = host.model || {};
  const len = String(text || '').length;
  const inTok = 60000 + len * 400;                         // 读仓 + 上下文
  const outTok = 8000 + len * 60;                          // 改动与回写
  const fx = cfg.fx[m.currency] || 1;
  return ((inTok * (m.inPrice || 0) + outTok * (m.outPrice || 0)) / 1e6) * fx;
}

/**
 * 为一张工单挑宿主。
 * @param {object} p
 * @param {string} p.td        .team 目录
 * @param {string} p.text      标题 + 目标
 * @param {string[]} [p.exclude] 不考虑的宿主（如刚因额度失败的）
 * @param {Record<string,number>} [p.load] 本批已分配到各宿主的工单数（并行打散）
 * @param {{snapshots:object}} [p.quota] 预读的额度快照（测试注入）
 */
export function routeHost({ td, text, exclude = [], load = {}, quota, now = Date.now() }) {
  const cfg = loadHosts(td);
  const q = quota || loadQuotaSnapshots(cfg);
  // 历史成绩：标题/目标归类后按「宿主 × 类别」平滑打分，样本少时影响小
  const scores = loadScores(td);
  const category = classifyTask(text);
  const prior = scores.prior || DEFAULT_SCORES.prior;
  const ranking = [];
  for (const [id, host] of Object.entries(cfg.hosts)) {
    if (exclude.includes(id)) continue;
    const cap = capabilityScore(host, text);
    const quotaInfo = hostQuota(host, q.snapshots, cfg, now);
    const cost = quotaInfo.free ? 0 : estimateCostCny(host, text, cfg);
    // 并发打满（本批已派数 ≥ parallel）后大幅降分：先分散给别的宿主，全满才回落
    const used = load[id] || 0;
    const cap0 = Math.max(1, host.parallel || 1);
    const busy = used >= cap0 ? 100 : used / cap0;
    const hist = historyFor(scores, id, category.id);
    const histBonus = historyBoost(hist, prior);
    const score =
      cap.hits * 10 +
      quotaInfo.headroom * 6 +
      (quotaInfo.state === 'low' ? -4 : 0) +
      (quotaInfo.state === 'unknown' ? -1 : 0) -
      Math.min(cost, 20) * 0.3 -
      busy * 8 +
      histBonus;
    ranking.push({
      host: id,
      label: host.label,
      eligible: quotaInfo.state !== 'exhausted',
      score: Math.round(score * 10) / 10,
      matched: cap.matched,
      quota: quotaInfo,
      costCny: Math.round(cost * 100) / 100,
      model: host.model?.id || '',
      history: {
        category: category.id,
        label: category.label,
        n: hist.n,
        good: hist.good,
        smoothed: Math.round(hist.smoothed * 100) / 100,
        boost: histBonus,
      },
    });
  }
  ranking.sort((a, b) => (b.eligible - a.eligible) || (b.score - a.score));
  const pick = ranking.find((r) => r.eligible);
  if (!pick) {
    const err = new Error('没有额度可用的宿主：' + ranking.map((r) => `${r.host}(${r.quota.note})`).join('；'));
    err.code = 'NO_HOST';
    throw err;
  }
  const skipped = ranking.filter((r) => !r.eligible).map((r) => `${r.host}：${r.quota.note}`);
  const histLine = pick.history.n
    ? `，历史 ${pick.history.label} 类 ${pick.history.good}/${pick.history.n} 次达标`
    : '';
  const reason =
    `选 ${pick.label}：擅长[${pick.matched.join('、') || '通用'}]${histLine}，${pick.quota.note}，预估 ¥${pick.costCny}` +
    (skipped.length ? `；跳过 ${skipped.join('，')}` : '');
  return { host: pick.host, reason, ranking, quotaFile: q.file, category };
}
