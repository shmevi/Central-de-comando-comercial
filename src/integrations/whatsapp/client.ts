/**
 * WhatsApp na Central — o que a tela usa. Duas implementações:
 * - remota (modo Supabase): chama a Edge Function `whatsapp` com a sessão do usuário; a chave do servidor da
 *   Evolution API fica só lá. Atualiza na hora ouvindo a tabela wa_signals (Realtime) e, por garantia, de tempos em tempos.
 * - demonstração (modo local): conversas fictícias, nada sai do navegador.
 */
import type { WaChat, WaMessage, WaState } from '../../../supabase/functions/whatsapp/index';

export type { WaChat, WaMessage, WaMsgStatus, WaMsgType, WaState } from '../../../supabase/functions/whatsapp/index';
export interface WaStatus { state: WaState; number?: string; name?: string }
export interface WaConnect { state: WaState; qr?: string; pairingCode?: string }
export interface WaPage { messages: WaMessage[]; page: number; pages: number }
export interface WaMedia { url: string; mimetype: string; fileName: string }
export interface WaFile { base64: string; mimetype: string; fileName: string; caption?: string }
export type WaSignal = { jid: string; kind: string };

/** code: auth | no_access | not_configured | not_deployed | unreachable | not_found | bad_request | offline | internal */
export class WaError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

export interface WaClient {
  demo: boolean;
  status(): Promise<WaStatus>;
  connect(): Promise<WaConnect>;
  logout(): Promise<void>;
  chats(): Promise<WaChat[]>;
  messages(jid: string, page?: number): Promise<WaPage>;
  media(m: WaMessage): Promise<WaMedia>;
  send(jid: string, text: string): Promise<WaMessage | null>;
  sendMedia(jid: string, file: WaFile): Promise<WaMessage | null>;
  read(jid: string, ids: string[]): Promise<void>;
  check(number: string): Promise<{ exists: boolean; jid?: string; name?: string; number?: string }>;
  /** Avisos de "chegou algo". Devolve a função que para de ouvir. */
  subscribe(on: (s: WaSignal) => void): () => void;
}

// ---------------------------------------------------------------- remota
export type InvokeFn = (name: string, opts: { body: Record<string, unknown> }) => Promise<{ data: unknown; error: unknown }>;
export type SubscribeFn = (on: (s: WaSignal) => void) => () => void;

async function toWaError(error: unknown): Promise<WaError> {
  const ctx = (error as { context?: unknown })?.context;
  if (ctx instanceof Response) {
    let j: { code?: string; error?: string; message?: string } | null = null;
    try { j = await ctx.clone().json(); } catch { /* sem JSON */ }
    if (j && typeof j.error === 'string') return new WaError(j.code ?? 'internal', j.error);
    if (ctx.status === 404) return new WaError('not_deployed', 'A função "whatsapp" ainda não foi publicada no Supabase.');
    if (ctx.status === 401) return new WaError('auth', 'Sessão expirada. Entre de novo.');
    return new WaError('internal', `O WhatsApp respondeu com erro (${ctx.status}).`);
  }
  const msg = (error as Error)?.message ?? '';
  if (/Failed to send|fetch|network/i.test(msg)) return new WaError('offline', 'Sem conexão com o servidor. Verifique a internet.');
  return new WaError('internal', msg || 'Falha no WhatsApp.');
}

export function createRemoteWhatsapp(invoke: InvokeFn, subscribe: SubscribeFn): WaClient {
  const call = async <T,>(body: Record<string, unknown>): Promise<T> => {
    const { data, error } = await invoke('whatsapp', { body });
    if (error) throw await toWaError(error);
    return data as T;
  };
  return {
    demo: false,
    status: () => call<WaStatus>({ op: 'status' }),
    connect: () => call<WaConnect>({ op: 'connect' }),
    logout: async () => { await call({ op: 'logout' }); },
    chats: async () => (await call<{ chats: WaChat[] }>({ op: 'chats' })).chats ?? [],
    messages: (jid, page = 1) => call<WaPage>({ op: 'messages', jid, page }),
    media: async (m) => {
      const d = await call<{ base64: string; mimetype: string; fileName: string }>({ op: 'media', jid: m.jid, id: m.id, fromMe: m.fromMe });
      const mimetype = (d.mimetype || m.mimetype || 'application/octet-stream').split(';')[0];
      return { url: `data:${mimetype};base64,${d.base64}`, mimetype, fileName: d.fileName || m.fileName || 'arquivo' };
    },
    send: async (jid, text) => (await call<{ message: WaMessage | null }>({ op: 'send', jid, text })).message,
    sendMedia: async (jid, f) => (await call<{ message: WaMessage | null }>({ op: 'send_media', jid, ...f })).message,
    read: async (jid, ids) => { if (ids.length) await call({ op: 'read', jid, ids }); },
    check: (number) => call({ op: 'check', number }),
    subscribe,
  };
}

// ---------------------------------------------------------------- demonstração
const MIN = 60_000;
/** Imagem de exemplo (SVG) para a conversa de demonstração. */
const DEMO_IMG = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2a2418"/><stop offset="1" stop-color="#8a6a2c"/></linearGradient></defs><rect width="480" height="300" fill="url(#g)"/><text x="240" y="160" font-family="sans-serif" font-size="28" fill="#f3e2b3" text-anchor="middle">Turma de março</text></svg>');

