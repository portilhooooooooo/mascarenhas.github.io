import { analyticalRead } from '../analytics/readScheduler';
import { runtimeQueries, runtimeScope } from '../tasks/runtimeQueries';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Download, Search, Send, Target, UsersRound, X } from 'lucide-react';
import { getClosingCases, sendClosingsToBenner, type ClosingCase, type ClosingStatus, type ClosingValidatedFilter } from './operacaoEncerramentosService';
import { SelectMenu } from './SelectMenu';
import './encerramentos.css';
import { BRAZIL_STATES, BRAZIL_VIEWBOX } from './brazil-geography';
import {DateRangePicker} from './DateRangePicker';
import { DashboardRecovery, MetricDots } from './dashboardFeedback';

type Tipo = 'TODOS' | 'VITORIA' | 'DERROTA' | 'DERROTA_VOLUNTARIA' | 'ACORDO' | 'EXTINCAO';
type Etapa = 'validados' | 'enviados_benner';
type Numero = number | null;
type TipoRow = { tipo: string; quantidade: number };
type AgingRow = { faixa: string; quantidade: number };
type Analista = { id: string; nome: string; analisados: number };
type Uf = { uf: string; vitorias: number; derrotas: number; tkm?: Numero; amostra?: number };
type Comarca = { comarca: string; uf: string; derrotas: number };
type Matriz = { tipo: string; faixa: string; quantidade: number };
type Indicadores = { consultados: number; encontrados: number; analisados: number; ticket_medio: Numero; ticket_amostra: number | null; aging_medio: Numero };
type Dados = {
  carteira: string;
  tipo: string | null;
  _dashboard_stale?: boolean;
  _closing_snapshot?: { analyses: AnalysisResult; monthly_aging: MonthlyAging | null; offices: string[] | null; computed_at: string };
  _dashboard_source_status?: { benner_confirmations?: string; financial_metrics?: string; loss_reason?: string };
  escritorio_andamentos?: number | null;
  indicadores: Indicadores;
  analises_humanas?: { total: number; aptos: number; inaptos: number; revisao: number; outros: number; fonte: string };
  aging: AgingRow[];
  estados: Array<{ uf: string; perdas: number; amostra: number; ticket_medio: Numero; faixa: string }>;
  analistas: Analista[];
  classificacoes: TipoRow[];
  distribuicao_tipos: TipoRow[];
  mapa?: Uf[];
  comarcas?: Comarca[];
  matriz?: Matriz[];
  meta_configurada?: boolean;
  acuracia_originaria?: { confirmados: number; avaliados: number };
  etapas?: { etapa: Etapa; total: number; tipos: TipoRow[]; aging: AgingRow[]; matriz: Matriz[]; fonte: string; mensagem: string;
    mapa?: Uf[]; comarcas?: Comarca[]; ticket_medio?: Numero; ticket_amostra?: number; aging_medio?: Numero; analistas?: Analista[] };
};
type BackofficeApi = { request: <T = unknown>(path: string, options?: RequestInit) => Promise<T> };
async function loadOffices(signal?: AbortSignal): Promise<string[]> {
  const api = (window as Window & { MBA_AUTOMATION_API?: BackofficeApi }).MBA_AUTOMATION_API;
  if (!api) throw new Error('API indisponível.');
  const result = await api.request<{ offices: string[] }>('/api/operacao/encerramentos/escritorios', { signal });
  return Array.isArray(result.offices) ? result.offices : [];
}
type AnalysisEntry = { id:string; cnj:string; analista:string; analista_id:string; tipo:string|null; resultado:string|null; analisado_em:string; classificador_originario:string|null; classificacao_validada:string|null; concorda:boolean|null };
type AnalysisResult = { total:number; rows:AnalysisEntry[]; analistas:Analista[]; limit:number; offset:number; acuracia_originaria?:{metodologia?:string;confirmados:number;divergentes:number;avaliados:number;nao_avaliados:number;percentual:number|null} };
type ClosingClassificationRow = { cnj: string; tipo: string; origem: 'validado' | 'benner_adicional' };
type ClosingClassification = {
  total: number; tipos: TipoRow[]; itens: ClosingClassificationRow[];
  regra: string;
  details_on_demand?: boolean;
};
type MonthlyAging = {
  periodo:string; unidade:'cnjs_unicos'; total_elegivel:number; total_com_faixa:number; sem_tag:number;
  aging:AgingRow[];
  classificacoes?: ClosingClassification;
  meta_mensal?: {base:number;target:number;source_date:string;missing_cnj:number;rate:number;state:string}|null;
  encerrados_confirmados?: number|null;
  origens:{validacoes_do_mes:number;historico_adicional:number;do_mes_adicionais:number;herdados_adicionais:number;
    sobreposicoes_deduplicadas:number;movimentos_excluidos_por_tipo:number};
};
async function loadMonthlyAging(signal?:AbortSignal):Promise<MonthlyAging> {
  const api=(window as Window & {MBA_AUTOMATION_API?:BackofficeApi}).MBA_AUTOMATION_API;
  if(!api)throw new Error('API indisponível.');
  return api.request('/api/operacao/encerramentos/meta-aging-mensal',{signal});
}
type MonthlyBennerPosition = {
  periodo:string; unidade:'andamentos'; fonte:string;
  ultima_importacao?:string|null; ultimo_andamento_em?:string|null;
  mes_vigente:{enviados:number;sem_baixa:number;com_baixa:number};
  saldo_mes_anterior:{periodo:string;pendentes:number};
  total_em_acompanhamento:number; total_sem_baixa:number; total_com_baixa_no_mes_vigente:number;
};

async function loadClosingAnalyses(inicio:string,fim:string,tipo:Tipo,limit=20,offset=0,q='',concordancia:'todos'|'sim'|'nao'|'nao_avaliados'='todos',signal?:AbortSignal,escritorio='',eligibleOnly=false):Promise<AnalysisResult> {
  const api=(window as Window & {MBA_AUTOMATION_API?:BackofficeApi}).MBA_AUTOMATION_API;
  if(!api)throw new Error('API indisponível.');
  const params=new URLSearchParams({tipo,limit:String(limit),offset:String(offset)});
  if(inicio)params.set('inicio',inicio);
  if(fim)params.set('fim',fim);
  if(q)params.set('q',q);
  if(concordancia!=='todos')params.set('concordancia',concordancia);
  if(eligibleOnly)params.set('aptidoes','true');
  if(escritorio)params.set('escritorio',escritorio);
  return api.request('/api/operacao/encerramentos/analises?'+params,{signal});
}
async function loadMonthlyBennerPosition(signal?:AbortSignal):Promise<MonthlyBennerPosition> {
  const api=(window as Window & {MBA_AUTOMATION_API?:BackofficeApi}).MBA_AUTOMATION_API;
  if(!api)throw new Error('API indisponível.');
  return api.request('/api/operacao/encerramentos/consolidado-mensal',{signal});
}

const TIPOS: { value: Tipo; label: string }[] = [
  { value: 'TODOS', label: 'Todos os tipos' },
  { value: 'DERROTA_VOLUNTARIA', label: 'Derrota voluntária' },
  { value: 'DERROTA', label: 'Derrota' },
  { value: 'VITORIA', label: 'Vitória' },
  { value: 'ACORDO', label: 'Acordo' },
  { value: 'EXTINCAO', label: 'Extinção' },
];
const CLASSES = [
  { tipo: 'DERROTA_VOLUNTARIA', label: 'Derrota voluntária' },
  { tipo: 'DERROTA', label: 'Derrota' },
  { tipo: 'VITORIA', label: 'Vitória' },
  { tipo: 'ACORDO', label: 'Acordo' },
  { tipo: 'EXTINCAO', label: 'Extinção' },
];
const ageBands = (carteira: string) => carteira === 'Agibank Regular'
  ? ['0–12 meses', '12–24 meses', '>24 meses', 'Sem tag / não reconhecida']
  : ['0–3 meses', '4–10 meses', '>10 meses', 'Sem tag / não reconhecida'];
const num = (value: number) => new Intl.NumberFormat('pt-BR').format(value);
const percent = (value: number) => value.toFixed(1).replace('.', ',') + '%';
const currency = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 2 }).format(value);
const valueOrZero = (value: number | undefined | null) => Number(value || 0);

function localISO(daysBack: number): string {
  const now = new Date(); now.setDate(now.getDate() - daysBack);
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}

