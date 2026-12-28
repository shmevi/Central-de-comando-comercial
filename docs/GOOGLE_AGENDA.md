# Google Agenda

Cada usuário conecta a própria conta Google em **Configurações → Google Agenda** (ou pelo botão na Agenda).

## O que sincroniza
- **Central → Google:** eventos da Agenda e reuniões, dos últimos 7 dias em diante, no calendário principal. Editar ou
  excluir na Central atualiza ou apaga o mesmo evento. De reuniões vão só título e horário.
- **Google → Central:** os eventos do período aberto na tela aparecem na Agenda (clique para abrir no Google).
  Em Reuniões, "Meus compromissos" lista os do Google e os da Agenda, de hoje aos próximos 30 dias.
  Alterar no Google um evento que veio da Central **não** altera a Central.
- A sincronização é automática: em qualquer tela ao abrir a Central, depois de cada alteração na agenda ou nas
  reuniões, a cada 5 minutos e ao voltar para a aba ou para a internet. "Sincronizar agora" força na hora.
- Com a Central fechada nada precisa rodar: não há alteração nela para enviar, e os eventos do Google são lidos na
  hora em que a Agenda é aberta.

## Instalação
1. SQL Editor do Supabase: rode `supabase/migrations/0017_google_agenda.sql`.
2. Edge Functions: publique `supabase/functions/google-calendar/index.ts` com o nome `google-calendar` e
   **Verify JWT desligado** (a função confere o JWT sozinha; a volta do Google não tem JWT).
3. Google Cloud: ative a **Google Calendar API**, configure a tela de consentimento com o escopo
   `https://www.googleapis.com/auth/calendar.events.owned` e crie um **ID do cliente OAuth** (Aplicativo da Web) com o
   redirecionamento `https://<id-do-projeto>.supabase.co/functions/v1/google-calendar/callback`.
4. Edge Secrets: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` e `APP_URL` (endereço do app, sem barra no final).

Em modo "Externo", publique o app: em "Teste" o acesso cai a cada 7 dias.

## Segurança
- Tokens cifrados (AES-GCM) em tabelas que o navegador não acessa (RLS sem políticas).
- O `state` do OAuth é de uso único, vale 10 minutos e precisa ser do mesmo usuário que volta.
- Trocar a chave `service_role` do projeto invalida os tokens guardados: basta reconectar.
