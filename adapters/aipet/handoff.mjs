#!/usr/bin/env node
/**
 * ai-pet handoff bridge (dry-run stub).
 * Does NOT import or modify ai-pet product code.
 *
 * Contract:
 *   out:  receive briefPath + host → would call desktop pet takeover/handoff
 *   in:   receive engage id → signal return for `team engage in`
 *
 * Usage:
 *   node adapters/aipet/handoff.mjs out --brief <path> --host <tool> --id E-001 [--dry-run]
 *   node adapters/aipet/handoff.mjs in  --id E-001 [--dry-run]
 */
import fs from 'node:fs';
import path from 'node:path';

function argVal(args, flag) {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : '';
}

function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const dry = args.includes('--dry-run') || !args.includes('--live');
  if (cmd === 'out') {
    const brief = argVal(args, '--brief');
    const host = argVal(args, '--host') || 'generic';
    const id = argVal(args, '--id') || '';
    if (!brief || !fs.existsSync(brief)) {
      console.error('missing --brief path');
      process.exit(2);
    }
    const payload = {
      action: 'handoff.out',
      dryRun: dry,
      engageId: id,
      host,
      briefPath: path.resolve(brief),
      handoffVia: 'ai-pet',
      note: dry
        ? 'DRY-RUN: would pass brief to ai-pet takeover; no product code invoked'
        : 'LIVE not implemented — wire desktop pet IPC later',
    };
    console.log(JSON.stringify(payload, null, 2));
    if (!dry) process.exitCode = 2;
    return;
  }
  if (cmd === 'in') {
    const id = argVal(args, '--id');
    const payload = {
      action: 'handoff.in',
      dryRun: dry,
      engageId: id,
      handoffVia: 'ai-pet',
      note: dry
        ? 'DRY-RUN: would notify CLI to run team engage deliver/in'
        : 'LIVE not implemented',
    };
    console.log(JSON.stringify(payload, null, 2));
    if (!dry) process.exitCode = 2;
    return;
  }
  console.log(`ai-pet handoff stub
  out --brief <BRIEF.md> --host <tool> --id E-xxx [--dry-run]
  in  --id E-xxx [--dry-run]
Progress shell must only read: team status --json
`);
  process.exitCode = cmd ? 1 : 0;
}

main();
