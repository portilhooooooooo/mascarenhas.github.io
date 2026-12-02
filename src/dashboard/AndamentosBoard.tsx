import {Archive,BookOpen,FileCheck2,Gavel,PauseCircle,Scale,ShieldAlert,type LucideIcon} from 'lucide-react';
import {type CardState,formatCount,metricAriaLabel} from './metricState';
import {MetricDots} from './dashboardFeedback';
import './encerramentos.css';
import './andamentos.css';

/**
 * Andamentos — "em que ponto do processo está a carteira?".
 *
 * Same shell, tokens and surfaces as Encerramentos (closing-*), so switching
 * between the two sub-modules keeps layout, colours and reading order:
 * filtros → KPIs → painel principal → grade secundária.
 *
 * Every number comes from one CardState per indicator. Totals are only shown
 * when all their parts are published (never an invented zero); a total with an
 * uncertified part is labelled "parcial".
 */
export type AndamentoKey=
  |'fase_conhecimento'
  |'sentenca_extincao'|'sentenca_improcedente'|'sentenca_procedente'
  |'recursal_extincao'|'recursal_improcedente'|'recursal_procedente'
  |'transito_extincao'|'transito_improcedente'|'transito_procedente'
  |'suspensao'|'pedido_bloqueio'|'cumprimento_sentenca';

type Outcome='extincao'|'improcedente'|'procedente';
type Stage='sentenca'|'recursal'|'transito';

/** Canonical labels. Trânsito em julgado never stands alone nor as vitória/derrota. */
export const ANDAMENTO_LABELS:Record<AndamentoKey,string>={
  fase_conhecimento:'Fase de conhecimento',
  sentenca_extincao:'Sentença - Extinção',
  sentenca_improcedente:'Sentença - Improcedente',
  sentenca_procedente:'Sentença - Procedente',
  recursal_extincao:'Recursal - Extinção',
  recursal_improcedente:'Recursal - Improcedente',
  recursal_procedente:'Recursal - Procedente',
  transito_extincao:'Trânsito - Extinto',
  transito_improcedente:'Trânsito - Improcedente',
  transito_procedente:'Trânsito - Procedente',
  suspensao:'Suspensos',
  pedido_bloqueio:'Pedido de bloqueio',
  cumprimento_sentenca:'Cumprimento de Sentença',
};

const STAGES:{key:Stage;label:string;icon:LucideIcon;hint:string}[]=[
  {key:'sentenca',label:'Sentença',icon:FileCheck2,hint:'Resultado da sentença'},
  {key:'recursal',label:'Recursal',icon:Scale,hint:'Resultado do acórdão'},
  {key:'transito',label:'Trânsito em julgado',icon:Gavel,hint:'Resultado da decisão definitiva'},
];
// Shared with Encerramentos' composition palette: procedente reads like "derrota",
// improcedente like "vitória" and extinção like "extinção".
const OUTCOMES:{key:Outcome;label:(s:Stage)=>string;color:string}[]=[
  {key:'extincao',label:s=>s==='transito'?'Extinto':'Extinção',color:'#c6b49f'},
  {key:'improcedente',label:()=>'Improcedente',color:'#e8b894'},
  {key:'procedente',label:()=>'Procedente',color:'#d08960'},
];
const PHASES:{key:'conhecimento'|Stage|'cumprimento';label:string;color:string}[]=[
  {key:'conhecimento',label:'Fase de conhecimento',color:'#a64f34'},
  {key:'sentenca',label:'Sentença',color:'#d08960'},
  {key:'recursal',label:'Recursal',color:'#e8b894'},
  {key:'transito',label:'Trânsito em julgado',color:'#c6b49f'},
  {key:'cumprimento',label:'Cumprimento de sentença',color:'#eddcc9'},
];

const cell=(stage:Stage,outcome:Outcome)=>`${stage}_${outcome}` as AndamentoKey;
const hasValue=(s:CardState):s is Extract<CardState,{value:number}>=>s.kind==='certified'||s.kind==='uncertified';
const percent=(value:number)=>value.toFixed(1).replace('.',',')+'%';

