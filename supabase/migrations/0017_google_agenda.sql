-- =====================================================================
-- 0017 — Google Agenda
--
-- Três tabelas usadas SOMENTE pela Edge Function `google-calendar` (service_role):
--   google_connections  um vínculo por usuário; os tokens ficam CIFRADOS (AES-GCM) pela função.
--   google_oauth_states código de uso único que amarra a volta do Google a quem pediu a conexão.
--   google_event_links  qual evento do Google corresponde a cada evento/reunião da Central.
-- O navegador (anon / authenticated) não lê nem grava nenhuma delas: RLS ligado, sem políticas e sem grants.
--
-- Não destrutiva e idempotente: pode ser reaplicada sem erro e sem perder dados.
-- =====================================================================

create table if not exists public.google_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  account text not null default '',
  refresh_token_enc text not null,
  access_token_enc text,
  access_expires_at timestamptz,
  last_sync_at timestamptz,
  needs_reconnect boolean not null default false
);

create table if not exists public.google_oauth_states (
  state_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null
);

create table if not exists public.google_event_links (
  user_id uuid not null references auth.users(id) on delete cascade,
  account text not null,
  source text not null check (source in ('evento','reuniao')),
  local_id uuid not null,
  google_event_id text not null,
  hash text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, account, source, local_id)
);

do $$
declare t text;
begin
  foreach t in array array['google_connections', 'google_oauth_states', 'google_event_links'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant select, insert, update, delete on public.%I to service_role', t);
    end if;
  end loop;
end $$;

drop trigger if exists google_connections_updated_at on public.google_connections;
create trigger google_connections_updated_at before update on public.google_connections
  for each row execute function public.set_updated_at();
