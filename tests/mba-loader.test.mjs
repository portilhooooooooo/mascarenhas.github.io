import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const component = read('src/dashboard/MbaLoader.tsx');
const css = read('src/dashboard/mbaLoader.css').replace(/\/\*[\s\S]*?\*\//g, '');

assert.match(component, /export function MbaLoader/);
assert.match(component, /role="status"/);
assert.match(component, /aria-hidden="true"/);
assert.match(css, /var\(--mba-blue/, 'ink must follow the copper token (Sol e Lua)');
assert.match(css, /prefers-reduced-motion:reduce/);
// Sem glassmorphism: nada de blur, translucidez de fundo ou gradiente.
assert.doesNotMatch(css, /backdrop-filter|blur\(|gradient|rgba\(/i);

for (const path of [
  'src/dashboard/MetabaseControladoriaEmbed.tsx',
  'src/dashboard/MetabaseGestaoEmbed.tsx',
  'src/dashboard/MetabaseOperacaoEmbed.tsx',
  'src/dashboard/MetabaseProtocolosEmbed.tsx',
  'src/dashboard/ProtocolQueue.tsx',
  'src/dashboard/OperacaoLiminarPage.tsx',
  'src/dashboard/OperacaoPage.tsx',
  'src/dashboard/OperacaoEncerramentosPage.tsx',
  'src/dashboard/UsersPage.tsx',
]) {
  const source = read(path);
  assert.match(source, /import \{ MbaLoader \} from '\.\/MbaLoader';/, path);
  assert.match(source, /<MbaLoader /, path);
  assert.doesNotMatch(source, /<LoaderCircle className="spin(ning)?" size=\{2[02]\}\/>|<LoaderCircle className="spinning" \/><strong>/, path + ' must not keep the old page-level spinner');
}

for (const path of ['src/dashboard/controladoria.css', 'src/dashboard/gestaoMetabase.css', 'src/dashboard/operacaoMetabase.css']) {
  const block = read(path).match(/metabase-loading\s*\{[^}]*\}/)[0];
  assert.doesNotMatch(block, /rgba\(|#ffffff[0-9a-f]{2}/i, path + ' overlay must be opaque');
}
console.log('mba-loader ok');
