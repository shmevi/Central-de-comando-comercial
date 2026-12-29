-- =====================================================================
-- 0020 — Conexão com IA (MCP) e metas legíveis pelo servidor
--
-- goals: uma meta por registro, em JSON (data). Antes (0019) as metas ficavam cifradas com a senha das metas;
--   para a IA poder ler e atualizar pelo chat, passam a ser protegidas pelo login (RLS), como o resto da Central.
--   A tela de Metas continua pedindo a senha (goal_keys) para abrir, e migra sozinha o que estiver em goal_items.
-- ai_tokens: chave pessoal da conexão com IA. Só o SHA-256 fica no banco; a chave aparece uma vez na tela.
--   A Edge Function central-mcp recebe a chave no endereço, calcula o hash e descobre de quem é.
--
-- Não destrutiva e idempotente: pode ser reaplicada sem erro e sem perder dados.
-- =====================================================================

create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  is_demo boolean not null default false, external_ref text,
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 400000)
);
alter table public.goals enable row level security;
alter table public.goals force row level security;
drop policy if exists goals_select_own on public.goals;
drop policy if exists goals_insert_own on public.goals;
drop policy if exists goals_update_own on public.goals;
drop policy if exists goals_delete_own on public.goals;
create policy goals_select_own on public.goals for select to authenticated using ((select auth.uid()) = user_id);
create policy goals_insert_own on public.goals for insert to authenticated with check ((select auth.uid()) = user_id);
create policy goals_update_own on public.goals for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy goals_delete_own on public.goals for delete to authenticated using ((select auth.uid()) = user_id);
drop trigger if exists goals_updated_at on public.goals;
create trigger goals_updated_at before update on public.goals for each row execute function public.set_updated_at();
create index if not exists goals_user_idx on public.goals (user_id);
revoke all on public.goals from anon;
grant select, insert, update, delete on public.goals to authenticated;

create table if not exists public.ai_tokens (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  token_hash text not null unique constraint ai_tokens_hash_fmt check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
alter table public.ai_tokens enable row level security;
alter table public.ai_tokens force row level security;
drop policy if exists ai_tokens_select_own on public.ai_tokens;
drop policy if exists ai_tokens_insert_own on public.ai_tokens;
drop policy if exists ai_tokens_delete_own on public.ai_tokens;
create policy ai_tokens_select_own on public.ai_tokens for select to authenticated using ((select auth.uid()) = user_id);
create policy ai_tokens_insert_own on public.ai_tokens for insert to authenticated with check ((select auth.uid()) = user_id);
create policy ai_tokens_delete_own on public.ai_tokens for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.ai_tokens from anon;
revoke all on public.ai_tokens from authenticated;
grant select (user_id, created_at, last_used_at), insert (token_hash), delete on public.ai_tokens to authenticated;
