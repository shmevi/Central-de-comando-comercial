// Edge Function `diario-gpt` — deixa um GPT personalizado do ChatGPT preencher o Diário de bordo (Relatórios).
//
// Arquivo único, sem dependências: pode ser colado no editor de funções do Supabase ou enviado pela CLI.
// A lógica é testada no Vitest (src/integrations/gpt/server.test.ts); o Deno.serve fica no fim, protegido.
//
// Autenticação: token pessoal gerado em Configurações › ChatGPT ("Authorization: Bearer ccd_...").
// O banco guarda só o SHA-256 do token (public.gpt_tokens); o token em si aparece uma única vez na tela.
// Publicar com "Verify JWT" DESLIGADO (o ChatGPT não tem JWT do Supabase); a função confere o token ela mesma.
//
// Rotas:
//   GET  /openapi    → esquema OpenAPI para colar/importar na Ação do GPT (sem token)
//   POST /registrar  → { registros: [{ tipo, texto, data? }] } grava em report_entries do dono do token
//   GET  /registros  → ?inicio=AAAA-MM-DD&fim=AAAA-MM-DD lista o que já está no diário (padrão: últimos 7 dias)
//   POST /mcp        → servidor MCP (Streamable HTTP, respostas JSON) para o Claude, com Bearer
//   POST /mcp/<token>→ o mesmo, com o token na URL (conector personalizado do Claude, que não aceita cabeçalho)
//
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já vêm do Supabase. Nada disso vai para o navegador.

type Json = Record<string, unknown>;
export type Kind = 'conquista' | 'destaque' | 'pendencia' | 'anotacao' | 'prioridade';
export const KINDS: Kind[] = ['conquista', 'destaque', 'pendencia', 'anotacao', 'prioridade'];
export const TOKEN_RE = /^ccd_[A-Za-z0-9_-]{32,64}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ITEMS = 20;
const MAX_TEXT = 4000;

const isObj = (x: unknown): x is Json => !!x && typeof x === 'object' && !Array.isArray(x);
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

/** "Pendência", "pendencias", "Prioridade da semana"… → tipo válido (ou null). */
export function normalizeKind(x: unknown): Kind | null {
  if (typeof x !== 'string') return null;
  const s = x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  if (s.startsWith('conquist')) return 'conquista';
  if (s.startsWith('destaq')) return 'destaque';
  if (s.startsWith('pendenc')) return 'pendencia';
  if (s.startsWith('prioridad')) return 'prioridade';
  if (s.startsWith('anotac') || s.startsWith('nota') || s.startsWith('observac')) return 'anotacao';
  return null;
}

/** Data de hoje em Recife (UTC−3, sem horário de verão). */
export const recifeToday = (nowMs: number) => new Date(nowMs - 3 * 3600_000).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
/** Segunda-feira da semana seguinte a `d`. */
export function nextMonday(d: string): string {
  const wd = new Date(`${d}T12:00:00Z`).getUTCDay(); // 0 = domingo
  return addDays(d, wd === 0 ? 1 : 8 - wd);
}
const validDate = (d: string) => DATE_RE.test(d) && !Number.isNaN(Date.parse(`${d}T12:00:00Z`)) && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d;

export async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface Entry { user_id: string; kind: Kind; text: string; date: string; institution_id: null }
/** Valida o corpo de /registrar. Devolve as linhas prontas ou a lista de erros (em português, para o GPT corrigir). */
export function parseEntries(body: unknown, userId: string, today: string): { rows: Entry[]; errors: string[] } {
  const errors: string[] = [];
  const list = isObj(body) && Array.isArray(body.registros) ? body.registros : null;
  if (!list || !list.length) return { rows: [], errors: ['Envie { "registros": [ { "tipo": "conquista", "texto": "..." } ] }.'] };
  if (list.length > MAX_ITEMS) return { rows: [], errors: [`No máximo ${MAX_ITEMS} registros por vez.`] };
  const rows: Entry[] = [];
  list.forEach((r, i) => {
    const n = i + 1;
    if (!isObj(r)) { errors.push(`Registro ${n}: formato inválido.`); return; }
    const kind = normalizeKind(r.tipo);
    if (!kind) { errors.push(`Registro ${n}: tipo deve ser ${KINDS.join(', ')}.`); return; }
    const text = typeof r.texto === 'string' ? r.texto.trim() : '';
    if (!text) { errors.push(`Registro ${n}: texto vazio.`); return; }
    if (text.length > MAX_TEXT) { errors.push(`Registro ${n}: texto com mais de ${MAX_TEXT} caracteres.`); return; }
    let date = kind === 'prioridade' ? nextMonday(today) : today;
    if (r.data != null && r.data !== '') {
      if (typeof r.data !== 'string' || !validDate(r.data)) { errors.push(`Registro ${n}: data deve ser AAAA-MM-DD.`); return; }
      date = kind === 'prioridade' ? (new Date(`${r.data}T12:00:00Z`).getUTCDay() === 1 ? r.data : nextMonday(r.data)) : r.data;
      if (kind !== 'prioridade' && date > today) { errors.push(`Registro ${n}: data no futuro (${date}).`); return; }
    }
    rows.push({ user_id: userId, kind, text, date, institution_id: null });
  });
  return { rows, errors };
}

