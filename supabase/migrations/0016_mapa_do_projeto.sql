-- =====================================================================
-- 0016 — Mapa do projeto (quadro de caixinhas ligadas, estilo mapa mental)
--
-- project_maps: um mapa por projeto. nodes = caixinhas [{id, x, y, text, done}], edges = ligações [{id, source, target}].
-- Apagar o projeto apaga o mapa. Cada usuário só vê e altera os próprios mapas (RLS) e só liga a projetos dele.
--
-- Não destrutiva e idempotente: pode ser reaplicada sem erro e sem perder dados.
-- =====================================================================

create table if not exists public.project_maps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  is_demo boolean not null default false, external_ref text,
  project_id uuid not null unique references public.projects(id) on delete cascade,
  nodes jsonb not null default '[]'::jsonb check (jsonb_typeof(nodes) = 'array' and jsonb_array_length(nodes) <= 300),
  edges jsonb not null default '[]'::jsonb check (jsonb_typeof(edges) = 'array' and jsonb_array_length(edges) <= 1000)
);

alter table public.project_maps enable row level security;
alter table public.project_maps force row level security;
drop policy if exists project_maps_select_own on public.project_maps;
drop policy if exists project_maps_insert_own on public.project_maps;
drop policy if exists project_maps_update_own on public.project_maps;
drop policy if exists project_maps_delete_own on public.project_maps;
create policy project_maps_select_own on public.project_maps for select to authenticated using ((select auth.uid()) = user_id);
create policy project_maps_insert_own on public.project_maps for insert to authenticated with check ((select auth.uid()) = user_id);
create policy project_maps_update_own on public.project_maps for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy project_maps_delete_own on public.project_maps for delete to authenticated using ((select auth.uid()) = user_id);
drop trigger if exists project_maps_updated_at on public.project_maps;
create trigger project_maps_updated_at before update on public.project_maps for each row execute function public.set_updated_at();
drop trigger if exists project_maps_project_owner on public.project_maps;
create trigger project_maps_project_owner before insert or update on public.project_maps
  for each row execute function public.check_ref_owner('project_id', 'projects');
revoke all on public.project_maps from anon;
grant select, insert, update, delete on public.project_maps to authenticated;
