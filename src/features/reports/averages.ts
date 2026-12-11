/**
 * Relatórios › Time — médias de 3, 6 e 12 meses de cada pessoa. Funções PURAS (sem banco, sem React).
 *
 * Regras (as mesmas de `lib/numbers.ts`):
 * - As janelas terminam no último mês com lançamento (até o mês atual) e usam só os meses COM lançamento.
 * - Faturamento = média por mês; conversão = Σ vendas ÷ Σ leads; ticket = Σ faturamento ÷ Σ vendas.
 * - Média do time: faturamento = média das médias de cada pessoa; conversão e ticket ponderados (Σ/Σ) sobre todos.
 * - "Quem está melhorando": média de 3 meses × média de 12 meses. Enquanto o histórico tiver 3 meses ou menos
 *   (as duas médias seriam iguais), compara o último mês com o anterior. No time, só entra quem lançou os dois meses.
 */
import type { PersonMetric } from '@/domain/types';
import { addMonths } from '@/lib/metrics';
import { lastMonths, periodAverage, type PeriodAverage } from '@/lib/numbers';

type Entry = Pick<PersonMetric, 'person_id' | 'institution_id' | 'month' | 'leads' | 'enrollments' | 'revenue'>;

export const WINDOWS = [3, 6, 12] as const;
export type Win = (typeof WINDOWS)[number];
export type AvgMetric = 'revenue' | 'conversion' | 'ticket';
export const AVG_METRICS: AvgMetric[] = ['revenue', 'conversion', 'ticket'];

export interface Pair { cur: number | null; base: number | null }
export interface PersonAverages {
  person_id: string;
  /** Meses com lançamento dentro da janela de 12 meses. */
  launched: number;
  byWin: Record<Win, PeriodAverage>;
  cmp: Record<AvgMetric, Pair>;
}
export type TeamValues = Record<AvgMetric, number | null>;
export interface TeamAverages {
  /** Último mês com lançamento (fim das janelas). */
  ref: string;
  /** Primeiro mês com lançamento dentro dos 12 meses. */
  first: string;
  /** Meses de histórico, de `first` a `ref` (no máximo 12). */
  span: number;
  /** 'long' = 3 × 12 meses; 'month' = último mês × anterior. */
  compare: 'long' | 'month';
  people: PersonAverages[];
  team: Record<Win, TeamValues>;
  teamCmp: Record<AvgMetric, Pair>;
}

const monthsBetween = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
const mean = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x != null && Number.isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

/** Médias do time e de cada pessoa. `upTo` = mês atual ('yyyy-mm-01'). Sem lançamento até lá → null. */
export function buildAverages(entries: Entry[], upTo: string): TeamAverages | null {
  const valid = entries.filter((e) => e.month <= upTo);
  if (!valid.length) return null;
  const ref = valid.reduce((m, e) => (e.month > m ? e.month : m), valid[0].month);
  const w12 = lastMonths(ref, 12);
  const inYear = valid.filter((e) => e.month >= w12[0]);
  const first = inYear.reduce((m, e) => (e.month < m ? e.month : m), ref);
  const span = monthsBetween(first, ref) + 1;
  const compare = span > 3 ? 'long' : 'month';
  const prev = addMonths(ref, -1);

  const ids = [...new Set(inYear.map((e) => e.person_id))];
  const people: PersonAverages[] = ids.map((id) => {
    const mine = inYear.filter((e) => e.person_id === id);
    const byWin = Object.fromEntries(WINDOWS.map((n) => [n, periodAverage(mine, lastMonths(ref, n))])) as Record<Win, PeriodAverage>;
    const [cur, base] = compare === 'long' ? [byWin[3], byWin[12]] : [periodAverage(mine, [ref]), periodAverage(mine, [prev])];
    const cmp = Object.fromEntries(AVG_METRICS.map((k) => [k, { cur: cur.months ? cur[k] : null, base: base.months ? base[k] : null }])) as Record<AvgMetric, Pair>;
    return { person_id: id, launched: byWin[12].months, byWin, cmp };
  });

  const teamAt = (list: Entry[], months: string[], who: PersonAverages[], win: (p: PersonAverages) => PeriodAverage): TeamValues => {
    const pooled = periodAverage(list, months);
    return { revenue: mean(who.map((p) => win(p).revenue)), conversion: pooled.conversion, ticket: pooled.ticket };
  };
  const team = Object.fromEntries(WINDOWS.map((n) => [n, teamAt(inYear, lastMonths(ref, n), people, (p) => p.byWin[n])])) as Record<Win, TeamValues>;

  let teamCmp: Record<AvgMetric, Pair>;
  if (compare === 'long') {
    teamCmp = Object.fromEntries(AVG_METRICS.map((k) => [k, { cur: team[3][k], base: team[12][k] }])) as Record<AvgMetric, Pair>;
  } else {
    const both = new Set(ids.filter((id) => inYear.some((e) => e.person_id === id && e.month === ref) && inYear.some((e) => e.person_id === id && e.month === prev)));
    const list = inYear.filter((e) => both.has(e.person_id));
    const who = people.filter((p) => both.has(p.person_id));
    const one = (m: string) => teamAt(list, [m], who, (p) => periodAverage(list.filter((e) => e.person_id === p.person_id), [m]));
    const c = both.size ? one(ref) : null, b = both.size ? one(prev) : null;
    teamCmp = Object.fromEntries(AVG_METRICS.map((k) => [k, { cur: c?.[k] ?? null, base: b?.[k] ?? null }])) as Record<AvgMetric, Pair>;
  }
  return { ref, first, span, compare, people, team, teamCmp };
}

/** Diferença entre `cur` e `base`: conversão em pontos percentuais, o resto em %. Algum lado vazio → null. */
export function delta(metric: AvgMetric, { cur, base }: Pair): number | null {
  if (cur == null || base == null || !Number.isFinite(cur) || !Number.isFinite(base)) return null;
  if (metric === 'conversion') return (cur - base) * 100;
  return base === 0 ? null : (cur / base - 1) * 100;
}

/** Tendência a partir da diferença: abaixo do limite (0,2 p.p. ou 2%) é "estável". */
export function trendOf(metric: AvgMetric, d: number | null): 'up' | 'down' | 'flat' | null {
  if (d == null) return null;
  if (Math.abs(d) < (metric === 'conversion' ? 0.2 : 2)) return 'flat';
  return d > 0 ? 'up' : 'down';
}
