import { useEffect, useSyncExternalStore, useCallback } from 'react';
import type { Collection, EntityMap } from '@/domain/types';
import { repo } from './index';
import { WINDOW } from './repository';
import { addDays, todayISO } from '@/lib/time';
import { isNetworkError } from './net';
import { OFFLINE, offlineActive, onFlushed, queueOp, readCache, shouldQueue, withQueue, writeCache } from './offline';

/** `offline`: a lista na tela é a cópia guardada no aparelho (o servidor não respondeu). */
/** `from`: coleções com janela (WINDOW) guardam a data mais antiga já carregada (undefined = tudo). */
type State<T> = { items: T[]; loading: boolean; loaded: boolean; error: string | null; offline?: boolean; from?: string };
const states = new Map<Collection, State<any>>();
const listeners = new Map<Collection, Set<() => void>>();

function get<C extends Collection>(c: C): State<EntityMap[C]> {
  if (!states.has(c)) states.set(c, { items: [], loading: false, loaded: false, error: null });
  return states.get(c)!;
}
function set<C extends Collection>(c: C, patch: Partial<State<EntityMap[C]>>) {
  const prev = get(c);
  const next = { ...prev, ...patch };
  states.set(c, next);
  // Modo offline: guarda no aparelho cada versão carregada/alterada da lista.
  if (OFFLINE && patch.items && next.loaded && patch.items !== prev.items) writeCache(c, patch.items);
  listeners.get(c)?.forEach((l) => l());
}
/**
 * "Geração" do cache: resetStore() troca a geração e respostas de leituras antigas que chegarem depois são
 * descartadas (sem isso, uma leitura disparada antes de sair/entrar da conta poderia gravar dados velhos).
 */
let generation = 0;
const inflight = new Map<Collection, Promise<void>>();

export function load<C extends Collection>(c: C, force = false): Promise<void> {
  const s = get(c);
  if (!force && s.loaded) return Promise.resolve();
  if (!force && inflight.has(c)) return inflight.get(c)!; // mesma leitura já em andamento: reaproveita
  const g = generation;
  set(c, { loading: true, error: null });
  const p = (async () => {
    // Modo offline: mostra na hora a cópia guardada no aparelho; o servidor atualiza em seguida.
    let cached = false;
    if (offlineActive() && !get(c).loaded) {
      const copy = await readCache<EntityMap[C]>(c);
      if (copy && g === generation && !get(c).loaded) { set(c, { items: copy, loaded: true, offline: true }); cached = true; }
    }
    try {
      // Janela: dos últimos N dias em diante; numa releitura, mantém o trecho mais antigo que já tinha sido pedido.
      const w = WINDOW[c];
      const since = w ? [addDays(todayISO(), -w.days), get(c).from].filter(Boolean).sort()[0] : undefined;
      const items = await repo(c).list(since ? { since } : {});
      if (g === generation) set(c, { items: withQueue(c, items), loading: false, loaded: true, offline: false, error: null, from: since });
    } catch (e) {
      if (g !== generation) return;
      if (offlineActive() && isNetworkError(e)) {
        cached ||= get(c).loaded;
        set(c, cached ? { loading: false, offline: true, error: null }
          : { loading: false, loaded: true, offline: true, error: 'Sem conexão e ainda não há uma cópia desta lista neste aparelho. Ela aparece quando a internet voltar.' });
      } else set(c, { loading: false, loaded: true, error: (e as Error).message });
    }
  })().finally(() => { if (inflight.get(c) === p) inflight.delete(c); });
  inflight.set(c, p);
  return p;
}

/** Depois de enviar a fila (ou quando a conexão volta): relê do servidor as listas mostradas a partir da cópia. */
export function refreshOffline(cs?: Collection[]) {
  for (const [c, st] of states) if ((cs ? cs.includes(c) : st.offline) && st.loaded) void load(c, true);
}
onFlushed((cs) => refreshOffline(cs));

const extending = new Map<string, Promise<void>>();
/**
 * Garante que a coleção (com janela) tenha os registros desde `date`: busca só o trecho que falta e junta ao que já está
 * em memória. Sem janela, ou já coberto, não faz nada.
 */
export async function ensureFrom(c: Collection, date: string): Promise<void> {
  if (!WINDOW[c] || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  await load(c);
  const s = get(c);
  if (!s.from || date >= s.from) return;
  const key = `${c}:${date}`;
  if (extending.has(key)) return extending.get(key);
  const g = generation, until = s.from;
  const p = (async () => {
    try {
      const older = await repo(c).list({ since: date, until });
      if (g !== generation) return;
      const cur = get(c), ids = new Set(cur.items.map((i) => i.id));
      set(c, { items: [...older.filter((i) => !ids.has(i.id)), ...cur.items], from: cur.from && cur.from < date ? cur.from : date });
    } catch { /* sem conexão: fica com o que já tem */ }
  })().finally(() => extending.delete(key));
  extending.set(key, p);
  return p;
}
/** Telas que mostram datas antigas: pede o trecho que falta da coleção desde `date`. */
export function useEnsureFrom(c: Collection, date: string | null | undefined) {
  useEffect(() => { if (date) void ensureFrom(c, date); }, [c, date]);
}

/** Carrega várias coleções em paralelo, sem lançar erro (cada coleção guarda o próprio erro). */
export const prefetch = (cs: readonly Collection[]) => Promise.all(cs.map((c) => load(c)));
/** Erro da última leitura da coleção (null = sem erro). */
export function getError(c: Collection): string | null { return get(c).error; }
/** Leitura síncrona do que já está carregado em memória. */
export function getItems<C extends Collection>(c: C): EntityMap[C][] { return get(c).items; }

/**
 * Limpa o cache. `notify=true` faz as telas abertas recarregarem (ex.: depois de importar um backup).
 * Ao sair da conta use `notify=false`: as telas estão sendo fechadas e não devem pedir dados sem login.
 */
export function resetStore(notify = true) {
  generation++; inflight.clear();
  for (const c of [...states.keys()]) {
    states.set(c, { items: [], loaded: false, loading: false, error: null });
    if (notify) listeners.get(c)?.forEach((l) => l());
  }
}

const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (ch) => (Number(ch) ^ (Math.random() * 16 >> (Number(ch) / 4))).toString(16)));

