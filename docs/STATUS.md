# Status: funcional × demonstração

## Funcional (dados reais do usuário, persistidos)
- **Hoje, Minha Rotina, Agenda** — CRUD completo, filtros, busca, reagendamento, conflitos, persistência.
- **Equipes e Feedbacks, Treinamentos, Reuniões, Projetos** — CRUD completo com validações. Encaminhamentos de reunião
  são marcados como feitos direto na lista de pendentes.
- **Relatórios** diário (rotina concluída, blocos sem status, conquistas, destaques, pendências para amanhã, anotação final)
  e semanal (rotina da semana, conquistas, prioridades da próxima semana, gráfico de horas), com PDF/CSV.
  Visão **Time**: média de faturamento, conversão e ticket de cada pessoa em 3, 6 e 12 meses (lançamentos de
  Equipes › Números), com média do time, quem está melhorando e ficha por pessoa (`features/reports/averages.ts`).
- **Disparos** — aba Dia com **calendário do mês** (leads API/Evolution, gasto e rotina registrada/pendente por dia;
  clicar no dia abre a rotina dele), rotina de disparos de segunda a sexta por BU (canal API ou Evolution), registro diário dos leads
  disparados (pela rotina ou avulso), orçamento e custo por lead da API por BU × mês, gasto calculado
  (leads × custo por lead; Evolution sem custo), saldo, % usado, alerta a partir de 80% e CSV do mês.
  Aba **Gráficos**: gasto acumulado × orçamento com projeção do fim do mês, leads por dia (API × Evolution),
  gasto por BU com marca do orçamento, últimos 6 meses e os números em tabela.
- **Equipes › Pessoas** — cartões com números do mês (leads, matrículas com ↑↓, conversão, receita), anel de ligações × meta,
  mini-gráfico de 30 dias, situação do feedback (só depois de desbloquear), ranking do mês (top 3 em matrículas),
  filtro por BU, ordenação e ficha lateral ao clicar (6 meses, ligações, feedbacks). Nomes e funções exibidos
  padronizados (o cadastro não muda); selos e avatares com a cor da BU sempre legível (`src/lib/people.ts`).
- **Efeitos visuais** (`src/components/ui/fx.tsx` + `src/styles/index.css`, classes `fx-*`): contagem dos números,
  anel de progresso, confete ao completar a rotina do dia, brilho na linha registrada, selo "Agora", mini-gráfico,
  barra de orçamento dourada/laranja/vermelha, entrada em cascata, troca de aba/página, borda que acende perto do mouse
  e fundo com brilho e granulado. Tudo desligado quando o sistema pede "reduzir movimento".
- **Arquivos** — envio (vários arquivos, arrastar e soltar), busca, download, edição de nome/BU/observação e exclusão.
  No Supabase vão para o bucket privado `arquivos` (até 50 MB); no modo local ficam no navegador (até 1 MB).
- **Logo personalizada** (Supabase Storage) e **fonte de identidade** (aguarda o arquivo `Capture it`, ver `src/assets/fonts/`).
- **Removidos da interface:** Recrutamento, Sistemas e Melhorias, **Tarefas, OKRs e Integrações (Notion)** — menu, rotas,
  telas, Missão do dia, busca, relatórios e leitura automática do Notion. Os dados no banco (`tasks`, `objectives`,
  `notion_sync_state`, `review_queue`, `sync_logs`) foram preservados e continuam no backup. O primeiro acesso não cria
  mais tarefas iniciais. O código do servidor (`src/integrations/notion`, Edge Function `notion-sync`) ficou no
  repositório, sem uso pela interface.
- **Relatórios** diário/semanal com exportação **CSV** e **PDF**.
- **Configurações** — jornada, instituições, categorias, foco semanal, modelo de rotina, tema, permissões, backup.
- **Persistência local** (navegador) pronta para uso.
- **Persistência Supabase + autenticação + RLS** — preparada para produção (falta só a validação num projeto real), com:
  - login por e-mail e senha, **“Esqueci minha senha”**, tela para definir senha a partir de link de convite ou de
    recuperação, mensagens em português e cadastro público desligado por padrão;
  - leitura paginada (sem corte em 1000 registros), primeiro acesso que se completa mesmo se a conexão cair;
  - bloqueio de configuração errada (sem URL/chave, URL da API em vez da do projeto, chave secreta).
  - **Como foi verificado:** a migration e as regras RLS rodam num PostgreSQL 16 real (`npm run test:rls`);
    o app inteiro roda no navegador em modo Supabase contra um Supabase **simulado** (`npm run test:supabase`).
    Ainda **não** rodou contra um projeto Supabase de verdade, porque nenhum foi criado ou conectado.

