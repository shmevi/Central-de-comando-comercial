import * as React from 'react';
import { ArrowDown, ArrowUp, Copy, Save, Trash2 } from 'lucide-react';
import { actions } from '@/data/store';
import { Button } from '@/components/ui/button';
import { Card, DemoBadge, Progress } from '@/components/ui/misc';
import { CountUp, Sparkline } from '@/components/ui/fx';
import { useToast } from '@/components/ui/toast';
import type { Person, PersonMetric } from '@/domain/types';
import { addMonths, conversion, fmtBRL, fmtPct, parseBRL, ticket, totals } from '@/lib/metrics';
import { lastMonths, periodAverage, teamMonth, teamPeriod } from '@/lib/numbers';
import { displayName, displayRole } from '@/lib/people';
import { cn } from '@/lib/utils';
import { brlK, brlShort, int0, monthFull, monthName, monthShort, PersonAvatar, pp } from './bits';
import { ChartLegend, PersonBars, TrendBars } from './charts';
import { OverflowMark } from './MetricsTable';

type Draft = { leads: string; sales: string; revenue: string };
const intOf = (s: string) => (/^\d{1,9}$/.test(s.trim()) ? Number(s.trim()) : NaN);
const revStr = (v: number | null | undefined) => (v == null ? '' : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const fromEntry = (e: PersonMetric | undefined): Draft => ({ leads: e ? String(e.leads) : '', sales: e ? String(e.enrollments) : '', revenue: revStr(e?.revenue) });
const same = (a: Draft, b: Draft) => a.leads.trim() === b.leads.trim() && a.sales.trim() === b.sales.trim() && (parseBRL(a.revenue) ?? null) === (parseBRL(b.revenue) ?? null);

/**
 * Visão "Time" da aba Números: resumo do mês, quem falta lançar, gráficos do time e a tabela para lançar
 * todo mundo de uma vez (Tab passa de campo em campo; "Salvar tudo" grava só as linhas alteradas).
 */
export type Span = 1 | 3 | 6 | 12;

export function TeamNumbers({ people, entries, institutionId, color, month, span = 1, onWho, onDelete, acronyms }: {
  people: Person[]; entries: PersonMetric[]; institutionId: string; color: string | null; month: string; span?: Span;
  onWho: (id: string) => void; onDelete: (m: PersonMetric, name: string) => void; acronyms: string[];
}) {
  const toast = useToast();
  const [edits, setEdits] = React.useState<Record<string, Draft>>({});
  const [copied, setCopied] = React.useState<Set<string>>(new Set());
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [flash, setFlash] = React.useState<Set<string>>(new Set());
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { setEdits({}); setCopied(new Set()); setErrors({}); }, [month, institutionId]);

  const prevMonth = addMonths(month, -1);
  const ids = new Set(people.map((p) => p.id));
  const mine = entries.filter((e) => ids.has(e.person_id));
  const entryOf = (id: string) => entries.find((e) => e.person_id === id && e.month === month);
  const launched = people.filter((p) => entryOf(p.id));
  const missing = people.filter((p) => !entryOf(p.id));
  const rows = [...missing, ...launched];
  const value = (id: string) => edits[id] ?? fromEntry(entryOf(id));
  const dirty = people.filter((p) => edits[p.id] && !same(edits[p.id], fromEntry(entryOf(p.id))) && (entryOf(p.id) || Object.values(edits[p.id]).some((x) => x.trim())));

  // Período: 1 = só o mês; 3/6/12 = soma dos últimos N meses até o mês escolhido, comparada com os N meses anteriores.
  const multi = span > 1;
  const periodMonths = lastMonths(month, span);
  const prevMonths = lastMonths(addMonths(month, -span), span);
  const cur = multi ? teamPeriod(mine, periodMonths) : teamMonth(mine, month);
  const prev = multi ? teamPeriod(mine, prevMonths) : teamMonth(mine, prevMonth);
  const periodName = `${monthShort(periodMonths[0])}/${periodMonths[0].slice(2, 4)} a ${monthShort(month)}/${month.slice(2, 4)}`;
  const prevName = multi ? `${span} meses anteriores` : monthName(prevMonth);
  const prevShort = multi ? 'anteriores' : monthShort(prevMonth);
  const chartN = multi ? span : 6;
  const history = lastMonths(month, chartN).map((m) => ({ m, t: teamMonth(mine, m) }));
  const conv = people.map((p) => {
    const pm = mine.filter((e) => e.person_id === p.id);
    return { id: p.id, label: displayName(p.name), value: multi ? periodAverage(pm, periodMonths).conversion : conversion(totals(pm, month)) };
  }).filter((x): x is { id: string; label: string; value: number } => x.value != null).sort((a, b) => b.value - a.value);

  function set(id: string, k: keyof Draft, v: string) {
    setEdits((s) => ({ ...s, [id]: { ...value(id), [k]: v } }));
    setCopied((s) => { const n = new Set(s); n.delete(id); return n; });
    if (errors[id]) setErrors((s) => { const n = { ...s }; delete n[id]; return n; });
  }

  function copyPrev() {
    const next: Record<string, Draft> = {}; const cp = new Set<string>();
    for (const p of missing) {
      if (edits[p.id] && Object.values(edits[p.id]).some((x) => x.trim())) continue;
      const t = totals(mine.filter((e) => e.person_id === p.id), prevMonth);
      if (!t) continue;
      next[p.id] = { leads: String(t.leads), sales: String(t.enrollments), revenue: revStr(t.revenue) }; cp.add(p.id);
    }
    if (!cp.size) { toast(`Ninguém sem lançamento tem números de ${monthName(prevMonth)} para copiar.`); return; }
    setEdits((s) => ({ ...s, ...next })); setCopied(cp);
    toast(`${cp.size} pessoa(s) preenchida(s) com ${monthName(prevMonth)}. Confira e clique em Salvar tudo.`);
  }

  async function saveAll() {
    const errs: Record<string, string> = {}; const ok: string[] = [];
    setBusy(true);
    for (const p of dirty) {
      const d = edits[p.id]; const leads = intOf(d.leads), sales = intOf(d.sales), rev = parseBRL(d.revenue);
      if (!Number.isFinite(leads) || !Number.isFinite(sales)) { errs[p.id] = 'Leads e vendas: números inteiros (0 ou mais).'; continue; }
      if (rev != null && !Number.isFinite(rev)) { errs[p.id] = 'Faturamento inválido (ex.: 12.500,00).'; continue; }
      const payload = { leads, enrollments: sales, revenue: rev };
      try {
        const e = entryOf(p.id);
        if (e) await actions.update('person_metrics', e.id, payload);
        else await actions.create('person_metrics', { ...payload, person_id: p.id, institution_id: institutionId, month, notes: '' });
        ok.push(p.id);
      } catch (x) { errs[p.id] = (x as Error).message; }
    }
    setBusy(false); setErrors(errs);
    setEdits((s) => { const n = { ...s }; for (const id of ok) delete n[id]; return n; });
    setCopied((s) => new Set([...s].filter((id) => !ok.includes(id))));
    setFlash(new Set(ok)); window.setTimeout(() => setFlash(new Set()), 1200);
    if (ok.length) toast(`${ok.length} lançamento(s) salvo(s).`);
    else if (!Object.keys(errs).length) toast('Nada novo para salvar.');
    if (Object.keys(errs).length) toast(`${Object.keys(errs).length} linha(s) com erro: confira os campos marcados.`, 'erro');
  }

  const delta = (a: number | null | undefined, b: number | null | undefined, f: (v: number) => string) => {
    if (a == null || b == null) return <span className="text-muted">sem {multi ? 'período anterior' : prevName}</span>;
    const d = a - b; if (f(Math.abs(d)) === f(0)) return <span className="text-muted">igual {multi ? 'ao período anterior' : `a ${prevName}`}</span>;
    return <span className={cn('inline-flex flex-wrap items-center gap-0.5 font-semibold', d > 0 ? 'text-success' : 'text-danger')}>{d > 0 ? <ArrowUp size={11} aria-hidden /> : <ArrowDown size={11} aria-hidden />}{f(Math.abs(d))}<span className="font-normal text-muted">&nbsp;vs {prevShort}</span></span>;
  };

  return (
    <div className="space-y-4">
      <section aria-label="Resumo do time" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {([
          ['Faturamento', cur?.sum.revenue, prev?.sum.revenue, brlShort, brlK],
          ['Conversão', cur?.conversion, prev?.conversion, fmtPct, pp],
          ['Ticket médio', cur?.ticket, prev?.ticket, fmtBRL, fmtBRL],
          ['Vendas', cur?.sum.sales, prev?.sum.sales, int0, int0],
          ['Leads', cur?.sum.leads, prev?.sum.leads, int0, int0],
        ] as const).map(([label, a, b, f, fd], i) => (
          <div key={label} className={cn('card fx-rise min-w-0 p-4', i < 3 && 'border-t-2 border-t-gold-300/60')} style={{ ['--i' as string]: i }}>
            <p className="text-xs font-medium text-muted">{label}</p>
            <p className={cn('mt-1 whitespace-nowrap font-display text-[clamp(20px,5vw,28px)] leading-none tabular-nums', i < 3 && 'text-gold')}>
              {a == null ? '—' : <CountUp value={a} format={(n) => f(label === 'Vendas' || label === 'Leads' ? Math.round(n) : n)} />}
            </p>
            <p className="mt-1.5 text-[11px]">{delta(a, b, fd)}</p>
          </div>
        ))}
      </section>
      {multi
        ? <p className="-mt-2 text-[11px] text-muted">Soma de {periodName} ({cur && "months" in cur ? `${cur.months} de ${span} meses com lançamento` : 'nenhum lançamento'}). Comparado com os {prevName}.</p>
        : cur && <p className="-mt-2 text-[11px] text-muted">Só de quem já lançou {monthName(month)} ({launched.length} de {people.length}).</p>}

      <Card className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3 text-sm">
        <b className="tabular-nums">{launched.length} de {people.length} lançados</b>
        <Progress className="max-w-[260px] flex-1" value={people.length ? (launched.length / people.length) * 100 : 0} label={`${launched.length} de ${people.length} lançados em ${monthName(month)}`} />
        {missing.length ? <span>Falta: <span className="font-semibold text-orange">{missing.map((p) => displayName(p.name)).join(', ')}</span></span>
          : <span className="font-semibold text-success">Mês completo ✓</span>}
      </Card>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] [&>*]:min-w-0">
        <Card className="fx-rise p-4" style={{ ['--i' as string]: 5 }}>
          <h3 className="font-display text-lg">Vendas do time · {chartN} meses</h3>
          <p className="text-xs text-muted">Conversão do mês embaixo de cada barra{teamMonth(mine, month) && launched.length < people.length ? ` · ${monthName(month)} parcial` : ''}</p>
          <TrendBars data={history.map(({ m, t }) => ({ label: chartN === 12 ? monthShort(m)[0].toUpperCase() : monthShort(m), full: monthFull(m), value: t?.sum.sales ?? null }))} format={int0} name="Vendas do time" height={180} />
          <div className={cn('grid text-center tabular-nums', chartN === 12 ? 'text-[8.5px] sm:text-[11px]' : 'text-[11px]')} style={{ gridTemplateColumns: `repeat(${chartN}, minmax(0, 1fr))` }}>
            {history.map(({ m, t }) => <span key={m} className="font-semibold">{fmtPct(t?.conversion)}</span>)}
          </div>
        </Card>
        <Card className="fx-rise p-4" style={{ ['--i' as string]: 6 }}>
          <h3 className="font-display text-lg">Conversão por pessoa</h3>
          <p className="mb-1 text-xs text-muted">{multi ? `${periodName} · vendas ÷ leads do período` : `${monthName(month)} · só quem já lançou`} · clique para abrir a pessoa</p>
          {conv.length ? <>
            <PersonBars data={conv} format={fmtPct} name={`Conversão por pessoa em ${multi ? periodName : monthName(month)}`} avg={cur?.conversion ?? null} onPick={onWho} />
            <ChartLegend items={[{ label: 'Acima da média', color: 'rgb(var(--gold-100))' }, { label: 'Abaixo da média', color: 'rgb(var(--chart-1) / .6)' }, { label: `Média do time (${fmtPct(cur?.conversion)})`, color: 'rgb(var(--fg))', dashed: true }]} />
          </> : <p className="py-8 text-center text-sm text-muted">{multi ? `Nenhum lançamento em ${periodName}.` : `Ninguém lançou ${monthName(month)} ainda.`}</p>}
        </Card>
      </div>

      <Card className="overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 p-3">
          <div>
            <h3 className="font-display text-lg">Lançar {monthName(month)}</h3>
            <p className="text-xs text-muted">Em cinza, os números de {monthName(prevMonth)}. Conversão e ticket são calculados.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {missing.length > 0 && <Button variant="secondary" onClick={copyPrev}><Copy size={15} />Copiar de {monthName(prevMonth)}</Button>}
            <Button onClick={saveAll} disabled={busy || !dirty.length}><Save size={15} />Salvar tudo{dirty.length ? ` (${dirty.length})` : ''}</Button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm" aria-label={`Lançamentos de ${monthFull(month)}`}>
            <thead><tr className="text-xs text-muted">
              {['Pessoa', 'Leads', 'Vendas', 'Faturamento (R$)', 'Conversão', 'Ticket', 'Faturamento · 6 meses', 'Situação', ''].map((h, i) => <th key={i} scope="col" className={cn('px-3 py-2.5 font-medium', i >= 1 && i <= 5 ? 'text-right' : 'text-left')}>{h}</th>)}
            </tr></thead>
            <tbody>
              {rows.map((p) => {
                const e = entryOf(p.id), d = value(p.id), pm = mine.filter((x) => x.person_id === p.id);
                const pt = totals(pm, prevMonth);
                const L = intOf(d.leads), S = intOf(d.sales), R = parseBRL(d.revenue);
                const live = Number.isFinite(L) && Number.isFinite(S) ? { leads: L, enrollments: S, revenue: R != null && Number.isFinite(R) ? R : null } : null;
                const isDirty = dirty.includes(p);
                const name = displayName(p.name);
                const cell = (k: keyof Draft, label: string, ph: string, mode: 'numeric' | 'decimal') => (
                  <td className="px-3 py-1.5 text-right">
                    <input className={cn('field h-9 w-full max-w-[130px] text-right tabular-nums', copied.has(p.id) && 'border-dashed border-gold-300/70 text-gold')} inputMode={mode}
                      aria-label={`${label} de ${p.name} em ${monthFull(month)}`} aria-invalid={!!errors[p.id] || undefined} value={d[k]} placeholder={ph}
                      onChange={(ev) => set(p.id, k, ev.target.value)} onKeyDown={(ev) => ev.key === 'Enter' && saveAll()} />
                  </td>
                );
                return (
                  <tr key={p.id} className={cn('border-t border-border/50', isDirty && 'shadow-[inset_3px_0_0_rgb(var(--gold-300))]', flash.has(p.id) && 'fx-flash')}>
                    <td className="px-3 py-1.5">
                      <button type="button" onClick={() => onWho(p.id)} className="flex items-center gap-2.5 text-left hover:text-gold" aria-label={`Abrir números de ${p.name}`}>
                        <PersonAvatar name={p.name} color={color} size={32} />
                        <span className="min-w-0"><b className="block truncate font-semibold">{name} {(p.is_demo || e?.is_demo) && <DemoBadge />}</b><span className="block truncate text-[11px] text-muted">{displayRole(p.role, acronyms) || '—'}</span></span>
                      </button>
                      {errors[p.id] && <p role="alert" className="mt-1 text-[11px] text-danger">{errors[p.id]}</p>}
                    </td>
                    {cell('leads', 'Leads', pt ? String(pt.leads) : '', 'numeric')}
                    {cell('sales', 'Vendas', pt ? String(pt.enrollments) : '', 'numeric')}
                    {cell('revenue', 'Faturamento', pt?.revenue != null ? pt.revenue.toLocaleString('pt-BR') : '', 'decimal')}
                    <td className="px-3 py-1.5 text-right tabular-nums">{fmtPct(conversion(live))}{live && live.enrollments > live.leads && <OverflowMark />}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{fmtBRL(ticket(live))}</td>
                    <td className="px-3 py-1.5"><Sparkline className="h-6 w-24" label={`Faturamento de ${name} nos últimos 6 meses`} values={lastMonths(month, 6).map((m) => totals(pm, m)?.revenue ?? null)} /></td>
                    <td className="px-3 py-1.5">
                      <span className={cn('whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold',
                        isDirty ? 'border-gold-300/50 text-gold' : e ? 'border-success/50 text-success' : 'border-orange/50 text-orange')}>
                        {isDirty ? 'Não salvo' : e ? 'Lançado' : 'Falta lançar'}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-right">{e && <Button variant="ghost" size="icon" aria-label={`Excluir lançamento de ${p.name}`} onClick={() => onDelete(e, p.name)}><Trash2 size={15} /></Button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="border-t border-border/60 px-3 py-2 text-xs text-muted">{dirty.length ? `${dirty.length} linha(s) para salvar.` : 'Tudo salvo.'} Dica: Tab passa para o próximo campo; Enter salva.</p>
      </Card>
    </div>
  );
}

