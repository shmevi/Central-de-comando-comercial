import { describe, expect, it } from 'vitest';
import { handleMcp, sha256Hex } from './server';
import { emptyGoal } from '@/features/goals/model';

const ENV: Record<string, string> = { SUPABASE_URL: 'https://p.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'svc' };
const KEY = 'ccm_' + 'k'.repeat(40);
const NOW = Date.parse('2027-03-10T15:00:00Z');
type Call = { url: string; method: string; body: unknown };

function fake(goals: { id: string; data: unknown }[] = [], known = true) {
  const calls: Call[] = [];
  const f = (async (input: string, init: RequestInit = {}) => {
    const c = { url: String(input), method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined }; calls.push(c);
    const reply = (s: number, b?: unknown) => new Response(b === undefined ? null : JSON.stringify(b), { status: s });
    if (c.url.includes('/ai_tokens?token_hash')) return reply(200, known ? [{ user_id: 'u1' }] : []);
    if (c.url.includes('/ai_tokens')) return reply(204);
    if (c.url.includes('/goals?') && c.method === 'GET') return reply(200, goals);
    if (c.url.includes('/goals?')) return reply(204);
    if (c.url.endsWith('/report_entries') && c.method === 'POST') return reply(201);
    if (c.url.includes('/report_entries?')) return reply(200, [{ date: '2027-03-10', kind: 'conquista', text: 'X' }]);
    return reply(404);
  }) as unknown as typeof fetch;
  return { f, calls };
}
const deps = (f: typeof fetch) => ({ env: (k: string) => ENV[k], fetch: f, now: () => NOW });
const rpc = (method: string, params?: unknown, id: number | null = 1, key = KEY) =>
  new Request(`https://p.supabase.co/functions/v1/central-mcp/${key}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', ...(id === null ? {} : { id }), method, params }) });
const call = async (f: typeof fetch, name: string, args: unknown) => ((await (await handleMcp(rpc('tools/call', { name, arguments: args }), deps(f))).json()) as { result: { content: { text: string }[]; isError: boolean } }).result;

describe('central-mcp: protocolo', () => {
  it('initialize, tools/list e notificação', async () => {
    const { f } = fake();
    const init = await (await handleMcp(rpc('initialize', { protocolVersion: '2025-06-18' }), deps(f))).json();
    expect(init.result.capabilities).toEqual({ tools: {} });
    const list = await (await handleMcp(rpc('tools/list'), deps(f))).json();
    expect(list.result.tools.map((t: { name: string }) => t.name)).toContain('registrar_no_diario');
    expect((await handleMcp(rpc('notifications/initialized', undefined, null), deps(f))).status).toBe(202);
  });
  it('sem chave ou chave desconhecida → 401; procura pelo hash', async () => {
    const a = fake();
    expect((await handleMcp(rpc('tools/list', undefined, 1, 'abc'), deps(a.f))).status).toBe(401);
    const b = fake([], false);
    expect((await handleMcp(rpc('tools/list'), deps(b.f))).status).toBe(401);
    expect(b.calls[0].url).toContain(await sha256Hex(KEY));
    expect(b.calls.every((c) => !c.url.includes(KEY))).toBe(true);
  });
});

describe('central-mcp: ferramentas', () => {
  it('registra no diário com o dono da chave; prioridade vai para a segunda seguinte', async () => {
    const { f, calls } = fake();
    const r = await call(f, 'registrar_no_diario', { registros: [{ tipo: 'Conquista', texto: '12 matrículas' }, { tipo: 'prioridade', texto: 'Rematrícula' }] });
    expect(r.isError).toBe(false);
    expect(calls.find((c) => c.url.endsWith('/report_entries'))!.body).toEqual([
      { user_id: 'u1', kind: 'conquista', text: '12 matrículas', date: '2027-03-10', institution_id: null },
      { user_id: 'u1', kind: 'prioridade', text: 'Rematrícula', date: '2027-03-15', institution_id: null },
    ]);
  });
  it('registra avanço numa meta de valor achada pelo nome', async () => {
    const g = { ...emptyGoal('2027-01-01'), title: 'Reserva de emergência', start: 0, target: 1000, deadline: '2027-12-31' };
    const { f, calls } = fake([{ id: 'g1', data: g }]);
    const r = await call(f, 'registrar_avanco', { meta: 'reserva', valor: 300, texto: 'bônus' });
    expect(r.content[0].text).toContain('30%');
    const saved = calls.find((c) => c.method === 'PATCH' && c.url.includes('goals?id=eq.g1'))!.body as { data: { current: number; log: { text: string }[] } };
    expect(saved.data.current).toBe(300);
    expect(saved.data.log.map((l) => l.text)).toEqual(['bônus', 'Acampamento 25%']);
  });
  it('livro com nota e review; erros de tipo e meta ambígua voltam como erro da ferramenta', async () => {
    const livros = { ...emptyGoal('2027-01-01', 'livros'), title: 'Ler 4 livros', target: 4 };
    const valor = { ...emptyGoal('2027-01-01'), title: 'Ler mais rápido', target: 10 };
    const { f, calls } = fake([{ id: 'l', data: livros }, { id: 'v', data: valor }]);
    const ok = await call(f, 'registrar_livro', { meta: 'l', titulo: 'Hábitos Atômicos', nota: 5, review: 'Muito bom' });
    expect(ok.content[0].text).toContain('1 de 4 livros');
    const saved = calls.find((c) => c.method === 'PATCH' && c.url.includes('/goals?'))!.body as { data: { books: { rating: number; review: string }[] } };
    expect(saved.data.books[0]).toMatchObject({ rating: 5, review: 'Muito bom' });
    expect((await call(f, 'registrar_avanco', { meta: 'l', valor: 1 })).isError).toBe(true);
    expect((await call(f, 'anotar_na_meta', { meta: 'Ler', texto: 'x' })).content[0].text).toContain('Mais de uma meta');
  });
});
