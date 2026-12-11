import { describe, expect, it } from 'vitest';
import { contentOf, handleWhatsapp, normalizeNumber, recordsOf, toChat, toMessage } from '../../../supabase/functions/whatsapp/index';

const ENV: Record<string, string> = {
  SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service',
  EVOLUTION_URL: 'https://evo.example.com/', EVOLUTION_API_KEY: 'evo-key', WA_WEBHOOK_SECRET: 's3cret-hook',
};
type Json = Record<string, unknown>;
type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };

/** fetch falso: Supabase (auth + acesso) e Evolution, com respostas configuráveis por rota. */
function fakeFetch(routes: Record<string, (c: Call) => { status?: number; body: unknown }>, opts: { access?: unknown[]; user?: boolean } = {}) {
  const calls: Call[] = [];
  const f = (async (input: string, init: RequestInit = {}) => {
    const c: Call = { url: String(input), method: init.method ?? 'GET', headers: Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>)), body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(c);
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
    if (c.url.endsWith('/auth/v1/user')) return opts.user === false ? reply(401, {}) : reply(200, { id: 'u1' });
    if (c.url.includes('/rest/v1/whatsapp_access')) return reply(200, opts.access ?? [{ user_id: 'u1' }]);
    if (c.url.includes('/rest/v1/wa_signals')) return reply(201, null);
    const path = c.url.replace('https://evo.example.com', '').split('?')[0];
    const key = `${c.method} ${path}`;
    const h = routes[key];
    if (!h) return reply(404, { status: 404, message: 'not found' });
    const r = h(c);
    return reply(r.status ?? 200, r.body);
  }) as unknown as typeof fetch;
  return { f, calls };
}