export function openapi(serverUrl: string) {
  return {
    openapi: '3.1.0',
    info: { title: 'Diário de bordo — Central de Comando Comercial', version: '1.0.0', description: 'Registra conquistas, destaques, pendências, prioridades e anotações no relatório comercial.' },
    servers: [{ url: serverUrl }],
    paths: {
      '/registrar': {
        post: {
          operationId: 'registrarNoDiario',
          summary: 'Grava um ou mais registros no diário de bordo',
          requestBody: {
            required: true,
            content: { 'application/json': { schema: {
              type: 'object', required: ['registros'],
              properties: { registros: { type: 'array', maxItems: MAX_ITEMS, items: {
                type: 'object', required: ['tipo', 'texto'],
                properties: {
                  tipo: { type: 'string', enum: KINDS, description: 'conquista = resultado alcançado; destaque = algo/alguém que se destacou; pendencia = o que ficou para depois; prioridade = foco da próxima semana; anotacao = contexto ou aprendizado' },
                  texto: { type: 'string', maxLength: MAX_TEXT, description: 'Frase curta e objetiva, em português' },
                  data: { type: 'string', description: 'AAAA-MM-DD. Opcional: padrão é hoje (prioridade: próxima segunda-feira). Não pode ser no futuro, exceto prioridade.' },
                },
              } } },
            } } },
          },
          responses: { '200': { description: 'Registros gravados' }, '400': { description: 'Erros de validação' }, '401': { description: 'Token inválido' } },
        },
      },
      '/registros': {
        get: {
          operationId: 'listarDiario',
          summary: 'Lista o que já está no diário de bordo (para não repetir e para resumir)',
          parameters: [
            { name: 'inicio', in: 'query', required: false, schema: { type: 'string' }, description: 'AAAA-MM-DD (padrão: 7 dias atrás)' },
            { name: 'fim', in: 'query', required: false, schema: { type: 'string' }, description: 'AAAA-MM-DD (padrão: próxima segunda-feira, para incluir as prioridades)' },
          ],
          responses: { '200': { description: 'Lista de registros' }, '401': { description: 'Token inválido' } },
        },
      },
    },
    components: { schemas: {}, securitySchemes: { token: { type: 'http', scheme: 'bearer' } } },
    security: [{ token: [] }],
  };
}

export interface Deps { env: (k: string) => string | undefined; fetch?: typeof fetch; now?: () => number }

/** Instruções do assistente para o Claude (enviadas no initialize do MCP). */
export const MCP_INSTRUCTIONS = `Você é o assistente do Diário de bordo da Central de Comando Comercial. Transforme relatos (texto ou áudio) em registros curtos usando a ferramenta registrar_no_diario.
Tipos: conquista (resultado alcançado: matrícula fechada, meta batida, contrato assinado); destaque (pessoa, equipe ou ação que se destacou); pendencia (o que ficou para depois ou precisa de retorno); prioridade (foco da PRÓXIMA semana, o sistema grava na segunda-feira seguinte); anotacao (contexto, aprendizado, observação).
Regras: 1) um fato por registro, frase curta e objetiva em português, números primeiro; 2) nunca invente números, nomes, datas ou fatos, pergunte se faltar algo essencial; 3) antes de gravar, mostre os registros classificados e peça confirmação, salvo se o usuário disser "pode gravar direto" nesta conversa; 4) fuso America/Recife; para "ontem", "sexta" etc. envie data AAAA-MM-DD; nunca data futura, exceto prioridade; 5) antes de gravar, use listar_diario para evitar duplicidade; 6) depois de gravar, confirme em uma linha o que foi gravado e nunca diga que gravou sem resposta de sucesso; 7) resumos diários, semanais ou mensais: use listar_diario e escreva um texto objetivo pronto para o WhatsApp; 8) em caso de erro, explique o problema com clareza.`;

