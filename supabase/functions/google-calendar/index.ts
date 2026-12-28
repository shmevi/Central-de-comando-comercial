// Edge Function `google-calendar` — liga a Central ao Google Agenda de cada usuário.
//
// Arquivo único, sem dependências: pode ser colado no editor de funções do Supabase ou enviado pela CLI.
// A lógica é testada no Vitest (src/integrations/google/server.test.ts), por isso o Deno.serve fica no fim, protegido.
//
// Publicar com "Verify JWT" DESLIGADO: a volta do Google (GET …/callback) não tem JWT. Todo o resto é
// conferido aqui dentro. Os três caminhos:
//   1) POST com o JWT do usuário: { op: 'status' | 'auth_url' | 'finish' | 'sync' | 'disconnect' }.
//   2) GET …/callback: só devolve `code` e `state` para a Central (no fragmento da URL, que não vai a servidor).
//   3) A troca do código por token acontece no `finish`, com o JWT: o `state` precisa ser do MESMO usuário,
//      de uso único e com menos de 10 minutos. Assim ninguém conecta a própria agenda na conta de outra pessoa.
//
// Sincronização (nos dois sentidos):
//   Central → Google: eventos da Agenda e reuniões (dos últimos 7 dias em diante) viram eventos no calendário
//     principal; editar ou excluir na Central atualiza ou apaga o mesmo evento. Só mexe no que ela mesma criou.
//   Google → Central: os eventos do período aberto na tela são lidos na hora, sem guardar cópia no banco.
//
// Segredos (Edge Secrets): GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e APP_URL.
// SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY já vêm do Supabase. Nada disso vai para o navegador.

// ---------------------------------------------------------------- tipos devolvidos à tela
export interface GoogleEvent { id: string; date: string; start: string; end: string; title: string; allDay: boolean; free: boolean; link: string }

export const SCOPE = 'https://www.googleapis.com/auth/calendar.events.owned';
export const TIME_ZONE = 'America/Recife';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
/** Máximo de gravações no Google por chamada (o resto vai na próxima). */
export const WRITE_LIMIT = 60;
const PAST_DAYS = 7;
const MAX_RANGE_DAYS = 62;

export interface GoogleDeps { env: (k: string) => string | undefined; fetch?: typeof fetch; now?: () => number }

// ---------------------------------------------------------------- utilitários
type Json = Record<string, unknown>;
const isObj = (x: unknown): x is Json => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x: unknown): string => (typeof x === 'string' ? x : '');
const DAY = 86400000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const isDate = (s: string) => DATE_RE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const plusDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** Data e hora de Recife de um instante. */
export function recife(ms: number): { date: string; time: string } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

const b64 = (bytes: Uint8Array) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const utf8 = (s: string) => new TextEncoder().encode(s);
export async function sha256(s: string): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const aesKey = async (secret: string) => crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', utf8(`google-calendar/v1:${secret}`)), 'AES-GCM', false, ['encrypt', 'decrypt']);
/** Cifra um token para guardar no banco (iv.dados, em base64). */
export async function seal(text: string, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(secret), utf8(text));
  return `${b64(iv)}.${b64(new Uint8Array(data))}`;
}
export async function open(sealed: string, secret: string): Promise<string> {
  const [iv, data] = sealed.split('.');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aesKey(secret), unb64(data)));
}

// ---------------------------------------------------------------- Central → Google
export type Source = 'evento' | 'reuniao';
export interface LocalItem { id: string; title: string; date: string; start: string; end: string; location?: string; notes?: string }

/** Id fixo do evento no Google (letras a–v e números): repetir o envio nunca duplica. */
export const googleId = (source: Source, localId: string) => `ccc${localId.replace(/-/g, '').toLowerCase()}${source === 'evento' ? 'e' : 'r'}`;

export function toGoogleBody(source: Source, it: LocalItem): Json | null {
  if (!isDate(it.date) || !TIME_RE.test(it.start) || !TIME_RE.test(it.end) || it.end <= it.start) return null;
  return {
    summary: it.title.slice(0, 1000),
    location: source === 'evento' ? (it.location ?? '') : '',
    // De reuniões só vão título e horário: pauta, decisões e ata ficam na Central.
    description: source === 'evento' ? (it.notes ?? '').slice(0, 4000) : '',
    start: { dateTime: `${it.date}T${it.start}:00`, timeZone: TIME_ZONE },
    end: { dateTime: `${it.date}T${it.end}:00`, timeZone: TIME_ZONE },
    status: 'confirmed',
    extendedProperties: { private: { ccc: source } },
  };
}

