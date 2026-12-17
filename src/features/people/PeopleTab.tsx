import * as React from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, Lock, MessageSquarePlus, Pencil, Trophy } from 'lucide-react';
import { useCollection } from '@/data/store';
import { useInstitutions } from '@/app/hooks';
import { useScope } from '@/app/scope';
import { Badge, DemoBadge, Segmented, colorVars } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/dialog';
import { InstitutionBadge } from '@/components/domain/Institution';
import { Ring, Sparkline } from '@/components/ui/fx';
import { NumbersReading } from '@/features/metrics/NumbersReading';
import type { Feedback, Institution, Person, PersonCall } from '@/domain/types';
import { callSummary, goalFor, STATUS_LABEL, type CallSummary } from '@/lib/calls';
import { addMonths, conversion, ticket, fmtBRL, fmtInt, fmtPct, monthKey, periodMonths, totals } from '@/lib/metrics';
import { displayName, displayRole, feedbackState, initials, personMonth, type FeedbackState, type PersonMonth } from '@/lib/people';
import { addDays, fmtDate, MONTHS, todayISO } from '@/lib/time';
import { cn } from '@/lib/utils';

/**
 * Aba "Pessoas" de Equipes: cartões com os números do mês, ligações × meta, situação do feedback,
 * ranking do mês, filtro por BU, ordenação e ficha lateral ao clicar.
 */

