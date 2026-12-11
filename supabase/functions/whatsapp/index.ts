// Edge Function `whatsapp` — ponte entre a Central e o servidor da Evolution API (WhatsApp por QR code).
//
// Arquivo único, sem dependências: pode ser colado no editor de funções do Supabase ou enviado pela CLI.
// A lógica é testada no Vitest (src/integrations/whatsapp/server.test.ts), por isso o Deno.serve fica no fim, protegido.
//
// Dois tipos de chamada:
// 1) Da tela (POST com o JWT do usuário): { op, ... }. Só atende quem tem linha em public.whatsapp_access.
//    ops: status, connect, logout, chats, messages, media, send, send_media, read, check.
// 2) Do servidor da Evolution (webhook, POST ?hook=<WA_WEBHOOK_SECRET>): grava em public.wa_signals só
//    "chegou algo na conversa X" (sem texto), para a tela atualizar na hora pelo Realtime.
//
// Segredos (Edge Secrets): EVOLUTION_URL, EVOLUTION_API_KEY, WA_WEBHOOK_SECRET e, opcional, EVOLUTION_INSTANCE.
// SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY já vêm do Supabase. Nada disso vai para o navegador.
// Publicar com "Verify JWT" DESLIGADO (o webhook não tem JWT); a função confere o JWT ela mesma.

// ---------------------------------------------------------------- tipos devolvidos à tela
export type WaState = 'open' | 'connecting' | 'close' | 'missing';
export interface WaChat { jid: string; name: string; phone: string; isGroup: boolean; unread: number; lastAt: number; lastText: string; lastFromMe: boolean; lastType: WaMsgType }
export type WaMsgType = 'text' | 'image' | 'video' | 'audio' | 'document' | 'sticker' | 'location' | 'contact' | 'other';
export type WaMsgStatus = 'pending' | 'sent' | 'delivered' | 'read' | 'error' | null;
export interface WaMessage {
  id: string; jid: string; fromMe: boolean; at: number; type: WaMsgType; text: string;
  fileName?: string; mimetype?: string; seconds?: number; author?: string; status: WaMsgStatus; hasMedia: boolean;
}

// ---------------------------------------------------------------- utilitários
type Json = Record<string, unknown>;
const isObj = (x: unknown): x is Json => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x: unknown): string => (typeof x === 'string' ? x : typeof x === 'number' ? String(x) : '');
const num = (x: unknown): number => {
  if (typeof x === 'number' && Number.isFinite(x)) return x;
  if (typeof x === 'string' && x.trim() && Number.isFinite(Number(x))) return Number(x);
  if (isObj(x) && typeof x.low === 'number') return (x.low >>> 0) + (typeof x.high === 'number' ? x.high * 2 ** 32 : 0); // Long do protobuf
  return 0;
};
/** Segundos ou milissegundos ou data ISO → milissegundos. */
const toMs = (x: unknown): number => {
  if (typeof x === 'string' && /\d{4}-\d{2}-\d{2}T/.test(x)) { const t = Date.parse(x); return Number.isFinite(t) ? t : 0; }
  const n = num(x);
  return n > 1e12 ? n : n * 1000;
};

export const JID_RE = /^[0-9A-Za-z.:_-]{1,90}@(s\.whatsapp\.net|g\.us|lid|newsletter|c\.us)$/;
const ID_RE = /^[A-Za-z0-9_.:-]{1,100}$/;
export function phoneOf(jid: string): string {
  const m = /^(\d{6,})(?::\d+)?@(s\.whatsapp\.net|c\.us)$/.exec(jid);
  return m ? m[1] : '';
}
/** Número digitado → só dígitos, com 55 quando parece um número brasileiro sem DDI. */
export function normalizeNumber(raw: string): string {
  const d = raw.replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) return '55' + d;
  return d;
}

