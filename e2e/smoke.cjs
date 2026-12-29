// Teste de fumaça E2E: node e2e/smoke.cjs [baseURL]  (requer `npm run dev` ativo)
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:5173';
const ROUTES = ['/', '/rotina', '/agenda', '/disparos', '/disparos?aba=rotina', '/disparos?aba=orcamento', '/disparos?aba=graficos', '/arquivos', '/equipes', '/equipes?aba=numeros', '/equipes?aba=ligacoes', '/treinamentos', '/reunioes', '/projetos', '/relatorios', '/senhas', '/metas', '/configuracoes'];
let fails = 0;
const recifeToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Recife' }).format(new Date());
const isoMinusDays = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
/** Registra o valor do 1º campo (input/textarea) de cada diálogo NO MOMENTO em que ele aparece na tela. */
const watchFirstPaint = (p, sel) => p.evaluate((sel) => {
  window.__firstValues = [];
  const obs = new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) { const f = n.querySelector?.(sel); if (f) window.__firstValues.push(f.value); } });
  obs.observe(document.body, { childList: true, subtree: true });
}, sel);
const firstPaint = (p) => p.evaluate(() => window.__firstValues);
const ok = (c, m) => { console.log(`${c ? '✔' : '✘'} ${m}`); if (!c) fails++; };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  // Qualquer violação da Content-Security-Policy aparece como erro de console e reprova o teste.
  const csp = (await (await fetch(BASE + '/')).headers.get('content-security-policy')) || '';
  console.log(csp ? '• rodando com Content-Security-Policy de produção' : '• rodando sem CSP (servidor de desenvolvimento)');
  await p.goto(BASE); await p.waitForSelector('#quick-note');

  // Tela Hoje: sem tarefas nem Missão do dia; anotação rápida salva
  ok(await p.locator('text=Missão do dia').count() === 0 && await p.locator('[aria-label="Resumo das tarefas"]').count() === 0, 'Hoje sem tarefas e sem Missão do dia');
  await p.fill('#quick-note', 'Nota E2E de acompanhamento'); await p.click('button[aria-label="Salvar anotação"]');
  await p.waitForSelector('text=1 anotação hoje');
  ok(true, 'anotação rápida salva na tela Hoje');
  await p.click('button[aria-label^="Marcar como feita: Nota E2E"]');
  ok(await p.locator('button[aria-pressed="true"][aria-label^="Desmarcar: Nota E2E"]').waitFor({ timeout: 3000 }).then(() => true, () => false), 'anotação marcada como feita (fica riscada, não some)');
  await p.click('button[aria-label^="Desmarcar: Nota E2E"]');

  // Nenhuma tarefa inicial é criada no primeiro acesso
  ok(await p.evaluate(() => JSON.parse(localStorage.getItem('ccc:v1:tasks') || '[]').length) === 0, 'primeiro acesso não cria tarefas');

  // Módulos removidos da interface: sem menu e sem rota (os dados no banco não são tocados)
  for (const r of ['/recrutamento', '/sistemas', '/tarefas', '/okrs', '/integracoes']) {
    await p.goto(BASE + r); await p.waitForTimeout(300);
    ok(await p.locator('text=Página não encontrada').count() === 1, `${r} não existe mais na interface`);
  }
  await p.goto(BASE + '/');
  ok(await p.locator('nav >> text=Recrutamento').count() === 0 && await p.locator('nav >> text=Sistemas e Melhorias').count() === 0, 'menu sem Recrutamento e Sistemas e Melhorias');
  ok(await p.locator('nav a:text-is("Tarefas"), nav a:text-is("OKRs"), nav a:text-is("Integrações")').count() === 0, 'menu sem Tarefas, OKRs e Integrações');

  // Barra lateral: grupos abrem/fecham com setinha (aria-expanded) e o estado persiste
  const grp = p.locator('aside button[aria-controls="lateral-grupo-gest-o"]');
  ok(await grp.getAttribute('aria-expanded') === 'true', 'grupo Gestão começa aberto');
  await grp.click(); await p.waitForTimeout(300);
  ok(await grp.getAttribute('aria-expanded') === 'false' && await p.locator('#lateral-grupo-gest-o').getAttribute('aria-hidden') === 'true', 'grupo Gestão fecha (aria-expanded=false)');
  await p.reload(); await p.waitForSelector('#quick-note');
  ok(await p.locator('aside button[aria-controls="lateral-grupo-gest-o"]').getAttribute('aria-expanded') === 'false', 'grupo fechado continua fechado após recarregar');
  await p.locator('aside button[aria-controls="lateral-grupo-gest-o"]').click();
  await p.goto(BASE + '/equipes'); await p.waitForTimeout(300);
  ok(await p.locator('aside button[aria-controls="lateral-grupo-gest-o"]').getAttribute('aria-expanded') === 'true', 'grupo da página atual fica aberto');

  // Rotina: intervalo protegido
  await p.goto(BASE + '/rotina'); await p.waitForTimeout(400);
  if (await p.locator('button:has-text("Gerar rotina do dia")').count()) await p.click('button:has-text("Gerar rotina do dia")');
  await p.waitForSelector('text=Protegido');
  ok(await p.locator('li:has-text("Intervalo") >> button[aria-label^="Excluir"]').count() === 0, 'intervalo não pode ser excluído');
  await p.click('button:has-text("Bloco")');
  await p.fill('role=dialog >> label:has-text("Título") >> xpath=following-sibling::input', 'Bloco no intervalo');
  await p.fill('role=dialog >> label:has-text("Início") >> xpath=following-sibling::input', '18:10');
  await p.fill('role=dialog >> label:has-text("Fim") >> xpath=following-sibling::input', '18:40');
  await p.click('role=dialog >> button:has-text("Salvar")');
  ok(await p.locator('role=dialog >> text=invade o intervalo').isVisible(), 'bloco no intervalo exige exceção explícita');
  await p.keyboard.press('Escape');

  // Rotina: concluir pelo círculo e menu "⋯" (status)
  const firstWork = p.locator('ol > li:not(:has-text("Intervalo"))').first();
  const blockTitle = (await firstWork.locator('button').nth(1).innerText()).trim();
  await firstWork.locator(`button[aria-label="Concluir ${blockTitle}"]`).click(); await p.waitForTimeout(250);
  ok(await p.locator(`button[aria-label="Desmarcar ${blockTitle}"]`).count() === 1, 'rotina: concluir bloco pelo círculo');
  await p.locator(`label:has-text("Ações de ${blockTitle}") select`).selectOption('st:em_andamento'); await p.waitForTimeout(250);
  ok(await p.evaluate((t) => JSON.parse(localStorage.getItem('ccc:v1:routine_blocks') || '[]').some((b) => b.title === t && b.status === 'em_andamento'), blockTitle), 'rotina: menu "⋯" muda o status');

  // Rotina: dia de folga apaga o dia e a tela Hoje NÃO recria a rotina-base
  await p.click('button:has-text("Dia de folga")'); await p.click('role=dialog >> button:has-text("Marcar folga")'); await p.waitForTimeout(400);
  ok(await p.locator('text=Protegido').count() === 0, 'dia de folga apaga todos os blocos (inclusive o intervalo)');
  await p.goto(BASE + '/'); await p.waitForSelector('#quick-note'); await p.waitForTimeout(800);
  await p.goto(BASE + '/rotina'); await p.waitForTimeout(500);
  ok(await p.locator('text=Protegido').count() === 0 && await p.locator('button:has-text("Gerar rotina do dia")').count() === 1, 'dia de folga: a rotina-base não volta sozinha ao abrir Hoje');
  await p.click('button:has-text("Gerar rotina do dia")'); await p.waitForSelector('text=Protegido');
  ok(true, 'gerar de novo desfaz a folga');

  // Jornada: mudar o intervalo move o bloco "Intervalo" do modelo de rotina
  await p.goto(BASE + '/configuracoes?aba=jornada'); await p.waitForSelector('text=Modelo de rotina');
  const breakOf = () => p.evaluate(() => JSON.parse(localStorage.getItem('ccc:v1:routine_templates') || '[]').flatMap((t) => t.blocks).find((b) => b.is_break));
  const orig = await breakOf();
  await p.fill('label:has-text("Início do intervalo") >> xpath=following-sibling::input', '18:30');
  await p.fill('label:has-text("Fim do intervalo") >> xpath=following-sibling::input', '19:30');
  await p.click('button:has-text("Salvar jornada")'); await p.waitForTimeout(500);
  const moved = await breakOf();
  ok(moved.start === '18:30' && moved.end === '19:30', `intervalo do modelo acompanha a Jornada (${moved.start}–${moved.end})`);
  await p.fill('label:has-text("Início do intervalo") >> xpath=following-sibling::input', orig.start);
  await p.fill('label:has-text("Fim do intervalo") >> xpath=following-sibling::input', orig.end);
  await p.click('button:has-text("Salvar jornada")'); await p.waitForTimeout(500);
  ok((await breakOf()).start === orig.start, 'intervalo volta ao original');

  // Busca global: lupa no topo → resultado → abre o item
  await p.click('button[aria-label^="Buscar em tudo"]');
  await p.fill('#busca-global', 'nota acompanhamento'); await p.waitForSelector('[role=option]:has-text("Nota E2E de acompanhamento")');
  ok(await p.locator('#busca-global-resultados >> text=Anotações').count() >= 1 && await p.locator('#busca-global-resultados >> text=Tarefas').count() === 0, 'busca global agrupa por tipo (sem Tarefas)');
  await p.keyboard.press('Enter'); await p.waitForSelector('#quick-note');
  ok(new URL(p.url()).pathname === '/', 'busca global abre o item encontrado');
  await p.keyboard.press('Control+k'); await p.waitForSelector('#busca-global');
  await p.fill('#busca-global', 'zzzz nada'); await p.waitForSelector('text=Nada encontrado');
  ok(true, 'Ctrl+K abre a busca; sem resultado mostra aviso'); await p.keyboard.press('Escape');

  // Relatórios: resumo automático por período; diário de bordo persiste; prioridade vai para a próxima semana; CSV e PDF
  await p.goto(BASE + '/relatorios'); await p.waitForSelector('text=Leitura do período');
  ok(await p.locator('text=Tarefas concluídas').count() === 0 && await p.locator('text=Evolução de OKRs').count() === 0, 'relatório sem tarefas e OKRs');
  await p.fill('#diario-bordo', 'Conquista E2E'); await p.click('button[aria-label="Registrar conquista"]');
  await p.waitForSelector('li:has-text("Conquista E2E")');
  await p.click('role=radio[name="Pendência"]'); await p.fill('#diario-bordo', 'Pendência E2E'); await p.click('button[aria-label="Registrar pendência"]');
  await p.waitForSelector('li:has-text("Pendência E2E")');
  await p.click('role=radio[name="Prioridade"]'); await p.fill('#diario-bordo', 'Prioridade E2E'); await p.click('button[aria-label="Registrar prioridade"]');
  await p.waitForSelector('li:has-text("Prioridade E2E")');
  await p.reload(); await p.waitForSelector('text=Leitura do período');
  ok(await p.locator('li:has-text("Conquista E2E")').count() === 1 && await p.locator('li:has-text("Pendência E2E")').count() === 1, 'diário de bordo persiste após recarregar');
  await p.click('button[aria-label="Conversar com o Diário de bordo"]'); await p.waitForSelector('#diario-chat');
  await p.fill('#diario-chat', 'fechamos 7 matrículas no chat E2E. ficou pendente ligar para o lead do chat E2E'); await p.keyboard.press('Enter');
  await p.waitForSelector('text=Anotei no relatório:');
  ok(await p.locator('select[aria-label="Tipo de: Fechamos 7 matrículas no chat E2E"]').inputValue() === 'conquista' && await p.locator('select[aria-label="Tipo de: Ficou pendente ligar para o lead do chat E2E"]').inputValue() === 'pendencia', 'chat separa a mensagem em conquista e pendência');
  await p.selectOption('select[aria-label="Tipo de: Ficou pendente ligar para o lead do chat E2E"]', 'destaque'); await p.waitForTimeout(200);
  await p.fill('#diario-chat', 'desfazer'); await p.keyboard.press('Enter'); await p.waitForSelector('text=os 2 últimos registros');
  await p.fill('#diario-chat', 'anota aí: reunião boa com os pais'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  await p.keyboard.press('Escape'); await p.waitForSelector('li:has-text("Reunião boa com os pais")');
  ok(await p.locator('li:has-text("chat E2E")').count() === 0, 'chat grava no diário de bordo; desfazer apaga');
  await p.click('role=radio[name="Semana"]'); await p.waitForSelector('text=Prioridades da próxima semana');
  ok(await p.locator('li:has-text("Conquista E2E")').count() === 1 && await p.locator('li:has-text("Prioridade E2E")').count() === 1, 'semana mostra conquistas e prioridades da próxima semana');
  await p.click('role=radio[name="Mês"]');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.selectOption('select[aria-label="Exportar relatório"]', 'csv')]);
  ok(dl.suggestedFilename().endsWith('.csv'), 'exporta CSV');
  const [dl2] = await Promise.all([p.waitForEvent('download'), p.selectOption('select[aria-label="Exportar relatório"]', 'pdf')]);
  ok(dl2.suggestedFilename().endsWith('.pdf'), 'exporta PDF');
  await p.click('role=radio[name="Time"]'); await p.waitForSelector('a:has-text("Equipes › Números")');
  ok(true, 'aba Time aponta para Equipes › Números');

  // Projetos: mapa com caixinhas ligadas; OK conta no progresso do cartão e fica salvo
  await p.goto(BASE + '/projetos'); await p.waitForTimeout(400);
  await p.click('button:has-text("Projeto")'); await p.fill('role=dialog >> label:has-text("Nome") >> xpath=following-sibling::input', 'Projeto Mapa E2E');
  await p.click('role=dialog >> button:has-text("Salvar")'); await p.waitForTimeout(300);
  await p.locator('li:has-text("Projeto Mapa E2E") >> text=Mapa do projeto').click(); await p.waitForSelector('.react-flow__node');
  { const root = p.locator('.react-flow__node').first(); await root.hover(); await root.locator('button[aria-label="Nova caixinha ligada a esta"]').click();
    const ta = p.locator('textarea[aria-label="Texto da caixinha"]'); await ta.waitFor(); await ta.fill('Etapa E2E'); await ta.press('Enter'); }
  await p.click('button[aria-label="Marcar OK em Etapa E2E"]'); await p.waitForSelector('text=Salvo');
  ok(await p.locator('.react-flow__edge').count() === 1, 'mapa: caixinha nova já sai ligada');
  await p.click('a[aria-label="Voltar aos projetos"]'); await p.waitForTimeout(400);
  ok(await p.locator('li:has-text("Projeto Mapa E2E") >> text=1 de 2 com OK').count() === 1, 'mapa: OK conta no progresso do projeto e fica salvo');

  // Metas pessoais: senha própria; meta de valor sobe com avanço; meta de livros guarda nota e review; conteúdo cifrado
  await p.goto(BASE + '/metas'); await p.waitForSelector('text=Criar senha das metas');
  await p.fill('label:has-text("Senha das metas") >> xpath=following-sibling::input', 'metas-e2e-123');
  await p.fill('label:has-text("Repita a senha") >> xpath=following-sibling::input', 'metas-e2e-123');
  await p.click('button:has-text("Criar senha e entrar")'); await p.waitForSelector('text=Nenhuma meta ainda');
  await p.click('button:has-text("Nova meta")');
  await p.fill('role=dialog >> label:has-text("Qual é a meta?") >> xpath=following-sibling::input', 'Reserva E2E');
  await p.fill('role=dialog >> label:has-text("Meta") >> nth=1 >> xpath=following-sibling::input', '1000');
  await p.click('role=dialog >> button:has-text("Começar a escalada")'); await p.waitForSelector('button:has-text("Registrar avanço")');
  await p.click('button:has-text("Registrar avanço")'); await p.fill('role=dialog >> label:has-text("Quanto avançou") >> xpath=following-sibling::input', '300');
  await p.click('role=dialog >> button:has-text("Subir")'); await p.waitForSelector('text=Acampamento 25%');
  ok(await p.locator('text=30% · R$ 300 de R$ 1.000').count() === 1, 'metas: avanço sobe a montanha e registra o acampamento no diário');
  await p.click('button:has-text("Metas") >> nth=0'); await p.click('button:has-text("Nova meta")');
  await p.fill('role=dialog >> label:has-text("Qual é a meta?") >> xpath=following-sibling::input', 'Livros E2E');
  await p.click('role=dialog >> role=radio[name=/Livros/]');
  await p.fill('role=dialog >> label:has-text("Quantos livros") >> xpath=following-sibling::input', '4');
  await p.click('role=dialog >> button:has-text("Começar a escalada")'); await p.waitForSelector('button:has-text("Adicionar livro")');
  await p.click('button:has-text("Adicionar livro")'); await p.fill('role=dialog >> label:has-text("Título") >> xpath=following-sibling::input', 'Livro E2E');
  await p.click('role=dialog >> role=radio[name="4 de 5"]'); await p.fill('role=dialog >> label:has-text("Review") >> xpath=following-sibling::textarea', 'Review E2E muito bom');
  await p.click('role=dialog >> button:has-text("Salvar livro")'); await p.waitForSelector('text=Review E2E muito bom');
  ok(await p.locator('[aria-label="Nota 4 de 5"]').count() >= 1 && await p.locator('text=1/4').count() === 1, 'metas: livro com nota e review conta na meta');
  await p.click('button:has-text("Trancar")'); await p.waitForSelector('text=Metas trancadas');
  ok(await p.locator('text=Reserva E2E').count() === 0, 'metas: trancar esconde as metas até digitar a senha');
  await p.fill('label:has-text("Senha das metas") >> xpath=following-sibling::input', 'metas-e2e-123'); await p.click('button:has-text("Abrir minhas metas")');
  await p.waitForSelector('text=Reserva E2E');

  // Senhas: cria cofre com senha mestra, guarda um login, tranca, senha errada não abre, certa abre
  await p.goto(BASE + '/senhas'); await p.waitForSelector('text=Criar cofre de senhas');
  await p.fill('label:has-text("Senha mestra") >> xpath=following-sibling::input', 'mestra-e2e-123');
  await p.fill('label:has-text("Repita a senha mestra") >> xpath=following-sibling::input', 'mestra-e2e-123');
  await p.click('button:has-text("Criar cofre")'); await p.waitForSelector('text=Nenhuma senha guardada');
  await p.click('button:has-text("Nova senha")'); await p.fill('label:has-text("Nome") >> xpath=following-sibling::input', 'Instagram E2E');
  await p.fill('label:has-text("Login / e-mail") >> xpath=following-sibling::input', 'login@e2e'); await p.fill('#cofre-senha', 'SenhaSecreta#E2E');
  await p.click('role=dialog >> button:has-text("Salvar")'); await p.waitForSelector('text=Instagram E2E');
  const stored = await p.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('vault_items')).map((k) => localStorage.getItem(k)).join(''));
  ok(stored.length > 0 && !stored.includes('SenhaSecreta') && !stored.includes('Instagram E2E'), 'cofre guarda só conteúdo criptografado');
  await p.click('button:has-text("Trancar")'); await p.waitForSelector('text=Cofre trancado');
  await p.fill('label:has-text("Senha mestra") >> xpath=following-sibling::input', 'errada-123'); await p.click('button:has-text("Destrancar")');
  await p.waitForSelector('text=Senha mestra incorreta.');
  await p.fill('label:has-text("Senha mestra") >> xpath=following-sibling::input', 'mestra-e2e-123'); await p.click('button:has-text("Destrancar")');
  await p.waitForSelector('text=Instagram E2E');
  await p.click('button[aria-label="Mostrar senha de Instagram E2E"]');
  ok(await p.locator('code:has-text("SenhaSecreta#E2E")').count() === 1, 'senha errada não abre; certa abre e mostra a senha');

  // Disparos: orçamento + custo por lead da API → rotina seg–sex → registrar leads → gasto calculado (Evolution sem custo)
  {
    // um dia útil do mês atual (para o gasto cair no orçamento deste mês)
    const t = recifeToday(); const wd = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay();
    // De preferência hoje ou o dia útil anterior (dia futuro mostra "previstos", não "registrados"); só no começo do
    // mês, sem dia útil anterior, vai para frente.
    const step = (iso, k) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
    const okDay = (iso) => wd(iso) !== 0 && wd(iso) !== 6 && iso.slice(0, 7) === t.slice(0, 7);
    let day = t; for (let i = 0; i < 3 && !okDay(day); i++) day = step(day, -1);
    if (!okDay(day)) { day = t; for (let i = 0; i < 3 && !okDay(day); i++) day = step(day, 1); }
    const future = day > t;
    await p.goto(BASE + '/disparos?aba=orcamento'); await p.waitForSelector('text=Salvar orçamento');
    const card = p.locator('form:has(input[aria-label="Orçamento do mês de CPPEM"])');
    await p.fill('input[aria-label="Orçamento do mês de CPPEM"]', '1.000,00'); await p.fill('input[aria-label="Custo por lead API de CPPEM"]', '0,35');
    await card.locator('button:has-text("Salvar orçamento")').click(); await p.waitForSelector('text=Orçamento de CPPEM salvo.');
    const bud = await p.evaluate(() => JSON.parse(localStorage.getItem('ccc:v1:dispatch_budgets') || '[]'));
    ok(bud.length === 1 && bud[0].budget === 1000 && bud[0].api_cost_per_lead === 0.35 && /-01$/.test(bud[0].month), 'orçamento do mês e custo por lead gravados');
    await p.click('role=radio[name="Rotina"]'); await p.waitForSelector('section[aria-label="Segunda"]');
    await p.click('button[aria-label="Adicionar disparo na segunda"]');
    await p.locator('role=dialog >> select').first().selectOption({ label: 'CPPEM' });
    await p.fill('role=dialog >> label:has-text("Campanha / disparo") >> xpath=following-sibling::input', 'Reengajamento E2E');
    for (const d of ['Terça', 'Quarta', 'Quinta', 'Sexta']) await p.click(`role=dialog >> label:has-text("${d}")`);
    await p.click('role=dialog >> button:has-text("Salvar")'); await p.waitForSelector('text=Disparo adicionado em 5 dias.');
    ok(await p.locator('section[aria-label="Sexta"] >> text=Reengajamento E2E').count() === 1, 'rotina de segunda a sexta (um item em cada dia útil)');
    await p.click('role=radio[name="Dia"]'); await p.waitForSelector('text=Rotina do dia');
    await p.fill('label:has-text("Escolher data") input', day); await p.waitForTimeout(200);
    await p.getByLabel('Leads disparados em Reengajamento E2E').fill('1.000'); await p.click('button:has-text("Registrar")');
    await p.waitForSelector('text=Registrado: 1.000 leads');
    ok(await p.locator('li:has-text("Reengajamento E2E") >> text=R$ 350,00').count() === 1, 'API: 1.000 leads × R$ 0,35 = R$ 350,00');
    await p.click('button:has-text("Disparo avulso")');
    await p.locator('role=dialog >> select').first().selectOption({ label: 'CPPEM' });
    await p.locator('role=dialog >> select').nth(1).selectOption('evolution');
    await p.fill('role=dialog >> label:has-text("Leads disparados") >> xpath=following-sibling::input', '2000');
    await p.click('role=dialog >> button:has-text("Salvar")'); await p.waitForSelector('text=Disparo registrado.');
    const cell = await p.locator(`button[data-date="${day}"]`).getAttribute('aria-label');
    const rotina = future ? '1 previstos na rotina' : '1 de 1 da rotina registrados';
    ok(new RegExp(`1\\.000 leads pela API e 2\\.000 pela Evolution, R\\$\\s350,00 gastos; ${rotina}; 1 avulso`).test(cell || ''), 'calendário: o dia mostra leads por canal, gasto e rotina registrada');
    await p.click(`button[data-date="${day}"]`); ok(await p.locator(`button[data-date="${day}"][aria-pressed="true"]`).count() === 1, 'calendário: clicar no dia seleciona o dia');
    const ds = await p.evaluate(() => JSON.parse(localStorage.getItem('ccc:v1:dispatches') || '[]'));
    ok(ds.length === 2 && ds.some((d) => d.channel === 'api' && d.unit_cost === 0.35 && d.leads === 1000 && d.plan_id) && ds.some((d) => d.channel === 'evolution' && d.unit_cost === 0 && d.leads === 2000) && ds.every((d) => !('cost' in d)), 'registros gravados (Evolution com custo zero; gasto nunca gravado)');
    await p.click('role=radio[name="Orçamento"]'); await p.waitForSelector('text=Disparos do mês');
    const cc = p.locator('.card:has(h2:text-is("CPPEM"))');
    ok(await cc.locator('dd:text-is("R$ 350,00")').count() === 1 && await cc.locator('dd:text-is("R$ 650,00")').count() === 1 && await cc.locator('text=1.857 leads').count() === 1, 'orçamento: gasto R$ 350,00, saldo R$ 650,00 e 1.857 leads ainda cabem');
    const [dlc] = await Promise.all([p.waitForEvent('download'), p.click('button:has-text("CSV do mês")')]);
    ok(dlc.suggestedFilename().startsWith('disparos-'), 'exporta CSV dos disparos do mês');
    await p.click('role=radio[name="Gráficos"]'); await p.waitForSelector('text=Gasto acumulado');
    ok(await p.locator('svg.recharts-surface').count() >= 3, 'gráficos: acumulado, leads por dia e últimos 6 meses desenhados');
    ok(await p.locator('li:has-text("CPPEM") >> text=R$ 350,00').count() >= 1 && await p.locator('li:has-text("CPPEM") >> text=de R$ 1.000,00').count() >= 1, 'gráficos: gasto por BU com orçamento');
    await p.click('summary:has-text("Ver os números em tabela")');
    const tr = p.locator('details tbody tr');
    ok(await tr.count() === 1 && await tr.locator('td:text-is("1.000")').count() === 1 && await tr.locator('td:text-is("2.000")').count() === 1, 'gráficos: tabela com API e Evolution do dia');
  }

  // Arquivos: enviar → aparece → baixar com o nome original → editar BU → excluir; arquivo grande demais recusado (modo local)
  {
    await p.goto(BASE + '/arquivos'); await p.waitForSelector('text=Nenhum arquivo');
    await p.setInputFiles('input[aria-label="Escolher arquivos para enviar"]', { name: 'leads dezembro.csv', mimeType: 'text/csv', buffer: Buffer.from('nome;telefone\nAna;81999990000\n') });
    await p.waitForSelector('text=Arquivo enviado.');
    ok(await p.locator('li:has-text("leads dezembro.csv")').count() === 1, 'arquivo enviado aparece na lista');
    const [dlf] = await Promise.all([p.waitForEvent('download'), p.click('button[aria-label="Baixar leads dezembro.csv"]')]);
    ok(dlf.suggestedFilename() === 'leads dezembro.csv', 'baixar devolve o arquivo com o nome original');
    await p.click('button[aria-label="Editar leads dezembro.csv"]');
    ok(await p.locator('role=dialog >> input').first().inputValue() === 'leads dezembro.csv', 'editar arquivo já abre com o nome preenchido');
    await p.locator('role=dialog >> select').selectOption({ label: 'UNICIVE' }); await p.click('role=dialog >> button:has-text("Salvar")');
    await p.waitForSelector('text=Arquivo atualizado.');
    ok(await p.locator('li:has-text("leads dezembro.csv") >> text=UNICIVE').count() === 1, 'arquivo ligado a uma BU');
    await p.setInputFiles('input[aria-label="Escolher arquivos para enviar"]', { name: 'grande.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(1100 * 1024, 1) });
    ok(await p.locator('text=passa do limite').waitFor({ timeout: 3000 }).then(() => true, () => false), 'arquivo acima do limite do modo local é recusado');
    await p.click('button[aria-label="Excluir leads dezembro.csv"]'); await p.click('role=dialog >> button:has-text("Excluir")');
    await p.waitForSelector('text=Nenhum arquivo');
    ok(await p.evaluate(() => JSON.parse(localStorage.getItem('ccc:v1:files') || '[]').length) === 0, 'excluir apaga o arquivo');
  }

  // Feedback em números: lançar mês → conversão e ticket calculados → editar/excluir → página da pessoa → feedback com painel congelado
  {
    const NOME = 'Pessoa Números E2E';
    await p.goto(BASE + '/equipes'); await p.getByRole('button', { name: 'Pessoa', exact: true }).first().click();
    await p.fill('role=dialog >> label:has-text("Nome") >> xpath=following-sibling::input', NOME);
    await p.click('role=dialog >> label:has-text("CPPEM")'); await p.click('role=dialog >> button:has-text("Salvar")'); await p.waitForTimeout(300);
    await p.goto(BASE + '/equipes?aba=numeros&visao=time'); await p.waitForSelector('text=Salvar tudo');
    await p.getByRole('combobox', { name: /^Instituição/ }).first().selectOption({ label: 'CPPEM' }); await p.waitForTimeout(200);
    const row = p.locator(`tr:has-text("${NOME}")`);
    const cell = (label) => row.getByRole('textbox', { name: new RegExp(`^${label} de ${NOME} em`) });
    const field = (label) => p.locator(`role=dialog >> label:text-is("${label}") >> xpath=following-sibling::input`);
    ok(await row.locator('text=Falta lançar').count() === 1, 'Números (time): quem não lançou aparece como "Falta lançar"');
    await cell('Leads').fill('40'); await cell('Vendas').fill('10'); await cell('Faturamento').fill('12.000,00');
    ok(await row.locator('text=25,0%').count() === 1 && await row.locator('text=R$ 1.200,00').count() === 1 && await row.locator('text=Não salvo').count() === 1, 'tabela calcula conversão e ticket enquanto digita');
    await p.click('button:has-text("Salvar tudo")'); await p.waitForTimeout(400);
    ok(await row.locator('text=Lançado').count() === 1, 'Salvar tudo grava a linha');
    const stored = await p.evaluate(() => JSON.parse(localStorage.getItem('ccc:v1:person_metrics') || '[]').filter((m) => !m.is_demo));
    ok(stored.length === 1 && stored[0].leads === 40 && stored[0].enrollments === 10 && stored[0].revenue === 12000 && /-01$/.test(stored[0].month) && !('conversion' in stored[0]) && !('ticket' in stored[0]), 'só leads, vendas e faturamento são gravados (conversão/ticket nunca)');
    // editar na tabela (com aviso de vendas > leads, sem bloquear)
    await cell('Vendas').fill('50');
    ok(await row.locator('[aria-label="Vendas acima dos leads"]').count() === 1, 'vendas > leads: só sinaliza');
    await cell('Vendas').fill('12'); await p.click('button:has-text("Salvar tudo")'); await p.waitForTimeout(400);
    ok(await row.locator('text=30,0%').count() === 1 && await row.locator('text=R$ 1.000,00').count() === 1, 'editar recalcula (30,0% · R$ 1.000,00)');
    // duplicata recusada (lançar pela janela)
    await p.getByRole('button', { name: 'Lançar', exact: true }).click();
    await p.locator('role=dialog >> select').first().selectOption({ label: NOME });
    await field('Leads').fill('1'); await field('Vendas').fill('1'); await p.click('role=dialog >> button:has-text("Salvar")');
    ok(await p.locator('role=dialog >> text=Já existe lançamento').count() === 1, 'lançamento duplicado (pessoa × instituição × mês) é recusado');
    await p.keyboard.press('Escape');
    // excluir com confirmação → mês fica vazio (sem zero)
    await row.getByRole('button', { name: `Excluir lançamento de ${NOME}` }).click(); await p.click('role=dialog >> button:has-text("Excluir")'); await p.waitForTimeout(300);
    ok(await row.locator('text=Falta lançar').count() === 1 && await row.locator('text=0,0%').count() === 0, 'excluir deixa o mês vazio (sem zero)');
    // visão por pessoa: lançar direto na pessoa, números, médias e gráficos
    await row.getByRole('button', { name: `Abrir números de ${NOME}` }).click(); await p.waitForTimeout(300);
    const sec = p.locator(`section[aria-label="Números de ${NOME}"]`);
    ok(await sec.locator('text=/^Lançar .* de Pessoa$/').count() === 1, 'por pessoa: mês sem lançamento mostra os campos para lançar');
    await sec.locator('label:text-is("Leads") >> input').fill('40'); await sec.locator('label:text-is("Vendas") >> input').fill('12'); await sec.locator('label:has-text("Faturamento") >> input').fill('12000');
    await sec.getByRole('button', { name: 'Salvar', exact: true }).click(); await p.waitForTimeout(400);
    ok(await sec.locator('section[aria-label="Números principais"] >> text="30,0%"').count() === 1 && await sec.locator('section[aria-label="Números principais"] >> text="R$ 1.000,00"').count() === 1, 'por pessoa: faturamento, conversão e ticket em destaque');
    ok(await sec.getByRole('heading', { name: 'Médias de Pessoa' }).count() === 1 && await sec.locator('th:has-text("12 meses")').count() === 1, 'por pessoa: médias de 3, 6 e 12 meses');
    await sec.getByRole('radio', { name: '12 meses' }).click(); await p.waitForTimeout(200);
    ok(await sec.locator('text=Últimos 12 meses').count() === 1 && await sec.locator('text=Média 12 meses').count() >= 1, 'por pessoa: período da média muda para 12 meses');
    ok(await sec.locator('figure[role="img"]').count() === 4, 'por pessoa: 4 gráficos com descrição acessível');
    // página da pessoa
    await sec.getByRole('link', { name: `Ver números de ${NOME}` }).click(); await p.waitForURL(/\/equipes\/[^?]+$/); await p.waitForSelector('h2:text-is("Mês a mês")');
    ok(await p.locator('section[aria-label^="Números de"] >> text="30,0%"').count() === 1 && await p.locator('section[aria-label^="Números de"] >> text="R$ 1.000,00"').count() === 1, 'página da pessoa: conversão e ticket do mês');
    ok(await p.locator('text=sem lançamento').count() >= 6, 'meses sem lançamento aparecem vazios na tabela');
    ok(await p.locator('figure[role="img"]').count() === 2, 'gráficos de conversão e ticket (com descrição acessível)');
    const personUrl = p.url();
    // feedback com o painel de números, congelado ao salvar
    await p.getByRole('link', { name: 'Dar feedback' }).click(); await p.waitForTimeout(300);
    const enter = p.locator('button:has-text("Entrar mesmo assim")'); if (await enter.count()) { await enter.click(); await p.waitForTimeout(200); }
    await p.locator('role=dialog').waitFor();
    await p.locator('role=dialog >> select').nth(1).selectOption({ label: 'CPPEM' });
    ok(await p.locator('role=dialog >> text=serão congelados ao salvar').count() === 1 && await p.locator('role=dialog >> section[aria-label="Números da pessoa"] >> text=30,0%').count() >= 1, 'feedback mostra o painel com os números da pessoa');
    await p.fill('role=dialog >> label:has-text("Pontos positivos") >> xpath=following-sibling::textarea', 'Boa conversão no mês.');
    await p.click('role=dialog >> button:has-text("Salvar")'); await p.waitForTimeout(300);
    const fbCard = p.locator(`li:has-text("${NOME}"):has-text("Boa conversão")`);
    ok(await fbCard.locator('text=/Números no feedback .*30,0%/').count() === 1, 'feedback salvo com os números');
    // Pessoas: cartão com números do mês, ranking, situação do feedback e ficha lateral
    await p.goto(BASE + '/equipes'); await p.waitForTimeout(300);
    ok(await p.locator('li.card >> text=/Feedback em aberto|Em acompanhamento|Plano concluído/').count() === 0, 'pessoas: situação do feedback escondida enquanto os feedbacks estão bloqueados');
    await p.click('text=Desbloquear para ver a situação dos feedbacks'); await p.click('button:has-text("Entrar mesmo assim")');
    await p.click('role=radio[name="Pessoas"]'); await p.waitForTimeout(300);
    const pc = p.locator(`li.card:has-text("${NOME}")`);
    ok(await pc.locator('dd:has-text("30,0%")').count() === 1 && await pc.locator('dd:has-text("12")').count() >= 1, 'pessoas: números do mês no cartão (matrículas e conversão)');
    ok(await pc.locator('text=/Feedback em aberto|Em acompanhamento|Plano concluído/').count() === 1, 'pessoas: situação do feedback no cartão');
    ok(await p.locator(`section[aria-label^="Ranking"] >> text=${NOME}`).count() === 1, 'pessoas: ranking do mês');
    await p.click(`button[aria-label="Abrir ficha de ${NOME}"]`); await p.waitForSelector('role=dialog >> text=Últimos 6 meses');
    ok(await p.locator('role=dialog >> section[aria-label="Feedbacks"] >> li').count() === 1, 'pessoas: ficha lateral com histórico e feedbacks');
    await p.click('role=dialog >> role=radio[name="Faturamento"]'); await p.click('role=dialog >> role=radio[name="Ticket"]');
    ok(await p.locator('role=dialog >> dt:has-text("Ticket médio")').count() === 1 && await p.locator('role=dialog >> text=ticket médio no mês').count() === 1, 'pessoas: ficha mostra faturamento e ticket médio por mês');
    await p.keyboard.press('Escape');
    // mudar o lançamento depois NÃO altera o feedback (congelado)
    await p.goto(BASE + '/equipes?aba=numeros&visao=time'); await p.getByRole('combobox', { name: /^Instituição/ }).first().selectOption({ label: 'CPPEM' });
    await cell('Vendas').fill('20'); await p.click('button:has-text("Salvar tudo")'); await p.waitForTimeout(400);
    await p.goto(BASE + '/equipes?aba=feedbacks'); await p.waitForTimeout(300);
    const enter2 = p.locator('button:has-text("Entrar mesmo assim")'); if (await enter2.count()) { await enter2.click(); await p.waitForTimeout(200); }
    ok(await fbCard.locator('text=/30,0%/').count() === 1 && await fbCard.locator('text=/50,0%/').count() === 0, 'números do feedback ficam congelados');
    // 360px na página da pessoa: sem rolagem horizontal
    await p.setViewportSize({ width: 360, height: 780 }); await p.goto(personUrl); await p.waitForSelector('text=Mês a mês');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'página da pessoa sem rolagem horizontal em 360px');
    await p.setViewportSize({ width: 1366, height: 900 });
  }

  // Ligações: registrar o dia → atualiza sem duplicar → meta do mês → "Meta batida" → vazio apaga o registro
  {
    const NOME = 'Pessoa Números E2E';
    const pid = await p.evaluate((n) => JSON.parse(localStorage.getItem('ccc:v1:people') || '[]').find((x) => x.name === n)?.id, NOME);
    const mineCalls = () => p.evaluate((id) => JSON.parse(localStorage.getItem('ccc:v1:person_calls') || '[]').filter((r) => r.person_id === id), pid);
    await p.goto(BASE + '/equipes?aba=ligacoes'); await p.waitForSelector('text=Registrar ligações do dia');
    await p.getByRole('combobox', { name: /^Instituição/ }).first().selectOption({ label: 'CPPEM' }); await p.waitForTimeout(200);
    const input = p.getByLabel(new RegExp(`^Ligações de ${NOME} em`));
    await input.fill('45'); await p.click('button:has-text("Salvar ligações")'); await p.waitForTimeout(300);
    ok((await mineCalls()).length === 1 && (await mineCalls())[0].calls === 45, 'ligações do dia gravadas');
    await input.fill('50'); await p.click('button:has-text("Salvar ligações")'); await p.waitForTimeout(300);
    ok((await mineCalls()).length === 1 && (await mineCalls())[0].calls === 50, 'mesmo dia: atualiza sem duplicar');
    await p.click(`button[aria-label="Definir meta de ${NOME}"]`);
    await p.getByLabel(new RegExp(`^Meta de ${NOME} em`)).fill('40'); await p.click('button[aria-label="Salvar meta"]'); await p.waitForTimeout(300);
    const row = p.locator(`li:has(button[aria-label="Alterar meta de ${NOME}"])`);
    ok(await row.locator('text=Meta batida').count() === 1 && await row.locator('text=/50.*de 40/').count() === 1, 'soma do mês contra a meta: "Meta batida"');
    await input.fill('x'); await p.click('button:has-text("Salvar ligações")');
    ok(await p.locator('text=Use um número inteiro').count() === 1, 'valor inválido é recusado');
    await input.fill(''); await p.click('button:has-text("Salvar ligações")'); await p.waitForTimeout(300);
    ok((await mineCalls()).length === 0, 'apagar o número remove o registro do dia (sem zero inventado)');
  }

  // Logo personalizada (modo local): escolher, prévia, persistir e remover
  await p.goto(BASE + '/configuracoes'); await p.waitForSelector('text=Identidade visual');
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await p.setInputFiles('input[aria-label="Arquivo da logo"]', { name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  await p.waitForSelector('text=Logo personalizada em uso.');
  ok(await p.locator('aside img[alt="Logo da Central"]').count() === 1, 'logo personalizada aparece na barra lateral');
  await p.reload(); await p.waitForSelector('text=Identidade visual');
  ok(await p.locator('text=Logo personalizada em uso.').count() === 1, 'logo persiste após recarregar');
  // Ícone do app (aba e atalho na tela inicial) = logo enviada
  await p.waitForFunction(() => document.querySelector('link[rel="manifest"]')?.getAttribute('href')?.startsWith('blob:'), null, { timeout: 5000 }).catch(() => {});
  const icon = await p.evaluate(() => ({
    fav: document.querySelector('link[rel="icon"][data-app-icon]')?.getAttribute('href') ?? '',
    apple: document.querySelector('link[rel="apple-touch-icon"][data-app-icon]')?.getAttribute('href') ?? '',
    defaultsLeft: document.querySelectorAll('link[rel="icon"]:not([data-app-icon]), link[rel="apple-touch-icon"]:not([data-app-icon])').length,
  }));
  ok(icon.fav.startsWith('data:image/png') && icon.apple.startsWith('data:image/png') && icon.defaultsLeft === 0, 'aba e atalho do iPhone usam a logo enviada');
  // O manifesto como o próprio Chrome lê (respeitando a CSP manifest-src)
  const cdp = await p.context().newCDPSession(p);
  const am = await cdp.send('Page.getAppManifest');
  const m = JSON.parse(am.data || '{}');
  ok(am.url.startsWith('blob:') && !(am.errors || []).length && (m.icons || []).length === 3 && m.icons.every((i) => i.src.startsWith('data:image/png')) && m.name === 'Central de Comando Comercial' && m.display === 'standalone' && m.start_url === BASE.replace(/\/$/, '') + '/',
    `manifesto do atalho (Android) com os ícones da logo${(am.errors || []).length ? ` — erros: ${JSON.stringify(am.errors)}` : ''}`);
  // Logo grande é reduzida (≤512 px, WebP) antes de salvar — deixa a abertura do app leve
  {
    const big = await b.newPage(); await big.setViewportSize({ width: 1200, height: 1200 });
    await big.setContent('<div style="width:1200px;height:1200px;background:linear-gradient(135deg,#d4af5a,#0b0b0d 60%,#e9852b)"></div>');
    const bigPng = await big.screenshot(); await big.close();
    await p.setInputFiles('input[aria-label="Arquivo da logo"]', { name: 'grande.png', mimeType: 'image/png', buffer: bigPng });
    await p.waitForFunction(() => /^data:image\/webp/.test(JSON.parse(localStorage.getItem('ccc:v1:settings') || '[]')[0]?.logo_path || ''), null, { timeout: 8000 }).catch(() => {});
    const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('ccc:v1:settings') || '[]')[0]?.logo_path || '');
    const dims = await p.evaluate((u) => new Promise((r) => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.onerror = () => r([0, 0]); i.src = u; }), saved);
    ok(saved.startsWith('data:image/webp') && dims[0] <= 512 && dims[1] <= 512 && saved.length < bigPng.length * 1.37, `logo grande salva otimizada (${dims.join('×')}, ${Math.round(saved.length / 1024)} KB em vez de ${Math.round(bigPng.length / 1024)} KB)`);
  }
  await p.setInputFiles('input[aria-label="Arquivo da logo"]', { name: 'falsa.png', mimeType: 'image/png', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') });
  ok(await p.locator('text=Formato não aceito').waitFor({ timeout: 3000 }).then(() => true, () => false), 'SVG disfarçado de PNG é recusado');
  await p.click('button:has-text("Remover logo personalizada")'); await p.click('role=dialog >> button:has-text("Remover")');
  await p.waitForSelector('text=Usando o monograma padrão');
  ok(await p.locator('aside img[alt="Logo da Central"]').count() === 0, 'sem logo personalizada volta o monograma CP');
  ok(await p.evaluate(() => document.querySelector('link[rel="manifest"]').getAttribute('href') === '/manifest.webmanifest' && !document.querySelector('link[data-app-icon]') && !!document.querySelector('link[rel="apple-touch-icon"][href="/icons/apple-touch-icon.png"]')),
    'sem logo, aba e atalho voltam ao ícone CP');
  ok(await p.evaluate(async () => { const r = await fetch('/manifest.webmanifest'); const m = await r.json(); const imgs = await Promise.all(m.icons.map((i) => fetch(i.src).then((x) => x.ok && x.headers.get('content-type') === 'image/png'))); return r.ok && /manifest\+json/.test(r.headers.get('content-type') || '') && imgs.every(Boolean); }), 'manifesto padrão e ícones PNG publicados');

  // Todas as rotas em celular (360/390), tablet e desktop, sem rolagem horizontal
  for (const vp of [{ width: 1366, height: 900 }, { width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 360, height: 780 }]) {
    await p.setViewportSize(vp);
    for (const r of ROUTES) {
      await p.goto(BASE + r); await p.waitForTimeout(400);
      const sw = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      ok(sw <= 0, `${vp.width}px ${r} sem rolagem horizontal (${sw})`);
      // Nenhum texto visível por cima de botão/campo (ex.: título comprido invadindo o seletor de status)
      const over = await p.evaluate(() => {
        const out = [];
        const vis = (el) => { const st = getComputedStyle(el); const rc = el.getBoundingClientRect(); return st.visibility !== 'hidden' && st.display !== 'none' && rc.width > 0 && rc.height > 0; };
        const main = document.querySelector('main'); if (!main) return out;
        // Seletor nativo invisível por cima de um "chip" (menus ⋯ e status) não esconde texto: o texto É o botão.
        const controls = [...main.querySelectorAll('select, button, input, textarea, a')].filter(vis).filter((c) => getComputedStyle(c).opacity !== '0');
        const w = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          const el = n.parentElement;
          if (!n.textContent.trim() || !el || !vis(el) || el.closest('.sr-only') || el.closest('select')) continue;
          const range = document.createRange(); range.selectNodeContents(n);
          for (const tr of range.getClientRects()) for (const c of controls) {
            if (c.contains(n)) continue;
            const cr = c.getBoundingClientRect();
            if (Math.min(tr.right, cr.right) - Math.max(tr.left, cr.left) > 4 && Math.min(tr.bottom, cr.bottom) - Math.max(tr.top, cr.top) > 4) out.push(n.textContent.trim().slice(0, 30));
          }
        }
        return [...new Set(out)];
      });
      ok(over.length === 0, `${vp.width}px ${r} sem texto sobreposto a botões/campos${over.length ? ` (${over.slice(0, 3).join(' | ')})` : ''}`);
      if (sw > 0) console.log(await p.evaluate(() => { const out = []; document.querySelectorAll('body *').forEach((e) => { const rc = e.getBoundingClientRect(); if (rc.right > innerWidth + 1) { let c = e, clipped = false; while ((c = c.parentElement)) { if (getComputedStyle(c).overflowX !== 'visible') { clipped = true; break; } } if (!clipped) out.push(`${e.tagName}.${String(e.className).slice(0, 60)} → ${Math.round(rc.right)}`); } }); return out.slice(0, 6); }));
    }
  }
  // Rota interna aberta direto (como um link salvo) funciona: fallback de SPA
  await p.goto(BASE + '/relatorios'); await p.waitForTimeout(500);
  ok(await p.locator('h1:has-text("Relatórios")').count() === 1, 'abrir /relatorios direto funciona (sem 404)');

  // Fonte de identidade "Capture It" carregada (embutida, servida pelo próprio site) e marca sem corte
  await p.setViewportSize({ width: 1366, height: 900 }); await p.goto(BASE); await p.waitForSelector('#quick-note');
  ok(await p.evaluate(async () => { await document.fonts.ready; return document.fonts.check('16px "Capture It"'); }), 'fonte Capture It carregada');
  ok(await p.locator('aside div.font-brand').evaluate((e) => e.scrollWidth <= e.clientWidth + 1), 'nome "Central de Comando" cabe na barra lateral');

  // Teclado: link "pular para o conteúdo"
  await p.goto(BASE); await p.waitForSelector('#quick-note'); await p.keyboard.press('Tab');
  ok(await p.evaluate(() => document.activeElement?.textContent?.includes('Pular')), 'primeiro Tab foca "Pular para o conteúdo"');

  ok(errors.length === 0, `sem erros no console (${errors.slice(0, 3).join(' | ')})`);
  await b.close();
  console.log(fails ? `\n${fails} falha(s)` : '\nTudo certo');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
