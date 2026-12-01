import { describe, expect, it } from 'vitest';
import { callSummary, goalFor, monthDates, parseCalls, workdays } from './calls';

const day = (date: string, calls: number) => ({ date, calls });

describe('ligações: dias do mês', () => {
  it('dezembro/2026 tem 31 dias e 23 dias úteis', () => {
    expect(monthDates('2026-12-01')).toHaveLength(31);
    expect(workdays('2026-12-01')).toHaveLength(23);
    expect(workdays('2026-12-01')).not.toContain('2026-12-05'); // sábado
  });
});

describe('ligações: meta do mês', () => {
  const goals = [
    { person_id: 'p', institution_id: 'i', month: '2026-10-01', goal: 800 },
    { person_id: 'p', institution_id: 'i', month: '2026-12-01', goal: 1000 },
    { person_id: 'p', institution_id: 'outra', month: '2026-11-01', goal: 5 },
  ];
  it('usa a do mês ou herda a última anterior (da mesma instituição)', () => {
    expect(goalFor(goals, 'p', 'i', '2026-12-01')).toEqual({ goal: 1000, inherited: false, from: '2026-12-01' });
    expect(goalFor(goals, 'p', 'i', '2026-11-01')).toEqual({ goal: 800, inherited: true, from: '2026-10-01' });
    expect(goalFor(goals, 'p', 'i', '2026-09-01')).toBeNull();
  });
});

describe('ligações: resumo do mês', () => {
  it('soma só o mês, sem inventar zero para dia sem registro', () => {
    const s = callSummary([day('2026-11-30', 99), day('2026-12-01', 40), day('2026-12-02', 50)], 1000, '2026-12-01', '2026-12-03');
    expect(s.total).toBe(90); expect(s.daysWithRecord).toBe(2);
  });
  it('ritmo: hoje só conta como dia passado se já foi registrado', () => {
    // 23 dias úteis, meta 920 → 40/dia. Em 03/12 (qua), sem registro de hoje: 2 dias úteis passados (01 e 02).
    const s = callSummary([day('2026-12-01', 40), day('2026-12-02', 45)], 920, '2026-12-01', '2026-12-03');
    expect(s.elapsed).toBe(2); expect(s.expectedSoFar).toBe(80); expect(s.status).toBe('no_ritmo');
    expect(s.remaining).toBe(835); expect(s.perDayNeeded).toBe(40); // 835 em 21 dias úteis
    const comHoje = callSummary([day('2026-12-01', 40), day('2026-12-02', 45), day('2026-12-03', 10)], 920, '2026-12-01', '2026-12-03');
    expect(comHoje.elapsed).toBe(3); expect(comHoje.status).toBe('abaixo');
  });
  it('meta batida e mês fechado', () => {
    expect(callSummary([day('2026-11-03', 500), day('2026-11-04', 600)], 1000, '2026-11-01', '2026-12-03').status).toBe('batida');
    const fechado = callSummary([day('2026-11-03', 500)], 1000, '2026-11-01', '2026-12-03');
    expect(fechado.status).toBe('nao_batida'); expect(fechado.closed).toBe(true); expect(fechado.perDayNeeded).toBeNull();
  });
  it('sem meta: só a soma', () => {
    const s = callSummary([day('2026-12-01', 10)], null, '2026-12-01', '2026-12-02');
    expect(s.status).toBe('sem_meta'); expect(s.pct).toBeNull();
  });
});

describe('ligações: digitação', () => {
  it('aceita inteiros (com ponto de milhar), vazio = sem registro', () => {
    expect(parseCalls(' 45 ')).toBe(45); expect(parseCalls('1.200')).toBe(1200); expect(parseCalls('0')).toBe(0);
    expect(parseCalls('')).toBeNull(); expect(parseCalls('-3')).toBeNaN(); expect(parseCalls('4,5')).toBeNaN();
  });
});
