import { beforeEach, describe, expect, it } from 'vitest';
import { googleId, handleGoogle, open, recife, SCOPE, seal, toDays, toGoogleBody, WRITE_LIMIT } from '../../../supabase/functions/google-calendar/index';

const ENV: Record<string, string> = {
  SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'csecret', APP_URL: 'https://app.example.com/',
};
type Row = Record<string, any>;
const NOW = Date.parse('2026-12-28T15:00:00Z');
const UID: Record<string, string> = { 'Bearer a.a.a': 'user-a', 'Bearer b.b.b': 'user-b' };

/** Supabase (auth + PostgREST) e Google simulados, em memória. */
function world() {
  const t: Record<string, Row[]> = { google_connections: [], google_oauth_states: [], google_event_links: [], agenda_events: [], meetings: [] };
  const cal = new Map<string, Row>();
  const flags = { listFails: false, refreshFails: false, scope: SCOPE, revoked: [] as string[], now: NOW };
  const reply = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status });
  const match = (row: Row, q: URLSearchParams) => [...q].every(([k, v]) => {
    if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(k)) return true;
    const [op, ...rest] = v.split('.'); const val = rest.join('.');
    if (op === 'eq') return String(row[k]) === val;
    if (op === 'gte') return String(row[k]) >= val;
    if (op === 'gt') return String(row[k]) > val;
    if (op === 'lt') return String(row[k]) < val;
    if (op === 'in') return val.slice(1, -1).split(',').includes(String(row[k]));
    throw new Error('filtro ' + v);
  });
  const f = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(String(input)); const method = init.method ?? 'GET';
    const headers = (init.headers ?? {}) as Record<string, string>;
    if (url.pathname === '/auth/v1/user') { const id = UID[headers.Authorization]; return id ? reply(200, { id }) : reply(401, {}); }
    if (url.pathname.startsWith('/rest/v1/')) {
      const name = url.pathname.slice(9); const own = name === 'agenda_events' || name === 'meetings';
      const rows = t[name];
      if (!own && headers.apikey !== 'service-key') return reply(403, {});
      if (own && flags.listFails) return reply(500, {});
      // RLS: nas tabelas da Central só aparecem as linhas do dono do JWT
      const visible = (r: Row) => (!own || r.user_id === UID[headers.Authorization]) && match(r, url.searchParams);
      if (method === 'GET') { const off = Number(url.searchParams.get('offset') ?? 0), lim = Number(url.searchParams.get('limit') ?? 5000); return reply(200, rows.filter(visible).slice(off, off + lim)); }
      if (method === 'PATCH') { rows.filter(visible).forEach((r) => Object.assign(r, JSON.parse(String(init.body)))); return reply(204, null); }
      if (method === 'DELETE') { const gone = rows.filter(visible); t[name] = rows.filter((r) => !gone.includes(r)); return headers.Prefer === 'return=representation' ? reply(200, gone) : reply(204, null); }
      const row = JSON.parse(String(init.body));
      const keys = url.searchParams.get('on_conflict')?.split(',');
      const old = keys && rows.find((r) => keys.every((k) => r[k] === row[k]));
      if (old) Object.assign(old, row); else rows.push(row);
      return reply(201, null);
    }
    if (url.host === 'oauth2.googleapis.com') {
      const p = new URLSearchParams(String(init.body));
      if (url.pathname === '/revoke') { flags.revoked.push(p.get('token')!); return reply(200, {}); }
      if (p.get('grant_type') === 'refresh_token') return flags.refreshFails ? reply(400, { error: 'invalid_grant' }) : reply(200, { access_token: 'access-2', expires_in: 3600 });
      return reply(200, { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600, scope: flags.scope });
    }
    const id = url.pathname.split('/events/')[1];
    if (method === 'GET') return reply(200, { summary: 'pessoa@example.com', items: [...cal.values()].filter((e) => e.status !== 'cancelled') });
    if (method === 'POST') { const e = JSON.parse(String(init.body)); if (cal.has(e.id)) return reply(409, {}); cal.set(e.id, e); return reply(200, e); }
    if (method === 'PATCH') { if (!cal.has(id)) return reply(404, {}); Object.assign(cal.get(id)!, JSON.parse(String(init.body))); return reply(200, cal.get(id)); }
    if (method === 'DELETE') { if (!cal.has(id)) return reply(410, {}); cal.get(id)!.status = 'cancelled'; return reply(204, null); }
    return reply(404, {});
  }) as unknown as typeof fetch;
  const call = async (body: unknown, auth = 'Bearer a.a.a', env = ENV) => {
    const res = await handleGoogle(new Request('https://proj.supabase.co/functions/v1/google-calendar', { method: 'POST', headers: { Authorization: auth }, body: JSON.stringify(body) }), { env: (k) => env[k], fetch: f, now: () => flags.now });
    return { status: res.status, body: (await res.json()) as any };
  };
  const connect = async (auth = 'Bearer a.a.a') => {
    const { body } = await call({ op: 'auth_url' }, auth);
    const state = new URL(body.url).searchParams.get('state')!;
    return call({ op: 'finish', code: 'c0de', state }, auth);
  };
  return { t, cal, flags, f, call, connect };
}

