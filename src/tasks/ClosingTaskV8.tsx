import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQaField } from './qaDraft';
import { TaskForm, TaskQuestion, TaskActionBar, OptionGroup } from './TaskQuestion';
import './closingAnalysisFlow.css';
import type { TelemetryRecord } from './taskTelemetry';

type Value = string | boolean | null | string[];
const fields = ['sentence_outcome','had_appeal','appellant','appeal_outcome','appeal_effect','merits_outcome','reform_scope','dmt','dmo','obf','legal_costs','attorney_fees','costs_status','fees_status','transit_confirmed','final_judgment_on','execution_requested','execution_status','obligation_satisfied','payment_required','payment_status','payment_receipt','payment_nature','task_full_payment','classification','eligible','conclusion','reason'] as const;
type Field = typeof fields[number];
export type ClosingTaskDraft = Record<Field, Value> & {workflow_version:8;capture_contract:"judicial.semantic.v2";suspension_stage?:"before_appeal"|"before_transit";classification_agreed?:boolean;classification_disagreement_reason?:string|null;proposal_id?:string};
type Preview = {classification:string;classification_label:string;decision:string;conclusion:string;suggested_reopen_at:string|null};
type ScreeningField = { key: string; label: string; options: { value: string; label: string }[] };
type TransitAnswer = {status:'confirmed'|'not_confirmed'|'suspended';final_judgment_on:string|null};
type DisagreementStage = 'sentence'|'appeal'|'transit'|'execution';
type Agreement = {corrections:Record<string,never>;detail:null;confirmation_version:2;transit?:TransitAnswer};
type OtherImpediment = {corrections:{other:"other"};detail:string};
type StageDisagreement = {disagreement_stages:DisagreementStage[];answers:Record<string,Value>;result_agreed:boolean|null;detail:string|null};
export type ScreeningSubmission = {workflow_version:8;proposal_id:string;screening_confirmation:Agreement|StageDisagreement|OtherImpediment};
export type ClosingProposal = { id: string; statement?: string; question: string; answers: Partial<Record<Field, Value>>; draft: ClosingTaskDraft;
  screening?: {reason:string;deadline:string|null;fields:ScreeningField[];transit_required?:boolean;classifier_facts?:Partial<Record<Field,Value>>;
    disagreement_stages?:{value:DisagreementStage;label:string}[]} };