// ---------------------------------------------------------------- normalização dos dados da Evolution
/** Tira os "envelopes" (efêmera, visualização única, documento com legenda, editada). */
function unwrap(message: unknown): Json {
  let m: unknown = message;
  for (let i = 0; i < 5 && isObj(m); i++) {
    const inner = (m.ephemeralMessage as Json)?.message ?? (m.viewOnceMessage as Json)?.message ?? (m.viewOnceMessageV2 as Json)?.message
      ?? (m.viewOnceMessageV2Extension as Json)?.message ?? (m.documentWithCaptionMessage as Json)?.message;
    if (!isObj(inner)) break;
    m = inner;
  }
  return isObj(m) ? m : {};
}

const SKIP = new Set(['protocolMessage', 'reactionMessage', 'senderKeyDistributionMessage', 'messageContextInfo', 'pollUpdateMessage', 'keepInChatMessage']);

/** Tipo, texto e dados de arquivo de uma mensagem. null = mensagem técnica (não aparece). */
export function contentOf(message: unknown): { type: WaMsgType; text: string; fileName?: string; mimetype?: string; seconds?: number; hasMedia: boolean } | null {
  const m = unwrap(message);
  const keys = Object.keys(m).filter((k) => !SKIP.has(k));
  if (!keys.length) return Object.keys(m).length ? null : { type: 'other', text: '', hasMedia: false };
  if (typeof m.conversation === 'string') return { type: 'text', text: m.conversation, hasMedia: false };
  const ext = m.extendedTextMessage as Json | undefined;
  if (isObj(ext)) return { type: 'text', text: str(ext.text), hasMedia: false };
  const media = (k: string) => (isObj(m[k]) ? (m[k] as Json) : null);
  let x: Json | null;
  if ((x = media('imageMessage'))) return { type: 'image', text: str(x.caption), mimetype: str(x.mimetype) || undefined, hasMedia: true };
  if ((x = media('videoMessage'))) return { type: 'video', text: str(x.caption), mimetype: str(x.mimetype) || undefined, seconds: num(x.seconds) || undefined, hasMedia: true };
  if ((x = media('audioMessage'))) return { type: 'audio', text: '', mimetype: str(x.mimetype) || undefined, seconds: num(x.seconds) || undefined, hasMedia: true };
  if ((x = media('documentMessage'))) return { type: 'document', text: str(x.caption), fileName: str(x.fileName) || str(x.title) || 'documento', mimetype: str(x.mimetype) || undefined, hasMedia: true };
  if ((x = media('stickerMessage'))) return { type: 'sticker', text: '', mimetype: str(x.mimetype) || undefined, hasMedia: true };
  if ((x = media('locationMessage')) || (x = media('liveLocationMessage'))) {
    const lat = num(x.degreesLatitude), lng = num(x.degreesLongitude);
    return { type: 'location', text: str(x.name) || str(x.address) || `${lat.toFixed(5)}, ${lng.toFixed(5)}`, hasMedia: false };
  }
  if ((x = media('contactMessage'))) return { type: 'contact', text: str(x.displayName) || 'Contato', hasMedia: false };
  if ((x = media('contactsArrayMessage'))) return { type: 'contact', text: str(x.displayName) || 'Contatos', hasMedia: false };
  if ((x = media('buttonsResponseMessage'))) return { type: 'text', text: str(x.selectedDisplayText), hasMedia: false };
  if ((x = media('listResponseMessage'))) return { type: 'text', text: str(x.title), hasMedia: false };
  if ((x = media('templateButtonReplyMessage'))) return { type: 'text', text: str(x.selectedDisplayText), hasMedia: false };
  if ((x = media('pollCreationMessage')) || (x = media('pollCreationMessageV3'))) return { type: 'text', text: `📊 ${str(x.name)}`, hasMedia: false };
  return { type: 'other', text: '', hasMedia: false };
}

