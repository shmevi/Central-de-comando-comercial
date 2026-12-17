import * as React from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, ExternalLink, Info, Pencil, Sparkles, Trash2, TrendingDown, TrendingUp } from 'lucide-react';
import { actions } from '@/data/store';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, DemoBadge, Segmented } from '@/components/ui/misc';
import { Sparkline } from '@/components/ui/fx';
import { useToast } from '@/components/ui/toast';
import type { Person, PersonMetric } from '@/domain/types';
import { addMonths, conversion, fmtBRL, fmtPct, parseBRL, ticket, totals, type MonthTotals } from '@/lib/metrics';
import { insights, insights3m, lastLaunched, lastMonths, periodAverage, teamMonth, type InsightTone, type PeriodAverage } from '@/lib/numbers';
import { displayName, displayRole } from '@/lib/people';
import { cn } from '@/lib/utils';
import { brlK, brlShort, Diff, int0, monthFull, monthLong, monthName, monthShort, PersonAvatar, pp } from './bits';
import { ChartLegend, PositionStrip, TrendBars, TrendLine, type Point } from './charts';

export type Win = 3 | 6 | 12;
const WINS: Win[] = [3, 6, 12];
const intOf = (s: string) => (/^\d{1,9}$/.test(s.trim()) ? Number(s.trim()) : NaN);

/**
 * Visão "Por pessoa" da aba Números: lista à esquerda, os números de uma pessoa à direita.
 * Destaque para faturamento, conversão e ticket médio; cada número contra o mês anterior, a média do período
 * (3, 6 ou 12 meses) e a média do time. Tudo calculado dos lançamentos da instituição escolhida.
 */
export function PersonNumbers({ people, entries, institutionId, color, month, who, onWho, win, onWin, onEdit, onDelete, acronyms }: {
  people: Person[]; entries: PersonMetric[]; institutionId: string; color: string | null; month: string;
  who: string | null; onWho: (id: string) => void; win: Win; onWin: (w: Win) => void;
  onEdit: (m: PersonMetric) => void; onDelete: (m: PersonMetric, name: string) => void; acronyms: string[];
}) {
  const sel = people.find((p) => p.id === who) ?? people[0];
  const byPerson = React.useMemo(() => {
    const map = new Map<string, PersonMetric[]>();
    for (const e of entries) map.set(e.person_id, [...(map.get(e.person_id) ?? []), e]);
    return map;
  }, [entries]);

  return (
    <div className="grid gap-4 lg:grid-cols-[250px_minmax(0,1fr)] lg:items-start">
      <nav aria-label="Pessoas" className="card flex gap-1 overflow-x-auto p-1.5 lg:sticky lg:top-4 lg:flex-col lg:overflow-visible">
        {people.map((p) => {
          const mine = byPerson.get(p.id) ?? [];
          const t = totals(mine, month);
          const on = p.id === sel?.id;
          return (
            <button key={p.id} type="button" aria-pressed={on} onClick={() => onWho(p.id)}
              className={cn('grid min-w-[200px] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5 rounded-xl px-2.5 py-2 text-left transition lg:min-w-0',
                on ? 'bg-gold-300/10 shadow-[inset_3px_0_0_rgb(var(--gold-300))]' : 'hover:bg-surface-2')}>
              <PersonAvatar name={p.name} color={color} size={34} className="row-span-2" />
              <b className="truncate text-sm font-semibold">{displayName(p.name)}</b>
              <Sparkline className="row-span-2 h-5 w-12" label={`Faturamento de ${displayName(p.name)} nos últimos 6 meses`} values={lastMonths(month, 6).map((m) => totals(mine, m)?.revenue ?? null)} />
              <small className={cn('col-start-2 truncate text-[11px]', t ? 'text-muted' : 'font-semibold text-orange')}>
                {t ? `${brlShort(t.revenue)} · ${fmtPct(conversion(t))}` : `Falta lançar ${monthName(month)}`}
              </small>
            </button>
          );
        })}
      </nav>
      {sel && <PersonDetail key={sel.id} person={sel} mine={byPerson.get(sel.id) ?? []} entries={entries} people={people} institutionId={institutionId} color={color}
        month={month} win={win} onWin={onWin} onWho={onWho} onEdit={onEdit} onDelete={onDelete} acronyms={acronyms} />}
    </div>
  );
}

