import * as React from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { useCollection } from '@/data/store';
import { useInstitutions } from '@/app/hooks';
import { Card, CardHeader, Stat } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { dailySeries, monthOf, monthSummary, monthlySeries, projectMonth } from '@/lib/dispatch';
import { fmtBRL, fmtInt } from '@/lib/metrics';
import { MONTHS, shiftMonth, todayISO } from '@/lib/time';
import { CountUp } from '@/components/ui/fx';
import { cn } from '@/lib/utils';

/**
 * Gráficos de disparos do mês, sobre os mesmos registros das outras abas (nada é gravado aqui):
 * gasto acumulado × orçamento (com projeção), leads por dia (API × Evolution), gasto por BU e os últimos 6 meses.
 * Cores: chart-1 (dourado) = API/gasto, chart-2 (azul) = Evolution — par validado para daltonismo nos dois temas.
 */

const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`;
const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
const shortMonth = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1].slice(0, 3)}/${m.slice(2, 4)}`;
const kBRL = (v: number) => (Math.abs(v) >= 1000 ? `R$ ${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : `R$ ${Math.round(v)}`);
/** Escala "redonda" para o eixo: 0 até um teto bonito, em 4 passos (1, 2, 2,5 ou 5 × 10ⁿ). */
function niceTicks(max: number): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((v) => v >= raw) ?? 10 * mag;
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => Math.round(i * step * 100) / 100);
}
const kInt = (v: number) => (v >= 1000 ? `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : String(v));

const AXIS = { tickLine: false, axisLine: false, tick: { fill: 'rgb(var(--muted))', fontSize: 12 } } as const;
const GRID = <CartesianGrid vertical={false} stroke="rgb(var(--border))" />;
const TIP = {
  contentStyle: { background: 'rgb(var(--surface-2))', border: '1px solid rgb(var(--border))', borderRadius: 10, color: 'rgb(var(--fg))', fontSize: 12 },
  labelStyle: { color: 'rgb(var(--muted))', marginBottom: 2 },
  separator: ': ',
  itemStyle: { color: 'rgb(var(--fg))', padding: 0 },
};

function Legend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 px-5 pt-1 text-xs text-muted">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          {i.dashed
            ? <span aria-hidden className="inline-block w-4 border-t-2 border-dashed" style={{ borderColor: i.color }} />
            : <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} />}
          {i.label}
        </li>
      ))}
    </ul>
  );
}

