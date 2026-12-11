import * as React from 'react';
import {
  Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, LabelList, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { prefersReducedMotion } from '@/components/ui/fx';
import { cn } from '@/lib/utils';

/**
 * Gráficos da aba Números (recharts), no visual da Central: dourado em degradê, cantos arredondados,
 * mês atual em destaque, média tracejada e dica flutuante. Cada gráfico tem descrição acessível (figure + aria-label)
 * e a tabela de histórico mostra os mesmos números em texto.
 */

export interface Point { label: string; full: string; value: number | null; team?: number | null }

const AXIS = { tickLine: false, axisLine: false, tick: { fill: 'rgb(var(--muted))', fontSize: 11 } } as const;
const anim = () => ({ isAnimationActive: !prefersReducedMotion(), animationDuration: 800, animationEasing: 'ease-out' as const });

function TipCard({ title, rows }: { title: string; rows: { label: string; value: string; color?: string; dashed?: boolean }[] }) {
  return (
    <div className="min-w-[150px] rounded-xl border border-border/80 bg-surface-2/95 px-3 py-2 text-xs shadow-xl backdrop-blur">
      <p className="mb-1 font-semibold text-fg">{title}</p>
      {rows.map((r) => (
        <p key={r.label} className="flex items-center justify-between gap-4 text-muted">
          <span className="flex items-center gap-1.5">
            {r.color && (r.dashed
              ? <i aria-hidden className="inline-block w-3 border-t-2 border-dashed" style={{ borderColor: r.color }} />
              : <i aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: r.color }} />)}
            {r.label}
          </span>
          <b className="font-semibold tabular-nums text-fg">{r.value}</b>
        </p>
      ))}
    </div>
  );
}

export function ChartLegend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          {i.dashed
            ? <span aria-hidden className="inline-block w-4 border-t-2 border-dashed" style={{ borderColor: i.color }} />
            : <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: i.color }} />}
          {i.label}
        </li>
      ))}
    </ul>
  );
}

function describe(name: string, data: Point[], format: (v: number) => string) {
  return `${name}: ${data.map((d) => `${d.full} ${d.value == null ? 'sem lançamento' : format(d.value)}`).join('; ')}.`;
}

/** Barras mês a mês: último mês em dourado cheio, meses sem lançamento tracejados e linha da média do período. */
export function TrendBars({ data, format, short, name, avg, avgLabel, height = 170 }: {
  data: Point[]; format: (v: number) => string; short?: (v: number) => string; name: string; avg?: number | null; avgLabel?: string; height?: number;
}) {
  const id = React.useId().replace(/:/g, '');
  const max = Math.max(1, ...data.map((d) => d.value ?? 0), avg ?? 0);
  const rows = data.map((d, i) => ({ ...d, ghost: d.value == null ? max * 0.14 : null, last: i === data.length - 1 }));
  const lastIdx = rows.length - 1;
  return (
    <figure role="img" aria-label={describe(name, data, format)} className="m-0" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 22, right: 6, left: 6, bottom: 0 }} barCategoryGap={data.length > 8 ? '24%' : '32%'}>
          <defs>
            <linearGradient id={`${id}-cur`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="rgb(var(--gold-100))" /><stop offset="1" stopColor="rgb(var(--gold-300))" /></linearGradient>
            <linearGradient id={`${id}-old`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="rgb(var(--chart-1))" stopOpacity={0.85} /><stop offset="1" stopColor="rgb(var(--chart-1))" stopOpacity={0.35} /></linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="rgb(var(--border))" strokeOpacity={0.5} />
          <XAxis dataKey="label" {...AXIS} interval={0} />
          <YAxis hide domain={[0, max * 1.08]} />
          <Tooltip cursor={{ fill: 'rgb(var(--surface-3))', opacity: 0.6, radius: 8 } as object}
            content={({ active, payload }) => {
              const p = active && payload?.[0]?.payload as (typeof rows)[number] | undefined;
              if (!p) return null;
              return <TipCard title={p.full} rows={[{ label: name, value: p.value == null ? 'falta lançar' : format(p.value), color: 'rgb(var(--gold-300))' }, ...(avg != null ? [{ label: avgLabel ?? 'Média', value: format(avg), color: 'rgb(var(--fg))', dashed: true }] : [])]} />;
            }} />
          <Bar dataKey="value" stackId="s" radius={[7, 7, 3, 3]} maxBarSize={44} {...anim()}>
            {rows.map((r, i) => <Cell key={r.full} fill={`url(#${id}-${i === lastIdx ? 'cur' : 'old'})`} className={i === lastIdx ? 'chart-glow' : undefined} />)}
            <LabelList dataKey="value" content={(props: { x?: number | string; y?: number | string; width?: number | string; index?: number; value?: unknown }) => {
              const { x, y, width, index, value } = props;
              if (index !== lastIdx || value == null) return null;
              return <text x={Number(x) + Number(width) / 2} y={Number(y) - 7} textAnchor="middle" className="fill-fg text-[11px] font-bold">{(short ?? format)(Number(value))}</text>;
            }} />
          </Bar>
          <Bar dataKey="ghost" stackId="s" fill="transparent" stroke="rgb(var(--muted))" strokeDasharray="3 3" strokeOpacity={0.7} radius={[6, 6, 3, 3]} maxBarSize={44} isAnimationActive={false} />
          {avg != null && <ReferenceLine y={avg} stroke="rgb(var(--fg))" strokeOpacity={0.55} strokeDasharray="5 4" ifOverflow="extendDomain" />}
        </BarChart>
      </ResponsiveContainer>
    </figure>
  );
}