function PersonDetail({ person, mine, entries, people, institutionId, color, month, win, onWin, onWho, onEdit, onDelete, acronyms }: {
  person: Person; mine: PersonMetric[]; entries: PersonMetric[]; people: Person[]; institutionId: string; color: string | null; month: string;
  win: Win; onWin: (w: Win) => void; onWho: (id: string) => void; onEdit: (m: PersonMetric) => void; onDelete: (m: PersonMetric, name: string) => void; acronyms: string[];
}) {
  const name = displayName(person.name), first = name.split(' ')[0];
  const entry = mine.find((e) => e.month === month) ?? null;
  const shown = entry ? month : lastLaunched(mine, month);
  const cur = shown ? totals(mine, shown) : null;
  const prev = shown ? totals(mine, addMonths(shown, -1)) : null;
  const months = shown ? lastMonths(shown, win) : [];
  const avg = periodAverage(mine, months);
  const team = shown ? teamMonth(entries, shown) : null;
  const ids = new Set(people.map((p) => p.id));
  const peers = team ? team.rows.filter((r) => ids.has(r.person_id)) : [];
  const nameOf = (id: string) => displayName(people.find((p) => p.id === id)?.name ?? '');
  const rank = (f: (t: MonthTotals) => number | null) => {
    const vs = peers.map((r) => ({ id: r.person_id, v: f(r.t) })).filter((x): x is { id: string; v: number } => x.v != null).sort((a, b) => b.v - a.v);
    const i = vs.findIndex((x) => x.id === person.id);
    return i < 0 ? null : { pos: i + 1, of: vs.length };
  };
  const rRev = rank((t) => t.revenue), rConv = rank(conversion);
  const best = !!cur && cur.revenue != null && months.every((m) => (totals(mine, m)?.revenue ?? -1) <= cur.revenue!);
  const reading = cur ? insights({ cur, avg, team: team && team.people > 1 ? team : null, n: win, best }) : [];
  const reading3 = shown ? insights3m({ mine, entries, end: shown }) : [];
  const q = shown ? lastMonths(shown, 3) : [];
  const pts = (f: (t: MonthTotals | null) => number | null, teamF?: (m: string) => number | null): Point[] =>
    months.map((m) => ({ label: win === 12 ? monthShort(m)[0].toUpperCase() : monthShort(m), full: monthFull(m), value: f(totals(mine, m)), team: teamF ? teamF(m) : undefined }));

  return (
    <section aria-label={`Números de ${name}`} className="min-w-0 space-y-4">
      <Card className="fx-rise flex flex-wrap items-center gap-4 p-4" style={{ ['--i' as string]: 0 }}>
        <PersonAvatar name={person.name} color={color} size={56} />
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-2xl leading-tight">{name} {person.is_demo && <DemoBadge />}</h2>
          <p className="text-sm text-muted">{displayRole(person.role, acronyms) || 'Função não informada'}{!person.active && ' · inativa'}</p>
          <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-semibold">
            {rRev && <span className="rounded-full border border-gold-300/50 bg-gold-300/10 px-2.5 py-0.5 text-gold">{rRev.pos}º de {rRev.of} em faturamento</span>}
            {rConv && <span className="rounded-full border border-border bg-surface-2 px-2.5 py-0.5">{rConv.pos}º em conversão</span>}
            <span className={cn('rounded-full border px-2.5 py-0.5', entry ? 'border-success/50 text-success' : 'border-orange/50 text-orange')}>{entry ? `${monthLong(month)} lançado` : `Falta lançar ${monthName(month)}`}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {entry && <>
            <Button variant="secondary" size="sm" onClick={() => onEdit(entry)} aria-label={`Editar lançamento de ${person.name}`}><Pencil size={14} />Editar</Button>
            <Button variant="ghost" size="icon" onClick={() => onDelete(entry, person.name)} aria-label={`Excluir lançamento de ${person.name}`}><Trash2 size={15} /></Button>
          </>}
          <Button variant="ghost" size="sm" asChild><Link to={`/equipes/${person.id}`} aria-label={`Ver números de ${person.name}`}><ExternalLink size={14} />Página completa</Link></Button>
        </div>
      </Card>

      {!entry && <QuickLaunch person={person} institutionId={institutionId} month={month} prev={totals(mine, addMonths(month, -1))} />}

      {!cur ? (
        <Card className="p-5 text-sm text-muted">{first} ainda não tem números lançados nesta instituição. Lance o primeiro mês acima.</Card>
      ) : (<>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          {shown !== month && <span>Mostrando {monthName(shown!)}, o último mês lançado.</span>}
          <span>Média dos últimos</span>
          <Segmented label="Período da média" value={String(win) as `${Win}`} onChange={(v) => onWin(Number(v) as Win)} options={WINS.map((w) => ({ value: String(w) as `${Win}`, label: `${w} meses` }))} />
        </div>

        <section aria-label="Números principais" className="grid gap-3 md:grid-cols-3">
          <Kpi i={1} big label={`Faturamento · ${monthName(shown!)}`} value={brlShort(cur.revenue)} rows={[
            [`vs ${monthName(addMonths(shown!, -1))}`, <Diff key="a" cur={cur.revenue} base={prev?.revenue} fmt={brlK} what="do mês anterior" />],
            [<>vs média {win} meses <small className="opacity-80">({brlK(avg.revenue)})</small></>, <Diff key="b" cur={cur.revenue} base={avg.revenue} fmt={brlK} what={`da média de ${win} meses`} />],
            ['vs time', <Diff key="c" cur={cur.revenue} base={team && team.people > 1 ? team.revenue : null} fmt={brlK} what="da média do time" />],
          ]} />
          <Kpi i={2} big label={`Conversão · ${monthName(shown!)}`} value={fmtPct(conversion(cur))} rows={[
            [`vs ${monthName(addMonths(shown!, -1))}`, <Diff key="a" cur={conversion(cur)} base={conversion(prev)} fmt={pp} what="do mês anterior" />],
            [<>vs média {win} meses <small className="opacity-80">({fmtPct(avg.conversion)})</small></>, <Diff key="b" cur={conversion(cur)} base={avg.conversion} fmt={pp} what={`da média de ${win} meses`} />],
            ['vs time', <Diff key="c" cur={conversion(cur)} base={team && team.people > 1 ? team.conversion : null} fmt={pp} what="da média do time" />],
          ]} />
          <Kpi i={3} big label={`Ticket médio · ${monthName(shown!)}`} value={fmtBRL(ticket(cur))} rows={[
            [`vs ${monthName(addMonths(shown!, -1))}`, <Diff key="a" cur={ticket(cur)} base={ticket(prev)} fmt={fmtBRL} what="do mês anterior" />],
            [<>vs média {win} meses <small className="opacity-80">({fmtBRL(avg.ticket)})</small></>, <Diff key="b" cur={ticket(cur)} base={avg.ticket} fmt={fmtBRL} what={`da média de ${win} meses`} />],
            ['vs time', <Diff key="c" cur={ticket(cur)} base={team && team.people > 1 ? team.ticket : null} fmt={fmtBRL} what="da média do time" />],
          ]} />
        </section>
        <section aria-label="Vendas e leads" className="grid gap-3 sm:grid-cols-2">
          <Kpi i={4} label={`Vendas · ${monthName(shown!)}`} value={int0(cur.enrollments)} rows={[
            [`vs ${monthName(addMonths(shown!, -1))}`, <Diff key="a" cur={cur.enrollments} base={prev?.enrollments} fmt={int0} what="do mês anterior" />],
            [<>vs média {win} meses <small className="opacity-80">({int0(avg.sales)})</small></>, <Diff key="b" cur={cur.enrollments} base={avg.sales} fmt={int0} what={`da média de ${win} meses`} />],
            ['vs time', <Diff key="c" cur={cur.enrollments} base={team && team.people > 1 ? team.sales : null} fmt={int0} what="da média do time" />],
          ]} />
          <Kpi i={5} label={`Leads · ${monthName(shown!)}`} value={int0(cur.leads)} rows={[
            [`vs ${monthName(addMonths(shown!, -1))}`, <Diff key="a" cur={cur.leads} base={prev?.leads} fmt={int0} what="do mês anterior" />],
            [<>vs média {win} meses <small className="opacity-80">({int0(avg.leads)})</small></>, <Diff key="b" cur={cur.leads} base={avg.leads} fmt={int0} what={`da média de ${win} meses`} />],
            ['vs time', <Diff key="c" cur={cur.leads} base={team && team.people > 1 ? team.leads : null} fmt={int0} what="da média do time" />],
          ]} />
        </section>

        <AverageTable mine={mine} shown={shown!} win={win} first={first} cur={cur} />

        {(reading.length > 0 || reading3.length > 0) && (
          <Card className="fx-rise p-4" style={{ ['--i' as string]: 6 }}>
            <h3 className="font-display text-lg">Leitura dos números</h3>
            <p className="mb-3 text-xs text-muted">Gerada a partir dos números, sem opinião de ninguém.</p>
            <div className={cn('grid gap-5', reading.length > 0 && reading3.length > 0 && 'lg:grid-cols-2')}>
              {reading.length > 0 && (
                <section aria-label="Leitura do mês" className="min-w-0">
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Mês · {monthFull(shown!)}</h4>
                  <ul className="space-y-2">
                    {reading.map((r) => <li key={r.text} className="flex items-start gap-2.5 text-sm"><ToneIcon tone={r.tone} /><span>{r.text}</span></li>)}
                  </ul>
                </section>
              )}
              {reading3.length > 0 && (
                <section aria-label="Leitura dos últimos 3 meses" className="min-w-0">
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Últimos 3 meses · {monthShort(q[0])} a {monthShort(q[2])}</h4>
                  <ul className="space-y-2">
                    {reading3.map((r) => <li key={r.text} className="flex items-start gap-2.5 text-sm"><ToneIcon tone={r.tone} /><span>{r.text}</span></li>)}
                  </ul>
                </section>
              )}
            </div>
          </Card>
        )}

        <Card className="fx-rise p-4" style={{ ['--i' as string]: 7 }}>
          <h3 className="font-display text-lg">Últimos {win} meses</h3>
          <p className="mb-3 text-xs text-muted">Passe o mouse ou toque nos meses para ver os números.</p>
          <div className="grid gap-3 md:grid-cols-2 [&>*]:min-w-0">
            <ChartBox title="Faturamento" legend={[{ label: 'Mês', color: 'rgb(var(--gold-300))' }, { label: `Média ${win} meses`, color: 'rgb(var(--fg))', dashed: true }]}>
              <TrendBars data={pts((t) => t?.revenue ?? null)} format={fmtBRL} short={brlK} name={`Faturamento de ${name}`} avg={avg.revenue} avgLabel={`Média ${win} meses`} />
            </ChartBox>
            <ChartBox title="Conversão" legend={[{ label: first, color: 'rgb(var(--gold-300))' }, { label: 'Média do time', color: 'rgb(var(--muted))', dashed: true }]}>
              <TrendLine data={pts((t) => conversion(t), (m) => teamMonth(entries, m)?.conversion ?? null)} format={fmtPct} name={`Conversão de ${name}`} />
            </ChartBox>
            <ChartBox title="Ticket médio" legend={[{ label: first, color: 'rgb(var(--gold-300))' }, { label: 'Média do time', color: 'rgb(var(--muted))', dashed: true }]}>
              <TrendLine data={pts((t) => ticket(t), (m) => teamMonth(entries, m)?.ticket ?? null)} format={fmtBRL} name={`Ticket médio de ${name}`} />
            </ChartBox>
            <ChartBox title="Vendas" legend={[{ label: 'Mês', color: 'rgb(var(--gold-300))' }, { label: `Média ${win} meses`, color: 'rgb(var(--fg))', dashed: true }]}>
              <TrendBars data={pts((t) => t?.enrollments ?? null)} format={int0} name={`Vendas de ${name}`} avg={avg.sales} avgLabel={`Média ${win} meses`} />
            </ChartBox>
          </div>
        </Card>

        {peers.length > 1 && (
          <Card className="fx-rise p-4" style={{ ['--i' as string]: 8 }}>
            <h3 className="font-display text-lg">Posição no time · {monthName(shown!)}</h3>
            <p className="mb-2 text-xs text-muted">Cada ponto é uma pessoa com lançamento no mês; o traço é a média. Toque num ponto para abrir a pessoa.</p>
            {([['Faturamento', (t: MonthTotals) => t.revenue, brlShort], ['Conversão', conversion, fmtPct], ['Ticket médio', ticket, fmtBRL], ['Vendas', (t: MonthTotals) => t.enrollments, int0]] as const).map(([label, f, fmt]) => (
              <PositionStrip key={label} label={label} meId={person.id} format={fmt} onPick={onWho}
                items={peers.map((r) => ({ id: r.person_id, name: nameOf(r.person_id), v: f(r.t) })).filter((x): x is { id: string; name: string; v: number } => x.v != null)} />
            ))}
          </Card>
        )}

        <History mine={mine} months={months} shown={shown!} avg={avg} win={win} person={person} onEdit={onEdit} />
      </>)}
    </section>
  );
}

