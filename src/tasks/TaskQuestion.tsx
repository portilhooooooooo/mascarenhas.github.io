import {
  Children, Fragment, cloneElement, createContext, isValidElement, useContext, useEffect, useRef, useState,
  type FormHTMLAttributes, type ReactElement, type ReactNode,
} from 'react';

import type { TelemetryRecord, TelemetryMethod } from './taskTelemetry';

type QaNavigationValue = { canSubmit: boolean };
const QaNavigation = createContext<QaNavigationValue | null>(null);

/** Contexto em prosa exibido acima da pergunta: explica o que o sistema já sabe do processo. */
export type QuestionContext = { text: ReactNode; note?: ReactNode; facts?: { label: string; value: ReactNode }[] };

export function TaskQuestion({ number, question, context, children }: { number: string; question: string; stage?: string; context?: QuestionContext | null; children: ReactNode }) {
  return <section className={context ? 'task-question has-context' : 'task-question'}>{context ? <div className="task-question-context" role="note">
    <p>{context.text}</p>
    {context.note ? <small className="task-question-context-note">{context.note}</small> : null}
    {context.facts?.length ? <dl>{context.facts.map(fact => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl> : null}
  </div> : null}<h3><span className="task-question-number">{/^[0-9]+$/.test(number) ? number.padStart(2, '0') : number}</span><span>{question}</span></h3><div className="task-question-body">{children}</div></section>;
}

export function TaskActionBar({ busy, ready = true, onSkip, onSaveIntent, skipLabel = 'Pular esse prazo', submitLabel = 'Salvar e próximo', busyLabel = 'Salvando…', showSubmit = true, keepDisabled = false, onAdvance, advanceReady = false, onBack }: {
  busy: boolean; ready?: boolean; onSkip?: () => void; onSaveIntent?: () => void;
  skipLabel?: string; submitLabel?: string; busyLabel?: string;
  keepDisabled?: boolean; showSubmit?: boolean; onAdvance?: () => void; advanceReady?: boolean; onBack?: () => void;
}) {
  const qa = useContext(QaNavigation);
  return <footer className="task-renderer-footer">
    <div className="task-action-left">
      {onBack ? <button className="secondary-button" type="button" disabled={busy} onClick={onBack}>Anterior</button> : null}
      {onAdvance ? <button className="secondary-button task-next-button" type="button" disabled={busy || !advanceReady} onClick={onAdvance}>Próximo</button> : null}
      {onSkip ? <button className="secondary-button task-skip-button" type="button" disabled={busy} onClick={onSkip}>{skipLabel}</button> : null}
    </div>
    {showSubmit && (qa === null || (qa.canSubmit && (ready || busy || keepDisabled))) ? <button className="primary-button task-final-submit" type="submit" onClick={onSaveIntent} disabled={busy || !ready || (qa !== null && !qa.canSubmit)}>{busy ? busyLabel : submitLabel}</button> : null}
  </footer>;
}

type Option = { value: string; label: string; description?: string };
type OptionGroupProps = {
  name: string; value: string | null; onChange: (value: string) => void;
  options: Option[]; disabled?: boolean;
};

export function OptionGroup({ name, value, onChange, options, disabled = false }: OptionGroupProps) {
  const columns = options.length === 5 ? 3 : Math.min(Math.max(options.length, 2), 4);
  const isProgressive = useContext(QaNavigation) !== null;
  return (
    <div className={'task-option-grid task-option-grid-' + columns} role="radiogroup" aria-label={name}>
      {options.map((option, index) => (
        <label className="task-option-card" key={option.value}>
          <input
            type="radio" name={name} value={option.value} checked={value === option.value}
            disabled={disabled}
            onChange={() => onChange(option.value)}
          />
          <span>
            {isProgressive && index < 9 ? <kbd className="qa-option-key" aria-hidden="true">{index + 1}</kbd> : null}
            <strong>{option.label}</strong>
            {option.description ? <small>{option.description}</small> : null}
          </span>
        </label>
      ))}
    </div>
  );
}

function questionLabel(index: number): string {
  let value = index + 1;
  let label = '';
  do {
    value -= 1;
    label = String.fromCharCode(65 + (value % 26)) + label;
    value = Math.floor(value / 26);
  } while (value > 0);
  return label;
}

function flattenNodes(children: ReactNode): ReactNode[] {
  const output: ReactNode[] = [];
  Children.forEach(children, child => {
    if (isValidElement(child) && child.type === Fragment) {
      output.push(...flattenNodes((child.props as { children?: ReactNode }).children));
    } else if (child !== null && child !== false && child !== undefined) {
      output.push(child);
    }
  });
  return output;
}

function hasCurrentAnswer(step: HTMLElement | null): boolean {
  if (!step) return false;
  // SelectMenu é um listbox (não input); permite avanço apenas com ID real escolhido.
  const selection = step.querySelector<HTMLElement>('[data-qa-answered]');
  if (selection) return selection.dataset.qaAnswered === 'true';
  const radios = step.querySelectorAll<HTMLInputElement>('input[type="radio"]');
  if (radios.length) return [...radios].some(input => input.checked);
  const dateFields = [...step.querySelectorAll<HTMLInputElement>('input[type="date"]')];
  if (dateFields.length) {
    const mandatory = dateFields.filter(input => input.required);
    return mandatory.length ? mandatory.every(input => Boolean(input.value)) : dateFields.some(input => Boolean(input.value));
  }
  const criteria = step.querySelectorAll<HTMLButtonElement>('[aria-pressed="true"]');
  if (criteria.length) return [...criteria].some(button => button.getAttribute('aria-pressed') === 'true');
  const text = step.querySelector<HTMLInputElement | HTMLTextAreaElement>('input:not([type="hidden"]), textarea');
  return Boolean(text?.value);
}

function isEditing(element: EventTarget | null): boolean {
  if (!(element instanceof HTMLElement)) return false;
  if (element.isContentEditable || element.closest('[contenteditable="true"]')) return true;
  if (element.matches('textarea, select')) return true;
  if (element instanceof HTMLInputElement && element.type !== 'radio' && element.type !== 'checkbox') return true;
  return false;
}

export type StageState = 'pending' | 'active' | 'completed' | 'not_applicable';

type TaskFormProps = FormHTMLAttributes<HTMLFormElement> & {
  progressive?: boolean;
  draftKey?: string;
  stages?: readonly string[];
  dynamicStages?: boolean;
  stageStates?: Record<string, StageState>;
  onPhaseEntered?: (index: number, stage: string) => void;
  onFirstBack?: () => void;
  submitOnFinalEnter?: boolean;
  onTelemetry?: TelemetryRecord;
};

function ProgressiveTaskForm({ children, draftKey = '', stages, stageStates, dynamicStages = false, onPhaseEntered, submitOnFinalEnter = false, onFirstBack, onTelemetry, ...props }: TaskFormProps) {
  const nodes = flattenNodes(children);
  const questions = nodes.filter(child => isValidElement(child) && child.type === TaskQuestion);
  const actions = nodes.filter(child => isValidElement(child) && child.type === TaskActionBar);
  const content = nodes.filter(child => !isValidElement(child) || child.type !== TaskActionBar);
  const [activeIndex, setActiveIndex] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  // Estado da pergunta visível, lido do DOM: quantos atalhos numéricos existem e se já há resposta.
  const [stepInfo, setStepInfo] = useState({ options: 0, answered: false });
  const total = questions.length;
  const current = Math.min(activeIndex, Math.max(0, total - 1));
  const questionStages = questions.map(child => isValidElement(child) ? ((child.props as { stage?: string }).stage || '') : '');
  const activeStage = questionStages[current] || '';
  const questionId = isValidElement(questions[current]) ? String((questions[current] as ReactElement).key || '') : '';
  const methodRef = useRef<TelemetryMethod>('other');
  const answeredRef = useRef(new Set<string>());
  const viewedRef = useRef<string|null>(null);
  useEffect(() => {
    if(!onTelemetry || !questionId || viewedRef.current===questionId)return;
    if(viewedRef.current)onTelemetry('question_left',viewedRef.current);
    viewedRef.current=questionId;
    onTelemetry('question_viewed',questionId);
    const step=formRef.current?.querySelector<HTMLElement>('.qa-step:not([hidden])') || null;
    if(hasCurrentAnswer(step))answeredRef.current.add(questionId);
  },[onTelemetry,questionId]);
  const nav=(type:'question_next'|'question_back'|'navigation_blocked', method:TelemetryMethod)=>{
    if(questionId)onTelemetry?.(type,questionId,method);
  };

  useEffect(() => {
    if (onPhaseEntered && activeStage) onPhaseEntered(current, activeStage);
  }, [onPhaseEntered, current, activeStage]);
  const displayStages = dynamicStages ? stages?.filter(stage => questionStages.includes(stage)) : stages;
  const completedStages = new Set(displayStages?.filter(stage =>
    questionStages.includes(stage) &&
    questionStages.every((value, index) => value !== stage || index < current)
  ) || []);

  useEffect(() => {
    setActiveIndex(index => Math.min(index, Math.max(0, total - 1)));
  }, [total]);

  useEffect(() => {
    const step = formRef.current?.querySelector<HTMLElement>('.qa-step:not([hidden])') || null;
    const options = Math.min(9, step?.querySelectorAll('.task-option-card input[type="radio"]').length || 0);
    const answered = hasCurrentAnswer(step);
    setStepInfo(info => info.options === options && info.answered === answered ? info : { options, answered });
  });

  // Retoma a primeira pergunta ainda sem resposta, quando existe cache da aba.
  useEffect(() => {
    if (!draftKey) return;
    try { if (!sessionStorage.getItem(draftKey)) return; } catch { return; }
    const steps = [...(formRef.current?.querySelectorAll<HTMLElement>('.qa-step') || [])];
    const firstOpen = steps.findIndex(step => !hasCurrentAnswer(step));
    if (steps.length) setActiveIndex(firstOpen < 0 ? steps.length - 1 : firstOpen);
  }, [draftKey]);

  const previous = () => {nav('question_back',methodRef.current);setActiveIndex(index => Math.max(0, index - 1));};
  // Navegação nunca grava ou conclui uma análise: apenas o botão de salvar faz submit.
  const next = () => {
    if (current >= total - 1) return;
    const step = formRef.current?.querySelector<HTMLElement>('.qa-step:not([hidden])') || null;
    if (!hasCurrentAnswer(step)) {nav('navigation_blocked',methodRef.current);return;}
    nav('question_next',methodRef.current);
    setActiveIndex(current + 1);
  };

  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      const form = formRef.current;
      if (!form || !form.getClientRects().length || !form.closest('.page.active')) return;
      if (event.altKey || event.metaKey || event.isComposing) return;
      const target = event.target;
      const saveAtFinalStep = () => {
        if (!submitOnFinalEnter || event.repeat || current !== total - 1) return;
        // Um clique real respeita validação, disabled/busy e o onSaveIntent do fluxo.
        const submitButton = form.querySelector<HTMLButtonElement>('.task-renderer-footer button[type="submit"]');
        if (submitButton && !submitButton.disabled) submitButton.click();
      };
      if (isEditing(target)) {
        // Impede o submit implícito do navegador em campos de data/texto.
        // Enter avança; em textarea, Enter mantém sua função de nova linha.
        if (event.key === 'Enter' && target instanceof HTMLInputElement) {
          event.preventDefault();
          if (!event.ctrlKey && hasCurrentAnswer(form.querySelector<HTMLElement>('.qa-step:not([hidden])'))) {
            if (current < total - 1) {nav('question_next','keyboard');setActiveIndex(current + 1);}
            else saveAtFinalStep();
          }
        }
        return;
      }
      if (event.ctrlKey) return;
      const dialog=target instanceof HTMLElement?target.closest('[role="dialog"]'):null;
      const closingCard=(onFirstBack || form.classList.contains('closing-v8'))&&form.closest('.task-card-shell');
      if (dialog&&dialog!==closingCard) return;
      // Após escolher um processo na fila, o foco continua no botão da fila;
      // atalhos numéricos devem funcionar ali sem exigir novo clique no formulário.
      const workspace = form.closest('.task-station');
      if (target instanceof HTMLElement && target !== document.body && target !== document.documentElement && !workspace?.contains(target)) return;
      // No fluxo de Encerramentos, Enter no botão Salvar equivale ao clique.
      // Nos demais fluxos continua proibido concluir com Enter.
      if (event.key === 'Enter' && target instanceof HTMLElement) {
        const button = target.closest('button');
        if (button?.type === 'submit' && form.contains(button) && !submitOnFinalEnter) {
          event.preventDefault();
          return;
        }
        // Outros botões focados mantêm seu comportamento nativo.
        if (button && !(closingCard && current < total - 1 && form.contains(button))) return;
      }
      if (event.key === 'Backspace') {
        event.preventDefault();
        if(current>0)nav('question_back','keyboard'); else onFirstBack?.();
        setActiveIndex(index => Math.max(0, index - 1));
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault(); // Nunca envia o formulário implicitamente.
        const step = form.querySelector<HTMLElement>('.qa-step:not([hidden])');
        if (!hasCurrentAnswer(step)) {nav('navigation_blocked','keyboard');return;}
        if (current < total - 1) {nav('question_next','keyboard');setActiveIndex(current + 1);}
        else saveAtFinalStep();
        return;
      }
      if (/^[1-9]$/.test(event.key)) {
        const options = form.querySelectorAll<HTMLInputElement>(form.classList.contains('closing-v8')?'.qa-step:not([hidden]) .task-option-card input[type="radio"], .qa-step:not([hidden]) .task-option-card input[type="checkbox"]':'.qa-step:not([hidden]) .task-option-card input[type="radio"]');
        const selected = options[Number(event.key) - 1];
        if (selected && !selected.disabled) {
          event.preventDefault();
          methodRef.current='keyboard';
          selected.click(); // Dispara exatamente o mesmo onChange do clique do analista.
        }
      }
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [current, total, onFirstBack, submitOnFinalEnter, onTelemetry, questionId]);

  let questionIndex = -1;
  const closingLayout=props.className?.split(' ').includes('closing-v8')===true;
  const navigation: QaNavigationValue = {
    canSubmit: total > 0 && current === total - 1,
  };
  return <form {...props} ref={formRef} data-qa-progressive="true" data-qa-last={navigation.canSubmit ? 'true' : 'false'} data-qa-index={current}
    onPointerDownCapture={event=>{methodRef.current=event.pointerType==='touch'?'touch':event.pointerType==='mouse'?'mouse':'other';props.onPointerDownCapture?.(event);}}
    onKeyDownCapture={event=>{methodRef.current='keyboard';props.onKeyDownCapture?.(event);}}
    onClickCapture={event=>{
      const target=event.target;
      if(questionId&&target instanceof HTMLInputElement&&['radio','checkbox'].includes(target.type)&&target.closest('.qa-step:not([hidden])'))onTelemetry?.('answer_clicked',questionId,methodRef.current);
      props.onClickCapture?.(event);
    }}
    onChangeCapture={event=>{
      const target=event.target;
      if(questionId&&target instanceof HTMLInputElement&&['radio','checkbox','date'].includes(target.type)&&target.closest('.qa-step:not([hidden])')){
        onTelemetry?.(answeredRef.current.has(questionId)?'answer_changed':'answer_selected',questionId,methodRef.current);
        answeredRef.current.add(questionId);
        if(questionId==='computed_conclusion')onTelemetry?.('classification_reviewed',questionId,methodRef.current);
      }
      props.onChangeCapture?.(event);
    }}>
    <div className="qa-progress-header">
      <div className="qa-progress-title">
        <strong className={displayStages?.length ? 'qa-progress-label qa-visually-hidden' : 'qa-progress-label'}>{activeStage || 'Pergunta'} · {String(current + 1).padStart(2, '0')} de {String(total).padStart(2, '0')}</strong>
        {displayStages?.length ? <div className="qa-stage-track" aria-label="Progresso do fluxo" style={{ gridTemplateColumns: `repeat(${displayStages.length},minmax(0,1fr))` }}>
          {displayStages.map(stage => {
            const effective = stageStates?.[stage];
            const state: StageState = effective === 'not_applicable' ? effective
              : stage === activeStage && effective !== 'completed' ? 'active'
              : effective || (stage === activeStage ? 'active' : completedStages.has(stage) ? 'completed' : 'pending');
            const done = state === 'completed' || state === 'not_applicable';
            const statusLabel = state === 'not_applicable' ? 'Dispensada pela lógica' : done ? 'Respondida' : state === 'active' ? 'Em análise' : 'Pendente';
            return <div className={'qa-stage-segment ' + (done ? 'complete' : state)} key={stage}
              data-stage-state={state} aria-current={stage === activeStage ? 'step' : undefined}
              aria-label={stage + ': ' + statusLabel} title={statusLabel}>
              <span className="qa-stage-bar"/><small>{stage.startsWith('Cadastro de ') ? <><span className="qa-stage-prefix">Cadastro de </span>{stage.slice(12)}</> : stage}</small>
            </div>;
          })}
        </div> : null}
      </div>
      <span className="qa-shortcut-hint" aria-hidden="true">
        {stepInfo.options ? <><kbd>{stepInfo.options > 1 ? '1–' + stepInfo.options : '1'}</kbd> responde · </> : null}
        {current < total - 1 ? <><kbd>Enter</kbd> avança · </> : submitOnFinalEnter ? <><kbd>Enter</kbd> salva · </> : null}
        <kbd>⌫</kbd> volta
      </span>
    </div>
    <QaNavigation.Provider value={navigation}>
      <div className="task-form-content qa-form-content">
        {content.map((child, index) => {
          if (isValidElement(child) && child.type === TaskQuestion) {
            questionIndex += 1;
            const stepIndex = questionIndex;
            return <div className="qa-step" key={'qa-step-' + stepIndex} hidden={stepIndex !== current} aria-hidden={stepIndex !== current}>{cloneElement(child as ReactElement<{ number: string }>, { number: questionLabel(stepIndex) })}</div>;
          }
          return <Fragment key={'qa-aux-' + index}>{child}</Fragment>;
        })}
      </div>
    </QaNavigation.Provider>
    <div className={closingLayout?"qa-footer closing-v8-footer":"qa-footer"}>
      <nav className="qa-keyboard-nav" aria-label="Navegação da análise">
        {closingLayout ? <>
          <button type="button" onClick={previous} disabled={current === 0}>Voltar <kbd>Backspace</kbd></button>
          <span><kbd>1–9</kbd> Responder · <kbd>Enter</kbd> {navigation.canSubmit ? (submitOnFinalEnter ? 'Salvar análise' : 'Não conclui a análise') : 'Avançar'}</span>
        </> : <button type="button" className="qa-back-button" onClick={current === 0 ? onFirstBack : previous} disabled={current === 0 && !onFirstBack}>← Anterior</button>}
        {current < total - 1 ? <button type="button" className="qa-next-button" data-ready={stepInfo.answered ? 'true' : 'false'} onClick={next}>Próximo</button> : null}
      </nav>
      <QaNavigation.Provider value={navigation}>{actions}</QaNavigation.Provider>
    </div>
  </form>;
}

export function TaskForm({ children, progressive = false, draftKey, stages, stageStates, dynamicStages, onPhaseEntered, onTelemetry, ...props }: TaskFormProps) {
  if (progressive) return <ProgressiveTaskForm {...props} draftKey={draftKey} stages={stages} stageStates={stageStates} dynamicStages={dynamicStages} onPhaseEntered={onPhaseEntered} onTelemetry={onTelemetry}>{children}</ProgressiveTaskForm>;
  const items = Children.toArray(children);
  const actions = items.filter(child => isValidElement(child) && child.type === TaskActionBar);
  const content = items.filter(child => !isValidElement(child) || child.type !== TaskActionBar);
  return <form {...props}><div className="task-form-content">{content}</div>{actions}</form>;
}