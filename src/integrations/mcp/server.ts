/**
 * Servidor MCP da Central (Edge Function `central-mcp`): deixa o Claude ler e atualizar o Diário de bordo e as Metas pelo chat.
 *
 * Transporte: MCP "Streamable HTTP" só com respostas JSON (POST com JSON-RPC → JSON). Sem SSE.
 * Endereço: https://<projeto>.supabase.co/functions/v1/central-mcp/<chave>
 *   A chave pessoal é gerada em Configurações › Conexão com IA; o banco guarda só o SHA-256 (public.ai_tokens).
 * O arquivo publicado (supabase/functions/central-mcp/index.ts) é gerado por `npm run build:mcp` a partir deste.
 */
import {
  addProgress, emptyGoal, heightLabel, pace, progress, saveBook, toggleHabitDay, toggleStep, uid, withLog, PACE_LABEL,
  type Book, type Goal,
} from '@/features/goals/model';

type Json = Record<string, unknown>;
const isObj = (x: unknown): x is Json => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x: unknown) => (typeof x === 'string' ? x.trim() : '');
const KINDS = ['conquista', 'destaque', 'pendencia', 'anotacao', 'prioridade'] as const;
type Kind = (typeof KINDS)[number];
export const TOKEN_RE = /^ccm_[A-Za-z0-9_-]{32,64}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const PROTOCOL = '2025-06-18';

export const recifeToday = (nowMs: number) => new Date(nowMs - 3 * 3600_000).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const nextMonday = (d: string) => { const wd = new Date(`${d}T12:00:00Z`).getUTCDay(); return addDays(d, wd === 0 ? 1 : 8 - wd); };
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function normalizeKind(x: unknown): Kind | null {
  const s = norm(str(x));
  if (s.startsWith('conquist')) return 'conquista';
  if (s.startsWith('destaq')) return 'destaque';
  if (s.startsWith('pendenc')) return 'pendencia';
  if (s.startsWith('prioridad')) return 'prioridade';
  if (s.startsWith('anotac') || s.startsWith('nota')) return 'anotacao';
  return null;
}
const validDate = (d: string) => DATE_RE.test(d) && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d;
export async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------- ferramentas
const S = (props: Json, required: string[] = []) => ({ type: 'object', properties: props, required, additionalProperties: false });
const META = { type: 'string', description: 'Id da meta (de listar_metas) ou parte do nome dela.' };
const DATA = { type: 'string', description: 'AAAA-MM-DD. Opcional: padrão é hoje (horário de Recife).' };
export const TOOLS = [
  { name: 'registrar_no_diario', description: 'Grava um ou mais registros no Diário de bordo (Relatórios da Central). Use um registro por fato, com frase curta e objetiva. Não invente números.',
    inputSchema: S({ registros: { type: 'array', maxItems: 20, items: S({ tipo: { type: 'string', enum: KINDS, description: 'conquista = resultado alcançado; destaque = algo ou alguém que se destacou; pendencia = ficou para depois; prioridade = foco da próxima semana (vai para a segunda seguinte); anotacao = contexto' }, texto: { type: 'string', maxLength: 4000 }, data: DATA }, ['tipo', 'texto']) } }, ['registros']) },
  { name: 'listar_diario', description: 'Lista o que já está no Diário de bordo num período (para resumir ou não repetir).',
    inputSchema: S({ inicio: { type: 'string', description: 'AAAA-MM-DD (padrão: 7 dias atrás)' }, fim: { type: 'string', description: 'AAAA-MM-DD (padrão: próxima segunda)' } }) },
  { name: 'listar_metas', description: 'Lista as metas pessoais com tipo, progresso, ritmo, etapas pendentes e livros. Use antes de atualizar uma meta.', inputSchema: S({}) },
  { name: 'registrar_avanco', description: 'Meta do tipo valor (de um número a outro): registra um avanço. modo "somar" soma ao atual; "total" informa o novo total.',
    inputSchema: S({ meta: META, valor: { type: 'number' }, modo: { type: 'string', enum: ['somar', 'total'] }, texto: { type: 'string', description: 'O que foi feito' }, confianca: { type: 'integer', minimum: 1, maximum: 5 }, proximo_passo: { type: 'string' }, data: DATA }, ['meta', 'valor']) },
  { name: 'marcar_etapa', description: 'Meta do tipo etapas: marca uma etapa como concluída (ou reabre com concluida=false). Se a etapa não existir e criar=true, cria a etapa.',
    inputSchema: S({ meta: META, etapa: { type: 'string', description: 'Nome (ou parte) da etapa' }, concluida: { type: 'boolean' }, criar: { type: 'boolean' }, data: DATA }, ['meta', 'etapa']) },
  { name: 'marcar_habito', description: 'Meta do tipo hábito: marca o dia como feito.', inputSchema: S({ meta: META, data: DATA }, ['meta']) },
  { name: 'registrar_livro', description: 'Meta de livros: adiciona ou atualiza um livro (pelo título), com situação, nota de 1 a 5 e review.',
    inputSchema: S({ meta: META, titulo: { type: 'string' }, autor: { type: 'string' }, situacao: { type: 'string', enum: ['quero', 'lendo', 'lido'] }, nota: { type: 'integer', minimum: 1, maximum: 5 }, review: { type: 'string' }, paginas: { type: 'integer' }, trecho: { type: 'string' }, terminou_em: DATA }, ['meta', 'titulo']) },
  { name: 'anotar_na_meta', description: 'Escreve uma anotação no diário da meta (sem mudar o progresso).', inputSchema: S({ meta: META, texto: { type: 'string' }, data: DATA }, ['meta', 'texto']) },
];

