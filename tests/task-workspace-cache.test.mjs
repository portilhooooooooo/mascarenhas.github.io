import assert from 'node:assert/strict';
import test from 'node:test';
const w = new EventTarget();
let portfolio = 'a';
Object.assign(w, {
  MBA_CURRENT_USER: {id:'user',role:'operator',permissions:{'tasks.view':true}},
  MBA_SESSION_GENERATION: 'session',
  MBA_API: {getPortfolioId: () => portfolio},
});
globalThis.window = w;
globalThis.sessionStorage = {};
const { runtimeQueries, runtimeScope } = await import('../src/tasks/runtimeQueries.ts');
const { loadWorkspaceLists } = await import('../src/tasks/workspaceLists.ts');

test('prefetch and simultaneous open reuse one authorized request; mutation invalidates; portfolio change clears cache', async () => {
  let requests = 0;
  const read = path => runtimeQueries.fetchQuery({
    queryKey: ['runtime-v2',runtimeScope(),'task-workspace-list',path],
    queryFn: async () => { requests++; await new Promise(resolve=>setTimeout(resolve,10)); return [{portfolio}]; },
    staleTime:45000,
  });
  const oldKey = ['runtime-v2',runtimeScope(),'task-workspace-list','/api/tasks?scope=all'];
  const [a,b] = await Promise.all([loadWorkspaceLists(read,true,true),loadWorkspaceLists(read,true,true)]);
  assert.deepEqual(a,b);
  assert.equal(requests,1);
  await loadWorkspaceLists(read,true,true);
  assert.equal(requests,1);
  w.dispatchEvent(new CustomEvent('mba:server-data-changed',{detail:{module:'tarefas',portfolio_id:'other'}}));
  await loadWorkspaceLists(read,true,true);
  assert.equal(requests,1);
  w.dispatchEvent(new CustomEvent('mba:server-data-changed',{detail:{module:'tarefas',portfolio_id:'a'}}));
  await loadWorkspaceLists(read,true,true);
  assert.equal(requests,2);
  portfolio='b';
  w.dispatchEvent(new Event('mba:portfolio-changed'));
  assert.equal(runtimeQueries.getQueryData(oldKey),undefined);
  const [next] = await loadWorkspaceLists(read,true,true);
  assert.deepEqual(next,[{portfolio:'b'}]);
  assert.equal(requests,3);
  runtimeQueries.clear();
});
