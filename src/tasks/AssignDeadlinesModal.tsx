import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { normalize, taskTypeLabel, workItemKey, type WorkItem } from './model';
import type { ApiRequest } from './renderers';
import { runtimeQueries, runtimeScope } from './runtimeQueries';
import { itemSchedule } from './TaskCalendar';
import { getProcessUf } from './processUf';

type Assignee = { id: string; name?: string; email?: string };
const OVERDUE = '__overdue__';
const NO_DEADLINE = '__none__';
const UNKNOWN_UF = '__unknown__';
const formatDay = (iso: string) => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);

/**
 * Card "Atribuir prazos": mesmo formato do card de criação de tarefa.
 * Seleciona tipo, prazo e UF; grava apenas o responsável de cada processo.
 * Prazos nunca são alterados aqui — reagendamento continua no fluxo da tarefa.
 */
export function AssignDeadlinesModal({ api, items, onClose, onAssigned }: {
  api: ApiRequest;
  items: WorkItem[];
  onClose: () => void;
  onAssigned: (changes: Map<string, string>, message: string) => void;
}) {
  const types = useMemo(() => [...new Set(items.map(item => normalize(item.task.type)))].filter(Boolean)
    .sort((a, b) => taskTypeLabel(a).localeCompare(taskTypeLabel(b), 'pt-BR')), [items]);
  const [type, setType] = useState(() => types[0] || '');
  const [deadline, setDeadline] = useState('');
  const [uf, setUf] = useState('all');
  const [target, setTarget] = useState('');
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const [assignees, setAssignees] = useState<Assignee[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handle = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [busy, onClose]);

  const ofType = useMemo(() => items.filter(item => normalize(item.task.type) === type), [items, type]);
  const deadlineKey = (item: WorkItem) => {
    const schedule = itemSchedule(item);
    return schedule.overdue ? OVERDUE : schedule.original || NO_DEADLINE;
  };
  const deadlineOptions = useMemo(() => {
    const counts = new Map<string, number>();
    ofType.forEach(item => { const key = deadlineKey(item); counts.set(key, (counts.get(key) || 0) + 1); });
    const days = [...counts.keys()].filter(key => key !== OVERDUE && key !== NO_DEADLINE).sort();
    return [
      ...(counts.has(OVERDUE) ? [{ value: OVERDUE, label: `Em atraso (${counts.get(OVERDUE)})` }] : []),
      ...days.map(day => ({ value: day, label: `${formatDay(day)} (${counts.get(day)})` })),
      ...(counts.has(NO_DEADLINE) ? [{ value: NO_DEADLINE, label: `Sem prazo (${counts.get(NO_DEADLINE)})` }] : []),
    ];
  }, [ofType]);
  useEffect(() => { if (!deadlineOptions.some(option => option.value === deadline)) setDeadline(deadlineOptions[0]?.value || ''); }, [deadlineOptions, deadline]);

  const ofDeadline = useMemo(() => ofType.filter(item => deadlineKey(item) === deadline), [ofType, deadline]);
  const ufOptions = useMemo(() => {
    const counts = new Map<string, number>();
    ofDeadline.forEach(item => { const key = getProcessUf(item.process) || UNKNOWN_UF; counts.set(key, (counts.get(key) || 0) + 1); });
    return [...counts].sort(([a], [b]) => a === UNKNOWN_UF ? 1 : b === UNKNOWN_UF ? -1 : a.localeCompare(b, 'pt-BR'))
      .map(([value, count]) => ({ value, label: `${value === UNKNOWN_UF ? 'Não informada' : value} (${count})` }));
  }, [ofDeadline]);
  useEffect(() => { if (uf !== 'all' && !ufOptions.some(option => option.value === uf)) setUf('all'); }, [ufOptions, uf]);

  const matching = useMemo(() => ofDeadline.filter(item =>
    (uf === 'all' || (getProcessUf(item.process) || UNKNOWN_UF) === uf)
    && (!onlyUnassigned || !item.process.assignee_id)), [ofDeadline, uf, onlyUnassigned]);

  useEffect(() => {
    if (!type) return undefined;
    let cancelled = false;
    setAssignees(null); setTarget('');
    runtimeQueries.fetchQuery({
      queryKey: ['runtime-v2', runtimeScope(), 'task-assignees', type], staleTime: 45000,
      queryFn: () => api('/api/task-assignees?module=' + encodeURIComponent(type)),
    }).then(rows => { if (!cancelled) setAssignees(Array.isArray(rows) ? rows : []); })
      .catch((cause: any) => { if (!cancelled) { setAssignees([]); setError(cause?.message || 'Não foi possível carregar os responsáveis.'); } });
    return () => { cancelled = true; };
  }, [type, api]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!target || !matching.length || busy) return;
    setBusy(true); setError(null);
    const changes = new Map<string, string>();
    const failed: string[] = [];
    for (const item of matching) {
      try {
        // Somente o responsável é enviado: prazo e agenda permanecem como estão.
        await api('/api/task-processes/' + item.process.id, { method: 'PATCH', body: JSON.stringify({ assignee_id: target }) });
        changes.set(workItemKey(item), target);
      } catch {
        failed.push(item.process.case_number || String(item.process.id));
      }
    }
    setBusy(false);
    const person = assignees?.find(row => String(row.id) === target);
    const message = `${changes.size} processo(s) atribuído(s) a ${person?.name || person?.email || 'responsável'}.`
      + (failed.length ? ` Falharam ${failed.length}: ${failed.slice(0, 5).join(', ')}${failed.length > 5 ? '…' : ''}` : '');
    onAssigned(changes, message);
    if (failed.length) setError(message); else onClose();
  };

  return <div className="task-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <form className="task-react-modal task-assign-modal" role="dialog" aria-modal="true" aria-label="Atribuir prazos" onSubmit={submit}>
      <header><div><h2>Atribuir prazos</h2><p>Define o responsável pelos processos. Os prazos não são alterados.</p></div>
        <button type="button" className="task-modal-close" aria-label="Fechar" disabled={busy} onClick={onClose}>×</button></header>
      <label className="task-select-field"><span>Tipo de tarefa</span>
        <select value={type} disabled={busy || !types.length} onChange={event => setType(event.target.value)}>
          {types.length ? types.map(value => <option key={value} value={value}>{taskTypeLabel(value)}</option>) : <option value="">Nenhuma tarefa pendente</option>}
        </select></label>
      <label className="task-select-field"><span>Prazo</span>
        <select value={deadline} disabled={busy || !deadlineOptions.length} onChange={event => setDeadline(event.target.value)}>
          {deadlineOptions.length ? deadlineOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>) : <option value="">Sem prazos pendentes</option>}
        </select></label>
      <label className="task-select-field"><span>UF</span>
        <select value={uf} disabled={busy || !ufOptions.length} onChange={event => setUf(event.target.value)}>
          <option value="all">Todas ({ofDeadline.length})</option>
          {ufOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select></label>
      <label className="task-select-field"><span>Responsável</span>
        <select value={target} disabled={busy || !assignees?.length} onChange={event => setTarget(event.target.value)}>
          <option value="">{assignees === null ? 'Carregando…' : assignees.length ? 'Selecione' : 'Nenhum usuário habilitado'}</option>
          {(assignees || []).map(person => <option key={person.id} value={String(person.id)}>{person.name || person.email || person.id}</option>)}
        </select></label>
      <label className="task-assign-check"><input type="checkbox" checked={onlyUnassigned} disabled={busy} onChange={event => setOnlyUnassigned(event.target.checked)} /><span>Somente processos sem responsável</span></label>
      <p className="task-assign-summary" role="status"><strong>{matching.length}</strong> {matching.length === 1 ? 'processo será atribuído' : 'processos serão atribuídos'}</p>
      {error ? <p className="task-renderer-error" role="alert">{error}</p> : null}
      <footer><button className="secondary-button" type="button" disabled={busy} onClick={onClose}>Cancelar</button>
        <button className="primary-button" type="submit" disabled={busy || !target || !matching.length}>{busy ? 'Atribuindo…' : 'Atribuir'}</button></footer>
    </form>
  </div>;
}
