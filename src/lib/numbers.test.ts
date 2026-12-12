import { describe, expect, it } from 'vitest';
import { insights, lastLaunched, lastMonths, periodAverage, rankOf, teamMonth, teamPeriod } from './numbers';

const e = (person_id: string, month: string, leads: number, enrollments: number, revenue: number | null, institution_id = 'i1') =>
  ({ person_id, institution_id, month, leads, enrollments, revenue });

describe('numbers', () => {
  it('lastMonths termina no mês dado, do mais antigo ao mais recente', () => {
    expect(lastMonths('2026-02-01', 3)).toEqual(['2025-12-01', '2026-01-01', '2026-02-01']);
  });

  it('lastLaunched acha o último mês com lançamento', () => {
    const list = [e('a', '2026-09-01', 1, 1, 1)];
    expect(lastLaunched(list, '2026-11-01')).toBe('2026-09-01');
    expect(lastLaunched(list, '2026-08-01')).toBeNull();
  });

  it('periodAverage: média por mês só com meses lançados; conversão e ticket ponderados', () => {
    const list = [e('a', '2026-10-01', 100, 10, 1000), e('a', '2026-11-01', 300, 20, null)];
    const avg = periodAverage(list, lastMonths('2026-12-01', 3));
    expect(avg.months).toBe(2);
    expect(avg.leads).toBe(200);
    expect(avg.sales).toBe(15);
    expect(avg.revenue).toBe(1000); // mês sem faturamento fica fora
    expect(avg.conversion).toBeCloseTo(30 / 400);
    expect(avg.ticket).toBe(100); // 1000 ÷ 10 (só o mês com faturamento)
    expect(periodAverage([], ['2026-12-01']).conversion).toBeNull();
  });

  it('teamMonth soma instituições da mesma pessoa e pondera conversão e ticket', () => {
    const list = [e('a', '2026-12-01', 100, 10, 1000), e('a', '2026-12-01', 100, 10, 1000, 'i2'), e('b', '2026-12-01', 200, 10, 2000), e('c', '2026-11-01', 5, 5, 5)];
    const t = teamMonth(list, '2026-12-01')!;
    expect(t.people).toBe(2);
    expect(t.sales).toBe(15);
    expect(t.conversion).toBeCloseTo(30 / 400);
    expect(t.ticket).toBeCloseTo(4000 / 30);
    expect(teamMonth(list, '2026-01-01')).toBeNull();
  });

  it('teamPeriod soma o time no período e pondera conversão e ticket', () => {
    const list = [e('a', '2026-10-01', 100, 10, 1000), e('b', '2026-11-01', 200, 20, null), e('a', '2026-12-01', 100, 10, 3000), e('a', '2026-08-01', 9, 9, 9)];
    const t = teamPeriod(list, lastMonths('2026-12-01', 3))!;
    expect(t.months).toBe(3);
    expect(t.sum).toEqual({ leads: 400, sales: 40, revenue: 4000 });
    expect(t.conversion).toBeCloseTo(40 / 400);
    expect(t.ticket).toBe(200); // 4000 ÷ 20 (só quem informou faturamento)
    expect(teamPeriod(list, ['2026-01-01'])).toBeNull();
  });

  it('rankOf ignora vazios', () => {
    expect(rankOf([{ id: 'a', v: 3 }, { id: 'b', v: 9 }, { id: 'c', v: null }], 'a')).toEqual({ pos: 2, of: 2 });
    expect(rankOf([{ id: 'c', v: null }], 'c')).toBeNull();
  });

  it('insights descreve faturamento e conversão contra média e time', () => {
    const cur = { month: '2026-12-01', entries: 1, leads: 520, enrollments: 47, revenue: 22600 };
    const avg = periodAverage([e('a', '2026-11-01', 480, 41, 19700), e('a', '2026-10-01', 484, 42, 20078)], lastMonths('2026-12-01', 3));
    const team = teamMonth([e('a', '2026-12-01', 520, 47, 22600), e('b', '2026-12-01', 460, 35, 16800)], '2026-12-01');
    const out = insights({ cur, avg, team, n: 3, best: true });
    expect(out[0]).toEqual({ tone: 'bom', text: 'Maior faturamento dos últimos 3 meses: R$ 22.600,00.' });
    expect(out.some((i) => /acima da média dos últimos 3 meses/.test(i.text))).toBe(true);
    expect(out.some((i) => /Conversão .* acima da média do time/.test(i.text))).toBe(true);
    expect(insights({ cur: { ...cur, revenue: null }, avg, team: null, n: 3, best: false })).toEqual([]);
  });
});
