import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const root=new URL('../',import.meta.url);
const read=path=>readFileSync(new URL(path,root),'utf8');

test('routes-testing renders the scoped Read Model instead of legacy Todos',()=>{
  const view=read('src/dashboard/ReadModelDashboard.tsx');
  const page=read('src/dashboard/AndamentosCardsPage.tsx');
  const packageJson=JSON.parse(read('package.json'));
  assert.match(packageJson.scripts['build:routes-testing'],/vite build --mode routes-testing/);
  assert.match(view,/import\.meta\.env\.MODE==='routes-testing'/);
  assert.match(page,/import\.meta\.env\.MODE==='routes-testing'/);
  assert.match(page,/readModelEnabled\(\)\)return <ReadModelDashboard dashboard="andamentos"/);
});

test('uncertified source counts retain accessible status with no false drilldown or visual badge',()=>{
  const view=read('src/dashboard/ReadModelDashboard.tsx');
  const card=read('src/dashboard/metricState.tsx');
  const board=read('src/dashboard/AndamentosBoard.tsx');
  assert.match(view,/<AndamentosBoard partialLabel="parcial"/);
  assert.match(view,/canOpen=\{\(_key,state\)=>Boolean\(rev\)&&state.kind!=='uncertified'\}/);
  assert.match(board,/t\.partial\?', '\+partialLabel/);
  assert.doesNotMatch(board,/<Partial|andamentos-tag|Total nas fases|is-attention|closing-card-aside/);
  assert.match(view,/ANDAMENTOS_REFRESH_MS=30000/);
  assert.match(view,/refetchInterval:visible&&\(isCadastro\|\|isAndamentos\)/);
  assert.match(card,/const tag=state.kind==='uncertified'&&originalTag&&uncertifiedLabel/);
});