const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const event = (id: string, patch: Row = {}): Row => ({ id, user_id: 'user-a', title: 'Alinhamento', date: '2026-12-29', start: '14:00', end: '15:00', location: 'Sala 1', notes: 'levar metas', is_demo: false, ...patch });

let w: ReturnType<typeof world>;
beforeEach(() => { w = world(); });

describe('google-calendar: entrada e OAuth', () => {
  it('a volta do Google só repassa code e state para o APP_URL, no fragmento', async () => {
    const res = await handleGoogle(new Request('https://proj.supabase.co/google-calendar/callback?code=abc&state=xyz&redirect=https://mal.example'), { env: (k) => ENV[k] });
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('https://app.example.com/configuracoes#google_code=abc&google_state=xyz');
    const erro = await handleGoogle(new Request('https://proj.supabase.co/google-calendar/callback?error=access_denied'), { env: (k) => ENV[k] });
    expect(erro.headers.get('Location')).toBe('https://app.example.com/configuracoes#google_erro=access_denied');
  });

  it('recusa sem login e avisa quando faltam os segredos', async () => {
    expect((await w.call({ op: 'status' }, '')).status).toBe(401);
    expect((await w.call({ op: 'status' }, 'Bearer x.y.z')).status).toBe(401);
    const semSegredo = await w.call({ op: 'status' }, 'Bearer a.a.a', { ...ENV, GOOGLE_CLIENT_SECRET: '' });
    expect(semSegredo.body.code).toBe('not_configured');
  });

  it('pede só a permissão de eventos, com acesso permanente, e guarda o state apenas como hash', async () => {
    const url = new URL((await w.call({ op: 'auth_url' })).body.url);
    expect(url.searchParams.get('scope')).toBe(SCOPE);
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('redirect_uri')).toBe('https://proj.supabase.co/functions/v1/google-calendar/callback');
    expect(w.t.google_oauth_states[0].state_hash).not.toBe(url.searchParams.get('state'));
  });

  it('o state só serve para quem pediu, uma vez e dentro do prazo', async () => {
    const state = new URL((await w.call({ op: 'auth_url' })).body.url).searchParams.get('state')!;
    expect((await w.call({ op: 'finish', code: 'c', state }, 'Bearer b.b.b')).body.code).toBe('bad_state');
    expect((await w.call({ op: 'finish', code: 'c', state })).body).toEqual({ connected: true, account: 'pessoa@example.com' });
    expect((await w.call({ op: 'finish', code: 'c', state })).body.code).toBe('bad_state');
    const velho = new URL((await w.call({ op: 'auth_url' })).body.url).searchParams.get('state')!;
    w.flags.now += 11 * 60000;
    expect((await w.call({ op: 'finish', code: 'c', state: velho })).body.code).toBe('bad_state');
  });

  it('guarda os tokens cifrados e não os devolve para a tela', async () => {
    await w.connect();
    const row = w.t.google_connections[0];
    expect(JSON.stringify(row)).not.toMatch(/refresh-1|access-1/);
    expect(await open(row.refresh_token_enc, 'service-key')).toBe('refresh-1');
    await expect(open(row.refresh_token_enc, 'outra')).rejects.toThrow();
    expect(JSON.stringify((await w.call({ op: 'status' })).body)).not.toMatch(/refresh|access-/);
    expect(await seal('x', 'k')).not.toBe(await seal('x', 'k'));
  });

  it('não conecta se a permissão da agenda foi desmarcada', async () => {
    w.flags.scope = 'openid';
    expect((await w.connect()).body.code).toBe('scope');
    expect(w.t.google_connections).toHaveLength(0);
  });

  it('isola os usuários: a conexão de um não aparece para o outro', async () => {
    await w.connect();
    expect((await w.call({ op: 'status' }, 'Bearer b.b.b')).body).toEqual({ connected: false });
    w.t.agenda_events.push(event(ID1));
    expect((await w.call({ op: 'sync' }, 'Bearer b.b.b')).body).toEqual({ connected: false });
    expect(w.cal.size).toBe(0);
  });

  it('renova o token vencido e pede reconexão quando o Google recusa', async () => {
    await w.connect();
    w.flags.now += 2 * 3600000;
    expect((await w.call({ op: 'sync' })).status).toBe(200);
    expect(await open(w.t.google_connections[0].access_token_enc, 'service-key')).toBe('access-2');
    w.flags.now += 2 * 3600000; w.flags.refreshFails = true;
    expect((await w.call({ op: 'sync' })).body.code).toBe('reconnect');
    expect((await w.call({ op: 'status' })).body.needsReconnect).toBe(true);
  });

  it('desconectar revoga no Google e apaga o token; reconectar não duplica eventos', async () => {
    await w.connect();
    w.t.agenda_events.push(event(ID1));
    await w.call({ op: 'sync' });
    expect((await w.call({ op: 'disconnect' })).body).toEqual({ connected: false });
    expect(w.flags.revoked).toEqual(['refresh-1']);
    expect(w.t.google_connections).toHaveLength(0);
    await w.connect();
    await w.call({ op: 'sync' });
    expect(w.cal.size).toBe(1);
  });
});

