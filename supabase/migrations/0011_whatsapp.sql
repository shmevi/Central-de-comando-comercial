-- =====================================================================
-- 0011 — WhatsApp na Central (conexão por QR code via Evolution API)
--
-- As conversas e mensagens NÃO ficam neste banco: ficam no servidor da Evolution API e passam pela
-- Edge Function `whatsapp`, que guarda a chave do servidor (Edge Secrets) e só atende quem está liberado aqui.
--
-- whatsapp_access: quem pode usar o WhatsApp conectado. O administrador cria a linha no SQL Editor:
--   insert into public.whatsapp_access (user_id) select id from auth.users where email = '<e-mail>';
--   O próprio usuário só LÊ a sua linha; não cria, não troca, não apaga.
-- wa_signals: avisos de "chegou algo" que a função grava quando o WhatsApp manda um evento (mensagem nova,
--   mensagem lida, conexão). Só o número da conversa e o tipo — nunca o texto. A tela escuta esta tabela
--   (Realtime) para atualizar na hora. Linhas com mais de 1 dia são apagadas pela própria função.
--
-- Não destrutiva (nenhum DROP) e idempotente: pode ser reaplicada sem erro e sem perder dados.
-- =====================================================================

create table if not exists public.whatsapp_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.wa_signals (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  chat_jid text not null default '' constraint wa_signals_jid_len check (length(chat_jid) <= 200),
  kind text not null constraint wa_signals_kind check (kind in ('message', 'update', 'connection', 'qr', 'chat')),
  created_at timestamptz not null default now()
);
create index if not exists wa_signals_user_created on public.wa_signals (user_id, created_at desc);

alter table public.whatsapp_access enable row level security;
alter table public.whatsapp_access force row level security;
alter table public.wa_signals enable row level security;
alter table public.wa_signals force row level security;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'whatsapp_access' and policyname = 'whatsapp_access_select_own') then
    create policy whatsapp_access_select_own on public.whatsapp_access for select to authenticated using ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'wa_signals' and policyname = 'wa_signals_select_own') then
    create policy wa_signals_select_own on public.wa_signals for select to authenticated using ((select auth.uid()) = user_id);
  end if;
end $$;

-- O app só lê. Gravar sinais: só a Edge Function (chave de serviço, fora do navegador). Vínculo: só o administrador.
revoke all on public.whatsapp_access from anon, authenticated;
revoke all on public.wa_signals from anon, authenticated;
grant select on public.whatsapp_access to authenticated;
grant select on public.wa_signals to authenticated;

-- Realtime: a tela recebe os sinais na hora (só existe no Supabase; no teste local é ignorado).
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'wa_signals') then
    alter publication supabase_realtime add table public.wa_signals;
  end if;
end $$;
