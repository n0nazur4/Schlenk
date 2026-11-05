#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const proofPath = process.argv[2];
const baseDir = process.argv[3];
const proof = JSON.parse(fs.readFileSync(proofPath, 'utf8'));
const arrangedIds = proof.arranged.map((a) => a.nodeId).sort();
if (!arrangedIds.includes('ex-a') || !arrangedIds.includes('ex-b')) {
  throw new Error(`expected ex-a+ex-b arranged, got ${arrangedIds.join(',')}`);
}
const skipped = proof.skipped.find((s) => s.nodeId === 'ex-c');
if (!skipped || skipped.reason !== 'LEASE_CONFLICT') {
  throw new Error(`expected ex-c LEASE_CONFLICT skip, got ${JSON.stringify(proof.skipped)}`);
}
for (const a of proof.arranged) {
  if (!fs.existsSync(a.workDir)) throw new Error(`missing workDir ${a.workDir}`);
  if (!fs.existsSync(path.join(a.workDir, 'PARALLEL.md'))) throw new Error(`missing PARALLEL.md in ${a.workDir}`);
}
if (proof.activeLeases.length < 2) throw new Error('expected >=2 active leases');
if (!fs.existsSync(baseDir)) throw new Error(`baseDir missing ${baseDir}`);
console.log('SMOKE PARALLEL CHECK OK', { arranged: arrangedIds, skipped: proof.skipped.map((s) => s.nodeId) });
