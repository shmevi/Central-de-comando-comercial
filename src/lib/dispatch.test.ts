import { describe, expect, it } from 'vitest';
import { budgetFor, costOf, costPerLeadFor, dailySeries, monthlySeries, monthSummary, parseLeads, parseMoney, plansFor, projectMonth } from './dispatch';
import type { DispatchPlan } from '@/domain/types';

const d = (p: Partial<{ institution_id: string; date: string; channel: 'api' | 'evolution'; leads: number; unit_cost: number }>) =>
  ({ institution_id: 'u', date: '2026-12-07', channel: 'api' as const, leads: 100, unit_cost: 0.35, ...p });
const b = (p: Partial<{ institution_id: string; month: string; budget: number | null; api_cost_per_lead: number | null }>) =>
  ({ institution_id: 'u', month: '2026-12-01', budget: 1000, api_cost_per_lead: 0.35, ...p });

describe('custo dos disparos', () => {
  it('API custa leads × custo por lead; Evolution não custa', () => {
    expect(costOf(d({ leads: 1000, unit_cost: 0.35 }))).toBe(350);
    expect(costOf(d({ channel: 'evolution', leads: 5000, unit_cost: 0.35 }))).toBe(0);
    expect(costOf(d({ leads: 3, unit_cost: 0.333 }))).toBe(1);
  });
  it('custo por lead vale até ser trocado; orçamento é só do mês', () => {
    const bs = [b({ month: '2026-10-01', api_cost_per_lead: 0.3 }), b({ month: '2026-12-01', api_cost_per_lead: null, budget: 500 })];
    expect(costPerLeadFor(bs, 'u', '2026-12-01')).toBe(0.3);
    expect(costPerLeadFor(bs, 'u', '2026-09-01')).toBeNull();
    expect(budgetFor(bs, 'u', '2026-11-01')).toBeNull();
    expect(budgetFor(bs, 'u', '2026-12-01')?.budget).toBe(500);
  });
});

describe('resumo do mês', () => {
  it('soma gasto, leads por canal, saldo e leads que ainda cabem', () => {
    const ds = [d({ leads: 1000 }), d({ channel: 'evolution', leads: 2000, unit_cost: 0 }), d({ leads: 500, date: '2026-11-30' }), d({ institution_id: 'c', leads: 9999 })];
    const s = monthSummary(ds, [b({})], ['u'], '2026-12-01');
    expect(s).toMatchObject({ leadsApi: 1000, leadsEvolution: 2000, dispatches: 2, spent: 350, budget: 1000, remaining: 650, costPerLead: 0.35, leadsLeft: 1857, status: 'ok' });
  });
  it('sem orçamento: não inventa zero', () => {
    const s = monthSummary([d({})], [], ['u'], '2026-12-01');
    expect(s.budget).toBeNull(); expect(s.remaining).toBeNull(); expect(s.status).toBe('sem_orcamento'); expect(s.spent).toBe(35);
  });
  it('atenção a partir de 80% e estourado acima de 100%', () => {
    expect(monthSummary([d({ leads: 2400 })], [b({})], ['u'], '2026-12-01').status).toBe('atencao');
    const over = monthSummary([d({ leads: 3000 })], [b({})], ['u'], '2026-12-01');
    expect(over.status).toBe('estourado'); expect(over.remaining).toBe(-50); expect(over.leadsLeft).toBe(0);
  });
  it('várias BUs somam orçamento e gasto', () => {
    const s = monthSummary([d({}), d({ institution_id: 'c' })], [b({}), b({ institution_id: 'c', budget: 500 })], ['u', 'c'], '2026-12-01');
    expect(s.budget).toBe(1500); expect(s.spent).toBe(70); expect(s.costPerLead).toBeNull();
  });
});

describe('rotina e entradas', () => {
  const plan = (p: Partial<DispatchPlan>): DispatchPlan => ({ id: Math.random().toString(36), created_at: '', updated_at: '', institution_id: 'u', weekday: 1, time: null, channel: 'api', title: 'X', audience: '', active: true, notes: '', ...p });
  it('rotina do dia: só ativos do dia da semana, por horário; fim de semana vazio', () => {
    const ps = [plan({ title: 'Tarde', time: '15:00' }), plan({ title: 'Manhã', time: '09:00' }), plan({ title: 'Terça', weekday: 2 }), plan({ title: 'Inativo', active: false })];
    expect(plansFor(ps, '2026-12-07').map((p) => p.title)).toEqual(['Manhã', 'Tarde']); // segunda
    expect(plansFor(ps, '2026-12-12')).toEqual([]); // sábado
  });
  it('leads e valores digitados', () => {
    expect(parseLeads('1.200')).toBe(1200); expect(parseLeads('')).toBeNull(); expect(parseLeads('-3')).toBeNaN(); expect(parseLeads('1,5')).toBeNaN();
    expect(parseMoney('0,035')).toBe(0.035); expect(parseMoney('R$ 1.500,00')).toBe(1500); expect(parseMoney('0.35')).toBe(0.35); expect(parseMoney('abc')).toBeNaN(); expect(parseMoney('')).toBeNull();
  });
});

describe('séries dos gráficos', () => {
  // dez/2026: dia 1 é terça; 23 dias úteis no mês.
  const ds = [
    d({ date: '2026-12-01', leads: 1000 }),                       // R$ 350
    d({ date: '2026-12-01', channel: 'evolution', leads: 300, unit_cost: 0 }),
    d({ date: '2026-12-02', leads: 400 }),                        // R$ 140
    d({ date: '2026-12-02', institution_id: 'outra', leads: 999 }),
  ];
  it('dia a dia: leads por canal, gasto e acumulado que para em hoje', () => {
    const s = dailySeries(ds, ['u'], '2026-12-01', '2026-12-03');
    expect(s).toHaveLength(31);
    expect(s[0]).toMatchObject({ day: 1, workday: true, api: 1000, evolution: 300, spent: 350, cumulative: 350 });
    expect(s[1]).toMatchObject({ api: 400, spent: 140, cumulative: 490 });
    expect(s[2].cumulative).toBe(490);
    expect(s[3].cumulative).toBeNull();
    expect(s[4].workday).toBe(false); // sábado, 5/12
  });
  it('projeção: média por dia útil passado × dias úteis do mês', () => {
    const s = dailySeries(ds, ['u'], '2026-12-01', '2026-12-02');
    expect(projectMonth(s, '2026-12-02')).toBe(5635); // 490 / 2 × 23
    expect(projectMonth(s, '2026-11-30')).toBeNull();
    expect(projectMonth(s, '2027-01-05')).toBe(490);
  });
  it('últimos meses: do mais antigo ao atual, sem orçamento = null', () => {
    const m = monthlySeries(ds, [b({})], ['u'], '2026-12-01', 3);
    expect(m.map((x) => x.month)).toEqual(['2026-10-01', '2026-11-01', '2026-12-01']);
    expect(m[2]).toMatchObject({ spent: 490, budget: 1000, leadsApi: 1400, leadsEvolution: 300 });
    expect(m[0]).toMatchObject({ spent: 0, budget: null });
  });
});
