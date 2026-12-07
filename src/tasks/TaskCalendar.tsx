import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { priorityLevel, taskTypeLabel, workItemKey, type WorkItem } from './model';
import './taskCalendar.css';

export type CalendarMode = 'weekly' | 'monthly';

const WEEKDAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const PRIORITY_LABEL = { high: 'Alta', medium: 'Média', low: 'Baixa' } as const;
const WEEK_LIMIT = 12;
const MONTH_LIMIT = 4;
const LANE_LIMIT = 60;

export const dayKey = (date: Date) => [
  date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0'),
].join('-');

// Calendar dates are operational scheduling, not changes to legal deadlines.
function validDay(value: unknown): string | null {
  if (!value) return null;
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const [y,m,d] = text.split('-').map(Number);
    const date = new Date(y,m-1,d);
    return dayKey(date) === text ? text : null;
  }
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : dayKey(date);
}

export function itemSchedule(item: WorkItem, today = dayKey(new Date())) {
  const metadata = item.process.source_metadata || {};
  const defense = ['defesa', 'contestacao'].includes(String(item.task.type).toLowerCase());
  const candidates = defense
    ? [item.process.received_at, metadata.received_at, item.process.created_at, item.task.created_at]
    : [item.process.deadline_at, metadata.operational_deadline, metadata.fatal_deadline, item.task.deadline_at];
  const original = candidates.map(validDay).find((value): value is string => value !== null) || null;
  const overdue = original !== null && original < today;
  return { date: overdue ? today : original || today, original, overdue };
}

export function itemDeadline(item: WorkItem): string {
  return itemSchedule(item).date;
}

const parseKey = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (date: Date, days: number) => { const next = new Date(date); next.setDate(next.getDate() + days); return next; };
const weekStart = (date: Date) => addDays(new Date(date.getFullYear(), date.getMonth(), date.getDate()), -((date.getDay() + 6) % 7));

export function calendarRange(mode: CalendarMode, anchor: Date) {
  if (mode === 'weekly') {
    const start = weekStart(anchor);
    const friday = addDays(start, 4);
    const month = (date: Date) => date.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
    const day = (date: Date) => String(date.getDate()).padStart(2, '0');
    const label = start.getMonth() === friday.getMonth()
      ? `${day(start)} – ${day(friday)} ${month(friday)} ${friday.getFullYear()}`
      : `${day(start)} ${month(start)} – ${day(friday)} ${month(friday)} ${friday.getFullYear()}`;
    return { start, end: addDays(start, 6), label };
  }
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const end = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  const label = start.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return { start, end, label: label.charAt(0).toUpperCase() + label.slice(1) };
}

export function shiftAnchor(mode: CalendarMode, anchor: Date, direction: -1 | 1) {
  return mode === 'weekly'
    ? addDays(anchor, 7 * direction)
    : new Date(anchor.getFullYear(), anchor.getMonth() + direction, 1);
}

