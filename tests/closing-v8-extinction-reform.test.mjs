import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source=readFileSync(new URL('../src/tasks/ClosingTaskV8.tsx',import.meta.url),'utf8');
assert.match(source,/fullExtinctionReform=val\('had_appeal'\)===true&&effect==='reformed'&&val\('sentence_outcome'\)==='extinguished_without_merits'/);
assert.match(source,/fullExtinctionReform\?\['merits'\]:val\('reform_scope'\)/);
assert.match(source,/effect==='reformed'&&!fullExtinctionReform\)required.push\('reform_scope'\)/);
assert.match(source,/else if\(fullExtinctionReform\)result.reform_scope=\['merits'\]/);
assert.match(source,/effect==='reformed'&&!fullExtinctionReform&&multi\('Acórdão','reform_scope'/);
console.log('Extinction reform scope is derived; the new merits question remains.');