// Same grouping as the backend: undisputed classifier facts stay locked.
const STAGE_FIELDS:Record<DisagreementStage,Field[]>={
  sentence:['sentence_outcome'],
  appeal:['had_appeal','appellant','appeal_outcome','appeal_effect','reform_scope','merits_outcome','dmt','dmo','obf'],
  transit:['transit_confirmed','final_judgment_on'],
  execution:['costs_status','execution_requested','execution_status','task_full_payment'],
};
const DEFAULT_STAGES:{value:DisagreementStage;label:string}[]=[{value:'sentence',label:'Sentença'},{value:'appeal',label:'Recurso'},{value:'transit',label:'Trânsito em julgado'},{value:'execution',label:'Execução'}];
type Disagreement={proposalId:string;stages:DisagreementStage[];facts:Partial<Record<Field,Value>>};
type Props = {disagreement?:Disagreement;judicialReview?: string | null;proposal?: ClosingProposal | null;onTelemetry?:TelemetryRecord;onPreview:(draft:ClosingTaskDraft|ScreeningSubmission)=>Promise<Preview>;draftKey:string;busy:boolean;error:string|null;onSubmit:(draft:ClosingTaskDraft|ScreeningSubmission)=>void|Promise<void>;onSkip:()=>void|Promise<void>};
const merit = [['upheld','Procedente'],['partial','Parcialmente procedente'],['dismissed_on_merits','Improcedente'],['extinguished_without_merits','Extinção sem mérito']];
const binary = [['true','Sim'],['false','Não'],['','Inconclusivo']];
const costs = [['paid','Sim'],['pending','Não'],['not_applicable','Não há custas pendentes']];
const satisfaction = [['full','Integral'],['partial','Parcial'],['none','Não'],['','Inconclusivo']];
const reasons = [['pagamento_pendente','Pagamento pendente'],['obrigacao_fazer_pendente','Obrigação de fazer pendente'],['prazo_pendente','Prazo pendente'],['bloqueio_pendente','Bloqueio pendente'],['recurso_pendente','Recurso pendente'],['acordo_pendente','Acordo pendente'],['ausencia_decisao_definitiva','Ausência de decisão definitiva'],['outra_pendencia','Outra pendência']];
function ScreeningConfirmation(props: Props & {proposal:ClosingProposal}) {
  const {proposal,draftKey,busy,error,onSubmit,onSkip,onTelemetry}=props;
  const [mode,setMode]=useQaField<'confirm'|'correct'|null>(draftKey,`closing.confirmation.${proposal.id}.mode`,null);
  const [transit,setTransit]=useQaField<TransitAnswer['status']|null>(draftKey,`closing.confirmation.${proposal.id}.transit`,null);
  const [transitDate,setTransitDate]=useQaField<string|null|undefined>(draftKey,`closing.confirmation.${proposal.id}.transit_date`,undefined);
  const [stages,setStages]=useQaField<DisagreementStage[]>(draftKey,`closing.confirmation.${proposal.id}.stages`,[]);
  const [stagesConfirmed,setStagesConfirmed]=useQaField<boolean>(draftKey,`closing.confirmation.${proposal.id}.stages_confirmed`,false);
  const [other,setOther]=useQaField<boolean>(draftKey,`closing.confirmation.${proposal.id}.other`,false);
  const [detail,setDetail]=useQaField<string>(draftKey,`closing.confirmation.${proposal.id}.other_detail`,'');
  const otherReady=detail.trim().length>=6&&detail.trim().length<=2000;
  // Screened proposals are victories; execution-only objections require an explicit impediment.
  const executionOnly=stages.length===1&&stages[0]==='execution';
  const describeImpediment=other||executionOnly;
  const savingRef=useRef(false);
  const transitRequired=proposal.screening?.transit_required===true;
  const stageOptions=proposal.screening?.disagreement_stages?.length?proposal.screening.disagreement_stages:DEFAULT_STAGES;
  const transitReady=!transitRequired||transit==='not_confirmed'||transit==='suspended'||(transit==='confirmed'&&transitDate!==undefined);
  useEffect(()=>{onTelemetry?.('question_viewed','preclassification');},[proposal.id,onTelemetry]);
  if(mode==='correct'&&!describeImpediment&&stagesConfirmed&&stages.length){
    return <ClosingTaskV8Form {...props} proposal={null} draftKey={`${draftKey}.stages.${proposal.id}.${[...stages].sort().join('-')}`}
      disagreement={{proposalId:proposal.id,stages,facts:{...proposal.screening?.classifier_facts,...proposal.answers}}}
      onBack={()=>setStagesConfirmed(false)}/>;
  }
  const submit=(event:FormEvent)=>{
    event.preventDefault();
    if (busy || savingRef.current || !mode) return;
    if (mode==='correct'){
      if(describeImpediment){
        if(!otherReady)return;
        savingRef.current=true;
        const submission:ScreeningSubmission={workflow_version:8,proposal_id:proposal.id,screening_confirmation:{corrections:{other:'other'},detail:executionOnly?('Execução: '+detail.trim()).slice(0,2000):detail.trim()}};
        void Promise.resolve().then(()=>onSubmit(submission)).finally(()=>{savingRef.current=false;});
      }else if(stages.length)setStagesConfirmed(true);
      return;
    }
    if (!transitReady) return;
    savingRef.current=true;
    const confirmation:Agreement={corrections:{},detail:null,confirmation_version:2,
      ...(transitRequired&&transit?{transit:{status:transit,final_judgment_on:transit==='confirmed'?transitDate??null:null}}:{})};
    const submission:ScreeningSubmission={workflow_version:8,proposal_id:proposal.id,screening_confirmation:confirmation};
    void Promise.resolve().then(()=>onSubmit(submission)).finally(()=>{savingRef.current=false;});
  };
  const toggle=(stage:DisagreementStage,checked:boolean)=>{if(checked)setOther(false);setStages(checked?[...stages.filter(s=>s!==stage),stage]:stages.filter(s=>s!==stage));};
  return <TaskForm className="task-renderer-form" progressive stages={["Confirmação do encerramento","Trânsito em julgado","Discordância"]} dynamicStages submitOnFinalEnter onSubmit={submit}>
    <TaskQuestion number="1" stage="Confirmação do encerramento" question={proposal.question} context={proposal.statement?{text:proposal.statement}:null}>
      <OptionGroup name="screening-confirmation" value={mode} disabled={busy}
        options={[{value:'confirm',label:'Sim',description:'Concordo com a classificação'},{value:'correct',label:'Não',description:'Discordo de uma ou mais etapas'}]}
        onChange={value=>setMode(value==='confirm'?'confirm':'correct')}/>
    </TaskQuestion>
    {mode==='confirm'&&transitRequired&&<TaskQuestion number="2" stage="Trânsito em julgado" question="O trânsito em julgado foi confirmado?">
      <OptionGroup name="screening-transit" value={transit} disabled={busy}
        options={[{value:'confirmed',label:'Sim'},{value:'not_confirmed',label:'Não'},{value:'suspended',label:'Processo suspenso'}]}
        onChange={value=>setTransit(value as TransitAnswer['status'])}/>
    </TaskQuestion>}
    {mode==='confirm'&&transitRequired&&transit==='confirmed'&&<TaskQuestion number="3" stage="Trânsito em julgado" question="Qual é a data do trânsito em julgado?">
      <div className="closing-v8-date" data-qa-answered={transitDate!==undefined}>
        <label className="closing-date-answer"><span>Data</span><input type="date" disabled={busy} value={transitDate??''} onChange={e=>setTransitDate(e.target.value||undefined)}/></label>
        <OptionGroup name="screening-transit-date-unknown" disabled={busy} value={transitDate===null?'unknown':null} onChange={()=>setTransitDate(null)} options={[{value:'unknown',label:'Data não localizada'}]}/>
      </div>
    </TaskQuestion>}
    {mode==='correct'&&<TaskQuestion number="2" stage="Discordância" question="Em qual parte você discorda da classificação?">
      <div className="closing-v8-multi task-option-grid" data-qa-answered={stages.length>0||other}>
        {stageOptions.map(({value,label},index)=><label key={value} className="task-option-card">
          <input type="checkbox" disabled={busy} checked={stages.includes(value)} onChange={e=>toggle(value,e.target.checked)}/>
          <span><kbd className="qa-option-key" aria-hidden="true">{index+1}</kbd><strong>{label}</strong></span>
        </label>)}
        <label className="task-option-card"><input type="checkbox" checked={other} disabled={busy} onChange={e=>{setOther(e.target.checked);if(e.target.checked){setStages([]);setStagesConfirmed(false);}}}/><span>{stageOptions.length<9?<kbd className="qa-option-key" aria-hidden="true">{stageOptions.length+1}</kbd>:null}<strong>Outro impedimento</strong></span></label>
      </div>
      {describeImpediment&&<label className="task-text-field"><span>Descreva o impedimento</span><textarea value={detail} onChange={e=>setDetail(e.target.value)} disabled={busy} minLength={6} maxLength={2000} rows={4}/></label>}
    </TaskQuestion>}
    {error&&<p className="task-renderer-error" role="alert">{error}</p>}
    <TaskActionBar busy={busy} showSubmit={mode!==null} ready={mode==='confirm'?transitReady:describeImpediment?otherReady:stages.length>0}
      submitLabel={mode==='confirm'||describeImpediment?'Salvar e próximo':'Próximo'} onSkip={()=>void onSkip()}/>
  </TaskForm>;
}