async function loadDashboard(carteira: string, tipo: Tipo, inicio: string, fim: string, analista: string, etapa: Etapa, signal?:AbortSignal, escritorio=''): Promise<Dados> {
  const api = (window as Window & { MBA_AUTOMATION_API?: BackofficeApi }).MBA_AUTOMATION_API;
  if (!api) throw new Error('Conexão com a API indisponível.');
  const query = new URLSearchParams({ carteira, tipo, etapa });
  if (inicio) query.set('inicio', inicio);
  if (fim) query.set('fim', fim);
  if (analista !== 'todos') query.set('analista', analista);
  if (escritorio) query.set('escritorio', escritorio);
  const path = '/api/operacao/encerramentos/dashboard?' + query.toString();
  const controller=new AbortController();
  const abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)controller.abort();
  const timer=window.setTimeout(()=>controller.abort(),10000);
  try{return await api.request<Dados>(path,{signal:controller.signal});}finally{window.clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}

// Contador e modal compartilham a mesma relação de processos, não a soma de tarefas.
async function loadMotivosDerrotaPendentes(signal?:AbortSignal): Promise<number> {
  const result=await getClosingCases('DERROTA',1,0,'','nao','todos','todos','DERROTA',signal);
  return result.total;
}



type ClosingCard = 'analisados' | 'acuracia' | 'aptidoes' | 'benner' | 'meta' | 'motivo';
const CARD_LABELS: Record<ClosingCard, string> = {
  analisados: 'Analisados', acuracia: 'Acurácia', aptidoes: 'Aptidões',
  benner: 'Andamentos Benner', meta: 'Meta', motivo: 'Motivo derrota',
};
const closingCnj = (value: string) => {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length === 20
    ? digits.slice(0,7)+'-'+digits.slice(7,9)+'.'+digits.slice(9,13)+'.'+digits.slice(13,14)+'.'+digits.slice(14,16)+'.'+digits.slice(16)
    : value;
};
function saveClosingCsv(rows: ClosingCase[]) {
  const cells = [['CNJ','Pasta','Resultado','Analista','Validado em','Situação Benner'],
    ...rows.map(row => [closingCnj(row.cnj),row.pasta || '',row.tipo_validado || '',row.analista_id || '',
      row.validado_em || '',row.status_envio || ''])];
  const csv = '\ufeff' + cells.map(line=>line.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  const a = document.createElement('a'); a.href=url;a.download='encerramentos_consulta.csv';
  document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
}
/** Drill-down de leitura: nunca mistura a contagem da BI com a contagem da fila operacional. */
function ClosingDetailsDialog({kind,onClose,inicio,fim,tipo,tipoRecorte,escritorio}: {kind:ClosingCard;onClose:()=>void;inicio:string;fim:string;tipo:Tipo;tipoRecorte?:Tipo|null;escritorio:string}) {
  const [query,setQuery] = useState('');
  const [search,setSearch] = useState('');
  const [concordancia,setConcordancia] = useState<'todos'|'sim'|'nao'|'nao_avaliados'>('todos');
  const [page,setPage] = useState(1);
  const [items,setItems] = useState<ClosingCase[]>([]);
  const [total,setTotal] = useState<number | null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const listStatus: ClosingStatus | null =
    kind==='aptidoes'?'APTOS':kind==='motivo'?'DERROTA':null;
  const hasDetails = kind==='analisados' || kind==='acuracia' || kind==='aptidoes';
  const pageSize=20;
  useEffect(()=>{
    if(!hasDetails)return;
    let active=true;
    setBusy(true);setError('');
    const request: Promise<{rows:ClosingCase[];total:number}> =
      (kind==='analisados'||kind==='acuracia'||kind==='aptidoes')
      ? loadClosingAnalyses(inicio,fim,tipoRecorte||tipo,pageSize,(page-1)*pageSize,search,kind==='acuracia'?concordancia:'todos',undefined,escritorio,kind==='aptidoes').then(data=>({
        total:data.total,
        rows:data.rows.map(row=>({
          portfolio_id:'',cnj:row.cnj,analista_id:row.analista,
          tipo_validado:row.tipo,validacao_decisao:null,analisado_em:row.analisado_em,
          validado_em:row.analisado_em,status_envio:undefined,
          classificador_originario:row.classificador_originario, classificacao_validada:row.classificacao_validada,
          concorda_originario:row.concorda,
        } as ClosingCase))
      }))
      : getClosingCases(listStatus!,pageSize,(page-1)*pageSize,search,kind==='motivo'?'nao':'todos',
          'todos','todos',kind==='aptidoes'&&tipoRecorte?tipoRecorte as ClosingValidatedFilter:'todos');
    void request
      .then(data=>{if(active){setItems(data.rows || []);setTotal(data.total);}})
      .catch(cause=>{if(active){setError(cause instanceof Error?cause.message:'Consulta indisponível.');setItems([]);setTotal(null);}})
      .finally(()=>{if(active)setBusy(false);});
    return()=>{active=false};
  },[listStatus,hasDetails,page,search,concordancia,kind,inicio,fim,tipo,tipoRecorte,escritorio]);
  useEffect(()=>{
    const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape')onClose();};
    window.addEventListener('keydown',onKey);
    const old=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return()=>{window.removeEventListener('keydown',onKey);document.body.style.overflow=old;};
  },[onClose]);
  const pages=Math.max(1,Math.ceil((total||0)/pageSize));
  return <div className="closing-dialog-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
    <section role="dialog" aria-modal="true" aria-label={CARD_LABELS[kind]} className="closing-dialog">
      <header className="closing-dialog-head">
        <h2>{kind==='aptidoes'&&tipoRecorte ? "Composição — "+(CLASSES.find(c=>c.tipo===tipoRecorte)?.label||tipoRecorte) : CARD_LABELS[kind]}</h2>
        <button type="button" onClick={onClose} aria-label="Fechar detalhes"><X size={18}/></button>
      </header>
      {!hasDetails ? <div className="closing-dialog-empty" role="status">
        {escritorio ? 'O detalhamento da fila operacional não dispõe de recorte por escritório.' : 'A relação de CNJs deste indicador ainda não é disponibilizada pela API de Resultados.'}
      </div> : <>
        {kind==='acuracia' && <div className="closing-accuracy-tabs" role="group" aria-label="Comparação de classificação original e validada">
          {([{key:'todos',label:'Todos'},{key:'sim',label:'Correspondentes'},{key:'nao',label:'Divergentes'},{key:'nao_avaliados',label:'Não comparáveis'}] as const).map(item=>
            <button key={item.key} type="button" aria-pressed={concordancia===item.key}
              className={concordancia===item.key?'active':''} onClick={()=>{setConcordancia(item.key);setPage(1);}}>{item.label}</button>)}
        </div>}
        <div className="closing-dialog-toolbar">
          <form onSubmit={event=>{event.preventDefault();setPage(1);setSearch(query);}}>
            <Search size={15}/><input value={query} onChange={event=>setQuery(event.target.value)}
              placeholder="Buscar CNJ" aria-label="Buscar CNJ"/>
            <button type="submit">Buscar</button>
          </form>
          <button type="button" onClick={()=>saveClosingCsv(items)} disabled={!items.length} title="Exporta a página carregada">
            <Download size={15}/>CSV
          </button>
        </div>
        <p className="closing-dialog-source">{kind==='acuracia'?'Classificação original × resultado jurídico validado. Revisões e categorias não comparáveis não entram no percentual.':
          kind==='analisados' ? 'Análises humanas do período selecionado' : 'Aptidões deduplicadas do período selecionado.'}</p>
        {error && <p className="closing-error" role="alert">{error}</p>}
        <div className="closing-dialog-table-wrap">
          <table className="closing-dialog-table">
            <thead><tr><th>CNJ</th><th>{kind==='acuracia'?'Classificador':'Pasta'}</th>{kind==='acuracia'&&<th>Validado</th>}<th>{kind==='acuracia'?'Comparação':'Classificação'}</th><th>Analista</th><th>{kind==='analisados'||kind==='acuracia'||kind==='aptidoes'?'Analisado em':'Benner'}</th></tr></thead>
            <tbody>{items.map(row=><tr key={row.cnj}>
              <td><strong>{closingCnj(row.cnj)}</strong></td>
              <td>{kind==='acuracia'?(row as ClosingCase & {classificador_originario?:string|null}).classificador_originario||'—':row.pasta||'—'}</td>
              {kind==='acuracia'&&<td>{({
                VITORIA:'Vitória', DERROTA:'Derrota', DERROTA_VOLUNTARIA:'Derrota voluntária',
                ACORDO:'Acordo', EXTINCAO:'Extinção',
              } as Record<string,string>)[(row as ClosingCase & {classificacao_validada?:string|null}).classificacao_validada||'']||'—'}</td>}
              <td>{kind==='acuracia'?((row as ClosingCase & {concorda_originario?:boolean|null}).concorda_originario===true?'Corresponde':
                (row as ClosingCase & {concorda_originario?:boolean|null}).concorda_originario===false?'Diverge':'Não comparável'):row.tipo_validado||'—'}</td>
              <td>{row.analista_id || '—'}</td>
              <td>{kind==='analisados'||kind==='acuracia'||kind==='aptidoes'?(row.analisado_em ? new Date(row.analisado_em).toLocaleDateString('pt-BR') : '—') : (row.status_envio || '—')}</td>
            </tr>)}</tbody>
          </table>
          {!busy&&!items.length&&!error&&<div className="closing-dialog-empty">Nenhum registro encontrado.</div>}
          {busy&&<div className="closing-dialog-empty" role="status">Consultando registros…</div>}
        </div>
        <footer className="closing-dialog-footer">
          <span>{total === null ? '—' : num(total)} registros na fila</span>
          <nav aria-label="Páginas da consulta">
            <button onClick={()=>setPage(p=>Math.max(1,p-1))} disabled={busy||page===1} aria-label="Anterior"><ChevronLeft size={16}/></button>
            <span>{page} / {pages}</span>
            <button onClick={()=>setPage(p=>Math.min(pages,p+1))} disabled={busy||page>=pages} aria-label="Próxima"><ChevronRight size={16}/></button>
          </nav>
        </footer>
      </>}
    </section>
  </div>;
}

/** Ticket médio = (valores pagos em derrotas e acordos) ÷ enviados para encerramento. */
function closingTicket(dados: Dados | null, posicaoBenner: MonthlyBennerPosition | null, escritorio: string) {
  const media = dados?.indicadores?.ticket_medio;
  const amostra = dados?.indicadores?.ticket_amostra ?? 0;
  const soma = typeof media === 'number' && Number.isFinite(media) && media >= 0 && amostra > 0 ? media * amostra : null;
  const enviados = escritorio ? dados?.escritorio_andamentos ?? null : posicaoBenner?.mes_vigente.enviados ?? null;
  return { soma, enviados, valor: soma !== null && enviados ? soma / enviados : null };
}
const compactCurrency = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 }).format(value);
const conversion = (from: number | null, to: number | null) => from && to !== null ? percent(Math.min(999, to / from * 100)) : null;

