import test from 'node:test';
import assert from 'node:assert/strict';
import { scanPendingDecisions, boardHints } from './manager-daemon.mjs';

test('scanPendingDecisions: detects open blocks without 决定', () => {
  const md = `# DECISIONS

### D-010 要不要杀进程

- 背景：verify 想 taskkill
- 选项：1) 杀 2) 不杀
- 决定：
- 状态：待决
`;
  const pending = scanPendingDecisions(md);
  assert.equal(pending.length, 1);
  assert.match(pending[0].id, /D-010/);
});

test('scanPendingDecisions: skips decided blocks', () => {
  const md = `### D-001 安装验证

- 决定：**选项 2，暂缓**
- 决策者：manager
`;
  assert.equal(scanPendingDecisions(md).length, 0);
});

test('boardHints: maps statuses', () => {
  const hints = boardHints({
    tasks: {
      'T-001': { status: '待验收' },
      'T-002': { status: '待仲裁' },
      'T-003': { status: '进行中' },
    },
  });
  assert.equal(hints.length, 2);
  assert.ok(hints.some((h) => h.kind === 'integrate' && h.task === 'T-001'));
  assert.ok(hints.some((h) => h.kind === 'arbitrate' && h.task === 'T-002'));
});
