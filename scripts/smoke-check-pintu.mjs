#!/usr/bin/env node
import fs from 'node:fs';

const file = process.argv[2];
const j = JSON.parse(fs.readFileSync(file, 'utf8'));
if (j.schemaVersion !== 1) throw new Error('schema');
const l2 = j.org.filter((n) => n.role === 'L2_workstream');
const need = ['视觉识别', '拼图求解', '龙门架执行拼图', '打分与学习'];
for (const t of need) {
  if (!l2.some((n) => n.title === t || n.sessionLabel === t)) throw new Error(`missing L2 ${t}`);
}
if (!j.org.some((n) => n.role === 'L1_pm')) throw new Error('missing L1');
if (!Array.isArray(j.engagements)) throw new Error('engagements');
if (j.leases.length < 2) throw new Error('expected >=2 parallel leases');
console.log('SMOKE PINTU CHECK OK', { l2: l2.length, leases: j.leases.length });
