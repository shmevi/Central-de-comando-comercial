// Teste do app em MODO SUPABASE, no navegador, sem projeto real:
// as chamadas para https://teste.supabase.co são interceptadas e respondidas por um Supabase simulado
// (Auth + PostgREST em memória, com user_id e RLS simulados).
// Uso: npm run test:supabase   (gera o build em dist-supabase-teste e roda este arquivo)
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4174';
const SB = 'https://teste.supabase.co';
let fails = 0;
const ok = (c, m) => { console.log(`${c ? '✔' : '✘'} ${m}`); if (!c) fails++; };

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const USERS = { 'coord@cppem.com.br': { id: '11111111-1111-4111-8111-111111111111', password: 'Senha123' }, 'outra@cppem.com.br': { id: '22222222-2222-4222-8222-222222222222', password: 'Senha456' } };
const tokenFor = (email) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USERS[email].id, email, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.assinatura`;
const session = (email) => ({ access_token: tokenFor(email), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r-' + email,
  user: { id: USERS[email].id, aud: 'authenticated', role: 'authenticated', email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } });

/** PostgREST em memória: cada linha guarda user_id; o "RLS" filtra pelo usuário do token. */
const db = {}; const calls = []; const storage = new Map(); const fnCalls = [];
const NP = { person: 'e2e00000000000000000000000000001', tasks: 'e2e0db00000000000000000000000001', krs: 'e2e0db00000000000000000000000002', objs: 'e2e0db00000000000000000000000003' };
const EDIT = '2026-11-07T12:00:00.000Z';
const krStatus = {};
const wa = { state: 'missing', sent: [] }; const waCalls = [];
const gc = { users: new Set(), ops: [] };
function notionRead() {
  const people = { type: 'people', ids: [NP.person] };
  const task = (id, title, status, group, prio, due) => ({ id, last_edited_time: EDIT, parent_data_source_id: NP.tasks, archived: false, properties: {
    TAREFA: { type: 'title', text: title }, STATUS: { type: 'status', name: status, group }, PRIORIDADE: { type: 'select', name: prio },
    PRAZO: { type: 'date', start: due, end: null }, 'RESPONSÁVEL': people } });
  return { mode: 'read', gerado_em: EDIT, person_id: NP.person, read: {
    tarefas: [
      { ...task('e2e00000000000000000000000000101', 'Tarefa real do Notion (e2e)', 'Não iniciada', 'to_do', 'Importante e Urgente', '2026-11-10'), body: 'Guru - itallo\nMensalidade - colegio' },
      task('e2e00000000000000000000000000102', 'Outra tarefa real (e2e)', 'Em andamento', 'in_progress', 'Importante e Não Urgente', null),
      { id: 'e2e00000000000000000000000000103', last_edited_time: EDIT, parent_data_source_id: NP.tasks, archived: false, properties: {} }, // de outra pessoa: esqueleto
    ],
    krs: [{ id: 'e2e00000000000000000000000000201', last_edited_time: EDIT, parent_data_source_id: NP.krs, archived: false, properties: {
      'Resultado Chave (KR)': { type: 'title', text: 'KR real do Notion (e2e)' }, Dono: people, 'Objetivo (O)': { type: 'relation', ids: ['e2e00000000000000000000000000301'] },
      Status: { type: 'status', name: krStatus['e2e00000000000000000000000000201'] || 'A caminho', group: 'to_do' }, Meta: { type: 'number', value: 10 }, Atual: { type: 'number', value: 4 },
      'Período': { type: 'date', start: '2026-10-01', end: '2026-12-31' }, Progresso: { type: 'formula', value: 40 } } }],
    objetivos: [{ id: 'e2e00000000000000000000000000301', last_edited_time: EDIT, parent_data_source_id: NP.objs, archived: false, properties: { 'Visão': { type: 'title', text: 'Objetivo real do Notion (e2e)' } } }],
    missing: [], counts: { tarefas: { consulta: 3, rastreadas: 0 }, krs: { consulta: 1, rastreadas: 0 }, objetivos: 1 },
  } };
}
function userFromAuth(h) { try { return JSON.parse(Buffer.from(h.split(' ')[1].split('.')[1], 'base64url').toString()).sub; } catch { return null; } }
let offline = false;
async function handle(route) {
  if (offline) return route.abort('internetdisconnected');
  const req = route.request(); const url = new URL(req.url()); const method = req.method();
  const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  calls.push(`${method} ${url.pathname}`);
  if (url.pathname === '/auth/v1/token') {
    const { email, password } = JSON.parse(req.postData() || '{}');
    if (USERS[email]?.password === password) return json(200, session(email));
    return json(400, { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
  }
  if (url.pathname === '/auth/v1/recover') return json(200, {});
  if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204 });
  if (url.pathname === '/auth/v1/user') return json(200, session('coord@cppem.com.br').user);
  // Storage simulado (buckets privados "branding" e "arquivos"): cada usuário só lê/grava na própria pasta <user_id>/...
  const st = /^\/storage\/v1\/object\/(branding|arquivos)\/?(.*)$/.exec(url.pathname);
  if (st) {
    const uidS = userFromAuth(req.headers()['authorization'] || '');
    if (!uidS) return json(400, { statusCode: '403', error: 'Unauthorized', message: 'JWT required' });
    const bucket = st[1]; const key = (x) => (bucket === 'branding' ? x : `${bucket}:${x}`);
    const path = decodeURIComponent(st[2]);
    if (method === 'DELETE') {
      const { prefixes = [] } = JSON.parse(req.postData() || '{}');
      const removed = prefixes.filter((x) => x.startsWith(uidS + '/') && storage.delete(key(x)));
      return json(200, removed.map((name) => ({ name })));
    }
    if (!path.startsWith(uidS + '/')) return json(400, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' });
    if (method === 'POST' || method === 'PUT') { storage.set(key(path), req.postDataBuffer()); return json(200, { Key: `${bucket}/${path}` }); }
    if (method === 'GET') { const buf = storage.get(key(path)); return buf ? route.fulfill({ status: 200, contentType: bucket === 'branding' ? 'image/png' : 'application/octet-stream', body: buf }) : json(400, { statusCode: '404', error: 'not_found', message: 'Object not found' }); }
  }
  // Edge Function whatsapp simulada: só a primeira conta está liberada; começa sem instância → QR → conectado.
  if (url.pathname === '/functions/v1/whatsapp') {
    const uidW = userFromAuth(req.headers()['authorization'] || '');
    const body = JSON.parse(req.postData() || '{}');
    waCalls.push(body.op);
    if (uidW !== USERS['coord@cppem.com.br'].id) return json(403, { code: 'no_access', error: 'Esta conta não está liberada para o WhatsApp.' });
    const jid = '5581977776666@s.whatsapp.net';
    if (body.op === 'status') return json(200, wa.state === 'open' ? { state: 'open', number: '5581900001111', name: 'Comercial' } : { state: wa.state });
    if (body.op === 'connect') { wa.state = 'connecting'; setTimeout(() => { wa.state = 'open'; }, 1500); return json(200, { state: 'connecting', qr: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' }); }
    if (body.op === 'chats') return json(200, { chats: [{ jid, name: 'Lead Supabase', phone: '5581977776666', isGroup: false, unread: 1, lastAt: Date.now() - 60000, lastText: 'Oi, quero saber da pós', lastFromMe: false, lastType: 'text' }] });
    if (body.op === 'messages') return json(200, { page: 1, pages: 1, messages: [{ id: 'W1', jid, fromMe: false, at: Date.now() - 60000, type: 'text', text: 'Oi, quero saber da pós', status: null, hasMedia: false }, ...wa.sent] });
    if (body.op === 'read') return json(200, { ok: true });
    if (body.op === 'send') { const m = { id: `S${wa.sent.length}`, jid: body.jid, fromMe: true, at: Date.now(), type: 'text', text: body.text, status: 'sent', hasMedia: false }; wa.sent.push(m); return json(200, { message: m }); }
    return json(400, { code: 'bad_request', error: 'Operação desconhecida.' });
  }
  // Edge Function google-calendar simulada: cada usuário tem a própria conexão.
  if (url.pathname === '/functions/v1/google-calendar') {
    const uidG = userFromAuth(req.headers()['authorization'] || '');
    const body = JSON.parse(req.postData() || '{}');
    gc.ops.push(body.op);
    const on = gc.users.has(uidG);
    if (body.op === 'auth_url') return json(200, { url: 'https://accounts.google.com/o/oauth2/v2/auth?state=st-e2e' });
    if (body.op === 'finish') { if (body.state !== 'st-e2e') return json(403, { code: 'bad_state', error: 'Pedido expirado.' }); gc.users.add(uidG); return json(200, { connected: true, account: 'coord@gmail.example' }); }
    if (body.op === 'disconnect') { gc.users.delete(uidG); return json(200, { connected: false }); }
    if (!on) return json(200, { connected: false });
    if (body.op === 'status') return json(200, { connected: true, account: 'coord@gmail.example', lastSyncAt: new Date().toISOString(), needsReconnect: false });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Recife' }).format(new Date());
    return json(200, { connected: true, account: 'coord@gmail.example', pushed: { saved: 0, removed: 0, pending: 0, failed: 0 }, events: body.from ? [{ id: 'g1', date: today, start: '09:00', end: '10:00', title: 'Compromisso do Google (e2e)', allDay: false, free: false, link: 'https://calendar.google.com/e2e' }] : [] });
  }
  // Edge Function notion-sync simulada (modo "read"): só para quem tem vínculo; páginas fictícias de e2e.
  if (url.pathname === '/functions/v1/notion-sync') {
    const uidF = userFromAuth(req.headers()['authorization'] || '');
    fnCalls.push({ uid: uidF, body: JSON.parse(req.postData() || '{}') });
    if (uidF !== USERS['coord@cppem.com.br'].id) return json(403, { error: 'Esta conta ainda não está liberada para ler o Notion. Peça ao administrador para criar o vínculo (tabela notion_access). Nada foi lido.' });
    const body = JSON.parse(req.postData() || '{}');
    if (body.mode === 'push') {
      const st = (db.settings || []).find((x) => x.user_id === uidF);
      if (!st?.notion_write_enabled) return json(403, { error: 'Escrita no Notion não autorizada. Ative "Autorizar escrita no Notion" em Integrações. Nada foi alterado.' });
      const results = body.changes.map((c) => {
        if (c.entity === 'krs' && c.fields.status) krStatus[c.page_id] = c.fields.status;
        const page = notionRead().read[c.entity].find((x) => x.id === c.page_id);
        return { entity: c.entity, page_id: c.page_id, status: 'enviado', written: Object.keys(c.fields), page: { ...page, last_edited_time: '2026-11-08T12:00:00.000Z' } };
      });
      return json(200, { mode: 'push', results });
    }
    return json(200, notionRead());
  }
  const m = /^\/rest\/v1\/([a-z_]+)$/.exec(url.pathname);
  if (!m) return json(404, { message: 'not found' });
  const uid = userFromAuth(req.headers()['authorization'] || '');
  if (!uid) return json(401, { code: 'PGRST301', message: 'JWT required' });
  const table = (db[m[1]] ||= []);
  const mine = table.filter((r) => r.user_id === uid);
  if (method === 'GET') {
    const off = Number(url.searchParams.get('offset') || 0), lim = Number(url.searchParams.get('limit') || 1000);
    return json(200, mine.slice(off, off + lim));
  }
  if (method === 'POST') {
    const body = JSON.parse(req.postData()); const rows = Array.isArray(body) ? body : [body];
    if (rows.some((r) => 'user_id' in r)) return json(403, { code: '42501', message: 'user_id não deve ser enviado' });
    if (m[1] === 'settings' && mine.length) return json(409, { code: '23505', message: 'duplicate key value violates unique constraint' });
    const now = new Date().toISOString();
    const created = rows.map((r) => ({ id: r.id || crypto.randomUUID(), created_at: now, updated_at: now, user_id: uid, ...r }));
    table.push(...created);
    return json(201, Array.isArray(body) ? created : created[0]);
  }
  const id = (url.searchParams.get('id') || '').replace(/^eq\./, '');
  const row = mine.find((r) => r.id === id);
  if (method === 'PATCH') { if (!row) return json(406, { code: 'PGRST116', message: '0 rows' }); Object.assign(row, JSON.parse(req.postData()), { updated_at: new Date().toISOString() }); return json(200, row); }
  if (method === 'DELETE') { if (row) table.splice(table.indexOf(row), 1); return route.fulfill({ status: 204 }); }
  return json(405, {});
}

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
  await ctx.route(`${SB}/**`, handle);
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/400|Failed to load resource|WebSocket/.test(m.text())) errors.push(m.text()); });

  await p.goto(BASE); await p.waitForSelector('text=Entre para continuar');
  ok(await p.locator('text=Criar conta').count() === 0, 'cadastro público escondido (VITE_ALLOW_SIGNUP vazio)');

  await p.fill('input[type=email]', 'coord@cppem.com.br'); await p.fill('input[type=password]', 'errada1');
  await p.click('button:has-text("Entrar")');
  ok(await p.locator('text=E-mail ou senha inválidos.').waitFor({ timeout: 5000 }).then(() => true, () => false), 'senha errada mostra mensagem em português');

  await p.click('text=Esqueci minha senha');
  await p.click('button:has-text("Enviar link")');
  ok(await p.locator('text=você receberá um link').waitFor({ timeout: 5000 }).then(() => true, () => false), '"Esqueci minha senha" envia o pedido de recuperação');
  ok(calls.includes('POST /auth/v1/recover'), 'chamada /auth/v1/recover feita ao Supabase');
  await p.click('text=Voltar para “Entrar”');

  await p.fill('input[type=password]', 'Senha123'); await p.click('button:has-text("Entrar")');
  await p.waitForSelector('#quick-note', { timeout: 10000 });
  ok(true, 'login com senha certa abre a central');
  ok(await p.locator('text=Persistência: Supabase').count() + await p.locator('text=Supabase').count() > 0, 'app indica que está usando o Supabase');
  ok((db.institutions || []).length === 3 && (db.settings || []).length === 1 && (db.tasks || []).length === 0, 'primeiro acesso cria instituições e configurações (sem tarefas)');
  ok((db.institutions || []).every((t) => t.user_id === USERS['coord@cppem.com.br'].id), 'registros gravados com o user_id do usuário logado (definido pelo banco)');

  // criar e recarregar: dados vêm do banco
  await p.fill('#quick-note', 'Nota no Supabase'); await p.click('button[aria-label="Salvar anotação"]'); await p.waitForSelector('text=1 anotação hoje');
  await p.reload(); await p.waitForSelector('text=1 anotação hoje', { timeout: 10000 });
  ok((db.notes || []).some((t) => t.text === 'Nota no Supabase' && t.user_id === USERS['coord@cppem.com.br'].id), 'anotação criada fica no banco e reaparece após recarregar');

  // Logo personalizada no Storage: pasta do usuário, caminho salvo em settings.logo_path, persiste após recarregar
  await p.goto(BASE + '/configuracoes'); await p.waitForSelector('text=Identidade visual');
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await p.setInputFiles('input[aria-label="Arquivo da logo"]', { name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  await p.waitForSelector('text=Logo personalizada em uso.', { timeout: 8000 });
  const uidA = USERS['coord@cppem.com.br'].id;
  const logoPath = (db.settings || []).find((x) => x.user_id === uidA)?.logo_path || '';
  ok(logoPath.startsWith(uidA + '/') && storage.has(logoPath), `logo enviada ao Storage na pasta do usuário (${logoPath})`);
  await p.reload(); await p.waitForSelector('text=Identidade visual');
  ok(await p.locator('aside img[alt="Logo da Central"]').waitFor({ timeout: 8000 }).then(() => true, () => false), 'logo baixada do Storage após recarregar (persistência entre sessões)');

  // Conquista do relatório gravada no banco (report_entries) com o user_id do usuário
  await p.goto(BASE + '/relatorios'); await p.waitForSelector('text=Leitura do período');
  await p.fill('#diario-bordo', 'Conquista no Supabase'); await p.click('button[aria-label="Registrar conquista"]');
  await p.waitForSelector('li:has-text("Conquista no Supabase")');
  ok((db.report_entries || []).some((e) => e.text === 'Conquista no Supabase' && e.user_id === uidA && e.kind === 'conquista'), 'conquista salva em report_entries no Supabase');

  // Disparos e Arquivos no Supabase: registros com o user_id do banco; arquivo no bucket "arquivos" na pasta do usuário
  await p.goto(BASE + '/disparos?aba=orcamento'); await p.waitForSelector('text=Salvar orçamento');
  await p.fill('input[aria-label="Orçamento do mês de CPPEM"]', '500'); await p.fill('input[aria-label="Custo por lead API de CPPEM"]', '0,2');
  await p.locator('form:has(input[aria-label="Orçamento do mês de CPPEM"]) >> button:has-text("Salvar orçamento")').click(); await p.waitForSelector('text=Orçamento de CPPEM salvo.');
  await p.click('role=radio[name="Dia"]'); await p.click('button:has-text("Disparo avulso")');
  await p.locator('role=dialog >> select').first().selectOption({ label: 'CPPEM' });
  await p.fill('role=dialog >> label:has-text("Leads disparados") >> xpath=following-sibling::input', '100');
  await p.click('role=dialog >> button:has-text("Salvar")'); await p.waitForSelector('text=Disparo registrado.');
  const sd = (db.dispatches || [])[0] || {};
  ok((db.dispatch_budgets || []).length === 1 && sd.user_id === uidA && sd.leads === 100 && sd.unit_cost === 0.2 && sd.channel === 'api', 'Supabase: orçamento e disparo gravados com user_id do banco e custo por lead do orçamento');
  await p.goto(BASE + '/arquivos'); await p.waitForSelector('text=Nenhum arquivo');
  await p.setInputFiles('input[aria-label="Escolher arquivos para enviar"]', { name: 'lista.csv', mimeType: 'text/csv', buffer: Buffer.from('a;b\n1;2\n') });
  await p.waitForSelector('text=Arquivo enviado.');
  const sf = (db.files || [])[0] || {};
  ok(sf.user_id === uidA && sf.name === 'lista.csv' && sf.path.startsWith(uidA + '/') && storage.has('arquivos:' + sf.path), `Supabase: arquivo no bucket "arquivos" na pasta do usuário (${sf.path})`);
  const [sdl] = await Promise.all([p.waitForEvent('download'), p.click('button[aria-label="Baixar lista.csv"]')]);
  ok(sdl.suggestedFilename() === 'lista.csv', 'Supabase: baixar arquivo do Storage');

  // Feedback em números no Supabase: lançamento gravado com o user_id do banco, sem conversão/ticket; feedback com snapshot
  await p.goto(BASE + '/equipes'); await p.getByRole('button', { name: 'Pessoa', exact: true }).first().click();
  await p.fill('role=dialog >> label:has-text("Nome") >> xpath=following-sibling::input', 'Pessoa Supabase');
  await p.click('role=dialog >> label:has-text("CPPEM")'); await p.click('role=dialog >> button:has-text("Salvar")'); await p.waitForTimeout(400);
  await p.goto(BASE + '/equipes?aba=numeros&visao=time'); await p.waitForSelector('text=Salvar tudo');
  await p.getByRole('combobox', { name: /^Instituição/ }).first().selectOption({ label: 'CPPEM' }); await p.waitForTimeout(200);
  const nc = p.locator('tr:has-text("Pessoa Supabase")');
  await nc.getByRole('textbox', { name: /^Leads de Pessoa Supabase em/ }).fill('50');
  await nc.getByRole('textbox', { name: /^Vendas de Pessoa Supabase em/ }).fill('10');
  await p.click('button:has-text("Salvar tudo")'); await p.waitForTimeout(500);
  ok(await nc.locator('text=20,0%').count() === 1 && await nc.locator('td:text-is("—")').count() >= 1 && await nc.locator('text=Lançado').count() === 1, 'Supabase: conversão calculada e ticket vazio como "—"');
  const pm = (db.person_metrics || [])[0] || {};
  ok((db.person_metrics || []).length === 1 && pm.user_id === uidA && pm.leads === 50 && pm.revenue === null && !('conversion' in pm) && !('ticket' in pm), 'Supabase: lançamento gravado com user_id do banco e sem campos calculados');
  await p.goto(BASE + '/equipes?aba=feedbacks'); await p.waitForTimeout(300);
  const ent = p.locator('button:has-text("Entrar mesmo assim")'); if (await ent.count()) { await ent.click(); await p.waitForTimeout(200); }
  await p.getByRole('button', { name: 'Feedback', exact: true }).first().click();
  await p.locator('role=dialog >> select').first().selectOption({ label: 'Pessoa Supabase' });
  await p.locator('role=dialog >> select').nth(1).selectOption({ label: 'CPPEM' });
  await p.fill('role=dialog >> label:has-text("Pontos positivos") >> xpath=following-sibling::textarea', 'Feedback com números');
  await p.click('role=dialog >> button:has-text("Salvar")'); await p.waitForTimeout(500);
  const fb = (db.feedbacks || []).find((f) => f.positives === 'Feedback com números');
  ok(!!fb && fb.metrics_snapshot?.months?.length === 1 && fb.metrics_snapshot.months[0].leads === 50 && !('conversion' in fb.metrics_snapshot.months[0]), 'Supabase: feedback salvo com os números congelados (só valores digitados)');
  // WhatsApp: conectar pelo QR → conversas → enviar (tudo pela Edge Function, nada gravado em tabela)
  await p.goto(BASE + '/whatsapp'); await p.waitForSelector('text=Conectar o seu WhatsApp');
  await p.click('button:has-text("Conectar WhatsApp")');
  ok(await p.locator('img[alt="QR code para conectar o WhatsApp"]').waitFor({ timeout: 5000 }).then(() => true, () => false), 'Supabase: WhatsApp mostra o QR code');
  ok(await p.locator('section[aria-label="Conversas"] >> text=Lead Supabase').waitFor({ timeout: 10000 }).then(() => true, () => false), 'Supabase: depois de ler o QR, aparecem as conversas');
  ok(await p.locator('text=Conectado · +55 81 90000-1111').count() === 1, 'Supabase: mostra o número conectado');
  await p.click('button[aria-label^="Lead Supabase"]'); await p.waitForSelector('text=Oi, quero saber da pós >> nth=1');
  await p.fill('#wa-texto', 'Olá! Te mando a grade.'); await p.keyboard.press('Enter');
  ok(await p.locator('[role="log"] >> text=Olá! Te mando a grade.').waitFor({ timeout: 5000 }).then(() => true, () => false) && wa.sent.length === 1, 'Supabase: mensagem enviada pela função');
  ok(waCalls.includes('read') && !Object.keys(db).some((t) => /wa_|whats/.test(t)), 'Supabase: marca como lida e não grava mensagens em tabela');
  await p.goto(BASE + '/'); await p.waitForSelector('#quick-note');

  // Google Agenda: conectar → autorizar (simulado) → voltar → ver o evento na Agenda → desconectar
  await ctx.route('https://accounts.google.com/**', (r) => r.fulfill({ status: 302, headers: { Location: `${BASE}/configuracoes#google_code=c-e2e&google_state=st-e2e` } }));
  await p.goto(BASE + '/configuracoes'); await p.click('button:has-text("Conectar Google Agenda")');
  ok(await p.locator('text=Conectado como').waitFor({ timeout: 8000 }).then(() => true, () => false), 'Google Agenda: conecta e volta para a Central');
  ok(!(await p.url()).includes('google_code'), 'Google Agenda: o código sai da barra de endereço');
  await p.goto(BASE + '/agenda');
  ok(await p.locator('text=Compromisso do Google (e2e) >> visible=true').first().waitFor({ timeout: 8000 }).then(() => true, () => false), 'Google Agenda: evento do Google aparece na Agenda');
  await p.goto(BASE + '/reunioes');
  ok(await p.locator('main li:has-text("Compromisso do Google (e2e)")').waitFor({ timeout: 8000 }).then(() => true, () => false), 'Google Agenda: compromisso aparece em Reuniões');
  // Automática: em qualquer tela e, com a Central aberta, de tempos em tempos.
  const syncs = () => gc.ops.filter((o) => o === 'sync').length;
  const until = async (fn) => { for (let i = 0; i < 80 && !fn(); i++) await new Promise((r) => setTimeout(r, 100)); return fn(); };
  const p2 = await ctx.newPage(); await p2.clock.install();
  let before = syncs(); await p2.goto(BASE + '/'); await p2.waitForSelector('#quick-note');
  ok(await until(() => syncs() > before), 'Google Agenda: sincroniza sozinho também fora da Agenda');
  await p2.waitForTimeout(2500); before = syncs(); await p2.clock.fastForward('05:05');
  ok(await until(() => syncs() > before), 'Google Agenda: sincroniza sozinho a cada 5 minutos');
  await p2.close();
  await p.goto(BASE + '/configuracoes'); await p.click('button:has-text("Desconectar")'); await p.click('[role=dialog] button:has-text("Desconectar")');
  ok(await p.locator('button:has-text("Conectar Google Agenda")').waitFor({ timeout: 8000 }).then(() => true, () => false), 'Google Agenda: desconecta');
  await p.goto(BASE + '/'); await p.waitForSelector('#quick-note');

  // sem sinal (servidor inacessível): abre com a cópia do aparelho, guarda alterações e envia ao voltar
  offline = true;
  await p.reload(); await p.waitForSelector('#quick-note', { timeout: 15000 });
  ok(await p.locator('text=1 anotação hoje').waitFor({ timeout: 8000 }).then(() => true, () => false), 'offline: abre e mostra os dados salvos no aparelho');
  ok(await p.locator('[role=status]:has-text("Sem conexão"), [role=status]:has-text("não está chegando ao servidor")').first().waitFor({ timeout: 25000 }).then(() => true, () => false), 'offline: aviso de sem conexão aparece');
  await p.fill('#quick-note', 'Nota sem sinal'); await p.click('button[aria-label="Salvar anotação"]');
  ok(await p.locator('text=2 anotações hoje').waitFor({ timeout: 5000 }).then(() => true, () => false), 'offline: nova anotação aparece na hora');
  ok(!(db.notes || []).some((t) => t.text === 'Nota sem sinal'), 'offline: nada chega ao banco enquanto não há conexão');
  offline = false;
  await p.click('button:has-text("Tentar de novo")');
  ok(await p.waitForFunction(() => true).then(async () => { for (let i = 0; i < 40; i++) { if ((db.notes || []).some((t) => t.text === 'Nota sem sinal')) return true; await p.waitForTimeout(250); } return false; }), 'conexão volta: anotação feita sem sinal é enviada ao banco');
  const sent = (db.notes || []).filter((t) => t.text === 'Nota sem sinal');
  ok(sent.length === 1 && /^[0-9a-f-]{36}$/.test(sent[0].id), 'enviada uma única vez, com o id criado no aparelho');
  ok(await p.locator('[role=status]:has-text("Sem conexão")').waitFor({ state: 'detached', timeout: 8000 }).then(() => true, () => false), 'aviso some quando a conexão volta');
  await p.reload(); await p.waitForSelector('text=2 anotações hoje', { timeout: 10000 });
  ok(true, 'após recarregar com conexão, os dados vêm do banco');

  // sessão persiste entre recargas; sair volta para o login
  await p.click('button:has-text("Sair")'); await p.waitForSelector('text=Entre para continuar');
  ok(true, 'sair volta para a tela de login');

  // outro usuário não vê os dados do primeiro
  await p.fill('input[type=email]', 'outra@cppem.com.br'); await p.fill('input[type=password]', 'Senha456'); await p.click('button:has-text("Entrar")');
  await p.waitForSelector('#quick-note', { timeout: 10000 });
  ok(await p.locator('text=1 anotação hoje').count() === 0, 'segundo usuário não vê anotações do primeiro');
  await p.goto(BASE + '/arquivos'); await p.waitForTimeout(600);
  ok(await p.locator('text=lista.csv').count() === 0, 'segundo usuário não vê arquivos do primeiro');
  ok(await p.locator('aside img[alt="Logo da Central"]').count() === 0, 'segundo usuário não herda a logo do primeiro');
  await p.goto(BASE + '/relatorios'); await p.waitForSelector('text=Leitura do período');
  ok(await p.locator('text=Conquista no Supabase').count() === 0, 'segundo usuário não vê conquistas do primeiro');
  await p.goto(BASE + '/whatsapp');
  ok(await p.locator('text=não está liberada para o WhatsApp').waitFor({ timeout: 5000 }).then(() => true, () => false), 'segundo usuário (sem liberação) não vê o WhatsApp');

  // link de recuperação de senha do e-mail → tela "Defina sua senha" → app
  await p.click('button:has-text("Sair")'); await p.waitForSelector('text=Entre para continuar');
  const s1 = session('coord@cppem.com.br');
  await p.goto(`${BASE}/#access_token=${s1.access_token}&refresh_token=${s1.refresh_token}&expires_in=3600&expires_at=${s1.expires_at}&token_type=bearer&type=recovery`);
  ok(await p.locator('text=Defina sua senha').waitFor({ timeout: 8000 }).then(() => true, () => false), 'link de recuperação abre a tela "Defina sua senha"');
  await p.fill('label:has-text("Nova senha") >> xpath=following-sibling::input', 'curta');
  await p.click('button:has-text("Salvar senha e entrar")');
  ok(await p.locator('text=ao menos 8 caracteres').isVisible(), 'senha fraca é recusada');
  await p.fill('label:has-text("Nova senha") >> xpath=following-sibling::input', 'NovaSenha2026');
  await p.fill('label:has-text("Repita a nova senha") >> xpath=following-sibling::input', 'NovaSenha2026');
  await p.click('button:has-text("Salvar senha e entrar")');
  await p.waitForSelector('#quick-note', { timeout: 10000 });
  ok(calls.includes('PUT /auth/v1/user'), 'nova senha enviada ao Supabase (updateUser) e app liberado');

  ok(errors.length === 0, `sem erros no console nem violações de CSP (${errors.slice(0, 3).join(' | ')})`);
  await b.close();
  console.log(fails ? `\n${fails} falha(s)` : '\nTudo certo');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
