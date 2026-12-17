/**
 * Números por pessoa (aba Equipes › Números) — funções PURAS (sem banco, sem React).
 *
 * Regras (as mesmas de `metrics.ts`):
 * - Só leads, vendas (campo `enrollments`) e faturamento (`revenue`) são digitados; conversão e ticket são calculados.
 * - Médias de um período usam só os meses COM lançamento (mês vazio não vira zero):
 *   leads, vendas e faturamento = média por mês; conversão = Σ vendas ÷ Σ leads; ticket = Σ faturamento ÷ Σ vendas.
 * - Faturamento vazio num mês fica fora da média de faturamento e do ticket (o resto do mês conta).
 * - Média do time: pessoas com lançamento no mesmo mês e instituição; conversão e ticket ponderados (Σ/Σ).
 */
import type { PersonMetric } from '@/domain/types';
import { addMonths, conversion, fmtBRL, ticket, totals, type MonthTotals } from '@/lib/metrics';

type Entry = Pick<PersonMetric, 'person_id' | 'institution_id' | 'month' | 'leads' | 'enrollments' | 'revenue'>;

/** Os `n` meses que terminam em `end` ('yyyy-mm-01'), do mais antigo ao mais recente. */
export const lastMonths = (end: string, n: number) => Array.from({ length: n }, (_, i) => addMonths(end, i - n + 1));

/** Último mês com lançamento até `month` (inclusive), olhando até `lookback` meses para trás. */
export function lastLaunched(entries: Entry[], month: string, lookback = 24): string | null {
  for (let i = 0; i < lookback; i++) {
    const m = addMonths(month, -i);
    if (entries.some((e) => e.month === m)) return m;
  }
  return null;
}

export interface PeriodAverage {
  /** Meses com lançamento usados na média (0 → tudo null). */
  months: number;
  leads: number | null; sales: number | null; revenue: number | null;
  conversion: number | null; ticket: number | null;
}

/** Média de um período (lista de meses) para os lançamentos dados (normalmente de uma pessoa). */
export function periodAverage(entries: Entry[], months: string[]): PeriodAverage {
  const got = months.map((m) => totals(entries, m)).filter((x): x is MonthTotals => !!x);
  if (!got.length) return { months: 0, leads: null, sales: null, revenue: null, conversion: null, ticket: null };
  const withRev = got.filter((x) => x.revenue != null);
  const sum = (list: MonthTotals[], k: 'leads' | 'enrollments' | 'revenue') => list.reduce((s, x) => s + (x[k] ?? 0), 0);
  return {
    months: got.length,
    leads: sum(got, 'leads') / got.length,
    sales: sum(got, 'enrollments') / got.length,
    revenue: withRev.length ? sum(withRev, 'revenue') / withRev.length : null,
    conversion: conversion({ leads: sum(got, 'leads'), enrollments: sum(got, 'enrollments') }),
    ticket: withRev.length ? ticket({ enrollments: sum(withRev, 'enrollments'), revenue: sum(withRev, 'revenue') }) : null,
  };
}

export interface TeamMonth {
  /** Pessoas com lançamento no mês. */
  people: number;
  rows: { person_id: string; t: MonthTotals }[];
  /** Média por pessoa. */
  leads: number; sales: number; revenue: number | null;
  /** Ponderadas (Σ/Σ). */
  conversion: number | null; ticket: number | null;
  /** Somas do time. */
  sum: { leads: number; sales: number; revenue: number | null };
}

/** Números do time num mês (os lançamentos já vêm filtrados pela instituição). Ninguém lançou → null. */
export function teamMonth(entries: Entry[], month: string): TeamMonth | null {
  const ids = [...new Set(entries.filter((e) => e.month === month).map((e) => e.person_id))];
  if (!ids.length) return null;
  const rows = ids.map((id) => ({ person_id: id, t: totals(entries.filter((e) => e.person_id === id), month)! }));
  const leads = rows.reduce((s, r) => s + r.t.leads, 0), sales = rows.reduce((s, r) => s + r.t.enrollments, 0);
  const withRev = rows.filter((r) => r.t.revenue != null);
  const rev = withRev.reduce((s, r) => s + (r.t.revenue ?? 0), 0);
  return {
    people: rows.length, rows,
    leads: leads / rows.length, sales: sales / rows.length, revenue: withRev.length ? rev / withRev.length : null,
    conversion: conversion({ leads, enrollments: sales }),
    ticket: withRev.length ? ticket({ enrollments: withRev.reduce((s, r) => s + r.t.enrollments, 0), revenue: rev }) : null,
    sum: { leads, sales, revenue: withRev.length ? rev : null },
  };
}