function ItemButton({ item, selected, compact, onOpen }: { item: WorkItem; selected: boolean; compact?: boolean; onOpen: (item: WorkItem) => void }) {
  const priority = priorityLevel(item);
  const number = item.process.case_number || 'Processo sem número';
  const type = taskTypeLabel(item.task.type);
  const schedule = itemSchedule(item);
  return <button type="button" data-item-key={workItemKey(item)}
    className={`tcal-item ${priority} ${selected ? 'selected' : ''} ${compact ? 'compact' : ''} ${schedule.overdue ? 'tcal-overdue' : ''}`}
    aria-label={`Abrir ${number}, ${type}, prioridade ${PRIORITY_LABEL[priority]}${schedule.overdue ? ', em atraso' : ''}`}
    title={`${number} · ${type} · ${PRIORITY_LABEL[priority]}${schedule.overdue ? ' · Em atraso desde ' + schedule.original : ''}`}
    onClick={() => onOpen(item)}>
    <span className="tcal-item-main"><strong>{number}</strong>{compact ? null : <small>{type}</small>}</span>
    {schedule.overdue ? <span className="tcal-overdue-flag">Em atraso</span> : null}
    {!schedule.overdue && [0,6].includes(parseKey(schedule.date).getDay()) ? <small title="Data original do prazo">Prazo: {parseKey(schedule.date).toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'})}</small> : null}
    {compact ? null : <><span className="tcal-priority">{PRIORITY_LABEL[priority]}</span><ChevronRight className="tcal-item-arrow" size={14}/></>}
  </button>;
}

function DayItems({ id, items, limit, activeKey, compact, expanded, onToggle, onOpen }: {
  id: string; items: WorkItem[]; limit: number; activeKey: string | null; compact?: boolean;
  expanded: boolean; onToggle: (id: string) => void; onOpen: (item: WorkItem) => void;
}) {
  const [page, setPage] = useState(0);
  const pageSize = expanded ? LANE_LIMIT : limit;
  const lastPage = Math.max(0, Math.ceil(items.length / pageSize) - 1);
  const currentPage = expanded ? Math.min(page, lastPage) : 0;
  const shown = items.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  return <>
    {shown.map(item => <ItemButton key={workItemKey(item)} item={item} compact={compact} selected={workItemKey(item) === activeKey} onOpen={onOpen} />)}
    {expanded && lastPage > 0 ? <div className="tcal-pagination" aria-label="Páginas do dia">
      <button type="button" className="tcal-more" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Anterior</button>
      <small>{currentPage + 1} / {lastPage + 1}</small>
      <button type="button" className="tcal-more" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>Mais</button>
    </div> : null}
    {items.length > limit
      ? <button type="button" className="tcal-more" aria-expanded={expanded} onClick={() => { setPage(0); onToggle(id); }}>{expanded ? 'Mostrar menos' : `+${items.length - limit} mais`}</button>
      : null}
  </>;
}

export function TaskCalendar({ items, mode, anchor, activeKey, onModeChange, onAnchorChange, onOpen, actions, searching = false }: {
  searching?: boolean; actions?: ReactNode; items: WorkItem[]; mode: CalendarMode; anchor: Date; activeKey: string | null;
  onModeChange: (mode: CalendarMode) => void; onAnchorChange: (anchor: Date) => void; onOpen: (item: WorkItem) => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const toggle = (id: string) => setExpanded(current => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const range = useMemo(() => calendarRange(mode, anchor), [mode, anchor]);
  const startKey = dayKey(range.start);
  const endKey = dayKey(range.end);
  const todayKey = dayKey(new Date());

  const buckets = useMemo(() => {
    const byDay = new Map<string, WorkItem[]>();
    const before: WorkItem[] = [];
    let after = 0;
    for (const item of items) {
      const scheduled = itemSchedule(item, todayKey).date;
      const date = parseKey(scheduled);
      // Weekly remains a five-column view. Weekend deadlines appear on Friday, with original date retained.
      const key = mode === 'weekly' && [0,6].includes(date.getDay()) ? dayKey(addDays(date, date.getDay() === 0 ? -2 : -1)) : scheduled;
      if (key < startKey) before.push(item);
      else if (key > endKey) after += 1;
      else { const list = byDay.get(key); if (list) list.push(item); else byDay.set(key, [item]); }
    }
    return { byDay, before, after };
  }, [items, startKey, endKey, mode, todayKey]);

  const days = useMemo(() => {
    if (mode === 'weekly') return Array.from({ length: 5 }, (_, index) => addDays(range.start, index));
    const first = weekStart(range.start);
    const total = Math.ceil((((range.end.getTime() - first.getTime()) / 86400000) + 1) / 7) * 7;
    return Array.from({ length: total }, (_, index) => addDays(first, index));
  }, [mode, range]);

  const limit = mode === 'weekly' ? WEEK_LIMIT : MONTH_LIMIT;

  // Alternar Semana/Mês preserva a referência: a semana de origem é restaurada ao voltar.
  const weekAnchor = useRef<Date | null>(null);
  const switchMode = (next: CalendarMode) => {
    if (next === mode) return;
    if (next === 'monthly') { weekAnchor.current = anchor; onModeChange(next); return; }
    const kept = weekAnchor.current;
    onModeChange(next);
    if (kept && kept.getFullYear() === anchor.getFullYear() && kept.getMonth() === anchor.getMonth()) onAnchorChange(kept);
    else {
      const now = new Date();
      const current = anchor.getFullYear() === now.getFullYear() && anchor.getMonth() === now.getMonth();
      onAnchorChange(current ? now : new Date(anchor.getFullYear(), anchor.getMonth(), 1));
    }
  };
  const step = (direction: -1 | 1) => onAnchorChange(shiftAnchor(mode, anchor, direction));
  const showsToday = todayKey >= startKey && todayKey <= endKey;

  // Atalhos: S/M trocam a visão, ←/→ navegam, T volta a hoje. Ignorados em campos e janelas abertas.
  const keys = useRef({ switchMode, step, today: () => onAnchorChange(new Date()) });
  keys.current = { switchMode, step, today: () => onAnchorChange(new Date()) };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, select, textarea, [contenteditable="true"], [role="dialog"], [aria-modal="true"]')) return;
      if (document.querySelector('[aria-modal="true"]') || !document.getElementById('tarefas')?.classList.contains('active')) return;
      const key = event.key.toLowerCase();
      if (key === 's') keys.current.switchMode('weekly');
      else if (key === 'm') keys.current.switchMode('monthly');
      else if (key === 't') keys.current.today();
      else if (event.key === 'ArrowLeft') keys.current.step(-1);
      else if (event.key === 'ArrowRight') keys.current.step(1);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return <section className={`tcal tcal-${mode}`} aria-label="Distribuição das tarefas">
    <header className="tcal-toolbar">
      <div className="tcal-period" role="group" aria-label="Período do calendário">
        <div className={`tcal-modes tcal-switch is-${mode}`} role="group" aria-label="Modo de visualização" title="Atalhos: S semana · M mês">
          <span className="tcal-switch-thumb" aria-hidden="true"/>
          <button type="button" aria-pressed={mode === 'weekly'} aria-keyshortcuts="S" className={mode === 'weekly' ? 'active' : ''} onClick={() => switchMode('weekly')}>Semana</button>
          <button type="button" aria-pressed={mode === 'monthly'} aria-keyshortcuts="M" className={mode === 'monthly' ? 'active' : ''} onClick={() => switchMode('monthly')}>Mês</button>
        </div>
        <div className="tcal-nav">
          <button type="button" aria-keyshortcuts="ArrowLeft" aria-label={mode === 'weekly' ? 'Semana anterior' : 'Mês anterior'} onClick={() => step(-1)}><ChevronLeft size={15} /></button>
          <strong aria-live="polite">{range.label}</strong>
          <button type="button" aria-keyshortcuts="ArrowRight" aria-label={mode === 'weekly' ? 'Próxima semana' : 'Próximo mês'} onClick={() => step(1)}><ChevronRight size={15} /></button>
          {showsToday ? null : <button type="button" className="tcal-today" aria-keyshortcuts="T" onClick={() => onAnchorChange(new Date())}>Hoje</button>}
        </div>
      </div>
      {actions}
    </header>

    <div className="tcal-scroll">
      {searching ? <section className="tcal-search-results" aria-label="Resultados da busca">
        <header><strong>Resultados da busca</strong><span>{items.length} {items.length === 1 ? 'prazo' : 'prazos'} · todos os períodos</span></header>
        {items.length ? <div className="tcal-search-list"><DayItems id="search" items={items} limit={LANE_LIMIT} activeKey={activeKey} expanded={expanded.has('search')} onToggle={toggle} onOpen={onOpen}/></div> : <p>Nenhum prazo encontrado nos filtros atuais.</p>}
      </section> : <>{mode === 'weekly' ? <div className="tcal-kanban-scroll">
        <div className="tcal-kanban" aria-label={range.label}>
          {days.map((date, index) => {
            const key = dayKey(date);
            const rows = buckets.byDay.get(key) || [];
            const today = key === todayKey;
            return <section key={key} className={`tcal-kanban-column ${today ? 'today' : ''}`} aria-label={date.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}>
              <header className="tcal-kanban-heading">
                <div><strong>{WEEKDAYS[index]}</strong><span className="tcal-kanban-date">{date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</span>{today ? <span className="tcal-today-label">Hoje</span> : null}</div>
                <span className="tcal-kanban-count" aria-label={`${rows.length} pendências`}>{rows.length}</span>
              </header>
              <div className="tcal-kanban-items">
                {rows.length ? <DayItems id={key} items={rows} limit={limit} activeKey={activeKey} expanded={expanded.has(key)} onToggle={toggle} onOpen={onOpen}/> : null}
              </div>
            </section>;
          })}
        </div>
      </div> : <div className="tcal-grid" role="grid" aria-label={range.label}>
        {WEEKDAYS.map(name => <div key={name} className="tcal-weekday" role="columnheader">{name}</div>)}
        {days.map(date => {
          const key = dayKey(date);
          const outside = key < startKey || key > endKey;
          const dayItems = outside ? [] : buckets.byDay.get(key) || [];
          return <div key={key} role="gridcell" className={`tcal-day ${key === todayKey ? 'today' : ''} ${outside ? 'outside' : ''}`}>
            <div className="tcal-day-head"><span>{date.getDate()}{date.getDate() === 1 ? ` ${date.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}` : ''}</span>{dayItems.length ? <em>{dayItems.length}</em> : null}</div>
            <div className="tcal-day-items"><DayItems id={key} items={dayItems} limit={limit} compact activeKey={activeKey} expanded={expanded.has(key)} onToggle={toggle} onOpen={onOpen}/></div>
          </div>;
        })}
      </div>}

      {buckets.before.length ? <section className="tcal-lane overdue" aria-label="Anteriores ao período">
        <h3>Anteriores <em>{buckets.before.length}</em></h3>
        <div><DayItems id="before" items={buckets.before} limit={LANE_LIMIT} activeKey={activeKey} expanded={expanded.has('before')} onToggle={toggle} onOpen={onOpen} /></div>
      </section> : null}
      </>}
    </div>
  </section>;
}
