import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/dashboard/EncerramentosPage.tsx',import.meta.url),'utf8');
test('card shows hits over comparable analyses',()=>{
  assert.match(source,/num\(accuracy\.confirmados\)\} de \{num\(accuracy\.avaliados\)/);
});
test('drilldown displays the classifier, the legal result and their comparison',()=>{
  assert.match(source,/classificacao_validada:row\.classificacao_validada/);
  assert.match(source,/<th>Validado<\/th>/);
  assert.match(source,/original × resultado jurídico validado/);
  assert.match(source,/Corresponde/);
  assert.match(source,/Não comparável/);
  assert.doesNotMatch(source,/concordância declarada pelo analista/);
});

test('aceita metodologias certificadas, inclusive a semântica V4',()=>{
  assert.match(source,/accuracy\?\.metodologia==='judicial_semantic_v1'/);
  assert.match(source,/accuracy\?\.metodologia==='classificacao_validada_v2'/);
  assert.match(source,/disabled=\{!accuracyReady\}/);
  assert.match(source,/accuracyReady && accuracy\?\.percentual!=null/);
});