/** Posição (1 = maior) de `id` entre os valores não vazios. Sem valor → null. */
export function rankOf(values: { id: string; v: number | null }[], id: string): { pos: number; of: number } | null {
  const list = values.filter((x): x is { id: string; v: number } => x.v != null && Number.isFinite(x.v)).sort((a, b) => b.v - a.v);
  const i = list.findIndex((x) => x.id === id);
  return i < 0 ? null : { pos: i + 1, of: list.length };
}

export type InsightTone = 'bom' | 'atencao' | 'info';
export interface Insight { tone: InsightTone; text: string }

const pct1 = (v: number) => (v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const brl = (v: number) => fmtBRL(v);

/**
 * "Leitura do mês": frases geradas só a partir dos números (nada de opinião).
 * `n` é o tamanho do período da média (3, 6 ou 12 meses); `best` diz se o faturamento do mês é o maior do período.
 */
export function insights({ cur, avg, team, n, best }: { cur: MonthTotals; avg: PeriodAverage; team: TeamMonth | null; n: number; best: boolean }): Insight[] {
  const out: Insight[] = [];
  const conv = conversion(cur), tk = ticket(cur);
  if (cur.revenue != null) {
    if (best && avg.months > 1) out.push({ tone: 'bom', text: `Maior faturamento dos últimos ${n} meses: ${brl(cur.revenue)}.` });
    if (avg.revenue != null && avg.months > 1 && avg.revenue > 0) {
      const d = cur.revenue / avg.revenue - 1;
      if (Math.abs(d) >= 0.005) out.push({ tone: d > 0 ? 'bom' : 'atencao', text: `Faturamento ${pct1(Math.abs(d))}% ${d > 0 ? 'acima' : 'abaixo'} da média dos últimos ${n} meses (${brl(avg.revenue)}).` });
    }
    if (team && team.people > 1 && team.revenue != null) out.push({ tone: cur.revenue >= team.revenue ? 'bom' : 'atencao', text: `Fatura ${cur.revenue >= team.revenue ? 'acima' : 'abaixo'} da média por pessoa do time (${brl(team.revenue)}).` });
  }
  if (conv != null && team && team.people > 1 && team.conversion != null) {
    const d = conv - team.conversion;
    if (Math.abs(d) >= 0.0005) out.push({ tone: d > 0 ? 'bom' : 'atencao', text: `Conversão ${pct1(Math.abs(d))} p.p. ${d > 0 ? 'acima' : 'abaixo'} da média do time (${pct1(team.conversion)}%).` });
    if (cur.leads > team.leads * 1.08 && d < 0) out.push({ tone: 'info', text: 'Recebe mais leads que a média do time, mas converte menos: vale olhar o atendimento e o follow-up.' });
    else if (cur.leads < team.leads * 0.92 && d >= 0) out.push({ tone: 'info', text: 'Converte bem, mas recebe menos leads que a média do time: pode receber mais leads.' });
  }
  if (tk != null && team && team.people > 1 && team.ticket != null) {
    const d = tk / team.ticket - 1;
    if (Math.abs(d) > 0.02) out.push({ tone: d > 0 ? 'bom' : 'atencao', text: `Ticket médio ${d > 0 ? 'acima' : 'abaixo'} do time (${brl(tk)} contra ${brl(team.ticket)}).` });
  }
  return out;
}

export interface TeamPeriod {
  /** Meses com algum lançamento dentro do período. */
  months: number;
  sum: { leads: number; sales: number; revenue: number | null };
  conversion: number | null; ticket: number | null;
}

/**
 * Números do time somados num período (vários meses): leads, vendas e faturamento somados;
 * conversão = Σ vendas ÷ Σ leads; ticket = Σ faturamento ÷ Σ vendas de quem informou faturamento. Nenhum lançamento → null.
 */
export function teamPeriod(entries: Entry[], months: string[]): TeamPeriod | null {
  let n = 0, leads = 0, sales = 0, rev = 0, salesRev = 0, hasRev = false;
  for (const m of months) {
    const t = teamMonth(entries, m);
    if (!t) continue;
    n++; leads += t.sum.leads; sales += t.sum.sales;
    for (const r of t.rows) if (r.t.revenue != null) { hasRev = true; rev += r.t.revenue; salesRev += r.t.enrollments; }
  }
  if (!n) return null;
  return {
    months: n,
    sum: { leads, sales, revenue: hasRev ? rev : null },
    conversion: conversion({ leads, enrollments: sales }),
    ticket: hasRev ? ticket({ enrollments: salesRev, revenue: rev }) : null,
  };
}

/** Média por pessoa do time num período: faturamento por pessoa/mês (meses com lançamento) e conversão/ticket ponderados. */
export function teamPeriodAverage(entries: Entry[], months: string[]): { revenue: number | null; conversion: number | null; ticket: number | null; people: number } | null {
  const tp = teamPeriod(entries, months);
  if (!tp) return null;
  const perMonth = months.map((m) => teamMonth(entries, m)).filter((t): t is TeamMonth => !!t);
  const revs = perMonth.map((t) => t.revenue).filter((v): v is number => v != null);
  return {
    revenue: revs.length ? revs.reduce((s, v) => s + v, 0) / revs.length : null,
    conversion: tp.conversion, ticket: tp.ticket,
    people: Math.max(...perMonth.map((t) => t.people)),
  };
}

/**
 * "Leitura dos últimos 3 meses": média dos 3 meses até `end` contra os 3 anteriores e contra o time no mesmo período.
 * Precisa de pelo menos 2 meses lançados no trimestre. Só números, nada de opinião.
 */
export function insights3m({ mine, entries, end }: { mine: Entry[]; entries: Entry[]; end: string }): Insight[] {
  const months = lastMonths(end, 3), before = lastMonths(addMonths(end, -3), 3);
  const cur = periodAverage(mine, months), prev = periodAverage(mine, before);
  if (cur.months < 2) return [];
  const team = teamPeriodAverage(entries, months);
  const out: Insight[] = [];
  if (cur.revenue != null) {
    if (prev.revenue != null && prev.months >= 2 && prev.revenue > 0) {
      const d = cur.revenue / prev.revenue - 1;
      out.push(Math.abs(d) < 0.005
        ? { tone: 'info', text: `Faturamento médio de ${brl(cur.revenue)}/mês, igual aos 3 meses anteriores.` }
        : { tone: d > 0 ? 'bom' : 'atencao', text: `Faturamento médio de ${brl(cur.revenue)}/mês, ${pct1(Math.abs(d))}% ${d > 0 ? 'acima' : 'abaixo'} dos 3 meses anteriores (${brl(prev.revenue)}).` });
    } else out.push({ tone: 'info', text: `Faturamento médio de ${brl(cur.revenue)}/mês.` });
    if (team && team.people > 1 && team.revenue != null) out.push({ tone: cur.revenue >= team.revenue ? 'bom' : 'atencao', text: `No trimestre, fatura ${cur.revenue >= team.revenue ? 'acima' : 'abaixo'} da média por pessoa do time (${brl(team.revenue)}/mês).` });
  }
  const revs = months.map((m) => totals(mine, m)?.revenue ?? null);
  if (revs.every((v) => v != null)) {
    const [a, b, c] = revs as number[];
    if (a < b && b < c) out.push({ tone: 'bom', text: 'Faturamento subiu nos 3 meses seguidos.' });
    else if (a > b && b > c) out.push({ tone: 'atencao', text: 'Faturamento caiu nos 3 meses seguidos.' });
  }
  if (cur.conversion != null) {
    const parts: string[] = [];
    if (prev.conversion != null && prev.months >= 2) { const d = cur.conversion - prev.conversion; if (Math.abs(d) >= 0.0005) parts.push(`${d > 0 ? '+' : '−'}${pct1(Math.abs(d))} p.p. vs 3 meses anteriores`); }
    if (team && team.people > 1 && team.conversion != null) { const d = cur.conversion - team.conversion; parts.push(`${pct1(Math.abs(d))} p.p. ${d >= 0 ? 'acima' : 'abaixo'} do time (${pct1(team.conversion)}%)`); }
    const good = team && team.conversion != null ? cur.conversion >= team.conversion : prev.conversion != null ? cur.conversion >= prev.conversion : true;
    out.push({ tone: parts.length ? (good ? 'bom' : 'atencao') : 'info', text: `Conversão de ${pct1(cur.conversion)}% no trimestre${parts.length ? ` (${parts.join('; ')})` : ''}.` });
  }
  if (cur.ticket != null && team && team.people > 1 && team.ticket != null) {
    const d = cur.ticket / team.ticket - 1;
    if (Math.abs(d) > 0.02) out.push({ tone: d > 0 ? 'bom' : 'atencao', text: `Ticket médio do trimestre ${d > 0 ? 'acima' : 'abaixo'} do time (${brl(cur.ticket)} contra ${brl(team.ticket)}).` });
  }
  return out;
}