// ---------------------------------------------------------------- Google → Central
/** Um evento do Google vira um item por dia dentro do período pedido. */
export function toDays(e: unknown, from: string, to: string): GoogleEvent[] {
  if (!isObj(e) || e.status === 'cancelled') return [];
  if (Array.isArray(e.attendees) && e.attendees.some((a) => isObj(a) && a.self === true && a.responseStatus === 'declined')) return [];
  const s = isObj(e.start) ? e.start : {}, f = isObj(e.end) ? e.end : {};
  const base = { title: str(e.summary) || '(sem título)', free: e.transparency === 'transparent', link: str(e.htmlLink) };
  const id = str(e.id);
  let first: string, last: string, startTime = '00:00', endTime = '23:59', allDay = false;
  if (str(s.date)) {
    if (!isDate(str(s.date))) return [];
    first = str(s.date); allDay = true;
    last = isDate(str(f.date)) && str(f.date) > first ? plusDays(str(f.date), -1) : first; // fim do Google é exclusivo
  } else {
    const a = Date.parse(str(s.dateTime)), b = Date.parse(str(f.dateTime));
    if (Number.isNaN(a)) return [];
    const ra = recife(a), rb = recife(Number.isNaN(b) || b < a ? a : b);
    first = ra.date; startTime = ra.time; last = rb.date; endTime = rb.time;
    if (last > first && endTime === '00:00') { last = plusDays(last, -1); endTime = '23:59'; }
  }
  const out: GoogleEvent[] = [];
  for (let d = first < from ? from : first; d <= last && d <= to; d = plusDays(d, 1)) {
    const start = !allDay && d === first ? startTime : '00:00';
    const end = !allDay && d === last ? endTime : '23:59';
    out.push({ id: `${id}@${d}`, date: d, start, end, allDay: allDay || (start === '00:00' && end === '23:59'), ...base });
  }
  return out;
}

// ---------------------------------------------------------------- HTTP
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const fail = (status: number, code: string, error: string) => json(status, { code, error });

class Fail extends Error { constructor(public status: number, public code: string, msg: string) { super(msg); } }

interface Connection { user_id: string; account: string; refresh_token_enc: string; access_token_enc: string | null; access_expires_at: string | null; last_sync_at: string | null; needs_reconnect: boolean }
interface Link { source: Source; local_id: string; google_event_id: string; hash: string }

