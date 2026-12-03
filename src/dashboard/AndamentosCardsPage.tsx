import {useEffect,useState} from 'react';
import {QueryClient,QueryClientProvider,useQuery} from '@tanstack/react-query';
import {SelectMenu} from './SelectMenu';
import {runtimeScope} from '../tasks/runtimeQueries';
import {AUTH_EVENTS,type BackendCard,type CardState,classifyCard,currentPortfolio,failureState,getApi} from './metricState';
import {ReadModelDashboard,readModelEnabled} from './ReadModelDashboard';
import {AndamentosBoard,type AndamentoKey} from './AndamentosBoard';
import {DashboardRecovery} from './dashboardFeedback';
import './baseGeral.css';

/**
 * GET /api/v4/resultados/andamentos/cards[?office=].
 * Preferred contract: `cards[<KIND>] = {value,status|data_status,source,...}`.
 * Legacy contract (metrics.by_event_kind) carries no certification, so its
 * numbers are always labelled "não certificado". A kind missing from the
 * published counts is absent (quiet dash), never an invented zero.
 */
type CardSummary={status?:string;portfolio_id?:string;cards?:Record<string,BackendCard>;
  metrics?:{by_event_kind?:Record<string,number|null>;fase_conhecimento?:number|null};
  charts?:{offices?:string[]};limitations?:string[];phase_totals?:Record<'sentenca'|'recursal'|'transito',BackendCard>;coverage?:{total:number;unknown_phase:number;reported:number;observed:number}};
const cache=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:75000,refetchOnWindowFocus:false}}});
/** Backend KIND per board indicator. Trânsito is always split by outcome. */
const cards:{key:string;board:AndamentoKey}[]=[
  {key:'FASE_CONHECIMENTO',board:'fase_conhecimento'},
  {key:'SENTENCA_EXTINCAO',board:'sentenca_extincao'},
  {key:'SENTENCA_IMPROCEDENTE',board:'sentenca_improcedente'},
  {key:'SENTENCA_PROCEDENTE',board:'sentenca_procedente'},
  {key:'RECURSAL_EXTINCAO',board:'recursal_extincao'},
  {key:'RECURSAL_IMPROCEDENTE',board:'recursal_improcedente'},
  {key:'RECURSAL_PROCEDENTE',board:'recursal_procedente'},
  {key:'TRANSITO_EM_JULGADO_EXTINCAO',board:'transito_extincao'},
  {key:'TRANSITO_EM_JULGADO_IMPROCEDENTE',board:'transito_improcedente'},
  {key:'TRANSITO_EM_JULGADO_PROCEDENTE',board:'transito_procedente'},
  {key:'SUSPENSAO',board:'suspensao'},
  {key:'PEDIDO_BLOQUEIO',board:'pedido_bloqueio'},
  {key:'CUMPRIMENTO_SENTENCA',board:'cumprimento_sentenca'},
];
const KIND=Object.fromEntries(cards.map(c=>[c.board,c.key])) as Record<AndamentoKey,string>;

function legacyCard(data:CardSummary,key:string):BackendCard|undefined{
  const m=data.metrics;
  if(!m)return undefined;
  const limitations=Array.isArray(data.limitations)?data.limitations:[];
  if(key==='FASE_CONHECIMENTO')
    return {value:m.fase_conhecimento,status:m.fase_conhecimento==null?'UNAVAILABLE':'PARTIAL',limitations};
  const value=m.by_event_kind?.[key];
  if(value===undefined)return {status:'UNAVAILABLE',limitations:[...limitations,'NO_PUBLISHED_EVENTS_FOR_KIND']};
  // Legacy body status CURRENT only means "events published", not certified coverage.
  return {value,status:'PARTIAL',limitations};
}

function Content({visible}:{visible:boolean}){
  const [revision,setRevision]=useState(0);
  const [office,setOffice]=useState('');
  useEffect(()=>{
    const sync=()=>{cache.clear();setOffice('');setRevision(x=>x+1);};
    AUTH_EVENTS.forEach(e=>window.addEventListener(e,sync));
    return()=>AUTH_EVENTS.forEach(e=>window.removeEventListener(e,sync));
  },[]);
  const api=getApi();
  const portfolio=currentPortfolio();
  const summary=useQuery({queryKey:['resultados','andamentos','published-cards',runtimeScope(),portfolio,office,revision],
    enabled:Boolean(visible&&portfolio&&api),
    refetchInterval:visible?30000:false,
    queryFn:async({signal})=>{
      const body=await api!.request<CardSummary>('/api/v4/resultados/andamentos/cards'+(office?'?office='+encodeURIComponent(office):''),{signal});
      if(body?.portfolio_id&&body.portfolio_id!==portfolio)throw Object.assign(new Error('Resposta de outra carteira descartada.'),{status:502});
      return body;
    },
  });
  const data=summary.data;
  const offices=Array.isArray(data?.charts?.offices)?data!.charts!.offices!:[];
  const stateFor=(key:string):CardState=>{
    if(!api||!portfolio)return {kind:'unauthenticated',message:'Sessão não autenticada.'};
    if(summary.isLoading)return {kind:'loading'};
    if(summary.error)return failureState(summary.error);
    if(!data)return {kind:'absent',reasons:[]};
    return data.cards?classifyCard(data.cards[key],data.status):classifyCard(legacyCard(data,key),data.status);
  };
  // A failed request is reported once (recovery bar), never as one red tag per indicator.
  const failed=Boolean(summary.error)&&failureState(summary.error).kind==='error';
  const boardState=(key:AndamentoKey):CardState=>{
    const state=stateFor(KIND[key]);
    return state.kind==='error'?{kind:'absent',reasons:['METRIC_UNAVAILABLE']}:state;
  };
  return <section className="closing-page-v2 closing-page-v3 andamentos-page" aria-label="Andamentos">
    {failed&&<DashboardRecovery hasSnapshot={false} retrying={summary.isFetching} onRetry={()=>void summary.refetch()}/>}
    <div className="base-geral-filters closing-filter-row closing-filter-row--standard" aria-label="Filtros de andamentos">
      <SelectMenu label="Escritório" className="base-geral-filter" value={office} onChange={setOffice}
        options={[{value:'',label:'Todos'},...offices.map(name=>({value:name,label:name}))]} searchable={offices.length>8}/>
      <span className="andamentos-filter-context">Posição atual da carteira · processos por fase e resultado</span>
    </div>
    {failed&&<p className="closing-stale-note" role="status">Indicadores de andamentos indisponíveis no momento. Nenhum valor é estimado.</p>}
    <AndamentosBoard stateFor={boardState} partialLabel="parcial" phaseTotals={data?.phase_totals?{sentenca:classifyCard(data.phase_totals.sentenca,data.status),recursal:classifyCard(data.phase_totals.recursal,data.status),transito:classifyCard(data.phase_totals.transito,data.status)}:undefined} unknownPhase={data?.coverage?.unknown_phase}/>
  </section>;
}
// V3 staging uses one authoritative, revision-bound card set, never legacy
// counters next to a second Read Model panel. Production remains unchanged
// until its explicit Dashboard V1 release flag is enabled.
export function AndamentosCardsPage({visible=true}:{visible?:boolean}){
  if((import.meta.env.MODE==='routes-testing'||import.meta.env.MODE==='staging')&&readModelEnabled())return <ReadModelDashboard dashboard="andamentos" visible={visible}/>;
  return <QueryClientProvider client={cache}><Content visible={visible}/></QueryClientProvider>;
}
