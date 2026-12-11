import { describe, expect, it } from 'vitest';
import { calendarDays } from './DayCalendar';
import type { Dispatch, DispatchPlan } from '@/domain/types';

const plan = (p: Partial<DispatchPlan>): DispatchPlan => ({ id: 'p1', created_at: '', updated_at: '', institution_id: 'u', weekday: 1, time: '09:00', channel: 'api', title: 'X', audience: '', active: true, notes: '', ...p });
const disp = (p: Partial<Dispatch>): Dispatch => ({ id: Math.random().toString(36), created_at: '', updated_at: '', institution_id: 'u', plan_id: null, date: '2026-12-07', channel: 'api', title: '', leads: 100, unit_cost: 0.5, notes: '', ...p } as Dispatch);

describe('calendário de disparos', () => {
  it('grade começa na segunda, cobre o mês e corta a 6ª semana vazia', () => {
    const days = calendarDays([], [], '2026-12-01');
    expect(days[0].date).toBe('2026-11-30'); // segunda
    expect(days).toHaveLength(35);
    expect(days.some((d) => d.date === '2026-12-31')).toBe(true);
    expect(calendarDays([], [], '2026-08-01')).toHaveLength(42); // agosto/2026 começa no sábado
  });
  it('soma leads por canal, gasto e rotina registrada no dia', () => {
    const ps = [plan({ id: 'a' }), plan({ id: 'b', channel: 'evolution' })];
    const ds = [disp({ plan_id: 'a', leads: 1000, unit_cost: 0.35 }), disp({ channel: 'evolution', leads: 500, unit_cost: 0 }), disp({ date: '2026-12-08', leads: 10 })];
    const mon = calendarDays(ps, ds, '2026-12-01').find((d) => d.date === '2026-12-07')!;
    expect(mon).toMatchObject({ api: 1000, evolution: 500, spent: 350, planned: 2, done: 1, extra: 1 });
    const tue = calendarDays(ps, ds, '2026-12-01').find((d) => d.date === '2026-12-08')!;
    expect(tue).toMatchObject({ api: 10, planned: 0, done: 0, extra: 1 });
  });
});