export function ChartsTab({ scoped }: { scoped: string[] }) {
  const dispatches = useCollection('dispatches');
  const budgets = useCollection('dispatch_budgets');
  const { byId } = useInstitutions();
  const today = todayISO();
  const [month, setMonth] = React.useState(monthOf(today));

  const days = React.useMemo(() => dailySeries(dispatches.items, scoped, month, today), [dispatches.items, scoped, month, today]);
  const total = monthSummary(dispatches.items, budgets.items, scoped, month);
  const projected = projectMonth(days, today);
  const isCurrent = month === monthOf(today);
  const workdaysPassed = days.filter((d) => d.workday && d.date <= today).length;
  const perWorkday = workdaysPassed ? total.spent / workdaysPassed : null;
  const leadsPerWorkday = workdaysPassed ? (total.leadsApi + total.leadsEvolution) / workdaysPassed : null;
  const costPerLead = total.leadsApi ? total.spent / total.leadsApi : null;
  const months = React.useMemo(() => monthlySeries(dispatches.items, budgets.items, scoped, month, 6), [dispatches.items, budgets.items, scoped, month]);
  const hasData = days.some((d) => d.api || d.evolution);

  // Acumulado + linha de projeção (de hoje até o último dia), só no mês corrente.
  const lastDay = days[days.length - 1];
  const todayPoint = days.find((d) => d.date === today);
  const cumData = days.map((d) => ({
    ...d,
    projection: isCurrent && projected != null && todayPoint && d.date >= today
      ? Math.round((todayPoint.cumulative! + ((projected - todayPoint.cumulative!) * (d.day - todayPoint.day)) / Math.max(1, lastDay.day - todayPoint.day)) * 100) / 100
      : null,
  }));
  const barDays = days.filter((d) => d.workday || d.api || d.evolution);
  const perBu = scoped.map((id) => ({ id, name: byId[id]?.name ?? 'BU', s: monthSummary(dispatches.items, budgets.items, [id], month) }))
    .sort((a, b) => b.s.spent - a.s.spent);
  const buMax = Math.max(1, ...perBu.map((b) => Math.max(b.s.spent, b.s.budget ?? 0)));
  const over = projected != null && total.budget != null && projected > total.budget;
  const cumTicks = niceTicks(Math.max(total.spent, projected ?? 0, total.budget ?? 0));
  const monthTicks = niceTicks(Math.max(...months.map((m) => Math.max(m.spent, m.budget ?? 0))));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="icon" aria-label="Mês anterior" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={18} /></Button>
        <span className="min-w-[150px] text-center text-sm font-medium">{cap(monthLabel(month))}</span>
        <Button variant="ghost" size="icon" aria-label="Próximo mês" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={18} /></Button>
      </div>

      <section aria-label="Números do mês" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat className="fx-rise" style={{ ['--i' as string]: 0 }} label={isCurrent ? 'Projeção para o fim do mês' : 'Gasto no mês'} tone={over ? 'danger' : 'neutral'}
          value={projected == null ? '—' : <CountUp value={projected} format={fmtBRL} />}
          hint={total.budget == null ? 'Sem orçamento definido' : over ? `Passa do orçamento de ${fmtBRL(total.budget)}` : `Orçamento: ${fmtBRL(total.budget)}`} />
        <Stat className="fx-rise" style={{ ['--i' as string]: 1 }} label="Gasto por dia útil" value={perWorkday == null ? '—' : <CountUp value={perWorkday} format={fmtBRL} />} hint={`${workdaysPassed} dia(s) útil(eis) até agora`} />
        <Stat className="fx-rise" style={{ ['--i' as string]: 2 }} label="Custo médio por lead (API)" value={costPerLead == null ? '—' : fmtBRL(costPerLead)} hint={`${fmtInt(total.leadsApi)} leads pela API`} />
        <Stat className="fx-rise" style={{ ['--i' as string]: 3 }} label="Leads por dia útil" value={leadsPerWorkday == null ? '—' : <CountUp value={Math.round(leadsPerWorkday)} format={(n) => fmtInt(Math.round(n))} />} hint="API + Evolution" />
      </section>

      {!hasData && <p className="text-sm text-muted">Nenhum disparo registrado em {monthLabel(month)}. Os gráficos se preenchem conforme você registra na aba Dia.</p>}

      <div className="grid gap-4 xl:grid-cols-2 [&>*]:min-w-0">
        <Card className="fx-rise pb-4" style={{ ['--i' as string]: 4 }}>
          <CardHeader title="Gasto acumulado" subtitle={total.budget != null ? `Orçamento do mês: ${fmtBRL(total.budget)}` : 'Sem orçamento definido para o mês'} />
          <Legend items={[{ label: 'Gasto até hoje', color: 'rgb(var(--chart-1))' }, ...(isCurrent && projected != null ? [{ label: 'Projeção no ritmo atual', color: 'rgb(var(--chart-1))', dashed: true }] : []), ...(total.budget != null ? [{ label: 'Orçamento', color: 'rgb(var(--muted))', dashed: true }] : [])]} />
          <div className="h-60 px-2 pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={cumData} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                {GRID}
                <XAxis dataKey="day" {...AXIS} interval="preserveStartEnd" minTickGap={16} />
                <YAxis {...AXIS} width={84} tickFormatter={kBRL} ticks={cumTicks} domain={[0, cumTicks[cumTicks.length - 1]]} />
                <Tooltip {...TIP} labelFormatter={(l) => `Dia ${l}`}
                  formatter={(v: unknown, n: unknown) => [fmtBRL(Number(v)), n === 'projection' ? 'Projeção' : 'Acumulado']} />
                {total.budget != null && <ReferenceLine y={total.budget} stroke="rgb(var(--muted))" strokeDasharray="4 4" label={{ value: 'Orçamento', position: 'insideBottomLeft', fill: 'rgb(var(--muted))', fontSize: 11 }} />}
                <Area type="monotone" dataKey="cumulative" stroke="rgb(var(--chart-1))" strokeWidth={2} fill="rgb(var(--chart-1))" fillOpacity={0.14}
                  connectNulls={false} dot={false} activeDot={{ r: 4, stroke: 'rgb(var(--surface))', strokeWidth: 2 }} isAnimationActive={false} />
                <Line type="linear" dataKey="projection" stroke="rgb(var(--chart-1))" strokeWidth={2} strokeDasharray="5 5" dot={false} activeDot={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="fx-rise pb-4" style={{ ['--i' as string]: 5 }}>
          <CardHeader title="Leads disparados por dia" subtitle="Dias úteis do mês" />
          <Legend items={[{ label: 'API', color: 'rgb(var(--chart-1))' }, { label: 'Evolution', color: 'rgb(var(--chart-2))' }]} />
          <div className="h-60 px-2 pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={barDays} margin={{ top: 8, right: 12, left: 4, bottom: 0 }} barCategoryGap="22%">
                {GRID}
                <XAxis dataKey="day" {...AXIS} interval="preserveStartEnd" minTickGap={10} />
                <YAxis {...AXIS} width={48} tickFormatter={kInt} allowDecimals={false} />
                <Tooltip {...TIP} cursor={{ fill: 'rgb(var(--surface-2))' }} labelFormatter={(l) => `Dia ${l}`}
                  formatter={(v: unknown, n: unknown) => [`${fmtInt(Number(v))} leads`, n === 'api' ? 'API' : 'Evolution']} />
                <Bar dataKey="api" stackId="l" fill="rgb(var(--chart-1))" stroke="rgb(var(--surface))" strokeWidth={1} maxBarSize={22} isAnimationActive={false} />
                <Bar dataKey="evolution" stackId="l" fill="rgb(var(--chart-2))" stroke="rgb(var(--surface))" strokeWidth={1} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="fx-rise pb-5" style={{ ['--i' as string]: 6 }}>
          <CardHeader title="Gasto por BU" subtitle="Barra = gasto · risco = orçamento do mês" />
          <ul className="mt-3 space-y-4 px-5">
            {perBu.map(({ id, name, s }) => {
              const pctSpent = (s.spent / buMax) * 100, pctBudget = s.budget != null ? (s.budget / buMax) * 100 : null;
              const blown = s.status === 'estourado';
              return (
                <li key={id}>
                  <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                    <span className="font-medium">{name}</span>
                    <span className="tabular-nums text-muted">
                      <span className="font-semibold text-fg">{fmtBRL(s.spent)}</span>{s.budget != null ? ` de ${fmtBRL(s.budget)}` : ' · sem orçamento'}
                      {blown && <span className="ml-2 inline-flex items-center gap-1 text-danger"><AlertTriangle size={12} aria-hidden />estourado</span>}
                    </span>
                  </div>
                  <div className="relative h-3 rounded-full bg-surface-3" role="img" aria-label={`${name}: ${fmtBRL(s.spent)} gastos${s.budget != null ? ` de ${fmtBRL(s.budget)}` : ''}`}>
                    <div className={cn('h-full rounded-full', blown ? 'bg-danger' : 'bg-[rgb(var(--chart-1))]')} style={{ width: `${Math.max(pctSpent, s.spent > 0 ? 1.5 : 0)}%` }} />
                    {pctBudget != null && <span aria-hidden className="absolute -top-1 h-5 w-0.5 rounded bg-fg/80" style={{ left: `calc(${pctBudget}% - 1px)` }} />}
                  </div>
                  <p className="mt-1 text-xs tabular-nums text-muted">{fmtInt(s.leadsApi)} leads API · {fmtInt(s.leadsEvolution)} leads Evolution</p>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card className="fx-rise pb-4" style={{ ['--i' as string]: 7 }}>
          <CardHeader title="Últimos 6 meses" subtitle="Gasto de cada mês com a API" />
          <Legend items={[{ label: 'Gasto', color: 'rgb(var(--chart-1))' }, { label: 'Orçamento', color: 'rgb(var(--muted))', dashed: true }]} />
          <div className="h-60 px-2 pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={months.map((m) => ({ ...m, label: shortMonth(m.month) }))} margin={{ top: 8, right: 12, left: 4, bottom: 0 }} barCategoryGap="30%">
                {GRID}
                <XAxis dataKey="label" {...AXIS} />
                <YAxis {...AXIS} width={84} tickFormatter={kBRL} ticks={monthTicks} domain={[0, monthTicks[monthTicks.length - 1]]} />
                <Tooltip {...TIP} cursor={{ fill: 'rgb(var(--surface-2))' }}
                  formatter={(v: unknown, n: unknown) => [v == null ? 'Não definido' : fmtBRL(Number(v)), n === 'budget' ? 'Orçamento' : 'Gasto']} />
                <Bar dataKey="spent" fill="rgb(var(--chart-1))" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
                <Line type="linear" dataKey="budget" stroke="rgb(var(--muted))" strokeWidth={2} strokeDasharray="4 4" dot={{ r: 3, fill: 'rgb(var(--muted))', strokeWidth: 0 }} connectNulls={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <details className="card px-5 py-4">
        <summary className="cursor-pointer text-sm font-medium">Ver os números em tabela</summary>
        <div className="scrollbar-thin relative mt-3 overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <caption className="sr-only">Disparos por dia em {monthLabel(month)}</caption>
            <thead><tr className="text-left text-xs text-muted"><th className="py-2 font-normal">Dia</th><th className="text-right font-normal">Leads API</th><th className="text-right font-normal">Leads Evolution</th><th className="text-right font-normal">Gasto do dia</th><th className="text-right font-normal">Acumulado</th></tr></thead>
            <tbody>
              {days.filter((d) => d.api || d.evolution).map((d) => (
                <tr key={d.date} className="border-t border-border/60 tabular-nums">
                  <td className="py-1.5">{String(d.day).padStart(2, '0')}/{month.slice(5, 7)}</td>
                  <td className="text-right">{fmtInt(d.api)}</td><td className="text-right">{fmtInt(d.evolution)}</td>
                  <td className="text-right">{fmtBRL(d.spent)}</td><td className="text-right">{d.cumulative == null ? '—' : fmtBRL(d.cumulative)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