/** Funil do encerramento: cada etapa abre a relação já existente. */
function Metrics({ dados, agingMensal, analises, posicaoBenner, motivosPendentes, escritorio, loading, onOpen }: {
  dados: Dados | null; agingMensal:MonthlyAging|null; analises: AnalysisResult | null; posicaoBenner: MonthlyBennerPosition | null;
  motivosPendentes: number | null; escritorio:string; loading:boolean; onOpen: (kind:ClosingCard)=>void;
}) {
  const aptos=dados?.etapas?.total ?? null;
  const accuracy=analises?.acuracia_originaria;
  const accuracyReady=accuracy?.metodologia==='judicial_semantic_v1' || accuracy?.metodologia==='classificacao_validada_v2';
  const benner=escritorio ? dados?.escritorio_andamentos ?? null : posicaoBenner?.total_em_acompanhamento ?? null;
  const baixas=agingMensal?.encerrados_confirmados ?? null;
  const ticket=closingTicket(dados,posicaoBenner,escritorio);
  const steps: Array<{key:ClosingCard|'baixas';label:string;icon:typeof UsersRound;amount:number|null}> = [
    {key:'analisados',label:'Analisados',icon:UsersRound,amount:analises?.total ?? dados?.indicadores?.analisados ?? null},
    {key:'aptidoes',label:'Aptidões',icon:CheckCircle2,amount:aptos},
    {key:'benner',label:'Enviados ao Benner',icon:Send,amount:benner},
    {key:'baixas',label:'Baixas',icon:Target,amount:baixas},
  ];
  const show=(amount:number|null)=>amount===null?(loading?<MetricDots/>:'—'):num(amount);
  return <>
    <section className="mba-ruler closing-funnel" aria-label="Funil de encerramento">
      {steps.map((step,index)=>{
        const rate=index>0?conversion(steps[index-1].amount,step.amount):null;
        const content=<>
          <div className="closing-kpi-top"><span>{step.label}</span><step.icon size={15} strokeWidth={1.7}/></div>
          <div className="closing-card-value"><strong>{show(step.amount)}</strong>
            {rate && <span className="closing-rate" aria-label={'Conversão '+rate}>{rate}</span>}</div>
        </>;
        return step.key==='baixas'
          ? <div className="closing-card mba-metric-card is-final" key={step.key}>{content}</div>
          : <button type="button" className="closing-card mba-metric-card" key={step.key}
              disabled={step.key==='benner' && (escritorio!=='' || step.amount===null)}
              onClick={()=>onOpen(step.key as ClosingCard)} aria-label={step.label+': '+(step.amount===null?'indisponível':num(step.amount))+'. Ver relação'}>
              {content}
            </button>;
      })}
      <button type="button" className="closing-card closing-card-compact mba-metric-card" disabled={!accuracyReady}
        onClick={()=>onOpen('acuracia')} aria-label={'Acurácia: '+(accuracyReady&&accuracy?.percentual!=null?percent(accuracy.percentual):'indisponível')}>
        <div className="closing-kpi-top"><span>Acurácia</span>{accuracyReady && accuracy && <small>{num(accuracy.confirmados)} de {num(accuracy.avaliados)}</small>}</div>
        <div className="closing-card-value"><strong>{accuracyReady && accuracy?.percentual!=null ? percent(accuracy.percentual) : loading ? <MetricDots/> : '—'}</strong></div>
      </button>
      <div className={'closing-card closing-card-compact mba-metric-card'+(motivosPendentes?' is-attention':'')}>
        <div className="closing-kpi-top"><span>Motivo derrota pendente</span></div>
        <div className="closing-card-value"><strong>{motivosPendentes===null?'—':num(motivosPendentes)}</strong></div>
      </div>
      <div className="closing-card closing-card-compact mba-metric-card mba-span-2 closing-ticket-kpi">
        <div className="closing-kpi-top"><span>Ticket médio</span>
          <small>{ticket.soma===null?'—':compactCurrency(ticket.soma)} ÷ {ticket.enviados===null?'—':num(ticket.enviados)+' enviados no mês'}</small></div>
        <div className="closing-card-value"><strong>{ticket.valor===null?(loading?<MetricDots/>:'—'):currency(ticket.valor)}</strong></div>
      </div>
    </section>
  </>;
}