const MCP_TOOLS = [
  {
    name: 'registrar_no_diario',
    description: 'Grava um ou mais registros no Diário de bordo (Relatórios). Use só depois da confirmação do usuário.',
    inputSchema: {
      type: 'object', required: ['registros'],
      properties: { registros: { type: 'array', minItems: 1, maxItems: MAX_ITEMS, items: {
        type: 'object', required: ['tipo', 'texto'],
        properties: {
          tipo: { type: 'string', enum: KINDS },
          texto: { type: 'string', maxLength: MAX_TEXT, description: 'Frase curta e objetiva, em português' },
          data: { type: 'string', description: 'AAAA-MM-DD. Opcional: padrão é hoje (prioridade: próxima segunda-feira). Não pode ser no futuro, exceto prioridade.' },
        },
      } } },
    },
  },
  {
    name: 'listar_diario',
    description: 'Lista o que já está no Diário de bordo, para evitar duplicidade e para fazer resumos.',
    inputSchema: { type: 'object', properties: {
      inicio: { type: 'string', description: 'AAAA-MM-DD (padrão: 7 dias atrás)' },
      fim: { type: 'string', description: 'AAAA-MM-DD (padrão: próxima segunda-feira)' },
    } },
  },
];

type Result = { status: number; body: Json };
interface Ctx { sbUrl: string; h: Record<string, string>; f: typeof fetch; userId: string; today: string }

async function registrar(ctx: Ctx, body: unknown): Promise<Result> {
  const { rows, errors } = parseEntries(body, ctx.userId, ctx.today);
  if (errors.length) return { status: 400, body: { erro: 'Nada foi gravado.', detalhes: errors } };
  const r = await ctx.f(`${ctx.sbUrl}/rest/v1/report_entries`, { method: 'POST', headers: { ...ctx.h, Prefer: 'return=representation' }, body: JSON.stringify(rows) });
  if (!r.ok) return { status: 502, body: { erro: 'O banco recusou a gravação.', status: r.status } };
  return { status: 200, body: { ok: true, gravados: rows.map((x) => ({ tipo: x.kind, data: x.date, texto: x.text })) } };
}

