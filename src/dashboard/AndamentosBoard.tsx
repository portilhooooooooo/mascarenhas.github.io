import {BookOpen,FileCheck2,Gavel,Scale,type LucideIcon} from 'lucide-react';
import {type CardState,formatCount,metricAriaLabel} from './metricState';
import {MetricDots} from './dashboardFeedback';
import './encerramentos.css';
import './andamentos.css';

/**
 * Andamentos — "em que ponto do processo está a carteira?".
 *
 * Built on the same 4-column ruler, cards, panels and data palette as
 * Encerramentos (closing-page-v3 · mba-ruler · mba-panel · --mba-data-*), so
 * switching sub-modules keeps layout, colours and reading order:
 * filtros → cards (100px) → compactos (72px) → dois painéis.
 *
 * Every number comes from one CardState per indicator. Totals appear only when
 * all their parts are published (never an invented zero); a total with an
 * uncertified part is labelled with `partialLabel`.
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

const STAGES:{key:Stage;label:string;icon:LucideIcon}[]=[
  {key:'sentenca',label:'Sentença',icon:FileCheck2},
  {key:'recursal',label:'Recursal',icon:Scale},
  {key:'transito',label:'Trânsito em julgado',icon:Gavel},
];
// Same swatches as Encerramentos' kinds: procedente ≈ DERROTA, extinção ≈ EXTINCAO, improcedente ≈ VITORIA.
const OUTCOMES:{key:Outcome;label:(s:Stage)=>string}[]=[
  {key:'extincao',label:s=>s==='transito'?'Extinto':'Extinção'},
  {key:'improcedente',label:()=>'Improcedente'},
  {key:'procedente',label:()=>'Procedente'},
];
const PHASES=[
  {key:'conhecimento',label:'Fase de conhecimento',tone:0},
  {key:'sentenca',label:'Sentença',tone:1},
  {key:'recursal',label:'Recursal',tone:2},
  {key:'transito',label:'Trânsito em julgado',tone:3},
  {key:'cumprimento',label:'Cumprimento de sentença',tone:4},
] as const;

const cell=(stage:Stage,outcome:Outcome)=>`${stage}_${outcome}` as AndamentoKey;
const hasValue=(s:CardState):s is Extract<CardState,{value:number}>=>s.kind==='certified'||s.kind==='uncertified';
const percent=(value:number)=>value.toFixed(1).replace('.',',')+'%';

/** Sum of parts, only when every part carries a number. */
type Total={kind:'loading'|'none'}|{kind:'value';value:number;partial:boolean};
function sum(states:CardState[]):Total{
  if(states.some(s=>s.kind==='loading'))return {kind:'loading'};
  if(!states.length||!states.every(hasValue))return {kind:'none'};
  return {kind:'value',value:states.reduce((acc,s)=>acc+(s as {value:number}).value,0),partial:states.some(s=>s.kind==='uncertified')};
}
const asTotal=(s:CardState):Total=>s.kind==='loading'?{kind:'loading'}:hasValue(s)?{kind:'value',value:s.value,partial:s.kind==='uncertified'}:{kind:'none'};
const show=(t:Total)=>t.kind==='loading'?<MetricDots/>:t.kind==='value'?formatCount(t.value):'—';
const isPartial=(t:Total)=>t.kind==='value'&&t.partial;
function percentOf(s:CardState,t:Total){
  return hasValue(s)&&t.kind==='value'&&t.value>0?percent(s.value/t.value*100):'';
}

function Partial({on,label}:{on:boolean;label:string}){
  return on?<span className="mba-data-tag mba-data-tag--warn andamentos-tag">{label}</span>:null;
}

type Props={
  stateFor:(key:AndamentoKey)=>CardState;
  onOpen?:(key:AndamentoKey)=>void;
  canOpen?:(key:AndamentoKey,state:CardState)=>boolean;
  partialLabel?:string;
  phaseTotals?:Partial<Record<Stage,CardState>>;
  unknownPhase?:number;
};