export function statusOf(x: unknown): WaMsgStatus {
  const s = str(x).toUpperCase();
  if (s === 'ERROR' || s === '0') return 'error';
  if (s === 'PENDING' || s === '1') return 'pending';
  if (s === 'SERVER_ACK' || s === '2') return 'sent';
  if (s === 'DELIVERY_ACK' || s === '3') return 'delivered';
  if (s === 'READ' || s === 'PLAYED' || s === '4' || s === '5') return 'read';
  return null;
}

export function toMessage(r: unknown): WaMessage | null {
  if (!isObj(r)) return null;
  const key = isObj(r.key) ? r.key : {};
  const id = str(key.id) || str(r.keyId);
  const jid = str(key.remoteJid) || str(r.remoteJid);
  if (!id) return null;
  const c = contentOf(r.message);
  if (!c) return null;
  const fromMe = key.fromMe === true || r.fromMe === true;
  const out: WaMessage = { id, jid, fromMe, at: toMs(r.messageTimestamp), status: fromMe ? statusOf(r.status) ?? 'sent' : null, ...c };
  if (jid.endsWith('@g.us') && !fromMe) out.author = str(r.pushName) || phoneOf(str(key.participant)) || undefined;
  return out;
}

export function toChat(c: unknown, names: Map<string, string>): WaChat | null {
  if (!isObj(c)) return null;
  const jid = str(c.remoteJid) || (JID_RE.test(str(c.id)) ? str(c.id) : '');
  if (!JID_RE.test(jid) || jid === 'status@broadcast') return null;
  const isGroup = jid.endsWith('@g.us');
  const last = toMessage(c.lastMessage);
  const lastPush = isObj(c.lastMessage) && !(isObj(c.lastMessage.key) && c.lastMessage.key.fromMe) && !isGroup ? str(c.lastMessage.pushName) : '';
  const phone = phoneOf(jid);
  const name = names.get(jid) || str(c.name) || str(c.subject) || (isGroup ? '' : str(c.pushName)) || lastPush || '';
  return {
    jid, isGroup, phone,
    name: name || (isGroup ? 'Grupo' : phone ? `+${phone}` : 'Contato'),
    unread: Math.max(0, num(c.unreadCount ?? c.unreadMessages)),
    lastAt: last?.at || toMs(c.updatedAt) || 0,
    lastText: last ? last.text : '',
    lastFromMe: !!last?.fromMe,
    lastType: last?.type ?? 'text',
  };
}

/** Aceita lista direta ou { messages: { records } } / { records } (variações entre versões da Evolution). */
export function recordsOf(x: unknown): { records: unknown[]; pages: number } {
  if (Array.isArray(x)) return { records: x, pages: 1 };
  if (isObj(x)) {
    const inner = isObj(x.messages) ? x.messages : x;
    if (Array.isArray(inner.records)) return { records: inner.records, pages: Math.max(1, num(inner.pages)) };
    if (Array.isArray(x.messages)) return { records: x.messages, pages: 1 };
  }
  return { records: [], pages: 1 };
}

function stateOf(x: unknown): WaState {
  const s = str(isObj(x) ? (isObj(x.instance) ? x.instance.state : x.state) : '').toLowerCase();
  return s === 'open' ? 'open' : s === 'connecting' ? 'connecting' : 'close';
}

// ---------------------------------------------------------------- HTTP
export interface WaDeps { env: (k: string) => string | undefined; fetch?: typeof fetch; now?: () => number; random?: () => number }

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const fail = (status: number, code: string, error: string) => json(status, { code, error });

class EvoError extends Error { constructor(public status: number, msg: string) { super(msg); } }

function safeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const MAX_BODY = 12 * 1024 * 1024;
const EVENTS = ['MESSAGES_UPSERT', 'MESSAGES_UPDATE', 'MESSAGES_DELETE', 'SEND_MESSAGE', 'CONNECTION_UPDATE', 'QRCODE_UPDATED', 'CHATS_UPSERT', 'CHATS_UPDATE'];

