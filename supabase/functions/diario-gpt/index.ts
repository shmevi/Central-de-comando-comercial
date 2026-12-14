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

export async function handleDiario(req: Request, deps: Deps): Promise<Response> {
  const f = deps.fetch ?? fetch;
  const nowMs = (deps.now ?? Date.now)();
  const sbUrl = (deps.env('SUPABASE_URL') ?? '').replace(/\/$/, '');
  const service = deps.env('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!sbUrl || !service) return json(500, { erro: 'Função sem configuração do Supabase.' });
  const url = new URL(req.url);
  const route = url.pathname.replace(/\/+$/, '').split('/').pop() ?? '';

  if (req.method === 'GET' && route === 'openapi') return json(200, openapi(`${sbUrl}/functions/v1/diario-gpt`));

  // ---- token
  const auth = req.headers.get('authorization') ?? '';
  const token = auth.replace(/^Bearer\s+/i, '').trim();
  if (!TOKEN_RE.test(token)) return json(401, { erro: 'Token ausente ou inválido. Gere um em Configurações › ChatGPT e cole na autenticação da Ação do GPT.' });
  const h = { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' };
  const hash = await sha256Hex(token);
  const found = await f(`${sbUrl}/rest/v1/gpt_tokens?token_hash=eq.${hash}&select=user_id`, { headers: h }).then((r) => (r.ok ? r.json() : [])).catch(() => []) as unknown[];
  const userId = isObj(found[0]) && typeof found[0].user_id === 'string' ? found[0].user_id : '';
  if (!userId) return json(401, { erro: 'Token não reconhecido (foi revogado ou trocado). Gere outro em Configurações › ChatGPT.' });
  await f(`${sbUrl}/rest/v1/gpt_tokens?user_id=eq.${userId}`, { method: 'PATCH', headers: { ...h, Prefer: 'return=minimal' }, body: JSON.stringify({ last_used_at: new Date(nowMs).toISOString() }) }).catch(() => null);
  const today = recifeToday(nowMs);

  if (req.method === 'POST' && route === 'registrar') {
    const body = await req.json().catch(() => null);
    const { rows, errors } = parseEntries(body, userId, today);
    if (errors.length) return json(400, { erro: 'Nada foi gravado.', detalhes: errors });
    const r = await f(`${sbUrl}/rest/v1/report_entries`, { method: 'POST', headers: { ...h, Prefer: 'return=representation' }, body: JSON.stringify(rows) });
    if (!r.ok) return json(502, { erro: 'O banco recusou a gravação.', status: r.status });
    return json(200, { ok: true, gravados: rows.map((x) => ({ tipo: x.kind, data: x.date, texto: x.text })) });
  }

  if (req.method === 'GET' && route === 'registros') {
    const inicio = url.searchParams.get('inicio') || addDays(today, -7);
    const fim = url.searchParams.get('fim') || nextMonday(today);
    if (!validDate(inicio) || !validDate(fim)) return json(400, { erro: 'Use datas no formato AAAA-MM-DD.' });
    const q = `user_id=eq.${userId}&date=gte.${inicio}&date=lte.${fim}&select=date,kind,text&order=date.asc,created_at.asc&limit=300`;
    const list = await f(`${sbUrl}/rest/v1/report_entries?${q}`, { headers: h }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as unknown[] | null;
    if (!list) return json(502, { erro: 'Não foi possível ler o diário.' });
    return json(200, { hoje: today, inicio, fim, registros: list.filter(isObj).map((x) => ({ data: x.date, tipo: x.kind, texto: x.text })) });
  }

  return json(404, { erro: 'Rota inexistente. Use POST /registrar, GET /registros ou GET /openapi.' });
}

// ---------------------------------------------------------------- Deno
declare const Deno: { serve: (h: (req: Request) => Response | Promise<Response>) => unknown; env: { get: (k: string) => string | undefined } } | undefined;
if (typeof Deno !== 'undefined' && Deno?.serve) Deno.serve((req) => handleDiario(req, { env: (k) => Deno!.env.get(k) }));