export function AndamentosBoard({stateFor,onOpen,canOpen,partialLabel='não certificado',phaseTotals,unknownPhase}:Props){
  const openable=(key:AndamentoKey)=>{const s=stateFor(key);return Boolean(onOpen)&&hasValue(s)&&(canOpen?canOpen(key,s):true);};
  const stageStates=(stage:Stage)=>OUTCOMES.map(o=>stateFor(cell(stage,o.key)));
  const phase:Record<typeof PHASES[number]['key'],Total>={
    conhecimento:asTotal(stateFor('fase_conhecimento')),
    sentenca:phaseTotals?.sentenca?asTotal(phaseTotals.sentenca):sum(stageStates('sentenca')),
    recursal:phaseTotals?.recursal?asTotal(phaseTotals.recursal):sum(stageStates('recursal')),
    transito:phaseTotals?.transito?asTotal(phaseTotals.transito):sum(stageStates('transito')),
    cumprimento:asTotal(stateFor('cumprimento_sentenca')),
  };
  const all=Object.values(phase);
  const inPhases:Total=all.some(t=>t.kind==='loading')?{kind:'loading'}:all.every(t=>t.kind==='value')
    ?{kind:'value',value:all.reduce((acc,t)=>acc+(t as {value:number}).value,0),partial:all.some(isPartial)}:{kind:'none'};
  const totalText=(label:string,t:Total)=>label+': '+(t.kind==='loading'?'carregando':t.kind==='value'?formatCount(t.value)+(t.partial?', '+partialLabel:''):'valor não disponível');

  const mainCards:{label:string;icon:LucideIcon;total:Total;key?:AndamentoKey;aside?:string}[]=[
    {label:'Fase de conhecimento',icon:BookOpen,total:phase.conhecimento,key:'fase_conhecimento',aside:phase.conhecimento.kind==='value'?'sem sentença':undefined},
    ...STAGES.map(s=>{
      const procedente=percentOf(stageStates(s.key)[2],phase[s.key]);
      return {label:s.label,icon:s.icon,total:phase[s.key],aside:procedente?procedente+' procedente':undefined};
    }),
  ];
  const compact:{key:AndamentoKey;label:string;attention?:boolean}[]=[
    {key:'cumprimento_sentenca',label:'Cumprimento de sentença'},
    {key:'suspensao',label:'Suspensos',attention:true},
    {key:'pedido_bloqueio',label:'Pedido de bloqueio',attention:true},
  ];

  return <>
    <section className="mba-ruler andamentos-cards" aria-label="Processos por fase">
      {mainCards.map(card=>{
        const content=<>
          <div className="closing-kpi-top"><span>{card.label}</span><card.icon size={15} strokeWidth={1.7}/></div>
          <div className="closing-card-value"><strong>{show(card.total)}</strong>
            {card.aside&&<span className="closing-card-aside">{card.aside}</span>}
            <Partial on={isPartial(card.total)} label={partialLabel}/></div>
        </>;
        return card.key&&openable(card.key)
          ?<button key={card.label} type="button" className="closing-card mba-metric-card" data-state={stateFor(card.key).kind}
            aria-label={metricAriaLabel(card.label,stateFor(card.key))+' — abrir relação de processos'} onClick={()=>onOpen!(card.key!)}>{content}</button>
          :<div key={card.label} className="closing-card mba-metric-card" aria-label={totalText(card.label,card.total)}>{content}</div>;
      })}
      {compact.map(c=>{
        const s=stateFor(c.key);
        const t=asTotal(s);
        const attention=c.attention&&t.kind==='value'&&t.value>0;
        const content=<>
          <div className="closing-kpi-top"><span>{c.label}</span><Partial on={isPartial(t)} label={partialLabel}/></div>
          <div className="closing-card-value"><strong>{show(t)}</strong></div>
        </>;
        const cls='closing-card closing-card-compact mba-metric-card'+(attention?' is-attention':'');
        return openable(c.key)
          ?<button key={c.key} type="button" className={cls} data-state={s.kind}
            aria-label={metricAriaLabel(c.label,s)+' — abrir relação de processos'} onClick={()=>onOpen!(c.key)}>{content}</button>
          :<div key={c.key} className={cls} data-state={s.kind} aria-label={metricAriaLabel(c.label,s)}>{content}</div>;
      })}
      <div className="closing-card closing-card-compact mba-metric-card is-final" aria-label={totalText('Total nas fases',inPhases)}>
        <div className="closing-kpi-top"><span>Total nas fases</span><Partial on={isPartial(inPhases)} label={partialLabel}/></div>
        <div className="closing-card-value"><strong>{show(inPhases)}</strong></div>
      </div>
    </section>

    <div className="mba-ruler andamentos-panels">
      <section className="mba-panel mba-span-2 andamentos-outcomes" aria-label="Resultado por fase decisória">
        <header className="closing-card-head">
          <h2>Resultado por fase decisória</h2>
          <span className="andamentos-legend" aria-hidden="true">
            {OUTCOMES.map(o=><span key={o.key}><i className={'closing-swatch outcome-'+o.key}/>{o.key==='extincao'?'Extinção':o.label('sentenca')}</span>)}
          </span>
        </header>
        <div className="mba-panel-body andamentos-stages">
          {STAGES.map(stage=>{
            const states=stageStates(stage.key);
            const t=phase[stage.key];
            const known=sum(states);
            const unknown=t.kind==='value'&&known.kind==='value'?Math.max(0,t.value-known.value):0;
            return <article key={stage.key} className="andamentos-stage" aria-label={totalText(stage.label,t)}>
              <div className="andamentos-stage-head"><span>{stage.label}</span>
                <span className="andamentos-stage-total"><Partial on={isPartial(t)} label={partialLabel}/><strong>{show(t)}</strong></span></div>
              <div className="closing-stack" aria-hidden="true">
                {OUTCOMES.map((o,i)=>{const s=states[i];return hasValue(s)&&s.value>0?<i key={o.key} className={'outcome-'+o.key} style={{flexGrow:s.value}}/>:null;})}
              </div>
              <div className="andamentos-outcome-row">
                {OUTCOMES.map((o,i)=>{
                  const key=cell(stage.key,o.key);
                  const s=states[i];
                  const body=<>
                    <span className={'closing-swatch outcome-'+o.key} aria-hidden="true"/>
                    <span className="closing-aging-label">{o.label(stage.key)}</span>
                    <strong>{show(asTotal(s))}</strong><b>{percentOf(s,t)}</b>
                  </>;
                  const reasons='reasons' in s&&s.reasons.length?s.reasons.join(' '):undefined;
                  return openable(key)
                    ?<button key={key} type="button" className="closing-aging-item andamentos-outcome" data-state={s.kind} data-reasons={reasons}
                      aria-label={metricAriaLabel(ANDAMENTO_LABELS[key],s)+' — abrir relação de processos'} onClick={()=>onOpen!(key)}>{body}</button>
                    :<div key={key} className="closing-aging-item andamentos-outcome" data-state={s.kind} data-reasons={reasons}
                      aria-label={metricAriaLabel(ANDAMENTO_LABELS[key],s)}>{body}</div>;
                })}
              </div>
              {unknown>0&&<p className="andamentos-note">Mérito não identificado: {formatCount(unknown)}</p>}
            </article>;
          })}
        </div>
      </section>

      <section className="mba-panel mba-span-2 andamentos-phases" aria-label="Distribuição por fase">
        <header className="closing-card-head">
          <h2>Distribuição por fase</h2>
          {inPhases.kind==='value'&&<span className="closing-chip">{inPhases.partial?'Parcial':formatCount(inPhases.value)+' processos'}</span>}
        </header>
        {inPhases.kind==='value'&&inPhases.value>0?<>
          <div className="closing-stack closing-stack-lg" role="img" aria-label="Distribuição de processos por fase">
            {PHASES.map(p=>{const t=phase[p.key];return t.kind==='value'&&t.value>0?<i key={p.key} className={'phase-'+p.tone} style={{flexGrow:t.value}}/>:null;})}
          </div>
          <div className="closing-kind-list">
            {PHASES.map(p=>{const v=(phase[p.key] as {value:number}).value;return <div key={p.key} className="closing-kind andamentos-kind">
              <span className={'closing-swatch phase-'+p.tone} aria-hidden="true"/>
              <span className="closing-kind-name">{p.label}</span>
              <strong>{formatCount(v)}</strong><small>{percent(v/inPhases.value*100)}</small>
            </div>;})}
          </div>
          {typeof unknownPhase==='number'&&unknownPhase>0&&<p className="andamentos-note">Sem fase determinada: {formatCount(unknownPhase)}</p>}
          <p className="andamentos-note">Suspensões e pedidos de bloqueio coexistem com a fase do processo e não entram nesta soma.</p>
        </>:<p className="closing-nodata">{inPhases.kind==='loading'?'Carregando distribuição…':inPhases.kind==='value'?'Nenhum processo publicado nas fases.':'Distribuição disponível quando todas as fases forem publicadas.'}</p>}
      </section>
    </div>
  </>;
}