function Kpi({ label, value, rows, big, i }: { label: string; value: string; rows: [React.ReactNode, React.ReactNode][]; big?: boolean; i: number }) {
  return (
    <div className={cn('card fx-rise min-w-0 p-4', big && 'border-t-2 border-t-gold-300/70 bg-gradient-to-b from-gold-300/[.06] to-transparent')} style={{ ['--i' as string]: i }}>
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className={cn('mt-1 whitespace-nowrap font-display leading-none tabular-nums', big ? 'text-[32px] text-gold' : 'text-2xl')}>{value}</p>
      <ul className="mt-3 space-y-1 border-t border-border/60 pt-2.5 text-xs">
        {rows.map(([k, v], n) => <li key={n} className="flex flex-wrap items-baseline justify-between gap-x-2 text-muted"><span>{k}</span><span className="ml-auto">{v}</span></li>)}
      </ul>
    </div>
  );
}

function ChartBox({ title, legend, children }: { title: string; legend: { label: string; color: string; dashed?: boolean }[]; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-border/60 bg-gradient-to-b from-surface-2/80 to-surface-2/30 p-3">
      <p className="text-xs font-semibold text-muted">{title}</p>
      {children}
      <ChartLegend items={legend} />
    </div>
  );
}

export function ToneIcon({ tone }: { tone: InsightTone }) {
  const cls = { bom: 'bg-success/15 text-success', atencao: 'bg-orange/15 text-orange', info: 'bg-gold-300/15 text-gold' }[tone];
  const Icon = tone === 'bom' ? TrendingUp : tone === 'atencao' ? TrendingDown : Info;
  return <span aria-hidden className={cn('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg', cls)}><Icon size={14} /></span>;
}

