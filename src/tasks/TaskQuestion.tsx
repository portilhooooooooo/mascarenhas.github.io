import {
  Children, Fragment, cloneElement, createContext, isValidElement, useContext, useEffect, useRef, useState,
  type FormHTMLAttributes, type ReactElement, type ReactNode,
} from 'react';

import type { TelemetryRecord, TelemetryMethod } from './taskTelemetry';

type QaNavigationValue = {
  canSubmit: boolean;
  previous?: () => void;
  next?: () => void;
  answered?: boolean;
};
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

type TaskActionBarProps = {
  busy: boolean; ready?: boolean; onSkip?: () => void; onSaveIntent?: () => void;
  skipLabel?: string; submitLabel?: string; busyLabel?: string;
  showSubmit?: boolean; onAdvance?: () => void; advanceReady?: boolean; onBack?: () => void;
};

export function TaskActionBar({ busy, ready = true, onSkip, onSaveIntent, submitLabel = 'Salvar e próximo', busyLabel = 'Salvando…', showSubmit = true, onAdvance, advanceReady = false, onBack }: TaskActionBarProps) {
  const qa = useContext(QaNavigation);
  const previous = qa?.previous || onBack;
  const next = qa?.next || onAdvance;
  const canAdvance = qa?.next ? qa.answered : advanceReady;
  return <footer className="task-renderer-footer qa-action-bar" aria-label="Navegação da análise">
    <button className="secondary-button qa-back-button" type="button" disabled={busy || !previous} onClick={previous}>Anterior</button>
    <button className="secondary-button task-skip-button" type="button" disabled={busy || !onSkip} onClick={onSkip}>Pular</button>
    {next
      ? <button className="primary-button qa-next-button task-next-button" type="button" disabled={busy || !canAdvance} data-ready={canAdvance ? 'true' : 'false'} onClick={next}>Próximo</button>
      : <button className="primary-button task-final-submit" type="submit" onClick={onSaveIntent} disabled={busy || !showSubmit || !ready || (qa !== null && !qa.canSubmit)}>{busy ? busyLabel : submitLabel}</button>}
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

function shortcutGroups(root: HTMLElement | null) {
  if (!root) return [];
  return [...root.querySelectorAll<HTMLElement>('.task-option-grid')]
    .filter(group => group.getClientRects().length > 0)
    .map(group => ({group, options: [...group.querySelectorAll<HTMLInputElement>('.task-option-card input[type="radio"], .task-option-card input[type="checkbox"]')]
      .filter(input => input.closest('label')?.querySelector('.qa-option-key'))}))
    .filter(entry => entry.options.length > 0);
}

function selectShortcut(root: HTMLElement | null, event: KeyboardEvent) {
  const groups = shortcutGroups(root);
  const focused = event.target instanceof HTMLElement ? groups.find(entry => entry.group.contains(event.target as HTMLElement)) : undefined;
  const group = focused || (groups.length === 1 ? groups[0] : undefined);
  return group?.options.find(input => input.closest('label')?.querySelector('.qa-option-key')?.textContent === event.key);
}

function shortcutInfo(root: HTMLElement | null) {
  const groups = shortcutGroups(root);
  return {options: Math.min(9, Math.max(0, ...groups.map(entry => entry.options.length))), multiple: groups.length > 1};
}

function ShortcutHint({options, multiple, enter, canBack}: {options: number; multiple?: boolean; enter?: string; canBack: boolean}) {
  return <span className="qa-shortcut-hint" aria-label="Atalhos de teclado">
    {options > 0 ? <span><kbd>{options > 1 ? '1–' + options : '1'}</kbd> responde{multiple ? ' (opção em foco)' : ''}</span> : null}
    {enter ? <span><kbd>Enter</kbd> {enter}</span> : null}
    <span><kbd>Backspace</kbd> volta</span>
    {!options && !enter && !canBack ? <span><kbd>Tab</kbd> navega</span> : null}
  </span>;
}

export type StageState = 'pending' | 'active' | 'completed' | 'not_applicable';

type TaskFormProps = FormHTMLAttributes<HTMLFormElement> & {
  progressive?: boolean;
  draftKey?: string;
  stages?: readonly string[];
  dynamicStages?: boolean;
  stageStates?: Record<string, StageState>;
  onPhaseEntered?: (index: number, stage: string) => void;
  submitOnFinalEnter?: boolean;
  onTelemetry?: TelemetryRecord;
};

function ProgressiveTaskForm({ children, draftKey = '', stages, stageStates, dynamicStages = false, onPhaseEntered, submitOnFinalEnter = false, onTelemetry, ...props }: TaskFormProps) {
  const nodes = flattenNodes(children);
  const questions = nodes.filter(child => isValidElement(child) && child.type === TaskQuestion);
  const actions = nodes.filter(child => isValidElement(child) && child.type === TaskActionBar);
  const content = nodes.filter(child => !isValidElement(child) || child.type !== TaskActionBar);
  const [activeIndex, setActiveIndex] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  // Estado da pergunta visível, lido do DOM: quantos atalhos numéricos existem e se já há resposta.
  const [stepInfo, setStepInfo] = useState({ options: 0, multiple: false, answered: false });
  const action = isValidElement(actions[0]) ? actions[0].props as TaskActionBarProps : undefined;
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
    const {options, multiple} = shortcutInfo(step);
    const answered = hasCurrentAnswer(step);
    setStepInfo(info => info.options === options && info.multiple === multiple && info.answered === answered ? info : { options, multiple, answered });
  });

  // Retoma a primeira pergunta ainda sem resposta, quando existe cache da aba.
  useEffect(() => {
    if (!draftKey) return;
    try { if (!sessionStorage.getItem(draftKey)) return; } catch { return; }
    const steps = [...(formRef.current?.querySelectorAll<HTMLElement>('.qa-step') || [])];
    const firstOpen = steps.findIndex(step => !hasCurrentAnswer(step));
    if (steps.length) setActiveIndex(firstOpen < 0 ? steps.length - 1 : firstOpen);
  }, [draftKey]);

  useEffect(() => {
    const content = formRef.current?.querySelector<HTMLElement>('.qa-form-content');
    if (content) content.scrollTop = 0;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && focused.closest('.qa-step[hidden]')) formRef.current?.focus({preventScroll:true});
  }, [current]);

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
      if (!form || !form.getClientRects().length || !form.closest('.page.active') || action?.busy) return;
      if (event.altKey || event.metaKey || event.isComposing) return;
      const target = event.target;
      const dialog = target instanceof HTMLElement ? target.closest('[role="dialog"]') : null;
      const card = form.closest('.task-card-shell');
      if (dialog && dialog !== card) return;
      const workspace = form.closest('.task-station');
      if (target instanceof HTMLElement && target !== document.body && target !== document.documentElement && !(card || workspace)?.contains(target)) return;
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
      // No fluxo de Encerramentos, Enter no botão Salvar equivale ao clique.
      // Nos demais fluxos continua proibido concluir com Enter.
      if (event.key === 'Enter' && target instanceof HTMLElement) {
        const button = target.closest('button');
        if (button?.type === 'submit' && form.contains(button) && !submitOnFinalEnter) {
          event.preventDefault();
          return;
        }
        // Outros botões focados mantêm seu comportamento nativo.
        if (button) return;
      }
      if (event.key === 'Backspace') {
        event.preventDefault();
        if(current>0){nav('question_back','keyboard');setActiveIndex(index => Math.max(0, index - 1));}
        else action?.onBack?.();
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
        const selected = selectShortcut(form.querySelector<HTMLElement>('.qa-step:not([hidden])'), event);
        if (selected && !selected.disabled) {
          event.preventDefault();
          methodRef.current='keyboard';
          selected.click(); // Dispara exatamente o mesmo onChange do clique do analista.
        }
      }
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [current, total, submitOnFinalEnter, onTelemetry, questionId, action?.busy, action?.onBack]);

  let questionIndex = -1;
  const navigation: QaNavigationValue = {
    canSubmit: total > 0 && current === total - 1,
    previous: current > 0 ? previous : undefined,
    next: current < total - 1 ? next : undefined,
    answered: stepInfo.answered,
  };
  return <form {...props} ref={formRef} tabIndex={-1} data-qa-progressive="true" data-qa-last={navigation.canSubmit ? 'true' : 'false'} data-qa-index={current}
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
      <ShortcutHint options={stepInfo.options} multiple={stepInfo.multiple}
        enter={current < total - 1 ? 'avança' : submitOnFinalEnter ? (action?.submitLabel === 'Próximo' ? 'avança' : 'salva') : undefined}
        canBack={current > 0 || Boolean(action?.onBack)}/>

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
    <div className="qa-footer">
      <QaNavigation.Provider value={navigation}>{actions.length ? actions : <TaskActionBar busy={false} showSubmit={false}/>}</QaNavigation.Provider>
    </div>
  </form>;
}

