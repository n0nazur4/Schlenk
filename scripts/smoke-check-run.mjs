#!/usr/bin/env node
import fs from 'node:fs';

const statusPath = process.argv[2];
const filePath = process.argv[3];
const j = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
const node = (j.org || []).find((n) => n.id === 'ex-run');
if (!node) throw new Error('ex-run missing');
if (node.state !== 'done') throw new Error(`ex-run state=${node.state}`);
const body = fs.readFileSync(filePath, 'utf8');
if (!body.includes('done by run hook')) throw new Error('hook output missing');
console.log('SMOKE RUN CHECK OK');
