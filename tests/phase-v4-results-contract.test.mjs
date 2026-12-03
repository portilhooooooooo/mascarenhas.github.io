import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Andamentos reads V4 and phase totals are independent from merits',()=>{
 const page=read('src/dashboard/AndamentosCardsPage.tsx'),board=read('src/dashboard/AndamentosBoard.tsx');
 assert.match(page,/\/api\/v4\/resultados\/andamentos\/cards/);
 assert.match(page,/phaseTotals=\{data\?\.phase_totals/);
 assert.match(page,/refetchInterval:visible\?30000:false/);
 assert.match(board,/phaseTotals\?\.sentenca\?asTotal/);
 assert.match(board,/Mérito não identificado/);
 assert.match(board,/Sem fase determinada/);
});
test('Cadastro cards and frozen drilldown use the same V4 route family',()=>{
 assert.match(read('src/dashboard/CadastroCpjCards.tsx'),/\/api\/v4\/resultados\/cadastro\/cards/);
 const dialog=read('src/dashboard/MetricCasesDialog.tsx');
 assert.match(dialog,/\/api\/v4\/resultados\/cadastro\/processos/);
 assert.match(dialog,/body\.revision!==revision/);
});