export function ClosingTaskV8(props:Props) {
  if(props.proposal?.screening)return <ScreeningConfirmation key={props.proposal.id} {...props} proposal={props.proposal}/>;
  // Without a screened proposal the analyst answers the full legacy questions.
  return <ClosingTaskV8Form {...props} proposal={null}/>;
}

function initialAnswers(disagreement?:Disagreement){
  if(!disagreement)return {};
  const disputed=new Set(disagreement.stages.flatMap(stage=>STAGE_FIELDS[stage]));
  return Object.fromEntries(Object.entries(disagreement.facts).filter(([field,value])=>
    value!==null&&value!==undefined&&field!=='costs_status'&&(fields as readonly string[]).includes(field)&&!disputed.has(field as Field))) as Partial<Record<Field,Value>>;
}

function ClosingTaskV8Form({draftKey,busy,error,onSubmit,onSkip,onPreview,onTelemetry,proposal,judicialReview,disagreement,onBack}:Props&{onBack?:()=>void}) {
  const [answers,setAnswers]=useQaField<Partial<Record<Field,Value>>>(draftKey,'closing.v8.semantic.answers',initialAnswers(disagreement));
  const locked=initialAnswers(disagreement);
  const disputedFields=new Set((disagreement?.stages||[]).flatMap(stage=>STAGE_FIELDS[stage]));
  const [correction, setCorrection] = useQaField<{ id: string; field: Field } | null>(draftKey, 'closing.proposal.correction', null);
  const [selectingCorrection, setSelectingCorrection] = useState(false);
  const currentCorrection = correction?.id === proposal?.id ? correction : null;
  const correctionFields: { field: Field; label: string }[] = [
    { field: 'sentence_outcome', label: 'Resultado da sentença' },
    { field: 'had_appeal', label: 'Interposição de recurso' },
    { field: 'transit_confirmed', label: 'Prazo recursal ou trânsito em julgado' },
    { field: 'final_judgment_on', label: 'Data do trânsito em julgado' },
  ];
  const startCorrection = (field: Field) => {
    if (!proposal) return;
    const initial = { ...proposal.answers };
    delete initial[field];
    setAnswers(initial);
    setCorrection({ id: proposal.id, field });
  };
  const showField = (field: Field) => field==='costs_status' || (disagreement
    // Disputed stages, facts the classifier did not establish, and answers cleared by a dependency.
    ? disputedFields.has(field) || !(field in locked) || !(field in answers)
      || (appealBasisChanged() && STAGE_FIELDS.transit.includes(field))
      || (meritChanged() && ['dmt','dmo','obf',...STAGE_FIELDS.execution].includes(field))
      || (transitChanged() && ['final_judgment_on',...STAGE_FIELDS.execution].includes(field))
    : !currentCorrection || field === currentCorrection.field
    || !proposal?.answers || !(field in proposal.answers) || !(field in answers));
  const set=(field:Field,value:Value)=>setAnswers(prev=>{
    const next={...prev,[field]:value};
    const original=Object.prototype.hasOwnProperty.call(prev,field)?prev[field]:disagreement?.facts[field];
    if(original!==value&&['sentence_outcome','had_appeal','appeal_outcome','appeal_effect','reform_scope','merits_outcome'].includes(field)){
      if(field!=='merits_outcome')delete next.merits_outcome;
      if(field==='had_appeal'){delete next.appellant;delete next.appeal_outcome;delete next.appeal_effect;delete next.reform_scope;}
      if(disagreement?['had_appeal','appeal_outcome','appeal_effect'].includes(field)&&original!=null:(!currentCorrection||field!=='sentence_outcome')&&['sentence_outcome','had_appeal','appeal_outcome','appeal_effect'].includes(field)){delete next.transit_confirmed;delete next.final_judgment_on;}
      if(field==='appeal_outcome'){delete next.appeal_effect;delete next.reform_scope;}
      if(field==='appeal_effect')delete next.reform_scope;
      if(disagreement){for(const dependent of ['dmt','dmo','obf','costs_status','execution_requested','execution_status','task_full_payment'] as Field[])delete next[dependent];}
    }
    if(disagreement&&field==='transit_confirmed'&&original!==value){for(const dependent of ['final_judgment_on','costs_status','execution_requested','execution_status','task_full_payment'] as Field[])delete next[dependent];}
    return next;
  });
  function appealBasisChanged(){return !!disagreement?.stages.includes('appeal')&&(['had_appeal','appeal_outcome','appeal_effect'] as const).some(k=>disagreement.facts[k]!=null&&Object.prototype.hasOwnProperty.call(answers,k)&&answers[k]!==disagreement.facts[k]);}
  function meritChanged(){return !!disagreement&&finalMerit!==disagreement.facts.merits_outcome;}
  function transitChanged(){return !!disagreement&&Object.prototype.hasOwnProperty.call(answers,'transit_confirmed')&&answers.transit_confirmed!==disagreement.facts.transit_confirmed;}
  const definitiveFields:Field[]=['sentence_outcome','had_appeal','appellant','appeal_outcome','appeal_effect','reform_scope','merits_outcome'];
  const selected=(field:Field)=>{
    if(!Object.prototype.hasOwnProperty.call(answers,field))return false;
    if(field==='costs_status')return costs.some(([value])=>value===answers[field]);
    if(!definitiveFields.includes(field))return true;
    const value=answers[field];
    return value!==null&&value!==undefined&&value!==''&&value!=='unknown'&&value!=='__unknown'&&(!Array.isArray(value)||(value.length>0&&!value.includes('unknown')&&!value.includes('__unknown')));
  };
  const val=(field:Field)=>selected(field)?answers[field]??null:null;
  const stages=['Sentença','Acórdão','Condenações e custas','Trânsito em julgado','Cumprimento','Conclusão'] as const;
  type Stage = typeof stages[number];
  const UNKNOWN='__unknown';
  let number=0;
  const choice=(stage:Stage,field:Field,question:string,options:string[][],bool=false)=>
    showField(field) ? <TaskQuestion key={field} number={String(++number)} stage={stage} question={question} context={field === "sentence_outcome" && judicialReview && !currentCorrection ? { text: judicialReview } : null}>
      <OptionGroup name={field} disabled={busy}
        value={selected(field)?(val(field)===null?UNKNOWN:String(val(field))):null}
        options={options.map(([value,label])=>({value:value||UNKNOWN,label}))}
        onChange={value=>set(field,value===UNKNOWN?null:bool&&value!=='process_suspended'?value==='true':value)}/>
    </TaskQuestion> : null;
  const yes=(stage:Stage,field:Field,question:string)=>choice(stage,field,question,binary.filter(([value])=>value!==''),true);
  const multi=(stage:Stage,field:Field,question:string,options:string[][])=>{
    if(!showField(field))return null;
    const values=Array.isArray(val(field))?val(field) as string[]:[];
    const items=stage==='Sentença'||stage==='Acórdão'?options:[...options,[UNKNOWN,'Não identificado / não se aplica']];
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
  const pendingAppeal=val('had_appeal')===true&&appealChoice==='no_acordao';
  const suspendedBeforeAppeal=val('had_appeal')===true&&appealChoice==='process_suspended';
  const noAppealDecision=pendingAppeal||suspendedBeforeAppeal;
  const officialChange=appealChoice==='denied_official_change'||appealChoice==='not_heard_official_change';
  const appealOutcome=noAppealDecision?null:officialChange?String(appealChoice).replace('_official_change',''):appealChoice;
  const noChangeAppeal=val('had_appeal')===true&&!officialChange&&(appealOutcome==='denied'||appealOutcome==='not_heard');
  const effect=noAppealDecision?null:noChangeAppeal?'maintained':val('appeal_effect');
  const fullExtinctionReform=val('had_appeal')===true&&effect==='reformed'&&val('sentence_outcome')==='extinguished_without_merits';
  const scopes=fullExtinctionReform?['merits']:val('reform_scope');
  const annulled=val('had_appeal')===true&&effect==='annulled';
  const terminalInapt=noAppealDecision||annulled;
  const suspendedBeforeTransit=!terminalInapt&&val('transit_confirmed')==='process_suspended';
  const askMerit=val('had_appeal')===true&&effect==='reformed'&&Array.isArray(scopes)&&scopes.length>0;
  const finalMerit=val('had_appeal')===false||(val('had_appeal')===true&&effect==='maintained')
    ?val('sentence_outcome'):askMerit?val('merits_outcome'):null;
  const favorable=finalMerit==='dismissed_on_merits'||finalMerit==='extinguished_without_merits';
  const irrelevant:Field[]=['dmt','dmo','obf','legal_costs','attorney_fees','costs_status','fees_status','execution_requested','execution_status','obligation_satisfied','payment_required','payment_status','payment_receipt','payment_nature'];
  const required:Field[]=['sentence_outcome','had_appeal'];
  if(!terminalInapt)required.push('transit_confirmed');
  if(val('had_appeal')===true){
    required.push('appellant','appeal_outcome');
    if(!noChangeAppeal&&!noAppealDecision)required.push('appeal_effect');
    if(effect==='reformed'&&!fullExtinctionReform)required.push('reform_scope');
    if(askMerit)required.push('merits_outcome');
  }
  const adverse=finalMerit==='upheld'||finalMerit==='partial';
  const postTransit=!terminalInapt&&adverse&&val('transit_confirmed')===true;
  if(adverse)required.push('dmt','dmo','obf');
  if(!terminalInapt&&val('transit_confirmed')===true)required.push('final_judgment_on');
  if(postTransit){
    required.push('costs_status','execution_requested');
    if(val('execution_requested')===true)required.push('execution_status');
    required.push('task_full_payment');
  }
  const factsReady=required.every(field=>selected(field)&&(field==='transit_confirmed'&&suspendedBeforeTransit||!['transit_confirmed','dmt','dmo','obf','execution_requested','task_full_payment'].includes(field)||typeof val(field)==='boolean'));
  const buildPayload=()=>{const result=Object.fromEntries(fields.map(k=>[k,val(k)])) as Record<Field,Value>;
    result.merits_outcome=finalMerit;
    result.appeal_outcome=appealOutcome;
    result.appeal_effect=effect;
    if(pendingAppeal){result.transit_confirmed=false;result.final_judgment_on=null;}
    if(suspendedBeforeAppeal||suspendedBeforeTransit){result.transit_confirmed=false;result.final_judgment_on=null;}
    if(annulled){result.transit_confirmed=null;result.final_judgment_on=null;}
    if(result.had_appeal!==true){result.appeal_outcome=null;result.appeal_effect=null;}
    if(result.appeal_effect!=='reformed')result.reform_scope=null;
    else if(fullExtinctionReform)result.reform_scope=['merits'];
    else if(askMerit&&finalMerit!==null&&finalMerit!==val('sentence_outcome')&&Array.isArray(scopes))result.reform_scope=Array.from(new Set([...scopes,'merits']));
    result.legal_costs=null;
    result.attorney_fees=null;result.fees_status=null;
    result.payment_required=null;result.payment_status=null;result.payment_receipt=null;result.payment_nature=null;result.obligation_satisfied=null;
    if(!postTransit){result.costs_status=null;result.execution_requested=null;result.execution_status=null;result.task_full_payment=null;}
    if(!adverse){result.dmt=null;result.dmo=null;result.obf=null;}
    if(result.had_appeal!==true)result.appellant=null;
    if(result.transit_confirmed!==true)result.final_judgment_on=null;
    if(result.execution_requested!==true){result.execution_status=null;result.obligation_satisfied=null;}
    if(result.payment_required!==true){result.payment_status=null;result.payment_receipt=null;result.payment_nature=null;}
    if(favorable)irrelevant.forEach(field=>{result[field]=null;});
    result.classification=null;result.eligible=null;result.reason=null;result.conclusion=null;
    return {...result,...(suspendedBeforeAppeal?{suspension_stage:"before_appeal" as const}:suspendedBeforeTransit?{suspension_stage:"before_transit" as const}:{}),workflow_version:8 as const,capture_contract:"judicial.semantic.v2" as const};
  };
  const wrap=(draft:ClosingTaskDraft,agreed:boolean|null,reason:string|null):ScreeningSubmission=>{
    const {workflow_version:_v,capture_contract:_c,classification:_cl,eligible:_e,conclusion:_co,reason:_r,...rest}=draft;
    const appealChanged=disagreement!.stages.includes('appeal')&&(['had_appeal','appeal_outcome','appeal_effect'] as const).some(k=>disagreement!.facts[k]!=null&&rest[k]!==disagreement!.facts[k]);
    const editable=new Set(disagreement!.stages.flatMap(stage=>STAGE_FIELDS[stage]));
    if(appealChanged)STAGE_FIELDS.transit.forEach(k=>editable.add(k));
    const sparse=Object.fromEntries(Object.entries(rest).filter(([key,value])=>value!==null||editable.has(key as Field)));
    return {workflow_version:8,proposal_id:disagreement!.proposalId,screening_confirmation:{
      disagreement_stages:disagreement!.stages,answers:sparse as Record<string,Value>,result_agreed:agreed,detail:reason}};
  };
  const signature=factsReady&&(!proposal||currentCorrection)?JSON.stringify(disagreement?wrap(buildPayload() as ClosingTaskDraft,null,null):buildPayload()):'';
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
    const started=performance.now();
    onTelemetry?.('preview_requested','computed_conclusion');
    onPreview(JSON.parse(signature)).then(data=>{onTelemetry?.('preview_received','computed_conclusion',null,performance.now()-started);if(active)setPreview({signature,data});})
      .catch((cause:any)=>{onTelemetry?.('preview_failed','computed_conclusion',null,performance.now()-started);if(active)setPreviewError(cause?.message||'Não foi possível calcular o resultado.');});
    return()=>{active=false;};
  },[signature,onPreview,retry,onTelemetry]);
  const ready=Boolean(computed&&confirmation&&(confirmation.agreed||confirmation.reason.trim().length>=6));
  const submit=(event:FormEvent)=>{event.preventDefault();if(!ready||busy||!confirmation)return;
    for(const field of ['appellant','appeal_outcome','appeal_effect','reform_scope','merits_outcome','dmt','dmo','obf','final_judgment_on','costs_status','execution_requested','execution_status','task_full_payment'] as Field[]){
      if(!required.includes(field))onTelemetry?.('question_skipped',field);
    }
    if(disagreement){void onSubmit(wrap(buildPayload() as ClosingTaskDraft,confirmation.agreed,confirmation.agreed?null:confirmation.reason.trim()));return;}
    void onSubmit({...buildPayload(),...(currentCorrection?{proposal_id:currentCorrection.id}:{}),classification_agreed:confirmation.agreed,classification_disagreement_reason:confirmation.agreed?null:confirmation.reason.trim()});
  };
  if (proposal && !currentCorrection) {
    return <TaskForm className="closing-flow closing-v8" onSubmit={event => {
      event.preventDefault();
      if (busy || selectingCorrection) return;
      void onSubmit({ ...proposal.draft, proposal_id: proposal.id, classification_agreed: true, classification_disagreement_reason: null });
    }}>
      <TaskQuestion number="1" question={proposal.question}>
        {!selectingCorrection && <button className="task-option-card" type="button" disabled={busy} onClick={() => setSelectingCorrection(true)}>Não, corrigir um dado</button>}
        {selectingCorrection && <>
          <p>Qual informação precisa ser corrigida?</p>
          <OptionGroup name="closing-correction" value={null} disabled={busy}
            options={correctionFields.map(({field,label}) => ({value:field,label}))}
            onChange={field => startCorrection(field as Field)}/>
          <button type="button" onClick={() => setSelectingCorrection(false)}>Voltar</button>
        </>}
      </TaskQuestion>
      {error && <p role="alert">{error}</p>}
      <TaskActionBar busy={busy} ready={!selectingCorrection} submitLabel="Salvar e próximo" onSkip={() => void onSkip()}/>
    </TaskForm>;
  }
  return <TaskForm className="closing-flow closing-v8" progressive draftKey={draftKey} stages={stages} dynamicStages onTelemetry={onTelemetry} onSubmit={submit}>
    {choice('Sentença','sentence_outcome','Qual foi o resultado da sentença?',merit)}
    {choice('Acórdão','had_appeal','Houve interposição de recurso?',binary.filter(([value])=>value!==''),true)}
    {val('had_appeal')===true&&choice('Acórdão','appellant','Quem interpôs o recurso?',[['bank','Banco'],['claimant','Parte autora'],['other','Outro']])}
    {val('had_appeal')===true&&choice('Acórdão','appeal_outcome','Qual foi o resultado do recurso?',[['no_acordao','Sem acórdão'],['process_suspended','Processo suspenso'],['granted','Provido'],['partial','Parcialmente provido'],['denied','Desprovido'],['not_heard','Não conhecido'],['denied_official_change','Desprovido, com alteração expressa de ofício'],['not_heard_official_change','Não conhecido, com alteração expressa de ofício']])}
    {val('had_appeal')===true&&selected('appeal_outcome')&&!noChangeAppeal&&!noAppealDecision&&choice('Acórdão','appeal_effect','Qual foi o efeito do acórdão sobre a sentença?',[['maintained','Mantida'],['reformed','Reformada'],['annulled','Anulada — retorno à fase de conhecimento']])}
    {val('had_appeal')===true&&effect==='reformed'&&!fullExtinctionReform&&multi('Acórdão','reform_scope','Quais pontos foram reformados?',[['merits','Mérito'],['material_damages','DMT'],['moral_damages','DMO'],['specific_performance','OBF'],['award_amount','Valor'],['restitution_mode','Restituição'],['attorney_fees','Honorários'],['legal_costs','Custas'],['legal_aid','Justiça gratuita'],['interest_and_adjustment','Juros e correção'],['procedural','Processual']])}
    {askMerit&&choice('Acórdão','merits_outcome','Qual foi o novo resultado do mérito após a reforma?',merit)}
    {adverse&&yes('Condenações e custas','dmt','Há condenação vigente em danos materiais (DMT)?')}
    {adverse&&yes('Condenações e custas','dmo','Há condenação vigente em danos morais (DMO)?')}
    {adverse&&yes('Condenações e custas','obf','Há obrigação de fazer com impacto financeiro ao banco?')}
    {!terminalInapt&&choice('Trânsito em julgado','transit_confirmed','O trânsito em julgado foi confirmado?',[['true','Sim'],['false','Não'],['process_suspended','Processo suspenso']],true)}
    {!terminalInapt&&val('transit_confirmed')===true&&showField('final_judgment_on')&&<TaskQuestion key="final_judgment_on" number={String(++number)} stage="Trânsito em julgado" question="Qual é a data do trânsito em julgado?">
      <div className="closing-v8-date" data-qa-answered={selected('final_judgment_on')}>
        <label className="closing-date-answer"><span>Data</span><input type="date" disabled={busy} value={String(val('final_judgment_on')??'')} onChange={e=>{if(e.target.value)set('final_judgment_on',e.target.value);else setAnswers(prev=>{const next={...prev};delete next.final_judgment_on;return next;});}}/></label>
        <OptionGroup name="transit_date_unknown" disabled={busy} value={selected('final_judgment_on')&&val('final_judgment_on')===null?UNKNOWN:null} onChange={()=>set('final_judgment_on',null)} options={[{value:UNKNOWN,label:'Data não localizada'}]}/>
      </div>
    </TaskQuestion>}
    {postTransit&&choice('Trânsito em julgado','costs_status','As custas finais foram pagas?',costs)}
    {postTransit&&yes('Trânsito em julgado','execution_requested','Houve pedido de execução?')}
    {postTransit&&val('execution_requested')===true&&choice('Cumprimento','execution_status','Qual é a situação do cumprimento?',[['active','Em andamento'],['extinguished','Extinto'],['suspended','Suspenso'],['','Inconclusivo']])}
    {postTransit&&choice('Cumprimento','task_full_payment','Houve pagamento integral da condenação?',binary.filter(([value])=>value!==''),true)}
    <TaskQuestion key="computed_conclusion" number={String(++number)} stage="Conclusão" question={computed?computed.conclusion+' Você concorda com essa informação?':'Resultado da análise'}>
      {computed?<><OptionGroup name="closing-confirmation" disabled={busy} value={confirmation?String(confirmation.agreed):null} options={[{value:'true',label:'Sim, concordo'},{value:'false',label:'Não, discordo'}]} onChange={value=>setReview({signature,agreed:value==='true',reason:''})}/>
        {confirmation?.agreed===false&&<label className="closing-disagreement-field"><span>Justifique a divergência</span><textarea disabled={busy} rows={4} maxLength={2000} value={confirmation.reason} onChange={e=>setReview({...confirmation,reason:e.target.value})}/></label>}
        {computed.suggested_reopen_at&&<p className="closing-inline-note">Se confirmado, reagendamento para: {computed.suggested_reopen_at.split('-').reverse().join('/')}.</p>}</>:previewError?<p role="alert">{previewError} <button type="button" onClick={()=>setRetry(n=>n+1)}>Tentar novamente</button></p>:<p role="status">{factsReady?'Calculando resultado…':'Responda às perguntas anteriores para calcular o resultado.'}</p>}
    </TaskQuestion>
    {error&&<p role="alert">{error}</p>}
    <TaskActionBar busy={busy} ready={ready} onBack={onBack} onSkip={()=>void onSkip()}/>
  </TaskForm>;
}