async function listar(ctx: Ctx, inicioArg?: unknown, fimArg?: unknown): Promise<Result> {
  const inicio = typeof inicioArg === 'string' && inicioArg ? inicioArg : addDays(ctx.today, -7);
  const fim = typeof fimArg === 'string' && fimArg ? fimArg : nextMonday(ctx.today);
  if (!validDate(inicio) || !validDate(fim)) return { status: 400, body: { erro: 'Use datas no formato AAAA-MM-DD.' } };
  const q = `user_id=eq.${ctx.userId}&date=gte.${inicio}&date=lte.${fim}&select=date,kind,text&order=date.asc,created_at.asc&limit=300`;
  const list = await ctx.f(`${ctx.sbUrl}/rest/v1/report_entries?${q}`, { headers: ctx.h }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as unknown[] | null;
  if (!list) return { status: 502, body: { erro: 'Não foi possível ler o diário.' } };
  return { status: 200, body: { hoje: ctx.today, inicio, fim, registros: list.filter(isObj).map((x) => ({ data: x.date, tipo: x.kind, texto: x.text })) } };
}

const rpc = (id: unknown, result: unknown) => ({ jsonrpc: '2.0', id, result });
const rpcErr = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

/** Uma mensagem JSON-RPC do MCP. Devolve null para notificações (sem resposta). */
async function mcpMessage(ctx: Ctx, m: unknown): Promise<unknown | null> {
  if (!isObj(m) || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return rpcErr(isObj(m) ? m.id : null, -32600, 'Requisição inválida.');
  const isNote = !('id' in m);
  const params = isObj(m.params) ? m.params : {};
  switch (m.method) {
    case 'initialize': {
      const pv = typeof params.protocolVersion === 'string' ? params.protocolVersion : '2025-06-18';
      return rpc(m.id, { protocolVersion: pv, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'diario-comercial', title: 'Diário Comercial', version: '1.0.0' }, instructions: MCP_INSTRUCTIONS });
    }
    case 'ping': return rpc(m.id, {});
    case 'tools/list': return rpc(m.id, { tools: MCP_TOOLS });
    case 'tools/call': {
      const args = isObj(params.arguments) ? params.arguments : {};
      let r: Result;
      if (params.name === 'registrar_no_diario') r = await registrar(ctx, args);
      else if (params.name === 'listar_diario') r = await listar(ctx, args.inicio, args.fim);
      else return rpcErr(m.id, -32602, `Ferramenta desconhecida: ${String(params.name)}`);
      return rpc(m.id, { content: [{ type: 'text', text: JSON.stringify(r.body) }], structuredContent: r.body, isError: r.status !== 200 });
    }
    default:
      return isNote ? null : rpcErr(m.id, -32601, `Método não suportado: ${m.method}`);
  }
}

export async function handleDiario(req: Request, deps: Deps): Promise<Response> {
  const f = deps.fetch ?? fetch;
  const nowMs = (deps.now ?? Date.now)();
  const sbUrl = (deps.env('SUPABASE_URL') ?? '').replace(/\/$/, '');
  const service = deps.env('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!sbUrl || !service) return json(500, { erro: 'Função sem configuração do Supabase.' });
  const url = new URL(req.url);
  const parts = url.pathname.replace(/\/+$/, '').split('/');
  const route = parts.pop() ?? '';
  // MCP (Claude): POST /mcp com "Authorization: Bearer", ou POST /mcp/<token> para conectores que só aceitam URL.
  const mcpIdx = parts.lastIndexOf('mcp');
  const isMcp = route === 'mcp' || mcpIdx === parts.length - 1;

  if (req.method === 'GET' && route === 'openapi') return json(200, openapi(`${sbUrl}/functions/v1/diario-gpt`));
  if (isMcp && req.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });

  // ---- token
  const auth = req.headers.get('authorization') ?? '';
  const token = isMcp && route !== 'mcp' ? route : auth.replace(/^Bearer\s+/i, '').trim();
  if (!TOKEN_RE.test(token)) return json(401, { erro: 'Token ausente ou inválido. Gere um em Configurações › ChatGPT.' });
  const h = { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' };
  const hash = await sha256Hex(token);
  const found = await f(`${sbUrl}/rest/v1/gpt_tokens?token_hash=eq.${hash}&select=user_id`, { headers: h }).then((r) => (r.ok ? r.json() : [])).catch(() => []) as unknown[];
  const userId = isObj(found[0]) && typeof found[0].user_id === 'string' ? found[0].user_id : '';
  if (!userId) return json(401, { erro: 'Token não reconhecido (foi revogado ou trocado). Gere outro em Configurações › ChatGPT.' });
  await f(`${sbUrl}/rest/v1/gpt_tokens?user_id=eq.${userId}`, { method: 'PATCH', headers: { ...h, Prefer: 'return=minimal' }, body: JSON.stringify({ last_used_at: new Date(nowMs).toISOString() }) }).catch(() => null);
  const ctx: Ctx = { sbUrl, h, f, userId, today: recifeToday(nowMs) };

  if (isMcp) {
    const body = await req.json().catch(() => undefined);
    if (body === undefined) return json(400, rpcErr(null, -32700, 'JSON inválido.'));
    if (Array.isArray(body)) {
      const out = (await Promise.all(body.map((m) => mcpMessage(ctx, m)))).filter((x) => x !== null);
      return out.length ? json(200, out) : new Response(null, { status: 202 });
    }
    const out = await mcpMessage(ctx, body);
    return out === null ? new Response(null, { status: 202 }) : json(200, out);
  }

  if (req.method === 'POST' && route === 'registrar') {
    const r = await registrar(ctx, await req.json().catch(() => null));
    return json(r.status, r.body);
  }
  if (req.method === 'GET' && route === 'registros') {
    const r = await listar(ctx, url.searchParams.get('inicio'), url.searchParams.get('fim'));
    return json(r.status, r.body);
  }

  return json(404, { erro: 'Rota inexistente. Use POST /registrar, GET /registros, GET /openapi ou POST /mcp.' });
}

// ---------------------------------------------------------------- Deno
declare const Deno: { serve: (h: (req: Request) => Response | Promise<Response>) => unknown; env: { get: (k: string) => string | undefined } } | undefined;
if (typeof Deno !== 'undefined' && Deno?.serve) Deno.serve((req) => handleDiario(req, { env: (k) => Deno!.env.get(k) }));
