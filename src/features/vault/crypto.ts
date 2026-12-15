/**
 * Cofre de senhas: tudo é criptografado NO APARELHO antes de ir para o banco.
 * - Chave: PBKDF2-SHA256 (600 mil iterações) da senha mestra + sal aleatório → AES-GCM 256.
 * - Cada item: JSON cifrado com IV próprio. O banco só vê base64 sem sentido.
 * - A senha mestra nunca é salva. Esqueceu = os dados não podem ser recuperados.
 */
export const ITERATIONS = 600_000;
const CHECK = 'central-cofre-ok';

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export interface VaultSecret { title: string; login: string; password: string; url: string; notes: string; category: string }
export interface KeyMeta { salt: string; iterations: number; check_iv: string; check_data: string }

export async function deriveKey(master: string, salt: string, iterations = ITERATIONS): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(master), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: unb64(salt), iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encrypt(key: CryptoKey, value: unknown): Promise<{ iv: string; data: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const buf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value)));
  return { iv: b64(iv), data: b64(new Uint8Array(buf)) };
}

export async function decrypt<T>(key: CryptoKey, iv: string, data: string): Promise<T> {
  const buf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(data));
  return JSON.parse(new TextDecoder().decode(buf)) as T;
}

/** Cria o cofre: sal novo + bloco de verificação (para saber se a senha mestra digitada está certa). */
export async function createMeta(master: string, iterations = ITERATIONS): Promise<{ meta: KeyMeta; key: CryptoKey }> {
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
  const key = await deriveKey(master, salt, iterations);
  const c = await encrypt(key, CHECK);
  return { meta: { salt, iterations, check_iv: c.iv, check_data: c.data }, key };
}

/** Senha mestra certa → chave; errada → null. */
export async function unlock(master: string, meta: KeyMeta): Promise<CryptoKey | null> {
  try {
    const key = await deriveKey(master, meta.salt, meta.iterations);
    return (await decrypt<string>(key, meta.check_iv, meta.check_data)) === CHECK ? key : null;
  } catch { return null; }
}

/** Gerador de senha forte (sem caracteres ambíguos como l/1/O/0). */
export function generatePassword(len = 16): string {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%&*?-_'];
  const all = sets.join('');
  const pick = (s: string) => s[crypto.getRandomValues(new Uint32Array(1))[0] % s.length];
  const out = sets.map(pick);
  while (out.length < len) out.push(pick(all));
  for (let i = out.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out.join('');
}

/** Força simples para orientar (não é auditoria). */
export function strength(p: string): 0 | 1 | 2 | 3 {
  if (p.length < 8) return 0;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
  if (p.length >= 14 && kinds >= 3) return 3;
  if (p.length >= 10 && kinds >= 2) return 2;
  return 1;
}