export async function handleWhatsapp(req: Request, deps: WaDeps): Promise<Response> {
  const f = deps.fetch ?? fetch;
  const env = (k: string) => deps.env(k)?.trim() || '';
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail(405, 'method', 'Use POST.');
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return fail(413, 'too_large', 'Arquivo grande demais (máx. 8 MB).');

  const sbUrl = env('SUPABASE_URL').replace(/\/+$/, '');
  const url = new URL(req.url);
  const hook = url.searchParams.get('hook');
  if (hook !== null) return handleHook(req, hook, deps, f, env, sbUrl);

  // ---- chamada da tela: confere quem é e se está liberado
  const auth = req.headers.get('Authorization') ?? '';
  if (!/^Bearer\s+\S+/.test(auth)) return fail(401, 'auth', 'Entre na Central para usar o WhatsApp.');
  const anon = env('SUPABASE_ANON_KEY');
  const who = await f(`${sbUrl}/auth/v1/user`, { headers: { apikey: anon, Authorization: auth } }).catch(() => null);
  if (!who || !who.ok) return fail(401, 'auth', 'Sessão expirada. Entre de novo.');
  const access = await f(`${sbUrl}/rest/v1/whatsapp_access?select=user_id`, { headers: { apikey: anon, Authorization: auth } }).catch(() => null);
  if (access && (access.status === 404 || access.status === 400)) return fail(503, 'not_configured', 'Falta aplicar a migration 0011_whatsapp.sql no Supabase.');
  if (!access || !access.ok) return fail(502, 'db', 'Não foi possível conferir o acesso ao WhatsApp.');
  const rows = (await access.json().catch(() => [])) as unknown[];
  if (!rows || !rows.length) return fail(403, 'no_access', 'Esta conta não está liberada para o WhatsApp. Rode no SQL Editor: insert into public.whatsapp_access (user_id) select id from auth.users where email = \'<seu e-mail>\';');

  const base = env('EVOLUTION_URL').replace(/\/+$/, '');
  const key = env('EVOLUTION_API_KEY');
  if (!base || !key) return fail(503, 'not_configured', 'O servidor do WhatsApp ainda não foi configurado (EVOLUTION_URL e EVOLUTION_API_KEY nos segredos da função).');
  if (!/^https?:\/\/[^\s/]+/.test(base)) return fail(503, 'not_configured', 'EVOLUTION_URL inválida. Use o endereço do servidor, ex.: https://evolution.seudominio.com');
  const inst = encodeURIComponent(env('EVOLUTION_INSTANCE') || 'central');

  let body: Json;
  try { const b = await req.json(); body = isObj(b) ? b : {}; } catch { return fail(400, 'bad_request', 'Pedido inválido.'); }

  const evo = async (method: 'GET' | 'POST' | 'DELETE', path: string, payload?: unknown, timeout = 20000): Promise<unknown> => {
    let res: Response;
    try {
      res = await f(`${base}${path}`, {
        method, headers: { apikey: key, 'Content-Type': 'application/json' },
        body: payload === undefined ? undefined : JSON.stringify(payload),
        signal: AbortSignal.timeout(timeout),
      });
    } catch { throw new EvoError(502, 'O servidor do WhatsApp não respondeu. Confira se ele está ligado.'); }
    const text = await res.text();
    let data: unknown = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      const msg = isObj(data) ? (isObj(data.response) ? JSON.stringify(data.response.message ?? '') : str(data.message ?? data.error)) : '';
      if (res.status === 401 || res.status === 403) throw new EvoError(502, 'O servidor do WhatsApp recusou a chave (EVOLUTION_API_KEY).');
      throw new EvoError(res.status === 404 ? 404 : res.status === 400 ? 400 : 502, msg || `O servidor do WhatsApp respondeu ${res.status}.`);
    }
    return data;
  };

  const jid = str(body.jid);
  const needJid = () => { if (!JID_RE.test(jid)) throw new EvoError(400, 'Conversa inválida.'); return jid; };

  try {
    switch (str(body.op)) {
      case 'status': {
        let state: WaState;
        try { state = stateOf(await evo('GET', `/instance/connectionState/${inst}`)); }
        catch (e) { if (e instanceof EvoError && e.status === 404) return json(200, { state: 'missing' }); throw e; }
        let number = '', name = '';
        if (state === 'open') {
          const list = await evo('GET', `/instance/fetchInstances?instanceName=${inst}`).catch(() => null);
          const it = Array.isArray(list) ? list[0] : list;
          const i = isObj(it) && isObj(it.instance) ? it.instance : it;
          if (isObj(i)) { number = phoneOf(str(i.ownerJid ?? i.owner)) || str(i.number).replace(/\D/g, ''); name = str(i.profileName); }
        }
        return json(200, { state, number, name });
      }
      case 'connect': {
        let exists = true;
        try { if (stateOf(await evo('GET', `/instance/connectionState/${inst}`)) === 'open') return json(200, { state: 'open' }); }
        catch (e) { if (e instanceof EvoError && e.status === 404) exists = false; else throw e; }
        let created: unknown = null;
        if (!exists) {
          const basic = { instanceName: decodeURIComponent(inst), integration: 'WHATSAPP-BAILEYS', qrcode: true };
          // syncFullHistory: traz as conversas antigas do celular. Versões que não aceitam o campo: cria sem ele.
          created = await evo('POST', '/instance/create', { ...basic, syncFullHistory: true, groupsIgnore: false })
            .catch((e) => { if (e instanceof EvoError && e.status === 400) return evo('POST', '/instance/create', basic); throw e; });
        }
        // Webhook: avisa a Central quando chega mensagem. Se falhar, a tela continua funcionando (atualiza sozinha).
        const secret = env('WA_WEBHOOK_SECRET');
        if (secret && sbUrl) {
          const hookUrl = `${sbUrl}/functions/v1/whatsapp?hook=${encodeURIComponent(secret)}`;
          await evo('POST', `/webhook/set/${inst}`, { webhook: { enabled: true, url: hookUrl, byEvents: false, base64: false, events: EVENTS } })
            .catch(() => evo('POST', `/webhook/set/${inst}`, { webhook: { enabled: true, url: hookUrl, webhookByEvents: false, webhookBase64: false, events: EVENTS } }))
            .catch(() => null);
        }
        const c = await evo('GET', `/instance/connect/${inst}`).catch(() => null);
        const pick = (x: unknown) => (isObj(x) ? (isObj(x.qrcode) ? x.qrcode : x) : {});
        const q = { ...pick(created), ...pick(c) } as Json;
        const qr = str(q.base64);
        if (isObj(c) && stateOf(c) === 'open') return json(200, { state: 'open' });
        return json(200, { state: 'connecting', qr: qr.startsWith('data:image/') ? qr : qr ? `data:image/png;base64,${qr}` : '', pairingCode: str(q.pairingCode) });
      }
      case 'logout': {
        await evo('DELETE', `/instance/logout/${inst}`).catch((e) => { if (!(e instanceof EvoError && e.status === 404)) throw e; });
        return json(200, { state: 'close' });
      }
      case 'chats': {
        const [chats, groups, contacts] = await Promise.allSettled([
          evo('POST', `/chat/findChats/${inst}`, {}),
          evo('GET', `/group/fetchAllGroups/${inst}?getParticipants=false`, undefined, 12000),
          evo('POST', `/chat/findContacts/${inst}`, {}, 12000),
        ]);
        if (chats.status === 'rejected') throw chats.reason;
        const names = new Map<string, string>();
        if (contacts.status === 'fulfilled' && Array.isArray(contacts.value))
          for (const c of contacts.value) if (isObj(c)) { const j = str(c.remoteJid) || str(c.id); const n = str(c.pushName) || str(c.name); if (j && n) names.set(j, n); }
        if (groups.status === 'fulfilled' && Array.isArray(groups.value))
          for (const g of groups.value) if (isObj(g) && str(g.id) && str(g.subject)) names.set(str(g.id), str(g.subject));
        const list = Array.isArray(chats.value) ? chats.value : [];
        const seen = new Set<string>();
        const out = list.map((c) => toChat(c, names)).filter((c): c is WaChat => !!c && !seen.has(c.jid) && !!seen.add(c.jid));
        out.sort((a, b) => b.lastAt - a.lastAt);
        return json(200, { chats: out.slice(0, 400) });
      }
      case 'messages': {
        const page = Math.min(200, Math.max(1, Math.floor(num(body.page)) || 1));
        const data = await evo('POST', `/chat/findMessages/${inst}`, { where: { key: { remoteJid: needJid() } }, page, offset: 40 });
        const { records, pages } = recordsOf(data);
        const items = records.map(toMessage).filter((m): m is WaMessage => !!m);
        items.sort((a, b) => a.at - b.at);
        return json(200, { messages: items, page, pages });
      }
      case 'media': {
        const id = str(body.id);
        if (!ID_RE.test(id)) throw new EvoError(400, 'Mensagem inválida.');
        const d = await evo('POST', `/chat/getBase64FromMediaMessage/${inst}`, { message: { key: { id, remoteJid: needJid(), fromMe: body.fromMe === true } }, convertToMp4: false }, 30000);
        const b64 = isObj(d) ? str(d.base64) : '';
        if (!b64) throw new EvoError(404, 'Este arquivo não está mais disponível.');
        return json(200, { base64: b64.replace(/^data:[^,]*,/, ''), mimetype: isObj(d) ? str(d.mimetype) : '', fileName: isObj(d) ? str(d.fileName) : '' });
      }
      case 'send': {
        const text = str(body.text);
        if (!text.trim() || text.length > 4096) throw new EvoError(400, 'Mensagem vazia ou longa demais.');
        const d = await evo('POST', `/message/sendText/${inst}`, { number: needJid(), text });
        return json(200, { message: toMessage(d) });
      }
      case 'send_media': {
        const b64 = str(body.base64).replace(/^data:[^,]*,/, '');
        const mimetype = str(body.mimetype) || 'application/octet-stream';
        const fileName = str(body.fileName).slice(0, 120) || 'arquivo';
        if (!b64 || !/^[A-Za-z0-9+/=]+$/.test(b64.slice(0, 200))) throw new EvoError(400, 'Arquivo inválido.');
        if (b64.length * 0.75 > 8 * 1024 * 1024) throw new EvoError(413, 'Arquivo grande demais (máx. 8 MB).');
        const mediatype = mimetype.startsWith('image/') ? 'image' : mimetype.startsWith('video/') ? 'video' : mimetype.startsWith('audio/') ? 'audio' : 'document';
        const d = mediatype === 'audio'
          ? await evo('POST', `/message/sendWhatsAppAudio/${inst}`, { number: needJid(), audio: b64 }, 60000)
          : await evo('POST', `/message/sendMedia/${inst}`, { number: needJid(), mediatype, mimetype, caption: str(body.caption).slice(0, 1024), media: b64, fileName }, 60000);
        return json(200, { message: toMessage(d) });
      }
      case 'read': {
        const ids = (Array.isArray(body.ids) ? body.ids : []).map(str).filter((i) => ID_RE.test(i)).slice(-50);
        if (ids.length) await evo('POST', `/chat/markMessageAsRead/${inst}`, { readMessages: ids.map((id) => ({ remoteJid: needJid(), fromMe: false, id })) }).catch(() => null);
        return json(200, { ok: true });
      }
      case 'check': {
        const n = normalizeNumber(str(body.number));
        if (n.length < 8 || n.length > 15) throw new EvoError(400, 'Número inválido. Use DDD + número, ex.: 81 99999-0000.');
        const d = await evo('POST', `/chat/whatsappNumbers/${inst}`, { numbers: [n] });
        const r = Array.isArray(d) ? d[0] : null;
        const found = isObj(r) && r.exists === true && JID_RE.test(str(r.jid));
        return json(200, found ? { exists: true, jid: str((r as Json).jid), name: str((r as Json).name) } : { exists: false, number: n });
      }
      default:
        return fail(400, 'bad_request', 'Operação desconhecida.');
    }
  } catch (e) {
    if (e instanceof EvoError) return fail(e.status === 404 ? 404 : e.status, e.status === 404 ? 'not_found' : e.status === 400 || e.status === 413 ? 'bad_request' : 'unreachable', e.message);
    return fail(500, 'internal', 'Erro inesperado no servidor do WhatsApp.');
  }
}

