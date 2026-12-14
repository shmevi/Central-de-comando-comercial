-- =====================================================================
-- 0013 — Token pessoal para o GPT do ChatGPT preencher o Diário de bordo
--
-- gpt_tokens: um token por usuário. O banco guarda SÓ o SHA-256 (hex) do token; o token aparece uma
-- única vez na tela de Configurações › ChatGPT. A Edge Function `diario-gpt` recebe o token do ChatGPT,
-- calcula o hash e descobre de quem é (com a chave de serviço, que fica só no Supabase).
-- O usuário vê, cria e apaga só a própria linha. Trocar o token = apagar e criar de novo.
--
-- Não destrutiva (nenhum DROP de tabela) e idempotente: pode ser reaplicada sem erro e sem perder dados.
-- =====================================================================

create table if not exists public.gpt_tokens (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  token_hash text not null unique constraint gpt_tokens_hash_fmt check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

alter table public.gpt_tokens enable row level security;
alter table public.gpt_tokens force row level security;
drop policy if exists gpt_tokens_select_own on public.gpt_tokens;
drop policy if exists gpt_tokens_insert_own on public.gpt_tokens;
drop policy if exists gpt_tokens_delete_own on public.gpt_tokens;
create policy gpt_tokens_select_own on public.gpt_tokens for select to authenticated using ((select auth.uid()) = user_id);
create policy gpt_tokens_insert_own on public.gpt_tokens for insert to authenticated with check ((select auth.uid()) = user_id);
create policy gpt_tokens_delete_own on public.gpt_tokens for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.gpt_tokens from anon;
revoke all on public.gpt_tokens from authenticated;
grant select (user_id, created_at, last_used_at), insert (token_hash), delete on public.gpt_tokens to authenticated;