/** Registro criado sem conexão: aparece na hora e vai para a fila. */
function createQueued<C extends Collection>(c: C, input: any): EntityMap[C] {
  const now = new Date().toISOString();
  const item = { created_at: now, updated_at: now, ...input } as EntityMap[C];
  queueOp({ op: 'create', c, id: item.id, data: item as unknown as Record<string, unknown>, at: Date.now() });
  if (!get(c).items.some((i) => i.id === item.id)) set(c, { items: [...get(c).items, item] });
  return item;
}

export const actions = {
  async create<C extends Collection>(c: C, input: any): Promise<EntityMap[C]> {
    // Modo offline: o id nasce no aparelho (reenviar depois não duplica).
    if (offlineActive() && !input?.id) input = { ...input, id: newId() };
    if (shouldQueue()) return createQueued(c, input);
    try {
      const item = await repo(c).create(input);
      set(c, { items: [...get(c).items, item] });
      return item;
    } catch (e) {
      if (offlineActive() && isNetworkError(e)) return createQueued(c, input);
      throw e;
    }
  },
  async createMany<C extends Collection>(c: C, inputs: any[]): Promise<EntityMap[C][]> {
    if (!inputs.length) return [];
    if (offlineActive()) inputs = inputs.map((x) => (x?.id ? x : { ...x, id: newId() }));
    if (shouldQueue()) return inputs.map((x) => createQueued(c, x));
    try {
      const made = await repo(c).createMany(inputs);
      set(c, { items: [...get(c).items, ...made] });
      return made;
    } catch (e) {
      if (offlineActive() && isNetworkError(e)) return inputs.map((x) => createQueued(c, x));
      throw e;
    }
  },
  /**
   * Otimista: a tela muda NA HORA e o servidor confirma depois. Se o servidor recusar, o item volta ao que era
   * e o erro é relançado (quem chamou mostra a mensagem, como antes).
   */
  async update<C extends Collection>(c: C, id: string, patch: Partial<EntityMap[C]>): Promise<EntityMap[C]> {
    const before = get(c).items.find((i) => i.id === id);
    if (before) set(c, { items: get(c).items.map((i) => (i.id === id ? { ...i, ...patch } : i)) });
    const queued = () => {
      queueOp({ op: 'update', c, id, data: { ...patch, updated_at: new Date().toISOString() }, at: Date.now() });
      return (get(c).items.find((i) => i.id === id) ?? { ...before, ...patch }) as EntityMap[C];
    };
    if (shouldQueue()) return queued();
    try {
      const item = await repo(c).update(id, patch);
      set(c, { items: get(c).items.map((i) => (i.id === id ? item : i)) });
      return item;
    } catch (e) {
      if (offlineActive() && isNetworkError(e)) return queued(); // sem conexão: fica na tela e vai na fila
      if (before) set(c, { items: get(c).items.map((i) => (i.id === id ? before : i)) });
      throw e;
    }
  },
  /** Otimista: some da tela na hora; se o servidor recusar, volta para a mesma posição. */
  async remove<C extends Collection>(c: C, id: string) {
    const list = get(c).items; const idx = list.findIndex((i) => i.id === id); const before = list[idx];
    if (before) set(c, { items: list.filter((i) => i.id !== id) });
    if (shouldQueue()) { queueOp({ op: 'remove', c, id, at: Date.now() }); return; }
    try { await repo(c).remove(id); }
    catch (e) {
      if (offlineActive() && isNetworkError(e)) { queueOp({ op: 'remove', c, id, at: Date.now() }); return; }
      if (before && !get(c).items.some((i) => i.id === id)) { const now = [...get(c).items]; now.splice(Math.min(idx, now.length), 0, before); set(c, { items: now }); }
      throw e;
    }
  },
};

/** Hook reativo para uma coleção. */
export function useCollection<C extends Collection>(c: C) {
  const subscribe = useCallback((l: () => void) => {
    if (!listeners.has(c)) listeners.set(c, new Set());
    listeners.get(c)!.add(l);
    return () => listeners.get(c)!.delete(l);
  }, [c]);
  const state = useSyncExternalStore(subscribe, () => get(c));
  // Recarrega sempre que a coleção não estiver carregada (inclusive após resetStore, ex.: importar backup).
  useEffect(() => { if (!state.loaded) load(c); }, [c, state.loaded]);
  return {
    ...state,
    create: (input: any) => actions.create(c, input),
    update: (id: string, patch: Partial<EntityMap[C]>) => actions.update(c, id, patch),
    remove: (id: string) => actions.remove(c, id),
    reload: () => load(c, true),
  };
}