type QueueView = 'enviados' | 'pendentes';
const QUEUE_TYPES: Array<{key:ClosingValidatedFilter;label:string}> = [
  {key:'todos',label:'Todos'},
  {key:'DERROTA_VOLUNTARIA',label:'Derrota voluntária'},
  {key:'DERROTA',label:'Derrota'},
  {key:'ACORDO',label:'Acordos'},
  {key:'VITORIA',label:'Vitória'},
];
const MOVIMENTOS:Record<string,string>={
  DERROTA:'Apto ao encerramento - Derrota',
  DERROTA_VOLUNTARIA:'Apto ao encerramento - Derrota Voluntária',
  VITORIA:'Apto ao encerramento - Vitória',
};
const labelTipo=(tipo?:string|null)=>QUEUE_TYPES.find(item=>item.key===tipo)?.label || tipo || '—';
function queueEligible(row:ClosingCase) {
  return row.validacao_decisao==='apto' && Boolean(row.validado_em) &&
    !row.enviado_benner_em && ['NAO_ENVIADO','ERRO'].includes(row.status_envio||'NAO_ENVIADO') &&
    Object.prototype.hasOwnProperty.call(MOVIMENTOS,row.tipo_validado||'');
}
function ClosingQueuePanel({carteira,onSent}: {carteira:string;onSent:()=>void}) {
  const [view,setView]=useState<QueueView>('enviados');
  const [tipo,setTipo]=useState<ClosingValidatedFilter>('todos');
  const [page,setPage]=useState(1);
  const [search,setSearch]=useState('');
  const [input,setInput]=useState('');
  useEffect(()=>{const id=window.setTimeout(()=>setSearch(input.trim()),320);return()=>window.clearTimeout(id);},[input]);
  const [rows,setRows]=useState<ClosingCase[]>([]);
  const [total,setTotal]=useState<number|null>(null);
  const [selected,setSelected]=useState<Record<string,ClosingCase>>({});
  const [loading,setLoading]=useState(false);
  const [sending,setSending]=useState(false);
  const [error,setError]=useState('');
  const [feedback,setFeedback]=useState('');
  const [revision,setRevision]=useState(0);
  const [canSend,setCanSend]=useState(false);
  const limit=20;
  const isPending=view==='pendentes';
  useEffect(()=>{
    const sync=()=>{
      const current=(window as Window & {MBA_CURRENT_USER?:{permissions?:Record<string,boolean>}}).MBA_CURRENT_USER;
      setCanSend(current?.permissions?.['automations.run']===true && current?.permissions?.['encerramentos.view']===true);
    };
    sync();
    window.addEventListener('mba:authenticated',sync);
    window.addEventListener('mba:profile-ready',sync);
    return()=>{window.removeEventListener('mba:authenticated',sync);window.removeEventListener('mba:profile-ready',sync);};
  },[]);
  useEffect(()=>{setPage(1);setSelected({});setError('');setFeedback('');},[view,tipo,search,carteira]);
  useEffect(()=>{
    let active=true;
    setLoading(true);setError('');
    void getClosingCases(isPending?'APTOS':'ENVIADOS_BENNER',limit,(page-1)*limit,
      search,'todos','todos',isPending?'nao':'sim',isPending?tipo:'todos')
      .then(data=>{if(active){setRows(data.rows||[]);setTotal(data.total);}})
      .catch(cause=>{if(active){setRows([]);setTotal(null);setError(cause instanceof Error?cause.message:'Fila indisponível.');}})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[isPending,page,search,tipo,carteira,revision]);
  const eligible=rows.filter(queueEligible);
  const pageSelected=eligible.length>0 && eligible.every(row=>Boolean(selected[row.cnj]));
  const checked=Object.values(selected).filter(queueEligible);
  const pages=Math.max(1,Math.ceil((total||0)/limit));
  const selectCurrent=()=>{
    setSelected(prev=>{
      const next={...prev};
      if(pageSelected)eligible.forEach(row=>delete next[row.cnj]);
      else eligible.forEach(row=>{next[row.cnj]=row;});
      return next;
    });
  };
  const selectAll=async()=>{
    if(!canSend || sending || !isPending)return;
    setLoading(true);setError('');
    try{
      const first=await getClosingCases('APTOS',100,0,search,'todos','todos','nao',tipo);
      if(first.total>1500)throw new Error('Mais de 1.500 registros. Filtre por tipo antes de selecionar todos.');
      const accumulated=[...first.rows];
      for(let offset=100;offset<first.total;offset+=100){
        const next=await getClosingCases('APTOS',100,offset,search,'todos','todos','nao',tipo);
        accumulated.push(...next.rows);
      }
      setSelected(Object.fromEntries(accumulated.filter(queueEligible).map(row=>[row.cnj,row])));
      setFeedback(num(accumulated.filter(queueEligible).length)+' aptos selecionados.');
    }catch(cause){setError(cause instanceof Error?cause.message:'Não foi possível selecionar todos.');}
    finally{setLoading(false);}
  };
  const send=async()=>{
    const candidates=Object.values(selected).filter(queueEligible);
    if(!canSend || !candidates.length || sending)return;
    if(!window.confirm('Enviar '+num(candidates.length)+' andamento(s) apto(s) ao Benner? A confirmação de baixa depende do retorno do Benner.'))return;
    setSending(true);setError('');setFeedback('');
    let sent=0;
    try{
      for(let offset=0;offset<candidates.length;offset+=100){
        const batch=candidates.slice(offset,offset+100);
        const result=await sendClosingsToBenner(batch.map(row=>({
          cnj:row.cnj,andamento:MOVIMENTOS[row.tipo_validado||''],
        })));
        sent+=result.queued;
        setSelected(prev=>{
          const next={...prev};batch.forEach(row=>delete next[row.cnj]);return next;
        });
      }
      setFeedback(num(sent)+' envio(s) encaminhado(s) à fila do Benner.');
      setRevision(x=>x+1);onSent();
    }catch(cause){
      setError('Envio interrompido após '+num(sent)+' item(ns) recebidos. Reconsulte a fila antes de repetir. '+(cause instanceof Error?cause.message:''));
      setRevision(x=>x+1);onSent();
    }finally{setSending(false);}
  };
  const typeOptions=carteira==='Nubank'?QUEUE_TYPES.filter(item=>item.key!=='DERROTA_VOLUNTARIA'):QUEUE_TYPES;
  return <section className="closing-surface closing-queue" aria-label="Enviados e pendentes do Benner">
    <header className="closing-queue-head">
      <h2>Andamentos Benner</h2>
      <div className="closing-toggle" role="group" aria-label="Situação de envio">
        <button type="button" className={view==='enviados'?'active':''} aria-pressed={view==='enviados'} onClick={()=>setView('enviados')}>Enviados</button>
        <button type="button" className={isPending?'active':''} aria-pressed={isPending} onClick={()=>setView('pendentes')}>Pendentes</button>
      </div>
    </header>
    {isPending && <div className="closing-queue-filters" role="group" aria-label="Tipo de encerramento pendente">
      {typeOptions.map(item=><button type="button" key={item.key} aria-pressed={tipo===item.key}
        className={tipo===item.key?'active':''} onClick={()=>setTipo(item.key)}>{item.label}</button>)}
    </div>}
    <div className="closing-queue-tools">
      <div className="closing-queue-search" role="search">
        <Search size={16} aria-hidden="true"/>
        <input type="search" value={input} onChange={e=>setInput(e.target.value)}
          placeholder="Buscar CNJ ou pasta" aria-label="Buscar CNJ ou pasta"/>
        {input.trim() && <button type="button" onClick={()=>{setInput('');setSearch('');setPage(1);}} aria-label="Limpar busca"><X size={14}/></button>}
      </div>
      <span className="closing-queue-total">{total===null?'—':num(total)} {isPending?'pendentes':'enviados'}</span>
      {isPending && canSend && <>
        <button type="button" className="closing-queue-all" onClick={()=>void selectAll()} disabled={loading||sending}>Selecionar todos</button>
        <button type="button" className="closing-queue-send" onClick={()=>void send()} disabled={sending||loading||checked.length===0}>
          <Send size={14}/>{sending?'Enviando…':'Enviar '+num(checked.length)+' ao Benner'}
        </button>
      </>}
    </div>
    {error && <p className="closing-error" role="alert">{error}</p>}
    {feedback && <p className="closing-queue-feedback" role="status">{feedback}</p>}
    <div className="closing-queue-table-wrap"><table className="closing-queue-table">
      <thead><tr>
        {isPending&&<th className="closing-check-cell">{canSend&&<input type="checkbox" checked={pageSelected} onChange={selectCurrent}
          disabled={!eligible.length||loading||sending} aria-label="Selecionar todos os aptos desta página"/>}</th>}
        <th>CNJ</th><th>Pasta</th><th>Tipo</th><th>Analista</th><th>Situação</th>
      </tr></thead>
      <tbody>{rows.map(row=><tr key={row.cnj}>
        {isPending&&<td className="closing-check-cell"><input type="checkbox" checked={Boolean(selected[row.cnj])}
          disabled={!canSend||!queueEligible(row)||loading||sending} aria-label={'Selecionar '+closingCnj(row.cnj)}
          title={!queueEligible(row)?'Registro sem aptidão validada, já em fila ou sem andamento compatível':''}
          onChange={e=>setSelected(prev=>{
            const next={...prev};if(e.target.checked)next[row.cnj]=row;else delete next[row.cnj];return next;
          })}/></td>}
        <td className="closing-queue-cnj">{closingCnj(row.cnj)}</td>
        <td>{row.pasta||'—'}</td>
        <td>{labelTipo(row.tipo_validado)}</td>
        <td>{row.analista_id||'—'}</td>
        <td>{row.enviado_benner_em?'Enviado':row.status_envio==='NA_FILA'?'Na fila':
          row.status_envio==='PROCESSANDO'?'Processando':row.status_envio==='ERRO'?'Erro':'Aguardando envio'}</td>
      </tr>)}</tbody>
    </table>
    {!rows.length && <p className="closing-queue-empty">{loading?'Carregando registros…':'Nenhum registro nesta seleção.'}</p>}
    </div>
    {isPending && tipo==='ACORDO' && <p className="closing-queue-warning">Acordos: consulta disponível; envio indisponível neste fluxo de andamentos.</p>}
    <footer className="closing-queue-footer">
      <span>{isPending && checked.length?num(checked.length)+' selecionados · ':''}Estoque da carteira · consulta paginada</span>
      <nav aria-label="Paginação de andamentos">
        <button type="button" disabled={page===1||loading} onClick={()=>setPage(p=>Math.max(1,p-1))} aria-label="Página anterior"><ChevronLeft size={16}/></button>
        <span>{page} / {pages}</span>
        <button type="button" disabled={page>=pages||loading} onClick={()=>setPage(p=>Math.min(pages,p+1))} aria-label="Próxima página"><ChevronRight size={16}/></button>
      </nav>
    </footer>
  </section>;
}


function ClosingQueueDialog({carteira,onClose,onSent,posicao}: {carteira:string;onClose:()=>void;onSent:()=>void;posicao:MonthlyBennerPosition|null}) {
  const closeButton=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    closeButton.current?.focus();
    const previousOverflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape')onClose();};
    window.addEventListener('keydown',onKey);
    return()=>{document.body.style.overflow=previousOverflow;window.removeEventListener('keydown',onKey);};
  },[onClose]);
  return <div className="closing-dialog-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
    <section className="closing-dialog closing-queue-dialog" role="dialog" aria-modal="true" aria-labelledby="closing-queue-dialog-title">
      <header className="closing-dialog-head">
        <h2 id="closing-queue-dialog-title">Andamentos Benner</h2>
        <button ref={closeButton} type="button" aria-label="Fechar andamentos Benner" onClick={onClose}><X size={18}/></button>
      </header>
      <div className="closing-queue-dialog-body">
        <section className="closing-monthly-summary" aria-label="Consolidação do mês">
          <div className="closing-monthly-title">
            <strong>Posição {posicao?.periodo?.split('-').reverse().join('/')||'mensal'}</strong>
            <span>{posicao?.ultimo_andamento_em?'Andamentos até '+new Date(posicao.ultimo_andamento_em+'T12:00:00').toLocaleDateString('pt-BR'):''}</span>
          </div>
          {posicao ? <>
            <div className="closing-monthly-items">
              <div><span>Enviados no mês</span><strong>{num(posicao.mes_vigente.enviados)}</strong></div>
              <div><span>Sem baixa do mês anterior</span><strong>{num(posicao.saldo_mes_anterior.pendentes)}</strong></div>
              <div className="closing-monthly-total"><span>Total em acompanhamento</span><strong>{num(posicao.total_em_acompanhamento)}</strong></div>
            </div>
            <p className="closing-monthly-foot">
              {num(posicao.total_sem_baixa)} sem baixa · {num(posicao.total_com_baixa_no_mes_vigente)} com baixa
              {posicao.ultima_importacao?' · Importado em '+new Date(posicao.ultima_importacao).toLocaleDateString('pt-BR'):''}
            </p>
          </> : <p className="closing-monthly-unavailable">Consolidado indisponível. A fila operacional continua disponível.</p>}
        </section>
        <ClosingQueuePanel carteira={carteira} onSent={onSent}/>
        <p className="closing-monthly-source">Contagem por andamento, não por CNJ único. Inclui lançamentos externos conciliados; a tabela operacional pode não conter todos esses registros.</p>
      </div>
    </section>
  </div>;
}

