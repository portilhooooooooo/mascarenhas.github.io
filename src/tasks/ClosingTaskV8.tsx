import { useEffect, useState, type FormEvent } from 'react';
import { useQaField } from './qaDraft';
import { TaskForm, TaskQuestion, TaskActionBar, OptionGroup } from './TaskQuestion';
import './closingAnalysisFlow.css';

type Value = string | boolean | null | string[];
const fields = ['sentence_outcome','had_appeal','appeal_outcome','appeal_effect','merits_outcome','reform_scope','dmt','dmo','obf','legal_costs','attorney_fees','costs_status','fees_status','transit_confirmed','final_judgment_on','execution_requested','execution_status','obligation_satisfied','payment_required','payment_status','payment_receipt','payment_nature','classification','eligible','conclusion','reason'] as const;
type Field = typeof fields[number];
export type ClosingTaskDraft = Record<Field, Value> & {workflow_version:8;classification_agreed?:boolean;classification_disagreement_reason?:string|null};
type Preview = {classification:string;classification_label:string;decision:string;conclusion:string;suggested_reopen_at:string|null};
type Props = {onPreview:(draft:ClosingTaskDraft)=>Promise<Preview>;draftKey:string;busy:boolean;error:string|null;onSubmit:(draft:ClosingTaskDraft)=>void|Promise<void>;onSkip:()=>void|Promise<void>};
const merit = [['upheld','Procedente'],['partial','Parcialmente procedente'],['dismissed_on_merits','Improcedente'],['extinguished_without_merits','Extinção sem mérito'],['unknown','Inconclusivo'],['','Não identificado']];
const binary = [['true','Sim'],['false','Não'],['','Inconclusivo']];
const costs = [['pending','Pendente'],['paid','Pago'],['suspended','Suspenso'],['waived','Afastado'],['not_applicable','Sem pendência'],['','Inconclusivo']];
const satisfaction = [['full','Integral'],['partial','Parcial'],['none','Não'],['','Inconclusivo']];
const reasons = [['pagamento_pendente','Pagamento pendente'],['obrigacao_fazer_pendente','Obrigação de fazer pendente'],['prazo_pendente','Prazo pendente'],['bloqueio_pendente','Bloqueio pendente'],['recurso_pendente','Recurso pendente'],['acordo_pendente','Acordo pendente'],['ausencia_decisao_definitiva','Ausência de decisão definitiva'],['outra_pendencia','Outra pendência']];
export function ClosingTaskV8({draftKey,busy,error,onSubmit,onSkip,onPreview}:Props) {
  const [answers,setAnswers]=useQaField<Partial<Record<Field,Value>>>(draftKey,'closing.v8.answers',{});
  const set=(field:Field,value:Value)=>setAnswers(prev=>{
    const next={...prev,[field]:value};
    if(prev[field]!==value&&['sentence_outcome','had_appeal','appeal_outcome','appeal_effect','reform_scope'].includes(field)){
      delete next.merits_outcome;
      if(field==='had_appeal'){delete next.appeal_outcome;delete next.appeal_effect;delete next.reform_scope;}
      if(field==='appeal_outcome'){delete next.appeal_effect;delete next.reform_scope;}
      if(field==='appeal_effect')delete next.reform_scope;
    }
    return next;
  });
  const selected=(field:Field)=>Object.prototype.hasOwnProperty.call(answers,field);
  const val=(field:Field)=>answers[field]??null;
  const stages=['Sentença','Acórdão','Condenações e custas','Trânsito em julgado','Cumprimento','Pagamento','Conclusão'] as const;
  type Stage = typeof stages[number];
  const UNKNOWN='__unknown';
  let number=0;
  const choice=(stage:Stage,field:Field,question:string,options:string[][],bool=false)=>
    <TaskQuestion key={field} number={String(++number)} stage={stage} question={question}>
      <OptionGroup name={field} disabled={busy}
        value={selected(field)?(val(field)===null?UNKNOWN:String(val(field))):null}
        options={options.map(([value,label])=>({value:value||UNKNOWN,label}))}
        onChange={value=>set(field,value===UNKNOWN?null:bool?value==='true':value)}/>
    </TaskQuestion>;
  const yes=(stage:Stage,field:Field,question:string)=>choice(stage,field,question,binary,true);
  const multi=(stage:Stage,field:Field,question:string,options:string[][])=>{
    const values=Array.isArray(val(field))?val(field) as string[]:[];
    const items=[...options,[UNKNOWN,'Não identificado / não se aplica']];
    return <TaskQuestion key={field} number={String(++number)} stage={stage} question={question}>
      <div className="closing-v8-multi task-option-grid" data-qa-answered={selected(field)&&((values.length>0)||val(field)===null)}>
        {items.map(([value,label],index)=><label key={value} className="task-option-card">
          <input type="checkbox" disabled={busy}
            checked={value===UNKNOWN?selected(field)&&val(field)===null:values.includes(value)}
            onChange={e=>{
              if(value===UNKNOWN){if(e.target.checked)set(field,null);else setAnswers(prev=>{const next={...prev};delete next[field];return next;});return;}
              const next=e.target.checked?[...values,value]:values.filter(x=>x!==value);
              if(next.length)set(field,next);else setAnswers(prev=>{const copy={...prev};delete copy[field];return copy;});
            }}/>
          <span>{index<9&&<kbd className="qa-option-key" aria-hidden="true">{index+1}</kbd>}<strong>{label}</strong></span>
        </label>)}
      </div>
    </TaskQuestion>;
  };
  // Derive only from answers given by the analyst, never from classifier data.
  const appealChoice=val('appeal_outcome');
  const officialChange=appealChoice==='denied_official_change'||appealChoice==='not_heard_official_change';
  const appealOutcome=officialChange?String(appealChoice).replace('_official_change',''):appealChoice;
  const noChangeAppeal=val('had_appeal')===true&&!officialChange&&(appealOutcome==='denied'||appealOutcome==='not_heard');
  const effect=noChangeAppeal?'maintained':val('appeal_effect');
  const scopes=val('reform_scope');
  const ancillary=['award_amount','restitution_mode','attorney_fees','legal_costs','legal_aid','interest_and_adjustment'];
  const accessoryOnly=effect==='reformed'&&Array.isArray(scopes)&&scopes.length>0&&scopes.every(x=>ancillary.includes(x));
  const askMerit=val('had_appeal')===true&&effect==='reformed'&&selected('reform_scope')&&!accessoryOnly;
  const finalMerit=val('had_appeal')===false||(val('had_appeal')===true&&(effect==='maintained'||accessoryOnly))
    ?val('sentence_outcome'):askMerit?val('merits_outcome'):null;
  const favorable=finalMerit==='dismissed_on_merits'||finalMerit==='extinguished_without_merits';
  const irrelevant:Field[]=['dmt','dmo','obf','legal_costs','attorney_fees','costs_status','fees_status','execution_requested','execution_status','obligation_satisfied','payment_required','payment_status','payment_receipt','payment_nature'];
  const required:Field[]=['sentence_outcome','had_appeal','transit_confirmed'];
  if(val('had_appeal')===true){
    required.push('appeal_outcome');
    if(!noChangeAppeal)required.push('appeal_effect');
    if(effect==='reformed')required.push('reform_scope');
    if(askMerit)required.push('merits_outcome');
  }
  if(val('transit_confirmed')===true&&!favorable)required.push('final_judgment_on');
  if(!favorable){
    required.push('dmt','dmo','obf','legal_costs','attorney_fees','execution_requested','payment_required');
    if(val('legal_costs')===true)required.push('costs_status');
    if(val('attorney_fees')===true)required.push('fees_status');
    if(val('execution_requested')===true)required.push('execution_status','obligation_satisfied');
    if(val('payment_required')===true)required.push('payment_status','payment_receipt','payment_nature');
  }
  const factsReady=required.every(selected);
  const buildPayload=()=>{const result=Object.fromEntries(fields.map(k=>[k,val(k)])) as Record<Field,Value>;
    result.merits_outcome=finalMerit;
    result.appeal_outcome=appealOutcome;
    result.appeal_effect=effect;
    if(result.had_appeal!==true){result.appeal_outcome=null;result.appeal_effect=null;}
    if(result.appeal_effect!=='reformed')result.reform_scope=null;
    if(result.legal_costs!==true)result.costs_status=null;
    if(result.attorney_fees!==true)result.fees_status=null;
    if(result.transit_confirmed!==true)result.final_judgment_on=null;
    if(result.execution_requested!==true){result.execution_status=null;result.obligation_satisfied=null;}
    if(result.payment_required!==true){result.payment_status=null;result.payment_receipt=null;result.payment_nature=null;}
    if(favorable)irrelevant.forEach(field=>{result[field]=null;});
    if(favorable)result.final_judgment_on=null;
    result.classification=null;result.eligible=null;result.reason=null;result.conclusion=null;
    return {...result,workflow_version:8 as const};
  };
  const signature=factsReady?JSON.stringify(buildPayload()):'';
  const [preview,setPreview]=useState<{signature:string;data:Preview}|null>(null);
  const [previewError,setPreviewError]=useState('');
  const [retry,setRetry]=useState(0);
  const [review,setReview]=useState<{signature:string;agreed:boolean;reason:string}|null>(null);
  const computed=preview?.signature===signature?preview.data:null;
  const confirmation=review?.signature===signature?review:null;
  useEffect(()=>{
    let active=true;
    setPreviewError('');
    if(!signature)return;
    onPreview(JSON.parse(signature)).then(data=>{if(active)setPreview({signature,data});})
      .catch((cause:any)=>{if(active)setPreviewError(cause?.message||'Não foi possível calcular o resultado.');});
    return()=>{active=false;};
  },[signature,onPreview,retry]);
  const ready=Boolean(computed&&confirmation&&(confirmation.agreed||confirmation.reason.trim().length>=6));
  const submit=(event:FormEvent)=>{event.preventDefault();if(!ready||busy||!confirmation)return;
    void onSubmit({...buildPayload(),classification_agreed:confirmation.agreed,classification_disagreement_reason:confirmation.agreed?null:confirmation.reason.trim()});
  };
  return <TaskForm className="closing-flow closing-v8" progressive draftKey={draftKey} stages={stages} dynamicStages onSubmit={submit}>
    {choice('Sentença','sentence_outcome','Qual foi o resultado da sentença?',merit)}
    {yes('Acórdão','had_appeal','Houve interposição de recurso?')}
    {val('had_appeal')===true&&choice('Acórdão','appeal_outcome','Qual foi o resultado do recurso?',[['granted','Provido'],['partial','Parcialmente provido'],['denied','Desprovido'],['not_heard','Não conhecido'],['denied_official_change','Desprovido, com alteração expressa de ofício'],['not_heard_official_change','Não conhecido, com alteração expressa de ofício'],['unknown','Inconclusivo'],['','Não identificado']])}
    {val('had_appeal')===true&&selected('appeal_outcome')&&!noChangeAppeal&&choice('Acórdão','appeal_effect','Qual foi o efeito do acórdão sobre a sentença?',[['maintained','Mantida'],['reformed','Reformada'],['annulled','Anulada'],['unknown','Inconclusivo']])}
    {val('had_appeal')===true&&effect==='reformed'&&multi('Acórdão','reform_scope','Quais pontos foram reformados?',[['merits','Mérito'],['material_damages','DMT'],['moral_damages','DMO'],['specific_performance','OBF'],['award_amount','Valor'],['restitution_mode','Restituição'],['attorney_fees','Honorários'],['legal_costs','Custas'],['legal_aid','Justiça gratuita'],['interest_and_adjustment','Juros e correção'],['procedural','Processual'],['unknown','Inconclusivo']])}
    {askMerit&&choice('Acórdão','merits_outcome','Qual foi o novo resultado do mérito após a reforma?',merit)}
    {!favorable&&yes('Condenações e custas','dmt','Há condenação vigente em danos materiais (DMT)?')}
    {!favorable&&yes('Condenações e custas','dmo','Há condenação vigente em danos morais (DMO)?')}
    {!favorable&&yes('Condenações e custas','obf','Há obrigação de fazer vigente (OBF)?')}
    {!favorable&&yes('Condenações e custas','legal_costs','Há custas processuais atribuídas ao banco?')}
    {!favorable&&val('legal_costs')===true&&choice('Condenações e custas','costs_status','Qual é a situação das custas?',costs)}
    {!favorable&&yes('Condenações e custas','attorney_fees','Há honorários sucumbenciais atribuídos ao banco?')}
    {!favorable&&val('attorney_fees')===true&&choice('Condenações e custas','fees_status','Qual é a situação dos honorários?',costs)}
    {yes('Trânsito em julgado','transit_confirmed','O trânsito em julgado foi confirmado?')}
    {val('transit_confirmed')===true&&!favorable&&<TaskQuestion key="final_judgment_on" number={String(++number)} stage="Trânsito em julgado" question="Qual é a data do trânsito em julgado?">
      <div className="closing-v8-date" data-qa-answered={selected('final_judgment_on')}>
        <label className="closing-date-answer"><span>Data</span><input type="date" disabled={busy} value={String(val('final_judgment_on')??'')} onChange={e=>{if(e.target.value)set('final_judgment_on',e.target.value);else setAnswers(prev=>{const next={...prev};delete next.final_judgment_on;return next;});}}/></label>
        <OptionGroup name="transit_date_unknown" disabled={busy} value={selected('final_judgment_on')&&val('final_judgment_on')===null?UNKNOWN:null} onChange={()=>set('final_judgment_on',null)} options={[{value:UNKNOWN,label:'Data não localizada'}]}/>
      </div>
    </TaskQuestion>}
    {!favorable&&yes('Cumprimento','execution_requested','Existe cumprimento de sentença?')}
    {!favorable&&val('execution_requested')===true&&choice('Cumprimento','execution_status','Qual é a situação do cumprimento?',[['active','Em andamento'],['extinguished','Extinto'],['suspended','Suspenso'],['','Inconclusivo']])}
    {!favorable&&val('execution_requested')===true&&choice('Cumprimento','obligation_satisfied','A obrigação foi satisfeita?',satisfaction)}
    {!favorable&&yes('Pagamento','payment_required','Existe obrigação de pagar?')}
    {!favorable&&val('payment_required')===true&&choice('Pagamento','payment_status','Houve pagamento?',satisfaction)}
    {!favorable&&val('payment_required')===true&&yes('Pagamento','payment_receipt','Existe comprovante localizado?')}
    {!favorable&&val('payment_required')===true&&multi('Pagamento','payment_nature','Qual é a natureza do pagamento?',[['condemnation','Condenação'],['agreement','Acordo'],['legal_costs','Custas'],['attorney_fees','Honorários'],['judicial_deposit','Depósito judicial']])}
    <TaskQuestion key="computed_conclusion" number={String(++number)} stage="Conclusão" question={computed?computed.conclusion+' Você concorda com essa informação?':'Resultado da análise'}>
      {computed?<><OptionGroup name="closing-confirmation" disabled={busy} value={confirmation?String(confirmation.agreed):null} options={[{value:'true',label:'Sim, concordo'},{value:'false',label:'Não, discordo'}]} onChange={value=>setReview({signature,agreed:value==='true',reason:''})}/>
        {confirmation?.agreed===false&&<label className="closing-disagreement-field"><span>Justifique a divergência</span><textarea disabled={busy} rows={4} maxLength={2000} value={confirmation.reason} onChange={e=>setReview({...confirmation,reason:e.target.value})}/></label>}
        {computed.suggested_reopen_at&&<p className="closing-inline-note">Se confirmado, reagendamento para: {computed.suggested_reopen_at.split('-').reverse().join('/')}.</p>}</>:previewError?<p role="alert">{previewError} <button type="button" onClick={()=>setRetry(n=>n+1)}>Tentar novamente</button></p>:<p role="status">{factsReady?'Calculando resultado…':'Responda às perguntas anteriores para calcular o resultado.'}</p>}
    </TaskQuestion>
    {error&&<p role="alert">{error}</p>}
    <TaskActionBar busy={busy} ready={ready} onSkip={()=>void onSkip()}/>
  </TaskForm>;
}