// ---------------------------------------------------------------- handler
export interface Deps { env: (k: string) => string | undefined; fetch?: typeof fetch; now?: () => number }
type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Json };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, mcp-session-id, mcp-protocol-version', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS, DELETE' };
const resp = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8' } });
const rpcOk = (id: Rpc['id'], result: unknown) => ({ jsonrpc: '2.0', id: id ?? null, result });
const rpcErr = (id: Rpc['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const text = (t: string, isError = false) => ({ content: [{ type: 'text', text: t }], isError });

export async function handleMcp(req: Request, deps: Deps): Promise<Response> {
  const f = deps.fetch ?? fetch;
  const env = (k: string) => deps.env(k)?.trim() || '';
  const nowMs = (deps.now ?? Date.now)();
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method === 'GET') return resp(405, { error: 'Use POST (MCP Streamable HTTP).' });
  if (req.method === 'DELETE') return resp(200, {});
  if (req.method !== 'POST') return resp(405, {});
  const sbUrl = env('SUPABASE_URL').replace(/\/+$/, ''), service = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!sbUrl || !service) return resp(500, rpcErr(null, -32603, 'Função sem configuração do Supabase.'));

  // chave no fim do endereço (…/central-mcp/<chave>) ou em Authorization: Bearer
  const token = new URL(req.url).pathname.split('/').filter(Boolean).pop() ?? '';
  const bearer = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  const key = TOKEN_RE.test(token) ? token : TOKEN_RE.test(bearer) ? bearer : '';
  if (!key) return resp(401, rpcErr(null, -32001, 'Chave ausente. Gere em Configurações › Conexão com IA e use o endereço completo.'));
  const H = { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' };
  const db = (path: string, init: RequestInit = {}) => f(`${sbUrl}/rest/v1/${path}`, { ...init, headers: { ...H, ...((init.headers as Record<string, string>) ?? {}) } });
  const rows = await db(`ai_tokens?token_hash=eq.${await sha256Hex(key)}&select=user_id`).then((r) => (r.ok ? r.json() : [])).catch(() => []) as Json[];
  const uid_ = str(rows[0]?.user_id);
  if (!uid_) return resp(401, rpcErr(null, -32001, 'Chave não reconhecida (trocada ou desconectada). Gere outra em Configurações › Conexão com IA.'));
  void db(`ai_tokens?user_id=eq.${uid_}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ last_used_at: new Date(nowMs).toISOString() }) }).catch(() => null);

  const body = await req.json().catch(() => null) as Rpc | Rpc[] | null;
  if (!body) return resp(400, rpcErr(null, -32700, 'JSON inválido.'));
  const today = recifeToday(nowMs);
  const handleOne = async (m: Rpc): Promise<unknown | null> => {
    if (m.id === undefined) return null; // notificação (ex.: notifications/initialized)
    switch (m.method) {
      case 'initialize': return rpcOk(m.id, { protocolVersion: str(m.params?.protocolVersion) || PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'central-de-comando', version: '1.0.0' },
        instructions: 'Central de Comando Comercial: use registrar_no_diario para o Diário de bordo e as ferramentas de meta para as metas pessoais. Chame listar_metas antes de atualizar uma meta. Confirme com a pessoa antes de gravar quando não tiver certeza.' });
      case 'ping': return rpcOk(m.id, {});
      case 'tools/list': return rpcOk(m.id, { tools: TOOLS });
      case 'tools/call': {
        const name = str(m.params?.name), args = isObj(m.params?.arguments) ? m.params!.arguments as Json : {};
        try { return rpcOk(m.id, await callTool(name, args, { db, uid: uid_, today })); }
        catch (e) { return rpcOk(m.id, text((e as Error).message, true)); }
      }
      default: return rpcErr(m.id, -32601, `Método não suportado: ${m.method}`);
    }
  };
  if (Array.isArray(body)) { const out = (await Promise.all(body.map(handleOne))).filter(Boolean); return out.length ? resp(200, out) : resp(202); }
  const out = await handleOne(body);
  return out ? resp(200, out) : resp(202);
}

// ---------------------------------------------------------------- execução das ferramentas
type Ctx = { db: (path: string, init?: RequestInit) => Promise<Response>; uid: string; today: string };
type GoalRow = { id: string; g: Goal };

async function loadGoals(c: Ctx): Promise<GoalRow[]> {
  const r = await c.db(`goals?user_id=eq.${c.uid}&select=id,data&order=created_at.asc`);
  if (!r.ok) throw new Error(r.status === 404 ? 'Falta aplicar a migration 0020 no Supabase.' : 'Não foi possível ler as metas.');
  return ((await r.json()) as Json[]).map((x) => ({ id: str(x.id), g: { ...emptyGoal(c.today), ...(x.data as Partial<Goal>) } }));
}
function findGoal(list: GoalRow[], q: string): GoalRow {
  const byId = list.find((x) => x.id === q);
  if (byId) return byId;
  const n = norm(q);
  const hits = list.filter((x) => norm(x.g.title).includes(n));
  if (hits.length === 1) return hits[0];
  if (!hits.length) throw new Error(`Nenhuma meta encontrada para "${q}". Use listar_metas.`);
  throw new Error(`Mais de uma meta combina com "${q}": ${hits.map((h) => h.g.title).join('; ')}. Seja mais específico.`);
}
async function saveGoal(c: Ctx, row: GoalRow, g: Goal) {
  const r = await c.db(`goals?id=eq.${row.id}&user_id=eq.${c.uid}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ data: g }) });
  if (!r.ok) throw new Error('O banco recusou a atualização da meta.');
}
const day = (x: unknown, today: string, allowFuture = false) => {
  const d = str(x); if (!d) return today;
  if (!validDate(d)) throw new Error('Data deve ser AAAA-MM-DD.');
  if (!allowFuture && d > today) throw new Error('Data no futuro.');
  return d;
};
const status = (g: Goal, today: string) => `${g.title}: ${Math.round(progress(g) * 100)}% (${heightLabel(g)}) · ${PACE_LABEL[pace(g, today).status]}${g.done_at ? ' · topo alcançado' : ''}`;