export function createDemoWhatsapp(now: () => number = Date.now): WaClient {
  const t0 = now();
  const at = (m: number) => t0 - m * MIN;
  const j = (n: string) => `55819${n}@s.whatsapp.net`;
  type Seed = [string, string, boolean, number, Partial<WaMessage>?];
  const conv: { chat: Omit<WaChat, 'lastAt' | 'lastText' | 'lastFromMe' | 'lastType'>; msgs: WaMessage[] }[] = [];
  const add = (jid: string, name: string, unread: number, seeds: Seed[], isGroup = false) => {
    const msgs = seeds.map(([id, text, fromMe, mins, extra], i): WaMessage => ({
      id: `${id}`, jid, fromMe, at: at(mins), type: 'text', text, status: fromMe ? (i === seeds.length - 1 ? 'delivered' : 'read') : null, hasMedia: false, ...extra,
    }));
    conv.push({ chat: { jid, name, phone: isGroup ? '' : jid.split('@')[0], isGroup, unread }, msgs });
  };
  add(j('91234001'), 'Marina Lopes', 2, [
    ['m1', 'Oi! Vi o anúncio da pós em Gestão Escolar. Ainda tem vaga?', false, 64],
    ['m2', 'Oi, Marina! Tem sim, a turma começa em março. Posso te mandar a grade?', true, 60],
    ['m3', 'Pode sim 🙏', false, 58],
    ['m4', 'Grade da pós em Gestão Escolar', true, 55, { type: 'document', fileName: 'grade-gestao-escolar.pdf', mimetype: 'application/pdf', hasMedia: true, text: '' }],
    ['m5', 'Recebi! Qual o valor da mensalidade?', false, 12],
    ['m6', 'E tem desconto pra pagamento à vista?', false, 11],
  ]);
  add('120363000000000001@g.us', 'Equipe Comercial', 0, [
    ['g1', 'Bom dia, time! Meta da semana: 40 matrículas.', true, 180],
    ['g2', 'Bora! Já tenho 6 fechadas', false, 170, { author: 'Rafael' }],
    ['g3', 'Foto da turma de março', false, 95, { type: 'image', mimetype: 'image/svg+xml', hasMedia: true, text: 'Turma lotada 🎉', author: 'Julia' }],
  ], true);
  add(j('98765002'), 'Carlos Henrique', 0, [
    ['c1', 'Boa tarde, consegue me ligar amanhã cedo?', false, 60 * 26],
    ['c2', 'Consigo sim, às 9h fica bom?', true, 60 * 26 - 4],
    ['c3', 'Fechado, obrigado!', false, 60 * 26 - 6],
  ]);
  add(j('99887003'), 'Patrícia Souza', 0, [
    ['p1', 'Áudio', false, 60 * 50, { type: 'audio', seconds: 18, hasMedia: true, mimetype: 'audio/ogg', text: '' }],
    ['p2', 'Vou ver com meu marido e te retorno.', false, 60 * 50 - 1],
  ]);
  add(j('97766004'), 'Lead · Site UNICIVE', 1, [
    ['l1', 'Quero saber mais sobre o curso de Enfermagem.', false, 60 * 75],
  ]);

  let seq = 0;
  const signals = new Set<(s: WaSignal) => void>();
  const find = (jid: string) => conv.find((c) => c.chat.jid === jid);
  const summary = (c: (typeof conv)[number]): WaChat => {
    const last = c.msgs[c.msgs.length - 1];
    return { ...c.chat, lastAt: last?.at ?? 0, lastText: last?.text ?? '', lastFromMe: !!last?.fromMe, lastType: last?.type ?? 'text' };
  };
  const push = (jid: string, m: Omit<WaMessage, 'id' | 'jid' | 'at' | 'status'>) => {
    let c = find(jid);
    if (!c) { c = { chat: { jid, name: `+${jid.split('@')[0]}`, phone: jid.split('@')[0], isGroup: false, unread: 0 }, msgs: [] }; conv.push(c); }
    const msg: WaMessage = { ...m, id: `demo-${++seq}`, jid, at: Math.max(now(), (c.msgs[c.msgs.length - 1]?.at ?? 0) + 1), status: 'sent' };
    c.msgs.push(msg);
    setTimeout(() => { msg.status = 'delivered'; signals.forEach((s) => s({ jid, kind: 'update' })); }, 1200);
    return { ...msg };
  };
  return {
    demo: true,
    status: async () => ({ state: 'open', number: '5581900000000', name: 'Demonstração' }),
    connect: async () => ({ state: 'open' }),
    logout: async () => {},
    chats: async () => conv.map(summary).sort((a, b) => b.lastAt - a.lastAt),
    messages: async (jid) => ({ messages: (find(jid)?.msgs ?? []).map((m) => ({ ...m })), page: 1, pages: 1 }),
    media: async (m) => {
      if (m.type === 'image') return { url: DEMO_IMG, mimetype: 'image/svg+xml', fileName: 'turma.svg' };
      throw new WaError('not_found', 'Na demonstração não há arquivo de verdade para abrir.');
    },
    send: async (jid, text) => push(jid, { fromMe: true, type: 'text', text, hasMedia: false }),
    sendMedia: async (jid, f) => push(jid, {
      fromMe: true, text: f.caption ?? '', hasMedia: true, mimetype: f.mimetype, fileName: f.fileName,
      type: f.mimetype.startsWith('image/') ? 'image' : f.mimetype.startsWith('video/') ? 'video' : f.mimetype.startsWith('audio/') ? 'audio' : 'document',
    }),
    read: async (jid) => { const c = find(jid); if (c) c.chat.unread = 0; },
    check: async (number) => {
      const d = number.replace(/\D/g, '');
      const n = d.length === 10 || d.length === 11 ? '55' + d : d;
      if (n.length < 12 || n.length > 13) throw new WaError('bad_request', 'Número inválido. Use DDD + número, ex.: 81 99999-0000.');
      return { exists: true, jid: `${n}@s.whatsapp.net` };
    },
    subscribe: (on) => { signals.add(on); return () => { signals.delete(on); }; },
  };
}
