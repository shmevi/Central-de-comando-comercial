/**
 * Estado da conexão com o servidor de dados (Supabase) — base do modo offline.
 *
 * - `timedFetch`: fetch usado pelo cliente Supabase. Põe prazo nas chamadas (rede móvel instável às vezes deixa a
 *   requisição pendurada para sempre: o app ficava em "Carregando…") e registra se o servidor respondeu.
 * - Quando o servidor não responde, testa de tempos em tempos (e quando o aparelho volta a ficar online) e avisa
 *   quem se inscreveu em `onReconnect` (fila de envio, recarregar as telas).
 * - `blocked`: a internet funciona (o próprio app responde), mas o servidor de dados não — típico de rede da
 *   operadora ou Wi-Fi com bloqueio. A tela mostra isso em vez de um erro genérico.
 */
import { useSyncExternalStore } from 'react';

/** Prazo de cada chamada ao Supabase. Uploads de arquivo não têm prazo (podem demorar no 4G). */
export const TIMEOUT_MS = 20_000;
/** Intervalo entre testes enquanto o servidor estiver fora. */
const PROBE_MS = 15_000;

export type NetState = {
  /** O servidor de dados respondeu à última tentativa (null = ainda não se sabe). */
  server: boolean | null;
  /** A internet funciona, mas o servidor de dados não (bloqueio de rede). */
  blocked: boolean;
  /** Alterações feitas sem conexão, aguardando envio. */
  pending: number;
  /** Enviando a fila agora. */
  syncing: boolean;
  /** Alterações da fila que o servidor recusou (mensagem para a pessoa). */
  failed: string[];
};

let state: NetState = { server: null, blocked: false, pending: 0, syncing: false, failed: [] };
const listeners = new Set<() => void>();
export const getNet = () => state;
export function setNet(patch: Partial<NetState>) {
  const next = { ...state, ...patch };
  if ((Object.keys(patch) as (keyof NetState)[]).every((k) => next[k] === state[k])) return;
  state = next; listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useNet = () => useSyncExternalStore(subscribe, getNet);

/** Erro de rede (sem resposta do servidor), diferente de um erro do banco ou de permissão. */
export function isNetworkError(e: unknown): boolean {
  const seen = new Set<unknown>();
  let cur: unknown = e;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const name = (cur as { name?: string }).name ?? '';
    const msg = String((cur as { message?: string }).message ?? cur).toLowerCase();
    if (name === 'AbortError' || name === 'TimeoutError' || name === 'AuthRetryableFetchError') return true;
    if (/failed to fetch|networkerror|network request failed|load failed|sem conexão|timed? ?out|tempo esgotado|fetch failed|internet/.test(msg)) return true;
    if ((cur as { status?: number }).status === 0) return true;
    cur = (cur as { cause?: unknown }).cause;
  }
  return false;
}

// ------------------------------------------------------------------ reconexão
const reconnectFns = new Set<() => void>();
/** Chamado quando o servidor volta a responder (depois de ter falhado). */
export function onReconnect(fn: () => void) { reconnectFns.add(fn); return () => { reconnectFns.delete(fn); }; }

let probeUrl: string | null = null;
let probeKey = '';
let probeTimer = 0;
/** Endereço de teste do servidor (Supabase: /auth/v1/health). Sem isso (modo local) não há teste. */
export function configureProbe(baseUrl: string, apiKey: string) { probeUrl = `${baseUrl.replace(/\/$/, '')}/auth/v1/health`; probeKey = apiKey; }

function markServer(up: boolean) {
  const was = state.server;
  if (up) {
    window.clearTimeout(probeTimer); probeTimer = 0;
    setNet({ server: true, blocked: false });
    if (was === false) reconnectFns.forEach((f) => { try { f(); } catch { /* cada inscrito cuida dos próprios erros */ } });
  } else {
    setNet({ server: false });
    scheduleProbe();
    void checkBlocked();
  }
}

/** A internet funciona? Pede um arquivo pequeno do próprio app, sem cache. */
async function checkBlocked() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) { setNet({ blocked: false }); return; }
  try {
    const r = await fetch(`/manifest.webmanifest?rede=${Date.now()}`, { cache: 'no-store' });
    setNet({ blocked: r.ok && state.server === false });
  } catch { setNet({ blocked: false }); }
}

function scheduleProbe(delay = PROBE_MS) {
  if (!probeUrl || probeTimer || typeof window === 'undefined') return;
  probeTimer = window.setTimeout(() => { probeTimer = 0; void probe(); }, delay);
}

/** Testa o servidor agora. Devolve true se respondeu. */
export async function probe(): Promise<boolean> {
  if (!probeUrl) return true;
  try {
    const r = await rawTimedFetch(probeUrl, { headers: { apikey: probeKey }, cache: 'no-store' }, 8_000);
    markServer(r.status > 0);
    return true;
  } catch {
    markServer(false);
    return false;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { if (state.server === false) void probe(); });
  window.addEventListener('offline', () => { if (probeUrl) markServer(false); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state.server === false) void probe(); });
}

// ------------------------------------------------------------------ fetch com prazo
async function rawTimedFetch(input: RequestInfo | URL, init: RequestInit = {}, ms = TIMEOUT_MS): Promise<Response> {
  const ctrl = new AbortController();
  const outer = init.signal;
  const abort = () => ctrl.abort(outer?.reason);
  if (outer) { if (outer.aborted) abort(); else outer.addEventListener('abort', abort, { once: true }); }
  const timer = ms > 0 ? setTimeout(() => ctrl.abort(new DOMException('Tempo esgotado esperando o servidor.', 'TimeoutError')), ms) : 0;
  try {
    return await fetch(input, { ...init, signal: ctrl.signal });
  } catch (e) {
    if (outer?.aborted) throw e; // cancelado por quem chamou: não é problema de rede
    const err = new TypeError('Failed to fetch: sem conexão com o servidor.');
    (err as TypeError & { cause?: unknown }).cause = e;
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
    outer?.removeEventListener('abort', abort);
  }
}

const isUpload = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  return /\/storage\/v1\/object\//.test(url) && (method === 'POST' || method === 'PUT');
};

/** fetch do cliente Supabase: prazo + registro de "servidor respondeu / não respondeu". */
export const timedFetch: typeof fetch = async (input, init) => {
  try {
    const r = await rawTimedFetch(input, init, isUpload(input, init) ? 0 : TIMEOUT_MS);
    markServer(true);
    return r;
  } catch (e) {
    if (isNetworkError(e)) markServer(false);
    throw e;
  }
};
