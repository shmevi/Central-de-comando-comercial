-- =====================================================================
-- 0010 — Disparos por BU (rotina seg–sex, registro, orçamento mensal) e Arquivos
--
-- dispatch_plans:   rotina de disparos — o que cada BU (instituição) dispara em cada dia útil (1 = seg … 5 = sex).
-- dispatches:       disparo feito num dia: BU, canal, quantos leads e o custo por lead NO MOMENTO do registro.
--                   Canal "api" (API oficial, com custo) ou "evolution" (Evolution API, sem custo → custo 0).
--                   O gasto (leads × custo por lead) é calculado na tela — nunca gravado.
-- dispatch_budgets: orçamento do MÊS por BU e custo por lead da API (1 linha por BU × mês).
-- files:            arquivos enviados (metadados); o conteúdo fica no bucket privado "arquivos", na pasta do usuário.
--
-- Não destrutiva (nenhum DROP de tabela) e idempotente: pode ser reaplicada sem erro e sem perder dados.
-- =====================================================================

create table if not exists public.dispatch_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  is_demo boolean not null default false, external_ref text,

  institution_id uuid not null references public.institutions(id) on delete restrict,
  weekday smallint not null constraint dispatch_plans_weekday_range check (weekday between 1 and 5),
  time text constraint dispatch_plans_time_format check (time is null or time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  channel text not null constraint dispatch_plans_channel check (channel in ('api', 'evolution')),
  title text not null constraint dispatch_plans_title_len check (char_length(title) between 1 and 200),
  audience text not null default '',
  active boolean not null default true,
  notes text not null default ''
);

create table if not exists public.dispatches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  is_demo boolean not null default false, external_ref text,

  -- restrict: apagar uma BU com disparos é recusado (não some histórico de gasto sem querer)
  institution_id uuid not null references public.institutions(id) on delete restrict,
  plan_id uuid references public.dispatch_plans(id) on delete set null,
  date date not null,
  channel text not null constraint dispatches_channel check (channel in ('api', 'evolution')),
  title text not null default '',
  leads integer not null constraint dispatches_leads_range check (leads >= 0 and leads <= 10000000),
  unit_cost numeric(12, 4) not null default 0 constraint dispatches_unit_cost_range check (unit_cost >= 0 and unit_cost <= 1000),
  notes text not null default '',

  -- Evolution não tem custo
  constraint dispatches_evolution_free check (channel <> 'evolution' or unit_cost = 0),
  -- um registro por item da rotina por dia (avulsos, sem plan_id, podem ser vários)
  constraint dispatches_one_per_plan_day unique (user_id, plan_id, date)
);

create table if not exists public.dispatch_budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  is_demo boolean not null default false, external_ref text,

  institution_id uuid not null references public.institutions(id) on delete restrict,
  month date not null constraint dispatch_budgets_month_first_day check (extract(day from month) = 1),
  -- null = não definido (diferente de zero)
  budget numeric(14, 2) constraint dispatch_budgets_budget_range check (budget is null or (budget >= 0 and budget <= 100000000)),
  api_cost_per_lead numeric(12, 4) constraint dispatch_budgets_cost_range check (api_cost_per_lead is null or (api_cost_per_lead >= 0 and api_cost_per_lead <= 1000)),

  constraint dispatch_budgets_one_per_month unique (user_id, institution_id, month)
);

create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  is_demo boolean not null default false, external_ref text,

  -- arquivo pode ser geral (sem BU); apagar a BU deixa o arquivo como geral
  institution_id uuid references public.institutions(id) on delete set null,
  name text not null constraint files_name_len check (char_length(name) between 1 and 255),
  path text not null,
  size bigint not null default 0 constraint files_size_range check (size >= 0),
  mime text not null default '',
  notes text not null default '',

  constraint files_one_per_path unique (user_id, path)
);

do $$
declare t text;
begin
  foreach t in array array['dispatch_plans', 'dispatches', 'dispatch_budgets', 'files'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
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
    -- updated_at automático e BU do MESMO usuário (funções existentes da 0001, reutilizadas)
    if not exists (select 1 from pg_trigger where tgname = t || '_updated_at' and tgrelid = ('public.' || t)::regclass) then
      execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
    end if;
    if not exists (select 1 from pg_trigger where tgname = t || '_inst_owner' and tgrelid = ('public.' || t)::regclass) then
      execute format('create trigger %I before insert or update on public.%I for each row execute function public.check_ref_owner(%L, %L)', t || '_inst_owner', t, 'institution_id', 'institutions');
    end if;
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
  -- o item da rotina ligado a um disparo também precisa ser do mesmo usuário
  if not exists (select 1 from pg_trigger where tgname = 'dispatches_plan_owner' and tgrelid = 'public.dispatches'::regclass) then
    create trigger dispatches_plan_owner before insert or update on public.dispatches
      for each row execute function public.check_ref_owner('plan_id', 'dispatch_plans');
  end if;
end $$;

create index if not exists dispatch_plans_user_idx on public.dispatch_plans (user_id);
create index if not exists dispatches_user_date_idx on public.dispatches (user_id, date);
create index if not exists dispatch_budgets_user_idx on public.dispatch_budgets (user_id);
create index if not exists files_user_idx on public.files (user_id);

-- Bucket privado "arquivos" (até 50 MB por arquivo, qualquer tipo): cada usuário só mexe na própria pasta (<user_id>/...).
-- Só roda onde existe o schema storage (Supabase). Em PostgreSQL puro de teste, é pulado.
do $$
begin
  if not exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    raise notice 'Schema storage ausente: bucket de arquivos não criado (esperado fora do Supabase).';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('arquivos', 'arquivos', false, 52428800, null)
  on conflict (id) do update set public = false, file_size_limit = 52428800;

  drop policy if exists arquivos_select_own on storage.objects;
  drop policy if exists arquivos_insert_own on storage.objects;
  drop policy if exists arquivos_update_own on storage.objects;
  drop policy if exists arquivos_delete_own on storage.objects;
  create policy arquivos_select_own on storage.objects for select to authenticated
    using (bucket_id = 'arquivos' and (storage.foldername(name))[1] = (select auth.uid())::text);
  create policy arquivos_insert_own on storage.objects for insert to authenticated
    with check (bucket_id = 'arquivos' and (storage.foldername(name))[1] = (select auth.uid())::text);
  create policy arquivos_update_own on storage.objects for update to authenticated
    using (bucket_id = 'arquivos' and (storage.foldername(name))[1] = (select auth.uid())::text)
    with check (bucket_id = 'arquivos' and (storage.foldername(name))[1] = (select auth.uid())::text);
  create policy arquivos_delete_own on storage.objects for delete to authenticated
    using (bucket_id = 'arquivos' and (storage.foldername(name))[1] = (select auth.uid())::text);
end $$;

-- Faz a API do Supabase (PostgREST) enxergar as tabelas novas na hora, sem esperar o recarregamento automático.
notify pgrst, 'reload schema';
