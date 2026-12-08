import fs from 'node:fs';
import path from 'node:path';

const counters = new Map([
  ['dispatch', 'dispatches'], ['reroute', 'reroutes'], ['wake', 'wakes'], ['distill', 'distills'],
  ['cooldown_open', 'cooldownTrips'], ['tamper_alert', 'tamperAlerts'],
]);

export function telemetryPath(td) {
  return path.join(td, 'telemetry.jsonl');
}

export function recordTelemetry(td, event) {
  try {
    fs.mkdirSync(td, { recursive: true });
    const line = JSON.stringify({ ts: new Date().toISOString(), ...event });
    fs.appendFileSync(telemetryPath(td), line + '\n', 'utf8');
  } catch {}
}

export function summarizeTelemetry(td) {
  const stats = {
    totalEvents: 0, dispatches: 0, reroutes: 0, wakes: 0, distills: 0,
    firstPassDistills: 0, cooldownTrips: 0, tamperAlerts: 0, byHost: {},
  };
  let contents;
  try {
    contents = fs.readFileSync(telemetryPath(td), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return stats;
    throw error;
  }

  const hosts = new Map();
  for (const line of contents.split('\n')) {
    if (!line.trim()) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (!event || typeof event !== 'object' || Array.isArray(event)) continue;
    stats.totalEvents += 1;
    const counter = counters.get(event.event);
    if (counter) stats[counter] += 1;
    if (counter === 'distills' && event.firstPass === true) stats.firstPassDistills += 1;

    if (event.host) {
      if (!hosts.has(event.host)) {
        hosts.set(event.host, { dispatches: 0, reroutes: 0, distills: 0, cooldownTrips: 0 });
      }
      const hostStats = hosts.get(event.host);
      if (Object.hasOwn(hostStats, counter)) hostStats[counter] += 1;
    }
  }
  stats.byHost = Object.fromEntries(hosts);
  return stats;
}
