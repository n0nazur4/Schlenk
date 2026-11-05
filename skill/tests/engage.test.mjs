import test from 'node:test';
import assert from 'node:assert/strict';
import { ENGAGE_STATUSES, createEngageStub, nextEngageId } from '../scripts/engagement.mjs';

test('engage schema：状态枚举与 stub 字段', () => {
  assert.deepEqual(ENGAGE_STATUSES, [
    'draft', 'out', 'in_progress', 'delivered', 'accepted', 'rejected',
  ]);
  const stub = createEngageStub({ title: 't', toHost: 'dsh', write: ['a.js'] });
  assert.equal(stub.state, 'draft');
  assert.equal(stub.handoffVia, 'ai-pet');
  assert.equal(stub.host, 'dsh');
  assert.deepEqual(stub.writeSet, ['a.js']);
  assert.equal(nextEngageId({ engagements: { 'E-001': {}, 'E-003': {} } }), 'E-004');
});