function ManualTaskForm({children, ...props}: FormHTMLAttributes<HTMLFormElement>) {
  const items = flattenNodes(children);
  const actions = items.filter(child => isValidElement(child) && child.type === TaskActionBar);
  const content = items.filter(child => !isValidElement(child) || child.type !== TaskActionBar);
  const action = isValidElement(actions[0]) ? actions[0].props as TaskActionBarProps : undefined;
  const formRef = useRef<HTMLFormElement>(null);
  const [info, setInfo] = useState({options:0, multiple:false});
  useEffect(() => {
    const current = shortcutInfo(formRef.current);
    setInfo(old => old.options === current.options && old.multiple === current.multiple ? old : current);
  });
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      const form = formRef.current;
      if (!form || !form.getClientRects().length || !form.closest('.page.active') || action?.busy ||
          event.altKey || event.ctrlKey || event.metaKey || event.isComposing || isEditing(event.target)) return;
      const target = event.target;
      const card = form.closest('.task-card-shell');
      if (target instanceof HTMLElement && target !== document.body && target !== document.documentElement && !(card || form)?.contains(target)) return;
      if (target instanceof HTMLElement && target.closest('[role="dialog"]') && target.closest('[role="dialog"]') !== card) return;
      if (event.key === 'Backspace' && action?.onBack) {event.preventDefault();action.onBack();return;}
      if (event.key === 'Enter' && action?.onAdvance && action.advanceReady && !(target instanceof HTMLElement && target.closest('button'))) {
        event.preventDefault();action.onAdvance();return;
      }
      if (/^[1-9]$/.test(event.key)) {
        const selected = selectShortcut(form, event);
        if (selected && !selected.disabled) {event.preventDefault();selected.click();}
      }
    };
    window.addEventListener('keydown',handle);
    return () => window.removeEventListener('keydown',handle);
  }, [action?.busy, action?.onBack, action?.onAdvance, action?.advanceReady]);
  return <form {...props} ref={formRef} data-qa-manual="true">
    <div className="qa-progress-header"><div className="qa-progress-title"><strong className="qa-progress-label">Análise</strong></div>
      <ShortcutHint options={info.options} multiple={info.multiple} enter={action?.onAdvance ? 'avança' : undefined} canBack={Boolean(action?.onBack)}/></div>
    <QaNavigation.Provider value={{canSubmit:true}}>
      <div className="task-form-content qa-form-content">{content}</div>
      <div className="qa-footer">{actions.length ? actions : <TaskActionBar busy={false} showSubmit={false}/>}</div>
    </QaNavigation.Provider>
  </form>;
}

export function TaskForm({ children, progressive = false, draftKey, stages, stageStates, dynamicStages, onPhaseEntered, onTelemetry, submitOnFinalEnter, ...props }: TaskFormProps) {
  if (progressive) return <ProgressiveTaskForm {...props} draftKey={draftKey} stages={stages} stageStates={stageStates} dynamicStages={dynamicStages} onPhaseEntered={onPhaseEntered} onTelemetry={onTelemetry} submitOnFinalEnter={submitOnFinalEnter}>{children}</ProgressiveTaskForm>;
  return <ManualTaskForm {...props}>{children}</ManualTaskForm>;
}