const AVG_ROWS: [string, (a: PeriodAverage) => number | null, (t: MonthTotals) => number | null, (v: number | null) => string][] = [
  ['Faturamento / mês', (a) => a.revenue, (t) => t.revenue, fmtBRL],
  ['Conversão', (a) => a.conversion, conversion, fmtPct],
  ['Ticket médio', (a) => a.ticket, ticket, fmtBRL],
  ['Vendas / mês', (a) => a.sales, (t) => t.enrollments, int0],
  ['Leads / mês', (a) => a.leads, (t) => t.leads, int0],
];

function AverageTable({ mine, shown, win, first, cur }: { mine: PersonMetric[]; shown: string; win: Win; first: string; cur: MonthTotals }) {
  const avgs = WINS.map((w) => periodAverage(mine, lastMonths(shown, w)));
  return (
    <Card className="fx-rise p-4" style={{ ['--i' as string]: 5 }}>
      <h3 className="flex items-center gap-2 font-display text-lg"><Sparkles size={16} className="text-gold" aria-hidden />Médias de {first}</h3>
      <p className="mb-2 text-xs text-muted">Até {monthName(shown)} de {shown.slice(0, 4)}, só com os meses lançados. Conversão e ticket são calculados sobre o total do período.</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[460px] text-sm">
          <caption className="sr-only">Médias de {first} em 3, 6 e 12 meses</caption>
          <thead><tr className="text-xs text-muted">
            <th scope="col" className="py-2 text-left font-medium" />
            <th scope="col" className="py-2 pr-3 text-right font-medium">{monthName(shown)}</th>
            {WINS.map((w, i) => <th key={w} scope="col" className={cn('rounded-t-lg px-3 py-2 text-right font-medium', w === win && 'bg-gold-300/10 text-gold')}>{w} meses{avgs[i].months < w && <span className="block text-[10px] font-normal text-muted">{avgs[i].months} lançados</span>}</th>)}
          </tr></thead>
          <tbody>
            {AVG_ROWS.map(([label, fa, ft, fmt]) => (
              <tr key={label} className="border-t border-border/50">
                <th scope="row" className="py-2 text-left font-normal text-muted">{label}</th>
                <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums">{fmt(ft(cur))}</td>
                {WINS.map((w, i) => <td key={w} className={cn('whitespace-nowrap px-3 py-2 text-right tabular-nums', w === win && 'bg-gold-300/10 font-semibold text-gold')}>{fmt(fa(avgs[i]))}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function History({ mine, months, shown, avg, win, person, onEdit }: { mine: PersonMetric[]; months: string[]; shown: string; avg: PeriodAverage; win: Win; person: Person; onEdit: (m: PersonMetric) => void }) {
  return (
    <Card className="fx-rise p-4" style={{ ['--i' as string]: 9 }}>
      <CardHeader title={`Mês a mês · ${win} meses`} />
      <div className="overflow-x-auto px-1">
        <table className="w-full min-w-[560px] text-sm">
          <caption className="sr-only">Números de {person.name} mês a mês</caption>
          <thead><tr className="text-xs text-muted">{['Mês', 'Leads', 'Vendas', 'Conversão', 'Faturamento', 'Ticket', ''].map((h, i) => <th key={i} scope="col" className={cn('py-2 pr-2 font-medium', i ? 'text-right' : 'text-left')}>{h}</th>)}</tr></thead>
          <tbody>
            {[...months].reverse().map((m) => {
              const t = totals(mine, m), e = mine.find((x) => x.month === m);
              return (
                <tr key={m} className={cn('border-t border-border/50', m === shown && 'bg-gold-300/[.06] font-semibold')}>
                  <th scope="row" className="py-2 pr-2 text-left font-medium">{monthFull(m)}</th>
                  {t ? <>
                    <td className="py-2 pr-2 text-right tabular-nums">{int0(t.leads)}</td><td className="py-2 pr-2 text-right tabular-nums">{int0(t.enrollments)}</td>
                    <td className="py-2 pr-2 text-right tabular-nums">{fmtPct(conversion(t))}</td><td className="py-2 pr-2 text-right tabular-nums">{fmtBRL(t.revenue)}</td>
                    <td className="py-2 pr-2 text-right tabular-nums">{fmtBRL(ticket(t))}</td>
                  </> : <td colSpan={5} className="py-2 pr-2 text-left text-xs text-muted">sem lançamento</td>}
                  <td className="py-1 text-right">{e && <Button variant="ghost" size="icon" aria-label={`Editar ${monthFull(m)} de ${person.name}`} onClick={() => onEdit(e)}><Pencil size={14} /></Button>}</td>
                </tr>
              );
            })}
            <tr className="border-t-2 border-gold-300/40 font-semibold text-gold">
              <th scope="row" className="py-2 pr-2 text-left">Média {win} meses</th>
              <td className="py-2 pr-2 text-right tabular-nums">{int0(avg.leads)}</td><td className="py-2 pr-2 text-right tabular-nums">{int0(avg.sales)}</td>
              <td className="py-2 pr-2 text-right tabular-nums">{fmtPct(avg.conversion)}</td><td className="py-2 pr-2 text-right tabular-nums">{fmtBRL(avg.revenue)}</td>
              <td className="py-2 pr-2 text-right tabular-nums">{fmtBRL(avg.ticket)}</td><td />
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** Lançar o mês direto na pessoa (só os 3 números digitados; conversão e ticket são calculados). */
function QuickLaunch({ person, institutionId, month, prev }: { person: Person; institutionId: string; month: string; prev: MonthTotals | null }) {
  const toast = useToast();
  const [v, setV] = React.useState({ leads: '', sales: '', revenue: '' });
  const [err, setErr] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const first = displayName(person.name).split(' ')[0];
  async function save() {
    const leads = intOf(v.leads), sales = intOf(v.sales), rev = parseBRL(v.revenue);
    if (!Number.isFinite(leads) || !Number.isFinite(sales)) return setErr('Leads e vendas: números inteiros iguais ou maiores que zero.');
    if (rev != null && !Number.isFinite(rev)) return setErr('Faturamento inválido. Ex.: 12.500,00 (ou deixe vazio).');
    setErr(''); setBusy(true);
    try {
      await actions.create('person_metrics', { person_id: person.id, institution_id: institutionId, month, leads, enrollments: sales, revenue: rev, notes: '' });
      toast(`${monthLong(month)} de ${first} lançado.`);
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setBusy(false); }
  }
  const field = (k: keyof typeof v, label: string, ph: string, mode: 'numeric' | 'decimal') => (
    <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">{label}
      <input className="field tabular-nums" inputMode={mode} value={v[k]} placeholder={ph} aria-invalid={!!err || undefined} onChange={(e) => setV({ ...v, [k]: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && save()} />
    </label>
  );
  return (
    <Card className="fx-rise border-orange/40 p-4" style={{ ['--i' as string]: 1 }}>
      <h3 className="font-display text-lg">Lançar {monthName(month)} de {first}</h3>
      <p className="mb-3 text-xs text-muted">{prev ? `Em cinza, os números de ${monthName(addMonths(month, -1))}.` : 'Digite só leads, vendas e faturamento.'}</p>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto_auto] sm:items-end">
        {field('leads', 'Leads', prev ? String(prev.leads) : '', 'numeric')}
        {field('sales', 'Vendas', prev ? String(prev.enrollments) : '', 'numeric')}
        {field('revenue', 'Faturamento (R$)', prev?.revenue != null ? prev.revenue.toLocaleString('pt-BR') : 'Opcional', 'decimal')}
        {prev && <Button variant="secondary" className="col-span-3 sm:col-span-1" onClick={() => setV({ leads: String(prev.leads), sales: String(prev.enrollments), revenue: prev.revenue != null ? prev.revenue.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '' })}><Copy size={14} />Copiar {monthName(addMonths(month, -1))}</Button>}
        <Button className="col-span-3 sm:col-span-1" onClick={save} disabled={busy}><Check size={14} />Salvar</Button>
      </div>
      {err && <p role="alert" className="mt-2 text-xs text-danger">{err}</p>}
    </Card>
  );
}
