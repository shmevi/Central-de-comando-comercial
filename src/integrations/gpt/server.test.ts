import { describe, expect, it } from 'vitest';
import { handleDiario, nextMonday, normalizeKind, parseEntries, recifeToday, sha256Hex } from '../../../supabase/functions/diario-gpt/index';

const ENV: Record<string, string> = { SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service' };
const TOKEN = 'ccd_' + 'a'.repeat(40);
// 2026-12-14 (segunda) 15:00 em Recife
const NOW = Date.parse('2026-12-14T18:00:00Z');
type Call = { url: string; method: string; body: unknown };

function fakeFetch(opts: { known?: boolean; insertOk?: boolean; list?: unknown[] } = {}) {
  const calls: Call[] = [];
  const f = (async (input: string, init: RequestInit = {}) => {
    const c: Call = { url: String(input), method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(c);
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
    if (c.url.includes('/rest/v1/gpt_tokens') && c.method === 'GET') return reply(200, opts.known === false ? [] : [{ user_id: 'u1' }]);
    if (c.url.includes('/rest/v1/gpt_tokens')) return reply(204, null);
    if (c.url.includes('/rest/v1/report_entries') && c.method === 'POST') return reply(opts.insertOk === false ? 400 : 201, []);
    if (c.url.includes('/rest/v1/report_entries')) return reply(200, opts.list ?? []);
    return reply(404, {});
  }) as unknown as typeof fetch;
  return { f, calls };
}
const deps = (f: typeof fetch) => ({ env: (k: string) => ENV[k], fetch: f, now: () => NOW });
const req = (path: string, init: RequestInit & { token?: string | null } = {}) => {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (init.token !== null) headers.Authorization = `Bearer ${init.token ?? TOKEN}`;
  return new Request(`https://proj.supabase.co/functions/v1/diario-gpt${path}`, { ...init, headers });
};

describe('diario-gpt: utilitários', () => {
  it('normaliza tipos com acento e plural', () => {
    expect(normalizeKind('Pendências')).toBe('pendencia');
    expect(normalizeKind('Anotação')).toBe('anotacao');
    expect(normalizeKind('prioridade da semana')).toBe('prioridade');
    expect(normalizeKind('tarefa')).toBeNull();
  });
  it('hoje em Recife e próxima segunda', () => {
    expect(recifeToday(Date.parse('2026-12-15T02:00:00Z'))).toBe('2026-12-14');
    expect(nextMonday('2026-12-14')).toBe('2026-12-21');
    expect(nextMonday('2026-12-20')).toBe('2026-12-21');
  });
  it('valida registros: data padrão, prioridade na segunda seguinte, futuro recusado', () => {
    const ok = parseEntries({ registros: [{ tipo: 'conquista', texto: ' 12 matrículas ' }, { tipo: 'prioridade', texto: 'Rematrícula' }, { tipo: 'pendencia', texto: 'x', data: '2026-12-10' }] }, 'u1', '2026-12-14');
    expect(ok.errors).toEqual([]);
    expect(ok.rows.map((r) => [r.kind, r.date, r.text])).toEqual([['conquista', '2026-12-14', '12 matrículas'], ['prioridade', '2026-12-21', 'Rematrícula'], ['pendencia', '2026-12-10', 'x']]);
    const bad = parseEntries({ registros: [{ tipo: 'tarefa', texto: 'x' }, { tipo: 'conquista', texto: '' }, { tipo: 'conquista', texto: 'x', data: '2026-12-30' }] }, 'u1', '2026-12-14');
    expect(bad.rows).toEqual([]);
    expect(bad.errors).toHaveLength(3);
    expect(parseEntries({}, 'u1', '2026-12-14').errors).toHaveLength(1);
  });
});

describe('diario-gpt: rotas', () => {
  it('openapi sem token, com o endereço da função', async () => {
    const { f } = fakeFetch();
    const r = await handleDiario(req('/openapi', { token: null }), deps(f));
    const body = await r.json();
    expect(r.status).toBe(200);
    expect(body.servers[0].url).toBe('https://proj.supabase.co/functions/v1/diario-gpt');
    expect(Object.keys(body.paths)).toEqual(['/registrar', '/registros']);
  });
  it('sem token, token malformado ou desconhecido → 401 (sem gravar nada)', async () => {
    const a = fakeFetch();
    expect((await handleDiario(req('/registrar', { method: 'POST', token: null, body: '{}' }), deps(a.f))).status).toBe(401);
    expect((await handleDiario(req('/registrar', { method: 'POST', token: 'abc', body: '{}' }), deps(a.f))).status).toBe(401);
    expect(a.calls).toHaveLength(0);
    const b = fakeFetch({ known: false });
    expect((await handleDiario(req('/registrar', { method: 'POST', body: '{}' }), deps(b.f))).status).toBe(401);
    expect(b.calls.some((c) => c.url.includes('report_entries'))).toBe(false);
  });
  it('procura o token pelo hash (o token nunca vai para o banco)', async () => {
    const { f, calls } = fakeFetch();
    await handleDiario(req('/registros'), deps(f));
    expect(calls[0].url).toContain(`token_hash=eq.${await sha256Hex(TOKEN)}`);
    expect(calls.every((c) => !c.url.includes(TOKEN))).toBe(true);
  });
  it('registrar grava com o user_id do dono do token', async () => {
    const { f, calls } = fakeFetch();
    const r = await handleDiario(req('/registrar', { method: 'POST', body: JSON.stringify({ registros: [{ tipo: 'Conquista', texto: 'Fechamos 12 matrículas', user_id: 'outro' }] }) }), deps(f));
    expect(r.status).toBe(200);
    const ins = calls.find((c) => c.url.endsWith('/rest/v1/report_entries') && c.method === 'POST')!;
    expect(ins.body).toEqual([{ user_id: 'u1', kind: 'conquista', text: 'Fechamos 12 matrículas', date: '2026-12-14', institution_id: null }]);
  });
  it('registrar com erro de validação → 400 sem gravar', async () => {
    const { f, calls } = fakeFetch();
    const r = await handleDiario(req('/registrar', { method: 'POST', body: JSON.stringify({ registros: [{ tipo: 'x', texto: 'y' }] }) }), deps(f));
    expect(r.status).toBe(400);
    expect(calls.some((c) => c.url.endsWith('/report_entries'))).toBe(false);
  });
  it('registros lista só do dono, com período padrão', async () => {
    const { f, calls } = fakeFetch({ list: [{ date: '2026-12-14', kind: 'conquista', text: 'A' }] });
    const r = await handleDiario(req('/registros'), deps(f));
    const body = await r.json();
    expect(body).toEqual({ hoje: '2026-12-14', inicio: '2026-12-07', fim: '2026-12-21', registros: [{ data: '2026-12-14', tipo: 'conquista', texto: 'A' }] });
    expect(calls.find((c) => c.url.includes('report_entries'))!.url).toContain('user_id=eq.u1');
    expect((await handleDiario(req('/registros?inicio=ontem'), deps(f))).status).toBe(400);
  });
});

describe('diario-gpt: MCP (Claude)', () => {
  const rpcReq = (path: string, msg: unknown, token: string | null = null) => req(path, { method: 'POST', body: JSON.stringify(msg), token });

  it('initialize com o token na URL devolve as instruções', async () => {
    const { f } = fakeFetch();
    const r = await handleDiario(rpcReq(`/mcp/${TOKEN}`, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }), deps(f));
    const body = await r.json();
    expect(r.status).toBe(200);
    expect(body.result.protocolVersion).toBe('2025-06-18');
    expect(body.result.instructions).toContain('registrar_no_diario');
  });

  it('notificação responde 202 e tools/list traz as duas ferramentas (Bearer em /mcp)', async () => {
    const { f } = fakeFetch();
    const n = await handleDiario(rpcReq('/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' }, TOKEN), deps(f));
    expect(n.status).toBe(202);
    const r = await handleDiario(rpcReq('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/list' }, TOKEN), deps(f));
    expect((await r.json()).result.tools.map((t: { name: string }) => t.name)).toEqual(['registrar_no_diario', 'listar_diario']);
  });

  it('tools/call grava e lista no diário do dono do token', async () => {
    const { f, calls } = fakeFetch({ list: [{ date: '2026-12-14', kind: 'conquista', text: '12 matrículas' }] });
    const g = await handleDiario(rpcReq(`/mcp/${TOKEN}`, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'registrar_no_diario', arguments: { registros: [{ tipo: 'conquista', texto: '12 matrículas' }] } } }), deps(f));
    const gb = await g.json();
    expect(gb.result.isError).toBe(false);
    expect(gb.result.structuredContent.gravados).toEqual([{ tipo: 'conquista', data: '2026-12-14', texto: '12 matrículas' }]);
    expect(calls.find((c) => c.method === 'POST' && c.url.includes('report_entries'))?.body).toEqual([{ user_id: 'u1', kind: 'conquista', text: '12 matrículas', date: '2026-12-14', institution_id: null }]);
    const l = await handleDiario(rpcReq(`/mcp/${TOKEN}`, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'listar_diario', arguments: {} } }), deps(f));
    expect((await l.json()).result.structuredContent.registros).toEqual([{ data: '2026-12-14', tipo: 'conquista', texto: '12 matrículas' }]);
  });

  it('erro de validação vira isError, sem gravar', async () => {
    const { f, calls } = fakeFetch();
    const r = await handleDiario(rpcReq(`/mcp/${TOKEN}`, { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'registrar_no_diario', arguments: { registros: [{ tipo: 'conquista', texto: 'x', data: '2026-12-30' }] } } }), deps(f));
    expect((await r.json()).result.isError).toBe(true);
    expect(calls.some((c) => c.method === 'POST' && c.url.includes('report_entries'))).toBe(false);
  });

  it('sem token ou com token desconhecido: 401; GET: 405', async () => {
    const { f } = fakeFetch({ known: false });
    expect((await handleDiario(rpcReq('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }), deps(f))).status).toBe(401);
    expect((await handleDiario(rpcReq(`/mcp/${TOKEN}`, { jsonrpc: '2.0', id: 1, method: 'tools/list' }), deps(f))).status).toBe(401);
    expect((await handleDiario(req(`/mcp/${TOKEN}`, { token: null }), deps(f))).status).toBe(405);
  });
});
