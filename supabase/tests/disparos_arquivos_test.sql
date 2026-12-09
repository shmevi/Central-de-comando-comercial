-- Testes da migration 0010 (disparos, orçamento, arquivos e bucket "arquivos"). Rodar com supabase/tests/run_local.sh.
\set ON_ERROR_STOP 1
reset role;
insert into auth.users values ('eeeeeeee-0000-0000-0000-00000000000e'), ('ffffffff-0000-0000-0000-00000000000f');
do $$ begin
  if not exists (select 1 from storage.buckets where id = 'arquivos' and public = false and file_size_limit = 52428800) then raise exception 'FALHA: bucket arquivos ausente ou mal configurado'; end if;
end $$;

set role authenticated;
set request.jwt.claim.sub = 'eeeeeeee-0000-0000-0000-00000000000e';
insert into institutions (id, code, name) values ('e1e1e1e1-0000-0000-0000-000000000001', 'UNICIVE', 'UNICIVE');
insert into dispatch_plans (id, institution_id, weekday, time, channel, title) values ('e2e2e2e2-0000-0000-0000-000000000001', 'e1e1e1e1-0000-0000-0000-000000000001', 1, '09:00', 'api', 'Reengajamento');
insert into dispatches (institution_id, plan_id, date, channel, leads, unit_cost) values ('e1e1e1e1-0000-0000-0000-000000000001', 'e2e2e2e2-0000-0000-0000-000000000001', '2026-12-07', 'api', 1000, 0.35);
insert into dispatches (institution_id, date, channel, leads) values ('e1e1e1e1-0000-0000-0000-000000000001', '2026-12-07', 'evolution', 500);
insert into dispatch_budgets (institution_id, month, budget, api_cost_per_lead) values ('e1e1e1e1-0000-0000-0000-000000000001', '2026-12-01', 2000, 0.35);
insert into files (institution_id, name, path, size, mime) values ('e1e1e1e1-0000-0000-0000-000000000001', 'leads.csv', 'eeeeeeee-0000-0000-0000-00000000000e/1-leads.csv', 120, 'text/csv');
do $$ begin
  if (select user_id from dispatches where channel = 'api') <> 'eeeeeeee-0000-0000-0000-00000000000e' then raise exception 'FALHA: user_id não veio do auth.uid()'; end if;
  begin insert into dispatches (institution_id, date, channel, leads, unit_cost) values ('e1e1e1e1-0000-0000-0000-000000000001', '2026-12-07', 'evolution', 10, 0.2);
    raise exception 'FALHA: Evolution aceitou custo'; exception when check_violation then null; end;
  begin insert into dispatches (institution_id, date, channel, leads) values ('e1e1e1e1-0000-0000-0000-000000000001', '2026-12-07', 'sms', 10);
    raise exception 'FALHA: canal desconhecido aceito'; exception when check_violation then null; end;
  begin insert into dispatches (institution_id, date, channel, leads) values ('e1e1e1e1-0000-0000-0000-000000000001', '2026-12-07', 'api', -1);
    raise exception 'FALHA: leads negativos aceitos'; exception when check_violation then null; end;
  begin insert into dispatches (institution_id, plan_id, date, channel, leads) values ('e1e1e1e1-0000-0000-0000-000000000001', 'e2e2e2e2-0000-0000-0000-000000000001', '2026-12-07', 'api', 1);
    raise exception 'FALHA: dois registros do mesmo item da rotina no dia'; exception when unique_violation then null; end;
  begin insert into dispatch_plans (institution_id, weekday, channel, title) values ('e1e1e1e1-0000-0000-0000-000000000001', 6, 'api', 'Sábado');
    raise exception 'FALHA: rotina aceitou sábado'; exception when check_violation then null; end;
  begin insert into dispatch_budgets (institution_id, month, budget) values ('e1e1e1e1-0000-0000-0000-000000000001', '2026-12-15', 10);
    raise exception 'FALHA: orçamento fora do dia 1'; exception when check_violation then null; end;
  begin insert into dispatch_budgets (institution_id, month, budget) values ('e1e1e1e1-0000-0000-0000-000000000001', '2026-12-01', 10);
    raise exception 'FALHA: dois orçamentos no mesmo mês'; exception when unique_violation then null; end;