/** Linha com área em degradê (a pessoa) e a média do time tracejada. Último ponto destacado. */
export function TrendLine({ data, format, name, teamLabel = 'Média do time', height = 170 }: {
  data: Point[]; format: (v: number) => string; name: string; teamLabel?: string; height?: number;
}) {
  const id = React.useId().replace(/:/g, '');
  const vals = data.flatMap((d) => [d.value, d.team ?? null]).filter((v): v is number => v != null);
  const lo = vals.length ? Math.min(...vals) : 0, hi = vals.length ? Math.max(...vals) : 1, pad = Math.max((hi - lo) * 0.3, Math.abs(hi) * 0.15, 0.0001);
  const lastIdx = data.reduce((b, d, i) => (d.value != null ? i : b), -1);
  return (
    <figure role="img" aria-label={describe(name, data, format)} className="m-0" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 22, right: 14, left: 14, bottom: 0 }}>
          <defs>
            <linearGradient id={`${id}-area`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="rgb(var(--gold-300))" stopOpacity={0.38} /><stop offset="1" stopColor="rgb(var(--gold-300))" stopOpacity={0} /></linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="rgb(var(--border))" strokeOpacity={0.5} />
          <XAxis dataKey="label" {...AXIS} interval={0} padding={{ left: 4, right: 4 }} />
          <YAxis hide domain={[Math.max(0, lo - pad), hi + pad]} />
          <Tooltip cursor={{ stroke: 'rgb(var(--gold-300))', strokeOpacity: 0.4, strokeDasharray: '3 3' }}
            content={({ active, payload }) => {
              const p = active && payload?.[0]?.payload as Point | undefined;
              if (!p) return null;
              return <TipCard title={p.full} rows={[{ label: name, value: p.value == null ? 'falta lançar' : format(p.value), color: 'rgb(var(--gold-300))' }, ...(p.team != null ? [{ label: teamLabel, value: format(p.team), color: 'rgb(var(--muted))', dashed: true }] : [])]} />;
            }} />
          <Line type="monotone" dataKey="team" stroke="rgb(var(--muted))" strokeWidth={1.6} strokeDasharray="5 4" dot={false} activeDot={false} connectNulls {...anim()} />
          <Area type="monotone" dataKey="value" stroke="rgb(var(--gold-300))" strokeWidth={2.6} fill={`url(#${id}-area)`} className="chart-glow" connectNulls
            dot={(p: { cx?: number; cy?: number; index?: number }) => p.index === lastIdx && p.cx != null && p.cy != null
              ? <g key="last"><circle cx={p.cx} cy={p.cy} r={9} fill="rgb(var(--gold-300))" opacity={0.18} /><circle cx={p.cx} cy={p.cy} r={4.5} fill="rgb(var(--gold-100))" stroke="rgb(var(--surface))" strokeWidth={2} /><text x={p.cx + 6} y={p.cy - 13} textAnchor="end" className="fill-fg text-[11px] font-bold">{data[lastIdx].value != null ? format(data[lastIdx].value!) : ''}</text></g>
              : <g key={`d${p.index}`} />}
            activeDot={{ r: 5, fill: 'rgb(var(--gold-100))', stroke: 'rgb(var(--surface))', strokeWidth: 2 }} {...anim()} />
        </ComposedChart>
      </ResponsiveContainer>
    </figure>
  );
}

