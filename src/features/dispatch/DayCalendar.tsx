import * as React from 'react';
import { CalendarDays, Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { Card } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import type { Dispatch, DispatchPlan } from '@/domain/types';
import { costOf, monthOf, plansFor } from '@/lib/dispatch';
import { fmtBRL, fmtInt } from '@/lib/metrics';
import { MONTHS, WEEKDAYS, WEEKDAYS_SHORT, addDays, isWeekend, monthGrid, shiftMonth, weekdayOf } from '@/lib/time';
import { cn } from '@/lib/utils';

/** Resumo de um dia do calendário de disparos. */
export interface CalendarDay {
  date: string; api: number; evolution: number; spent: number;
  planned: number; done: number; extra: number;
}

/** Monta o resumo de cada dia da grade (segunda a domingo, 5 ou 6 semanas). */
export function calendarDays(plans: DispatchPlan[], dispatches: Dispatch[], month: string): CalendarDay[] {
  const grid = monthGrid(month);
  const weeks = grid.slice(35).every((d) => d.slice(0, 7) !== month.slice(0, 7)) ? grid.slice(0, 35) : grid;
  const byDate = new Map<string, Dispatch[]>();
  for (const d of dispatches) { const l = byDate.get(d.date); if (l) l.push(d); else byDate.set(d.date, [d]); }
  return weeks.map((date) => {
    const ds = byDate.get(date) ?? [];
    const dayPlans = plansFor(plans, date);
    const done = dayPlans.filter((p) => ds.some((d) => d.plan_id === p.id)).length;
    return {
      date,
      api: ds.filter((d) => d.channel === 'api').reduce((s, d) => s + d.leads, 0),
      evolution: ds.filter((d) => d.channel === 'evolution').reduce((s, d) => s + d.leads, 0),
      spent: ds.reduce((s, d) => s + costOf(d), 0),
      planned: dayPlans.length, done,
      extra: ds.filter((d) => !d.plan_id || !dayPlans.some((p) => p.id === d.plan_id)).length,
    };
  });
}

const compact = (n: number) => (n >= 10000 ? `${(n / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil` : n >= 1000 ? `${(n / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : fmtInt(n));
const brlShort = (v: number) => (v >= 1000 ? `R$ ${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : fmtBRL(v).replace(',00', ''));

/**
 * Calendário do mês: cada dia mostra os leads disparados (API e Evolution), o gasto e se a rotina foi registrada.
 * Clicar num dia abre a rotina daquele dia. Sábado e domingo ficam apagados (a rotina vai de segunda a sexta).
 */
export function DayCalendar({ plans, dispatches, selected, today, onSelect }: {
  plans: DispatchPlan[]; dispatches: Dispatch[]; selected: string; today: string; onSelect: (date: string) => void;
}) {
  const month = monthOf(selected);
  const days = React.useMemo(() => calendarDays(plans, dispatches, month), [plans, dispatches, month]);
  const inMonth = days.filter((d) => d.date.slice(0, 7) === month.slice(0, 7));
  const totals = inMonth.reduce((t, d) => ({ api: t.api + d.api, evo: t.evo + d.evolution, spent: t.spent + d.spent }), { api: 0, evo: 0, spent: 0 });
  const max = Math.max(1, ...inMonth.map((d) => d.api + d.evolution));
  const label = `${MONTHS[Number(month.slice(5, 7)) - 1]} de ${month.slice(0, 4)}`.replace(/^./, (c) => c.toUpperCase());
  const grid = React.useRef<HTMLDivElement>(null);

  // Setas do teclado andam pelos dias (padrão de grade de datas).
  function onKey(e: React.KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = addDays(selected, step);
    onSelect(next);
    requestAnimationFrame(() => grid.current?.querySelector<HTMLButtonElement>(`[data-date="${next}"]`)?.focus());
  }

  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border/70 bg-surface-2 text-gold" aria-hidden><CalendarDays size={16} /></span>
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold tracking-wide">{label}</h2>
            <p className="text-xs text-muted tabular-nums">{fmtInt(totals.api + totals.evo)} leads no mês · {fmtBRL(totals.spent)} gastos</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Mês anterior do calendário" onClick={() => onSelect(shiftMonth(month, -1))}><ChevronLeft size={18} /></Button>
          <Button variant="ghost" size="icon" aria-label="Próximo mês do calendário" onClick={() => onSelect(shiftMonth(month, 1))}><ChevronRight size={18} /></Button>
        </div>
      </div>

      <div className="px-3 pb-4 pt-3 sm:px-5">
        <div className="grid grid-cols-7 gap-1 pb-1.5 text-center text-[10px] font-semibold uppercase tracking-[.14em] text-muted" aria-hidden>
          {[1, 2, 3, 4, 5, 6, 0].map((w) => <span key={w} className={cn(w === 0 || w === 6 ? 'opacity-50' : '')}>{WEEKDAYS_SHORT[w]}</span>)}
        </div>
        <div ref={grid} role="group" aria-label={`Calendário de disparos de ${label}`} className="grid grid-cols-7 gap-1" onKeyDown={onKey}>
          {days.map((d, i) => <DayCell key={d.date} d={d} i={i} month={month} today={today} selected={selected} max={max} onSelect={onSelect} />)}
        </div>
        <ul className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-muted" aria-label="Legenda do calendário">
          <li className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[rgb(var(--chart-1))]" aria-hidden />API (com custo)</li>
          <li className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[rgb(var(--chart-2))]" aria-hidden />Evolution (sem custo)</li>
          <li className="flex items-center gap-1.5"><Check size={12} className="text-success" aria-hidden />Rotina registrada</li>
          <li className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-orange" aria-hidden />Falta registrar</li>
        </ul>
      </div>
    </Card>
  );
}

function DayCell({ d, i, month, today, selected, max, onSelect }: { d: CalendarDay; i: number; month: string; today: string; selected: string; max: number; onSelect: (date: string) => void }) {
  const out = d.date.slice(0, 7) !== month.slice(0, 7);
  const weekend = isWeekend(d.date);
  const isToday = d.date === today;
  const isSel = d.date === selected;
  const past = d.date <= today;
  const leads = d.api + d.evolution;
  const pending = past && !weekend ? d.planned - d.done : 0;
  const complete = d.planned > 0 && d.done === d.planned;
  const heat = leads ? 0.05 + 0.17 * (leads / max) : 0;
  const day = Number(d.date.slice(8));
  const desc = [
    `${WEEKDAYS[weekdayOf(d.date)]}, ${day} de ${MONTHS[Number(d.date.slice(5, 7)) - 1]}`,
    leads ? `${fmtInt(d.api)} leads pela API e ${fmtInt(d.evolution)} pela Evolution, ${fmtBRL(d.spent)} gastos` : 'nenhum disparo registrado',
    d.planned ? (past ? `${d.done} de ${d.planned} da rotina registrados` : `${d.planned} previstos na rotina`) : '',
    d.extra ? `${d.extra} avulso(s)` : '',
  ].filter(Boolean).join('; ');

  return (
    <button type="button" data-date={d.date} onClick={() => onSelect(d.date)} aria-label={desc} aria-pressed={isSel}
      tabIndex={isSel ? 0 : -1}
      style={{ ['--i' as string]: Math.min(i, 41) * 0.25, backgroundColor: heat ? `rgb(var(--gold-300) / ${heat.toFixed(3)})` : undefined }}
      className={cn('fx-rise group relative flex min-h-[54px] min-w-0 overflow-hidden flex-col rounded-xl border p-1.5 text-left transition sm:min-h-[92px] sm:p-2',
        'hover:-translate-y-px hover:border-gold-300/50 focus-visible:z-10',
        isSel ? 'border-gold-300 shadow-[0_0_0_1px_rgb(var(--gold-300)),0_10px_24px_-14px_rgb(var(--gold-300)/.8)]' : 'border-border/60',
        !heat && (weekend ? 'bg-transparent' : 'bg-surface-2/40'),
        out && 'opacity-35', weekend && !out && !leads && 'opacity-60')}>
      <span className="flex items-start justify-between gap-1">
        <span className={cn('grid h-6 min-w-6 place-items-center rounded-full px-1 text-xs font-semibold tabular-nums',
          isToday ? 'bg-gold-gradient on-gold' : isSel ? 'text-gold' : 'text-fg/90')}>{day}</span>
        {complete ? <Check size={14} className="mt-0.5 text-success" aria-hidden />
          : pending > 0 ? <span className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-orange" aria-hidden><i className="h-1.5 w-1.5 rounded-full bg-orange" /><span className="hidden sm:inline">{pending}</span></span>
          : !past && d.planned > 0 && !weekend ? <span className="mt-1 hidden whitespace-nowrap text-[10px] text-muted sm:inline" aria-hidden>{d.planned} prev.</span> : null}
      </span>
      {leads > 0 && (
        <span className="mt-auto space-y-1" aria-hidden>
          {/* Barra empilhada API/Evolution (proporção do dia) */}
          <span className="flex h-1 w-full overflow-hidden rounded-full bg-surface-3/70">
            <span className="bg-[rgb(var(--chart-1))]" style={{ width: `${(d.api / leads) * 100}%` }} />
            <span className="bg-[rgb(var(--chart-2))]" style={{ width: `${(d.evolution / leads) * 100}%` }} />
          </span>
          <span className="hidden truncate whitespace-nowrap text-[11px] font-semibold leading-tight tabular-nums text-fg sm:block">{compact(leads)}<span className="hidden font-normal text-muted 2xl:inline"> leads</span></span>
          <span className="hidden truncate whitespace-nowrap text-[10px] leading-tight tabular-nums text-muted sm:block">{d.spent > 0 ? brlShort(d.spent) : 'sem custo'}</span>
        </span>
      )}
    </button>
  );
}
