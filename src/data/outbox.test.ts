import { describe, it, expect } from 'vitest';
import { applyQueue, enqueue, type Op } from './outbox';
import { isNetworkError } from './net';

const at = 1;
const create = (id: string, data: Record<string, unknown> = {}): Op => ({ op: 'create', c: 'tasks', id, data: { id, ...data }, at });
const update = (id: string, data: Record<string, unknown>): Op => ({ op: 'update', c: 'tasks', id, data, at });
const remove = (id: string): Op => ({ op: 'remove', c: 'tasks', id, at });

describe('fila do modo offline (enqueue)', () => {
  it('criar + alterar vira um criar com os dados finais', () => {
    const q = enqueue(enqueue([], create('a', { title: 'x', done: false })), update('a', { done: true }));
    expect(q).toEqual([create('a', { title: 'x', done: true })]);
  });
  it('várias alterações viram uma só, com todos os campos', () => {
    const q = enqueue(enqueue([], update('a', { title: 'y' })), update('a', { done: true }));
    expect(q).toEqual([update('a', { title: 'y', done: true })]);
  });
  it('criar + excluir antes de enviar some da fila', () => {
    expect(enqueue(enqueue([], create('a')), remove('a'))).toEqual([]);
  });
  it('alterar + excluir fica só o excluir', () => {
    expect(enqueue(enqueue([], update('a', { done: true })), remove('a'))).toEqual([remove('a')]);
  });
  it('mantém a ordem entre registros diferentes', () => {
    const q = [create('a'), create('b'), update('a', { t: 1 })].reduce(enqueue, [] as Op[]);
    expect(q.map((o) => o.id)).toEqual(['a', 'b']);
  });
});

describe('applyQueue', () => {
  const server = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }];
  it('aplica criar/alterar/excluir sobre a lista do servidor', () => {
    const q = [create('c', { title: 'C' }), update('a', { title: 'A2' }), remove('b')];
    expect(applyQueue('tasks', server, q)).toEqual([{ id: 'a', title: 'A2' }, { id: 'c', title: 'C' }]);
  });
  it('não duplica o que já chegou ao servidor e ignora outras coleções', () => {
    const q: Op[] = [create('a', { title: 'A' }), { ...create('z'), c: 'notes' }];
    expect(applyQueue('tasks', server, q)).toEqual(server);
  });
});

describe('isNetworkError', () => {
  it('reconhece falha de rede, prazo esgotado e o erro de rede do Auth', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkError(new TypeError('Load failed'))).toBe(true); // Safari / iPhone
    expect(isNetworkError(Object.assign(new Error('x'), { name: 'AuthRetryableFetchError' }))).toBe(true);
    expect(isNetworkError(Object.assign(new Error('Salvar: erro'), { cause: { message: 'TypeError: Failed to fetch' } }))).toBe(true);
    expect(isNetworkError(new Error('Salvar: sem conexão com o Supabase. Verifique a internet.'))).toBe(true);
  });
  it('não confunde erro do banco ou de permissão com falta de rede', () => {
    expect(isNetworkError(Object.assign(new Error('Salvar: sem permissão'), { cause: { code: '42501', message: 'permission denied' } }))).toBe(false);
    expect(isNetworkError(new Error('E-mail ou senha inválidos.'))).toBe(false);
  });
});