/** Sum of parts, only when every part carries a number. */
type Total={kind:'loading'|'none'}|{kind:'value';value:number;partial:boolean};
function total(states:CardState[]):Total{
  if(states.some(s=>s.kind==='loading'))return {kind:'loading'};
  if(!states.length||!states.every(hasValue))return {kind:'none'};
  return {kind:'value',value:states.reduce((acc,s)=>acc+(s as {value:number}).value,0),partial:states.some(s=>s.kind==='uncertified')};
}
const totalText=(t:Total)=>t.kind==='value'?formatCount(t.value):'—';

function Value({state}:{state:CardState}){
  if(state.kind==='loading')return <MetricDots/>;
  return <>{hasValue(state)?formatCount(state.value):'—'}</>;
}
/** Only the honest, non-error tags. Request failures are reported once, by the page. */
function StateTag({state,partialLabel}:{state:CardState|Total;partialLabel:string}){
  if(state.kind==='uncertified'||(state.kind==='value'&&state.partial))
    return <span className="mba-data-tag mba-data-tag--warn andamentos-tag">{partialLabel}</span>;
  if(state.kind==='forbidden')return <span className="mba-data-tag mba-data-tag--auth andamentos-tag">sem acesso</span>;
  return null;
}

type Props={
  stateFor:(key:AndamentoKey)=>CardState;
  onOpen?:(key:AndamentoKey)=>void;
  canOpen?:(key:AndamentoKey,state:CardState)=>boolean;
  partialLabel?:string;
};

