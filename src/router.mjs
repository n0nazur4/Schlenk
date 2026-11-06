/**
 * Universal Router — minimal Ticket model (host-agnostic).
 *
 * Inspired by dsh-superagent philosophy (Router shields chat; Workers report
 * into Tickets; humans only see aggregated ask-sponsor), but NOT a DSH fork:
 * persistence is plain JSON under .team/, no Harness session binding.
 *
 * Commands (via team CLI): create / list / assign / report / ask-sponsor
 */
import fs from 'node:fs';
import path from 'node:path';

export const REPORT_KINDS = Object.freeze([
  'progress',
  'waiting',
  'ready',
  'blocked',
  'failed',
  'dropped',
  'note',
  'done',
]);

const TICKETS_FILE = 'tickets.json';
const ASK_FILE = 'ask-sponsor.json';

function nowIso() {
  return new Date().toISOString();
}

function ticketsPath(td) {
  return path.join(td, TICKETS_FILE);
}

function askPath(td) {
  return path.join(td, ASK_FILE);
}

export function loadTickets(td) {
  const p = ticketsPath(td);
  if (!fs.existsSync(p)) {
    return { version: 1, tickets: [], updatedAt: null };
  }
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

export function saveTickets(td, store) {
  fs.mkdirSync(td, { recursive: true });
  store.updatedAt = nowIso();
  fs.writeFileSync(ticketsPath(td), JSON.stringify(store, null, 2) + '\n', 'utf8');
  return store;
}

function loadAskQueue(td) {
  const p = askPath(td);
  if (!fs.existsSync(p)) {
    return { version: 1, pending: [], flushed: [], updatedAt: null };
  }
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function saveAskQueue(td, q) {
  fs.mkdirSync(td, { recursive: true });
  q.updatedAt = nowIso();
  fs.writeFileSync(askPath(td), JSON.stringify(q, null, 2) + '\n', 'utf8');
  return q;
}

function nextId(store) {
  const n = store.tickets.length + 1;
  return `T-${String(n).padStart(3, '0')}`;
}

/**
 * Create a Ticket (authorized work unit).
 * @param {string} td .team dir
 * @param {{ title: string, goal?: string, nodeId?: string, mandate?: string, id?: string }} opts
 */
export function createTicket(td, opts = {}) {
  const title = (opts.title || '').trim();
  if (!title) {
    const err = new Error('ticket create requires --title');
    err.code = 'BAD_TICKET';
    throw err;
  }
  const store = loadTickets(td);
  const id = opts.id || nextId(store);
  if (store.tickets.some((t) => t.id === id)) {
    const err = new Error(`ticket already exists: ${id}`);
    err.code = 'TICKET_EXISTS';
    throw err;
  }
  const ticket = {
    id,
    title,
    goal: opts.goal || '',
    mandate: opts.mandate || 'sponsor-goal',
    nodeId: opts.nodeId || null,
    status: 'open',
    assignment: null,
    reports: [],
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  store.tickets.push(ticket);
  saveTickets(td, store);
  return ticket;
}

/**
 * List tickets, optional status filter.
 */
export function listTickets(td, { status } = {}) {
  const store = loadTickets(td);
  let tickets = store.tickets;
  if (status) tickets = tickets.filter((t) => t.status === status);
  return { version: store.version, count: tickets.length, tickets };
}

function findTicket(store, ticketId) {
  const t = store.tickets.find((x) => x.id === ticketId);
  if (!t) {
    const err = new Error(`ticket not found: ${ticketId}`);
    err.code = 'TICKET_NOT_FOUND';
    throw err;
  }
  return t;
}

/**
 * Bind Ticket → Worker (Assignment).
 */
export function assignTicket(td, { ticketId, workerId, sessionLabel } = {}) {
  if (!ticketId || !workerId) {
    const err = new Error('assign requires --id and --worker');
    err.code = 'BAD_TICKET';
    throw err;
  }
  const store = loadTickets(td);
  const t = findTicket(store, ticketId);
  t.assignment = {
    workerId,
    sessionLabel: sessionLabel || workerId,
    status: 'running',
    assignedAt: nowIso(),
  };
  t.status = 'assigned';
  t.updatedAt = nowIso();
  saveTickets(td, store);
  return t;
}

/**
 * Worker reports into the Ticket (never directly to sponsor chat).
 * If `attention` is set, enqueue for ask-sponsor aggregation.
 */
export function reportTicket(td, { ticketId, kind, summary, attention } = {}) {
  if (!ticketId || !kind) {
    const err = new Error('report requires --id and --kind');
    err.code = 'BAD_TICKET';
    throw err;
  }
  if (!REPORT_KINDS.includes(kind)) {
    const err = new Error(`invalid report kind: ${kind}; expect ${REPORT_KINDS.join('|')}`);
    err.code = 'BAD_TICKET';
    throw err;
  }
  const store = loadTickets(td);
  const t = findTicket(store, ticketId);
  const entry = {
    kind,
    summary: summary || '',
    attention: attention || null,
    at: nowIso(),
  };
  t.reports.push(entry);
  t.updatedAt = nowIso();

  if (kind === 'ready') t.status = 'ready';
  else if (kind === 'blocked') t.status = 'blocked';
  else if (kind === 'failed') t.status = 'failed';
  else if (kind === 'dropped') t.status = 'ended';
  else if (kind === 'waiting') t.status = 'waiting';
  else if (kind === 'done') t.status = 'done';
  else if (kind === 'progress') t.status = t.assignment ? 'working' : 'open';
  // 'note': append-only addendum (e.g. Router disclosures) — never clobbers the stage.

  saveTickets(td, store);

  if (attention) {
    const q = loadAskQueue(td);
    q.pending.push({
      ticketId,
      kind,
      question: attention,
      summary: summary || '',
      at: entry.at,
    });
    saveAskQueue(td, q);
  }

  return { ticket: t, report: entry };
}

/**
 * Aggregate pending attentions and (by default) flush them for the sponsor.
 * Router shields chat: Workers never call this; only L1 / Router does.
 *
 * @param {string} td
 * @param {{ flush?: boolean, peek?: boolean }} opts
 *   flush (default true): move pending → flushed and return the batch for human
 *   peek: return pending without flushing
 */
export function askSponsor(td, { flush = true, peek = false } = {}) {
  const q = loadAskQueue(td);
  const pending = [...q.pending];
  if (peek || !flush) {
    return {
      action: 'peek',
      count: pending.length,
      pending,
      message:
        pending.length === 0
          ? '无待问赞助人事项'
          : `有 ${pending.length} 项待汇总（未 flush）`,
    };
  }

  if (pending.length === 0) {
    return {
      action: 'flush',
      count: 0,
      items: [],
      message: '无待问赞助人事项',
    };
  }

  const batch = {
    flushedAt: nowIso(),
    count: pending.length,
    items: pending,
  };
  q.flushed.push(batch);
  q.pending = [];
  saveAskQueue(td, q);

  const lines = pending.map(
    (p, i) => `${i + 1}. [${p.ticketId}] ${p.question}${p.summary ? ` — ${p.summary}` : ''}`,
  );
  return {
    action: 'flush',
    count: pending.length,
    items: pending,
    batch,
    message: ['【汇总请赞助人批】', ...lines].join('\n'),
  };
}

/**
 * Person-attention queue for status --json / thin pet panel.
 * Ticket attentions + person-facing ticket stages (ready/blocked/waiting).
 */
export function buildTicketPersonQueue(td) {
  const items = [];
  const ask = loadAskQueue(td);
  const seenAsk = new Set();
  for (const p of ask.pending || []) {
    seenAsk.add(p.ticketId);
    items.push({
      kind: 'ask-sponsor',
      id: p.ticketId,
      ticketId: p.ticketId,
      summary: p.question || p.summary || '',
      question: p.question || '',
      source: 'ticket',
      waitingOn: 'sponsor',
    });
  }
  const store = loadTickets(td);
  for (const t of store.tickets || []) {
    if (!['ready', 'blocked', 'waiting'].includes(t.status)) continue;
    const last = t.reports?.length ? t.reports[t.reports.length - 1] : null;
    items.push({
      kind: `ticket-${t.status}`,
      id: t.id,
      ticketId: t.id,
      title: t.title,
      summary: last?.summary ? `${t.title}: ${last.summary}` : t.title,
      source: 'ticket',
      status: t.status,
      waitingOn: t.status === 'ready' ? 'sponsor-review' : 'sponsor',
      hasAskPending: seenAsk.has(t.id),
    });
  }
  return items;
}
