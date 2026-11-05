/**
 * Engagement schema stub (Phase A).
 * Full out/in handoff via ai-pet is Phase D.
 */

export const ENGAGE_SCHEMA_VERSION = 1;
export const ENGAGE_STATUSES = [
  'draft',
  'out',
  'in_progress',
  'delivered',
  'accepted',
  'rejected',
];

export function nextEngageId(st) {
  let max = 0;
  for (const id of Object.keys(st.engagements || {})) {
    const m = /^E-(\d+)$/.exec(id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `E-${String(max + 1).padStart(3, '0')}`;
}

export function createEngageStub({
  id = 'E-001',
  title = '',
  toHost = 'generic',
  fromHost = 'dsh',
  write = [],
  nodeId = null,
} = {}) {
  return {
    id,
    title,
    host: toHost,
    fromHost,
    writeSet: write,
    state: 'draft',
    handoffVia: 'ai-pet',
    nodeId,
    scope: { write },
    status: 'draft', // board alias; status JSON uses `state`
    toHost,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}
