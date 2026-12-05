import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarCheck2, Plus, Search, Trash2, UserPlus, X } from 'lucide-react';
import {
  TASK_STATE_META,
  processStatus,
  TASK_STATE_ORDER,
  canManageTasks,
  compareTasks,
  compareWorkItems,
  formatDate,
  indicationLabel,
  isTaskActive,
  normalize,
  pendingCount,
  processAssignedToUser,
  taskAssignedToUser,
  taskState,
  taskTypeLabel,
  workItemKey,
  type MbaUser,
  type Task,
  type TaskProcess,
  type TaskStateKey,
  type WorkItem,
} from './model';
import {
  AgreementRenderer,
  ClosingRenderer,
  MotivoDerrotaRenderer,
  DefenseRenderer,
  PaymentRenderer,
  UnsupportedRenderer,
  type ApiRequest,
} from './renderers';
import { LiminarRenderer } from './LiminarRenderer';
import { ProtocolCollectionRenderer } from './ProtocolCollectionRenderer';
import { CreateTaskModal } from './CreateTaskModal';
import { runtimeQueries, runtimeScope } from './runtimeQueries';
import { loadWorkspaceLists } from './workspaceLists';
import { readWorkspaceProcesses, WORKSPACE_BATCH_SIZE } from './workspaceProcesses';
import { TaskResults } from './TaskResults';
import { AssignmentsBoard } from './AssignmentsBoard';
import { ProcessHeading, TaskBrief } from './TaskExecution';
import { TaskCalendar, type CalendarMode, type CalendarPicking } from './TaskCalendar';
import { AssignDeadlinesBar } from './AssignDeadlinesBar';
import { SelectMenu } from '../dashboard/SelectMenu';
import { getProcessUf } from './processUf';
import './tasks.css';
import '../dashboard/operationalWorkspace.css';
import './taskStation.css';
import './qaWorkspace.css';

const REFRESH_MS = 300000;
const NAVIGATION_REVALIDATE_MS = 45000;

function sessionFingerprint(account: MbaUser | null | undefined) {
  if (!account) return '';
  return JSON.stringify([
    account.id,account.role,runtimeScope(),
    account.is_master_admin === true,
    Object.entries(account.permissions || {}).sort(([left], [right]) => left.localeCompare(right)),
  ]);
}
const LAST_TASK_TYPE_KEY = 'mba-last-task-type';
const CALENDAR_MODE_KEY = 'mba-tasks-calendar-mode';
const HYDRATION_CONCURRENCY = 3;
type TaskStatusFilter = string;
type AssigneeTotal = { id: string; name: string; count: number; task_ids: string[] };

type MbaWindow = Window & typeof globalThis & {
  MBA_CURRENT_USER?: MbaUser | null;
  MBA_API?: { request: ApiRequest; getPortfolioId?:()=>string };
  MBA_TASK_IMPORT?: {
    createTaskWithImportedProcesses: (payload: Record<string, any>, file: File) => Promise<{ rowsImported?: number; rowsSkipped?: number }>;
  };
};

const mbaWindow = window as MbaWindow;

const apiRequest: ApiRequest = (path, options) => {
  if (!mbaWindow.MBA_API) return Promise.reject(new Error('A API ainda não está disponível.'));
  return mbaWindow.MBA_API.request(path, options);
};

function useTasksPageVisible() {
  const [visible, setVisible] = useState(() => document.getElementById('tarefas')?.classList.contains('active') === true);
  useEffect(() => {
    const page = document.getElementById('tarefas');
    if (!page) return undefined;
    const sync = () => setVisible(page.classList.contains('active') && !document.hidden);
    const observer = new MutationObserver(sync);
    observer.observe(page, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);
  return visible;
}

function taskStatusLabel(status: unknown) {
  const key = normalize(status);
  return ({ pending: 'Pendente', in_progress: 'Em execução', completed: 'Concluída', cancelled: 'Cancelada', inactive: 'Inativa' } as Record<string, string>)[key] || String(status || 'Pendente');
}

function taskPendingRows(tasks: Task[], status?: TaskStatusFilter, type?: string) {
  return tasks.filter(task => (!status || status === 'all' || taskState(task) === status) && (!type || type === 'all' || normalize(task.type) === type));
}

function AssignTaskModal({ task, onClose, onAssigned }: { task: Task; onClose: () => void; onAssigned: () => Promise<void> }) {
  const [users, setUsers] = useState<Array<{ id: string; name?: string; email?: string }>>([]);
  const [selected, setSelected] = useState<string[]>(() => task.participant_user_ids || (task.responsible_id ? [task.responsible_id] : []));
  const [priority, setPriority] = useState(['low', 'medium', 'high'].includes(String(task.priority)) ? String(task.priority) : 'medium');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiRequest(`/api/task-assignees?module=${encodeURIComponent(task.type)}`)
      .then(rows => { if (!cancelled) setUsers(Array.isArray(rows) ? rows : []); })
      .catch(cause => { if (!cancelled) setError(cause?.message || 'Não foi possível carregar os usuários.'); });
    return () => { cancelled = true; };
  }, [task.id, task.type]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected.length) {
      setError('Selecione ao menos um usuário ativo.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/tasks/${task.id}`, { method: 'PATCH', body: JSON.stringify({ participant_user_ids: selected, priority }) });
      await onAssigned();
      onClose();
    } catch (cause: any) {
      setError(cause?.message || 'Não foi possível salvar a atribuição.');
    } finally {
      setBusy(false);
    }
  };

  return <div className="task-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose(); }}><form className="task-react-modal" role="dialog" aria-modal="true" aria-label="Atribuir tarefa" onSubmit={submit}><header><div><h2>Atribuir tarefa</h2><p>{taskTypeLabel(task.type)}</p></div><button type="button" className="task-modal-close" disabled={busy} onClick={onClose}>×</button></header><label className="task-select-field"><span>Prioridade da atribuição</span><select value={priority} disabled={busy} onChange={event => setPriority(event.target.value)}><option value="high">Alta</option><option value="medium">Média</option><option value="low">Baixa</option></select><small>Urgente é definido explicitamente aqui; prazo de hoje não eleva a tarefa automaticamente.</small></label><fieldset className="task-participants"><legend>Usuários ativos</legend><p>Os processos atribuídos pelo backend ficam visíveis somente ao respectivo usuário.</p>{users.length ? users.map(userOption => <label key={userOption.id}><input type="checkbox" checked={selected.includes(userOption.id)} disabled={busy} onChange={event => setSelected(current => event.target.checked ? [...current, userOption.id] : current.filter(id => id !== userOption.id))} /><span>{userOption.name || userOption.email || userOption.id}</span></label>) : <small>Nenhum usuário ativo disponível.</small>}</fieldset>{error ? <p className="task-renderer-error" role="alert">{error}</p> : null}<footer><button className="secondary-button" type="button" disabled={busy} onClick={onClose}>Cancelar</button><button className="primary-button" type="submit" disabled={busy}>{busy ? 'Salvando…' : 'Salvar atribuição'}</button></footer></form></div>;
}

