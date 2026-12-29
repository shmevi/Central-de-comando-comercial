// GERADO por scripts/build-mcp.mjs a partir de src/integrations/mcp/server.ts. Não edite à mão: rode `npm run build:mcp`.
// Edge Function `central-mcp` (servidor MCP da Central). Publicar com "Verify JWT" DESLIGADO: a função confere a chave pessoal sozinha.
// src/lib/time.ts
function addDays(iso, n) {
  const d = /* @__PURE__ */ new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// src/features/goals/model.ts
var uid = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36);
var clamp = (v) => Math.max(0, Math.min(1, v));
var days = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
function emptyGoal(today, type = "valor") {
  return { title: "", area: "Finan\xE7as", type, why: "", created: today, deadline: null, start: 0, target: type === "livros" ? 12 : 0, current: 0, unit: type === "valor" ? "R$" : "", per_week: 3, days: [], steps: [], books: [], camps: defaultCamps(), log: [], done_at: null };
}
var defaultCamps = () => [{ pct: 0.25, name: "" }, { pct: 0.5, name: "" }, { pct: 0.75, name: "" }];
function habitTotal(g) {
  if (!g.deadline) return g.per_week * 12;
  return Math.max(1, Math.ceil((days(g.created, g.deadline) + 1) / 7) * g.per_week);
}
function progress(g) {
  switch (g.type) {
    case "valor":
      return g.target === g.start ? g.current === g.target ? 1 : 0 : clamp((g.current - g.start) / (g.target - g.start));
    case "etapas":
      return g.steps.length ? g.steps.filter((s) => s.done_at).length / g.steps.length : 0;
    case "habito":
      return clamp(g.days.length / habitTotal(g));
    case "livros":
      return g.target > 0 ? clamp(g.books.filter((b) => b.status === "lido").length / g.target) : 0;
  }
}
function pace(g, today) {
  const p = progress(g);
  if (p >= 1) return { status: "topo", expected: 1, forecast: g.done_at };
  if (!g.deadline) return { status: "sem_prazo", expected: null, forecast: null };
  if (days(g.created, today) < 14) return { status: "inicio", expected: null, forecast: null };
  const total = Math.max(1, days(g.created, g.deadline)), gone = clamp(days(g.created, today) / total);
  const elapsed = Math.max(1, days(g.created, today));
  const forecast = p > 0 ? addDays(g.created, Math.round(elapsed / p)) : null;
  const status2 = p >= gone + 0.05 ? "adiantado" : p >= gone - 0.05 ? "no_ritmo" : "atencao";
  return { status: status2, expected: gone, forecast };
}
var PACE_LABEL = { topo: "Topo alcan\xE7ado", no_ritmo: "No ritmo", adiantado: "Adiantado", atencao: "Abaixo do ritmo", sem_prazo: "Sem prazo", inicio: "Come\xE7ando" };
function campsReached(before, after, camps) {
  return camps.filter((c) => before < c.pct && after >= c.pct);
}
function withLog(prev, next, entry) {
  const before = progress(prev), after = progress(next);
  const log = [...next.log, { ...entry, id: uid() }];
  for (const c of campsReached(before, after, next.camps)) log.push({ id: uid(), date: entry.date, kind: "nota", text: `Acampamento ${Math.round(c.pct * 100)}%${c.name ? ` \xB7 ${c.name}` : ""}` });
  const reached = after >= 1 && before < 1;
  if (reached) log.push({ id: uid(), date: entry.date, kind: "nota", text: "Topo alcan\xE7ado" });
  return { ...next, log, done_at: reached ? entry.date : after >= 1 ? next.done_at : null };
}
function addProgress(g, o) {
  const current = o.mode === "somar" ? g.current + o.value : o.value;
  const delta = current - g.current;
  return withLog(g, { ...g, current }, { date: o.date, kind: "avanco", value: delta, text: o.text, confidence: o.confidence, next: o.next });
}
function toggleStep(g, id, date) {
  const s = g.steps.find((x) => x.id === id);
  if (!s) return g;
  const steps = g.steps.map((x) => x.id === id ? { ...x, done_at: x.done_at ? null : date } : x);
  return withLog(g, { ...g, steps }, { date, kind: "etapa", text: s.done_at ? `Etapa reaberta: ${s.title}` : `Etapa conclu\xEDda: ${s.title}` });
}
function toggleHabitDay(g, day2) {
  const has = g.days.includes(day2);
  const next = { ...g, days: has ? g.days.filter((d) => d !== day2) : [...g.days, day2].sort() };
  return has ? { ...next, log: next.log, done_at: progress(next) >= 1 ? next.done_at : null } : withLog(g, next, { date: day2, kind: "habito", text: "Feito" });
}
function saveBook(g, b, date) {
  const old = g.books.find((x) => x.id === b.id);
  const books = old ? g.books.map((x) => x.id === b.id ? b : x) : [...g.books, b];
  const justRead = b.status === "lido" && old?.status !== "lido";
  const next = { ...g, books };
  return justRead ? withLog(g, next, { date: b.finished ?? date, kind: "livro", text: `Lido: ${b.title}${b.rating ? ` \xB7 nota ${b.rating}` : ""}` }) : { ...next, done_at: progress(next) >= 1 ? g.done_at : null };
}
function bookStats(g) {
  const read = g.books.filter((b) => b.status === "lido");
  const rated = read.filter((b) => b.rating);
  return { read: read.length, reading: g.books.filter((b) => b.status === "lendo").length, avg: rated.length ? rated.reduce((s, b) => s + (b.rating ?? 0), 0) / rated.length : null, pages: read.reduce((s, b) => s + (b.pages ?? 0), 0) };
}
function heightLabel(g) {
  const n = (v) => g.unit === "R$" ? v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }) : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}${g.unit ? ` ${g.unit}` : ""}`;
  switch (g.type) {
    case "valor":
      return `${n(g.current)} de ${n(g.target)}`;
    case "etapas":
      return `${g.steps.filter((s) => s.done_at).length} de ${g.steps.length} etapas`;
    case "habito":
      return `${g.days.length} de ${habitTotal(g)} vezes`;
    case "livros":
      return `${bookStats(g).read} de ${g.target} livros`;
  }
}

// src/integrations/mcp/server.ts
var isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
var str = (x) => typeof x === "string" ? x.trim() : "";
var KINDS = ["conquista", "destaque", "pendencia", "anotacao", "prioridade"];
var TOKEN_RE = /^ccm_[A-Za-z0-9_-]{32,64}$/;
var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
var PROTOCOL = "2025-06-18";
var recifeToday = (nowMs) => new Date(nowMs - 3 * 36e5).toISOString().slice(0, 10);
var addDays2 = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
var nextMonday = (d) => {
  const wd = (/* @__PURE__ */ new Date(`${d}T12:00:00Z`)).getUTCDay();
  return addDays2(d, wd === 0 ? 1 : 8 - wd);
};
var norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function normalizeKind(x) {
  const s = norm(str(x));
  if (s.startsWith("conquist")) return "conquista";
  if (s.startsWith("destaq")) return "destaque";
  if (s.startsWith("pendenc")) return "pendencia";
  if (s.startsWith("prioridad")) return "prioridade";
  if (s.startsWith("anotac") || s.startsWith("nota")) return "anotacao";
  return null;
}
var validDate = (d) => DATE_RE.test(d) && (/* @__PURE__ */ new Date(`${d}T12:00:00Z`)).toISOString().slice(0, 10) === d;
async function sha256Hex(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
var S = (props, required = []) => ({ type: "object", properties: props, required, additionalProperties: false });
var META = { type: "string", description: "Id da meta (de listar_metas) ou parte do nome dela." };
var DATA = { type: "string", description: "AAAA-MM-DD. Opcional: padr\xE3o \xE9 hoje (hor\xE1rio de Recife)." };
var TOOLS = [
  {
    name: "registrar_no_diario",
    description: "Grava um ou mais registros no Di\xE1rio de bordo (Relat\xF3rios da Central). Use um registro por fato, com frase curta e objetiva. N\xE3o invente n\xFAmeros.",
    inputSchema: S({ registros: { type: "array", maxItems: 20, items: S({ tipo: { type: "string", enum: KINDS, description: "conquista = resultado alcan\xE7ado; destaque = algo ou algu\xE9m que se destacou; pendencia = ficou para depois; prioridade = foco da pr\xF3xima semana (vai para a segunda seguinte); anotacao = contexto" }, texto: { type: "string", maxLength: 4e3 }, data: DATA }, ["tipo", "texto"]) } }, ["registros"])
  },
  {
    name: "listar_diario",
    description: "Lista o que j\xE1 est\xE1 no Di\xE1rio de bordo num per\xEDodo (para resumir ou n\xE3o repetir).",
    inputSchema: S({ inicio: { type: "string", description: "AAAA-MM-DD (padr\xE3o: 7 dias atr\xE1s)" }, fim: { type: "string", description: "AAAA-MM-DD (padr\xE3o: pr\xF3xima segunda)" } })
  },
  { name: "listar_metas", description: "Lista as metas pessoais com tipo, progresso, ritmo, etapas pendentes e livros. Use antes de atualizar uma meta.", inputSchema: S({}) },
  {
    name: "registrar_avanco",
    description: 'Meta do tipo valor (de um n\xFAmero a outro): registra um avan\xE7o. modo "somar" soma ao atual; "total" informa o novo total.',
    inputSchema: S({ meta: META, valor: { type: "number" }, modo: { type: "string", enum: ["somar", "total"] }, texto: { type: "string", description: "O que foi feito" }, confianca: { type: "integer", minimum: 1, maximum: 5 }, proximo_passo: { type: "string" }, data: DATA }, ["meta", "valor"])
  },
  {
    name: "marcar_etapa",
    description: "Meta do tipo etapas: marca uma etapa como conclu\xEDda (ou reabre com concluida=false). Se a etapa n\xE3o existir e criar=true, cria a etapa.",
    inputSchema: S({ meta: META, etapa: { type: "string", description: "Nome (ou parte) da etapa" }, concluida: { type: "boolean" }, criar: { type: "boolean" }, data: DATA }, ["meta", "etapa"])
  },
  { name: "marcar_habito", description: "Meta do tipo h\xE1bito: marca o dia como feito.", inputSchema: S({ meta: META, data: DATA }, ["meta"]) },
  {
    name: "registrar_livro",
    description: "Meta de livros: adiciona ou atualiza um livro (pelo t\xEDtulo), com situa\xE7\xE3o, nota de 1 a 5 e review.",
    inputSchema: S({ meta: META, titulo: { type: "string" }, autor: { type: "string" }, situacao: { type: "string", enum: ["quero", "lendo", "lido"] }, nota: { type: "integer", minimum: 1, maximum: 5 }, review: { type: "string" }, paginas: { type: "integer" }, trecho: { type: "string" }, terminou_em: DATA }, ["meta", "titulo"])
  },
  { name: "anotar_na_meta", description: "Escreve uma anota\xE7\xE3o no di\xE1rio da meta (sem mudar o progresso).", inputSchema: S({ meta: META, texto: { type: "string" }, data: DATA }, ["meta", "texto"]) }
];
var CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, mcp-session-id, mcp-protocol-version", "Access-Control-Allow-Methods": "POST, GET, OPTIONS, DELETE" };
var resp = (status2, body) => new Response(body === void 0 ? null : JSON.stringify(body), { status: status2, headers: { ...CORS, "content-type": "application/json; charset=utf-8" } });
var rpcOk = (id, result) => ({ jsonrpc: "2.0", id: id ?? null, result });
var rpcErr = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
var text = (t, isError = false) => ({ content: [{ type: "text", text: t }], isError });
async function handleMcp(req, deps) {
  const f = deps.fetch ?? fetch;
  const env = (k) => deps.env(k)?.trim() || "";
  const nowMs = (deps.now ?? Date.now)();
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method === "GET") return resp(405, { error: "Use POST (MCP Streamable HTTP)." });
  if (req.method === "DELETE") return resp(200, {});
  if (req.method !== "POST") return resp(405, {});
  const sbUrl = env("SUPABASE_URL").replace(/\/+$/, ""), service = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!sbUrl || !service) return resp(500, rpcErr(null, -32603, "Fun\xE7\xE3o sem configura\xE7\xE3o do Supabase."));
  const token = new URL(req.url).pathname.split("/").filter(Boolean).pop() ?? "";
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const key = TOKEN_RE.test(token) ? token : TOKEN_RE.test(bearer) ? bearer : "";
  if (!key) return resp(401, rpcErr(null, -32001, "Chave ausente. Gere em Configura\xE7\xF5es \u203A Conex\xE3o com IA e use o endere\xE7o completo."));
  const H = { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json" };
  const db = (path, init = {}) => f(`${sbUrl}/rest/v1/${path}`, { ...init, headers: { ...H, ...init.headers ?? {} } });
  const rows = await db(`ai_tokens?token_hash=eq.${await sha256Hex(key)}&select=user_id`).then((r) => r.ok ? r.json() : []).catch(() => []);
  const uid_ = str(rows[0]?.user_id);
  if (!uid_) return resp(401, rpcErr(null, -32001, "Chave n\xE3o reconhecida (trocada ou desconectada). Gere outra em Configura\xE7\xF5es \u203A Conex\xE3o com IA."));
  void db(`ai_tokens?user_id=eq.${uid_}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ last_used_at: new Date(nowMs).toISOString() }) }).catch(() => null);
  const body = await req.json().catch(() => null);
  if (!body) return resp(400, rpcErr(null, -32700, "JSON inv\xE1lido."));
  const today = recifeToday(nowMs);
  const handleOne = async (m) => {
    if (m.id === void 0) return null;
    switch (m.method) {
      case "initialize":
        return rpcOk(m.id, {
          protocolVersion: str(m.params?.protocolVersion) || PROTOCOL,
          capabilities: { tools: {} },
          serverInfo: { name: "central-de-comando", version: "1.0.0" },
          instructions: "Central de Comando Comercial: use registrar_no_diario para o Di\xE1rio de bordo e as ferramentas de meta para as metas pessoais. Chame listar_metas antes de atualizar uma meta. Confirme com a pessoa antes de gravar quando n\xE3o tiver certeza."
        });
      case "ping":
        return rpcOk(m.id, {});
      case "tools/list":
        return rpcOk(m.id, { tools: TOOLS });
      case "tools/call": {
        const name = str(m.params?.name), args = isObj(m.params?.arguments) ? m.params.arguments : {};
        try {
          return rpcOk(m.id, await callTool(name, args, { db, uid: uid_, today }));
        } catch (e) {
          return rpcOk(m.id, text(e.message, true));
        }
      }
      default:
        return rpcErr(m.id, -32601, `M\xE9todo n\xE3o suportado: ${m.method}`);
    }
  };
  if (Array.isArray(body)) {
    const out2 = (await Promise.all(body.map(handleOne))).filter(Boolean);
    return out2.length ? resp(200, out2) : resp(202);
  }
  const out = await handleOne(body);
  return out ? resp(200, out) : resp(202);
}
async function loadGoals(c) {
  const r = await c.db(`goals?user_id=eq.${c.uid}&select=id,data&order=created_at.asc`);
  if (!r.ok) throw new Error(r.status === 404 ? "Falta aplicar a migration 0020 no Supabase." : "N\xE3o foi poss\xEDvel ler as metas.");
  return (await r.json()).map((x) => ({ id: str(x.id), g: { ...emptyGoal(c.today), ...x.data } }));
}
function findGoal(list, q) {
  const byId = list.find((x) => x.id === q);
  if (byId) return byId;
  const n = norm(q);
  const hits = list.filter((x) => norm(x.g.title).includes(n));
  if (hits.length === 1) return hits[0];
  if (!hits.length) throw new Error(`Nenhuma meta encontrada para "${q}". Use listar_metas.`);
  throw new Error(`Mais de uma meta combina com "${q}": ${hits.map((h) => h.g.title).join("; ")}. Seja mais espec\xEDfico.`);
}
async function saveGoal(c, row, g) {
  const r = await c.db(`goals?id=eq.${row.id}&user_id=eq.${c.uid}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ data: g }) });
  if (!r.ok) throw new Error("O banco recusou a atualiza\xE7\xE3o da meta.");
}
var day = (x, today, allowFuture = false) => {
  const d = str(x);
  if (!d) return today;
  if (!validDate(d)) throw new Error("Data deve ser AAAA-MM-DD.");
  if (!allowFuture && d > today) throw new Error("Data no futuro.");
  return d;
};
var status = (g, today) => `${g.title}: ${Math.round(progress(g) * 100)}% (${heightLabel(g)}) \xB7 ${PACE_LABEL[pace(g, today).status]}${g.done_at ? " \xB7 topo alcan\xE7ado" : ""}`;
async function callTool(name, a, c) {
  if (name === "registrar_no_diario") {
    const list = Array.isArray(a.registros) ? a.registros : [];
    if (!list.length || list.length > 20) throw new Error("Envie de 1 a 20 registros.");
    const rows = list.map((r2, i) => {
      if (!isObj(r2)) throw new Error(`Registro ${i + 1}: formato inv\xE1lido.`);
      const kind = normalizeKind(r2.tipo);
      if (!kind) throw new Error(`Registro ${i + 1}: tipo deve ser ${KINDS.join(", ")}.`);
      const t = str(r2.texto);
      if (!t) throw new Error(`Registro ${i + 1}: texto vazio.`);
      const d = kind === "prioridade" ? nextMonday(day(r2.data, c.today, true)) : day(r2.data, c.today);
      return { user_id: c.uid, kind, text: t.slice(0, 4e3), date: d, institution_id: null };
    });
    const r = await c.db("report_entries", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(rows) });
    if (!r.ok) throw new Error("O banco recusou a grava\xE7\xE3o no di\xE1rio.");
    return text(`Gravado no Di\xE1rio de bordo:
${rows.map((x) => `- ${x.kind} (${x.date}): ${x.text}`).join("\n")}`);
  }
  if (name === "listar_diario") {
    const ini = str(a.inicio) || addDays2(c.today, -7), fim = str(a.fim) || nextMonday(c.today);
    if (!validDate(ini) || !validDate(fim)) throw new Error("Datas no formato AAAA-MM-DD.");
    const r = await c.db(`report_entries?user_id=eq.${c.uid}&date=gte.${ini}&date=lte.${fim}&select=date,kind,text&order=date.asc,created_at.asc&limit=300`);
    if (!r.ok) throw new Error("N\xE3o foi poss\xEDvel ler o di\xE1rio.");
    const list = await r.json();
    return text(list.length ? `Di\xE1rio de ${ini} a ${fim}:
${list.map((x) => `- ${x.date} \xB7 ${x.kind}: ${x.text}`).join("\n")}` : `Nada no di\xE1rio de ${ini} a ${fim}.`);
  }
  const goals = await loadGoals(c);
  if (name === "listar_metas") {
    if (!goals.length) return text("Nenhuma meta cadastrada.");
    return text(goals.map(({ id, g: g2 }) => {
      const extra = g2.type === "etapas" ? `
  etapas pendentes: ${g2.steps.filter((s) => !s.done_at).map((s) => s.title).join("; ") || "nenhuma"}` : g2.type === "livros" ? `
  livros: ${g2.books.map((b) => `${b.title} [${b.status}${b.rating ? `, nota ${b.rating}` : ""}]`).join("; ") || "nenhum"}` : g2.type === "habito" ? `
  ${g2.per_week}x por semana` : "";
      return `- [${id}] (${g2.type}, ${g2.area}) ${status(g2, c.today)}${g2.deadline ? ` \xB7 prazo ${g2.deadline}` : ""}${extra}`;
    }).join("\n"));
  }
  const row = findGoal(goals, str(a.meta));
  const g = row.g;
  let next;
  switch (name) {
    case "registrar_avanco": {
      if (g.type !== "valor") throw new Error(`"${g.title}" \xE9 do tipo ${g.type}; registrar_avanco \xE9 para metas de valor.`);
      const v = Number(a.valor);
      if (!Number.isFinite(v)) throw new Error("valor deve ser um n\xFAmero.");
      next = addProgress(g, { date: day(a.data, c.today), mode: a.modo === "total" ? "total" : "somar", value: v, text: str(a.texto).slice(0, 2e3), confidence: Number.isInteger(a.confianca) ? Number(a.confianca) : null, next: str(a.proximo_passo).slice(0, 500) });
      break;
    }
    case "marcar_etapa": {
      if (g.type !== "etapas") throw new Error(`"${g.title}" n\xE3o \xE9 uma meta de etapas.`);
      const q = norm(str(a.etapa));
      const d = day(a.data, c.today);
      let base = g, s = g.steps.find((x) => norm(x.title) === q) ?? g.steps.find((x) => norm(x.title).includes(q));
      if (!s) {
        if (!a.criar) throw new Error(`Etapa "${a.etapa}" n\xE3o encontrada. Etapas: ${g.steps.map((x) => x.title).join("; ")}`);
        s = { id: uid(), title: str(a.etapa).slice(0, 200), deadline: null, done_at: null };
        base = { ...g, steps: [...g.steps, s] };
      }
      const want = a.concluida !== false;
      next = !!s.done_at === want ? base : toggleStep(base, s.id, d);
      break;
    }
    case "marcar_habito": {
      if (g.type !== "habito") throw new Error(`"${g.title}" n\xE3o \xE9 uma meta de h\xE1bito.`);
      const d = day(a.data, c.today);
      next = g.days.includes(d) ? g : toggleHabitDay(g, d);
      break;
    }
    case "registrar_livro": {
      if (g.type !== "livros") throw new Error(`"${g.title}" n\xE3o \xE9 uma meta de livros.`);
      const t = str(a.titulo);
      if (!t) throw new Error("Informe o t\xEDtulo.");
      const old = g.books.find((b2) => norm(b2.title) === norm(t));
      const st = ["quero", "lendo", "lido"].includes(a.situacao) ? a.situacao : old?.status ?? "lido";
      const rating = Number.isInteger(a.nota) && Number(a.nota) >= 1 && Number(a.nota) <= 5 ? Number(a.nota) : old?.rating ?? null;
      const b = {
        id: old?.id ?? uid(),
        title: old?.title ?? t.slice(0, 200),
        author: str(a.autor) || old?.author || "",
        pages: Number.isInteger(a.paginas) ? Number(a.paginas) : old?.pages ?? null,
        status: st,
        started: old?.started ?? null,
        finished: st === "lido" ? day(a.terminou_em, c.today) : null,
        rating: st === "lido" ? rating : null,
        review: str(a.review) ? str(a.review).slice(0, 4e3) : old?.review ?? "",
        quote: str(a.trecho) ? str(a.trecho).slice(0, 600) : old?.quote ?? ""
      };
      next = saveBook(g, b, c.today);
      break;
    }
    case "anotar_na_meta": {
      const t = str(a.texto);
      if (!t) throw new Error("Texto vazio.");
      next = withLog(g, g, { date: day(a.data, c.today), kind: "nota", text: t.slice(0, 2e3) });
      break;
    }
    default:
      throw new Error(`Ferramenta desconhecida: ${name}`);
  }
  if (next !== g) await saveGoal(c, row, next);
  const reached = next.done_at && !g.done_at ? " Topo alcan\xE7ado!" : "";
  return text(`Atualizado. ${status(next, c.today)}.${reached}`);
}

// entry.ts
Deno.serve((req) => handleMcp(req, { env: (k) => Deno.env.get(k) }));
