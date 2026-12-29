import { describe, it, expect, vi, beforeEach } from 'vitest';

// Repositório falso com filtro de data como o de verdade: registra cada leitura feita.
const DATA = [{ id: 'velho', date: '2020-01-10' }, { id: 'medio', date: '2020-06-01' }, { id: 'novo', date: '2999-01-01' }];
const calls: { since?: string; until?: string }[] = [];
vi.mock('./index', () => ({
  repo: () => ({
    list: async (o: { since?: string; until?: string } = {}) => { calls.push(o); return DATA.filter((x) => (!o.since || x.date >= o.since) && (!o.until || x.date < o.until)); },
  }),
}));
const { load, getItems, ensureFrom, resetStore } = await import('./store');
const ids = () => getItems('routine_blocks').map((x) => x.id).sort();

describe('janela de datas (coleções que crescem)', () => {
  beforeEach(() => { calls.length = 0; resetStore(false); });

  it('abre só com o período recente; coleção sem janela vem inteira', async () => {
    await load('routine_blocks');
    expect(calls[0].since).toBeDefined();
    expect(ids()).toEqual(['novo']);
    await load('tasks');
    expect(calls[1]).toEqual({});
  });

  it('data antiga busca só o trecho que falta, sem duplicar; pedir de novo não refaz a leitura', async () => {
    await load('routine_blocks');
    const firstSince = calls[0].since!;
    await ensureFrom('routine_blocks', '2020-03-01');
    expect(calls[1]).toEqual({ since: '2020-03-01', until: firstSince });
    expect(ids()).toEqual(['medio', 'novo']);
    await ensureFrom('routine_blocks', '2020-04-01');
    expect(calls).toHaveLength(2);
    await ensureFrom('routine_blocks', '2019-12-01');
    expect(ids()).toEqual(['medio', 'novo', 'velho']);
  });

  it('releitura mantém o histórico que já tinha sido pedido', async () => {
    await load('routine_blocks'); await ensureFrom('routine_blocks', '2019-12-01');
    await load('routine_blocks', true);
    expect(calls.at(-1)!.since).toBe('2019-12-01');
    expect(ids()).toEqual(['medio', 'novo', 'velho']);
  });
});