export async function handleGoogle(req: Request, deps: GoogleDeps): Promise<Response> {
  const f = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const env = (k: string) => deps.env(k)?.trim() || '';
  const sbUrl = env('SUPABASE_URL').replace(/\/+$/, '');
  const appUrl = env('APP_URL').replace(/\/+$/, '');
  const url = new URL(req.url);

  // ---- volta do Google: sem JWT. Nada é gravado aqui; o endereço de destino é sempre o APP_URL.
  if (req.method === 'GET' && url.pathname.endsWith('/callback')) {
    if (!appUrl) return new Response('APP_URL não configurada.', { status: 503 });
    const code = url.searchParams.get('code'), state = url.searchParams.get('state');
    const frag = new URLSearchParams(code && state ? { google_code: code, google_state: state } : { google_erro: url.searchParams.get('error') || 'sem_codigo' });
    return new Response(null, { status: 302, headers: { Location: `${appUrl}/configuracoes#${frag}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  }

  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail(405, 'method', 'Use POST.');

  const auth = req.headers.get('Authorization') ?? '';
  if (!/^Bearer\s+\S+/.test(auth)) return fail(401, 'auth', 'Entre na Central para usar o Google Agenda.');
  const anon = env('SUPABASE_ANON_KEY');
  const who = await f(`${sbUrl}/auth/v1/user`, { headers: { apikey: anon, Authorization: auth } }).catch(() => null);
  const user = who && who.ok ? await who.json().catch(() => null) : null;
  const uid = isObj(user) ? str(user.id) : '';
  if (!uid) return fail(401, 'auth', 'Sessão expirada. Entre de novo.');

  const clientId = env('GOOGLE_CLIENT_ID'), clientSecret = env('GOOGLE_CLIENT_SECRET'), service = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!clientId || !clientSecret || !appUrl || !service) return fail(503, 'not_configured', 'Falta configurar os segredos GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e APP_URL na função.');
  const redirectUri = `${sbUrl}/functions/v1/google-calendar/callback`;

  let body: Json;
  try { const b = await req.json(); body = isObj(b) ? b : {}; } catch { return fail(400, 'bad_request', 'Pedido inválido.'); }

  // Tabelas do vínculo: só a chave de serviço, sempre filtrando pelo usuário conferido acima.
  const db = async (method: string, path: string, payload?: unknown, prefer = 'return=minimal'): Promise<unknown[]> => {
    const res = await f(`${sbUrl}/rest/v1/${path}`, {
      method, headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json', Prefer: prefer },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (res.status === 404) throw new Fail(503, 'not_configured', 'Falta aplicar a migration 0017_google_agenda.sql no Supabase.');
    if (!res.ok) throw new Fail(502, 'db', `Não foi possível gravar no banco (${res.status}).`);
    const text = await res.text();
    return text ? (JSON.parse(text) as unknown[]) : [];
  };
  const connection = async () => ((await db('GET', `google_connections?user_id=eq.${uid}&select=*`))[0] as Connection | undefined) ?? null;
  const patchConnection = (patch: Json) => db('PATCH', `google_connections?user_id=eq.${uid}`, patch);

  const token = async (params: Record<string, string>): Promise<Json> => {
    const res = await f(TOKEN_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params }).toString(),
      signal: AbortSignal.timeout(20000),
    });
    const data = (await res.json().catch(() => ({}))) as Json;
    if (!res.ok) throw new Fail(data.error === 'invalid_grant' ? 409 : 502, data.error === 'invalid_grant' ? 'reconnect' : 'google', data.error === 'invalid_grant' ? 'O Google pediu uma nova autorização. Clique em Reconectar.' : `O Google recusou a autorização (${str(data.error) || res.status}).`);
    return data;
  };

  let accessToken = '';
  const google = async (method: string, path: string, payload?: unknown): Promise<{ status: number; data: Json }> => {
    const res = await f(`${EVENTS_URL}${path}`, {
      method, headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
      signal: AbortSignal.timeout(20000),
    });
    const data = (await res.json().catch(() => ({}))) as Json;
    return { status: res.status, data };
  };
  const googleError = (r: { status: number; data: Json }) => {
    const msg = isObj(r.data.error) ? str(r.data.error.message) : '';
    if (r.status === 401) return new Fail(409, 'reconnect', 'O Google pediu uma nova autorização. Clique em Reconectar.');
    return new Fail(502, 'google', msg ? `Google Agenda: ${msg}` : `O Google Agenda respondeu ${r.status}.`);
  };

  /** Token de acesso válido, renovando quando falta menos de 1 minuto. */
  const useConnection = async (c: Connection) => {
    if (c.access_token_enc && c.access_expires_at && Date.parse(c.access_expires_at) - now() > 60000) {
      try { accessToken = await open(c.access_token_enc, service); return; } catch { /* chave trocada: renova abaixo */ }
    }
    let refresh: string;
    try { refresh = await open(c.refresh_token_enc, service); }
    catch { await patchConnection({ needs_reconnect: true }); throw new Fail(409, 'reconnect', 'Conecte o Google Agenda novamente.'); }
    let data: Json;
    try { data = await token({ grant_type: 'refresh_token', refresh_token: refresh }); }
    catch (e) { if (e instanceof Fail && e.code === 'reconnect') await patchConnection({ needs_reconnect: true }); throw e; }
    accessToken = str(data.access_token);
    await patchConnection({
      access_token_enc: await seal(accessToken, service),
      access_expires_at: new Date(now() + (Number(data.expires_in) || 3600) * 1000).toISOString(),
      needs_reconnect: false,
      ...(str(data.refresh_token) ? { refresh_token_enc: await seal(str(data.refresh_token), service) } : {}),
    });
  };

  /** Lê da Central com o JWT do usuário: o RLS garante que só vêm os registros dele. */
  const mine = async (query: string): Promise<LocalItem[]> => {
    const res = await f(`${sbUrl}/rest/v1/${query}`, { headers: { apikey: anon, Authorization: auth } });
    // Erro aqui interrompe tudo: uma leitura que falhou nunca pode parecer "foi excluído".
    if (!res.ok) throw new Fail(502, 'db', `Não foi possível ler a agenda da Central (${res.status}).`);
    return (await res.json()) as LocalItem[];
  };

  async function push(c: Connection) {
    const SOURCES: [Source, string, string][] = [
      ['evento', 'agenda_events', 'id,title,date,start,end,location,notes'],
      ['reuniao', 'meetings', 'id,title,date,start,end'],
    ];
    const account = encodeURIComponent(c.account);
    const links = (await db('GET', `google_event_links?user_id=eq.${uid}&account=eq.${account}&select=source,local_id,google_event_id,hash&limit=5000`)) as Link[];
    const linkOf = new Map(links.map((l) => [`${l.source}:${l.local_id}`, l]));
    const cutoff = plusDays(recife(now()).date, -PAST_DAYS);
    let writes = 0, saved = 0, removed = 0, pending = 0, failed = 0;

    const send = async (source: Source, it: LocalItem) => {
      const event = toGoogleBody(source, it);
      if (!event) return;
      const hash = await sha256(JSON.stringify(event));
      const link = linkOf.get(`${source}:${it.id}`);
      if (link?.hash === hash) return;
      if (writes >= WRITE_LIMIT) { pending++; return; }
      writes++;
      const id = link?.google_event_id ?? googleId(source, it.id);
      const insert = () => google('POST', '', { id, ...event });
      const patch = () => google('PATCH', `/${id}`, event);
      let r = link ? await patch() : await insert();
      if (link && (r.status === 404 || r.status === 410)) r = await insert();
      if (r.status === 409) r = await patch();
      if (r.status >= 300) {
        if (r.status === 401 || r.status === 403 || r.status === 429) throw googleError(r);
        failed++; return;
      }
      await db('POST', 'google_event_links?on_conflict=user_id,account,source,local_id',
        { user_id: uid, account: c.account, source, local_id: it.id, google_event_id: id, hash, updated_at: new Date(now()).toISOString() },
        'resolution=merge-duplicates,return=minimal');
      linkOf.set(`${source}:${it.id}`, { source, local_id: it.id, google_event_id: id, hash });
      saved++;
    };

    for (const [source, table, cols] of SOURCES) {
      const recent: LocalItem[] = [];
      for (let offset = 0; ; offset += 500) {
        const page = await mine(`${table}?select=${cols}&date=gte.${cutoff}&is_demo=eq.false&order=date.asc,id.asc&limit=500&offset=${offset}`);
        recent.push(...page);
        if (page.length < 500) break;
      }
      for (const it of recent) await send(source, it);

      // Já enviados que não vieram na lista: ou são antigos (atualiza) ou foram excluídos (apaga no Google).
      const seen = new Set(recent.map((x) => x.id));
      const others = links.filter((l) => l.source === source && !seen.has(l.local_id));
      for (let i = 0; i < others.length; i += 80) {
        const chunk = others.slice(i, i + 80);
        const found = await mine(`${table}?select=${cols}&id=in.(${chunk.map((l) => l.local_id).join(',')})`);
        const byId = new Map(found.map((x) => [x.id, x]));
        for (const l of chunk) {
          const it = byId.get(l.local_id);
          if (it) { await send(source, it); continue; }
          if (writes >= WRITE_LIMIT) { pending++; continue; }
          writes++;
          const r = await google('DELETE', `/${l.google_event_id}`);
          if (r.status >= 300 && r.status !== 404 && r.status !== 410) {
            if (r.status === 401 || r.status === 403 || r.status === 429) throw googleError(r);
            failed++; continue;
          }
          await db('DELETE', `google_event_links?user_id=eq.${uid}&account=eq.${account}&source=eq.${source}&local_id=eq.${l.local_id}`);
          linkOf.delete(`${source}:${l.local_id}`);
          removed++;
        }
      }
    }
    return { saved, removed, pending, failed, sentIds: new Set([...linkOf.values()].map((l) => l.google_event_id)) };
  }

  async function pull(from: string, to: string, skip: Set<string>): Promise<GoogleEvent[]> {
    const out: GoogleEvent[] = [];
    let pageToken = '';
    for (let page = 0; page < 8; page++) {
      const q = new URLSearchParams({ singleEvents: 'true', orderBy: 'startTime', maxResults: '250', timeMin: `${from}T00:00:00-03:00`, timeMax: `${plusDays(to, 1)}T00:00:00-03:00` });
      if (pageToken) q.set('pageToken', pageToken);
      const r = await google('GET', `?${q}`);
      if (r.status >= 300) throw googleError(r);
      for (const e of Array.isArray(r.data.items) ? r.data.items : []) {
        if (isObj(e) && !skip.has(str(e.id))) out.push(...toDays(e, from, to));
      }
      pageToken = str(r.data.nextPageToken);
      if (!pageToken) break;
    }
    return out;
  }

  try {
    switch (str(body.op)) {
      case 'status': {
        const c = await connection();
        return json(200, c ? { connected: true, account: c.account, lastSyncAt: c.last_sync_at, needsReconnect: c.needs_reconnect } : { connected: false });
      }
      case 'auth_url': {
        const state = b64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        await db('DELETE', `google_oauth_states?user_id=eq.${uid}&expires_at=lt.${encodeURIComponent(new Date(now()).toISOString())}`);
        await db('POST', 'google_oauth_states', { state_hash: await sha256(state), user_id: uid, expires_at: new Date(now() + 600000).toISOString() });
        const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', state });
        return json(200, { url: `${AUTH_URL}?${q}` });
      }
      case 'finish': {
        const code = str(body.code), state = str(body.state);
        if (!code || !state || code.length > 2048 || state.length > 200) return fail(400, 'bad_request', 'Retorno do Google incompleto. Tente conectar de novo.');
        // Apaga e devolve de uma vez: o mesmo `state` não serve duas vezes, nem para outro usuário.
        const used = await db('DELETE', `google_oauth_states?state_hash=eq.${await sha256(state)}&user_id=eq.${uid}&expires_at=gt.${encodeURIComponent(new Date(now()).toISOString())}`, undefined, 'return=representation');
        if (!used.length) return fail(403, 'bad_state', 'Este pedido de conexão expirou ou não é desta conta. Clique em Conectar de novo.');
        const data = await token({ grant_type: 'authorization_code', code, redirect_uri: redirectUri });
        if (!str(data.scope).split(' ').includes(SCOPE)) return fail(400, 'scope', 'A permissão da agenda não foi marcada. Conecte de novo e marque a caixa da agenda.');
        const refresh = str(data.refresh_token);
        if (!refresh) return fail(502, 'google', 'O Google não enviou o acesso permanente. Tente conectar de novo.');
        accessToken = str(data.access_token);
        const first = await google('GET', '?maxResults=1');
        if (first.status >= 300) throw googleError(first);
        const account = str(first.data.summary) || 'principal';
        await db('POST', 'google_connections?on_conflict=user_id', {
          user_id: uid, account, needs_reconnect: false, last_sync_at: null,
          refresh_token_enc: await seal(refresh, service), access_token_enc: await seal(accessToken, service),
          access_expires_at: new Date(now() + (Number(data.expires_in) || 3600) * 1000).toISOString(),
        }, 'resolution=merge-duplicates,return=minimal');
        return json(200, { connected: true, account });
      }
      case 'sync': {
        const c = await connection();
        if (!c) return json(200, { connected: false });
        const from = str(body.from), to = str(body.to);
        const wants = !!from || !!to;
        if (wants && (!isDate(from) || !isDate(to) || to < from || (Date.parse(to) - Date.parse(from)) / DAY > MAX_RANGE_DAYS)) return fail(400, 'bad_request', 'Período inválido.');
        await useConnection(c);
        const { sentIds, ...pushed } = await push(c);
        const events = wants ? await pull(from, to, sentIds) : [];
        const lastSyncAt = new Date(now()).toISOString();
        await patchConnection({ last_sync_at: lastSyncAt, needs_reconnect: false });
        return json(200, { connected: true, account: c.account, lastSyncAt, pushed, events });
      }
      case 'disconnect': {
        const c = await connection();
        if (c) {
          try {
            const refresh = await open(c.refresh_token_enc, service);
            await f(REVOKE_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: refresh }).toString(), signal: AbortSignal.timeout(10000) });
          } catch { /* sem revogar no Google, o token ainda é apagado daqui */ }
          await db('DELETE', `google_connections?user_id=eq.${uid}`);
        }
        return json(200, { connected: false });
      }
      default:
        return fail(400, 'bad_request', 'Operação desconhecida.');
    }
  } catch (e) {
    if (e instanceof Fail) return fail(e.status, e.code, e.message);
    return fail(502, 'google', 'Não foi possível falar com o Google Agenda. Tente de novo.');
  }
}

// ---------------------------------------------------------------- Deno
declare const Deno: { serve: (h: (req: Request) => Response | Promise<Response>) => unknown; env: { get: (k: string) => string | undefined } } | undefined;
if (typeof Deno !== 'undefined' && Deno?.serve) Deno.serve((req) => handleGoogle(req, { env: (k) => Deno!.env.get(k) }));
