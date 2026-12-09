-- Conferência da migração 0010 (Disparos e Arquivos).
-- Cole no SQL Editor do Supabase e rode. Só lê; não altera nada.
-- Todas as linhas devem vir com status "OK".
with checks(item, ok) as (
  values
    ('Tabela dispatch_plans',   to_regclass('public.dispatch_plans') is not null),
    ('Tabela dispatches',       to_regclass('public.dispatches') is not null),
    ('Tabela dispatch_budgets', to_regclass('public.dispatch_budgets') is not null),
    ('Tabela files',            to_regclass('public.files') is not null),
    ('RLS ligado nas 4 tabelas', (select count(*) = 4 from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname in ('dispatch_plans','dispatches','dispatch_budgets','files') and c.relrowsecurity)),
    ('16 regras de acesso (4 por tabela)', (select count(*) = 16 from pg_policies
        where schemaname = 'public' and tablename in ('dispatch_plans','dispatches','dispatch_budgets','files'))),
    ('Evolution sem custo', exists (select 1 from pg_constraint where conname = 'dispatches_evolution_free')),
    ('Um registro por disparo da rotina por dia', exists (select 1 from pg_constraint where conname = 'dispatches_one_per_plan_day')),
    ('Um orçamento por BU por mês', exists (select 1 from pg_constraint where conname = 'dispatch_budgets_one_per_month')),
    ('Gatilho de dono do plano', exists (select 1 from pg_trigger where tgname = 'dispatches_plan_owner')),
    ('Bucket "arquivos" privado, 50 MB', exists (select 1 from storage.buckets
        where id = 'arquivos' and not public and file_size_limit = 52428800)),
    ('4 regras de acesso do bucket', (select count(*) = 4 from pg_policies
        where schemaname = 'storage' and tablename = 'objects' and policyname like 'arquivos\_%'))
)
select item, case when ok then 'OK' else 'FALTANDO' end as status from checks;