export function AndamentosBoard({stateFor,onOpen,canOpen,partialLabel='não certificado'}:Props){
  const st=(key:AndamentoKey)=>stateFor(key);
  const openable=(key:AndamentoKey)=>{const s=st(key);return Boolean(onOpen)&&hasValue(s)&&(canOpen?canOpen(key,s):true);};
  const stageTotal=(stage:Stage)=>total(OUTCOMES.map(o=>st(cell(stage,o.key))));

  const kpis:{label:string;icon:LucideIcon;key?:AndamentoKey;total?:Total;hint:string}[]=[
    {label:'Fase de conhecimento',icon:BookOpen,key:'fase_conhecimento',hint:'Processos ainda sem sentença'},
    {label:'Sentença',icon:FileCheck2,total:stageTotal('sentenca'),hint:'Extinção, improcedente e procedente'},
    {label:'Recursal',icon:Scale,total:stageTotal('recursal'),hint:'Extinção, improcedente e procedente'},
    {label:'Trânsito em julgado',icon:Gavel,total:stageTotal('transito'),hint:'Extinto, improcedente e procedente'},
    {label:'Cumprimento de sentença',icon:Gavel,key:'cumprimento_sentenca',hint:'Execução em curso'},
  ];

  const phaseStates:Record<string,Total|CardState>={
    conhecimento:st('fase_conhecimento'),sentenca:stageTotal('sentenca'),recursal:stageTotal('recursal'),
    transito:stageTotal('transito'),cumprimento:st('cumprimento_sentenca'),
  };
  const phaseValue=(s:Total|CardState)=>s.kind==='value'?s.value:hasValue(s as CardState)?(s as {value:number}).value:null;
  const phaseRows=PHASES.map(p=>({...p,qty:phaseValue(phaseStates[p.key])}));
  const phasesComplete=phaseRows.every(r=>r.qty!==null);
  const phasesPartial=Object.values(phaseStates).some(s=>s.kind==='uncertified'||(s.kind==='value'&&s.partial));
  const phasesLoading=Object.values(phaseStates).some(s=>s.kind==='loading');
  const phaseSum=phaseRows.reduce((acc,r)=>acc+(r.qty??0),0);

  const attention:{key:AndamentoKey;icon:LucideIcon;hint:string}[]=[
    {key:'suspensao',icon:PauseCircle,hint:'Processos com andamento suspenso'},
    {key:'pedido_bloqueio',icon:ShieldAlert,hint:'Pedidos de bloqueio de valores registrados'},
  ];
  const attentionMax=Math.max(1,...attention.map(a=>{const s=st(a.key);return hasValue(s)?s.value:0;}));

  return <>
    <section className="closing-kpis closing-kpis-main andamentos-kpis" aria-label="Processos por fase">
      {kpis.map(k=>{
        const state=k.key?st(k.key):null;
        const t=k.total;
        const label=state?metricAriaLabel(k.label,state)
          :k.label+': '+(t?.kind==='loading'?'carregando':t?.kind==='value'?totalText(t)+(t.partial?', '+partialLabel:''):'valor não disponível');
        const open=k.key&&openable(k.key)?()=>onOpen!(k.key!):undefined;
        const body=<>
          <div className="closing-kpi-top"><span>{k.label}</span><k.icon size={15} strokeWidth={1.7}/></div>
          <strong>{state?<Value state={state}/>:t?.kind==='loading'?<MetricDots/>:totalText(t!)}</strong>
          <small className="andamentos-kpi-foot"><span>{k.hint}</span><StateTag state={state??t!} partialLabel={partialLabel}/></small>
        </>;
        return open
          ?<button key={k.label} type="button" className="closing-kpi closing-kpi-button mba-metric-card" data-state={state?.kind}
            aria-label={label+' — abrir relação de processos'} onClick={open}>{body}</button>
          :<article key={k.label} className="closing-kpi mba-metric-card andamentos-kpi-static" data-state={state?.kind??t?.kind} aria-label={label}>{body}</article>;
      })}
    </section>

    <section className="closing-surface andamentos-outcomes" aria-label="Resultado por fase decisória">
      <header className="closing-card-head andamentos-outcomes-head">
        <h2>Resultado por fase decisória</h2>
        <div className="andamentos-legend" aria-hidden="true">
          {OUTCOMES.map(o=><span key={o.key}><i style={{background:o.color}}/>{o.key==='extincao'?'Extinção / Extinto':o.label('sentenca')}</span>)}
        </div>
      </header>
      <div className="andamentos-stage-grid">
        {STAGES.map(stage=>{
          const t=stageTotal(stage.key);
          const denominators=OUTCOMES.map(o=>st(cell(stage.key,o.key)));
          const known=denominators.filter(hasValue).reduce((acc,s)=>acc+s.value,0);
          return <article className="andamentos-stage" key={stage.key} aria-label={stage.label}>
            <div className="andamentos-stage-head">
              <div><strong>{stage.label}</strong><small>{stage.hint}</small></div>
              <stage.icon size={15} strokeWidth={1.7}/>
            </div>
            <div className="andamentos-stage-total">
              <strong>{t.kind==='loading'?<MetricDots/>:totalText(t)}</strong><span>processos</span>
              <StateTag state={t} partialLabel={partialLabel}/>
            </div>
            <div className="andamentos-stage-bar" aria-hidden="true">
              {OUTCOMES.map((o,i)=>{const s=denominators[i];return hasValue(s)&&known>0&&s.value>0
                ?<i key={o.key} style={{width:s.value/known*100+'%',background:o.color}}/>:null;})}
            </div>
            <ul className="andamentos-stage-rows">
              {OUTCOMES.map((o,i)=>{
                const key=cell(stage.key,o.key);
                const s=denominators[i];
                const name=ANDAMENTO_LABELS[key];
                const share=hasValue(s)&&known>0?percent(s.value/known*100):'';
                const content=<>
                  <i style={{background:o.color}}/>
                  <span className="andamentos-row-name">{o.label(stage.key)}</span>
                  <strong><Value state={s}/></strong>
                  <small>{share}</small>
                </>;
                return <li key={key} data-state={s.kind} data-reasons={'reasons' in s&&s.reasons.length?s.reasons.join(' '):undefined}>
                  {openable(key)
                    ?<button type="button" className="andamentos-row" aria-label={metricAriaLabel(name,s)+' — abrir relação de processos'} onClick={()=>onOpen!(key)}>{content}</button>
                    :<div className={'andamentos-row'+(s.kind==='uncertified'?' andamentos-row--partial':'')} aria-label={metricAriaLabel(name,s)}>{content}</div>}
                </li>;
              })}
            </ul>
          </article>;
        })}
      </div>
    </section>

    <div className="closing-secondary-grid andamentos-secondary">
      <section className="closing-surface closing-composition" aria-label="Distribuição por fase">
        <header className="closing-card-head"><h2>Distribuição por fase</h2>
          {phasesPartial&&phasesComplete&&<span className="mba-data-tag mba-data-tag--warn">{partialLabel}</span>}</header>
        {phasesComplete&&phaseSum>0?<PhaseDonut rows={phaseRows.map(r=>({...r,qty:r.qty!}))} total={phaseSum}/>
          :<p className="closing-nodata">{phasesLoading?'Carregando distribuição…':phasesComplete?'Nenhum processo publicado nas fases.':'Distribuição disponível quando todas as fases forem publicadas.'}</p>}
      </section>
      <section className="closing-surface andamentos-attention" aria-label="Situações de atenção">
        <header className="closing-card-head"><h2>Situações de atenção</h2></header>
        <div className="closing-staff">
          {attention.map(a=>{
            const s=st(a.key);
            const name=ANDAMENTO_LABELS[a.key];
            const row=<>
              <span className="closing-avatar"><a.icon size={14} strokeWidth={1.8}/></span>
              <div className="closing-staff-name"><strong>{name}</strong><small>{a.hint}</small></div>
              <div className="closing-rail"><i style={{width:hasValue(s)?s.value/attentionMax*100+'%':'0%'}}/></div>
              <b><Value state={s}/></b>
            </>;
            return openable(a.key)
              ?<button type="button" key={a.key} className="closing-staff-row andamentos-attention-row" data-state={s.kind}
                aria-label={metricAriaLabel(name,s)+' — abrir relação de processos'} onClick={()=>onOpen!(a.key)}>{row}</button>
              :<div key={a.key} className="closing-staff-row andamentos-attention-row" data-state={s.kind} aria-label={metricAriaLabel(name,s)}>{row}</div>;
          })}
        </div>
        <p className="andamentos-attention-note">Suspensões e pedidos de bloqueio coexistem com a fase do processo e não entram na distribuição.</p>
      </section>
    </div>
  </>;
}

