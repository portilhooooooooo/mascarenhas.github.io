import { useEffect, useState } from 'react';
import { CheckCircle2, Copy, X } from 'lucide-react';
import { itemSchedule } from './TaskCalendar';
import { taskTypeLabel, type Task, type TaskProcess } from './model';
import './taskExecution.css';
import './taskCardPattern.css';

export function TaskBrief({ task, process }: { task: Task; process: TaskProcess }) {
  const meta = process.source_metadata || {};
  const acp = meta.acp_provision;
  if (task.type === 'comprovante_pagamento' && acp && typeof acp === 'object' && acp.identifier) {
    const amount = acp.amount == null || acp.amount === '' ? null : Number(acp.amount);
    return <section className="execution-brief" aria-label="Provisão ACP"><div><small>PROVISÃO EM ANÁLISE</small><h3>{String(acp.status || 'Situação consultada')}</h3><dl><div><dt>Identificador</dt><dd>{String(acp.identifier)}</dd></div>{acp.folder ? <div><dt>Pasta</dt><dd>{String(acp.folder)}</dd></div> : null}{amount !== null && Number.isFinite(amount) ? <div><dt>Valor</dt><dd>{amount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</dd></div> : null}</dl></div><div className="execution-brief-evidence"><small>RESULTADO DA AUTOMAÇÃO</small><p>{acp.route === 'liquidado_com_comprovante' ? 'Pagamento liquidado, com comprovante e valor validados.' : 'Pagamento cancelado ou recusado.'} Responda exclusivamente sobre esta provisão; outras provisões do processo são tratadas separadamente.</p>{acp.receipt_filename ? <p>Comprovante: {String(acp.receipt_filename)}</p> : null}</div></section>;
  }
  return task.type !== 'comprovante_pagamento' && process.folder ? <section className="execution-brief" aria-label="Dados do processo"><dl><div><dt>Pasta</dt><dd>{process.folder}</dd></div></dl></section> : null;
}

function formatCnj(number: string) {
  const digits = number.replace(/\D/g, '');
  return digits.length === 20
    ? digits.replace(/^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/, '$1-$2.$3.$4.$5.$6')
    : number;
}

function contextDate(value: unknown): string | null {
  if (!value) return null;
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const [year, month, day] = text.split('-');
    return `${day}/${month}/${year}`;
  }
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString('pt-BR');
}

export type HeadingPosition = { index: number; total: number };

export function ProcessHeading({ task, process, onClose, position }: { task: Task; process: TaskProcess; onClose?: () => void; position?: HeadingPosition | null }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  useEffect(() => { setCopied(false); setCopyError(false); }, [process.id]);
  const metadata = process.source_metadata || {};
  const received = contextDate(process.received_at || metadata.received_at);
  const queueEntry = !received ? contextDate(process.created_at) : null;
  const fatal = contextDate(metadata.fatal_deadline);
  const schedule = itemSchedule({ task, process });
  const showPosition = Boolean(position && position.total > 0 && position.index > 0);
  // Prancheta do processo: uma linha com posição, número, fatal e ações, como na fila de análise.
  return <header className="execution-process-heading">
    <div className="execution-heading-main">
      <small className="execution-heading-type">{taskTypeLabel(task.type)}</small>
      {showPosition ? <><span className="execution-heading-position">Processo {position!.index} de {position!.total}</span><span className="execution-heading-sep" aria-hidden="true"/></> : null}
      <h2>{process.case_number ? formatCnj(process.case_number) : 'Processo sem número'}</h2>
      {onClose && (received || queueEntry || fatal || schedule.overdue) ? <><span className="execution-heading-sep" aria-hidden="true"/><div className="execution-heading-context">
        {fatal ? <span className="execution-heading-fatal" data-overdue={schedule.overdue ? 'true' : undefined}>Fatal <strong>{fatal}</strong></span>
          : received ? <span>Recebimento <strong>{received}</strong></span>
          : queueEntry ? <span>Entrada na fila <strong>{queueEntry}</strong></span> : null}
        {schedule.overdue ? <span className="tcal-overdue-flag" title={schedule.original || undefined}>Em atraso</span> : null}
      </div></> : null}
    </div>
    <div className="execution-heading-actions"><button type="button" className="execution-copy" disabled={!process.case_number} onClick={async () => {
      try { await navigator.clipboard.writeText(process.case_number!); setCopied(true); setCopyError(false); } catch { setCopyError(true); }
    }}>{copied ? <CheckCircle2 size={14}/> : <Copy size={14}/>} {copied ? 'Copiado' : 'Copiar processo'}</button>{onClose ? <button type="button" className="execution-close" onClick={onClose} aria-label="Fechar e voltar à visualização"><X size={16}/></button> : null}</div>
    {copyError ? <span className="execution-copy-error" role="status">Não foi possível copiar. Selecione o número acima.</span> : null}
  </header>;
}
