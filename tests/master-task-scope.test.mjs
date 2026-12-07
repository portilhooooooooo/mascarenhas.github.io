import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const app = readFileSync(new URL('../src/tasks/TasksApp.tsx', import.meta.url), 'utf8');
const model = readFileSync(new URL('../src/tasks/model.ts', import.meta.url), 'utf8');

const { loadWorkspaceLists } = await import('../src/tasks/workspaceLists.ts');

test('administrador mestre consulta toda a carteira apenas uma vez', async () => {
  const calls = [];
  const rows = [{id:'fixture'}];
  const read = async path => { calls.push(path); return rows; };
  assert.deepEqual(await loadWorkspaceLists(read, true, true), [rows, rows]);
  assert.deepEqual(calls, ['/api/tasks?scope=all']);
  assert.match(app, /readTaskLists\(force\)/);
  assert.match(app, /readTaskLists\(true\)/);
});

test('usuários comuns continuam limitados às próprias atribuições', async () => {
  const calls = [];
  const read = async path => { calls.push(path); return path; };
  assert.deepEqual(await loadWorkspaceLists(read, false, false), ['/api/tasks?scope=mine', null]);
  assert.deepEqual(calls, ['/api/tasks?scope=mine']);
  calls.length = 0;
  assert.deepEqual(await loadWorkspaceLists(read, false, true), ['/api/tasks?scope=mine', '/api/tasks?scope=all']);
  assert.deepEqual(calls, ['/api/tasks?scope=mine', '/api/tasks?scope=all']);
  assert.match(app, /const canViewOtherTasks = isMaster \|\| user\?\.permissions\?\.\['tasks\.view_others'\] === true/);
});

test('processos de terceiros são executáveis por mestre sem alterar o desenho da tela', () => {
  assert.match(model, /if \(user\.is_master_admin \|\| user\.permissions\?\.\['tasks\.manage'\]\) return true/g);
  assert.match(app, /for \(const task of queueTasks\)/, 'A fila selecionada inclui processos acessíveis ao mestre');
  assert.match(app, /const candidates = taskPendingRows\(queueTasks, 'all', selectedType\)/, 'Carregamento cobre o escopo da fila');
  assert.match(app, /readWorkspaceProcesses\(apiRequest, chunk\.map\(task => task.id\), assignee\)/, 'Tarefas são carregadas por lote consolidado');
  assert.match(app, /const canExecuteTeam = canExecute && canViewOtherTasks && \(isMaster \|\| user\?\.permissions\?\.\['tasks\.execute_others'\] === true\)/, 'Mestre mantém permissão de execução da equipe');
  assert.doesNotMatch(app, /TaskOversight|tasks-queue-toggle|Tarefas dos colaboradores|Todas as tarefas/);
});
