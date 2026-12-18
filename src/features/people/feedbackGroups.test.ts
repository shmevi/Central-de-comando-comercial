import { describe, expect, it } from 'vitest';
import { byDay, byPerson, dayLabel, feedbackSummary, inPeriod, statusCounts } from './feedbackGroups';

const fb = (id: string, person_id: string, date: string, status: 'aberto' | 'em_acompanhamento' | 'concluido' = 'aberto') =>
  ({ id, person_id, date, status, created_at: `${date}T10:00:00Z`, positives: '', to_develop: '', action_plan: '' });
const T = '2026-12-18';

describe('feedbackGroups', () => {
  const list = [fb('1', 'ana', '2026-12-14'), fb('2', 'bia', '2026-12-18', 'concluido'), fb('3', 'ana', '2026-11-02', 'em_acompanhamento'), fb('4', 'bia', '2026-12-14')];
  it('agrupa por pessoa, quem teve feedback mais recente primeiro', () => {
    expect(byPerson(list).map((g) => [g.person_id, g.items.map((x) => x.id)])).toEqual([['bia', ['2', '4']], ['ana', ['1', '3']]]);
  });
  it('agrupa por dia com rótulos', () => {
    expect(byDay(list, T).map((g) => [g.label, g.items.length])).toEqual([['Hoje', 1], ['seg, 14/12', 2], ['seg, 02/11', 1]]);
    expect(dayLabel('2026-12-17', T)).toBe('Ontem');
  });
  it('filtros de período e contagem por status', () => {
    expect(list.filter((f) => inPeriod(f, '30', T)).map((f) => f.id)).toEqual(['1', '2', '4']);
    expect(list.filter((f) => inPeriod(f, 'ano', T))).toHaveLength(4);
    expect(statusCounts(list)).toEqual({ todos: 4, aberto: 2, em_acompanhamento: 1, concluido: 1 });
  });
  it('resumo do cartão fechado', () => {
    expect(feedbackSummary({ positives: '', to_develop: '- a - b - c', action_plan: '' })).toBe('3 a desenvolver · sem plano de ação');
    expect(feedbackSummary({ positives: 'bom', to_develop: '', action_plan: 'ligar\nrevisar' })).toBe('1 positivo · 2 ações no plano');
  });
});
