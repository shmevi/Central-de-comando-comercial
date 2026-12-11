import { describe, it, expect } from 'vitest';
import { buildAverages, delta, trendOf } from './averages';

const e = (person_id: string, month: string, leads: number, enrollments: number, revenue: number | null, institution_id = 'cppem') =>
  ({ person_id, institution_id, month, leads, enrollments, revenue });

// Números reais de set a nov/2026 (dois vendedores) e uma pessoa que só lançou novembro.
const base = [
  e('erika', '2026-09-01', 365, 101, 45022), e('erika', '2026-10-01', 354, 149, 100749), e('erika', '2026-11-01', 281, 144, 108269),
  e('pablo', '2026-09-01', 997, 61, 9887, 'unicive'), e('pablo', '2026-10-01', 773, 44, 10654, 'unicive'), e('pablo', '2026-11-01', 609, 66, 9036, 'unicive'),
  e('talyta', '2026-11-01', 122, 19, 15330),
];

describe('médias de 3, 6 e 12 meses', () => {
  it('sem lançamento → null', () => {
    expect(buildAverages([], '2026-12-01')).toBeNull();
  });

  it('usa só os meses com lançamento e termina no último mês lançado', () => {
    const r = buildAverages(base, '2026-12-01')!;
    expect(r.ref).toBe('2026-11-01');
    expect(r.first).toBe('2026-09-01');
    expect(r.span).toBe(3);
    const erika = r.people.find((p) => p.person_id === 'erika')!;
    expect(erika.byWin[3].revenue).toBeCloseTo((45022 + 100749 + 108269) / 3, 2);
    expect(erika.byWin[3].conversion).toBeCloseTo(394 / 1000, 6);
    expect(erika.byWin[3].ticket).toBeCloseTo(254040 / 394, 6);
    // Com 3 meses de histórico, 6 e 12 meses dão o mesmo resultado.
    expect(erika.byWin[12].revenue).toBeCloseTo(erika.byWin[3].revenue!, 6);
    const talyta = r.people.find((p) => p.person_id === 'talyta')!;
    expect(talyta.launched).toBe(1);
    expect(talyta.byWin[12].revenue).toBe(15330);
  });

  it('ignora meses depois de `upTo`', () => {
    const r = buildAverages([...base, e('erika', '2027-01-01', 1, 1, 1)], '2026-12-01')!;
    expect(r.ref).toBe('2026-11-01');
  });

  it('com até 3 meses, compara o último mês com o anterior (só quem lançou os dois no time)', () => {
    const r = buildAverages(base, '2026-12-01')!;
    expect(r.compare).toBe('month');
    const pablo = r.people.find((p) => p.person_id === 'pablo')!;
    expect(delta('revenue', pablo.cmp.revenue)).toBeCloseTo((9036 / 10654 - 1) * 100, 6);
    const talyta = r.people.find((p) => p.person_id === 'talyta')!;
    expect(delta('revenue', talyta.cmp.revenue)).toBeNull();
    // Time: Erika e Pablo (Talyta não lançou outubro).
    expect(r.teamCmp.revenue.cur).toBeCloseTo((108269 + 9036) / 2, 6);
    expect(r.teamCmp.revenue.base).toBeCloseTo((100749 + 10654) / 2, 6);
    expect(r.teamCmp.conversion.cur).toBeCloseTo((144 + 66) / (281 + 609), 6);
  });

  it('com mais de 3 meses, compara 3 × 12 meses', () => {
    const older = [e('erika', '2026-01-01', 100, 10, 5000), e('erika', '2026-02-01', 100, 10, 5000)];
    const r = buildAverages([...base, ...older], '2026-12-01')!;
    expect(r.compare).toBe('long');
    expect(r.span).toBe(11);
    const erika = r.people.find((p) => p.person_id === 'erika')!;
    expect(erika.launched).toBe(5);
    expect(erika.cmp.revenue.base).toBeCloseTo((45022 + 100749 + 108269 + 10000) / 5, 6);
  });

  it('média do time: faturamento é a média das pessoas; conversão e ticket são ponderados', () => {
    const r = buildAverages(base, '2026-12-01')!;
    const perPerson = [(45022 + 100749 + 108269) / 3, (9887 + 10654 + 9036) / 3, 15330];
    expect(r.team[3].revenue).toBeCloseTo(perPerson.reduce((a, b) => a + b, 0) / 3, 6);
    expect(r.team[3].conversion).toBeCloseTo((394 + 171 + 19) / (1000 + 2379 + 122), 6);
  });

  it('faturamento vazio fica fora da média de faturamento e do ticket', () => {
    const r = buildAverages([e('a', '2026-10-01', 100, 10, 1000), e('a', '2026-11-01', 100, 20, null)], '2026-12-01')!;
    const a = r.people[0];
    expect(a.byWin[3].revenue).toBe(1000);
    expect(a.byWin[3].ticket).toBe(100);
    expect(a.byWin[3].conversion).toBeCloseTo(30 / 200, 6);
  });
});

describe('diferença e tendência', () => {
  it('conversão em p.p., resto em %', () => {
    expect(delta('conversion', { cur: 0.3, base: 0.25 })).toBeCloseTo(5, 6);
    expect(delta('ticket', { cur: 110, base: 100 })).toBeCloseTo(10, 6);
    expect(delta('revenue', { cur: 1, base: null })).toBeNull();
    expect(delta('revenue', { cur: 1, base: 0 })).toBeNull();
  });
  it('estável abaixo do limite', () => {
    expect(trendOf('revenue', 1.5)).toBe('flat');
    expect(trendOf('revenue', -3)).toBe('down');
    expect(trendOf('conversion', 0.3)).toBe('up');
    expect(trendOf('conversion', null)).toBeNull();
  });
});
