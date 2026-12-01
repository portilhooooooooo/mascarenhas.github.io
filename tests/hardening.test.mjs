import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [
  auth,
  api,
  dashboard,
  config,
  packageText,
  vite,
  buildStatic,
  indexHtml,
  gitignore,
  pageInit,
  reactCompat,
  login,
  loginCss,
  tasksApp,
  taskModel,
  taskRenderers,
  taskRenderersLegacy,
  tasksCss,
] = await Promise.all([
  readFile(new URL('../auth.js', import.meta.url), 'utf8'),
  readFile(new URL('../data-api.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/dashboard/main.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../config.js', import.meta.url), 'utf8'),
  readFile(new URL('../package.json', import.meta.url), 'utf8'),
  readFile(new URL('../vite.config.ts', import.meta.url), 'utf8'),
  readFile(new URL('../build-static.mjs', import.meta.url), 'utf8'),
  readFile(new URL('../index.html', import.meta.url), 'utf8'),
  readFile(new URL('../.gitignore', import.meta.url), 'utf8'),
  readFile(new URL('../page-init-1.js', import.meta.url), 'utf8'),
  readFile(new URL('../react-compat.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/login/main.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/login/login.css', import.meta.url), 'utf8'),
  readFile(new URL('../src/tasks/TasksApp.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/tasks/model.ts', import.meta.url), 'utf8'),
  readFile(new URL('../src/tasks/renderers.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/tasks/renderersLegacy.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/tasks/tasks.css', import.meta.url), 'utf8'),
]);

const packageJson = JSON.parse(packageText);
const allTaskRenderers = `${taskRenderers}\n${taskRenderersLegacy}`;