function PhaseDonut({rows,total}:{rows:{key:string;label:string;color:string;qty:number}[];total:number}){
  const circumference=2*Math.PI*53;
  let cursor=0;
  const segments=rows.filter(r=>r.qty>0).map(r=>{
    const length=r.qty/total*circumference;
    const seg={...r,length,offset:-cursor};
    cursor+=length;
    return seg;
  });
  return <div className="closing-composition-donut">
    <div className="closing-donut-wrap">
      <svg className="closing-donut" viewBox="0 0 146 146" role="img" aria-label="Distribuição de processos por fase">
        <circle cx="73" cy="73" r="53" fill="none" stroke="#edf0f3" strokeWidth="18"/>
        {segments.map(seg=><circle key={seg.key} cx="73" cy="73" r="53" fill="none" stroke={seg.color} strokeWidth="18"
          strokeDasharray={seg.length+' '+(circumference-seg.length)} strokeDashoffset={seg.offset} transform="rotate(-90 73 73)"
          className="andamentos-donut-slice"><title>{seg.label}: {formatCount(seg.qty)} ({percent(seg.qty/total*100)})</title></circle>)}
      </svg>
      <div className="closing-donut-center"><strong>{formatCount(total)}</strong><span>Processos</span></div>
    </div>
    <div className="closing-donut-legend">
      {rows.map(r=><div key={r.key} className="closing-donut-legend-item andamentos-legend-item">
        <i style={{background:r.color}}/><span className="closing-donut-name">{r.label}</span>
        <strong>{formatCount(r.qty)}</strong><small>{percent(r.qty/total*100)}</small>
      </div>)}
    </div>
  </div>;
}
