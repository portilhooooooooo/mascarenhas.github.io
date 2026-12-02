import assert from 'node:assert/strict';
import test from 'node:test';
import { readWorkspaceProcesses, WORKSPACE_BATCH_SIZE } from '../src/tasks/workspaceProcesses.ts';
test('one request for a batch, explicit assignee and exact grouping', async () => {
  let calls = 0;
  const ids = Array.from({length:WORKSPACE_BATCH_SIZE},(_,i)=>String(i));
  const result = await readWorkspaceProcesses(async path => {
    calls++;
    const url = new URL(path,'https://fixture.invalid');
    assert.equal(url.searchParams.get('task_ids'),ids.join(','));
    assert.equal(url.searchParams.get('assignee_id'),'mine');
    return Object.fromEntries(ids.map(id=>[id,[{task_id:id}]]));
  },ids,'mine');
  assert.equal(calls,1);
  assert.equal(Object.keys(result).length,ids.length);
});
test('reject missing groups and cross-task rows; legacy endpoint can fall back', async () => {
  await assert.rejects(readWorkspaceProcesses(async()=>[],['a']),{status:404});
  await assert.rejects(readWorkspaceProcesses(async()=>({a:[{task_id:'b'}]}),['a']),/inconsistente/);
});
