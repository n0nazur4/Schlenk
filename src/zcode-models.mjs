/**
 * Zcode model record inside `.team/decision.json`.
 *
 * The Agent tool cannot take a model. A worker model is a
 * `.zcode/agents/pm-worker.md` frontmatter (`model`, optional
 * `thoughtLevel`). The live parent session cannot switch models:
 * the router model is only recorded and later written as one line
 * on `team router handoff` for the successor.
 *
 * Model strings are stored whole. Do not split providerId / modelId.
 */
import fs from 'node:fs';
import path from 'node:path';

/** Frontmatter rejects these aliases. Real ids that merely contain the word are kept. */
export const FORBIDDEN_ZCODE_MODELS = Object.freeze([
  'inherit',
  'main',
  'sonnet',
  'opus',
  'haiku',
]);

export const PM_WORKER_TYPE = 'pm-worker';
export const PM_WORKER_REL = '.zcode/agents/pm-worker.md';

const FORBIDDEN = new Set(FORBIDDEN_ZCODE_MODELS);

function bad(message) {
  const err = new Error(message);
  err.code = 'BAD_DECISION';
  throw err;
}

export function assertModelString(model) {
  if (typeof model !== 'string' || model.length === 0) bad('model 不能为空');
  if (/[\r\n]/.test(model)) bad('model 必须是一行');
  if (FORBIDDEN.has(model.trim().toLowerCase())) {
    bad('model 不能是 inherit、main、sonnet、opus、haiku');
  }
  return model;
}

function assertThought(thought) {
  if (typeof thought !== 'string' || thought.length === 0) bad('thoughtLevel 不能为空');
  if (/[\r\n]/.test(thought)) bad('thoughtLevel 必须是一行');
  return thought;
}

/** Keep `model` whole. Drop a providerId/modelId split. */
export function slotFromRaw(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (typeof raw.model !== 'string' || raw.model.length === 0) return null;
  const slot = { model: raw.model };
  if (typeof raw.thoughtLevel === 'string' && raw.thoughtLevel.length > 0) {
    slot.thoughtLevel = raw.thoughtLevel;
  }
  return slot;
}

export function readZcode(rawZcode) {
  if (!rawZcode || typeof rawZcode !== 'object' || Array.isArray(rawZcode)) return null;
  const router = slotFromRaw(rawZcode.router);
  const worker = slotFromRaw(rawZcode.worker);
  if (!router && !worker) return null;
  const out = {};
  if (router) out.router = router;
  if (worker) out.worker = worker;
  return out;
}

export function loadZcode(td) {
  const file = path.join(td, 'decision.json');
  if (!fs.existsSync(file)) return null;
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  return readZcode(raw.zcode);
}

export function workerAgentPath(repo) {
  return path.join(repo, '.zcode', 'agents', `${PM_WORKER_TYPE}.md`);
}

export function workerAgentExists(repo) {
  return fs.existsSync(workerAgentPath(repo));
}

function yamlQuote(value) {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Frontmatter fields: `model`, and `thoughtLevel` only when set. */
export function renderWorkerAgent(slot) {
  const lines = ['---', `model: ${yamlQuote(slot.model)}`];
  if (slot.thoughtLevel) lines.push(`thoughtLevel: ${yamlQuote(slot.thoughtLevel)}`);
  lines.push('---', '');
  return lines.join('\n');
}

export function writeWorkerAgent(repo, slot) {
  const file = workerAgentPath(repo);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, renderWorkerAgent(slot), 'utf8');
  return file;
}

export function removeWorkerAgent(repo) {
  const file = workerAgentPath(repo);
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

function resolveSlot(current, { clear, model, thought, label }) {
  if (clear) return null;
  const hasModel = model != null;
  const hasThought = thought != null;
  if (!hasModel && !hasThought) return current || null;
  if (hasModel) {
    const slot = { model: assertModelString(model) };
    if (hasThought) slot.thoughtLevel = assertThought(thought);
    return slot;
  }
  if (!current) bad(`先写 ${label} 的 model，再写 thoughtLevel`);
  return { model: current.model, thoughtLevel: assertThought(thought) };
}

function rejectClearAndSet(clear, model, thought, label) {
  if (clear && (model != null || thought != null)) bad(`不能同时写和清 ${label} 模型`);
}

/**
 * Merge router/worker model flags into the stored zcode object.
 * Writes or deletes `.zcode/agents/pm-worker.md` only when the worker slot changes.
 * @returns {object|null}
 */
export function updateZcodeModels(repo, rawZcode, opts = {}) {
  rejectClearAndSet(opts.clearZcodeRouter, opts.zcodeRouterModel, opts.zcodeRouterThought, 'Router');
  rejectClearAndSet(opts.clearZcodeWorker, opts.zcodeWorkerModel, opts.zcodeWorkerThought, 'Worker');

  const current = readZcode(rawZcode) || {};
  const router = resolveSlot(current.router, {
    clear: !!opts.clearZcodeRouter,
    model: opts.zcodeRouterModel,
    thought: opts.zcodeRouterThought,
    label: 'Router',
  });
  const worker = resolveSlot(current.worker, {
    clear: !!opts.clearZcodeWorker,
    model: opts.zcodeWorkerModel,
    thought: opts.zcodeWorkerThought,
    label: 'Worker',
  });

  const workerTouched = !!opts.clearZcodeWorker
    || opts.zcodeWorkerModel != null
    || opts.zcodeWorkerThought != null;
  if (workerTouched) {
    if (worker) writeWorkerAgent(repo, worker);
    else removeWorkerAgent(repo);
  }

  const stored = {};
  if (router) stored.router = router;
  if (worker) stored.worker = worker;
  return Object.keys(stored).length ? stored : null;
}

/** One line for the next Router. The live session cannot switch. */
export function successorRouterLine(slot) {
  if (!slot || !slot.model) return '';
  const thought = slot.thoughtLevel ? `（thoughtLevel: ${slot.thoughtLevel}）` : '';
  return `下一任 Router 模型：${slot.model}${thought}。活着的父会话切不了模型，不要热切换。`;
}