describe('google-calendar: sincronização', () => {
  beforeEach(async () => { await w.connect(); });

  it('cria, atualiza e apaga no Google o que muda na Central', async () => {
    w.t.agenda_events.push(event(ID1));
    w.t.meetings.push({ id: ID2, user_id: 'user-a', title: 'Time', date: '2026-12-30', start: '17:00', end: '18:00', is_demo: false, minutes: 'sigiloso' });
    expect((await w.call({ op: 'sync' })).body.pushed).toMatchObject({ saved: 2, removed: 0 });
    const g = w.cal.get(googleId('evento', ID1))!;
    expect(g.start).toEqual({ dateTime: '2026-12-29T14:00:00', timeZone: 'America/Recife' });
    expect(g.description).toBe('levar metas');
    expect(JSON.stringify(w.cal.get(googleId('reuniao', ID2)))).not.toContain('sigiloso');

    expect((await w.call({ op: 'sync' })).body.pushed).toMatchObject({ saved: 0 });
    w.t.agenda_events[0].title = 'Novo título';
    expect((await w.call({ op: 'sync' })).body.pushed).toMatchObject({ saved: 1 });
    expect(w.cal.get(googleId('evento', ID1))!.summary).toBe('Novo título');

    w.t.agenda_events = [];
    expect((await w.call({ op: 'sync' })).body.pushed).toMatchObject({ removed: 1 });
    expect(w.cal.get(googleId('evento', ID1))!.status).toBe('cancelled');
    expect(w.cal.get(googleId('reuniao', ID2))!.status).toBe('confirmed');
  });

  it('não manda demonstração, registros antigos nem dados de outro usuário', async () => {
    w.t.agenda_events.push(event(ID1, { is_demo: true }), event(ID2, { date: '2026-11-01' }), event('33333333-3333-4333-8333-333333333333', { user_id: 'user-b' }));
    expect((await w.call({ op: 'sync' })).body.pushed.saved).toBe(0);
    expect(w.cal.size).toBe(0);
  });

  it('evento que ficou antigo continua no Google', async () => {
    w.t.agenda_events.push(event(ID1));
    await w.call({ op: 'sync' });
    w.flags.now += 30 * 86400000;
    expect((await w.call({ op: 'sync' })).body.pushed).toMatchObject({ saved: 0, removed: 0 });
    expect(w.cal.get(googleId('evento', ID1))!.status).toBe('confirmed');
  });

  it('se a leitura da Central falhar, não apaga nada no Google', async () => {
    w.t.agenda_events.push(event(ID1));
    await w.call({ op: 'sync' });
    w.flags.listFails = true;
    expect((await w.call({ op: 'sync' })).status).toBe(502);
    expect(w.cal.get(googleId('evento', ID1))!.status).toBe('confirmed');
  });

  it('manda em lotes e informa o que ficou pendente', async () => {
    for (let i = 0; i < WRITE_LIMIT + 5; i++) w.t.agenda_events.push(event(`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`));
    expect((await w.call({ op: 'sync' })).body.pushed).toMatchObject({ saved: WRITE_LIMIT, pending: 5 });
    expect((await w.call({ op: 'sync' })).body.pushed).toMatchObject({ saved: 5, pending: 0 });
  });

  it('traz os eventos do Google sem repetir os que vieram da Central', async () => {
    w.t.agenda_events.push(event(ID1));
    w.cal.set('doGoogle', { id: 'doGoogle', summary: 'Dentista', start: { dateTime: '2026-12-29T12:00:00Z' }, end: { dateTime: '2026-12-29T13:00:00Z' }, htmlLink: 'https://calendar.google.com/x' });
    const r = await w.call({ op: 'sync', from: '2026-12-28', to: '2027-01-03' });
    expect(r.body.events).toEqual([{ id: 'doGoogle@2026-12-29', date: '2026-12-29', start: '09:00', end: '10:00', title: 'Dentista', allDay: false, free: false, link: 'https://calendar.google.com/x' }]);
  });

  it('recusa período inválido', async () => {
    expect((await w.call({ op: 'sync', from: '2026-01-01', to: '2026-12-31' })).status).toBe(400);
    expect((await w.call({ op: 'sync', from: '2026-13-01', to: '2026-13-02' })).status).toBe(400);
  });
});