function currentTaskTab(): 'management' | 'execution' | 'results' {
  const path = (window.location.hash.startsWith('#/') ? window.location.hash.slice(2) : window.location.pathname).replace(/^\/+|\/+$/g, '');
  if (path === 'tarefas/atribuicoes') return 'management';
  if (path === 'tarefas/resultados') return 'results';
  return 'execution';
}
function navigateTaskTab(route: string) {
  (window as Window & { MBA_NAVIGATE?: (route: string) => boolean }).MBA_NAVIGATE?.(route);
}

export function TasksApp() {
  const pageVisible = useTasksPageVisible();
  const [user, setUser] = useState<MbaUser | null>(() => mbaWindow.MBA_CURRENT_USER || null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [visibleTasks, setVisibleTasks] = useState<Task[]>([]);
  const [processVersion, setProcessVersion] = useState(0);
  const processCache = useRef(new Map<string, TaskProcess[]>());
  const inFlight = useRef(new Map<string, Promise<TaskProcess[]>>());
  const refreshGeneration = useRef(0);
  const processEpoch = useRef(0);
  const [hydrationRevision, setHydrationRevision] = useState(0);
  const lastSuccessfulTaskLoad = useRef(0);
  const prefetchedIdentity = useRef<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<'management' | 'execution' | 'results'>(currentTaskTab);
  const [visitedTabs,setVisitedTabs] = useState(() => new Set([currentTaskTab()]));
  useEffect(() => { setVisitedTabs(previous => previous.has(tab) ? previous : new Set([...previous,tab])); }, [tab]);
  const [selectedAssignee, setSelectedAssignee] = useState(() => mbaWindow.MBA_CURRENT_USER?.is_master_admin || mbaWindow.MBA_CURRENT_USER?.permissions?.['tasks.view_others'] === true ? 'all' : 'mine');
  const [assigneeTotals, setAssigneeTotals] = useState<AssigneeTotal[]>([]);
  const [assigneeError, setAssigneeError] = useState<string | null>(null);
  const assigneeScopeRef = useRef(selectedAssignee);
  const [selectedType, setSelectedType] = useState('all');
  const [selectedUf, setSelectedUf] = useState('all');
  const [search, setSearch] = useState('');
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [deferredKeys, setDeferredKeys] = useState<string[]>([]);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [taskRoute, setTaskRoute] = useState(() => (location.hash.startsWith('#/') ? location.hash.slice(2) : location.pathname).replace(/^\//, ''));
  const [linkedPreview, setLinkedPreview] = useState<WorkItem | null>(null);
  const [linkedError, setLinkedError] = useState<string | null>(null);
  const [assignTask, setAssignTask] = useState<Task | null>(null);
  // Weekly/Monthly são apenas modos de visualização da mesma fila filtrada.
  const [calendarMode, setCalendarMode] = useState<CalendarMode>(() => sessionStorage.getItem(CALENDAR_MODE_KEY) === 'monthly' ? 'monthly' : 'weekly');
  const [calendarAnchor, setCalendarAnchor] = useState(() => new Date());
  const [cardOpen, setCardOpen] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const cardOpener = useRef<HTMLElement | null>(null);
  const changeCalendarMode = useCallback((mode: CalendarMode) => {
    setCalendarMode(mode);
    try { sessionStorage.setItem(CALENDAR_MODE_KEY, mode); } catch { /* Preferência é opcional. */ }
  }, []);
  const closeCard = useCallback(() => {
    setCardOpen(false);
    setLinkedPreview(null);
    setLinkedError(null);
    const opener = cardOpener.current;
    cardOpener.current = null;
    if (opener?.isConnected) window.setTimeout(() => opener.focus(), 0);
  }, []);

  useEffect(() => {
    const sync = () => { const route = (location.hash.startsWith('#/') ? location.hash.slice(2) : location.pathname).replace(/^\//, ''); if (!/^tarefas(?:\/|$)/.test(route)) return; setTab(currentTaskTab()); setTaskRoute((location.hash.startsWith('#/') ? location.hash.slice(2) : location.pathname).replace(/^\//, '')); };
    window.addEventListener('mba:route-changed', sync);
    return () => window.removeEventListener('mba:route-changed', sync);
  }, []);

  const stationRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pageVisible || tab !== 'execution') return;
    const root = stationRef.current;
    if (!root) return;
    const fit = () => {
      const padding = root.closest('.content');
      const bottom = padding ? parseFloat(getComputedStyle(padding).paddingBottom) : 12;
      root.style.setProperty('--task-station-height', `${Math.max(280, (window.innerHeight - root.getBoundingClientRect().top - bottom))}px`);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(root);
    const navbar = document.querySelector('.topbar, .demo-navbar');
    if (navbar) observer.observe(navbar);
    window.addEventListener('resize', fit);
    return () => { observer.disconnect(); window.removeEventListener('resize', fit); };
  }, [pageVisible, tab, user?.permissions?.['tasks.view']]);

  const manager = canManageTasks(user);
  const isMaster = Boolean(user?.is_master_admin);
  const canCreate = isMaster || user?.permissions?.['tasks.create'] === true;
  const canExecute = isMaster || user?.permissions?.['tasks.execute'] === true;
  const canManage = isMaster || user?.permissions?.['tasks.manage'] === true;
  const canViewOtherTasks = isMaster || user?.permissions?.['tasks.view_others'] === true;
  const canViewTeam = canViewOtherTasks;
  const canExecuteTeam = canExecute && canViewOtherTasks && (isMaster || user?.permissions?.['tasks.execute_others'] === true);
  const ownTaskIds = useMemo(() => new Set(tasks.map(task => task.id)), [tasks]);
  const allVisibleTasks = useMemo(
    () => [...visibleTasks].sort(compareTasks), // The API already enforces team visibility.
    [visibleTasks],
  );
  const allAssignedTasks = useMemo(
    () => tasks.filter(task => taskAssignedToUser(task, user, manager)).sort(compareTasks),
    [tasks, user, manager],
  );
  const queueTasks = useMemo(() => {
    if (!canViewTeam || selectedAssignee === 'mine') return allAssignedTasks;
    if (selectedAssignee === 'all') return allVisibleTasks;
    const matching = new Set(assigneeTotals.find(person => person.id === selectedAssignee)?.task_ids || []);
    return allVisibleTasks.filter(task => matching.has(task.id));
  }, [canViewTeam, selectedAssignee, allVisibleTasks, allAssignedTasks, assigneeTotals]);
  const relevantTasks = useMemo(() => queueTasks.filter(isTaskActive), [queueTasks]);

  useEffect(() => {
    let lastIdentity = sessionFingerprint(mbaWindow.MBA_CURRENT_USER);
    const resetSession = () => {
      const next = mbaWindow.MBA_CURRENT_USER;
      const defaultScope = next?.is_master_admin || next?.permissions?.['tasks.view_others'] === true ? 'all' : 'mine';
      refreshGeneration.current += 1;
      lastSuccessfulTaskLoad.current = 0;
      prefetchedIdentity.current = null;
      processEpoch.current += 1;
      processCache.current.clear();
      inFlight.current.clear();
      setHydrationRevision(v => v + 1);
      setTasks([]);
      setVisibleTasks([]);
      setAssigneeTotals([]);
      assigneeScopeRef.current = defaultScope;
      setSelectedAssignee(defaultScope);
      setActiveKey(null);
      setDeferredKeys([]);
      setLinkedPreview(null); setLinkedError(null);
      setProcessVersion(value => value + 1);
    };
    const onAuth = () => {
      const nextUser = mbaWindow.MBA_CURRENT_USER || null;
      const identity = sessionFingerprint(nextUser);
      if (identity === lastIdentity) return;
      lastIdentity = identity;
      resetSession();
      setUser(nextUser);
    };
    const onExpired = () => {
      lastIdentity = '';
      resetSession();
      setUser(null);
      setTasks([]);
      setVisibleTasks([]);
      processCache.current.clear();
      setProcessVersion(value => value + 1);
      setActiveKey(null);
    };
    const onPortfolioChanged = () => {
      lastIdentity = sessionFingerprint(mbaWindow.MBA_CURRENT_USER);
      resetSession();
      setUser(mbaWindow.MBA_CURRENT_USER ? { ...mbaWindow.MBA_CURRENT_USER } : null);
    };
    window.addEventListener('mba:portfolio-changed', onPortfolioChanged);
    window.addEventListener('mba:authenticated', onAuth);
    window.addEventListener('mba:profile-ready', onAuth);
    window.addEventListener('mba:session-expired', onExpired);
    window.addEventListener('mba:logged-out', onExpired);
    return () => {
      window.removeEventListener('mba:portfolio-changed', onPortfolioChanged);
      window.removeEventListener('mba:authenticated', onAuth);
      window.removeEventListener('mba:profile-ready', onAuth);
      window.removeEventListener('mba:session-expired', onExpired);
      window.removeEventListener('mba:logged-out', onExpired);
    };
  }, []);

  useEffect(() => {
    if (pageVisible && mbaWindow.MBA_CURRENT_USER) setUser(mbaWindow.MBA_CURRENT_USER);
  }, [pageVisible]);

  const hydrateTask = useCallback(async (task: Task, force = false) => {
    if (!force && processCache.current.has(task.id)) return processCache.current.get(task.id) || [];
    if (inFlight.current.has(task.id)) return inFlight.current.get(task.id)!;

    const scopeIdentity=runtimeScope();
    const epoch = processEpoch.current;
    const sessionUserId = user?.id;
    const scope = assigneeScopeRef.current;
    const assignee = scope === 'mine' ? sessionUserId : scope === 'all' ? null : scope;
    const query = `?active_only=1${assignee ? `&assignee_id=${encodeURIComponent(assignee)}` : ''}`;
    const promise = apiRequest(`/api/tasks/${task.id}/processes${query}`)
      .then(rows => {
        if (epoch !== processEpoch.current || scopeIdentity!==runtimeScope() || mbaWindow.MBA_CURRENT_USER?.id !== sessionUserId || assigneeScopeRef.current !== scope) return [];
        const list = (Array.isArray(rows) ? rows : []).filter(process => canViewTeam || processAssignedToUser(task, process, user, manager));
        processCache.current.set(task.id, list);
        setProcessVersion(value => value + 1);
        return list;
      })
      .finally(() => { if (inFlight.current.get(task.id) === promise) inFlight.current.delete(task.id); });
    inFlight.current.set(task.id, promise);
    return promise;
  }, [user, manager, canViewTeam]);

  const hydrateInBackground = useCallback(async (taskList: Task[]) => {
    const missing = taskList.filter(task => isTaskActive(task) && !processCache.current.has(task.id));
    const identity = runtimeScope();
    const scope = assigneeScopeRef.current;
    const sessionUserId = user?.id;
    const assignee = scope === 'mine' ? sessionUserId : scope === 'all' ? null : scope;
    const epoch = processEpoch.current;
    const valid = () => epoch === processEpoch.current && identity === runtimeScope()
      && scope === assigneeScopeRef.current && sessionUserId === mbaWindow.MBA_CURRENT_USER?.id;
    for (let index = 0; index < missing.length; index += WORKSPACE_BATCH_SIZE) {
      if (!valid()) return;
      const chunk = missing.slice(index, index + WORKSPACE_BATCH_SIZE)
        .filter(task => !processCache.current.has(task.id) && !inFlight.current.has(task.id));
      if (!chunk.length) continue;
      const pending = readWorkspaceProcesses(apiRequest, chunk.map(task => task.id), assignee);
      const perTask = chunk.map(task => {
        const promise = pending.then(groups => {
          if (!valid()) return [];
          const rows = groups[task.id].filter(process => canViewTeam || processAssignedToUser(task, process, user, manager));
          processCache.current.set(task.id, rows);
          return rows;
        }).finally(() => { if (inFlight.current.get(task.id) === promise) inFlight.current.delete(task.id); });
        inFlight.current.set(task.id, promise);
        return promise;
      });
      const results = await Promise.allSettled(perTask);
      if (!valid()) return;
      const failed = results.find(result => result.status === 'rejected');
      if (failed?.status === 'rejected') {
        // Backward-compatible deployment: only use the old route for an
        // unsupported batch or bounded-size rejection, never for auth errors.
        if ([404, 405, 422].includes(failed.reason?.status)) {
          for (let offset = 0; offset < chunk.length && valid(); offset += HYDRATION_CONCURRENCY) {
            const legacy = chunk.slice(offset, offset + HYDRATION_CONCURRENCY);
            const fallback = await Promise.allSettled(legacy.map(task => hydrateTask(task)));
            if (fallback.some(result => result.status === 'rejected') && valid()) setLoadError('Não foi possível carregar todos os processos.');
          }
        } else setLoadError(failed.reason?.message || 'Não foi possível carregar todos os processos.');
      } else setProcessVersion(value => value + 1);
    }
  }, [hydrateTask, user, manager, canViewTeam]);

  useEffect(() => {
    const match = /^tarefas\/item\/([a-f0-9-]{36})\/([a-f0-9-]{36})$/.exec(taskRoute);
    setLinkedPreview(null); setLinkedError(null);
    if (!match || !pageVisible || !user?.permissions?.['tasks.view']) return;
    let active = true;
    setTab('execution'); setSearch(''); setSelectedType('all'); setSelectedUf('all');
    Promise.all([apiRequest('/api/tasks/' + match[1]), apiRequest('/api/task-processes/' + match[2])]).then(([task, process]) => {
      if (!active) return;
      if (process.task_id !== task.id) throw new Error('Tarefa e processo não correspondem.');
      if (!user.permissions?.['tasks.execute'] || !(canExecuteTeam || processAssignedToUser(task, process, user, manager)) || ['completed','inactive','cancelled'].includes(normalize(task.status)) || ['completed','inactive','cancelled','waiting'].includes(normalize(process.status))) {
        setLinkedPreview({task, process}); setCardOpen(true);
        return;
      }
      const cached = processCache.current.get(task.id) || [];
      processCache.current.set(task.id, [...cached.filter(p => p.id !== process.id),process]);
      if (canViewTeam && !processAssignedToUser(task, process, user, manager)) { assigneeScopeRef.current = String(process.assignee_id || '__unassigned__'); setSelectedAssignee(assigneeScopeRef.current); processEpoch.current += 1; processCache.current.clear(); inFlight.current.clear(); setHydrationRevision(v => v + 1); }
      setTasks(rows => [...rows.filter(t => t.id !== task.id),task]);
      setProcessVersion(v=>v+1); setActiveKey(task.id+':'+process.id); setCardOpen(true);
    }).catch(error => {if(active){ setLinkedError(error?.message || 'Não foi possível abrir a tarefa.'); setCardOpen(true); }});
    return () => {active=false;};
  }, [taskRoute, pageVisible, user]);

  const readTaskLists = useCallback((force = false) => {
    const identity = runtimeScope();
    const read = (path: string) => runtimeQueries.fetchQuery({
      queryKey: ['runtime-v2', identity, 'task-workspace-list', path],
      queryFn: () => apiRequest(path),
      staleTime: force ? 0 : NAVIGATION_REVALIDATE_MS,
    });
    return loadWorkspaceLists(read, isMaster, canViewOtherTasks);
  }, [isMaster, canViewOtherTasks]);

  // Only fetch the authorized lightweight task lists before entering the module.
  // Process details and assignee counts are still loaded on demand.
  useEffect(() => {
    const identity = runtimeScope();
    if (pageVisible || document.hidden || !user?.permissions?.['tasks.view'] || !identity || prefetchedIdentity.current === identity) return;
    prefetchedIdentity.current = identity;
    void readTaskLists().catch(() => { /* Opening the module retries normally. */ });
  }, [pageVisible, user, readTaskLists]);

  const refreshAssigneeTotals = useCallback(async (force = false) => {
    if (!user?.permissions?.['tasks.view']) return;
    const identity = runtimeScope();
    try {
      const rows = await runtimeQueries.fetchQuery({
        queryKey: ['runtime-v2', identity, 'task-queue-assignees'],
        queryFn: () => apiRequest('/api/tasks/queue-assignees'),
        staleTime: force ? 0 : NAVIGATION_REVALIDATE_MS,
      });
      if (identity !== runtimeScope() || mbaWindow.MBA_CURRENT_USER?.id !== user.id) return;
      setAssigneeTotals(Array.isArray(rows) ? rows : []);
      setAssigneeError(null);
    } catch (error: any) {
      if (identity === runtimeScope()) setAssigneeError(error?.message || 'Não foi possível carregar os responsáveis.');
    }
  }, [user?.id, user?.permissions?.['tasks.view']]);

  const changeAssignee = useCallback((next: string) => {
    assigneeScopeRef.current = next;
    refreshGeneration.current += 1;
    processEpoch.current += 1;
    processCache.current.clear();
    inFlight.current.clear();
    setHydrationRevision(v => v + 1);
    setProcessVersion(v => v + 1);
    setActiveKey(null);
    setLoading(false);
    setSelectedAssignee(next);
  }, []);

  const loadTaskList = useCallback(async (resetCache = false, force = resetCache) => {
    if (!user?.permissions?.['tasks.view']) return;
    const generation = ++refreshGeneration.current;
    setLoading(resetCache || lastSuccessfulTaskLoad.current === 0);
    setLoadError(null);
    try {
      const identity = runtimeScope();
      void refreshAssigneeTotals(force);
      const [rows, otherRows] = await readTaskLists(force);
      if (identity !== runtimeScope()) return;
      if (refreshGeneration.current !== generation) return;
      const nextTasks = Array.isArray(rows) ? rows as Task[] : [];
      const nextVisibleTasks = Array.isArray(otherRows) ? otherRows as Task[] : nextTasks;
      if (resetCache) {
        processEpoch.current += 1;
        processCache.current.clear();
        inFlight.current.clear();
        setHydrationRevision(v => v + 1);
        setProcessVersion(value => value + 1);
        setActiveKey(null);
      }
      setTasks(nextTasks);
      setVisibleTasks(nextVisibleTasks);
      lastSuccessfulTaskLoad.current = Date.now();

    } catch (cause: any) {
      if (refreshGeneration.current === generation) setLoadError(cause?.message || 'Não foi possível carregar as tarefas.');
    } finally {
      if (refreshGeneration.current === generation) setLoading(false);
    }
  }, [user, readTaskLists, refreshAssigneeTotals]);

  useEffect(() => {
    if (!pageVisible || tab === 'results' || !user?.permissions?.['tasks.view']) return;
    if (Date.now() - lastSuccessfulTaskLoad.current < NAVIGATION_REVALIDATE_MS) return;
    void loadTaskList(false);
  }, [pageVisible, tab, user]);

  // Another authorized user completed/assigned a task in this portfolio.
  // Coalesce simultaneous events; never reset active forms while typing.
  useEffect(() => {
    if (!pageVisible || tab === 'results' || !user?.permissions?.['tasks.view']) return undefined;
    let pending: number | undefined;
    const changed = (event: Event) => {
      if ((event as CustomEvent<{module?: string}>).detail?.module !== 'tarefas') return;
      window.clearTimeout(pending);
      pending = window.setTimeout(() => {
        void loadTaskList(false, true);
      }, 600);
    };
    window.addEventListener('mba:realtime-invalidate', changed);
    return () => {
      window.clearTimeout(pending);
      window.removeEventListener('mba:realtime-invalidate', changed);
    };
  }, [pageVisible, tab, user?.id, loadTaskList]);

  useEffect(() => {
    if (!pageVisible || tab === 'results' || !user?.permissions?.['tasks.view']) return undefined;
    const timer = window.setInterval(async () => {
      try {
        const identity = runtimeScope();
        void refreshAssigneeTotals(true);
        const [rows, otherRows] = await readTaskLists(true);
        if (identity !== runtimeScope() || mbaWindow.MBA_CURRENT_USER?.id !== user?.id) return;
        const freshTasks = Array.isArray(rows) ? rows as Task[] : [];
        setTasks(freshTasks);
        setVisibleTasks(Array.isArray(otherRows) ? otherRows as Task[] : freshTasks);
        const activeTaskId = activeKey?.split(':')[0];
        const task = freshTasks.find(item => String(item.id) === String(activeTaskId));
        if (task) await hydrateTask(task, true);
      } catch (_error) {
        // Atualização silenciosa: preserva a fila atual em caso de falha transitória.
      }
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [pageVisible, tab, user?.id, activeKey, hydrateTask, readTaskLists, refreshAssigneeTotals]);

  const workItems = useMemo(() => {
    void processVersion;
    const result: WorkItem[] = [];
    for (const task of queueTasks) {
      const rows = processCache.current.get(task.id) || [];
      for (const process of rows) {
        if (selectedAssignee === 'mine' && !processAssignedToUser(task, process, user, manager)) continue;
        if (selectedAssignee !== 'mine' && selectedAssignee !== 'all' && String(process.assignee_id || '__unassigned__') !== selectedAssignee) continue;
        result.push({ task, process });
      }
    }
    return result.sort((a, b) => {
      const ai = deferredKeys.indexOf(workItemKey(a)), bi = deferredKeys.indexOf(workItemKey(b));
      if (ai >= 0 || bi >= 0) return ai < 0 ? -1 : bi < 0 ? 1 : ai - bi;
      return compareWorkItems(a, b);
    });
  }, [queueTasks, selectedAssignee, user, manager, processVersion, deferredKeys]);

  const pendingForTask = useCallback((task: Task) => {
    void processVersion;
    const rows = processCache.current.get(task.id);
    if (rows) return rows.filter(process => normalize(process.status) !== 'completed').length;
    return pendingCount(task);
  }, [processVersion]);

  // Somente tipos disponíveis na carteira/fila deste usuário.
  const typeOptions = useMemo(() => [
    { value: 'all', label: 'Todos' },
    ...Array.from(new Set(relevantTasks.map(task => normalize(task.type))))
      .filter(Boolean)
      .sort((a, b) => taskTypeLabel(a).localeCompare(taskTypeLabel(b), 'pt-BR'))
      .map(type => ({ value: type, label: taskTypeLabel(type) })),
  ], [relevantTasks]);
  const navPendingCount = relevantTasks.reduce((sum, task) => sum + pendingForTask(task), 0);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('mba:task-pending-count', { detail: { count: navPendingCount } }));
  }, [navPendingCount, user?.id]);
  const assigneeOptions = useMemo(() => {
    const ownCount = assigneeTotals.find(person => person.id === user?.id)?.count || 0;
    if (!canViewTeam) return [{ value: 'mine', label: `Meus prazos (${ownCount})` }];
    const total = assigneeTotals.reduce((sum, person) => sum + person.count, 0);
    return [{ value: 'mine', label: `Meus prazos (${ownCount})` },
      { value: 'all', label: `Toda a equipe (${total})` },
      ...assigneeTotals.filter(person => person.id !== user?.id).map(person => ({ value: person.id, label: `${person.name} (${person.count})` }))];
  }, [assigneeTotals, user?.id, canViewTeam]);
  const ufOptions = useMemo(() => {
    const ufs = new Set<string>();
    let unknown = false;
    for (const { process } of workItems) {
      const uf = getProcessUf(process);
      if (uf) ufs.add(uf); else unknown = true;
    }
    return [{ value: 'all', label: 'Todas' },
      ...Array.from(ufs).sort((a, b) => a.localeCompare(b, 'pt-BR')).map(uf => ({ value: uf, label: uf })),
      ...(unknown ? [{ value: '__unknown__', label: 'Não informada' }] : [])];
  }, [workItems]);

  const filteredItems = useMemo(() => workItems.filter(item => {
    const status = processStatus(item, deferredKeys.includes(workItemKey(item)));
    if (!isTaskActive(item.task) || ['completed','cancelled','inactive','waiting'].includes(status)) return false;
    if (selectedUf !== 'all' && (getProcessUf(item.process) || '__unknown__') !== selectedUf) return false;
    if (selectedType !== 'all' && normalize(item.task.type) !== selectedType) return false;
    if (!search.trim()) return true;
    const number = String(item.process.case_number || '').toLowerCase();
    const needle = search.trim().toLowerCase();
    return number.includes(needle) || (/^[\d.\-\s]+$/.test(needle) && number.replace(/\D/g,'').includes(needle.replace(/\D/g,'')));
  }), [workItems, selectedUf, selectedType, search, deferredKeys]);

  useEffect(() => {
    if (!pageVisible || tab !== 'execution') return;
    const preferred = normalize(sessionStorage.getItem(LAST_TASK_TYPE_KEY));
    const candidates = taskPendingRows(queueTasks, 'all', selectedType).filter(task => isTaskActive(task) && !processCache.current.has(task.id))
      .sort((a,b) => Number(normalize(b.type) === preferred) - Number(normalize(a.type) === preferred) || compareTasks(a,b));
    if (!candidates.length) return;
    void hydrateInBackground(candidates);
  }, [pageVisible, tab, selectedType, queueTasks, hydrateInBackground, hydrationRevision]);

  useEffect(() => {
    if (!filteredItems.length) {
      setActiveKey(null);
      return;
    }
    if (!activeKey || !filteredItems.some(item => workItemKey(item) === activeKey)) setActiveKey(workItemKey(filteredItems[0]));
  }, [filteredItems, activeKey]);

  // Toggle "Atribuir prazos": seleção no próprio Weekly/Monthly, sem abrir a execução.
  const canAssignDeadlines = isMaster || user?.permissions?.['tasks.assign'] === true;
  const [assigning, setAssigning] = useState(false);
  const [pickedKeys, setPickedKeys] = useState<Set<string>>(() => new Set());
  const pickedItems = useMemo(() => filteredItems.filter(item => pickedKeys.has(workItemKey(item))), [filteredItems, pickedKeys]);
  const togglePick = useCallback((item: WorkItem) => setPickedKeys(current => {
    const next = new Set(current); const key = workItemKey(item);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  }), []);
  const picking = useMemo<CalendarPicking | null>(() => assigning ? { keys: pickedKeys, onToggle: togglePick } : null, [assigning, pickedKeys, togglePick]);
  const exitAssigning = useCallback(() => { setAssigning(false); setPickedKeys(new Set()); }, []);
  useEffect(() => { if (tab !== 'execution' || !canAssignDeadlines) exitAssigning(); }, [tab, canAssignDeadlines, exitAssigning]);
  const applyAssignments = useCallback((changes: Map<string, string>, message: string) => {
    setActionNotice(message);
    if (!changes.size) return;
    const touched = new Set<string>();
    for (const [key, assignee] of changes) {
      const [taskId, processId] = key.split(':');
      touched.add(taskId);
      const rows = processCache.current.get(taskId) || [];
      processCache.current.set(taskId, rows.map(row => String(row.id) === processId ? { ...row, assignee_id: assignee } : row));
    }
    setPickedKeys(current => new Set([...current].filter(key => !changes.has(key))));
    setProcessVersion(value => value + 1);
    window.setTimeout(() => {
      for (const task of tasks) if (touched.has(String(task.id))) void hydrateTask(task, true);
    }, 250);
  }, [tasks, hydrateTask]);

  const activeItem = useMemo(() => filteredItems.find(item => workItemKey(item) === activeKey) || null, [filteredItems, activeKey]);
  const cardVisible = cardOpen && Boolean(activeItem || linkedPreview || linkedError);
  useEffect(() => {
    if (!cardVisible) return undefined;
    cardRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) closeCard(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cardVisible, closeCard]);
  const queueHydrating = relevantTasks.some(task => (selectedType === 'all' || normalize(task.type) === selectedType) && !processCache.current.has(task.id));
  const qaDraftKey = activeItem ? 'mba-qa-v2:' + String(user?.id || 'no-user') + ':' + String(mbaWindow.MBA_API?.getPortfolioId?.() || 'no-portfolio') + ':' + activeItem.task.id + ':' + activeItem.process.id : '';
  const chooseNext = useCallback((completedKey: string) => {
    const index = filteredItems.findIndex(item => workItemKey(item) === completedKey);
    const remaining = filteredItems.filter(item => workItemKey(item) !== completedKey && normalize(item.process.status) !== 'completed');
    const next = filteredItems.slice(index + 1).find(item => normalize(item.process.status) !== 'completed') || remaining[0] || null;
    setActiveKey(next ? workItemKey(next) : null);
  }, [filteredItems]);

  const markCompleted = useCallback((task: Task, process: TaskProcess) => {
    setActionNotice(`Análise de ${process.case_number || 'processo'} registrada.`);
    setCardOpen(false);
    const key = `${task.id}:${process.id}`;
    chooseNext(key);
    const rows = processCache.current.get(task.id) || [];
    processCache.current.set(task.id, rows.map(row => String(row.id) === String(process.id) ? { ...row, status: 'completed', updated_at: new Date().toISOString() } : row));
    setTasks(current => current.map(row => String(row.id) === String(task.id) ? { ...row, completed_processes: Number(row.completed_processes || 0) + 1 } : row));
    setProcessVersion(value => value + 1);
    window.setTimeout(() => { void hydrateTask(task, true); }, 250);
  }, [chooseNext, hydrateTask]);

  // O envio do motivo avança a fila sem contar conclusão antes do worker Benner.
  const markMotivoQueued = useCallback((task: Task, process: TaskProcess) => {
    setActionNotice(`Motivo do processo ${process.case_number || ''} enviado à fila Benner.`);
    setCardOpen(false);
    const key = workItemKey({ task, process });
    chooseNext(key);
    const rows = processCache.current.get(task.id) || [];
    processCache.current.set(task.id, rows.map(row => String(row.id) === String(process.id)
      ? { ...row, status: 'waiting' as const, source_metadata: { ...(row.source_metadata || {}), motivo_status: 'NA_FILA' } }
      : row));
    setProcessVersion(version => version + 1);
    // Status definitivo só é atualizado pelo worker; o refresh normal recupera pendências.
  }, [chooseNext]);

  const markClosingDeferred = useCallback((task: Task, process: TaskProcess, reopenAt: string) => {
    const key = workItemKey({ task, process });
    setCardOpen(false);
    setActionNotice(`Processo ${process.case_number || ''} reagendado para ${new Date(reopenAt + 'T12:00:00').toLocaleDateString('pt-BR')}.`);
    chooseNext(key);
    const rows = processCache.current.get(task.id) || [];
    processCache.current.set(task.id, rows.map(item => String(item.id) === String(process.id)
      ? { ...item, status: 'waiting', source_metadata: {
        ...(item.source_metadata || {}), closing_reopen_at: reopenAt,
      } } : item));
    setProcessVersion(value => value + 1);
    window.setTimeout(() => { void hydrateTask(task, true); }, 250);
  }, [chooseNext, hydrateTask]);

  const markSkipped = useCallback((task: Task, process: TaskProcess) => {
    setDeferredKeys(current => [...current.filter(key => key !== `${task.id}:${process.id}`), `${task.id}:${process.id}`]);
    setActionNotice(`${process.case_number || 'Processo'} enviado para o final da fila.`);
    setCardOpen(false);
    const rows = [...(processCache.current.get(task.id) || [])];
    const index = rows.findIndex(row => String(row.id) === String(process.id));
    if (index >= 0) {
      const [skipped] = rows.splice(index, 1);
      rows.push(skipped);
      processCache.current.set(task.id, rows);
      setProcessVersion(value => value + 1);
    }
    const key = `${task.id}:${process.id}`;
    const currentIndex = filteredItems.findIndex(item => workItemKey(item) === key);
    const next = filteredItems[currentIndex + 1] || filteredItems.find(item => workItemKey(item) !== key) || null;
    setActiveKey(next ? workItemKey(next) : key);
    window.setTimeout(() => { void hydrateTask(task, true); }, 250);
  }, [filteredItems, hydrateTask]);

  const alignAgreement = useCallback((task: Task, agreement: TaskProcess | null) => {
    if (!agreement) return;
    const rows = processCache.current.get(task.id) || [];
    const match = rows.find(row => String(row.id) === String(agreement.id)) || rows.find(row => String(row.case_number || '') === String(agreement.case_number || ''));
    if (match) setActiveKey(`${task.id}:${match.id}`);
  }, []);

  const completeAgreement = useCallback((task: Task, previous: TaskProcess, next: TaskProcess | null) => {
    setActionNotice(`Análise de ${previous.case_number || 'acordo'} registrada.`);
    const rows = processCache.current.get(task.id) || [];
    const match = rows.find(row => String(row.id) === String(previous.id)) || rows.find(row => String(row.case_number || '') === String(previous.case_number || ''));
    if (match) {
      processCache.current.set(task.id, rows.map(row => String(row.id) === String(match.id) ? { ...row, status: 'completed', updated_at: new Date().toISOString() } : row));
      setTasks(current => current.map(row => String(row.id) === String(task.id) ? { ...row, completed_processes: Number(row.completed_processes || 0) + 1 } : row));
      setProcessVersion(value => value + 1);
    }
    if (next) alignAgreement(task, next);
    else { setActiveKey(null); setCardOpen(false); }
    window.setTimeout(() => { void hydrateTask(task, true); }, 250);
  }, [alignAgreement, hydrateTask]);

  const skipAgreement = useCallback((task: Task, previous: TaskProcess, next: TaskProcess | null) => {
    setActionNotice(`${previous.case_number || 'Acordo'} deixado para depois.`);
    setDeferredKeys(current => [...current.filter(key => key !== `${task.id}:${previous.id}`), `${task.id}:${previous.id}`]);
    const rows = [...(processCache.current.get(task.id) || [])];
    const index = rows.findIndex(row => String(row.id) === String(previous.id) || String(row.case_number || '') === String(previous.case_number || ''));
    if (index >= 0) {
      const [skipped] = rows.splice(index, 1);
      rows.push(skipped);
      processCache.current.set(task.id, rows);
      setProcessVersion(value => value + 1);
    }
    if (next) alignAgreement(task, next);
    window.setTimeout(() => { void hydrateTask(task, true); }, 250);
  }, [alignAgreement, hydrateTask]);

  const openItem = (item: WorkItem) => {
    cardOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    selectItem(item);
    setCardOpen(true);
  };

  const selectItem = (item: WorkItem) => {
    setLinkedPreview(null);
    setLinkedError('');
    if (normalize(item.task.type) === 'acordos' && activeItem?.task.id === item.task.id) return;
    sessionStorage.setItem(LAST_TASK_TYPE_KEY, normalize(item.task.type));
    setActiveKey(workItemKey(item));
  };

  const executeTask = async (task: Task) => {
    setLinkedPreview(null);
    setLinkedError('');
    if (!isTaskActive(task) || pendingCount(task) <= 0) return;
    setTab('execution');
    setSelectedType(normalize(task.type));
    sessionStorage.setItem(LAST_TASK_TYPE_KEY, normalize(task.type));
    const rows = await hydrateTask(task);
    const first = rows.filter(process => normalize(process.status) !== 'completed').sort((a, b) => Number(a.position ?? Number.MAX_SAFE_INTEGER) - Number(b.position ?? Number.MAX_SAFE_INTEGER))[0];
    setActiveKey(first ? `${task.id}:${first.id}` : null);
  };

  const deleteTask = async (task: Task) => {
    const pending = pendingCount(task);
    if (!window.confirm(`Excluir o lote "${task.title || taskTypeLabel(task.type)}"?\n\n${pending} pendência(s) deixarão de aparecer. O histórico será preservado.`)) return;
    try {
      await apiRequest(`/api/tasks/${task.id}`, { method: 'DELETE' });
      processCache.current.delete(task.id);
      await loadTaskList(true);
    } catch (cause: any) {
      window.alert(cause?.message || 'Não foi possível excluir a tarefa.');
    }
  };

    if(!user && currentTaskTab()==='results' && (document.body.classList.contains('auth-validating')||document.body.classList.contains('auth-unavailable')))return <div className="tasks-react-root">
    <nav className="analytics-subnav tasks-react-subnav" aria-label="Tarefas"><button disabled>Tarefas</button><button disabled className="active">Analytics</button></nav>
    <TaskResults api={apiRequest} visible={false} canViewOthers={false}/>
  </div>;
  if (!user?.permissions?.['tasks.view']) return <div className="tasks-react-state"><strong>Sem acesso ao módulo de tarefas</strong><span>Solicite a autorização tasks.view.</span></div>;

  const activeState = activeItem ? taskState(activeItem.task) : null;

  const shellTabs = document.getElementById('mba-shell-tabs');
  const tasksTabs = <nav className="analytics-subnav tasks-react-subnav" aria-label="Seções de Tarefas">
    <button type="button" className={tab !== 'results' ? 'active' : ''} onClick={() => { setSelectedType('all'); navigateTaskTab('tarefas'); }}>Tarefas</button>
    <button type="button" className={tab === 'results' ? 'active' : ''} onClick={() => navigateTaskTab('tarefas/resultados')}>Analytics</button>
  </nav>;
  return <div ref={stationRef} className={`tasks-react-root ${tab === 'execution' ? 'task-station' : ''}`}>
    {shellTabs ? (pageVisible ? createPortal(tasksTabs,shellTabs) : null) : tasksTabs}
    {visitedTabs.has('results') ? <div hidden={tab !== 'results'}><TaskResults key={runtimeScope()} api={apiRequest} visible={pageVisible && tab === 'results'} canViewOthers={isMaster || (user?.role === "legal_leader" && canViewOtherTasks)} userId={user?.id} userName={(user as MbaUser & {name?:string;nome?:string}|undefined)?.name || (user as MbaUser & {nome?:string}|undefined)?.nome} /></div> : null}

    {visitedTabs.has('management') && (manager || canViewOtherTasks) ? <div hidden={tab !== 'management'}><div className="task-management-return"><button type="button" className="secondary-button" onClick={() => navigateTaskTab('tarefas')}>Voltar às tarefas</button></div><AssignmentsBoard key={runtimeScope()} tasks={allVisibleTasks} api={apiRequest} visible={pageVisible && tab === 'management'} canAssign={isMaster || user?.permissions?.['tasks.assign'] === true} /></div> : null}

    {visitedTabs.has('execution') ? <div hidden={tab !== 'execution'} style={{display:tab==='execution'?'contents':'none'}}>

      {loadError ? <div className="workbench-notice" role="alert"><span>Não foi possível atualizar a fila. {loadError}</span><button type="button" onClick={() => void loadTaskList(true)}>Tentar novamente</button></div> : null}
      {actionNotice ? <div className="execution-notification" role="status"><span>{actionNotice}</span><button type="button" aria-label="Fechar confirmação" onClick={() => setActionNotice(null)}>×</button></div> : null}
      <section className="tasks-workspace task-calendar-workspace">
        <div className="task-agenda-filters">
          <div className="queue-station-filters">
        <SelectMenu label="Tipo de tarefa" value={selectedType} options={typeOptions} onChange={value => { setSelectedType(value); setActiveKey(null); }} />
        <SelectMenu label="Responsável" searchable searchPlaceholder="Buscar responsável" value={selectedAssignee} options={assigneeOptions} onChange={changeAssignee} />
        <SelectMenu label="UF" searchable value={selectedUf} options={ufOptions} onChange={value => { setSelectedUf(value); setActiveKey(null); }} />
          <div className="task-agenda-search"><span>Processo</span><label className="tasks-process-search"><Search size={15}/><input value={search} type="search" aria-label="Buscar processo" placeholder="Buscar processo" onChange={event => setSearch(event.target.value)} /></label></div>
          </div>
          {assigneeError ? <small className="tasks-queue-load-error" role="alert">{assigneeError}</small> : null}
        </div>
        <main className="tasks-execution-panel">{!filteredItems.length ? <div className="tasks-react-state"><strong>{loading || queueHydrating ? 'Carregando tarefas' : 'Nenhum processo selecionado'}</strong><span>{loadError || (relevantTasks.length ? 'Selecione um filtro com processos pendentes.' : 'Não há tarefas atribuídas a este usuário.')}</span>{loadError ? <button className="secondary-button" type="button" onClick={() => void loadTaskList(true)}>Tentar novamente</button> : null}</div> : null}<TaskCalendar searching={Boolean(search.trim())} actions={<div className="task-agenda-actions">
            {(manager || canViewOtherTasks) ? <button type="button" className="secondary-button" onClick={() => navigateTaskTab('tarefas/atribuicoes')}><UserPlus size={14}/> Atribuições</button> : null}
            {canAssignDeadlines ? <button type="button" className={`secondary-button task-assign-toggle ${assigning ? 'active' : ''}`} role="switch" aria-checked={assigning} onClick={() => assigning ? exitAssigning() : (setAssigning(true), setCardOpen(false))}><CalendarCheck2 size={14}/> Atribuir prazos</button> : null}
            {canCreate ? <button type="button" className="secondary-button" onClick={() => setCreateOpen(true)}><Plus size={14}/> Nova tarefa</button> : null}
          </div>} items={filteredItems} mode={calendarMode} anchor={calendarAnchor} activeKey={activeKey} onModeChange={changeCalendarMode} onAnchorChange={setCalendarAnchor} onOpen={openItem} picking={picking} />{assigning ? <AssignDeadlinesBar api={apiRequest} picked={pickedItems} onClear={() => setPickedKeys(new Set())} onExit={exitAssigning} onAssigned={applyAssignments} /> : null}{cardVisible ? <div className="task-card-layer" onMouseDown={event => { if (event.target === event.currentTarget) closeCard(); }}><div className="task-card-shell" ref={cardRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={activeItem ? `Execução de ${activeItem.process.case_number || 'processo'}` : 'Detalhe da tarefa'}>{linkedError || (!linkedPreview && !activeItem) ? <div className="task-card-bar"><button type="button" onClick={closeCard} aria-label="Fechar e voltar à visualização"><X size={14}/> Fechar</button></div> : null}{linkedError ? <div className="tasks-react-state" role="alert">{linkedError}</div> : linkedPreview ? <article className="tasks-renderer-card execution-card"><ProcessHeading task={linkedPreview.task} process={linkedPreview.process} onClose={closeCard}/><div className="task-form-content"><h3>{linkedPreview.task.title}</h3><p>Status: {taskStatusLabel(linkedPreview.process.status)} · Prioridade: {linkedPreview.task.priority}</p><p>Responsável: {linkedPreview.task.responsible_name || linkedPreview.process.assignee_id || 'Não informado'}</p><p>Prazo: {formatDate(linkedPreview.task.deadline_at)}</p><p role="status">Consulta da tarefa. A execução exige atribuição e tarefa pendente.</p></div></article> : activeItem && !canExecuteTeam && !processAssignedToUser(activeItem.task, activeItem.process, user, manager) ? <article className="tasks-renderer-card execution-card"><ProcessHeading task={activeItem.task} process={activeItem.process} onClose={closeCard}/><TaskBrief task={activeItem.task} process={activeItem.process}/><div className="task-form-content"><p><strong>Visualização da equipe</strong></p><p>Responsável selecionado: {assigneeTotals.find(person => person.id === activeItem.process.assignee_id)?.name || 'Não informado'}</p><p>Prazo: {formatDate(activeItem.task.deadline_at)}</p><p>Você pode consultar este prazo. A execução exige permissão específica para tarefas de outros responsáveis.</p></div></article> : activeItem ? <><article className="tasks-renderer-card execution-card"><ProcessHeading task={activeItem.task} process={activeItem.process} onClose={closeCard}/><TaskBrief task={activeItem.task} process={activeItem.process}/><div className="tasks-renderer-body" key={normalize(activeItem.task.type) === 'acordos' ? `agreement:${activeItem.task.id}` : workItemKey(activeItem)}>{normalize(activeItem.process.status) === 'completed' ? <div className="tasks-renderer-state"><strong>Processo concluído</strong></div> : normalize(activeItem.task.type) === 'liminar' ? <LiminarRenderer api={apiRequest} task={activeItem.task} process={activeItem.process} draftKey={qaDraftKey} onCompleted={process => markCompleted(activeItem.task, process)} onSkipped={process => markSkipped(activeItem.task, process)} /> : normalize(activeItem.task.type) === 'defesa' ? <DefenseRenderer api={apiRequest} task={activeItem.task} process={activeItem.process} draftKey={qaDraftKey} onCompleted={process => markCompleted(activeItem.task, process)} onSkipped={process => markSkipped(activeItem.task, process)} /> : normalize(activeItem.task.type) === 'encerramento' ? <ClosingRenderer api={apiRequest} task={activeItem.task} process={activeItem.process} draftKey={qaDraftKey} onCompleted={process => markCompleted(activeItem.task, process)} onDeferred={(process, reopenAt) => markClosingDeferred(activeItem.task, process, reopenAt)} onSkipped={process => markSkipped(activeItem.task, process)} /> : normalize(activeItem.task.type) === 'motivo_derrota' ? (
      (activeItem.process.assignee_id !== user?.id && !canManage)
        ? <div className="task-form-content motivo-derrota-reassignment">
            <h3>Processo atribuído a outro analista</h3>
            <p>Para alterar o responsável, utilize Atribuições. Não é possível registrar o motivo em nome de outra pessoa.</p>
            {(isMaster || user?.permissions?.['tasks.assign'] === true) ? <button type="button" className="primary-button" onClick={() => navigateTaskTab('tarefas/atribuicoes')}>Gerenciar atribuição</button> : null}
          </div>
        : <MotivoDerrotaRenderer api={apiRequest} task={activeItem.task} process={activeItem.process}
            onCompleted={process => markCompleted(activeItem.task, process)}
            onQueued={process => markMotivoQueued(activeItem.task, process)}
            onSkipped={process => markSkipped(activeItem.task, process)} />
    ) : normalize(activeItem.task.type) === 'comprovante_pagamento' ? <PaymentRenderer api={apiRequest} task={activeItem.task} process={activeItem.process} draftKey={qaDraftKey} onCompleted={process => markCompleted(activeItem.task, process)} onSkipped={process => markSkipped(activeItem.task, process)} /> : normalize(activeItem.task.type) === 'acordos' ? <AgreementRenderer api={apiRequest} task={activeItem.task} onServerProcess={agreement => alignAgreement(activeItem.task, agreement)} onAgreementCompleted={(previous, next) => completeAgreement(activeItem.task, previous, next)} onAgreementSkipped={(previous, next) => skipAgreement(activeItem.task, previous, next)} /> : normalize(activeItem.task.type) === 'protocolo' ? <ProtocolCollectionRenderer api={apiRequest} task={activeItem.task} process={activeItem.process} onCompleted={process => markCompleted(activeItem.task, process)} onSkipped={process => markSkipped(activeItem.task, process)} /> : <UnsupportedRenderer task={activeItem.task} />}</div></article></> : null}</div></div> : null}</main></section></div> : null}

    {createOpen && canCreate ? <CreateTaskModal api={apiRequest} onClose={() => setCreateOpen(false)} onCreated={() => loadTaskList(true)} /> : null}
    {assignTask && canManage ? <AssignTaskModal task={assignTask} onClose={() => setAssignTask(null)} onAssigned={() => loadTaskList(true)} /> : null}
  </div>;
}
