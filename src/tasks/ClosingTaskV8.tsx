import { type FormEvent } from 'react';
import { useQaField } from './qaDraft';
import { TaskForm, TaskQuestion, TaskActionBar } from './TaskQuestion';
import './closingAnalysisFlow.css';

type Value = string | boolean | null | string[];
const fields = ['sentence_outcome','had_appeal','appeal_outcome','appeal_effect','merits_outcome','reform_scope','dmt','dmo','obf','legal_costs','attorney_fees','costs_status','fees_status','transit_confirmed','final_judgment_on','execution_requested','execution_status','obligation_satisfied','payment_required','payment_status','payment_receipt','payment_nature','classification','eligible','conclusion','reason'] as const;
type Field = typeof fields[number];
export type ClosingTaskDraft = Record<Field, Value> & {workflow_version:8};
type Props = {draftKey:string;busy:boolean;error:string|null;onSubmit:(draft:ClosingTaskDraft)=>void|Promise<void>;onSkip:()=>void|Promise<void>};
const merit = [['upheld','Procedente'],['partial','Parcialmente procedente'],['dismissed_on_merits','Improcedente'],['extinguished_without_merits','Extinção sem mérito'],['unknown','Inconclusivo'],['','Não identificado']];
const binary = [['true','Sim'],['false','Não'],['','Inconclusivo']];
const costs = [['pending','Pendente'],['paid','Pago'],['suspended','Suspenso'],['waived','Afastado'],['not_applicable','Sem pendência'],['','Inconclusivo']];
const satisfaction = [['full','Integral'],['partial','Parcial'],['none','Não'],['','Inconclusivo']];
const reasons = [['pagamento_pendente','Pagamento pendente'],['obrigacao_fazer_pendente','Obrigação de fazer pendente'],['prazo_pendente','Prazo pendente'],['bloqueio_pendente','Bloqueio pendente'],['recurso_pendente','Recurso pendente'],['acordo_pendente','Acordo pendente'],['ausencia_decisao_definitiva','Ausência de decisão definitiva'],['outra_pendencia','Outra pendência']];
export function ClosingTaskV8({draftKey,busy,error,onSubmit,onSkip}:Props) {
  const [answers,setAnswers]=useQaField<Partial<Record<Field,Value>>>(draftKey,'closing.v8.answers',{});
  const set=(field:Field,value:Value)=>setAnswers(prev=>({...prev,[field]:value}));
  const selected=(field:Field)=>Object.prototype.hasOwnProperty.call(answers,field);
  const val=(field:Field)=>answers[field]??null;
  const choice=(field:Field,label:string,options:string[][],bool=false)=><label className="closing-v8-field" key={field}><span>{label}</span><select disabled={busy} value={selected(field)?String(val(field)??''):'__unset'} onChange={e=>{const v=e.target.value;if(v==='__unset'){setAnswers(prev=>{const next={...prev};delete next[field];return next;});}else set(field,v===''?null:bool?v==='true':v);}}><option value="__unset" disabled>Selecionar</option>{options.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>;
  const yes=(field:Field,label:string)=>choice(field,label,binary,true);
  const multi=(field:Field,label:string,options:string[][])=><fieldset className="closing-v8-multi"><legend>{label}</legend>{options.map(([v,l])=><label key={v}><input type="checkbox" disabled={busy} checked={Array.isArray(val(field))&&(val(field) as string[]).includes(v)} onChange={e=>{const old=Array.isArray(val(field))?val(field) as string[]:[];const next=e.target.checked?[...old,v]:old.filter(x=>x!==v);set(field,next.length?next:null);}}/>{l}</label>)}</fieldset>;
  const required:Field[]=['sentence_outcome','had_appeal','merits_outcome','dmt','dmo','obf','legal_costs','attorney_fees','transit_confirmed','execution_requested','payment_required','classification','eligible'];
  if(val('had_appeal')===true) required.push('appeal_outcome','appeal_effect');
  if(val('legal_costs')===true) required.push('costs_status');
  if(val('attorney_fees')===true) required.push('fees_status');
  if(val('execution_requested')===true) required.push('execution_status','obligation_satisfied');
  if(val('payment_required')===true) required.push('payment_status','payment_receipt');
  if(val('eligible')===false) required.push('reason');
  const conclusion=String(val('conclusion')??'');
  const ready=required.every(selected)&&/^identificamos\b/i.test(conclusion.trim())&&conclusion.trim().length>12&&!(val('eligible')===true&&val('classification')==='indeterminado')&&(val('eligible')!==false||Boolean(val('reason')));
  const submit=(event:FormEvent)=>{event.preventDefault();if(!ready||busy)return;const result=Object.fromEntries(fields.map(k=>[k,val(k)])) as Record<Field,Value>;
    if(result.had_appeal!==true){result.appeal_outcome=null;result.appeal_effect=null;}
    if(result.appeal_effect!=='reformed')result.reform_scope=null;
    if(result.legal_costs!==true)result.costs_status=null;
    if(result.attorney_fees!==true)result.fees_status=null;
    if(result.transit_confirmed!==true)result.final_judgment_on=null;
    if(result.execution_requested!==true){result.execution_status=null;result.obligation_satisfied=null;}
    if(result.payment_required!==true){result.payment_status=null;result.payment_receipt=null;result.payment_nature=null;}
    if(result.eligible!==false)result.reason=null;
    void onSubmit({...result,workflow_version:8});
  };
  return <TaskForm className="task-renderer closing-v8" onSubmit={submit}>
    <TaskQuestion number="1" question="Sentença"><div className="closing-v8-grid">{choice('sentence_outcome','Resultado da sentença',merit)}</div></TaskQuestion>
    <TaskQuestion number="2" question="Acórdão"><div className="closing-v8-grid">{yes('had_appeal','Houve recurso?')}{val('had_appeal')===true&&<>{choice('appeal_outcome','Resultado do recurso',[['granted','Provido'],['partial','Parcialmente provido'],['denied','Desprovido'],['not_heard','Não conhecido'],['unknown','Inconclusivo'],['','Não identificado']])}{choice('appeal_effect','Efeito sobre a sentença',[['maintained','Mantida'],['reformed','Reformada'],['annulled','Anulada'],['unknown','Inconclusivo']])}</>}{choice('merits_outcome','Resultado vigente do mérito',merit)}</div>{val('had_appeal')===true&&val('appeal_effect')==='reformed'&&multi('reform_scope','Escopo da reforma',[['merits','Mérito'],['material_damages','DMT'],['moral_damages','DMO'],['specific_performance','OBF'],['award_amount','Valor'],['restitution_mode','Restituição'],['attorney_fees','Honorários'],['legal_costs','Custas'],['legal_aid','Justiça gratuita'],['interest_and_adjustment','Juros e correção'],['procedural','Processual'],['unknown','Inconclusivo']])}</TaskQuestion>
    <TaskQuestion number="3" question="Condenações e custas"><div className="closing-v8-grid">{yes('dmt','Danos materiais')}{yes('dmo','Danos morais')}{yes('obf','Obrigação de fazer')}{yes('legal_costs','Custas atribuídas ao banco')}{val('legal_costs')===true&&choice('costs_status','Situação das custas',costs)}{yes('attorney_fees','Honorários atribuídos ao banco')}{val('attorney_fees')===true&&choice('fees_status','Situação dos honorários',costs)}</div></TaskQuestion>
    <TaskQuestion number="4" question="Trânsito em julgado"><div className="closing-v8-grid">{yes('transit_confirmed','Trânsito confirmado?')}{val('transit_confirmed')===true&&<label className="closing-v8-field"><span>Data do trânsito (se conhecida)</span><input type="date" disabled={busy} value={String(val('final_judgment_on')??'')} onChange={e=>set('final_judgment_on',e.target.value||null)}/></label>}</div></TaskQuestion>
    <TaskQuestion number="5" question="Cumprimento de sentença"><div className="closing-v8-grid">{yes('execution_requested','Existe cumprimento?')}{val('execution_requested')===true&&<>{choice('execution_status','Situação',[['active','Em andamento'],['extinguished','Extinto'],['suspended','Suspenso'],['','Inconclusivo']])}{choice('obligation_satisfied','Satisfação da obrigação',satisfaction)}</>}</div></TaskQuestion>
    <TaskQuestion number="6" question="Pagamento"><div className="closing-v8-grid">{yes('payment_required','Existe obrigação de pagar?')}{val('payment_required')===true&&<>{choice('payment_status','Pagamento',satisfaction)}{yes('payment_receipt','Comprovante localizado?')}</>}</div>{val('payment_required')===true&&multi('payment_nature','Natureza do pagamento',[['condemnation','Condenação'],['agreement','Acordo'],['legal_costs','Custas'],['attorney_fees','Honorários'],['judicial_deposit','Depósito judicial']])}</TaskQuestion>
    <TaskQuestion number="7" question="Conclusão"><div className="closing-v8-grid">{choice('classification','Classificação',[['vitoria','Vitória (inclui extinção)'],['derrota','Derrota'],['derrota_voluntaria','Derrota Voluntária'],['acordo','Acordo'],['indeterminado','Indeterminado']])}{choice('eligible','Aptidão',[['true','Apto'],['false','Não apto'],['','Inconclusivo']],true)}{val('eligible')===false&&choice('reason','Motivo da inaptidão',reasons)}</div><label className="closing-v8-field"><span>Conclusão da análise</span><textarea disabled={busy} rows={4} maxLength={4000} placeholder="Identificamos..." value={conclusion} onChange={e=>set('conclusion',e.target.value)}/></label></TaskQuestion>
    {error&&<p role="alert">{error}</p>}
    <TaskActionBar busy={busy} ready={ready} onSkip={()=>void onSkip()}/>
  </TaskForm>;
}
