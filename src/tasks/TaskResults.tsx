import { useQuery } from '@tanstack/react-query';
import { runtimeQueries, runtimeScope, readSummary, saveSummary } from './runtimeQueries';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownUp, CheckCircle2, Clock3, Download, Gauge, ListTodo, Users, X } from 'lucide-react';
import type { ApiRequest } from './renderers';
import { taskTypeLabel } from './model';
import { createDemoTaskResults, isDemoTaskResultsHost } from './demoTaskResults';
import './taskResults.css';

type TaskTiming = {
  completed: number;
  samples: number;
  median_seconds: number | null;
  mean_seconds: number | null;
};
type Person = {
  id: string;
  name: string;
  completed: number;
  analysis_samples: number;
  mean_analysis_seconds: number | null;
  median_analysis_seconds: number | null;
  step_samples: number;
  mean_step_seconds: number | null;
  by_type: Record<string, number>;
  timing_by_type?: Record<string, TaskTiming>;
};
export type ResultPayload = {
  period: string;
  people: Person[];
  summary: {
    completed: number;
    today_completed: number;
    pending: number | null;
    growth_percent: number | null;
    previous_completed: number;
    people: number;
    measured_analyses: number;
    measured_transitions: number;
    slowest: Person | null;
  };
  methodology: string;
  generated_at: string;
  truncated: boolean;
};
type Filters = {
  period: 'custom';
  inicio: string;
  fim: string;
  deadline: 'all' | 'overdue' | 'today' | 'future' | 'none';
  person: string;
};
const todayISO = () => {
  const now = new Date();
  return [now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
};
const defaultFilters = (): Filters => ({ period:'custom',inicio:todayISO(),fim:todayISO(),deadline:'all',person:'all' });
type DetailKind = 'pending' | 'analyses' | 'time';
type DetailRow = {id:string;cnj:string;type:string;person:string;at?:string|null;status?:string|null;seconds?:number|null;result?:string};
type DetailData = {rows:DetailRow[];total:number;page:number;limit:number;has_more:boolean};
const formatInt = (value: number) => new Intl.NumberFormat('pt-BR').format(value);
const percent = (part: number, total: number) => total > 0 ? (part / total * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—';
const time = (seconds: number | null | undefined) => {
  if (seconds == null || !Number.isFinite(seconds)) return 'Sem medição';
  if (seconds < 60) return Math.round(seconds) + 's';
  if (seconds < 3600) return (seconds / 60).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + 'min';
  const minutes = Math.round(seconds / 60);
  return Math.floor(minutes / 60) + 'h ' + String(minutes % 60).padStart(2, '0') + 'min';
};

const decimal = (value: number | null | undefined) => value == null || !Number.isFinite(value) ? '—' : value.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const signedPercent = (index: number | null | undefined) => {
  if (index == null || !Number.isFinite(index)) return '—';
  const delta = Math.round((index - 1) * 100);
  return (delta > 0 ? '+' : delta < 0 ? '−' : '') + Math.abs(delta) + '%';
};
const deltaTone = (index: number | null | undefined) => index == null ? 'neutral' : index >= 1.15 ? 'up' : index <= .7 ? 'down' : 'neutral';
const median = (values: number[]) => {
  const list = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!list.length) return null;
  const middle = Math.floor(list.length / 2);
  return list.length % 2 ? list[middle] : (list[middle - 1] + list[middle]) / 2;
};
// Dias úteis (seg–sex) do intervalo, inclusive; feriados não são descontados.
const workdaysBetween = (start: string, end: string) => {
  const from = new Date(start + 'T12:00:00');
  const to = new Date(end + 'T12:00:00');
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) return 1;
  let count = 0;
  for (const day = new Date(from); day <= to; day.setDate(day.getDate() + 1)) if (day.getDay() % 6 !== 0) count += 1;
  return Math.max(1, count);
};
type Insight = { key: string; tone: 'warn' | 'info' | 'good'; title: string; detail: string; personId?: string };

