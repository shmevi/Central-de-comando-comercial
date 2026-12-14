import { describe, expect, it } from 'vitest';
import { buildSummary, periodRanges, readings, shiftPeriod, summaryRows, whatsappText, type SummaryData } from './summary';

const base = { id: 'x', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', is_demo: false } as const;
const empty = (): SummaryData => ({ person_metrics: [], person_calls: [], call_goals: [], dispatches: [], dispatch_budgets: [], meetings: [], trainings: [], feedbacks: [], interviews: [], routine_blocks: [], report_entries: [] });
const all = () => true;
const pm = (person_id: string, month: string, leads: number, enrollments: number, revenue: number | null) => ({ ...base, id: `${person_id}${month}`, person_id, institution_id: 'i1', month, leads, enrollments, revenue, notes: '' });

describe('periodRanges', () => {
  it('semana vai de segunda a domingo e compara com a anterior', () => {
    const { cur, prev } = periodRanges('semana', '2026-12-10');
    expect([cur.start, cur.end, prev.start]).toEqual(['2026-12-07', '2026-12-13', '2026-11-30']);
    expect(cur.monthly).toBe(false);
  });
  it('3 meses termina no mês da data e compara com os 3 anteriores', () => {
    const { cur, prev } = periodRanges('3m', '2026-12-10');
    expect(cur.months).toEqual(['2026-10-01', '2026-11-01', '2026-12-01']);
    expect(cur.end).toBe('2026-12-31');
    expect(prev.months).toEqual(['2026-07-01', '2026-08-01', '2026-09-01']);
    expect(cur.label).toBe('out/26 a dez/26');
  });
  it('shiftPeriod anda no tamanho do período', () => {
    expect(shiftPeriod('6m', '2026-12-10', -1)).toBe('2026-06-01');
    expect(shiftPeriod('dia', '2026-12-10', 1)).toBe('2026-12-11');
  });
});

describe('buildSummary', () => {
  it('soma vendas, ligações com meta e disparos com orçamento; vazio fica null', () => {
    const d = empty();
    d.person_metrics = [pm('a', '2026-11-01', 100, 10, 10000), pm('a', '2026-12-01', 100, 20, 20000)];
    d.person_calls = [{ ...base, id: 'c1', person_id: 'a', institution_id: 'i1', date: '2026-12-02', calls: 30, notes: '' }];
    d.call_goals = [{ ...base, id: 'g', person_id: 'a', institution_id: 'i1', month: '2026-11-01', goal: 100 }];
    d.dispatches = [{ ...base, id: 'd', institution_id: 'i1', plan_id: null, date: '2026-12-03', channel: 'api', title: 't', leads: 1000, unit_cost: 0.5, notes: '' }];
    d.dispatch_budgets = [{ ...base, id: 'b', institution_id: 'i1', month: '2026-12-01', budget: 600, api_cost_per_lead: 0.5 }];
    const { cur, prev } = periodRanges('mes', '2026-12-10');
    const s = buildSummary(d, cur, '2026-12-10', all);
    expect(s.sales?.sum).toEqual({ leads: 100, sales: 20, revenue: 20000 });
    expect(s.calls).toEqual({ done: 30, goal: 100 }); // meta herdada de novembro
    expect(s.dispatch).toEqual({ leads: 1000, spent: 500, budget: 600 });
    expect(s.routine).toBeNull();
    const p = buildSummary(d, prev, '2026-12-10', all);
    const r = readings(s, p, cur);
    expect(r.some((x) => x.text.startsWith('Faturamento 100% acima'))).toBe(true);
    expect(r.some((x) => x.text.includes('30% da meta'))).toBe(true);
    expect(r.some((x) => x.text.includes('83% do orçamento'))).toBe(true);
  });
  it('semana não usa meta mensal e não conta o futuro', () => {
    const d = empty();
    d.person_calls = [{ ...base, id: 'c1', person_id: 'a', institution_id: 'i1', date: '2026-12-12', calls: 5, notes: '' }];
    d.call_goals = [{ ...base, id: 'g', person_id: 'a', institution_id: 'i1', month: '2026-12-01', goal: 100 }];
    const s = buildSummary(d, periodRanges('semana', '2026-12-10').cur, '2026-12-10', all);
    expect(s.calls).toEqual({ done: null, goal: null });
  });
  it('gera texto para WhatsApp e linhas de exportação', () => {
    const d = empty(); d.person_metrics = [pm('a', '2026-12-01', 50, 5, 5000)];
    const { cur } = periodRanges('mes', '2026-12-10');
    const s = buildSummary(d, cur, '2026-12-10', all);
    const t = whatsappText(s, [], cur, 'CPPEM');
    expect(t).toContain('*Relatório comercial · dezembro de 2026*');
    expect(t).toContain('Vendas: 5 de 50 leads');
    expect(summaryRows(s, []).find((r) => r.item === 'Ligações')?.value).toBeNull();
  });
});
