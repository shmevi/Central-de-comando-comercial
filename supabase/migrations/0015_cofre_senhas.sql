-- =====================================================================
-- 0015 — Cofre de senhas (aba Senhas)
--
-- O conteúdo é criptografado NO APARELHO (AES-GCM, chave derivada da senha mestra com PBKDF2).
-- vault_items: um registro por login, só com iv + data (base64 cifrado). O banco nunca vê título, login ou senha.
-- vault_keys: sal e bloco de verificação da senha mestra (uma linha por usuário). A senha mestra não é guardada.
-- Cada usuário só vê e altera os próprios registros (RLS).
--
-- Não destrutiva e idempotente: pode ser reaplicada sem erro e sem perder dados.
-- =====================================================================

create table if not exists public.vault_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  is_demo boolean not null default false, external_ref text,
  iv text not null check (length(iv) between 8 and 64),
  data text not null check (length(data) between 1 and 200000)
);

create table if not exists public.vault_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() unique references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  is_demo boolean not null default false, external_ref text,
  salt text not null check (length(salt) between 8 and 128),
  iterations integer not null check (iterations >= 100000),
  check_iv text not null, check_data text not null
);

do $$
declare t text;
begin
  foreach t in array array['vault_items', 'vault_keys'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete_own', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t || '_select_own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t || '_insert_own', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t || '_update_own', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t || '_delete_own', t);
    execute format('drop trigger if exists %I on public.%I', t || '_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
create index if not exists vault_items_user_idx on public.vault_items (user_id);
