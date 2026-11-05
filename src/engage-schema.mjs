/** Engagement schema stub — full ai-pet handoff in Phase D */
import fs from 'node:fs';
import path from 'node:path';

export const ENGAGE_STATES = [
  'draft',
  'out',
  'in_progress',
  'delivered',
  'accepted',
  'rejected',
];

export function engagementsPath(teamDir) {
  return path.join(teamDir, 'engagements.json');
}

export function ensureEngagements(teamDir) {
  const p = engagementsPath(teamDir);
  if (!fs.existsSync(p)) {
    fs.mkdirSync(teamDir, { recursive: true });
    fs.writeFileSync(
      p,
      JSON.stringify({ version: 1, items: [], note: 'Phase A stub; wire ai-pet handoff in Phase D' }, null, 2) +
        '\n',
    );
  }
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

export function addDraft(teamDir, { id, title, writeSet, host }) {
  const data = ensureEngagements(teamDir);
  data.items.push({
    id,
    title,
    writeSet: writeSet || [],
    host: host || '',
    state: 'draft',
    handoffVia: 'ai-pet',
  });
  fs.writeFileSync(engagementsPath(teamDir), JSON.stringify(data, null, 2) + '\n');
  return data.items.at(-1);
}
