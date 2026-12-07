import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Download, Upload } from 'lucide-react';
import { cardRows, DEADLINE_CATALOG, exportPaymentTemplate, exportTemplate, importPaymentRows, importRows, localDate, paymentCardRows, PAYMENT_VALIDATION_TYPE, type IntakeRow, type PaymentRow } from './taskCreation';

type Props = { api: (path: string, options?: RequestInit) => Promise<any>; onClose:()=>void; onCreated:()=>Promise<void> };

export function CreateTaskModal({api,onClose,onCreated}:Props) {
  const [processes,setProcesses]=useState('');
  const [type,setType]=useState('liminar');
  const [priority,setPriority]=useState('medium');
  const [deadline,setDeadline]=useState(()=>localDate());
  const [imported,setImported]=useState<IntakeRow[]|PaymentRow[]|null>(null);
  const [filename,setFilename]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const [notice,setNotice]=useState<string|null>(null);
  const input=useRef<HTMLInputElement>(null);
  const intent=useRef<{key:string;signature:string}|null>(null);
  const bridge=(window as Window & { MBA_STAGE_READ_BRIDGE?: {readonly?:boolean; manualTaskCreation?:boolean; experimentalPaymentValidation?:boolean} }).MBA_STAGE_READ_BRIDGE;
  const readOnly=Boolean(bridge?.readonly && !bridge.manualTaskCreation);
  const payment=type===PAYMENT_VALIDATION_TYPE;
  useEffect(()=>{
    const handle=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!busy)onClose();};
    window.addEventListener('keydown',handle);
    return ()=>window.removeEventListener('keydown',handle);
  },[busy,onClose]);
  const loadFile=async(file?:File)=>{
    if(!file)return;
    setError(null);setNotice(null);setImported(null);setFilename('');setBusy(true);
    try {const rows=payment?await importPaymentRows(file):await importRows(file);setImported(rows);setFilename(file.name);}
    catch(e){setError(e instanceof Error?e.message:'Não foi possível ler a planilha.');}
    finally{setBusy(false);if(input.current)input.current.value='';}
  };
  const submit=async(event:FormEvent)=>{
    event.preventDefault();setError(null);setNotice(null);
    try {
      if(payment){
        const rows=(imported as PaymentRow[]|null)||paymentCardRows(processes);
        if(readOnly || bridge?.experimentalPaymentValidation===false){setNotice(rows.length+' caso(s) validado(s). A execução do lote experimental está bloqueada neste ambiente.');return;}
        setBusy(true);
        const result=await api('/api/tasks/payment-validation',{method:'POST',body:JSON.stringify({rows,priority,deadline_at:deadline})});
        if(!result?.task?.id)throw new Error('A API não confirmou a criação do lote.');
        if(result.automation_dispatched===false)setNotice('Lote criado, mas a consulta ao Benner não iniciou. Tente novamente pela tarefa.');
        await onCreated();if(result.automation_dispatched!==false)onClose();return;
      }
      const rows=(imported as IntakeRow[]|null)||cardRows(processes,type,priority,deadline);
      if(readOnly){setNotice(rows.length+' prazo(s) validado(s). A gravação está bloqueada neste ambiente somente leitura.');return;}
      const signature=JSON.stringify(rows);
      if(intent.current?.signature!==signature)intent.current={key:crypto.randomUUID(),signature};
      setBusy(true);
      const result=await api('/api/v4/tasks/create-batch',{method:'POST',body:JSON.stringify({batch_id:intent.current.key,rows})});
      if(!result||!Number.isInteger(result.created_processes))throw new Error('A API não confirmou a criação.');
      await onCreated();onClose();
    } catch(e){setError(e instanceof Error?e.message:'Não foi possível criar os prazos.');}
    finally{setBusy(false);}
  };
  return <div className="task-modal-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget&&!busy)onClose();}}>
    <form className="task-react-modal task-create-v4" role="dialog" aria-modal="true" aria-label="Nova tarefa" onSubmit={submit}>
      <header><div><h2>Nova tarefa</h2></div><button type="button" className="task-modal-close" aria-label="Fechar" disabled={busy} onClick={onClose}>×</button></header>
      <label className="task-text-field"><span>Processo(s)</span><textarea className="task-create-processes" autoFocus rows={3} value={processes} disabled={busy||!!imported} onChange={e=>setProcesses(e.target.value)} placeholder={payment?'Cole CNJs ou pastas, um por linha. O Benner é consultado para cada caso.':'Cole um ou mais números CNJ, um por linha'}/></label>
      <label className="task-select-field"><span>Prazo</span><select value={type} disabled={busy||!!imported} onChange={e=>{setType(e.target.value);setError(null);setNotice(null);}}>{DEADLINE_CATALOG.filter(item=>item.manual).map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      <div className="task-modal-grid">
        <label className="task-select-field"><span>Prioridade</span><select value={priority} disabled={busy||!!imported} onChange={e=>setPriority(e.target.value)}><option value="low">Baixa</option><option value="medium">Média</option><option value="high">Alta</option></select></label>
        <label className="task-text-field"><span>Data limite</span><input type="date" required value={deadline} disabled={busy||!!imported} onChange={e=>setDeadline(e.target.value)}/></label>
      </div>
      <div className="task-create-file">
        <div className="task-create-file-actions">
          <button className="secondary-button" type="button" disabled={busy} onClick={()=>{try{payment?exportPaymentTemplate():exportTemplate();}catch(e){setError(e instanceof Error?e.message:'Falha ao exportar.');}}}><Download size={14}/> Exportar planilha modelo</button>
          <button className="secondary-button" type="button" disabled={busy} onClick={()=>input.current?.click()}><Upload size={14}/> Importar XLSX ou CSV</button>
          <input type="file" ref={input} accept=".xlsx,.csv" hidden disabled={busy} onChange={e=>void loadFile(e.target.files?.[0])}/>
        </div>
        {imported?<div className="task-import-preview"><strong>{imported.length} {payment?'caso(s)':'prazo(s)'}</strong><span>{filename}{payment?'':' · '+new Set((imported as IntakeRow[]).map(r=>r.cnj)).size+' processo(s)'}</span><button className="secondary-button" type="button" disabled={busy} onClick={()=>{setImported(null);setFilename('');setNotice(null);}}>Remover</button></div>:<small className="task-create-help">{payment?'Com comprovante: validar comprovante. Cancelado, recusado, pendente ou sem comprovante: solicitar pagamento novamente. Os casos chegam para você e podem ser redistribuídos pela atribuição.':'Pelo card, um tipo de prazo para todos os processos. Na planilha, um prazo por linha.'}</small>}
      </div>
      {error?<p className="task-renderer-error" role="alert">{error}</p>:null}
      {notice?<p className="task-create-help" role="status">{notice}</p>:null}
      <footer><button className="secondary-button" type="button" disabled={busy} onClick={onClose}>Cancelar</button><button className="primary-button" type="submit" disabled={busy||(!imported&&!processes.trim())}>{busy?'Processando…':readOnly?'Validar':payment?'Criar lote e consultar Benner':imported?'Criar prazos':'Criar tarefa'}</button></footer>
    </form>
  </div>;
}