const call = (f: typeof fetch, body: unknown, { auth = 'Bearer jwt', query = '', env = ENV } = {}) =>
  handleWhatsapp(new Request(`https://proj.supabase.co/functions/v1/whatsapp${query}`, { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), { env: (k) => env[k], fetch: f, random: () => 1 });

describe('normalização da Evolution', () => {
  it('texto, mídia, envelopes e mensagens técnicas', () => {
    expect(contentOf({ conversation: 'oi' })).toEqual({ type: 'text', text: 'oi', hasMedia: false });
    expect(contentOf({ extendedTextMessage: { text: 'link' } })?.text).toBe('link');
    expect(contentOf({ ephemeralMessage: { message: { imageMessage: { caption: 'foto', mimetype: 'image/jpeg' } } } })).toMatchObject({ type: 'image', text: 'foto', hasMedia: true });
    expect(contentOf({ documentWithCaptionMessage: { message: { documentMessage: { fileName: 'proposta.pdf', mimetype: 'application/pdf' } } } })).toMatchObject({ type: 'document', fileName: 'proposta.pdf' });
    expect(contentOf({ audioMessage: { seconds: 12, mimetype: 'audio/ogg' } })).toMatchObject({ type: 'audio', seconds: 12 });
    expect(contentOf({ protocolMessage: { type: 0 } })).toBeNull();
    expect(contentOf({ reactionMessage: { text: '👍' }, messageContextInfo: {} })).toBeNull();
  });
  it('mensagem: horário em segundos/Long, status e autor no grupo', () => {
    const m = toMessage({ key: { id: 'A1', remoteJid: '5581999990000@s.whatsapp.net', fromMe: true }, message: { conversation: 'oi' }, messageTimestamp: 1765400000, status: 'DELIVERY_ACK' });
    expect(m).toMatchObject({ id: 'A1', fromMe: true, at: 1765400000000, status: 'delivered' });
    const g = toMessage({ key: { id: 'B', remoteJid: '1203@g.us', fromMe: false, participant: '5581988887777@s.whatsapp.net' }, message: { conversation: 'x' }, messageTimestamp: { low: 1765400000, high: 0 } });
    expect(g).toMatchObject({ author: '5581988887777', at: 1765400000000, status: null });
  });
  it('conversa: nome por contato/grupo, ignora status@broadcast e id interno', () => {
    const names = new Map([['1203@g.us', 'Equipe CPPEM']]);
    expect(toChat({ id: 'clx123', remoteJid: '5581999990000@s.whatsapp.net', pushName: 'Ana', unreadCount: 2, lastMessage: { key: { id: 'z', fromMe: false }, message: { conversation: 'Bom dia' }, messageTimestamp: 1765400000 } }, names))
      .toMatchObject({ jid: '5581999990000@s.whatsapp.net', name: 'Ana', phone: '5581999990000', unread: 2, lastText: 'Bom dia', lastAt: 1765400000000 });
    expect(toChat({ remoteJid: '1203@g.us', updatedAt: '2026-12-10T12:00:00.000Z' }, names)).toMatchObject({ name: 'Equipe CPPEM', isGroup: true, lastAt: Date.parse('2026-12-10T12:00:00.000Z') });
    expect(toChat({ remoteJid: 'status@broadcast' }, names)).toBeNull();
    expect(toChat({ id: 'clx-sem-jid' }, names)).toBeNull();
    expect(toChat({ remoteJid: '5581911112222@s.whatsapp.net' }, new Map())?.name).toBe('+5581911112222');
  });
  it('lista de mensagens em formatos diferentes e número digitado', () => {
    expect(recordsOf({ messages: { total: 3, pages: 2, records: [1, 2] } })).toEqual({ records: [1, 2], pages: 2 });
    expect(recordsOf([1])).toEqual({ records: [1], pages: 1 });
    expect(normalizeNumber('(81) 99999-0000')).toBe('5581999990000');
    expect(normalizeNumber('+55 81 99999-0000')).toBe('5581999990000');
  });
});

describe('função whatsapp', () => {
  it('sem login ou sem liberação: recusa e não fala com a Evolution', async () => {
    const a = fakeFetch({});
    expect((await call(a.f, { op: 'status' }, { auth: '' })).status).toBe(401);
    const b = fakeFetch({}, { user: false });
    expect((await call(b.f, { op: 'status' })).status).toBe(401);
    const c = fakeFetch({}, { access: [] });
    const r = await call(c.f, { op: 'status' });
    expect(r.status).toBe(403);
    expect((await r.json()).code).toBe('no_access');
    for (const x of [a, b, c]) expect(x.calls.some((k) => k.url.includes('evo.example.com'))).toBe(false);
  });
  it('sem servidor configurado: avisa', async () => {
    const { f } = fakeFetch({});
    const r = await call(f, { op: 'status' }, { env: { ...ENV, EVOLUTION_URL: '' } });
    expect(r.status).toBe(503);
    expect((await r.json()).code).toBe('not_configured');
  });
  it('status: instância inexistente, conectada com número; chave da Evolution só no servidor', async () => {
    expect(await (await call(fakeFetch({}).f, { op: 'status' })).json()).toEqual({ state: 'missing' });
    const { f, calls } = fakeFetch({
      'GET /instance/connectionState/central': () => ({ body: { instance: { instanceName: 'central', state: 'open' } } }),
      'GET /instance/fetchInstances': () => ({ body: [{ name: 'central', ownerJid: '5581999990000@s.whatsapp.net', profileName: 'Comercial' }] }),
    });
    expect(await (await call(f, { op: 'status' })).json()).toEqual({ state: 'open', number: '5581999990000', name: 'Comercial' });
    expect(calls.filter((c) => c.url.includes('evo.example.com')).every((c) => c.headers.apikey === 'evo-key')).toBe(true);
  });
  it('connect: cria a instância, registra o webhook e devolve o QR', async () => {
    const { f, calls } = fakeFetch({
      'POST /instance/create': () => ({ body: { instance: { instanceName: 'central' }, qrcode: { base64: 'data:image/png;base64,AAA', pairingCode: 'X' } } }),
      'POST /webhook/set/central': () => ({ body: {} }),
      'GET /instance/connect/central': () => ({ body: { base64: 'data:image/png;base64,BBB', code: '2@...' } }),
    });
    const r = await (await call(f, { op: 'connect' })).json();
    expect(r).toMatchObject({ state: 'connecting', qr: 'data:image/png;base64,BBB' });
    const hook = calls.find((c) => c.url.endsWith('/webhook/set/central'))!.body as { webhook: { url: string; events: string[] } };
    expect(hook.webhook.url).toBe('https://proj.supabase.co/functions/v1/whatsapp?hook=s3cret-hook');
    expect(hook.webhook.events).toContain('MESSAGES_UPSERT');
  });
  it('connect: versão que não aceita syncFullHistory → cria de novo sem o campo', async () => {
    const bodies: unknown[] = [];
    const { f } = fakeFetch({
      'POST /instance/create': (c) => { bodies.push(c.body); return (c.body as Json).syncFullHistory ? { status: 400, body: { message: 'invalid' } } : { body: { qrcode: { base64: 'QQQ' } } }; },
      'GET /instance/connect/central': () => ({ status: 500, body: {} }),
    });
    expect(await (await call(f, { op: 'connect' })).json()).toMatchObject({ state: 'connecting', qr: 'data:image/png;base64,QQQ' });
    expect(bodies).toHaveLength(2);
  });
  it('chats: junta nomes de grupos e contatos, ordena pela última mensagem', async () => {
    const { f } = fakeFetch({
      'POST /chat/findChats/central': () => ({ body: [
        { remoteJid: '5581911112222@s.whatsapp.net', updatedAt: '2025-12-01T10:00:00Z' },
        { remoteJid: '1203@g.us', lastMessage: { key: { id: 'g', fromMe: true }, message: { conversation: 'Reunião 15h' }, messageTimestamp: 1765400000 } },
        { remoteJid: 'status@broadcast' },
      ] }),
      'GET /group/fetchAllGroups/central': () => ({ body: [{ id: '1203@g.us', subject: 'Equipe' }] }),
      'POST /chat/findContacts/central': () => ({ body: [{ remoteJid: '5581911112222@s.whatsapp.net', pushName: 'Bruno' }] }),
    });
    const { chats } = await (await call(f, { op: 'chats' })).json();
    expect(chats.map((c: { name: string }) => c.name)).toEqual(['Equipe', 'Bruno']);
    expect(chats[0]).toMatchObject({ lastText: 'Reunião 15h', lastFromMe: true });
  });
  it('messages, send e check: validam a conversa e normalizam', async () => {
    const jid = '5581999990000@s.whatsapp.net';
    const { f, calls } = fakeFetch({
      'POST /chat/findMessages/central': () => ({ body: { messages: { pages: 3, records: [
        { key: { id: '2', remoteJid: jid, fromMe: true }, message: { conversation: 'segunda' }, messageTimestamp: 20, status: 'READ' },
        { key: { id: '1', remoteJid: jid, fromMe: false }, message: { conversation: 'primeira' }, messageTimestamp: 10 },
        { key: { id: '3', remoteJid: jid }, message: { protocolMessage: {} }, messageTimestamp: 30 },
      ] } } }),
      'POST /message/sendText/central': (c) => ({ body: { key: { id: 'N', remoteJid: jid, fromMe: true }, message: { conversation: (c.body as { text: string }).text }, messageTimestamp: 40, status: 'PENDING' } }),
      'POST /chat/whatsappNumbers/central': () => ({ body: [{ exists: true, jid, number: '5581999990000' }] }),
    });
    expect((await call(f, { op: 'messages', jid: 'x; drop' })).status).toBe(400);
    const m = await (await call(f, { op: 'messages', jid, page: 1 })).json();
    expect(m.pages).toBe(3);
    expect(m.messages.map((x: { text: string }) => x.text)).toEqual(['primeira', 'segunda']);
    expect(calls.find((c) => c.url.includes('findMessages'))!.body).toEqual({ where: { key: { remoteJid: jid } }, page: 1, offset: 40 });
    const s = await (await call(f, { op: 'send', jid, text: 'Olá!' })).json();
    expect(s.message).toMatchObject({ id: 'N', text: 'Olá!', fromMe: true, status: 'pending' });
    expect((await call(f, { op: 'send', jid, text: '   ' })).status).toBe(400);
    expect(await (await call(f, { op: 'check', number: '81 99999-0000' })).json()).toMatchObject({ exists: true, jid });
    expect(calls.find((c) => c.url.includes('whatsappNumbers'))!.body).toEqual({ numbers: ['5581999990000'] });
  });
  it('Evolution fora do ar ou recusando a chave: erro claro', async () => {
    const down = (async (u: string) => { if (String(u).includes('evo.example.com')) throw new TypeError('fetch failed'); return new Response(JSON.stringify(String(u).includes('whatsapp_access') ? [{ user_id: 'u1' }] : { id: 'u1' })); }) as unknown as typeof fetch;
    const r = await call(down, { op: 'chats' });
    expect(r.status).toBe(502);
    expect((await r.json()).error).toMatch(/não respondeu/);
    const { f } = fakeFetch({ 'POST /chat/findChats/central': () => ({ status: 401, body: { message: 'Unauthorized' } }) });
    expect((await (await call(f, { op: 'chats' })).json()).error).toMatch(/recusou a chave/);
  });
});

describe('webhook', () => {
  const hook = (f: typeof fetch, body: unknown, secret = 's3cret-hook') =>
    handleWhatsapp(new Request(`https://proj.supabase.co/functions/v1/whatsapp?hook=${secret}`, { method: 'POST', body: JSON.stringify(body) }), { env: (k) => ENV[k], fetch: f, random: () => 1 });
  it('segredo errado: recusa sem gravar', async () => {
    const { f, calls } = fakeFetch({});
    expect((await hook(f, { event: 'messages.upsert' }, 'errado')).status).toBe(401);
    expect(calls).toHaveLength(0);
  });
  it('mensagem nova: grava só conversa e tipo (sem texto), com a chave de serviço', async () => {
    const { f, calls } = fakeFetch({}, { access: [{ user_id: 'u1' }] });
    const r = await hook(f, { event: 'messages.upsert', instance: 'central', apikey: 'x', data: { key: { remoteJid: '5581999990000@s.whatsapp.net', id: 'A' }, message: { conversation: 'segredo comercial' } } });
    expect(await r.json()).toMatchObject({ ok: true, signals: 1 });
    const ins = calls.find((c) => c.url.endsWith('/rest/v1/wa_signals'))!;
    expect(ins.headers.Authorization).toBe('Bearer service');
    expect(ins.body).toEqual([{ user_id: 'u1', chat_jid: '5581999990000@s.whatsapp.net', kind: 'message' }]);
    expect(JSON.stringify(ins.body)).not.toContain('segredo');
  });
  it('evento desconhecido é ignorado', async () => {
    const { f, calls } = fakeFetch({});
    expect(await (await hook(f, { event: 'presence.update', data: {} })).json()).toMatchObject({ ignored: true });
    expect(calls).toHaveLength(0);
  });
});