/** Meta do mês (percentual) e aging na mesma régua dos cards do funil. */
function AgingPanel({ dados, agingMensal, loading }: {
  dados: Dados | null; agingMensal:MonthlyAging|null; loading:boolean;
}) {
  const regular = dados?.carteira === 'Agibank Regular';
  const counts=regular ? agingMensal?.aging || dados?.etapas?.aging || [] : dados?.etapas?.aging || [];
  const available=Boolean(agingMensal || dados?.etapas);
  const target=regular ? agingMensal?.meta_mensal ?? null : null;
  const confirmed=agingMensal?.encerrados_confirmados ?? null;
  const goalPercent=target && confirmed!==null ? Math.max(0,Math.min(100,confirmed/target.target*100)) : null;
  const bands=ageBands(dados?.carteira || '').filter(faixa=>faixa!=='Sem tag / não reconhecida');
  const knownRows=bands.map((faixa,index)=>({label:faixa,atual:valueOrZero(counts.find(row=>row.faixa===faixa)?.quantidade),tone:index}));
  const knownTotal=knownRows.reduce((sum,row)=>sum+row.atual,0);
  const rows=knownRows.map(row=>({...row,share:knownTotal?row.atual/knownTotal*100:0}));
  return <section id="closing-aging-target" className="mba-ruler closing-hero" aria-label="Meta mensal e distribuição por aging">
    <div className="closing-card mba-metric-card closing-goal-card">
      <div className="closing-kpi-top"><span>Meta mensal</span><Target size={15} strokeWidth={1.7}/></div>
      {target ? <div className="closing-card-value">
        <strong>{goalPercent===null?(loading?<MetricDots/>:'—'):percent(goalPercent)}</strong>
        <span className="closing-card-aside">{confirmed===null?'Baixas não aferidas':num(confirmed)+' de '+num(target.target)}</span>
      </div> : <div className="closing-card-value"><strong>—</strong></div>}
      <div className="closing-hero-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={goalPercent ?? undefined} aria-label="Baixas confirmadas sobre a meta mensal">
        <i style={{width:(goalPercent??0)+'%'}}/>
      </div>
    </div>
    <div className="closing-card mba-metric-card mba-span-3 closing-aging-card-row">
      <div className="closing-kpi-top"><span>Aptidões por aging</span><span className="closing-card-aside" title="Aptidões com faixa de aging identificada">{available?num(knownTotal):''}</span></div>
      {!available ? <div className="closing-card-value"><strong>{loading?<MetricDots/>:'—'}</strong></div> : <>
        <div className="closing-stack" aria-hidden="true">
          {rows.map(row=>row.atual>0&&<i key={row.label} className={'tone-'+row.tone} style={{flexGrow:row.atual}}/>)}
        </div>
        <div className="closing-aging-cards">{rows.map(row=><div className="closing-aging-item" key={row.label}>
          <span className={'closing-swatch tone-'+row.tone} aria-hidden="true"/>
          <span className="closing-aging-label">{row.label}</span>
          <strong>{num(row.atual)}</strong><b>{percent(row.share)}</b>
        </div>)}</div>
      </>}
    </div>
  </section>;
}

/** Composição por tipo de encerramento. */
function CompositionPanel({ dados, carteira, agingMensal, isNubank, onOpenTipo }: {
  dados: Dados | null; carteira: string; agingMensal: MonthlyAging|null;
  isNubank: boolean; onOpenTipo:(tipo:Tipo)=>void;
}) {
  // Monthly classification is the union of platform validations + eligible Benner
  // history, keyed by CNJ. It is deliberately independent of the dashboard's date/type filters.
  const consolidated=carteira==='Agibank Regular' ? agingMensal?.classificacoes : null;
  const types=consolidated?.tipos || dados?.etapas?.tipos || [];
  const total=consolidated ? consolidated.total : valueOrZero(dados?.etapas?.total);
  const getQty=(value:string)=>valueOrZero(types.find(t=>t.tipo===value)?.quantidade);
  const rows=CLASSES.filter(t=>(!isNubank||t.tipo!=='DERROTA_VOLUNTARIA')&&getQty(t.tipo)>0)
    .map(t=>({...t,qty:getQty(t.tipo)}));
  return <section className="mba-panel mba-span-2 closing-composition" aria-label="Composição dos encerramentos">
    <header className="closing-card-head">
      <h2>Composição dos encerramentos</h2>
      {carteira==='Agibank Regular' && <span className="closing-chip">{consolidated ? 'Consolidado mensal' : 'Parcial'}</span>}
    </header>
    {(consolidated || dados?.etapas) && total>0 ? <>
      <div className="closing-stack closing-stack-lg" role="img" aria-label="Distribuição por classificação">
        {rows.map(row=><i key={row.tipo} className={'kind-'+row.tipo} style={{flexGrow:row.qty}}/>)}
      </div>
      <div className="closing-kind-list">
        {rows.map(row=><button key={row.tipo} type="button" className="closing-kind" onClick={()=>onOpenTipo(row.tipo as Tipo)}>
          <span className={'closing-swatch kind-'+row.tipo} aria-hidden="true"/>
          <span className="closing-kind-name">{row.label}</span>
          <strong>{num(row.qty)}</strong><small>{percent(row.qty/total*100)}</small>
        </button>)}
      </div>
    </> : <p className="closing-nodata">{loadingLabel(dados)}</p>}
  </section>;
}
const loadingLabel=(dados:Dados|null)=>dados ? 'Sem encerramentos classificados no recorte.' : '—';

