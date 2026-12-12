/**
 * Modo offline (só no modo Supabase; no modo local os dados já estão no aparelho).
 *
 * - Cópia das listas: cada coleção carregada fica guardada no aparelho (IndexedDB), separada por usuário.
 *   Ao abrir, a tela mostra a cópia na hora e atualiza quando o servidor responde; sem conexão, fica a cópia.
 * - Fila: criar/alterar/excluir sem conexão entra numa fila guardada no aparelho e é enviada, em ordem, quando o
 *   servidor volta. Registros novos já nascem com id (UUID) no aparelho: reenviar não duplica.
 * - Ao sair da conta, a cópia e a fila daquele usuário são apagadas do aparelho.
 */
import type { Collection } from '@/domain/types';
import { repo } from './index';
import { DATA_MODE } from './supabaseClient';
import { RepositoryError } from './repository';
import { idbClearPrefix, idbGet, idbSet } from './idb';
import { getNet, isNetworkError, onReconnect, probe, setNet } from './net';
import { applyQueue, enqueue, type Op } from './outbox';

export const OFFLINE = DATA_MODE === 'supabase';

let scope: string | null = null;
let queue: Op[] = [];
let ready: Promise<void> = Promise.resolve();
const key = (k: string) => `${scope}:${k}`;

/** Usuário atual (id). Carrega a fila dele. `null` ao sair da conta. */
export function setOfflineScope(userId: string | null) {
  if (!OFFLINE || userId === scope) return ready;
  scope = userId; queue = [];
  setNet({ pending: 0, failed: [] });
  ready = userId ? idbGet<Op[]>(key('fila')).then((q) => { if (scope === userId) { queue = q ?? []; setNet({ pending: queue.length }); } }) : Promise.resolve();
  return ready;
}
export const offlineActive = () => OFFLINE && !!scope;

/** Apaga do aparelho a cópia e a fila do usuário (ao sair da conta). */
export async function clearOfflineData() {
  if (!scope) return;
  const s = scope; scope = null; queue = [];
  setNet({ pending: 0, failed: [] });
  await idbClearPrefix(`${s}:`);
}

// ------------------------------------------------------------------ cópia das listas
export async function readCache<T extends { id: string }>(c: Collection): Promise<T[] | undefined> {
  if (!offlineActive()) return undefined;
  await ready;
  const items = await idbGet<T[]>(key(`lista:${c}`));
  return items ? applyQueue(c, items, queue) : undefined;
}
const writes = new Map<Collection, number>();
/** Guarda a lista (com um pequeno atraso para juntar várias mudanças seguidas). */
export function writeCache(c: Collection, items: unknown[]) {
  if (!offlineActive()) return;
  const s = scope;
  window.clearTimeout(writes.get(c));
  writes.set(c, window.setTimeout(() => { if (scope === s) void idbSet(key(`lista:${c}`), items); }, 400));
}
export const withQueue = <T extends { id: string }>(c: Collection, items: T[]) => (offlineActive() ? applyQueue(c, items, queue) : items);

// ------------------------------------------------------------------ fila
/** Deve entrar na fila em vez de ir ao servidor? (servidor fora, ou já há fila: mantém a ordem) */
export const shouldQueue = () => offlineActive() && (queue.length > 0 || getNet().server === false);

export function queueOp(op: Op) {
  queue = enqueue(queue, op);
  setNet({ pending: queue.length });
  void idbSet(key('fila'), queue);
  if (getNet().server !== false) void flush(); // ainda parece online: tenta já
}

const isDuplicate = (e: unknown) => ((e as RepositoryError)?.cause as { code?: string } | undefined)?.code === '23505';
const isGone = (e: unknown) => ((e as RepositoryError)?.cause as { code?: string } | undefined)?.code === 'PGRST116';

let flushing: Promise<void> | null = null;
let afterFlush: (cs: Collection[]) => void = () => {};
/** A store avisa como recarregar as telas depois de enviar a fila. */
export function onFlushed(fn: (cs: Collection[]) => void) { afterFlush = fn; }

/** Envia a fila, em ordem. Para no primeiro erro de rede; erro do banco descarta a alteração e avisa. */
export function flush(): Promise<void> {
  if (!offlineActive() || !queue.length) return Promise.resolve();
  if (flushing) return flushing;
  const s = scope;
  flushing = (async () => {
    setNet({ syncing: true });
    const touched = new Set<Collection>();
    const failed: string[] = [];
    try {
      while (queue.length && scope === s) {
        const o = queue[0];
        try {
          if (o.op === 'create') await repo(o.c).create(o.data as never).catch((e) => { if (!isDuplicate(e)) throw e; });
          else if (o.op === 'update') await repo(o.c).update(o.id, o.data as never).catch((e) => { if (!isGone(e)) throw e; });
          else await repo(o.c).remove(o.id);
        } catch (e) {
          if (isNetworkError(e)) break;
          failed.push((e as Error).message);
        }
        touched.add(o.c);
        queue = queue.slice(1);
        setNet({ pending: queue.length });
        await idbSet(key('fila'), queue);
      }
    } finally {
      setNet({ syncing: false, ...(failed.length ? { failed: [...getNet().failed, ...failed] } : {}) });
      flushing = null;
    }
    if (touched.size && scope === s) afterFlush([...touched]);
  })();
  return flushing;
}

export const dismissFailures = () => setNet({ failed: [] });

if (OFFLINE) onReconnect(() => { void flush(); });
/** Ao abrir o app: tenta enviar o que ficou na fila da última vez. */
export async function resumeQueue() { await ready; if (queue.length) { if (getNet().server === false) void probe(); else void flush(); } }