// Durante a transição, a API em execução pode não reconhecer os filtros novos.
// Repetir sem eles apenas quando o backend rejeita parâmetros é compatível
// com o contrato antigo, sem ocultar indisponibilidade ou falhas de autorização.
const unsupportedFilters = (error: unknown) => /filtros? (de resultados )?inválid|\b400\b/i.test(String((error as Error)?.message || error));
const withOldApiFallback = (api: ApiRequest, path: string, legacyPath: string) =>
  api(path).catch((error: unknown) => {
    if (!unsupportedFilters(error)) throw error;
    return api(legacyPath);
  });

function SelectFilter({ title, value, options, onChange }: {
  title: string; value: string; options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return <label className="task-results-filter"><span>{title}</span>
    <select value={value} onChange={event => onChange(event.target.value)}>{options.map(option =>
      <option key={option.value} value={option.value}>{option.label}</option>
    )}</select>
  </label>;
}

function stat(title: string, value: string, Icon: typeof Clock3, onOpen: () => void) {
  return <button type="button" className="task-results-stat task-results-stat-clickable mba-metric-card"
    key={title} onClick={onOpen} aria-label={title + ': ' + value + '. Ver relação'}>
    <span className="task-results-stat-top"><span>{title}</span><Icon size={16} strokeWidth={1.7}/></span>
    <strong>{value}</strong>
  </button>;
}

function downloadXlsx(encoded: string, filename: string) {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename || 'produtividade-tarefas.xlsx';
  document.body.appendChild(anchor); anchor.click(); anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function TaskResults({ api, visible, canViewOthers, userId, userName }: {
  api: ApiRequest; visible: boolean; canViewOthers: boolean; userId?: string; userName?: string;
}) {
  const pageRef=useRef<HTMLElement>(null);
  const blockHeights=useRef(new Map<number,number>());
  const demoMode = canViewOthers && isDemoTaskResultsHost();
  const [filters, setFilters] = useState<Filters>(() => {
    try {
      const saved=JSON.parse(sessionStorage.getItem('mba_runtime_filters:'+runtimeScope())||'null');
      const v=saved?.filters;
      if (saved?.layoutVersion===3 && v?.period==='custom' && /^\d{4}-\d{2}-\d{2}$/.test(v.inicio)
        && /^\d{4}-\d{2}-\d{2}$/.test(v.fim) && v.inicio<=v.fim && v.fim<=todayISO()
        && v.deadline && typeof v.person==='string') return v;
    } catch { /* Use defaults. */ }
    return defaultFilters();
  });
  const scope=runtimeScope();
  const preferenceKey='mba_runtime_filters:'+scope;
  const [options, setOptions] = useState<{ id: string; name: string }[]>([]);
  const [sortBy, setSortBy] = useState<'most' | 'least' | 'name'>(()=>{try{const v=JSON.parse(sessionStorage.getItem(preferenceKey)||'null')?.sortBy;return ['most','least','name'].includes(v)?v:'most';}catch{return 'most';}});
  const [activeCard,setActiveCard] = useState<DetailKind|null>(null);
  const [detailPage,setDetailPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const effectiveFilters={...filters,person:canViewOthers?filters.person:(userId || 'all')};
  const rangeDays=(Date.parse(filters.fim)-Date.parse(filters.inicio))/86400000;
  const invalidRange=!filters.inicio || !filters.fim || filters.inicio>filters.fim || filters.fim>todayISO() || !Number.isFinite(rangeDays) || rangeDays>180;
  const query = useQuery({queryKey:['runtime-v2',scope,'tasks-results',effectiveFilters],
    enabled:visible && !!userId && !!scope && !invalidRange,
    queryFn:async ({signal})=>{
      const params=new URLSearchParams({...effectiveFilters,duration:'all',include_pending:'1',include_growth:'0'});
      const answer:ResultPayload=demoMode ? createDemoTaskResults({period:'today',deadline:filters.deadline,person:filters.person,duration:'all'}) : await api('/api/tasks/results?'+params,{signal});
      if(scope!==runtimeScope()) throw new Error('Resposta de escopo anterior descartada.');
      // Defesa adicional: um analista nunca recebe dados de terceiros, mesmo em API legada.
      if(!canViewOthers && answer.people?.some(person=>person.id!==userId))
        throw new Error('Escopo de produtividade inválido.');
      if(!answer || !Array.isArray(answer.people) || !answer.summary || ![answer.summary.completed,answer.summary.today_completed].every(v=>Number.isFinite(v)&&v>=0)) throw new Error('Resposta inválida da API de produtividade.');
      return answer;
    }},runtimeQueries);
  const data=query.data || null;
  const pending=query.isFetching;
  const error=exportError || (query.error ? 'Não foi possível atualizar. '+query.error.message : '');
  const key=JSON.stringify([scope,effectiveFilters]);
  const loadedKey=data ? key : '';
  const setError=setExportError;
  const refresh=()=>{void query.refetch();};
  useEffect(()=>{
    if(canViewOthers && filters.person==='all' && data) setOptions(previous=>{const values=new Map(previous.map(row=>[row.id,row]));data.people.forEach(row=>values.set(row.id,{id:row.id,name:row.name}));return [...values.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));});
  },[data,filters.person,canViewOthers]);
  useEffect(()=>{
    try { sessionStorage.setItem(preferenceKey,JSON.stringify({layoutVersion:3,filters,sortBy})); } catch { /* Quota only disables preferences. */ }
  },[preferenceKey,filters,sortBy]);

  const exportResults = async () => {
    if (demoMode || exporting || !data || loadedKey !== key) return;
    setExporting(true); setError('');
    try {
      const params = new URLSearchParams({ ...effectiveFilters, duration: 'all', include_pending: '0', include_growth: '0' });
      const legacyParams = new URLSearchParams({ ...effectiveFilters, duration: 'all' });
      const result = await withOldApiFallback(api, '/api/tasks/results/export?' + params,
        '/api/tasks/results/export?' + legacyParams);
      if (!result?.content_base64 || typeof result?.filename !== 'string') throw new Error('Arquivo XLSX indisponível.');
      if(scope!==runtimeScope())return;
      downloadXlsx(result.content_base64, result.filename);
    } catch (cause: any) { setError(cause?.message || 'Não foi possível exportar os dados.'); }
    finally { setExporting(false); }
  };

  const shown = loadedKey === key ? data : null;
  useLayoutEffect(()=>{pageRef.current?.querySelectorAll<HTMLElement>('.task-results-card,.task-results-stats').forEach((block,index)=>{if(shown){block.style.minHeight='';blockHeights.current.set(index,block.getBoundingClientRect().height);}else{const height=blockHeights.current.get(index);if(height)block.style.minHeight=height+'px';}});},[shown]);
  const people = useMemo(() => (shown?.people || []).filter(row => row.completed > 0 && (canViewOthers || row.id === userId)), [shown, canViewOthers, userId]);
  const sorted = useMemo(() => [...people].sort((a, b) => {
    if (sortBy === 'name') return a.name.localeCompare(b.name, 'pt-BR');
    if (sortBy === 'least') return a.completed - b.completed || a.name.localeCompare(b.name, 'pt-BR');
    return b.completed - a.completed || a.name.localeCompare(b.name, 'pt-BR');
  }), [people, sortBy]);
  const byType = useMemo(() => {
    const totals = new Map<string, number>();
    people.forEach(person => Object.entries(person.by_type || {}).forEach(([type, count]) =>
      totals.set(type, (totals.get(type) || 0) + count)));
    return [...totals].sort((a, b) => b[1] - a[1]);
  }, [people]);
  const maxType = Math.max(1, ...byType.map(([, count]) => count));
  const [focusPerson,setFocusPerson] = useState<string|null>(null);
  const typeTiming = useMemo(() => {
    const sums = new Map<string, { seconds: number; samples: number }>();
    people.forEach(person => Object.entries(person.timing_by_type || {}).forEach(([type, timing]) => {
      if (timing?.mean_seconds == null || !timing.samples) return;
      const current = sums.get(type) || { seconds: 0, samples: 0 };
      current.seconds += timing.mean_seconds * timing.samples; current.samples += timing.samples;
      sums.set(type, current);
    }));
    return new Map([...sums].map(([type, value]) => [type, value.samples ? value.seconds / value.samples : null] as const));
  }, [people]);
  const team = useMemo(() => {
    const workdays = workdaysBetween(filters.inicio, filters.fim);
    const completed = people.reduce((sum, person) => sum + person.completed, 0);
    const ranked = [...people].sort((a, b) => b.completed - a.completed);
    return {
      workdays,
      perDay: completed / workdays,
      perPerson: people.length ? completed / people.length : null,
      medianCompleted: median(people.map(person => person.completed)),
      medianTime: median(people.map(person => person.mean_analysis_seconds ?? NaN)),
      topShare: ranked.length > 2 && completed ? (ranked[0].completed + ranked[1].completed) / completed : null,
    };
  }, [people, filters.inicio, filters.fim]);
  const profile = (person: Person) => {
    const top = Object.entries(person.by_type || {}).sort((a, b) => b[1] - a[1])[0];
    return {
      perDay: person.completed / team.workdays,
      outputIndex: team.medianCompleted ? person.completed / team.medianCompleted : null,
      timeIndex: team.medianTime && person.mean_analysis_seconds != null ? person.mean_analysis_seconds / team.medianTime : null,
      coverage: person.completed ? Math.min(1, person.analysis_samples / person.completed) : 0,
      topType: top?.[0] || null,
    };
  };
  const insights = useMemo(() => {
    if (!canViewOthers || people.length < 2) return [] as Insight[];
    const list: Insight[] = [];
    for (const person of people) {
      const row = profile(person);
      if (row.outputIndex != null && row.outputIndex <= .6) list.push({ key: 'low-' + person.id, tone: 'warn', personId: person.id,
        title: person.name + ': entrega abaixo da equipe', detail: formatInt(person.completed) + ' concluídos, ' + signedPercent(row.outputIndex) + ' em relação à mediana.' });
      if (row.timeIndex != null && row.timeIndex >= 1.5 && person.analysis_samples >= 3) list.push({ key: 'slow-' + person.id, tone: 'warn', personId: person.id,
        title: person.name + ': tempo de análise elevado', detail: time(person.mean_analysis_seconds) + ' por análise, ' + signedPercent(row.timeIndex) + ' vs. mediana. Pode indicar processos complexos ou necessidade de apoio.' });
      if (row.outputIndex != null && row.outputIndex >= 1.5) list.push({ key: 'high-' + person.id, tone: 'good', personId: person.id,
        title: person.name + ': destaque de volume', detail: signedPercent(row.outputIndex) + ' vs. mediana. Verifique se a carga está sustentável.' });
      if (person.completed >= 5 && row.coverage < .5) list.push({ key: 'cov-' + person.id, tone: 'info', personId: person.id,
        title: person.name + ': medição de tempo parcial', detail: percent(row.coverage, 1) + ' das análises têm tempo registrado; o tempo médio pode não ser representativo.' });
    }
    if (team.topShare != null && team.topShare >= .6) list.push({ key: 'concentration', tone: 'info',
      title: 'Entrega concentrada', detail: 'Duas pessoas respondem por ' + percent(team.topShare, 1) + ' do volume. Avalie redistribuir prazos.' });
    const rank = { warn: 0, info: 1, good: 2 };
    return list.sort((a, b) => rank[a.tone] - rank[b.tone]).slice(0, 8);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [people, team, canViewOthers]);
  const focused = useMemo(() => {
    const person = focusPerson ? people.find(row => row.id === focusPerson) : null;
    return person ? { person, row: profile(person) } : null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusPerson, people, team]);
  useEffect(() => {
    if (!focusPerson) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setFocusPerson(null); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [focusPerson]);
  const snapshotKey=JSON.stringify([scope,effectiveFilters]);
  const snapshot=useMemo(()=>readSummary(snapshotKey),[snapshotKey]);
  const total = shown?.summary.completed || 0;
  const recorded = people.reduce((sum, p) => sum + p.analysis_samples, 0);
  const cardSummary=shown ? {completed:total,today_completed:shown.summary.today_completed,people:people.length,recorded} : snapshot;
  useEffect(()=>{if(shown)saveSummary(snapshotKey,{completed:total,today_completed:shown.summary.today_completed,people:people.length,recorded});},[shown,snapshotKey,total,people.length,recorded]);
  const timingSamples = people.reduce((sum,person)=>sum+(
    person.mean_analysis_seconds == null ? 0 : person.analysis_samples
  ),0);
  const meanSeconds = timingSamples
    ? people.reduce((sum,person)=>sum+(person.mean_analysis_seconds ?? 0)*person.analysis_samples,0)/timingSamples
    : null;
  const pendingCount = shown?.summary.pending;
  const nameOfUser=userName || (typeof window!=='undefined'
    ? (window as Window & {MBA_CURRENT_USER?:{name?:string}}).MBA_CURRENT_USER?.name : undefined) || 'Meu usuário';
  const detailQuery = useQuery({queryKey:['runtime-v2',scope,'tasks-results-details',effectiveFilters,activeCard,detailPage],
    enabled:visible && !!scope && !!userId && !!activeCard && !invalidRange,
    queryFn:async({signal}):Promise<DetailData>=>{
      const params=new URLSearchParams({...effectiveFilters,kind:activeCard!,page:String(detailPage),limit:'50'});
      const answer:DetailData=await api('/api/tasks/results/details?'+params,{signal});
      if(scope!==runtimeScope())throw new Error('Sessão alterada.');
      if(!answer||!Array.isArray(answer.rows)||!Number.isInteger(answer.total))throw new Error('Detalhamento inválido.');
      return answer;
    }},runtimeQueries);
  const openCard=(kind:DetailKind)=>{setDetailPage(1);setActiveCard(kind);};
  useEffect(()=>{setActiveCard(null);setDetailPage(1);},[filters.inicio,filters.fim,filters.person,filters.deadline,scope]);
  useEffect(()=>{
    if(!activeCard)return;
    const close=(event:KeyboardEvent)=>{if(event.key==='Escape')setActiveCard(null);};
    window.addEventListener('keydown',close);
    return ()=>window.removeEventListener('keydown',close);
  },[activeCard]);

  return <section ref={pageRef} className="task-results-page" aria-label="Produtividade das tarefas">
    <div className="task-results-heading">
      <h1>Produtividade</h1>
      <div className="task-results-actions">
        <button type="button" className="secondary-button" onClick={() => void exportResults()}
          disabled={demoMode || exporting || pending || !shown?.people?.length}
          title={demoMode ? 'Exportação indisponível na demonstração' : 'Exportar produtividade'}>
          <Download size={15}/> {exporting ? 'Exportando…' : 'Baixar XLSX'}
        </button>
      </div>
    </div>
    {demoMode && <div className="task-results-notice" role="status">Dados de demonstração</div>}
    <div className="task-results-filters">
      <label className="task-results-filter"><span>Período inicial</span>
        <input type="date" aria-label="Data inicial" value={filters.inicio} min="2020-01-01" max={todayISO()}
          onChange={event=>setFilters(current=>({
            ...current,inicio:event.target.value,fim:event.target.value>current.fim?event.target.value:current.fim
          }))}/>
      </label>
      <label className="task-results-filter"><span>Período final</span>
        <input type="date" aria-label="Data final" value={filters.fim} min={filters.inicio} max={todayISO()}
          onChange={event=>setFilters(current=>({...current,fim:event.target.value}))}/>
      </label>
      <SelectFilter title="Prazo" value={filters.deadline}
        onChange={value=>setFilters(current=>({...current,deadline:value as Filters['deadline']}))}
        options={[
          {value:'all',label:'Todos'}, {value:'overdue',label:'Vencido'},
          {value:'today',label:'Vence hoje'}, {value:'future',label:'A vencer'},
          {value:'none',label:'Sem prazo'},
        ]}/>
      {canViewOthers ? <SelectFilter title="Colaborador" value={filters.person}
        onChange={value=>setFilters(current=>({...current,person:value}))}
        options={[{value:'all',label:'Todos'},...options.map(person=>({value:person.id,label:person.name}))]}/>
        : <label className="task-results-filter"><span>Colaborador</span>
          <select aria-label="Colaborador fixo" value="self" disabled><option value="self">{nameOfUser}</option></select>
        </label>}
    </div>
    {invalidRange && <div role="alert" className="task-results-notice task-results-error">Intervalo inválido.</div>}
    {error && <div role="alert" className="task-results-notice task-results-error">
      {error}<button type="button" onClick={refresh}>Tentar novamente</button>
    </div>}
    <span role="status" className="runtime-query-status">
      {pending ? 'Atualizando…' : error ? 'Dados indisponíveis' : ''}
    </span>
    {shown?.truncated && <div role="alert" className="task-results-notice">
      Consulta incompleta. Reduza o período.
    </div>}
    <div className="task-results-stats">
      {stat('Pendentes', typeof pendingCount === 'number' ? formatInt(pendingCount) : '—', ListTodo,()=>openCard('pending'))}
      {stat('Concluídos', cardSummary ? formatInt(cardSummary.completed) : '—', CheckCircle2,()=>openCard('analyses'))}
      {stat('Tempo médio', shown ? time(meanSeconds) : '—', Clock3,()=>openCard('time'))}
      <div className="task-results-stat mba-metric-card task-results-stat-static">
        <span className="task-results-stat-top"><span>Ritmo por dia útil</span><Gauge size={16} strokeWidth={1.7}/></span>
        <strong>{shown ? decimal(team.perDay) : '—'}</strong>
        <small>{shown ? formatInt(team.workdays) + (team.workdays === 1 ? ' dia útil' : ' dias úteis') : ''}</small>
      </div>
      {canViewOthers ? <div className="task-results-stat mba-metric-card task-results-stat-static">
        <span className="task-results-stat-top"><span>Média por colaborador</span><Users size={16} strokeWidth={1.7}/></span>
        <strong>{shown && people.length ? decimal(team.perPerson) : '—'}</strong>
        <small>{shown ? formatInt(people.length) + (people.length === 1 ? ' pessoa com entregas' : ' pessoas com entregas') : ''}</small>
      </div> : null}
    </div>
    {canViewOthers && shown && people.length > 1 ? <article className="task-results-card task-results-insights" aria-label="Pontos de atenção">
      <header><h2>Pontos de atenção</h2><span className="task-results-caption">Comparação com a mediana da equipe no período</span></header>
      {insights.length ? <ul>{insights.map(item => <li key={item.key} className={'task-results-insight ' + item.tone}>
        <span className="task-results-insight-dot" aria-hidden="true"/>
        <div><strong>{item.title}</strong><span>{item.detail}</span></div>
        {item.personId ? <button type="button" className="task-results-link" onClick={() => setFocusPerson(item.personId!)}>Ver perfil</button> : null}
      </li>)}</ul> : <p className="task-results-empty">Distribuição equilibrada: nenhum desvio relevante no período.</p>}
    </article> : null}
    <div className="task-results-grid">
      <article className="task-results-card">
        <header><h2>Tarefas concluídas</h2><span className="task-results-caption">Volume e tempo médio por tipo</span></header>
        {byType.length ? <div className="task-results-bars">
          {byType.map(([type,count])=><div className="task-results-bar-row" key={type}>
            <div><span>{taskTypeLabel(type)}</span><strong>{formatInt(count)} <small>· {percent(count,total)}{typeTiming.get(type) != null ? ' · ' + time(typeTiming.get(type)) : ''}</small></strong></div>
            <div className="task-results-bar-track"><span style={{width:count/maxType*100+'%'}}/></div>
          </div>)}
        </div> : <p className="task-results-empty">
          {shown ? 'Nenhuma conclusão no período.' : 'Aguardando dados.'}
        </p>}
      </article>
      <article className="task-results-card">
        <header><h2>Distribuição da entrega</h2><span className="task-results-caption">Participação de cada pessoa no total</span></header>
        {sorted.length ? <div className="task-results-share">
          <div className="task-results-share-track" role="img" aria-label={'Participação: ' + sorted.map(person => person.name + ' ' + percent(person.completed,total)).join(', ')}>
            {sorted.map((person,index) => <span key={person.id} style={{flexGrow:person.completed}} className={'task-results-share-seg s' + (index % 6)} title={person.name + ' · ' + percent(person.completed,total)}/>)}
          </div>
          <ul className="task-results-share-legend">{sorted.slice(0,8).map((person,index) => <li key={person.id}>
            <span className={'task-results-share-key s' + (index % 6)} aria-hidden="true"/><span>{person.name}</span><strong>{percent(person.completed,total)}</strong>
          </li>)}</ul>
          {team.topShare != null ? <p className="task-results-caption">Concentração: as {Math.min(2,sorted.length)} maiores entregas somam {percent(team.topShare,1)} do volume.</p> : null}
        </div> : <p className="task-results-empty">{shown ? 'Sem conclusões no período.' : 'Aguardando dados.'}</p>}
      </article>
    </div>
    <article className="task-results-card">
      <header className="task-results-table-heading">
        <h2>Produtividade por colaborador</h2>
        {canViewOthers && <div className="task-results-sort">
          <ArrowDownUp size={14}/>
          <select aria-label="Ordenar colaboradores" value={sortBy}
            onChange={event=>setSortBy(event.target.value as typeof sortBy)}>
            <option value="most">Mais entregas</option>
            <option value="least">Menos entregas</option>
            <option value="name">Nome</option>
          </select>
        </div>}
      </header>
      <div className="task-results-table-scroll"><table className="task-results-table task-results-people">
        <thead><tr><th>Colaborador</th><th>Concluídos</th><th>Por dia útil</th>{canViewOthers ? <th>vs. mediana</th> : null}<th>Tempo médio</th><th>Medição</th><th>Principal tipo</th><th><span className="sr-only">Ações</span></th></tr></thead>
        <tbody>{sorted.map(person=>{ const row = profile(person); return <tr key={person.id}>
          <td><strong>{person.name}</strong></td>
          <td>{formatInt(person.completed)}</td>
          <td>{decimal(row.perDay)}</td>
          {canViewOthers ? <td><span className={'task-results-delta ' + deltaTone(row.outputIndex)}>{signedPercent(row.outputIndex)}</span></td> : null}
          <td>{time(person.mean_analysis_seconds)}{row.timeIndex != null && canViewOthers ? <small>{signedPercent(row.timeIndex)} vs. mediana</small> : null}</td>
          <td>{percent(row.coverage,1)}</td>
          <td>{row.topType ? taskTypeLabel(row.topType) : '—'}</td>
          <td><button type="button" className="task-results-link" onClick={() => setFocusPerson(person.id)}>Perfil</button></td>
        </tr>;})}
        {!sorted.length && <tr><td colSpan={canViewOthers ? 8 : 7}>
          {shown ? 'Sem conclusões no período.' : 'Aguardando dados.'}
        </td></tr>}</tbody>
      </table></div>
    </article>
    {focused && <div className="task-results-dialog-backdrop" onMouseDown={event=>{ if(event.target===event.currentTarget)setFocusPerson(null); }}>
      <section className="task-results-dialog task-results-profile" role="dialog" aria-modal="true" aria-label={'Perfil de ' + focused.person.name}>
        <header className="task-results-dialog-heading">
          <div><h2>{focused.person.name}</h2><span>{formatInt(focused.person.completed)} concluídos · {percent(focused.person.completed,total)} da equipe</span></div>
          <button type="button" aria-label="Fechar perfil" onClick={()=>setFocusPerson(null)}><X size={18}/></button>
        </header>
        <div className="task-results-profile-kpis">
          <div><small>Por dia útil</small><strong>{decimal(focused.row.perDay)}</strong></div>
          <div><small>vs. mediana de entregas</small><strong className={'task-results-delta ' + deltaTone(focused.row.outputIndex)}>{canViewOthers ? signedPercent(focused.row.outputIndex) : '—'}</strong></div>
          <div><small>Tempo médio</small><strong>{time(focused.person.mean_analysis_seconds)}</strong></div>
          <div><small>Tempo mediano</small><strong>{time(focused.person.median_analysis_seconds)}</strong></div>
        </div>
        <div className="task-results-table-scroll"><table className="task-results-table">
          <thead><tr><th>Tipo</th><th>Concluídos</th><th>Participação</th><th>Tempo médio</th><th>Equipe</th></tr></thead>
          <tbody>{Object.entries(focused.person.by_type || {}).sort((a,b)=>b[1]-a[1]).map(([type,count])=><tr key={type}>
            <td>{taskTypeLabel(type)}</td>
            <td>{formatInt(count)}</td>
            <td>{percent(count,focused.person.completed)}</td>
            <td>{time(focused.person.timing_by_type?.[type]?.mean_seconds)}</td>
            <td>{time(typeTiming.get(type))}</td>
          </tr>)}</tbody>
        </table></div>
        <p className="task-results-caption">Indicadores servem para conversas de acompanhamento: considere complexidade dos processos, ausências e redistribuições antes de concluir.</p>
      </section>
    </div>}
    {activeCard && <div className="task-results-dialog-backdrop" onMouseDown={event=>{
      if(event.target===event.currentTarget)setActiveCard(null);
    }}>
      <section className="task-results-dialog" role="dialog" aria-modal="true" aria-label={
        activeCard==='pending'?'Pendentes':activeCard==='analyses'?'Concluídos':'Medições de tempo'
      }>
        <header className="task-results-dialog-heading">
          <div><h2>{activeCard==='pending'?'Pendentes':activeCard==='analyses'?'Concluídos':'Medições de tempo'}</h2>
            <span>{detailQuery.data?formatInt(detailQuery.data.total)+' registros':''}</span></div>
          <button type="button" aria-label="Fechar detalhamento" onClick={()=>setActiveCard(null)}><X size={18}/></button>
        </header>
        {detailQuery.isLoading && <p className="task-results-empty">Carregando…</p>}
        {detailQuery.isError && <p className="task-results-notice task-results-error">{String((detailQuery.error as Error)?.message||'Consulta indisponível.')}</p>}
        {detailQuery.data && <div className="task-results-table-scroll"><table className="task-results-table">
          <thead><tr><th>CNJ</th><th>Tipo</th><th>Colaborador</th><th>{activeCard==='pending'?'Situação':'Data'}</th></tr></thead>
          <tbody>{detailQuery.data.rows.map(row=><tr key={row.id}>
            <td>{row.cnj||'—'}</td>
            <td>{taskTypeLabel(row.type)}</td>
            <td>{row.person||'—'}</td>
            <td>{activeCard==='pending'?(row.status||'Pendente'):(row.at ? new Date(row.at).toLocaleDateString('pt-BR',{timeZone:'America/Campo_Grande'}):'—')}</td>
          </tr>)}
          {!detailQuery.data.rows.length&&<tr><td colSpan={4}>Nenhum registro encontrado.</td></tr>}</tbody>
        </table></div>}
        {detailQuery.data && <footer className="task-results-dialog-pagination">
          <button type="button" disabled={detailPage===1||detailQuery.isFetching} onClick={()=>setDetailPage(p=>p-1)}>Anterior</button>
          <span>Página {detailPage}</span>
          <button type="button" disabled={!detailQuery.data.has_more||detailQuery.isFetching} onClick={()=>setDetailPage(p=>p+1)}>Próxima</button>
        </footer>}
      </section>
    </div>}
  </section>;
}