describe('google-calendar: conversões', () => {
  it('converte para o horário de Recife', () => {
    expect(recife(Date.parse('2026-12-29T02:30:00Z'))).toEqual({ date: '2026-12-28', time: '23:30' });
  });
  it('dia inteiro e vários dias viram um item por dia, dentro do período', () => {
    const d = toDays({ id: 'x', summary: 'Feira', start: { date: '2026-12-30' }, end: { date: '2027-01-02' } }, '2026-12-31', '2027-01-05');
    expect(d.map((x) => [x.date, x.allDay])).toEqual([['2026-12-31', true], ['2027-01-01', true]]);
    const n = toDays({ id: 'y', start: { dateTime: '2026-12-29T22:00:00-03:00' }, end: { dateTime: '2026-12-30T00:00:00-03:00' } }, '2026-12-01', '2026-12-31');
    expect(n.map((x) => [x.date, x.start, x.end])).toEqual([['2026-12-29', '22:00', '23:59']]);
  });
  it('ignora cancelados e convites recusados', () => {
    expect(toDays({ status: 'cancelled' }, '2026-01-01', '2026-12-31')).toEqual([]);
    expect(toDays({ start: { date: '2026-05-01' }, attendees: [{ self: true, responseStatus: 'declined' }] }, '2026-01-01', '2026-12-31')).toEqual([]);
  });
  it('não envia horário inválido', () => {
    expect(toGoogleBody('evento', { id: ID1, title: 'x', date: '2026-12-29', start: '15:00', end: '14:00' })).toBeNull();
  });
});