type Sort = 'nome' | 'matriculas' | 'conversao' | 'ligacoes';
const SORTS: { value: Sort; label: string }[] = [
  { value: 'nome', label: 'Nome (A–Z)' }, { value: 'matriculas', label: 'Mais vendas' },
  { value: 'conversao', label: 'Maior conversão' }, { value: 'ligacoes', label: 'Mais ligações' },
];
const FB_LABEL: Record<FeedbackState, string> = {
  sem: 'Sem feedback', aberto: 'Feedback em aberto', em_acompanhamento: 'Em acompanhamento', concluido: 'Plano concluído', atrasado: 'Sem conversa recente',
};
const FB_CLS: Record<FeedbackState, string> = {
  sem: 'border-orange/50 bg-orange/10 text-orange', atrasado: 'border-orange/50 bg-orange/10 text-orange',
  aberto: 'border-gold-300/50 bg-gold-300/10 text-gold', em_acompanhamento: 'border-info/50 bg-info/10 text-info', concluido: 'border-success/50 bg-success/10 text-success',
};
const monthName = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1];
/** Valor curto para caber em cima da barra: 108 mil, 41,1 mil, 1.279. */
const money = (v: number) => (v >= 100000 ? `${Math.round(v / 1000)} mil` : v >= 10000 ? `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : Math.round(v).toLocaleString('pt-BR'));
const brlShort = (v: number | null) => (v == null ? '—' : v >= 10000 ? `R$ ${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : fmtBRL(v));

interface Row {
  p: Person; name: string; role: string; color: string | null;
  pm: PersonMonth; calls: CallSummary; last30: (number | null)[];
  fb: { state: FeedbackState; days: number | null }; feedbacks: Feedback[];
}

export function PeopleTab({ people, restricted, onFeedback, onEdit, onUnlock }: {
  people: Person[]; restricted: boolean; onFeedback: (p: Person) => void; onEdit: (p: Person) => void; onUnlock: () => void;
}) {
  const metrics = useCollection('person_metrics');
  const calls = useCollection('person_calls');
  const goals = useCollection('call_goals');
  const feedbacks = useCollection('feedbacks');
  const { byId, active } = useInstitutions();
  const { matches } = useScope();
  const today = todayISO();
  const month = monthKey(today);
  const [bu, setBu] = React.useState<string>('todas');
  const [sort, setSort] = React.useState<Sort>('nome');
  const [open, setOpen] = React.useState<string | null>(null);
  const acronyms = React.useMemo(() => active.flatMap((i) => [i.code, i.name]).filter(Boolean) as string[], [active]);

  const rows: Row[] = React.useMemo(() => {
    const days = Array.from({ length: 30 }, (_, i) => addDays(today, i - 29));
    return people.map((p) => {
      const insts = p.institution_ids.filter((i) => matches(i));
      const entries = metrics.items.filter((e) => e.person_id === p.id && matches(e.institution_id));
      const pc = calls.items.filter((c) => c.person_id === p.id && matches(c.institution_id));
      const g = insts.map((i) => goalFor(goals.items, p.id, i, month)?.goal ?? 0).reduce((s, v) => s + v, 0);
      const byDay = new Map<string, number>();
      for (const c of pc) byDay.set(c.date, (byDay.get(c.date) ?? 0) + c.calls);
      const fbs = feedbacks.items.filter((f) => f.person_id === p.id).sort((a, b) => b.date.localeCompare(a.date));
      const firstColor = p.institution_ids.map((i) => byId[i]).find((i): i is Institution => !!i)?.color ?? null;
      return {
        p, name: displayName(p.name), role: displayRole(p.role, acronyms), color: firstColor,
        pm: personMonth(entries, month), calls: callSummary(pc as PersonCall[], g || null, month, today),
        last30: days.map((d) => byDay.get(d) ?? null), fb: feedbackState(fbs, today), feedbacks: fbs,
      };
    });
  }, [people, metrics.items, calls.items, goals.items, feedbacks.items, byId, acronyms, matches, month, today]);

  // Ranking: um mês só para todos (o atual; se ninguém lançou ainda, o anterior).
  const anyCur = rows.some((r) => metrics.items.some((e) => e.person_id === r.p.id && e.month === month && matches(e.institution_id)));
  const rankMonth = anyCur ? month : addMonths(month, -1);
  const ranking = rows.filter((r) => r.p.active).map((r) => {
    const t = totals(metrics.items.filter((e) => e.person_id === r.p.id && matches(e.institution_id)), rankMonth);
    return { r, enrollments: t?.enrollments ?? 0, conv: conversion(t) };
  }).filter((x) => x.enrollments > 0).sort((a, b) => b.enrollments - a.enrollments || (b.conv ?? 0) - (a.conv ?? 0)).slice(0, 3);

  const buOptions = active.filter((i) => matches(i.id) && people.some((p) => p.institution_ids.includes(i.id)));
  const key: Record<Sort, (r: Row) => number> = {
    nome: () => 0, matriculas: (r) => r.pm.cur?.enrollments ?? -1, conversao: (r) => r.pm.conversion ?? -1, ligacoes: (r) => r.calls.total,
  };
  const list = rows.filter((r) => bu === 'todas' || r.p.institution_ids.includes(bu))
    .sort((a, b) => (Number(b.p.active) - Number(a.p.active)) || (sort === 'nome' ? a.name.localeCompare(b.name, 'pt-BR') : key[sort](b) - key[sort](a) || a.name.localeCompare(b.name, 'pt-BR')));
  const sel = rows.find((r) => r.p.id === open) ?? null;

  return (
    <div className="space-y-4">
      {ranking.length > 0 && (
        <section aria-label={`Ranking de ${monthName(rankMonth)}`} className="grid gap-3 sm:grid-cols-3 [&>*]:min-w-0">
          {ranking.map(({ r, enrollments, conv }, i) => (
            <button key={r.p.id} type="button" onClick={() => setOpen(r.p.id)} style={{ ['--i' as string]: i }}
              className={cn('card fx-rise flex items-center gap-3 p-4 text-left transition hover:-translate-y-px',
                i === 0 && 'border-gold-300/60 bg-[radial-gradient(260px_120px_at_0%_0%,rgb(var(--gold-300)/.16),transparent_70%)]')}>
              <span className={cn('w-9 shrink-0 font-display text-3xl leading-none', i === 0 ? 'text-gold' : 'text-muted')}>{i + 1}<sup className="font-sans text-xs font-bold">º</sup></span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 truncate font-semibold">{i === 0 && <Trophy size={14} className="shrink-0 text-gold" aria-hidden />}{r.name}</span>
                <span className="block truncate text-xs text-muted">{i === 0 ? `Destaque de ${monthName(rankMonth)}` : monthName(rankMonth).replace(/^./, (c) => c.toUpperCase())} · conv. {fmtPct(conv)}</span>
              </span>
              <span className="text-right"><span className="block font-display text-2xl leading-none tabular-nums">{enrollments}</span><span className="text-[11px] text-muted">vendas</span></span>
            </button>
          ))}
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {buOptions.length > 1 && (
          <div role="radiogroup" aria-label="Filtrar por BU" className="flex flex-wrap gap-1.5">
            {[{ id: 'todas', name: 'Todas', color: null as string | null }, ...buOptions].map((o) => (
              <button key={o.id} role="radio" aria-checked={bu === o.id} type="button" onClick={() => setBu(o.id)}
                className={cn('rounded-full border px-3 py-1 text-xs font-semibold transition', bu === o.id ? 'border-gold-300/60 bg-gold-300/10 text-fg' : 'border-border/70 bg-surface text-muted hover:text-fg')}>{o.name}</button>
            ))}
          </div>
        )}
        {restricted && (
          <button type="button" onClick={onUnlock} className="flex items-center gap-1.5 rounded-full border border-border/70 px-3 py-1 text-xs text-muted transition hover:text-fg">
            <Lock size={12} aria-hidden />Desbloquear para ver a situação dos feedbacks
          </button>
        )}
        <label className="ml-auto flex items-center gap-2 text-xs text-muted">Ordenar
          <select className="field h-8 w-auto py-0 text-xs" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </label>
      </div>

      <ul className="grid gap-3 lg:grid-cols-2 [&>*]:min-w-0">
        {list.map((r, i) => (
          <li key={r.p.id} style={{ ['--i' as string]: Math.min(i, 10) }} className={cn('card fx-rise p-4', !r.p.active && 'opacity-60')}>
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => setOpen(r.p.id)} aria-label={`Abrir ficha de ${r.name}`} className="group flex min-w-0 flex-1 items-center gap-3 text-left">
                <Avatar row={r} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold leading-snug group-hover:text-gold sm:truncate">{r.name}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                    <span>{r.role || 'Função não informada'}{!r.p.active && ' · inativa'}</span>
                    {r.p.institution_ids.map((id) => <InstitutionBadge key={id} id={id} />)}
                    {r.p.is_demo && <DemoBadge />}
                  </span>
                </span>
              </button>
              <CallsRing s={r.calls} />
              <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label={`Dar feedback para ${r.name}`} title="Dar feedback" onClick={() => onFeedback(r.p)}><MessageSquarePlus size={16} /></Button>
              <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label={`Editar ${r.name}`} title="Editar" onClick={() => onEdit(r.p)}><Pencil size={15} /></Button>
            </div>

            <MonthNumbers pm={r.pm} current={month} />

            {r.last30.filter((v) => v != null).length >= 2 && (
              <div className="mt-3 flex items-center gap-3 text-[11px] text-muted">
                <span className="shrink-0">Ligações · 30 dias</span>
                <Sparkline values={r.last30} className="h-6 min-w-0 flex-1" label={`Ligações de ${r.name} nos últimos 30 dias`} />
              </div>
            )}

            {!restricted && (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <span className={cn('chip font-semibold', FB_CLS[r.fb.state])}>{FB_LABEL[r.fb.state]}</span>
                <span className="text-muted">{r.fb.state === 'sem' ? 'nenhuma conversa registrada' : r.fb.state === 'atrasado' ? `há ${r.fb.days} dias sem conversa` : r.fb.days === 0 ? 'última conversa hoje' : `última há ${r.fb.days} ${r.fb.days === 1 ? 'dia' : 'dias'}`}</span>
              </div>
            )}
          </li>
        ))}
      </ul>
      {list.length === 0 && <p className="text-sm text-muted">Ninguém nesta BU.</p>}

      <PersonSheet row={sel} restricted={restricted} today={today} onClose={() => setOpen(null)}
        onFeedback={(p) => { setOpen(null); onFeedback(p); }} onEdit={(p) => { setOpen(null); onEdit(p); }} />
    </div>
  );
}

function Avatar({ row, size = 44 }: { row: Row; size?: number }) {
  return (
    <span aria-hidden className={cn('relative grid shrink-0 place-items-center rounded-full font-bold', row.color ? 'avatar-color' : 'bg-surface-3 text-gold')}
      style={{ width: size, height: size, fontSize: size * 0.34, ...(row.color ? colorVars(row.color) : {}) }}>
      {initials(row.p.name)}
      <i className={cn('absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-surface', row.p.active ? 'bg-success' : 'bg-muted')} title={row.p.active ? 'Ativa' : 'Inativa'} />
    </span>
  );
}

function CallsRing({ s, size = 46 }: { s: CallSummary; size?: number }) {
  if (s.goal == null) {
    if (!s.total) return null;
    return <span className="hidden shrink-0 text-right text-[11px] leading-tight text-muted sm:block"><b className="block text-sm text-fg tabular-nums">{fmtInt(s.total)}</b>ligações</span>;
  }
  return (
    <span className="shrink-0" title={`${fmtInt(s.total)} de ${fmtInt(s.goal)} ligações no mês · ${STATUS_LABEL[s.status]}`}>
      <Ring value={s.total / s.goal} size={size} label={`${fmtInt(s.total)} de ${fmtInt(s.goal)} ligações no mês`}>
        <span className="flex flex-col items-center leading-none"><span className="text-[10px]">{fmtInt(s.total)}</span><span className="text-[8px] font-normal text-muted">/{fmtInt(s.goal)}</span></span>
      </Ring>
    </span>
  );
}

function Delta({ cur, prev }: { cur: number | undefined; prev: number | undefined }) {
  if (cur == null || prev == null) return null;
  const d = cur - prev;
  if (d === 0) return <span className="ml-1 text-[11px] text-muted" title="Igual ao mês anterior">=</span>;
  return (
    <span className={cn('ml-1 inline-flex items-center text-[11px] font-semibold', d > 0 ? 'text-success' : 'text-danger')} title={`${d > 0 ? '+' : ''}${d} em relação ao mês anterior`}>
      {d > 0 ? <ArrowUp size={11} aria-hidden /> : <ArrowDown size={11} aria-hidden />}{Math.abs(d)}
      <span className="sr-only"> {d > 0 ? 'a mais' : 'a menos'} que no mês anterior</span>
    </span>
  );
}

function MonthNumbers({ pm, current }: { pm: PersonMonth; current: string }) {
  if (!pm.cur) return <p className="mt-3 border-t border-border/60 pt-3 text-xs text-muted">Sem números lançados em {monthName(current)} (aba Números).</p>;
  return (
    <div className="mt-3 border-t border-border/60 pt-3">
      {pm.month !== current && <p className="mb-1.5 text-[11px] text-muted">Números de {monthName(pm.month)} ({monthName(current)} ainda sem lançamento)</p>}
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
        <div><dt className="text-[11px] text-muted">Leads</dt><dd className="font-bold tabular-nums">{fmtInt(pm.cur.leads)}</dd></div>
        <div><dt className="text-[11px] text-muted">Vendas</dt><dd className="font-bold tabular-nums">{fmtInt(pm.cur.enrollments)}<Delta cur={pm.cur.enrollments} prev={pm.prev?.enrollments} /></dd></div>
        <div><dt className="text-[11px] text-muted">Conversão</dt><dd className="font-bold tabular-nums">{fmtPct(pm.conversion)}</dd></div>
        <div><dt className="text-[11px] text-muted">Faturamento</dt><dd className="font-bold tabular-nums">{brlShort(pm.cur.revenue)}</dd></div>
      </dl>
    </div>
  );
}

function PersonSheet({ row, restricted, today, onClose, onFeedback, onEdit }: {
  row: Row | null; restricted: boolean; today: string; onClose: () => void; onFeedback: (p: Person) => void; onEdit: (p: Person) => void;
}) {
  const metrics = useCollection('person_metrics');
  const [chart, setChart] = React.useState<'vendas' | 'faturamento' | 'ticket'>('vendas');
  const { matches } = useScope();
  // Mantém o último conteúdo enquanto o painel fecha (animação).
  const last = React.useRef<Row | null>(null);
  if (row) last.current = row;
  const r = row ?? last.current;
  if (!r) return null;
  const months = periodMonths(today, 5);
  const entries = metrics.items.filter((e) => e.person_id === r.p.id && matches(e.institution_id));
  const hist = months.map((m) => ({ m, t: totals(entries, m) }));
  const val = (t: ReturnType<typeof totals>) => (!t ? null : chart === 'vendas' ? t.enrollments : chart === 'faturamento' ? t.revenue : ticket(t));
  const max = Math.max(1, ...hist.map((h) => val(h.t) ?? 0));
  const sum = hist.reduce((a, { t }) => (t ? { sales: a.sales + t.enrollments, leads: a.leads + t.leads, revenue: t.revenue == null ? a.revenue : (a.revenue ?? 0) + t.revenue } : a), { sales: 0, leads: 0, revenue: null as number | null });
  const any = hist.some((h) => h.t);
  const s = r.calls;

  return (
    <Sheet open={!!row} onOpenChange={(o) => !o && onClose()} title={r.name} description={r.role || 'Função não informada'} header={<Avatar row={r} size={48} />}
      footer={<>
        <Button asChild variant="ghost" size="sm"><Link to={`/equipes/${r.p.id}`}>Página completa</Link></Button>
        <Button variant="secondary" size="sm" onClick={() => onEdit(r.p)}><Pencil size={14} />Editar</Button>
        <Button size="sm" onClick={() => onFeedback(r.p)}><MessageSquarePlus size={14} />Dar feedback</Button>
      </>}>
      <div className="flex flex-wrap gap-1.5">{r.p.institution_ids.map((id) => <InstitutionBadge key={id} id={id} />)}{!r.p.active && <Badge>Inativa</Badge>}</div>

      <section aria-label="Números dos últimos 6 meses" className="mt-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="eyebrow">Últimos 6 meses</h3>
          <Segmented label="Gráfico" value={chart} onChange={setChart} options={[{ value: 'vendas', label: 'Vendas' }, { value: 'faturamento', label: 'Faturamento' }, { value: 'ticket', label: 'Ticket' }]} />
        </div>
        {any && (
          <dl className="mb-2 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-surface-2 p-2"><dt className="text-[10px] text-muted">Vendas</dt><dd className="font-bold tabular-nums">{fmtInt(sum.sales)}</dd></div>
            <div className="rounded-xl bg-surface-2 p-2"><dt className="text-[10px] text-muted">Faturamento</dt><dd className="font-bold tabular-nums">{brlShort(sum.revenue)}</dd></div>
            <div className="rounded-xl bg-surface-2 p-2"><dt className="text-[10px] text-muted">Ticket médio</dt><dd className="font-bold tabular-nums">{sum.revenue != null && sum.sales ? fmtBRL(sum.revenue / sum.sales) : '—'}</dd></div>
          </dl>
        )}
        <div className="grid h-32 grid-cols-6 items-end gap-2 pt-5">
          {hist.map(({ m, t }) => {
            const v = val(t);
            return (
              <div key={m} className="relative flex h-full flex-col justify-end">
                {v != null ? (
                  <div className="fx-grow relative rounded-t-md rounded-b-sm bg-gradient-to-b from-gold-300 to-gold-700" style={{ height: `${Math.max(6, (v / max) * 100)}%` }}>
                    <span className="absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap text-center text-[11px] font-semibold tabular-nums">{chart === 'vendas' ? v : money(v)}</span>
                  </div>
                ) : <div className="h-1 rounded bg-surface-3" title="Sem lançamento" />}
              </div>
            );
          })}
        </div>
        <div className="mt-1.5 grid grid-cols-6 gap-2 text-center text-[10px] text-muted">
          {hist.map(({ m, t }) => <span key={m}><span className="block">{monthName(m).slice(0, 3)}</span><span className="tabular-nums">{t ? fmtPct(conversion(t)) : '—'}</span></span>)}
        </div>
        <p className="mt-1 text-[11px] text-muted">{chart === 'vendas' ? 'Barras: vendas no mês.' : chart === 'faturamento' ? 'Barras: faturamento no mês (R$).' : 'Barras: ticket médio no mês (faturamento ÷ vendas).'} Embaixo: conversão.</p>
      </section>

      <NumbersReading mine={entries} all={metrics.items.filter((e) => matches(e.institution_id))} month={monthKey(today)} />

      <section aria-label="Ligações do mês" className="mt-6">
        <h3 className="eyebrow mb-3">Ligações de {monthName(today)}</h3>
        <div className="flex items-center gap-4">
          {s.goal != null ? <Ring value={s.total / s.goal} size={64} stroke={6} label={`${fmtInt(s.total)} de ${fmtInt(s.goal)} ligações`}><span className="text-xs">{Math.round((s.total / s.goal) * 100)}%</span></Ring> : null}
          <div className="min-w-0 flex-1 text-sm">
            <p><strong className="tabular-nums">{fmtInt(s.total)}</strong> ligações{s.goal != null && <> de <strong className="tabular-nums">{fmtInt(s.goal)}</strong></>}</p>
            <p className="text-xs text-muted">{STATUS_LABEL[s.status]}{s.perDayNeeded != null && ` · faltam ${fmtInt(s.perDayNeeded)} por dia útil`}</p>
            {r.last30.filter((v) => v != null).length >= 2 && <Sparkline values={r.last30} className="mt-2 h-8 w-full" label="Ligações nos últimos 30 dias" />}
          </div>
        </div>
      </section>

      {!restricted && (
        <section aria-label="Feedbacks" className="mt-6">
          <h3 className="eyebrow mb-3">Feedbacks</h3>
          {r.feedbacks.length === 0 ? <p className="text-sm text-muted">Nenhum feedback registrado.</p> : (
            <ol className="space-y-3 border-l-2 border-border/70 pl-4">
              {r.feedbacks.slice(0, 4).map((f) => (
                <li key={f.id} className="relative text-sm">
                  <i className="absolute -left-[22px] top-1.5 h-2.5 w-2.5 rounded-full bg-gold-300" aria-hidden />
                  <p className="text-xs text-muted">{fmtDate(f.date)} · {f.status === 'aberto' ? 'Em aberto' : f.status === 'concluido' ? 'Concluído' : 'Em acompanhamento'}</p>
                  <p className="line-clamp-3">{f.action_plan || f.to_develop || f.positives || '—'}</p>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
    </Sheet>
  );
}