/** Webhook da Evolution: grava só "chegou algo na conversa X" para cada usuário liberado. */
async function handleHook(req: Request, hook: string, deps: WaDeps, f: typeof fetch, env: (k: string) => string, sbUrl: string): Promise<Response> {
  const secret = env('WA_WEBHOOK_SECRET');
  if (!secret || !safeEqual(hook, secret)) return fail(401, 'auth', 'Não autorizado.');
  const service = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!service || !sbUrl) return json(200, { ok: false });
  let p: Json;
  try { const b = await req.json(); p = isObj(b) ? b : {}; } catch { return json(200, { ok: false }); }
  const ev = str(p.event).toLowerCase().replace(/_/g, '.');
  const kind = ev === 'messages.upsert' || ev === 'send.message' ? 'message'
    : ev === 'messages.update' || ev === 'messages.delete' ? 'update'
    : ev === 'connection.update' ? 'connection' : ev === 'qrcode.updated' ? 'qr'
    : ev.startsWith('chats.') ? 'chat' : '';
  if (!kind) return json(200, { ok: true, ignored: true });
  const items = Array.isArray(p.data) ? p.data : [p.data];
  const jids = new Set<string>();
  for (const d of items.slice(0, 50)) {
    if (!isObj(d)) continue;
    const j = str(isObj(d.key) ? d.key.remoteJid : '') || str(d.remoteJid) || str(d.id);
    if (JID_RE.test(j) && j !== 'status@broadcast') jids.add(j);
  }
  if (!jids.size && (kind === 'message' || kind === 'update' || kind === 'chat')) return json(200, { ok: true, ignored: true });
  const h = { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' };
  const users = await f(`${sbUrl}/rest/v1/whatsapp_access?select=user_id`, { headers: h }).then((r) => (r.ok ? r.json() : [])).catch(() => []) as unknown[];
  const rows: Json[] = [];
  for (const u of users) if (isObj(u) && str(u.user_id)) for (const j of jids.size ? jids : new Set([''])) rows.push({ user_id: str(u.user_id), chat_jid: j, kind });
  if (rows.length) await f(`${sbUrl}/rest/v1/wa_signals`, { method: 'POST', headers: { ...h, Prefer: 'return=minimal' }, body: JSON.stringify(rows) }).catch(() => null);
  // Faxina de vez em quando: sinais com mais de 1 dia não servem para nada.
  if ((deps.random ?? Math.random)() < 0.02) {
    const old = new Date((deps.now ?? Date.now)() - 86400000).toISOString();
    await f(`${sbUrl}/rest/v1/wa_signals?created_at=lt.${encodeURIComponent(old)}`, { method: 'DELETE', headers: { ...h, Prefer: 'return=minimal' } }).catch(() => null);
  }
  return json(200, { ok: true, signals: rows.length });
}

// ---------------------------------------------------------------- Deno
declare const Deno: { serve: (h: (req: Request) => Response | Promise<Response>) => unknown; env: { get: (k: string) => string | undefined } } | undefined;
if (typeof Deno !== 'undefined' && Deno?.serve) Deno.serve((req) => handleWhatsapp(req, { env: (k) => Deno!.env.get(k) }));
