import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const css=readFileSync(new URL('../nav-editorial.css',import.meta.url),'utf8');
const sidebar=html.match(/<aside class="sidebar" id="sidebar">[\s\S]*?<\/aside>/)[0];
const icons=[...sidebar.matchAll(/<svg class="bo-nav-icon" data-bo-icon="([^"]+)"[\s\S]*?<\/svg>/g)];
assert.equal(icons.length,12);
assert.doesNotMatch(sidebar, /data-page="acordos"|data-bo-icon="operacao"/);
assert.equal(new Set(icons.map(i=>i[1])).size,11);
const ids=[...sidebar.matchAll(/<linearGradient id="([^"]+)"/g)].map(m=>m[1]);
assert.equal(new Set(ids).size,ids.length);
for(const icon of icons){assert.match(icon[0],/aria-hidden="true" focusable="false"/);assert.match(icon[0],/viewBox="0 0 24 24"/);for(const ref of icon[0].matchAll(/url\(#([^)]*)\)/g))assert.ok(icon[0].includes('id="'+ref[1]+'"'));}
for(const state of ['button:hover','button.active','button:disabled'])assert.ok(css.includes(state+' > .bo-nav-icon'));
assert.match(sidebar,/<i data-lucide="panel-left-close"><\/i>/);
console.log('Sidebar icons: 12 instances, 11 designs, valid gradient references and state rules.');