function ConsolidatedClassificationDialog({ classification, selectedType, onClose }:{
  classification: ClosingClassification; selectedType:Tipo; onClose:()=>void;
}) {
  const [search,setSearch]=useState('');
  const [page,setPage]=useState(1);
  const typeLabel=CLASSES.find(item=>item.tipo===selectedType)?.label||selectedType;
  const [detailItems,setDetailItems]=useState<ClosingClassificationRow[]|null>(null);
  const [detailError,setDetailError]=useState(false);
  useEffect(()=>{
    if(!classification.details_on_demand)return;
    const controller=new AbortController();
    setDetailError(false);
    void loadMonthlyAging(controller.signal).then(data=>{
      if(!controller.signal.aborted){
        if(!data.classificacoes)throw new Error('Classificação indisponível.');
        setDetailItems(data.classificacoes.itens);
      }
    }).catch(()=>{if(!controller.signal.aborted)setDetailError(true);});
    return()=>controller.abort();
  },[classification.details_on_demand]);
  const waiting=!!classification.details_on_demand&&detailItems===null&&!detailError;
  const filtered=(classification.details_on_demand?detailItems??[]:classification.itens).filter(item=>item.tipo===selectedType
    && (!search || item.cnj.includes(search.replace(/\D/g,''))));
  const pages=Math.max(1,Math.ceil(filtered.length/20));
  const shown=filtered.slice((page-1)*20,page*20);
  useEffect(()=>{
    const listener=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose();};
    const previous=document.body.style.overflow;
    document.body.style.overflow='hidden';
    window.addEventListener('keydown',listener);
    return()=>{document.body.style.overflow=previous;window.removeEventListener('keydown',listener);};
  },[onClose]);
  const exportCsv=()=>{
    const cells=[['CNJ','Classificação','Origem'],...filtered.map(item=>[
      closingCnj(item.cnj),typeLabel,item.origem==='validado'?'Validado na plataforma':'Histórico Benner'])];
    const csv='\ufeff'+cells.map(row=>row.map(v=>'"'+v.replace(/"/g,'""')+'"').join(';')).join('\r\n');
    const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    link.download='classificacoes-consolidadas.csv';document.body.appendChild(link);link.click();link.remove();
    URL.revokeObjectURL(link.href);
  };
  return <div className="closing-dialog-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <section role="dialog" aria-modal="true" aria-label={'Classificação consolidada — '+typeLabel} className="closing-dialog">
      <header className="closing-dialog-head"><h2>Classificação consolidada — {typeLabel}</h2>
        <button type="button" onClick={onClose} aria-label="Fechar detalhes"><X size={18}/></button>
      </header>
      <div className="closing-dialog-toolbar">
        <form onSubmit={e=>e.preventDefault()}><Search size={15}/><input value={search}
          onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Buscar CNJ" aria-label="Buscar CNJ"/></form>
        <button type="button" onClick={exportCsv} disabled={!filtered.length}><Download size={15}/> CSV</button>
      </div>
      <p className="closing-dialog-source">CNJs únicos no mês, incluindo validações e histórico Benner reconciliados</p>
      <div className="closing-dialog-table-wrap">
        <table className="closing-dialog-table"><thead><tr><th>CNJ</th><th>Classificação</th><th>Origem</th><th>Copiar</th></tr></thead>
          <tbody>{shown.map(item=><tr key={item.cnj}><td><strong>{closingCnj(item.cnj)}</strong></td>
            <td>{typeLabel}</td><td>{item.origem==='validado'?'Validação':'Benner adicional'}</td>
            <td><button type="button" onClick={()=>{void navigator.clipboard.writeText(closingCnj(item.cnj));}}>Copiar CNJ</button></td>
          </tr>)}</tbody>
        </table>
        {!shown.length&&<div className="closing-dialog-empty">{waiting?'Carregando processos…':detailError?'Não foi possível consultar os processos.':'Nenhum CNJ encontrado.'}</div>}
      </div>
      <footer className="closing-dialog-footer"><span>{num(filtered.length)} processos únicos</span>
        <nav aria-label="Páginas da classificação">
          <button type="button" onClick={()=>setPage(x=>Math.max(1,x-1))} disabled={page===1} aria-label="Anterior"><ChevronLeft size={16}/></button>
          <span>{page} / {pages}</span>
          <button type="button" onClick={()=>setPage(x=>Math.min(pages,x+1))} disabled={page>=pages} aria-label="Próxima"><ChevronRight size={16}/></button>
        </nav>
      </footer>
    </section>
  </div>;
}

function TerritoryPanel({ dados, etapa, analista }: { dados: Dados | null; etapa: Etapa; analista: string }) {
  const [uf,setUf]=useState<string|null>(null);
  const [hover,setHover]=useState<string|null>(null);
  const [page,setPage] = useState(1);
  const mapa=dados?.etapas?.mapa || dados?.mapa || [];
  const all = dados?.etapas?.comarcas || dados?.comarcas || [];
  useEffect(()=>{setPage(1);setUf(null);},[etapa,analista,dados?.carteira,dados?.tipo]);
  useEffect(()=>setPage(1),[uf]);
  const list = uf ? all.filter(c=>c.uf===uf) : all;
  const pageSize = 5;
  const pages = Math.max(1,Math.ceil(list.length/pageSize));
  const safePage = Math.min(page,pages);
  const slice = list.slice((safePage-1)*pageSize,safePage*pageSize);
  const max = Math.max(1,...list.map(c=>c.derrotas));
  const byUf=new Map(mapa.map(item=>[item.uf,item]));
  const peak=Math.max(1,...mapa.map(item=>item.derrotas));
  const focus=byUf.get(hover||uf||'') || null;
  const focusTotal=focus ? focus.vitorias+focus.derrotas : 0;
  return <section className="mba-ruler closing-territory" aria-label="Detalhamento territorial">
    {mapa.length>0 && <div className="mba-panel mba-span-2 closing-map">
      <header className="closing-card-head"><h2>Derrotas por UF</h2></header>
      <div className="closing-map-body">
        <svg viewBox={BRAZIL_VIEWBOX} className="closing-map-svg" role="group" aria-label="Mapa do Brasil por UF">
          {BRAZIL_STATES.map(state=>{
            const item=byUf.get(state.uf);
            const heat=item ? Math.round(18+item.derrotas/peak*82) : 0;
            return <path key={state.uf} d={state.path}
              className={'closing-map-uf'+(item?' has-data':'')+(uf===state.uf?' is-selected':'')}
              style={item?{'--heat':heat+'%'} as React.CSSProperties:undefined}
              tabIndex={item?0:-1} role={item?'button':undefined}
              aria-label={item?state.uf+': '+num(item.derrotas)+' derrotas':undefined} aria-pressed={item?uf===state.uf:undefined}
              onMouseEnter={()=>setHover(state.uf)} onMouseLeave={()=>setHover(null)}
              onFocus={()=>setHover(state.uf)} onBlur={()=>setHover(null)}
              onClick={()=>item&&setUf(current=>current===state.uf?null:state.uf)}
              onKeyDown={event=>{if(item&&(event.key==='Enter'||event.key===' ')){event.preventDefault();setUf(current=>current===state.uf?null:state.uf);}}}/>;
          })}
        </svg>
        <dl className="closing-map-readout" aria-live="polite">
          <dt>{focus?focus.uf:'Brasil'}</dt>
          <dd><span>Derrotas</span><strong>{num(focus?focus.derrotas:mapa.reduce((a,b)=>a+b.derrotas,0))}</strong></dd>
          <dd><span>Vitórias</span><strong>{num(focus?focus.vitorias:mapa.reduce((a,b)=>a+b.vitorias,0))}</strong></dd>
          {focus && focusTotal>0 && <dd><span>Taxa de derrota</span><strong>{percent(focus.derrotas/focusTotal*100)}</strong></dd>}
        </dl>
      </div>
    </div>}
    <div className={'mba-panel closing-bottom '+(mapa.length>0?'mba-span-2':'mba-span-4')}>
      <div className="closing-card-head"><h2>Comarcas com mais derrotas</h2>
        {uf && <button type="button" className="closing-chip is-removable" onClick={()=>setUf(null)} aria-label={'Remover filtro '+uf}>{uf}<X size={12}/></button>}
      </div>
      <div className="closing-comarca-list">
        {slice.map((c,index)=><div className="closing-comarca-row" key={c.uf+c.comarca}>
          <span className="closing-index">{String((safePage-1)*pageSize+index+1).padStart(2,'0')}</span>
          <div><strong>{c.comarca}</strong><small>{c.uf}</small></div>
          <div className="closing-rail"><i style={{width:c.derrotas/max*100+'%'}}/></div><b>{num(c.derrotas)}</b>
        </div>)}
        {!slice.length&&<p className="closing-nodata">Nenhuma comarca nesta seleção</p>}
      </div>
      {pages>1&&<nav className="closing-pagination" aria-label="Páginas de comarcas">
        <button type="button" onClick={()=>setPage(Math.max(1,safePage-1))} disabled={safePage===1} aria-label="Página anterior">‹</button>
        <span className="closing-pagination-status">{safePage} / {pages}</span>
        <button type="button" onClick={()=>setPage(Math.min(pages,safePage+1))} disabled={safePage===pages} aria-label="Próxima página">›</button>
      </nav>}
    </div>
  </section>;
}

function AnalystsPanel({ analysts, unavailable }: { analysts: Analista[]; unavailable:boolean }) {
  const max = Math.max(1,...analysts.map(a=>a.analisados));
  const total = analysts.reduce((acc,a)=>acc+a.analisados,0);
  return <section className="mba-panel mba-span-2 closing-bottom">
    <div className="closing-card-head"><h2>Produtividade dos analistas</h2><strong className="closing-productivity-total">{num(total)} análises</strong></div>
    {analysts.length ? <div className="closing-staff mba-panel-body">
      {analysts.map(a => <div className="closing-staff-row" key={a.id}>
        <span className="closing-avatar">{a.nome.slice(0,2).toUpperCase()}</span>
        <div className="closing-staff-name"><strong>{a.nome}</strong></div>
        <div className="closing-rail"><i style={{width:a.analisados/max*100+'%'}}/></div>
        <b>{num(a.analisados)}</b>
      </div>)}
    </div> : <p className="closing-nodata">{unavailable ? 'Consulta de análises indisponível.' : 'Sem análises no período selecionado.'}</p>}
  </section>;
}

export function EncerramentosPage({visible=true}:{visible?:boolean}) {
  const visibleRef=useRef(visible); visibleRef.current=visible;
  const readReady=()=>document.body.classList.contains('auth-signed-in') && !document.body.classList.contains('auth-validating') && Boolean(runtimeScope());
  const [authReady,setAuthReady]=useState(readReady);
  useEffect(()=>{
    const sync=()=>setAuthReady(readReady());
    const observer=new MutationObserver(sync);
    observer.observe(document.body,{attributes:true,attributeFilter:['class']});
    window.addEventListener('mba:auth-state',sync);
    window.addEventListener('mba:profile-ready',sync);
    sync();
    return()=>{observer.disconnect();window.removeEventListener('mba:auth-state',sync);window.removeEventListener('mba:profile-ready',sync);};
  },[]);
  const [portfolioRevision,setPortfolioRevision] = useState(0);
  const [carteira,setCarteira] = useState(() => {
    const id = (window as Window & { MBA_API?: { getPortfolioId?: () => string } }).MBA_API?.getPortfolioId?.();
    return id === 'nubank_mba' || id === 'nubank' ? 'Nubank' : id === 'agibank_enter' ? 'Agibank Enter' : 'Agibank Regular';
  });
  const [tipo,setTipo] = useState<Tipo>('TODOS');
  const [escritorio,setEscritorio] = useState('');
  const [offices,setOffices] = useState<string[]>([]);
  const [officesError,setOfficesError] = useState('');
  const [officesRetry,setOfficesRetry] = useState(0);
  const [inicio,setInicio] = useState(() => { const now = new Date(); return [now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),'01'].join('-'); });
  const [fim,setFim] = useState(() => localISO(0));
  const analista = 'todos';
  const etapa:Etapa = 'validados';
  const [dados,setDados] = useState<Dados | null>(null);
  const [agingMensal,setAgingMensal] = useState<MonthlyAging | null>(null);
  const [analises,setAnalises] = useState<AnalysisResult | null>(null);
  const [posicaoBenner,setPosicaoBenner] = useState<MonthlyBennerPosition | null>(null);
  const [activeCard,setActiveCard] = useState<ClosingCard | null>(null);
  const [tipoRecorte,setTipoRecorte] = useState<Tipo|null>(null);
  const [consolidatedType,setConsolidatedType] = useState<Tipo|null>(null);
  const [motivosPendentes,setMotivosPendentes] = useState<number | null>(null);
  const [snapshotRevision,setSnapshotRevision] = useState(0);
  const [pending,setPending] = useState(false);
  const [error,setError] = useState('');
  const [blockErrors,setBlockErrors]=useState<Record<string,string>>({});
  const [blockKeys,setBlockKeys]=useState<Record<string,string>>({});
  const blockKeysRef=useRef(blockKeys);blockKeysRef.current=blockKeys;
  const refreshSequence = useRef(0);
  const activeRequest = useRef<{ key: string; sequence: number } | null>(null);
  // The page can remain mounted while the authenticated portfolio changes.
  // A stale disabled portfolio selector previously caused INVALID_FILTERS 400s.
  useEffect(() => {
    const syncPortfolio = () => {
      const id=(window as Window & {MBA_API?:{getPortfolioId?:()=>string}}).MBA_API?.getPortfolioId?.();
      const next=id==='nubank_mba'||id==='nubank'?'Nubank':id==='agibank_enter'?'Agibank Enter':'Agibank Regular';
      refreshSequence.current += 1;
      // A portfolio event can re-select the same portfolio. Re-fetch anyway
      // instead of clearing the KPIs with no state dependency to reload them.
      setPortfolioRevision(revision => revision + 1);
      setCarteira(next);
      setEscritorio('');
      setOffices([]);
      setDados(null);
      setAgingMensal(null);
      setAnalises(null);
      setPosicaoBenner(null);
      setActiveCard(null);
      setConsolidatedType(null);
      setMotivosPendentes(null);
      setError('');
    };
    window.addEventListener('mba:portfolio-changed',syncPortfolio);
    return () => window.removeEventListener('mba:portfolio-changed',syncPortfolio);
  },[]);
  useEffect(() => {
    if (!visible || !authReady) return;
    const controller = new AbortController();
    setOfficesError('');
    const scope=runtimeScope();
    void runtimeQueries.fetchQuery({
      queryKey:['runtime-v2',scope,'encerramentos-offices'],
      queryFn:({signal})=>analyticalRead(loadOffices,{signal,priority:0,isCurrent:()=>scope===runtimeScope()}),
      staleTime:60000,
    })
      .then(items => { if (!controller.signal.aborted) setOffices(items); })
      .catch(() => { if (!controller.signal.aborted) { setOffices([]); setOfficesError('Não foi possível consultar os escritórios.'); } });
    return () => controller.abort();
  }, [portfolioRevision, carteira, visible, officesRetry, authReady]);
  const isNubank = carteira === 'Nubank';
  const visibleTypes = isNubank ? TIPOS.filter(item => item.value !== 'DERROTA_VOLUNTARIA') : TIPOS;
  useEffect(() => { if (isNubank && tipo === 'DERROTA_VOLUNTARIA') setTipo('TODOS'); }, [isNubank, tipo]);
  const invalidRange = Boolean(inicio && fim && inicio > fim);
  const filterKey = [carteira,tipo,inicio,fim,escritorio,analista,etapa,portfolioRevision].join('|');
  const [loadedKey,setLoadedKey] = useState('');
  const filterKeyRef=useRef(filterKey);filterKeyRef.current=filterKey;
  const refresh = useCallback(async (force=false) => {
    if(!visibleRef.current || !authReady || invalidRange || activeRequest.current?.key===filterKey)return;
    const sequence=++refreshSequence.current;
    const scope=runtimeScope();
    const valid=()=>sequence===refreshSequence.current && scope===runtimeScope() && visibleRef.current && filterKeyRef.current===filterKey;
    activeRequest.current={key:filterKey,sequence};
    setPending(true);setError('');setBlockErrors({});
    // Each block renders only its matching key; a failed summary must not clear valid siblings.
    const run=<T,>(name:string,load:(signal:AbortSignal)=>Promise<T>,apply:(data:T)=>void)=>{
      const monthly=name==='aging'||name==='benner';
      return runtimeQueries.fetchQuery({
      queryKey:['runtime-v2',scope,'encerramentos',monthly?'monthly:'+carteira+':'+portfolioRevision:filterKey,name],
      queryFn:({signal})=>analyticalRead(load,{signal,priority:name==='resumo'?0:name==='analises'?1:2,isCurrent:()=>scope===runtimeScope()&&visibleRef.current&&(monthly||filterKeyRef.current===filterKey)}),staleTime:force?0:60000,
    }).then(value=>{if(valid()){apply(value);setBlockKeys(previous=>({...previous,[name]:filterKey}));}}).catch(cause=>{
      const message=cause instanceof Error?cause.message:String(cause);
      // Navigations, portfolio changes and TanStack Query cancellations are not read failures.
      if(!valid())return;
      if(valid())setBlockErrors(previous=>({...previous,[name]:message+(blockKeysRef.current[name]===filterKey?' Exibindo o último resultado deste filtro.':'')}));
    });};
    const standard=(carteira==='Agibank Regular'||carteira==='Agibank Enter')&&tipo==='TODOS'&&!escritorio&&
      analista==='todos'&&etapa==='validados'&&fim===localISO(0)&&inicio===fim.slice(0,7)+'-01';
    let bundled=false;
    const summary=()=>run('resumo',signal=>loadDashboard(carteira,tipo,inicio,fim,analista,etapa,signal,escritorio),painel=>{
      setDados(painel);setLoadedKey(filterKey);
      const snapshot=painel._closing_snapshot;
      if(standard&&snapshot){
        bundled=true;
        setAnalises(snapshot.analyses);
        setAgingMensal(snapshot.monthly_aging);
        if(snapshot.offices){setOffices(snapshot.offices);setOfficesError('');}
        setBlockKeys(previous=>({...previous,analises:filterKey,...(snapshot.monthly_aging?{aging:filterKey}:{})}));
      }
    });
    const detailFallback=()=>Promise.allSettled([
      run('analises',signal=>loadClosingAnalyses(inicio,fim,tipo,20,0,'','todos',signal,escritorio),setAnalises),
      ...(!escritorio && carteira==='Agibank Regular'?[run('aging',loadMonthlyAging,setAgingMensal)]:[]),
    ]);
    if(standard){
      await summary();
      if(valid()&&!bundled) await detailFallback();
    } else {
      await Promise.allSettled([summary(),detailFallback()]);
    }
    if(activeRequest.current?.sequence===sequence)activeRequest.current=null;
    if(valid())setPending(false);
  },[carteira,tipo,inicio,fim,escritorio,analista,etapa,invalidRange,filterKey,authReady]);

  useEffect(() => {
    if(visible && authReady)void refresh();
    const owner=runtimeScope();
    return()=>{
      // Release the lease synchronously: a new visible effect must not reuse a cancelled request.
      refreshSequence.current++;activeRequest.current=null;
      void runtimeQueries.cancelQueries({predicate:query=>query.queryKey[0]==='runtime-v2'&&query.queryKey[1]===owner&&query.queryKey[2]==='encerramentos'&&query.queryKey[3]===filterKey});
    };
  },[refresh,visible,filterKey,authReady]);
  useEffect(() => () => {
    // React StrictMode runs effect cleanup/setup twice. Clearing the request
    // lease allows the second setup to load rather than showing blank KPIs.
    refreshSequence.current += 1;
    activeRequest.current = null;
  },[]);

  // Recover after the V4 publisher's one-minute reconciliation cycle.
  useEffect(() => {
    const update = () => { if (visibleRef.current && !document.hidden) { void refresh(true); setSnapshotRevision(value => value + 1); } };
    const id = window.setInterval(update,65000);
    const visible = update;
    document.addEventListener('visibilitychange', visible);
    return () => {window.clearInterval(id);document.removeEventListener('visibilitychange',visible);};
  },[refresh]);
  useEffect(() => {
    let timeout: number | undefined;
    const schedule = () => {
      if (!visibleRef.current || document.hidden) return;
      window.clearTimeout(timeout);
      timeout = window.setTimeout(() => { void refresh(true); setSnapshotRevision(value => value + 1); },350);
    };
    const onRealtime = (event: Event) => {
      const module = (event as CustomEvent<{module?: string}>).detail?.module;
      if (module === 'encerramentos' || module === 'tarefas') schedule();
    };
    window.addEventListener('mba:realtime-invalidate', onRealtime);
    window.addEventListener('mba:closing-analysis-saved', schedule);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('mba:realtime-invalidate', onRealtime);
      window.removeEventListener('mba:closing-analysis-saved', schedule);
    };
  },[refresh]);
  const shown = loadedKey === filterKey ? dados : null;
  const analysts = blockKeys.analises===filterKey && analises ? analises.analistas : shown?.analistas ?? [];

  return <div className="closing-page-v2 closing-page-v3" role="region" aria-label="Encerramentos">
    {(Object.keys(blockErrors).length > 0 || Boolean(error)) &&
      <DashboardRecovery hasSnapshot={Boolean(shown)} retrying={pending} onRetry={()=>void refresh(true)}/>}
    {officesError && <DashboardRecovery hasSnapshot={offices.length>0} onRetry={()=>setOfficesRetry(value=>value+1)}/>} 
    <div className="base-geral-filters closing-filter-row closing-filter-row--standard" aria-label="Filtros de encerramentos">
      <div className="closing-date-range"><DateRangePicker start={inicio} end={fim} onChange={(start,end)=>{setInicio(start);setFim(end)}}/></div>
      <SelectMenu label="Escritório" className="base-geral-filter" value={escritorio}
        onChange={setEscritorio} searchable options={[{value:'',label:'Todos'},...offices.map(value=>({value,label:value}))]}/>
      <SelectMenu label="Tipo" className="base-geral-filter" value={tipo} onChange={value=>setTipo(value as Tipo)}
        options={visibleTypes}/>
    </div>
    {invalidRange && <p className="closing-error" role="alert">A data inicial não pode ser posterior à data final.</p>}
    {shown?._dashboard_stale && carteira!=='Agibank Enter' && !error && !Object.keys(blockErrors).length
      ? <p className="closing-stale-note" role="status">Indicadores históricos · revalidação em andamento.</p>
      : null}
    <Metrics dados={shown} agingMensal={blockKeys.aging===filterKey?agingMensal:null} analises={blockKeys.analises===filterKey?analises:null}
      posicaoBenner={blockKeys.benner===filterKey?posicaoBenner:null}
      motivosPendentes={escritorio?null:motivosPendentes} escritorio={escritorio} loading={pending && !shown} onOpen={kind=>{setTipoRecorte(null);setActiveCard(kind);}}/>
    <AgingPanel dados={shown} agingMensal={blockKeys.aging===filterKey?agingMensal:null} loading={pending && !shown}/>
    <div className="mba-ruler closing-secondary-grid">
      <CompositionPanel dados={shown} carteira={carteira} agingMensal={blockKeys.aging===filterKey?agingMensal:null}
        isNubank={isNubank} onOpenTipo={t=>{
          if(carteira==='Agibank Regular'&&blockKeys.aging===filterKey&&agingMensal?.classificacoes) {
            setConsolidatedType(t);setActiveCard(null);
          } else {setTipoRecorte(t);setActiveCard('aptidoes');}
        }}/>
      <AnalystsPanel analysts={analysts} unavailable={(!analises || blockKeys.analises!==filterKey) && !shown}/>
    </div>
    <TerritoryPanel dados={shown} etapa={etapa} analista={analista}/>
    {consolidatedType && blockKeys.aging===filterKey && agingMensal?.classificacoes &&
      <ConsolidatedClassificationDialog key={consolidatedType+filterKey} selectedType={consolidatedType}
        classification={agingMensal.classificacoes} onClose={()=>setConsolidatedType(null)}/>}
    {activeCard==='benner'
      ? <ClosingQueueDialog key={carteira+filterKey} carteira={carteira}
          posicao={loadedKey===filterKey?posicaoBenner:null}
          onClose={()=>setActiveCard(null)}
          onSent={()=>{void refresh(true);setSnapshotRevision(x=>x+1);}}/>
      : activeCard && <ClosingDetailsDialog key={activeCard+filterKey+(tipoRecorte||"")} kind={activeCard} inicio={inicio} fim={fim} tipo={tipo} tipoRecorte={tipoRecorte} escritorio={escritorio} onClose={()=>{setActiveCard(null);setTipoRecorte(null);}}/>}
  </div>;
}
