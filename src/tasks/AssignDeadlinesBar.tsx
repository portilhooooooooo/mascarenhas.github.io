import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { normalize, taskTypeLabel, workItemKey, type WorkItem } from './model';
import type { ApiRequest } from './renderers';
import { runtimeQueries, runtimeScope } from './runtimeQueries';

type Assignee = { id: string; name?: string; email?: string };

/**
 * Barra do modo "Atribuir prazos": recebe os prazos marcados no Weekly/Monthly
 * e grava o responsável de cada processo pelo mesmo endpoint de Atribuições.
 * Só lista usuários habilitados para todos os tipos de tarefa selecionados.
 */
export function AssignDeadlinesBar({ api, picked, onClear, onExit, onAssigned }: {
  api: ApiRequest;
  picked: WorkItem[];
  onClear: () => void;
  onExit: () => void;
  onAssigned: (changes: Map<string, string>, message: string) => void;
}) {
  const types = useMemo(() => [...new Set(picked.map(item => normalize(item.task.type)))].sort(), [picked]);
  const [byType, setByType] = useState<Record<string, Assignee[]>>({});
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const missing = types.filter(type => !byType[type]);
    if (!missing.length) return undefined;
    void Promise.allSettled(missing.map(type => runtimeQueries.fetchQuery({
      queryKey: ['runtime-v2', runtimeScope(), 'task-assignees', type], staleTime: 45000,
      queryFn: () => api('/api/task-assignees?module=' + encodeURIComponent(type)),
    }))).then(results => {
      if (cancelled) return;
      const next: Record<string, Assignee[]> = {};
      results.forEach((result, index) => { next[missing[index]] = result.status === 'fulfilled' && Array.isArray(result.value) ? result.value : []; });
      if (results.some(result => result.status === 'rejected')) setError('Não foi possível carregar todos os responsáveis.');
      setByType(current => ({ ...current, ...next }));
    });
    return () => { cancelled = true; };
  }, [types, byType, api]);

  const options = useMemo(() => {
    if (!types.length || types.some(type => !byType[type])) return [] as Assignee[];
    const [first, ...rest] = types.map(type => byType[type]);
    return first.filter(person => rest.every(list => list.some(other => String(other.id) === String(person.id))))
      .sort((a, b) => String(a.name || a.email || a.id).localeCompare(String(b.name || b.email || b.id), 'pt-BR'));
  }, [types, byType]);
  useEffect(() => { if (target && !options.some(person => String(person.id) === target)) setTarget(''); }, [options, target]);

  const submit = async () => {
    if (!target || !picked.length || busy) return;
    setBusy(true); setError('');
    const changes = new Map<string, string>();
    const failed: string[] = [];
    for (const item of picked) {
      try {
        await api('/api/task-processes/' + item.process.id, { method: 'PATCH', body: JSON.stringify({ assignee_id: target }) });
        changes.set(workItemKey(item), target);
      } catch {
        failed.push(item.process.case_number || String(item.process.id));
      }
    }
    setBusy(false);
    const name = options.find(person => String(person.id) === target);
    const label = name?.name || name?.email || 'responsável';
    const message = `${changes.size} prazo(s) atribuído(s) a ${label}.` + (failed.length ? ` Falharam ${failed.length}: ${failed.slice(0, 5).join(', ')}${failed.length > 5 ? '…' : ''}` : '');
    if (failed.length) setError(message);
    onAssigned(changes, message);
  };

  return <div className="task-assign-bar" role="region" aria-label="Atribuir prazos selecionados">
    <div className="task-assign-bar-count">
      <div className="task-assign-bar-total"><strong>{picked.length}</strong><span>{picked.length === 1 ? 'prazo selecionado' : 'prazos selecionados'}{types.length ? ' · ' + types.map(taskTypeLabel).join(', ') : ''}</span></div>
      {error ? <small className="task-assign-bar-error" role="alert">{error}</small> : null}
    </div>
    <label className="task-assign-bar-field">
      <span>Responsável</span>
      <select value={target} disabled={busy || !picked.length} onChange={event => setTarget(event.target.value)}>
        <option value="">{!picked.length ? 'Marque prazos no calendário' : options.length ? 'Selecione' : 'Carregando…'}</option>
        {options.map(person => <option key={person.id} value={String(person.id)}>{person.name || person.email || person.id}</option>)}
      </select>
    </label>
    <div className="task-assign-bar-actions">
      <button type="button" className="secondary-button" disabled={busy || !picked.length} onClick={onClear}>Limpar</button>
      <button type="button" className="primary-button" disabled={busy || !target || !picked.length} onClick={() => void submit()}>{busy ? 'Atribuindo…' : 'Atribuir'}</button>
      <button type="button" className="task-assign-bar-close" aria-label="Sair do modo de atribuição" disabled={busy} onClick={onExit}><X size={16}/></button>
    </div>
  </div>;
}
