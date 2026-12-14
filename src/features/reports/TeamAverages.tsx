import * as React from 'react';
import { Info, TrendingUp, Users } from 'lucide-react';
import { useCollection } from '@/data/store';
import { useInstitutions } from '@/app/hooks';
import { useScope } from '@/app/scope';
import { Card, CardHeader, EmptyState, ErrorState, Loading, Segmented } from '@/components/ui/misc';
import { addMonths, fmtBRL, fmtPct, monthKey } from '@/lib/metrics';
import { displayName } from '@/lib/people';
import { todayISO } from '@/lib/time';
import { cn } from '@/lib/utils';
import { brlK, monthFull, PersonAvatar } from '@/features/metrics/bits';
import { AVG_METRICS, buildAverages, delta, trendOf, WINDOWS, type AvgMetric, type Pair, type PersonAverages, type Win } from './averages';

/**
 * Relatórios › Time: média de faturamento, conversão e ticket de cada pessoa nos últimos 3, 6 e 12 meses,
 * a partir dos lançamentos de Equipes › Números. Respeita a instituição escolhida no topo.
 * Cores das janelas: cinza = 12 meses, bronze = 6 meses, dourado = 3 meses (o momento atual).
 */

const LABEL: Record<AvgMetric, string> = { revenue: 'Faturamento', conversion: 'Conversão', ticket: 'Ticket médio' };
const FMT: Record<AvgMetric, (v: number | null) => string> = { revenue: brlK, conversion: fmtPct, ticket: (v) => fmtBRL(v == null ? null : Math.round(v)).replace(/,00$/, '') };
const SHORT: Record<AvgMetric, (v: number | null) => string> = {
  revenue: (v) => (v == null || !Number.isFinite(v) ? '—' : v >= 1000 ? `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : String(Math.round(v))),
  conversion: fmtPct,
  ticket: (v) => (v == null || !Number.isFinite(v) ? '—' : `R$ ${Math.round(v).toLocaleString('pt-BR')}`),
};
const WIN_COLOR: Record<Win, string> = { 12: 'rgb(var(--muted) / .55)', 6: 'rgb(var(--gold-700))', 3: 'rgb(var(--gold-300))' };
const num1 = (v: number) => Math.abs(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 });

function Change({ metric, pair, empty = 'sem comparação' }: { metric: AvgMetric; pair: Pair; empty?: string }) {
  const d = delta(metric, pair); const t = trendOf(metric, d);
  if (t == null) return <span className="text-xs text-muted">{empty}</span>;
  const u = metric === 'conversion' ? ' p.p.' : '%';
  return (
    <span className={cn('whitespace-nowrap text-xs font-semibold tabular-nums', t === 'up' ? 'text-success' : t === 'down' ? 'text-danger' : 'text-muted')}>
      {t === 'flat' ? '→ estável' : `${t === 'up' ? '↑' : '↓'} ${num1(d!)}${u}`}
    </span>
  );
}

/** Três barras (12, 6 e 3 meses) com o valor em cima; `line` = média do time (tracejada). */
function Bars3({ metric, values, line, height = 76, labels = 'short', showValues = true }: { metric: AvgMetric; values: (number | null)[]; line?: number | null; height?: number; labels?: 'short' | 'long'; showValues?: boolean }) {
  const max = Math.max(...values.filter((v): v is number => v != null && Number.isFinite(v)), line ?? 0, 1e-9) * 1.12;
  const h = (v: number | null) => (v == null || !Number.isFinite(v) ? 0 : (v / max) * 72);
  const wins: Win[] = [12, 6, 3];
  return (
    <figure className="m-0" aria-label={`${LABEL[metric]}: ${wins.map((n, i) => `${n} meses ${FMT[metric](values[i])}`).join(', ')}`}>
      <div className="relative grid grid-cols-3 items-end gap-2 border-b border-border" style={{ height }}>
        {wins.map((n, i) => (
          <div key={n} className="flex h-full flex-col items-center justify-end" title={`${n} meses: ${FMT[metric](values[i])}`}>
            {showValues && <span className="mb-0.5 whitespace-nowrap text-[11px] font-semibold tabular-nums">{SHORT[metric](values[i])}</span>}
            <i aria-hidden className="block w-[70%] max-w-[46px] rounded-t-[5px]" style={{ height: `${h(values[i])}%`, background: WIN_COLOR[n] }} />
          </div>
        ))}
        {line != null && Number.isFinite(line) && <span aria-hidden className="absolute inset-x-0 border-t-[1.5px] border-dashed border-fg/50" style={{ bottom: `${h(line)}%` }} />}
      </div>
      <figcaption className="mt-1 grid grid-cols-3 gap-2 text-center text-[10.5px] text-muted">
        {wins.map((n) => <span key={n}>{labels === 'long' ? `${n} meses` : `${n}m`}</span>)}
      </figcaption>
    </figure>
  );
}

export function TeamAverages() {
  const people = useCollection('people');
  const metrics = useCollection('person_metrics');
  const { byId } = useInstitutions();
  const { matches } = useScope();
  const [metric, setMetric] = React.useState<AvgMetric>('revenue');
  const [sort, setSort] = React.useState<{ k: AvgMetric | 'name'; n: Win; dir: 1 | -1 }>({ k: 'revenue', n: 3, dir: -1 });

  const entries = React.useMemo(() => metrics.items.filter((e) => matches(e.institution_id)), [metrics.items, matches]);
  const r = React.useMemo(() => buildAverages(entries, monthKey(todayISO())), [entries]);

  if (metrics.error) return <ErrorState message={metrics.error} onRetry={metrics.reload} />;
  if (metrics.loading || people.loading) return <Loading />;

  const person = (id: string) => people.items.find((p) => p.id === id);
  const nameOf = (id: string) => displayName(person(id)?.name ?? 'Pessoa removida');
  const instOf = (id: string) => [...new Set(entries.filter((e) => e.person_id === id).map((e) => e.institution_id))];
  const missing = people.items.filter((p) => p.active && (p.institution_ids.length ? p.institution_ids.some((i) => matches(i)) : matches(null)) && !r?.people.some((x) => x.person_id === p.id));

  if (!r) return <EmptyState icon={<Users size={22} />} title="Ainda não há números lançados" description="Lance leads, vendas e faturamento em Equipes › Números para ver as médias do time." />;

  const { ref, first, span, compare, team, teamCmp } = r;
  const cmpLabel = compare === 'long' ? '3 meses × 12 meses' : `${monthFull(ref)} × ${monthFull(addMonths(ref, -1))}`;
  const list = r.people;
  const val = (p: PersonAverages, n: Win, k: AvgMetric) => p.byWin[n][k];

  // Gráfico principal
  const rows = list.map((p) => ({ p, now: val(p, 3, metric), year: val(p, 12, metric), d: delta(metric, p.cmp[metric]) })).filter((x) => x.now != null);
  const ta = team[3][metric];
  const max = Math.max(...rows.flatMap((x) => [x.now ?? 0, x.year ?? 0]), ta ?? 0, 1e-9) * 1.05;
  const byNow = [...rows].sort((a, b) => (b.now ?? 0) - (a.now ?? 0));
  const byD = rows.filter((x) => x.d != null).sort((a, b) => b.d! - a.d!);
  const noCmp = rows.filter((x) => x.d == null);
  const dMax = Math.max(...byD.map((x) => Math.abs(x.d!)), 1);
  const unit = metric === 'conversion' ? ' p.p.' : '%';

  const sorted = [...list].sort((a, b) => (sort.k === 'name' ? nameOf(a.person_id).localeCompare(nameOf(b.person_id), 'pt-BR') * -sort.dir : ((val(a, sort.n, sort.k) ?? -1) - (val(b, sort.n, sort.k) ?? -1)) * sort.dir));
  const toggle = (k: AvgMetric | 'name', n: Win) => setSort((s) => (s.k === k && s.n === n ? { ...s, dir: s.dir === 1 ? -1 : 1 } : { k, n, dir: -1 }));

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted">
        Médias até <b className="text-fg">{monthFull(ref)}</b> · cinza = 12 meses, bronze = 6 meses, dourado = 3 meses (agora).
        Faturamento é a média por mês lançado; conversão e ticket são calculados sobre o total do período.
      </p>
      {span < 12 && (
        <p role="note" className="flex items-start gap-2 rounded-xl border border-gold-300/35 bg-gold-300/5 p-3 text-sm">
          <Info size={16} className="mt-0.5 shrink-0 text-gold" aria-hidden />
          <span>
            Há <b>{span} {span === 1 ? 'mês' : 'meses'}</b> de lançamentos ({monthFull(first)} a {monthFull(ref)}). Até completar 6 e 12 meses, essas médias usam os meses que existem
            {span <= 3 ? ', e por isso hoje ficam iguais à de 3 meses' : ''}.
            {compare === 'month' && ` Para mostrar quem está melhorando, por enquanto comparo ${monthFull(ref)} com ${monthFull(addMonths(ref, -1))}.`}
          </span>
        </p>
      )}

      <section aria-label="Média do time" className="grid gap-3 md:grid-cols-3">
        {AVG_METRICS.map((k) => (
          <Card key={k} className="border-t-2 border-t-gold-300/60 p-4">
            <p className="text-xs font-medium text-muted">{LABEL[k]} · média do time{k === 'revenue' ? ' por pessoa/mês' : ''}</p>
            <p className="mt-1 font-display text-[30px] font-bold leading-tight tabular-nums text-gold">{FMT[k](team[3][k])}</p>
            <div className="mt-3"><Bars3 metric={k} values={[team[12][k], team[6][k], team[3][k]]} height={84} labels="long" /></div>
            <p className="mt-2 text-xs text-muted">{cmpLabel}{compare === 'month' ? ' (quem lançou os dois)' : ''}: <Change metric={k} pair={teamCmp[k]} /></p>
          </Card>
        ))}
      </section>

      <Card>
        <CardHeader title={LABEL[metric]} icon={<TrendingUp size={16} />} subtitle={metric === 'revenue' ? 'Média de faturamento por mês lançado' : metric === 'conversion' ? 'Vendas ÷ leads somados no período' : 'Faturamento ÷ vendas somados no período'} />
        <div className="px-5 pt-3"><Segmented label="Métrica do gráfico" value={metric} onChange={setMetric} options={AVG_METRICS.map((k) => ({ value: k, label: LABEL[k] }))} /></div>
        <div className="grid gap-6 p-5 pt-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold">Quem está mais alto agora</h3>
            <p className="mb-3 text-xs text-muted">Barra = média dos últimos 3 meses. O risco cinza mostra a média de 12 meses; o tracejado, a média do time.</p>
            <ul className="space-y-2.5">
              {byNow.map((x) => (
                <li key={x.p.person_id} className="grid grid-cols-[minmax(0,1fr)_5rem] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)_5rem]" title={`${nameOf(x.p.person_id)} · 3 meses: ${FMT[metric](x.now)} · 12 meses: ${FMT[metric](x.year)}`}>
                  <span className="col-span-2 truncate text-xs text-muted sm:col-span-1 sm:text-sm sm:text-fg">{nameOf(x.p.person_id)}</span>
                  <span className="relative h-[18px] rounded-[5px] bg-surface-2">
                    <i aria-hidden className="block h-full rounded-[5px]" style={{ width: `${((x.now ?? 0) / max) * 100}%`, background: ta != null && (x.now ?? 0) < ta ? 'rgb(var(--gold-700))' : 'rgb(var(--gold-300))' }} />
                    {x.year != null && <i aria-hidden className="absolute -inset-y-1 w-[3px] -translate-x-1/2 rounded bg-muted" style={{ left: `${(x.year / max) * 100}%` }} />}
                    {ta != null && <i aria-hidden className="absolute -inset-y-1.5 border-l-2 border-dashed border-fg/60" style={{ left: `${(ta / max) * 100}%` }} />}
                  </span>
                  <b className="text-right tabular-nums">{FMT[metric](x.now)}</b>
                </li>
              ))}
            </ul>
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold">Quem está melhorando</h3>
            <p className="mb-3 text-xs text-muted">{compare === 'long' ? 'Média de 3 meses comparada com a de 12 meses.' : `${monthFull(ref)} comparado com ${monthFull(addMonths(ref, -1))}.`} Verde subiu, vermelho caiu.</p>
            <ul className="space-y-2.5">
              {byD.map((x) => {
                const up = x.d! >= 0;
                return (
                  <li key={x.p.person_id} className="grid grid-cols-[minmax(0,1fr)_4.5rem] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)_4.5rem]">
                    <span className="col-span-2 truncate text-xs text-muted sm:col-span-1 sm:text-sm sm:text-fg">{nameOf(x.p.person_id)}</span>
                    <span className="relative h-[18px] before:absolute before:-inset-y-1 before:left-1/2 before:border-l before:border-border">
                      <i aria-hidden className={cn('absolute inset-y-0', up ? 'left-1/2 rounded-r-[5px] bg-success' : 'right-1/2 rounded-l-[5px] bg-danger')} style={{ width: `${(Math.abs(x.d!) / dMax) * 50}%` }} />
                    </span>
                    <b className={cn('text-right tabular-nums', up ? 'text-success' : 'text-danger')}>{up ? '+' : '−'}{num1(x.d!)}{unit}</b>
                  </li>
                );
              })}
            </ul>
            {byD.length > 0 && <p aria-hidden className="mt-1 grid grid-cols-[minmax(0,1fr)_4.5rem] gap-3 text-[11px] text-muted sm:grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)_4.5rem]"><span className="hidden sm:block" /><span className="flex justify-between"><span>← caiu</span><span>subiu →</span></span><span /></p>}
            {noCmp.length > 0 && <p className="mt-3 text-xs text-muted">Sem mês para comparar: {noCmp.map((x) => nameOf(x.p.person_id)).join(', ')}.</p>}
          </div>
        </div>
      </Card>

      <section aria-labelledby="fichas">
        <h2 id="fichas" className="brand-title text-xl">Ficha de cada pessoa</h2>
        <p className="mb-3 text-sm text-muted">O número é a média de 3 meses. As barras são 12, 6 e 3 meses (passe o mouse para ver o valor); a linha tracejada é a média do time.</p>
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,330px),1fr))]">
          {[...list].sort((a, b) => (val(b, 3, 'revenue') ?? 0) - (val(a, 3, 'revenue') ?? 0)).map((p) => {
            const t = trendOf('revenue', delta('revenue', p.cmp.revenue));
            const insts = instOf(p.person_id);
            return (
              <Card key={p.person_id} className="p-4">
                <div className="mb-3 flex items-center gap-3">
                  <PersonAvatar name={nameOf(p.person_id)} color={byId[insts[0]]?.color} size={36} />
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{nameOf(p.person_id)}</p>
                    <p className="truncate text-xs text-muted">{insts.map((i) => byId[i]?.name ?? '').filter(Boolean).join(' · ')} · {p.launched} {p.launched === 1 ? 'mês lançado' : 'meses lançados'}</p>
                  </div>
                  <span className={cn('ml-auto shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                    t === 'up' ? 'border-success/50 text-success' : t === 'down' ? 'border-danger/50 text-danger' : 'border-border text-muted')}>
                    {t == null ? 'Só 1 mês' : t === 'up' ? 'Melhorando' : t === 'down' ? 'Caindo' : 'Estável'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  {AVG_METRICS.map((k) => (
                    <div key={k} className="min-w-0">
                      <p className="text-xs text-muted">{k === 'ticket' ? 'Ticket' : LABEL[k]}</p>
                      <p className="mb-1.5 whitespace-nowrap text-[15px] font-semibold tabular-nums">{FMT[k](val(p, 3, k))}</p>
                      <Bars3 metric={k} values={[val(p, 12, k), val(p, 6, k), val(p, 3, k)]} line={team[3][k]} height={60} showValues={false} />
                      <p className="mt-1"><Change metric={k} pair={p.cmp[k]} empty="—" /></p>
                    </div>
                  ))}
                </div>
              </Card>
            );
          })}
        </div>
        {missing.length > 0 && <p className="mt-3 text-xs text-muted">Sem lançamentos: {missing.map((p) => displayName(p.name)).join(', ')}.</p>}
      </section>

      <details className="card p-4">
        <summary className="cursor-pointer text-sm font-semibold">Ver tabela com todos os números</summary>
        <p className="mt-2 text-xs text-muted">Clique no nome de uma coluna para ordenar. Quem tem menos meses lançados tem a média só dos meses que existem.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <caption className="sr-only">Médias de 3, 6 e 12 meses por pessoa</caption>
            <thead>
              <tr><th />{AVG_METRICS.map((k) => <th key={k} colSpan={3} className="border-l border-border pb-1 text-center font-semibold text-gold">{LABEL[k]}</th>)}</tr>
              <tr className="border-b border-border text-xs text-muted">
                <th className="py-2 text-left font-normal"><button type="button" className="hover:text-fg" onClick={() => toggle('name', 3)}>Pessoa</button></th>
                {AVG_METRICS.flatMap((k) => WINDOWS.map((n) => (
                  <th key={k + n} className={cn('px-2 py-2 text-right font-normal', n === 3 && 'border-l border-border bg-gold-300/5')} aria-sort={sort.k === k && sort.n === n ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                    <button type="button" className={cn('hover:text-fg', sort.k === k && sort.n === n && 'text-fg')} onClick={() => toggle(k, n)}>{n} meses{sort.k === k && sort.n === n ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}</button>
                  </th>
                )))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((p) => (
                <tr key={p.person_id} className="border-b border-border/60">
                  <td className="py-2 pr-2">{nameOf(p.person_id)}</td>
                  {AVG_METRICS.flatMap((k) => WINDOWS.map((n) => <td key={k + n} className={cn('px-2 py-2 text-right tabular-nums', n === 3 && 'border-l border-border bg-gold-300/5')}>{FMT[k](val(p, n, k))}</td>))}
                </tr>
              ))}
              <tr className="font-semibold text-gold">
                <td className="py-2 pr-2">Média do time</td>
                {AVG_METRICS.flatMap((k) => WINDOWS.map((n) => <td key={k + n} className={cn('px-2 py-2 text-right tabular-nums', n === 3 && 'border-l border-border bg-gold-300/5')}>{FMT[k](team[n][k])}</td>))}
              </tr>
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

