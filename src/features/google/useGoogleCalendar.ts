import * as React from 'react';
import { DATA_MODE } from '@/data';
import { callGoogle, GoogleError, type GoogleEvent } from '@/integrations/google/client';

/** hidden: modo local ou integração ainda não instalada — a tela não mostra nada. */
export type GooglePhase = 'loading' | 'hidden' | 'disconnected' | 'connected' | 'reconnect';
export interface GoogleCalendarState { phase: GooglePhase; events: GoogleEvent[]; account?: string; lastSyncAt?: string | null; error?: string }

const EMPTY: GoogleEvent[] = [];
/** De quanto em quanto tempo sincroniza sozinho com a Central aberta. */
export const AUTO_SYNC_MS = 5 * 60_000;
/** Voltar várias vezes seguidas para a aba não repete a sincronização antes disso. */
const MIN_GAP_MS = 30_000;

/**
 * Sincroniza sozinho: ao abrir a tela, sempre que `signature` mudar (algo foi criado, editado ou excluído),
 * a cada 5 minutos e ao voltar para a Central (aba, janela ou internet).
 * Envia a Central para o Google e, com `from`/`to`, traz os eventos do período.
 */
export function useGoogleCalendar(signature: string | null, from?: string, to?: string) {
  const enabled = DATA_MODE === 'supabase';
  const [state, setState] = React.useState<GoogleCalendarState>({ phase: enabled ? 'loading' : 'hidden', events: EMPTY });
  const [tick, setTick] = React.useState(0);
  const run = React.useRef(0);
  const last = React.useRef<string | null>(null);
  const startedAt = React.useRef(0);
  const off = !enabled || signature === null;

  React.useEffect(() => {
    if (off) return;
    const again = () => setTick((t) => t + 1);
    const wake = () => { if (document.visibilityState === 'visible' && Date.now() - startedAt.current >= MIN_GAP_MS) again(); };
    const timer = setInterval(wake, AUTO_SYNC_MS);
    window.addEventListener('focus', wake);
    window.addEventListener('online', again);
    document.addEventListener('visibilitychange', wake);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', wake);
      window.removeEventListener('online', again);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [off]);

  React.useEffect(() => {
    if (!enabled || signature === null) return;
    const id = ++run.current;
    // Só espera quando o que mudou foi o conteúdo (junta várias edições seguidas numa chamada).
    const wait = last.current !== null && last.current !== signature ? 1500 : 0;
    last.current = signature;
    const timer = setTimeout(async () => {
      startedAt.current = Date.now();
      try {
        let r = await callGoogle({ op: 'sync', from, to });
        // O servidor grava em lotes: repete enquanto houver pendências (com um teto).
        for (let i = 0; i < 5 && r.pushed?.pending && id === run.current; i++) r = await callGoogle({ op: 'sync', from, to });
        if (id !== run.current) return;
        setState(r.connected
          ? { phase: 'connected', events: r.events ?? EMPTY, account: r.account, lastSyncAt: r.lastSyncAt, error: r.pushed?.failed ? `${r.pushed.failed} item(ns) não foram enviados ao Google.` : undefined }
          : { phase: 'disconnected', events: EMPTY });
      } catch (e) {
        if (id !== run.current) return;
        const code = e instanceof GoogleError ? e.code : '';
        if (code === 'not_configured' || code === 'unavailable') setState({ phase: 'hidden', events: EMPTY });
        else if (code === 'reconnect') setState({ phase: 'reconnect', events: EMPTY, error: (e as Error).message });
        else setState((s) => ({ ...s, phase: s.phase === 'loading' ? 'hidden' : s.phase, error: (e as Error).message }));
      }
    }, wait);
    return () => clearTimeout(timer);
  }, [enabled, signature, from, to, tick]);

  return { ...state, syncNow: () => setTick((t) => t + 1) };
}

/** Muda quando algum registro é criado, editado ou excluído. */
export const signatureOf = (...lists: { id: string; updated_at?: string }[][]) => lists.map((l) => l.map((x) => `${x.id}:${x.updated_at ?? ''}`).join(',')).join('|');
