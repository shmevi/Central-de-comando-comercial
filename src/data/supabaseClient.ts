import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { resolveDataConfig } from './config';
import { configureProbe, timedFetch } from './net';

export const DATA_CONFIG = resolveDataConfig(import.meta.env as unknown as Record<string, string | undefined>);
/** Somente a chave publicável (anon). A service_role NUNCA deve estar no frontend. */
export const DATA_MODE = DATA_CONFIG.mode;

/**
 * Tipo do link de e-mail que abriu o app (convite ou recuperação de senha), lido ANTES de o
 * supabase-js consumir o hash da URL. Nesses casos o usuário precisa definir uma senha.
 */
export const AUTH_LINK_TYPE: string | null = (() => {
  try { return new URLSearchParams(window.location.hash.slice(1)).get('type'); } catch { return null; }
})();

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  if (!client) {
    if (DATA_CONFIG.error || !DATA_CONFIG.url || !DATA_CONFIG.key) throw new Error(DATA_CONFIG.error ?? 'Supabase não configurado.');
    // fetch com prazo: em rede móvel instável a chamada não fica pendurada para sempre (ver net.ts).
    client = createClient(DATA_CONFIG.url, DATA_CONFIG.key, { global: { fetch: timedFetch }, auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    configureProbe(DATA_CONFIG.url, DATA_CONFIG.key);
  }
  return client;
}

/**
 * Sessão guardada no aparelho, lida sem rede. Usada quando o servidor não responde ao abrir o app (modo offline):
 * a pessoa continua "dentro" e vê a cópia dos dados; o supabase-js renova o acesso quando a conexão voltar.
 */
export function storedSession(): { id: string; email: string | null } | null {
  try {
    const host = new URL(DATA_CONFIG.url ?? '').hostname.split('.')[0];
    const raw = localStorage.getItem(`sb-${host}-auth-token`);
    const user = raw ? (JSON.parse(raw)?.user ?? JSON.parse(raw)?.currentSession?.user) : null;
    return user?.id ? { id: user.id, email: user.email ?? null } : null;
  } catch { return null; }
}
