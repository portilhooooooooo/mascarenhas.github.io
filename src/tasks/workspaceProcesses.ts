import type { TaskProcess } from './model';
type Read = (path: string) => Promise<unknown>;
export const WORKSPACE_BATCH_SIZE = 20;
export async function readWorkspaceProcesses(read: Read, ids: string[], assignee?: string | null): Promise<Record<string, TaskProcess[]>> {
  const query = new URLSearchParams({task_ids: ids.join(',')});
  if (assignee) query.set('assignee_id', assignee);
  const value = await read('/api/tasks/workspace-processes?' + query);
  if (!value || Array.isArray(value) || typeof value !== 'object' ||
      !ids.every(id => Object.prototype.hasOwnProperty.call(value, id) && Array.isArray((value as Record<string, unknown>)[id]))) {
    // Older API/isolated fixtures do not implement the new contract.
    throw Object.assign(new Error('Endpoint consolidado indisponível.'), {status: 404});
  }
  const groups = value as Record<string, TaskProcess[]>;
  for (const id of ids) {
    if (groups[id].some(row => !row || String(row.task_id) !== id)) throw new Error('Resposta de fila inconsistente.');
  }
  return groups;
}
