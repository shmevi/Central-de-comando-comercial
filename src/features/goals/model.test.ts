import { describe, expect, it } from 'vitest';
import { addProgress, bookStats, emptyGoal, habitTotal, habitWeek, heightLabel, pace, progress, saveBook, toggleHabitDay, toggleStep, type Goal } from './model';

const T = '2027-03-01';
const valor = (o: Partial<Goal> = {}): Goal => ({ ...emptyGoal('2027-01-01'), title: 'Reserva', start: 0, target: 30000, current: 0, deadline: '2027-12-31', ...o });

describe('metas: progresso e diário', () => {
  it('valor: soma, novo total, meta decrescente', () => {
    let g = addProgress(valor(), { date: T, mode: 'somar', value: 9000, text: 'bônus', confidence: 4, next: '' });
    expect(progress(g)).toBeCloseTo(0.3);
    expect(g.log.map((l) => l.text)).toEqual(['bônus', 'Acampamento 25%']);
    g = addProgress(g, { date: T, mode: 'total', value: 30000, text: '', confidence: null, next: '' });
    expect(progress(g)).toBe(1);
    expect(g.done_at).toBe(T);
    expect(g.log.at(-1)!.text).toBe('Topo alcançado');
    expect(progress(valor({ start: 90, target: 82, current: 86, unit: 'kg' }))).toBeCloseTo(0.5);
  });
  it('etapas e hábito', () => {
    const steps = [1, 2, 3, 4].map((i) => ({ id: String(i), title: `E${i}`, deadline: null, done_at: null }));
    let e = toggleStep({ ...emptyGoal('2027-01-01', 'etapas'), steps }, '1', T);
    expect(progress(e)).toBe(0.25);
    e = toggleStep(e, '1', T);
    expect(progress(e)).toBe(0);
    const h = { ...emptyGoal('2027-01-04', 'habito'), per_week: 2, deadline: '2027-01-17' };
    expect(habitTotal(h)).toBe(4);
    let x = toggleHabitDay(toggleHabitDay(toggleHabitDay(h, '2027-01-04'), '2027-01-06'), '2027-01-12');
    expect(habitWeek(x, '2027-01-13')).toEqual({ thisWeek: 1, streak: 1 });
    x = toggleHabitDay(x, '2027-01-13');
    expect(habitWeek(x, '2027-01-13')).toEqual({ thisWeek: 2, streak: 2 });
    expect(progress(x)).toBe(1);
  });
  it('livros: nota média, páginas e progresso', () => {
    let g: Goal = { ...emptyGoal('2027-01-01', 'livros'), target: 4 };
    g = saveBook(g, { id: 'a', title: 'A', author: '', pages: 300, status: 'lido', started: null, finished: '2027-01-20', rating: 5, review: 'bom', quote: '' }, T);
    g = saveBook(g, { id: 'b', title: 'B', author: '', pages: 100, status: 'lido', started: null, finished: '2027-02-01', rating: 4, review: '', quote: '' }, T);
    g = saveBook(g, { id: 'c', title: 'C', author: '', pages: 200, status: 'lendo', started: null, finished: null, rating: null, review: '', quote: '' }, T);
    expect(bookStats(g)).toEqual({ read: 2, reading: 1, avg: 4.5, pages: 400 });
    expect(progress(g)).toBe(0.5);
    expect(heightLabel(g)).toBe('2 de 4 livros');
    expect(g.log.map((l) => l.text)).toContain('Lido: A · nota 5');
  });
  it('ritmo: no ritmo, abaixo, previsão', () => {
    const g = valor({ current: 5000 }); // 1/6 em 2 meses de 12
    expect(pace(g, T).status).toBe('no_ritmo');
    expect(pace(valor({ current: 1000 }), T).status).toBe('atencao');
    expect(pace(valor({ current: 5000 }), T).forecast).toBe('2027-12-21');
    expect(pace(valor({ deadline: null }), T).status).toBe('sem_prazo');
  });
});