- **Feedback em números** (Equipes): lançamento mensal de leads, matrículas e valor por pessoa × instituição; conversão e
  ticket médio calculados (nunca gravados); página da pessoa com variação, média de 3 meses, média da equipe, gráficos e
  tabela; painel no feedback com os números congelados ao salvar. Tabela `person_metrics` (migration 0007).
- **WhatsApp** (menu Dia a dia): conversas do número conectado por QR code (Evolution API), como no WhatsApp Web — lista
  com busca e filtros (não lidas, grupos), enviar texto e arquivos (até 8 MB), fotos, áudios, vídeos e documentos,
  formatação do WhatsApp, respostas rápidas, nova conversa por número ou pela equipe, atualização na hora (webhook →
  `wa_signals` → Realtime). Mensagens não ficam no banco da Central. Edge Function `whatsapp`, migration 0011. Servidor
  e configuração: `docs/WHATSAPP.md`. Modo local: conversas de exemplo.
- **Equipes › Números** — duas visões. *Por pessoa* (padrão): lista com mini-gráfico; faturamento, conversão e ticket em
  destaque com comparação ao mês anterior, à média de 3/6/12 meses (escolhida pelo usuário) e ao time; tabela de médias
  3/6/12 meses; leitura do mês; gráficos de faturamento, conversão, ticket e vendas; posição no time; histórico mês a mês;
  lançar direto na pessoa. *Time*: resumo do mês, quem falta lançar, vendas do time em 6 meses, conversão por pessoa e
  tabela de lançamento de todos (copiar mês anterior, salvar tudo). Na tela, "matrículas" virou "Vendas" e "valor" virou
  "Faturamento" (o banco continua com `enrollments` e `revenue`).

- **Ligações por vendedor** (Equipes → Ligações): registro diário de quantas ligações cada vendedor fez, por instituição; soma do mês, média por dia útil, ritmo e meta do mês ("Meta batida", "No ritmo", "Abaixo do ritmo"); a meta vale para os meses seguintes até ser trocada. Tabelas `person_calls` e `call_goals` (migration 0009).
- **Busca em tudo** (lupa no topo ou Ctrl+K): pessoas, reuniões, agenda, projetos, treinamentos e anotações, na instituição escolhida; abre o item encontrado. Feedbacks ficam de fora (podem ter PIN).
- **Telas enxutas**: Rotina (uma linha por bloco, círculo para concluir, menu "⋯"), Agenda (semana em lista no celular; excluir dentro do evento), Equipes (uma linha por pessoa; excluir dentro da pessoa) e Configurações em abas (Geral, Jornada, Organização, Dados).
- **Rotina**: "Dia de folga" apaga o dia e a tela Hoje não recria a rotina-base (migration 0008); mudar o intervalo na Jornada move o bloco "Intervalo" do modelo de rotina junto.
- **Tela Hoje enxuta**: o que fazer agora, jornada, próximos itens e anotação rápida.
- **Desempenho**: abertura em uma onda de pedidos, telas pré-carregadas ao passar o mouse/tocar no menu, ações com
  resposta imediata (e desfeitas se o servidor recusar), logo otimizada e em cache.
  Detalhes em `ARQUITETURA.md` → "Desempenho".

## Demonstração (fictício, sempre identificado)
- **"Carregar demonstração"** (Configurações): pessoas, feedback, números e ligações fictícios com selo
  "Demonstração", removíveis com um clique. Por padrão o app inicia **sem** dados fictícios.

## Limitações conhecidas / próximos passos
- O PIN de feedbacks é uma barreira de interface (guardado como hash SHA-256, mas um PIN curto é fácil de adivinhar
  por força bruta); a proteção real é login + RLS. Perfis com papéis diferentes
  (ex.: supervisor que lê só a própria equipe) exigem tabela de membros/papéis — ainda não modelado.
- Multiusuário compartilhando os mesmos dados (equipe) não está modelado: cada usuário tem seu próprio espaço.
- Cada pessoa que entra tem o próprio espaço de dados. Não há tela para administrar usuários dentro do app:
  usuários são criados e removidos no painel do Supabase (Authentication → Users).
- Arrastar e soltar nos Kanbans usa HTML5 drag (desktop); no celular e por teclado use o menu "⋯" do cartão.
- O log de sincronização mostra os 300 registros mais recentes (a exportação em Configurações leva todos).
- Os arquivos anexos citados no pedido (`prompt-central-comando-comercial.md` e `0001_central_comando.sql`) não
  estavam no repositório; o esquema foi escrito a partir do texto do pedido. Se houver diferenças, posso conciliar.
