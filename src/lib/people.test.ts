import { describe, expect, it } from 'vitest';
import { contrast, displayName, displayRole, feedbackState, initials, personMonth, readableColor } from './people';

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];

describe('nomes', () => {
  it('padroniza nomes sem mexer em siglas e conectores', () => {
    expect(displayName('julya  cabral')).toBe('Julya Cabral');
    expect(displayName('erika magalhães')).toBe('Erika Magalhães');
    expect(displayName('ANA DA SILVA')).toBe('ANA DA SILVA');
    expect(displayName('maria da silva')).toBe('Maria da Silva');
    expect(displayName('ana-clara souza')).toBe('Ana-Clara Souza');
    expect(initials('maria da silva')).toBe('MS');
  });
  it('função com BU em caixa alta', () => {
    expect(displayRole('vendedor unicive', ['UNICIVE', 'CPPEM'])).toBe('Vendedor UNICIVE');
    expect(displayRole('vendedora colégio', ['CPPEM'])).toBe('Vendedora colégio');
    expect(displayRole('Vendas', ['CPPEM'])).toBe('Vendas');
  });
});

describe('cor legível', () => {
  it('clareia cor escura no tema escuro e escurece cor clara no tema claro (≥ 4,5:1)', () => {
    const d = readableColor('#1E3A8A', 'dark')!;
    expect(contrast(hex(d), [20, 20, 22])).toBeGreaterThanOrEqual(4.5);
    const l = readableColor('#D4AF5A', 'light')!;
    expect(contrast(hex(l), [255, 255, 255])).toBeGreaterThanOrEqual(4.5);
    expect(readableColor('#D4AF5A', 'dark')).toBe('#d4af5a'); // já legível: fica igual
    expect(readableColor('azul', 'dark')).toBeNull();
  });
});

describe('números do mês da pessoa', () => {
  const e = (month: string, leads: number, enrollments: number) => ({ month, leads, enrollments, revenue: 1000 });
  it('usa o mês atual e compara com o anterior', () => {
    const r = personMonth([e('2026-12-01', 100, 10), e('2026-11-01', 80, 6)], '2026-12-01');
    expect(r.month).toBe('2026-12-01'); expect(r.cur?.enrollments).toBe(10); expect(r.prev?.enrollments).toBe(6); expect(r.conversion).toBe(0.1);
  });
  it('mês atual vazio: mostra o anterior', () => {
    const r = personMonth([e('2026-11-01', 80, 6), e('2026-10-01', 50, 5)], '2026-12-01');
    expect(r.month).toBe('2026-11-01'); expect(r.prev?.enrollments).toBe(5);
  });
});

describe('situação do feedback', () => {
  it('sem feedback, último status e atrasado depois de 45 dias sem conversa', () => {
    expect(feedbackState([], '2026-12-11').state).toBe('sem');
    expect(feedbackState([{ date: '2026-12-01', status: 'aberto' }], '2026-12-11')).toEqual({ state: 'aberto', days: 10 });
    expect(feedbackState([{ date: '2026-09-01', status: 'concluido' }], '2026-12-11').state).toBe('atrasado');
    expect(feedbackState([{ date: '2026-09-01', status: 'em_acompanhamento', reviews: [{ at: '2026-12-05T10:00:00Z' }] }], '2026-12-11')).toEqual({ state: 'em_acompanhamento', days: 6 });
  });
});
