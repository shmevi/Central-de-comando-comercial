-- =====================================================================
-- 0009 — Ligações por vendedor: registro diário e meta mensal
--
-- person_calls: quantas ligações cada pessoa fez num DIA, por instituição (1 linha por pessoa × instituição × dia).
-- call_goals:   meta de ligações do MÊS por pessoa × instituição (1 linha por pessoa × instituição × mês).
-- A soma do mês, a média por dia útil e se bateu a meta são calculadas na tela — nada disso é gravado.
-- Dia sem registro = sem linha (nada de zero inventado).
--
-- Não destrutiva (nenhum DROP) e idempotente: pode ser reaplicada sem erro e sem perder dados.
-- =====================================================================

create table if not exists public.person_calls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  is_demo boolean not null default false, external_ref text,

  person_id uuid not null references public.people(id) on delete cascade,
  -- restrict: apagar uma instituição com registros é recusado (não some histórico sem querer)
  institution_id uuid not null references public.institutions(id) on delete restrict,
  date date not null,
  calls integer not null constraint person_calls_calls_range check (calls >= 0 and calls <= 10000),
  notes text not null default '',

  constraint person_calls_one_per_day unique (user_id, person_id, institution_id, date)
);

create table if not exists public.call_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  is_demo boolean not null default false, external_ref text,

  person_id uuid not null references public.people(id) on delete cascade,
  institution_id uuid not null references public.institutions(id) on delete restrict,
  month date not null constraint call_goals_month_first_day check (extract(day from month) = 1),
  goal integer not null constraint call_goals_goal_range check (goal > 0 and goal <= 1000000),

  constraint call_goals_one_per_month unique (user_id, person_id, institution_id, month)
);

alter table public.person_calls enable row level security;
alter table public.person_calls force row level security;
alter table public.call_goals enable row level security;
alter table public.call_goals force row level security;

do $$
declare t text;
begin
  foreach t in array array['person_calls', 'call_goals'] loop
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = t || '_select_own') then
      execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t || '_select_own', t);
    end if;
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = t || '_insert_own') then
      execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t || '_insert_own', t);
    end if;
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = t || '_update_own') then
      execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t || '_update_own', t);
    end if;
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = t || '_delete_own') then
      execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t || '_delete_own', t);
    end if;
    -- updated_at automático e referências do MESMO usuário (funções existentes da 0001, reutilizadas)
    if not exists (select 1 from pg_trigger where tgname = t || '_updated_at' and tgrelid = ('public.' || t)::regclass) then
      execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
    end if;
    if not exists (select 1 from pg_trigger where tgname = t || '_inst_owner' and tgrelid = ('public.' || t)::regclass) then
      execute format('create trigger %I before insert or update on public.%I for each row execute function public.check_ref_owner(%L, %L)', t || '_inst_owner', t, 'institution_id', 'institutions');
    end if;
    if not exists (select 1 from pg_trigger where tgname = t || '_person_owner' and tgrelid = ('public.' || t)::regclass) then
      execute format('create trigger %I before insert or update on public.%I for each row execute function public.check_ref_owner(%L, %L)', t || '_person_owner', t, 'person_id', 'people');
    end if;
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

create index if not exists person_calls_user_idx on public.person_calls (user_id);
create index if not exists person_calls_person_date_idx on public.person_calls (user_id, person_id, date);
create index if not exists call_goals_user_idx on public.call_goals (user_id);
