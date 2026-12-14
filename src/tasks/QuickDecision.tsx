import { useRef, useState } from 'react';
import { TaskActionBar, TaskForm, OptionGroup, TaskQuestion } from './TaskQuestion';
import { clearQaDraft, useQaField } from './qaDraft';
import './quickDecision.css';

type Decision = { Action: string; Note: string; Due: string };
type Props = { draftKey: string; onBack: () => void; save: (value: Decision) => Promise<void> };

export function QuickDecision({ save, draftKey, onBack }: Props) {
  const [action, choose] = useQaField(draftKey, 'action', '');
  const [note, setNote] = useQaField(draftKey, 'note', '');
  const [due, setDue] = useQaField(draftKey, 'due', '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sending = useRef(false);
  const reschedule = action === 'reschedule';
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Campo_Grande' }).format(new Date());
  const invalid = reschedule && due && due <= today;
  const ready = action === 'complete' || (Boolean(note.trim()) &&
    (action === 'flag' || (reschedule && due > today)));

  async function send(skip = false) {
    if (sending.current || (!skip && !ready)) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      await save({ Action: skip ? 'skip' : action, Note: note.trim(), Due: reschedule ? due : '' });
      if (!skip) clearQaDraft(draftKey);
    } catch {
      setError('Registro sem confirmação. Confira a tarefa e tente novamente.');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return <TaskForm className="task-renderer-form quick-decision" progressive stages={["Registro de prazo"]} dynamicStages submitOnFinalEnter
    onFirstBack={busy ? undefined : onBack} draftKey={draftKey}
    onSubmit={event => { event.preventDefault(); void send(); }}>
    <TaskQuestion number="1" stage="Registro de prazo" question="O que você vai fazer com este prazo?">
      <OptionGroup name="Decisão" value={action} disabled={busy} onChange={value => { choose(value); setError(''); }}
        options={[{value:'complete',label:'Concluir'}, {value:'reschedule',label:'Reagendar'}, {value:'flag',label:'Sinalizar impedimento'}]} />
      {reschedule && <label className="decision-date">Nova data
        <input type="date" required disabled={busy} value={due} onChange={e=>setDue(e.target.value)} />
      </label>}
      {invalid && <p role="alert" className="task-renderer-error">Escolha uma data futura.</p>}
      <label className="decision-note">
        <span>{reschedule ? 'Motivo do reagendamento' : action === 'flag' ? 'O que impede a conclusão?' : 'Observação (opcional)'}</span>
        <textarea rows={2} maxLength={1000} disabled={busy} value={note} onChange={e=>setNote(e.target.value)}
          onKeyDown={e=>{
            if(e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing){
              e.preventDefault();
              if(!e.repeat) void send();
            }
          }}/>
      </label>
      {error && <p role="alert" className="task-renderer-error">{error}</p>}
    </TaskQuestion>
    <TaskActionBar keepDisabled busy={busy} ready={ready} onSkip={()=>void send(true)} skipLabel="Pular" submitLabel="Próximo" />
  </TaskForm>;
}
