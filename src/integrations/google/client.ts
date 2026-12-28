// Chamadas da tela para a Edge Function `google-calendar`. Os tokens do Google nunca chegam ao navegador.
import { supabase } from '@/data/supabaseClient';
import type { GoogleEvent } from '../../../supabase/functions/google-calendar/index';

export type { GoogleEvent };
export interface GoogleReply {
  connected?: boolean; account?: string; lastSyncAt?: string | null; needsReconnect?: boolean; url?: string;
  events?: GoogleEvent[]; pushed?: { saved: number; removed: number; pending: number; failed: number };
}
export class GoogleError extends Error { constructor(public code: string, message: string) { super(message); } }

export async function callGoogle(body: Record<string, unknown>): Promise<GoogleReply> {
  const { data, error } = await supabase().functions.invoke('google-calendar', { body });
  if (!error) return data as GoogleReply;
  const res = (error as { context?: unknown }).context;
  if (res instanceof Response) {
    const j = (await res.clone().json().catch(() => null)) as { code?: string; error?: string } | null;
    if (j?.code && j.error) throw new GoogleError(j.code, j.error);
    if (res.status === 404) throw new GoogleError('unavailable', 'A função google-calendar ainda não foi publicada no Supabase.');
  }
  throw new GoogleError('network', 'Sem resposta do Google Agenda. Verifique a internet e tente de novo.');
}

export async function connectGoogle(): Promise<void> {
  const { url } = await callGoogle({ op: 'auth_url' });
  if (!url || !url.startsWith('https://accounts.google.com/')) throw new GoogleError('google', 'Endereço de autorização inválido.');
  window.location.assign(url);
}

export type GoogleReturn = { code: string; state: string } | { erro: string } | null;
/** Lê o que o Google devolveu no fragmento da URL (#google_code=…&google_state=…). */
export function parseGoogleReturn(hash: string): GoogleReturn {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const code = p.get('google_code'), state = p.get('google_state'), erro = p.get('google_erro');
  if (code && state) return { code, state };
  return erro ? { erro } : null;
}