assert.match(auth, /if \(microsoftLoginInFlight\) return;/, 'Microsoft login must be single-flight');
assert.match(auth, /publishLoginState\(\{ busy: true, error: null \}\)/, 'auth must publish OAuth busy state without editing React DOM');
assert.match(auth, /getLoginState/, 'React must be able to recover auth state even if auth initializes first');
assert.match(auth, /mba:auth-state/, 'auth state changes must be emitted as events');
assert.match(auth, /window\.MBA_AUTH = \{/, 'auth must expose an explicit service for the React login');
assert.doesNotMatch(auth, /renderMicrosoftOnlyLogin/, 'auth must not render login markup');
assert.doesNotMatch(auth, /getElementById\('microsoft-login'\)/, 'auth must not mutate the React login button');
assert.doesNotMatch(auth, /getElementById\('login-error'\)/, 'auth must not own the visible login error box');
assert.doesNotMatch(auth, /data-auth-provider="google"/, 'auth must not offer Google');
assert.match(auth, /dispatchModuleAuthentication\(activePageId\(\), true\)/, 'bootstrap must activate only the current module');

assert.match(pageInit, /window\.MBA_REACT_LOGIN = true;/, 'React login ownership must be declared before bootstrap');
assert.match(pageInit, /window\.MBA_REACT_TASKS = true;/, 'React task ownership must be declared before bootstrap');
assert.doesNotMatch(pageInit, /Continuar via Outlook/, 'page bootstrap must not rebuild the login');
assert.match(config, /window\.MBA_REACT_LOGIN = true;/, 'config must declare React login ownership before auth.js');
assert.match(config, /window\.MBA_REACT_TASKS = true;/, 'config must declare React task ownership before auth.js');

assert.match(login, /MBA_AUTH\?\.startMicrosoftLogin/, 'React login must call the auth service directly');
assert.match(login, /MBA_AUTH\?\.getLoginState\?\.\(\)/, 'React login must hydrate from the headless auth state');
assert.match(login, /mba:auth-state/, 'React login must subscribe to auth state changes');
assert.match(login, /useLayoutEffect/, 'React login must claim the surface before paint');
assert.match(login, /id="login-display-email"/, 'corporate login must preserve the decorative e-mail field');
assert.match(login, /onSubmit=\{submitEmail\}[\s\S]*?>Continuar<\/button>/, 'corporate login must preserve the Continuar action using Microsoft SSO');
assert.match(login, /Continuar com a Microsoft/, 'login must preserve the Microsoft sign-in option');
assert.doesNotMatch(login, /Entrar com Google|Continuar via Google/, 'no Google sign-in is allowed');
assert.match(login, /favicon-white\.svg\?v=20261013-original-mark/, 'login must use the original Mascarenhas symbol in white');
assert.doesNotMatch(login, /id="microsoft-login"/, 'React buttons must not expose a legacy DOM control point');
assert.doesNotMatch(login, /\.click\(\)/, 'React login must not delegate to a detached legacy button');

assert.match(loginCss, /--login-accent:#bb7d5b/, 'login must retain the Mascarenhas copper accent');
assert.match(loginCss, /\.react-login-header/, 'login must include the shared top-brand header language');
assert.match(loginCss, /\.react-login-main/, 'login must use the centered corporate workspace layout');
assert.match(loginCss, /\.react-login-primary/, 'login must style the primary access action');
assert.match(loginCss, /\.react-login-corporate/, 'login must style the Microsoft corporate action');
assert.match(loginCss, /\.login-brand[\s\S]*display:none!important/, 'legacy login chrome must remain visually suppressed');

assert.match(api, /sessionInvalidCodes = new Set\(\['AUTH_REQUIRED', 'SESSION_INVALID'\]\)/, 'logout must require an explicit session-invalid code');
assert.match(api, /inFlightGets\.has\(requestKey\)/, 'duplicate GETs must share one request');
assert.match(api, /TASK_PROCESS_CACHE_MS = 15000/, 'task process queue must have a short-lived cache');
assert.match(api, /comprovante_pagamento\|agreement\)-analysis/, 'agreement completion must invalidate the shared process cache');
assert.match(api, /skip\|agreement-skip-next/, 'agreement skip must invalidate the shared process cache');

assert.match(config, /MBA_API_BASE_URL = 'https:\/\/api\.portilhobackoffice\.site'/, 'all non-mock runtimes must use the direct VPS API');
assert.doesNotMatch(config, /mba-backoffice-proxy-production\.up\.railway\.app/, 'runtime config must not depend on Railway');
assert.match(config, /MBA_LOCAL_PREVIEW = mbaIsLocal/, 'mock preview must remain restricted to localhost');
assert.match(packageJson.scripts['dev:local'], /npm run build && vite preview/, 'localhost must build before serving');
assert.match(packageJson.scripts['dev:local'], /--outDir dist/, 'localhost must serve the final dist artifact');
assert.equal(packageJson.scripts.dev, 'npm run dev:local', 'npm run dev must use the deterministic localhost runtime');
assert.doesNotMatch(packageJson.scripts['dev:local'], /vite --host/, 'localhost must not serve the repository source tree directly');

assert.match(vite, /outDir: '\.build\/react-dashboard'/, 'React bundles must be generated outside the tracked source tree');
assert.doesNotMatch(vite, /127\.0\.0\.1:5000/, 'localhost must not depend on a Flask backend running on the workstation');
assert.doesNotMatch(vite, /proxy:/, 'Vite preview must not proxy API/auth to a local backend');
assert.match(vite, /local\.portilhobackoffice\.site/, 'fixed Cloudflare tunnel hostname must be allowed by Vite preview');
assert.match(buildStatic, /'\.build\/react-dashboard'/, 'dist must receive the React bundle generated in the disposable build directory');
assert.doesNotMatch(buildStatic, /await cp\(\s*'assets\/react-dashboard'/, 'dist must not depend on a tracked precompiled React bundle');
assert.doesNotMatch(buildStatic, /tasks-workspace\.js/, 'dist must not load the legacy task workspace controller');
assert.doesNotMatch(buildStatic, /'tasks\.css'/, 'dist must not load the legacy task stylesheet');
assert.doesNotMatch(buildStatic, /\n\s*'security-ui\.js',/, 'dist must not copy the legacy login renderer');
assert.match(buildStatic, /security-ui\\\.js\|login-ui\\\.css/, 'build must reject any surviving legacy login UI reference');
assert.match(buildStatic, /react-compat\.js/, 'dist must install the legacy compatibility guard before authentication');
assert.match(indexHtml, /<div class="auth-view" id="login-view"><\/div>/, 'source HTML must declare an empty React login mount');
assert.equal((indexHtml.match(/id="login-view"/g) || []).length, 1, 'source HTML must have exactly one login mount');
assert.doesNotMatch(indexHtml, /id="task-only-login"|id="google-login"|data-auth-provider="google"|id="login-error"/, 'source HTML must not embed legacy login controls');
assert.doesNotMatch(indexHtml, /security-ui\.js/, 'source HTML must not reference the removed legacy login script');
assert.match(buildStatic, /reactLoginMounts\.length !== 1/, 'build must validate the number of React login mounts');
assert.doesNotMatch(buildStatic, /reactOwnedIndexHtml|login-security/, 'build must not depend on legacy HTML anchors');
assert.match(buildStatic, /id=\"task-only-login\"\|id=\"google-login\"/, 'build must fail if legacy login controls survive');
assert.match(buildStatic, /somente o mount React do login/, 'build must assert a single login mount point');
assert.match(gitignore, /\.build\//, 'disposable React build output must stay untracked');

assert.match(dashboard, /mountTasksPage\(\);/, 'the application shell must mount the React Tasks workspace');
assert.match(dashboard, /TASK_PAGES\.has\(activePage\.id\)/, 'all task routes must keep the global Tasks nav active');
assert.match(dashboard, /function unmountProtocolosPage\(\)/, 'Protocolos must be unmounted when hidden');
assert.match(dashboard, /document\.addEventListener\('visibilitychange', syncProtocolosLifecycle\)/, 'Protocolos polling must stop while the tab is hidden');
assert.doesNotMatch(dashboard, /\nmountProtocolosPage\(\);\s*$/, 'Protocolos must not mount unconditionally at bundle startup');

assert.doesNotMatch(reactCompat, /'tasks\.view': false/, 'ownership must never change grants');
assert.match(reactCompat, /tarefas\/comprovante-pagamento/, 'legacy task deep links must be normalized to the React workspace');
const taskCalendar = await readFile(new URL('../src/tasks/TaskCalendar.tsx', import.meta.url), 'utf8');
assert.match(taskCalendar, /const LANE_LIMIT = 60;/);
assert.match(taskCalendar, /const pageSize = expanded \? LANE_LIMIT : limit;/);
assert.match(taskCalendar, /items\.slice\(currentPage \* pageSize, \(currentPage \+ 1\) \* pageSize\)/, 'the calendar queue must stay bounded even after expanding a day');
assert.match(taskCalendar, /setPage\(currentPage \+ 1\)/, 'all pending work must remain accessible');
assert.match(tasksApp, /processAssignedToUser\(task, process, user, manager\)/, 'operators must not receive another participant process from a shared task');
assert.match(tasksApp, /allAssignedTasks/, 'management must retain completed and inactive task visibility');
assert.match(taskModel, /if \(priority === 'high'\) return 'urgent';/, 'urgency must come from explicit assignment priority');
assert.doesNotMatch(taskModel, /deadline.*today.*urgent/i, 'today alone must not make a task urgent');
assert.doesNotMatch(allTaskRenderers, /data-lucide/, 'answer cards must not use decorative icons');
assert.match(allTaskRenderers, /workflow_version: 2/, 'payment renderer must use the current payment workflow contract');
assert.match(allTaskRenderers, /agreement-skip-next/, 'agreement renderer must preserve the backend skip-next contract');
assert.match(allTaskRenderers, /'nao_solicitada'/, 'liminar preserves legacy no-request classification');
assert.match(allTaskRenderers, /'sem_decisao'/, 'liminar preserves legacy undecided classification');

console.log('hardening regression checks passed');
