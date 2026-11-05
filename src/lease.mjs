/** Path leases with TTL — claim before parallel worktrees */
import fs from 'node:fs';
import path from 'node:path';

export function leasesPath(teamDir) {
  return path.join(teamDir, 'leases.json');
}

export function loadLeases(teamDir) {
  const p = leasesPath(teamDir);
  if (!fs.existsSync(p)) return { version: 1, leases: [] };
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

export function saveLeases(teamDir, data) {
  fs.mkdirSync(teamDir, { recursive: true });
  fs.writeFileSync(leasesPath(teamDir), JSON.stringify(data, null, 2) + '\n');
}

function overlaps(a, b) {
  for (const x of a) {
    for (const y of b) {
      if (x === y || x.startsWith(y.replace(/\*\*$/, '')) || y.startsWith(x.replace(/\*\*$/, ''))) {
        return true;
      }
      if (x.includes('*') || y.includes('*')) {
        const rx = new RegExp('^' + x.replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*') + '$');
        const ry = new RegExp('^' + y.replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*') + '$');
        if (rx.test(y.replace(/\*\*/g, 'x')) || ry.test(x.replace(/\*\*/g, 'x'))) return true;
        if (x.split('/')[0] === y.split('/')[0]) return true;
      }
    }
  }
  return false;
}

export function pruneExpired(data, now = Date.now()) {
  data.leases = data.leases.filter((l) => Date.parse(l.expiresAt) > now);
  return data;
}

export function acquire(teamDir, { ownerId, paths, reason, ttlMs = 30 * 60 * 1000 }) {
  const data = pruneExpired(loadLeases(teamDir));
  for (const l of data.leases) {
    if (l.ownerId === ownerId) continue;
    if (overlaps(l.paths, paths)) {
      const err = new Error(`lease conflict with ${l.ownerId}: ${l.reason}`);
      err.code = 'LEASE_CONFLICT';
      err.holder = l;
      throw err;
    }
  }
  const lease = {
    id: `lease-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ownerId,
    paths: [...paths],
    reason: reason || '',
    expiresAt: new Date(Date.now() + ttlMs).toISOString(),
  };
  data.leases.push(lease);
  saveLeases(teamDir, data);
  return lease;
}

export function release(teamDir, ownerId) {
  const data = loadLeases(teamDir);
  data.leases = data.leases.filter((l) => l.ownerId !== ownerId);
  saveLeases(teamDir, data);
}