/** Barras horizontais por pessoa, com a média do time marcada. Quem está abaixo da média fica em tom mais fraco. */
export function PersonBars({ data, format, name, avg, onPick, height }: {
  data: { id: string; label: string; value: number }[]; format: (v: number) => string; name: string; avg: number | null; onPick?: (id: string) => void; height?: number;
}) {
  const id = React.useId().replace(/:/g, '');
  const max = Math.max(...data.map((d) => d.value), avg ?? 0) * 1.12 || 1;
  return (
    <figure role="img" aria-label={`${name}: ${data.map((d) => `${d.label} ${format(d.value)}`).join('; ')}${avg != null ? `; média do time ${format(avg)}` : ''}.`} className="m-0" style={{ height: height ?? Math.max(120, data.length * 38 + 24) }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 56, left: 0, bottom: 0 }} barCategoryGap="28%">
          <defs>
            <linearGradient id={`${id}-hi`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="rgb(var(--gold-300))" stopOpacity={0.55} /><stop offset="1" stopColor="rgb(var(--gold-100))" /></linearGradient>
            <linearGradient id={`${id}-lo`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="rgb(var(--chart-1))" stopOpacity={0.3} /><stop offset="1" stopColor="rgb(var(--chart-1))" stopOpacity={0.75} /></linearGradient>
          </defs>
          <XAxis type="number" hide domain={[0, max]} />
          <YAxis type="category" dataKey="label" {...AXIS} width={116} tick={{ fill: 'rgb(var(--fg))', fontSize: 12 }} />
          <Tooltip cursor={{ fill: 'rgb(var(--surface-3))', opacity: 0.6 }}
            content={({ active, payload }) => {
              const p = active && payload?.[0]?.payload as { label: string; value: number } | undefined;
              if (!p) return null;
              return <TipCard title={p.label} rows={[{ label: name, value: format(p.value), color: 'rgb(var(--gold-300))' }, ...(avg != null ? [{ label: 'Média do time', value: format(avg), color: 'rgb(var(--fg))', dashed: true }] : [])]} />;
            }} />
          <Bar dataKey="value" radius={[3, 8, 8, 3]} maxBarSize={20} onClick={(d: { id?: string }) => d.id && onPick?.(d.id)} className={cn(onPick && 'cursor-pointer')} {...anim()}>
            {data.map((d) => <Cell key={d.id} fill={`url(#${id}-${avg != null && d.value < avg ? 'lo' : 'hi'})`} />)}
            <LabelList dataKey="value" position="right" formatter={(v: unknown) => format(Number(v))} className="fill-fg text-[11px] font-semibold" />
          </Bar>
          {avg != null && <ReferenceLine x={avg} stroke="rgb(var(--fg))" strokeOpacity={0.6} strokeDasharray="5 4" />}
        </BarChart>
      </ResponsiveContainer>
    </figure>
  );
}

/** Faixa "posição no time": cada pessoa é um ponto; a pessoa escolhida em dourado; traço = média. */
export function PositionStrip({ label, items, meId, format, onPick }: {
  label: string; items: { id: string; name: string; v: number }[]; meId: string; format: (v: number) => string; onPick?: (id: string) => void;
}) {
  if (!items.length) return null;
  const vs = items.map((x) => x.v), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
  const X = (v: number) => (items.length === 1 ? 50 : 4 + ((v - lo) / span) * 92);
  const avg = vs.reduce((a, b) => a + b, 0) / vs.length;
  const me = items.find((x) => x.id === meId);
  const pos = me ? [...vs].sort((a, b) => b - a).indexOf(me.v) + 1 : null;
  return (
    <div className="grid grid-cols-[84px_minmax(0,1fr)_88px] items-center gap-3 py-2 text-sm sm:grid-cols-[110px_minmax(0,1fr)_100px]">
      <span className="text-muted">{label}</span>
      <div className="relative h-8" role="img" aria-label={me ? `${label}: ${me.name} é ${pos}º de ${items.length}, com ${format(me.v)}; média ${format(avg)}` : label}>
        <span aria-hidden className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-gradient-to-r from-surface-3 via-surface-3 to-gold-300/40" />
        <span aria-hidden title={`Média do time: ${format(avg)}`} className="absolute top-1 h-6 w-0.5 -translate-x-1/2 rounded bg-fg/60" style={{ left: `${X(avg)}%` }} />
        {items.filter((x) => x.id !== meId).map((x) => (
          <button key={x.id} type="button" title={`${x.name}: ${format(x.v)}`} aria-label={`Abrir ${x.name} (${format(x.v)})`} onClick={() => onPick?.(x.id)}
            className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-muted/70 transition hover:scale-125 hover:bg-fg" style={{ left: `${X(x.v)}%` }} />
        ))}
        {me && <span aria-hidden className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-gold-gradient shadow-[0_0_0_4px_rgb(var(--gold-300)/0.2)]" style={{ left: `${X(me.v)}%` }} />}
      </div>
      <span className="text-right">
        <b className="block font-semibold tabular-nums">{me ? format(me.v) : '—'}</b>
        {pos && <span className="text-[11px] text-muted">{pos}º de {items.length}</span>}
      </span>
    </div>
  );
}
