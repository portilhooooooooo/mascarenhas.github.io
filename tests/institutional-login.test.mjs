import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const storyboard = read('src/login/institutional-loading.tsx');
const styles = read('src/login/institutional-loading.css');

// The transition must own its viewport and visibility independently of landing CSS.
assert.match(styles, /#login-transition-root\s*\{[^}]*position:fixed;inset:0;z-index:25000;pointer-events:none/);
assert.match(styles, /#login-transition-root \.mba-auth-transition\s*\{[^}]*position:fixed;inset:0;[^}]*opacity:0;visibility:hidden;pointer-events:none/);
assert.match(styles, /#login-transition-root \.mba-auth-transition\.is-visible\s*\{[^}]*opacity:1;visibility:visible;pointer-events:auto/);
assert.match(styles, /body\.mba-auth-transition-hold \.app-shell\s*\{[^}]*visibility:hidden!important;pointer-events:none!important/);

const login = read('src/login/main.tsx');
const auth = read('auth.js');
const portfolioSwitcher = read('src/dashboard/PortfolioSwitcher.tsx');
const cssRules = styles.replace(/\/\*[\s\S]*?\*\//g, '');

// One loading screen for both flows: vector mark, institutional sans, copper sweep and status.
assert.match(storyboard, /mba-loading-mark[\s\S]*<svg viewBox="2 2 86 49" fill="#B97A58"/);
assert.doesNotMatch(storyboard, /favicon-copper\.svg|data:image|<image\b/);
assert.match(cssRules, /\.mba-loading-mark\s*\{[^}]*width:56px/);
assert.match(cssRules, /\.mba-loading-brand\s*\{[^}]*position:absolute;top:28px/);
assert.match(cssRules, /\.mba-loading-brand strong\s*\{[^}]*font-family:"Instrument Sans",Inter/);
assert.match(storyboard, /Mascarenhas Barbosa/);
assert.match(storyboard, /<small>BACKOFFICE<\/small>/);
assert.doesNotMatch(storyboard, /CENTRAL DE PRODUTOS/);
assert.doesNotMatch(storyboard, /mba-loading-track/);
assert.match(cssRules, /\.mba-loading-mark path:nth-child\(3\) \{animation-delay:\.4s;\}/);
for (const text of ['Validando seu acesso', 'Preparando seu espaço', 'Trocando de carteira', 'Carregando os dados da carteira']) {
  assert.ok(storyboard.includes(text), `Missing status: ${text}`);
}
assert.doesNotMatch(storyboard, /mba-storyboard|BrazilPresence|readSelectedScene/);
// No glassmorphism: opaque surfaces only.
assert.doesNotMatch(cssRules, /backdrop-filter|blur\(|gradient|rgba\(|#[0-9a-f]{8}\b/i);
assert.match(cssRules, /html\[data-mba-theme="lua"\] #login-transition-root \.mba-auth-transition/);
assert.match(cssRules, /prefers-reduced-motion:reduce/);
assert.doesNotMatch(cssRules, /progress-bar|wave-overlay/i);

assert.match(auth, /INSTITUTIONAL_LOGIN_MS = 2400/);
assert.match(auth, /INSTITUTIONAL_PORTFOLIO_MS = 1600/);
assert.match(auth, /setTimeout\(resolve, institutionalPortfolioSwitch && !code \? INSTITUTIONAL_PORTFOLIO_MS : INSTITUTIONAL_LOGIN_MS\)/);
assert.match(auth, /window\.MBA_INSTITUTIONAL_LOADING = \{ portfolioSwitch: institutionalPortfolioSwitch, portfolioLabel: institutionalPortfolioLabel \}/);
assert.doesNotMatch(auth, /MBA_INSTITUTIONAL_LOGIN_SCENE|rememberInstitutionalScene/);
assert.match(login, /createPortal\(<InstitutionalLoading visible=\{preparing\}\/>/);
assert.doesNotMatch(login, /DataField|react-login-theme-toggle/);

// The portfolio marker is consumed once by auth.js, before React mounts.
const snippetStart = auth.indexOf("  const institutionalSwitchKey = 'mba-institutional-portfolio-switch-v1';");
const snippetEnd = auth.indexOf('  const moduleActivationAt = new Map();', snippetStart);
assert.ok(snippetStart > 0 && snippetEnd > snippetStart);
const snippet = auth.slice(snippetStart, snippetEnd);
const session = new Map();
const sessionStorage = {
  getItem: key => session.has(key) ? session.get(key) : null,
  setItem: (key, value) => session.set(key, String(value)),
  removeItem: key => session.delete(key),
};
const simulate = (label) => {
  if (label !== undefined) {
    sessionStorage.setItem('mba-institutional-portfolio-switch-v1', '1');
    if (label) sessionStorage.setItem('mba-institutional-portfolio-label-v1', label);
  }
  const window = {};
  vm.runInNewContext(snippet, { sessionStorage, window });
  return JSON.parse(JSON.stringify(window.MBA_INSTITUTIONAL_LOADING));
};
assert.deepEqual(simulate('Nubank <> MBA'), { portfolioSwitch: true, portfolioLabel: 'Nubank <> MBA' });
assert.equal(session.size, 0, 'Switch markers consumed after reload');
assert.deepEqual(simulate(), { portfolioSwitch: false, portfolioLabel: '' }, 'Refresh does not replay portfolio loading');
assert.deepEqual(simulate(''), { portfolioSwitch: true, portfolioLabel: '' });

assert.match(auth, /Boolean\(code \|\| institutionalPortfolioSwitch\)/);
assert.match(auth, /if \(showInstitutionalWelcome\) \{/);
assert.match(portfolioSwitcher, /sessionStorage\.setItem\('mba-institutional-portfolio-switch-v1', '1'\)/);
assert.match(portfolioSwitcher, /sessionStorage\.setItem\('mba-institutional-portfolio-label-v1', label\)/);
assert.match(portfolioSwitcher, /setPortfolioId\(nextId\);[\s\S]*window\.location\.reload\(\)/);

console.log('PASS: shared institutional loading on Microsoft sign-in and portfolio switch, opaque Sol/Lua surfaces.');