end $$;

-- Bucket: só na própria pasta
insert into storage.objects (bucket_id, name) values ('arquivos', 'eeeeeeee-0000-0000-0000-00000000000e/1-leads.csv');
do $$ begin
  begin insert into storage.objects (bucket_id, name) values ('arquivos', 'ffffffff-0000-0000-0000-00000000000f/x.csv'); raise exception 'FALHA: gravou na pasta de outro usuário';
  exception when insufficient_privilege then null; end;
end $$;

-- Usuário F: não vê, não altera e não apaga nada de E; não usa BU nem rotina de E
set request.jwt.claim.sub = 'ffffffff-0000-0000-0000-00000000000f';
insert into institutions (id, code, name) values ('f1f1f1f1-0000-0000-0000-000000000001', 'UNICIVE', 'UNICIVE');
do $$ begin
  if (select count(*) from dispatches) + (select count(*) from dispatch_plans) + (select count(*) from dispatch_budgets) + (select count(*) from files) <> 0 then raise exception 'FALHA: F vê dados de E'; end if;
  if (select count(*) from storage.objects where bucket_id = 'arquivos') <> 0 then raise exception 'FALHA: F vê arquivos de E'; end if;
  update dispatches set leads = 1; update dispatch_budgets set budget = 1; delete from dispatches; delete from files; delete from storage.objects where bucket_id = 'arquivos';
  begin insert into dispatches (institution_id, date, channel, leads) values ('e1e1e1e1-0000-0000-0000-000000000001', '2026-12-07', 'api', 1);
    raise exception 'FALHA: F usou a BU de E'; exception when insufficient_privilege then null; end;
  begin insert into dispatches (institution_id, plan_id, date, channel, leads) values ('f1f1f1f1-0000-0000-0000-000000000001', 'e2e2e2e2-0000-0000-0000-000000000001', '2026-12-08', 'api', 1);
    raise exception 'FALHA: F usou a rotina de E'; exception when insufficient_privilege then null; end;
end $$;

set role anon;
do $$ begin
  begin perform 1 from dispatches; raise exception 'FALHA: anônimo leu dispatches'; exception when insufficient_privilege then null; end;
  begin perform 1 from files; raise exception 'FALHA: anônimo leu files'; exception when insufficient_privilege then null; end;
end $$;

reset role;
do $$ begin
  if (select count(*) from dispatches where user_id = 'eeeeeeee-0000-0000-0000-00000000000e') <> 2 then raise exception 'FALHA: F apagou disparos de E'; end if;
  if (select budget from dispatch_budgets where user_id = 'eeeeeeee-0000-0000-0000-00000000000e') <> 2000 then raise exception 'FALHA: F alterou o orçamento de E'; end if;
  if (select count(*) from storage.objects where bucket_id = 'arquivos') <> 1 then raise exception 'FALHA: F apagou arquivo de E'; end if;
  if not (select relforcerowsecurity from pg_class where oid = 'public.dispatches'::regclass) then raise exception 'FALHA: dispatches sem RLS forçado'; end if;
end $$;
-- apagar o item da rotina mantém o histórico de disparos (plan_id vira null)
delete from dispatch_plans where id = 'e2e2e2e2-0000-0000-0000-000000000001';
do $$ begin
  if (select count(*) from dispatches where user_id = 'eeeeeeee-0000-0000-0000-00000000000e') <> 2 then raise exception 'FALHA: apagar a rotina apagou disparos'; end if;
end $$;
select 'DISPAROS E ARQUIVOS OK' as resultado;