export async function callTool(name: string, a: Json, c: Ctx): Promise<ReturnType<typeof text>> {
  if (name === 'registrar_no_diario') {
    const list = Array.isArray(a.registros) ? a.registros : [];
    if (!list.length || list.length > 20) throw new Error('Envie de 1 a 20 registros.');
    const rows = list.map((r, i) => {
      if (!isObj(r)) throw new Error(`Registro ${i + 1}: formato inválido.`);
      const kind = normalizeKind(r.tipo); if (!kind) throw new Error(`Registro ${i + 1}: tipo deve ser ${KINDS.join(', ')}.`);
      const t = str(r.texto); if (!t) throw new Error(`Registro ${i + 1}: texto vazio.`);
      const d = kind === 'prioridade' ? nextMonday(day(r.data, c.today, true)) : day(r.data, c.today);
      return { user_id: c.uid, kind, text: t.slice(0, 4000), date: d, institution_id: null };
    });
    const r = await c.db('report_entries', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(rows) });
    if (!r.ok) throw new Error('O banco recusou a gravação no diário.');
    return text(`Gravado no Diário de bordo:\n${rows.map((x) => `- ${x.kind} (${x.date}): ${x.text}`).join('\n')}`);
  }
  if (name === 'listar_diario') {
    const ini = str(a.inicio) || addDays(c.today, -7), fim = str(a.fim) || nextMonday(c.today);
    if (!validDate(ini) || !validDate(fim)) throw new Error('Datas no formato AAAA-MM-DD.');
    const r = await c.db(`report_entries?user_id=eq.${c.uid}&date=gte.${ini}&date=lte.${fim}&select=date,kind,text&order=date.asc,created_at.asc&limit=300`);
    if (!r.ok) throw new Error('Não foi possível ler o diário.');
    const list = (await r.json()) as Json[];
    return text(list.length ? `Diário de ${ini} a ${fim}:\n${list.map((x) => `- ${x.date} · ${x.kind}: ${x.text}`).join('\n')}` : `Nada no diário de ${ini} a ${fim}.`);
  }
  const goals = await loadGoals(c);
  if (name === 'listar_metas') {
    if (!goals.length) return text('Nenhuma meta cadastrada.');
    return text(goals.map(({ id, g }) => {
      const extra = g.type === 'etapas' ? `\n  etapas pendentes: ${g.steps.filter((s) => !s.done_at).map((s) => s.title).join('; ') || 'nenhuma'}`
        : g.type === 'livros' ? `\n  livros: ${g.books.map((b) => `${b.title} [${b.status}${b.rating ? `, nota ${b.rating}` : ''}]`).join('; ') || 'nenhum'}`
        : g.type === 'habito' ? `\n  ${g.per_week}x por semana` : '';
      return `- [${id}] (${g.type}, ${g.area}) ${status(g, c.today)}${g.deadline ? ` · prazo ${g.deadline}` : ''}${extra}`;
    }).join('\n'));
  }
  const row = findGoal(goals, str(a.meta));
  const g = row.g;
  let next: Goal;
  switch (name) {
    case 'registrar_avanco': {
      if (g.type !== 'valor') throw new Error(`"${g.title}" é do tipo ${g.type}; registrar_avanco é para metas de valor.`);
      const v = Number(a.valor); if (!Number.isFinite(v)) throw new Error('valor deve ser um número.');
      next = addProgress(g, { date: day(a.data, c.today), mode: a.modo === 'total' ? 'total' : 'somar', value: v, text: str(a.texto).slice(0, 2000), confidence: Number.isInteger(a.confianca) ? Number(a.confianca) : null, next: str(a.proximo_passo).slice(0, 500) });
      break;
    }
    case 'marcar_etapa': {
      if (g.type !== 'etapas') throw new Error(`"${g.title}" não é uma meta de etapas.`);
      const q = norm(str(a.etapa)); const d = day(a.data, c.today);
      let base = g, s = g.steps.find((x) => norm(x.title) === q) ?? g.steps.find((x) => norm(x.title).includes(q));
      if (!s) {
        if (!a.criar) throw new Error(`Etapa "${a.etapa}" não encontrada. Etapas: ${g.steps.map((x) => x.title).join('; ')}`);
        s = { id: uid(), title: str(a.etapa).slice(0, 200), deadline: null, done_at: null }; base = { ...g, steps: [...g.steps, s] };
      }
      const want = a.concluida !== false;
      next = !!s.done_at === want ? base : toggleStep(base, s.id, d);
      break;
    }
    case 'marcar_habito': {
      if (g.type !== 'habito') throw new Error(`"${g.title}" não é uma meta de hábito.`);
      const d = day(a.data, c.today);
      next = g.days.includes(d) ? g : toggleHabitDay(g, d);
      break;
    }
    case 'registrar_livro': {
      if (g.type !== 'livros') throw new Error(`"${g.title}" não é uma meta de livros.`);
      const t = str(a.titulo); if (!t) throw new Error('Informe o título.');
      const old = g.books.find((b) => norm(b.title) === norm(t));
      const st = (['quero', 'lendo', 'lido'] as const).includes(a.situacao as never) ? (a.situacao as Book['status']) : (old?.status ?? 'lido');
      const rating = Number.isInteger(a.nota) && Number(a.nota) >= 1 && Number(a.nota) <= 5 ? Number(a.nota) : old?.rating ?? null;
      const b: Book = { id: old?.id ?? uid(), title: old?.title ?? t.slice(0, 200), author: str(a.autor) || old?.author || '', pages: Number.isInteger(a.paginas) ? Number(a.paginas) : old?.pages ?? null,
        status: st, started: old?.started ?? null, finished: st === 'lido' ? day(a.terminou_em, c.today) : null, rating: st === 'lido' ? rating : null,
        review: str(a.review) ? str(a.review).slice(0, 4000) : old?.review ?? '', quote: str(a.trecho) ? str(a.trecho).slice(0, 600) : old?.quote ?? '' };
      next = saveBook(g, b, c.today);
      break;
    }
    case 'anotar_na_meta': {
      const t = str(a.texto); if (!t) throw new Error('Texto vazio.');
      next = withLog(g, g, { date: day(a.data, c.today), kind: 'nota', text: t.slice(0, 2000) });
      break;
    }
    default: throw new Error(`Ferramenta desconhecida: ${name}`);
  }
  if (next !== g) await saveGoal(c, row, next);
  const reached = next.done_at && !g.done_at ? ' Topo alcançado!' : '';
  return text(`Atualizado. ${status(next, c.today)}.${reached}`);
}
