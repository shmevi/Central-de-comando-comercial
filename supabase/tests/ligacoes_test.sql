-- Testes da migration 0009 (ligações por dia e meta do mês). Rodar com supabase/tests/run_local.sh.
\set ON_ERROR_STOP 1
reset role;
insert into auth.users values ('cccccccc-0000-0000-0000-00000000000c'), ('dddddddd-0000-0000-0000-00000000000d');

set role authenticated;
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-00000000000c';
insert into institutions (id, code, name) values ('c1c1c1c1-0000-0000-0000-000000000001', 'CPPEM', 'CPPEM');
insert into people (id, name) values ('c2c2c2c2-0000-0000-0000-000000000001', 'Vendedor C');
insert into person_calls (person_id, institution_id, date, calls) values ('c2c2c2c2-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '2026-12-01', 45);
insert into person_calls (person_id, institution_id, date, calls) values ('c2c2c2c2-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '2026-12-02', 0); -- zero é um registro válido
insert into call_goals (person_id, institution_id, month, goal) values ('c2c2c2c2-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '2026-12-01', 900);
do $$ begin
  if (select user_id from person_calls where date = '2026-12-01') <> 'cccccccc-0000-0000-0000-00000000000c' then raise exception 'FALHA: user_id não veio do auth.uid()'; end if;
  begin insert into person_calls (person_id, institution_id, date, calls) values ('c2c2c2c2-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '2026-12-01', 3);
    raise exception 'FALHA: dois registros no mesmo dia aceitos'; exception when unique_violation then null; end;
  begin insert into person_calls (person_id, institution_id, date, calls) values ('c2c2c2c2-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '2026-12-03', -1);
    raise exception 'FALHA: ligações negativas aceitas'; exception when check_violation then null; end;
  begin insert into person_calls (person_id, date, calls) values ('c2c2c2c2-0000-0000-0000-000000000001', '2026-12-03', 1);
    raise exception 'FALHA: registro sem instituição aceito'; exception when not_null_violation then null; end;
  begin insert into call_goals (person_id, institution_id, month, goal) values ('c2c2c2c2-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '2026-12-15', 10);
    raise exception 'FALHA: meta com mês fora do dia 1'; exception when check_violation then null; end;
  begin insert into call_goals (person_id, institution_id, month, goal) values ('c2c2c2c2-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '2026-11-01', 0);
    raise exception 'FALHA: meta zero aceita'; exception when check_violation then null; end;
  begin insert into call_goals (person_id, institution_id, month, goal) values ('c2c2c2c2-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '2026-12-01', 800);
    raise exception 'FALHA: duas metas no mesmo mês'; exception when unique_violation then null; end;
end $$;

-- Usuário D: não vê, não altera e não apaga nada de C; não usa pessoa nem instituição de C
set request.jwt.claim.sub = 'dddddddd-0000-0000-0000-00000000000d';
insert into institutions (id, code, name) values ('d1d1d1d1-0000-0000-0000-000000000001', 'CPPEM', 'CPPEM');
insert into people (id, name) values ('d2d2d2d2-0000-0000-0000-000000000001', 'Vendedor D');
do $$ begin
  if (select count(*) from person_calls) <> 0 or (select count(*) from call_goals) <> 0 then raise exception 'FALHA: D vê ligações/metas de C'; end if;
  update person_calls set calls = 999; update call_goals set goal = 1;
  delete from person_calls; delete from call_goals;
  begin insert into person_calls (person_id, institution_id, date, calls) values ('c2c2c2c2-0000-0000-0000-000000000001', 'd1d1d1d1-0000-0000-0000-000000000001', '2026-12-01', 1);
    raise exception 'FALHA: D usou o vendedor de C'; exception when insufficient_privilege then null; end;
  begin insert into call_goals (person_id, institution_id, month, goal) values ('d2d2d2d2-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '2026-12-01', 1);
    raise exception 'FALHA: D usou a instituição de C'; exception when insufficient_privilege then null; end;
end $$;

set role anon;
do $$ begin
  begin perform 1 from person_calls; raise exception 'FALHA: anônimo leu person_calls'; exception when insufficient_privilege then null; end;
  begin perform 1 from call_goals; raise exception 'FALHA: anônimo leu call_goals'; exception when insufficient_privilege then null; end;
end $$;

reset role;
do $$ begin
  if (select calls from person_calls where date = '2026-12-01' and user_id = 'cccccccc-0000-0000-0000-00000000000c') <> 45 then raise exception 'FALHA: D alterou/apagou ligações de C'; end if;
  if (select goal from call_goals where user_id = 'cccccccc-0000-0000-0000-00000000000c') <> 900 then raise exception 'FALHA: D alterou a meta de C'; end if;
  if not (select relforcerowsecurity from pg_class where oid = 'public.person_calls'::regclass) then raise exception 'FALHA: person_calls sem RLS forçado'; end if;
end $$;
delete from people where id = 'c2c2c2c2-0000-0000-0000-000000000001';
do $$ begin
  if exists (select 1 from person_calls where person_id = 'c2c2c2c2-0000-0000-0000-000000000001') then raise exception 'FALHA: ligações do vendedor excluído ficaram órfãs'; end if;
end $$;
select 'LIGACOES OK' as resultado;
