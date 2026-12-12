/**
 * Fila de alterações feitas sem conexão (modo offline). Funções puras: quem grava/envia é o offline.ts.
 *
 * Regras para a fila ficar curta e coerente:
 * - criar + alterar o mesmo registro → um "criar" com os dados finais;
 * - alterar várias vezes → um "alterar" com todos os campos;
 * - criar + excluir antes de enviar → some da fila (o servidor nunca soube dele);
 * - alterar + excluir → só "excluir".
 */
import type { Collection } from '@/domain/types';

export type Op =
  | { op: 'create'; c: Collection; id: string; data: Record<string, unknown>; at: number }
  | { op: 'update'; c: Collection; id: string; data: Record<string, unknown>; at: number }
  | { op: 'remove'; c: Collection; id: string; at: number };

const same = (o: Op, c: Collection, id: string) => o.c === c && o.id === id;

export function enqueue(queue: Op[], next: Op): Op[] {
  const i = queue.findIndex((o) => same(o, next.c, next.id) && o.op !== 'remove');
  if (next.op === 'create' || i < 0) return [...queue, next];
  const prev = queue[i];
  if (next.op === 'update') {
    const merged = { ...prev, data: { ...(prev as { data: Record<string, unknown> }).data, ...next.data } } as Op;
    return queue.map((o, k) => (k === i ? merged : o));
  }
  // remove
  const rest = queue.filter((o) => !same(o, next.c, next.id));
  return prev.op === 'create' ? rest : [...rest, next];
}

/** Aplica a fila sobre uma lista vinda do servidor/cache (o que foi feito sem conexão continua aparecendo). */
export function applyQueue<T extends { id: string }>(c: Collection, items: T[], queue: Op[]): T[] {
  let out = items;
  for (const o of queue) {
    if (o.c !== c) continue;
    if (o.op === 'create') { if (!out.some((x) => x.id === o.id)) out = [...out, o.data as unknown as T]; }
    else if (o.op === 'update') out = out.map((x) => (x.id === o.id ? { ...x, ...o.data } : x));
    else out = out.filter((x) => x.id !== o.id);
  }
  return out;
}
