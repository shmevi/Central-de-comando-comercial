-- Testes da migration 0019 (metas pessoais). Rodar com supabase/tests/run_local.sh.
\set ON_ERROR_STOP 1
reset role;
insert into auth.users values ('a4a4a4a4-0000-0000-0000-0000000000a4'), ('b4b4b4b4-0000-0000-0000-0000000000b4');
set role authenticated;
set request.jwt.claim.sub = 'a4a4a4a4-0000-0000-0000-0000000000a4';
insert into goal_keys (salt, iterations, check_iv, check_data) values ('c2FsdHNhbHQ=', 600000, 'aXZpdml2aXY=', 'Y2hlY2s=');
insert into goal_items (iv, data) values ('aXZpdml2aXY=', 'Y2lmcmFkbw==');
do $$ begin
  if (select count(*) from goal_items) <> 1 or (select count(*) from goal_keys) <> 1 then raise exception 'FALHA: dono não vê o cofre'; end if;
  begin insert into goal_keys (salt, iterations, check_iv, check_data) values ('c2FsdHNhbHQ=', 600000, 'x', 'y');
    raise exception 'FALHA: duas chaves para o mesmo usuário'; exception when unique_violation then null; end;
  begin insert into goal_keys (salt, iterations, check_iv, check_data) values ('c2FsdHNhbHQ=', 10, 'x', 'y');
    raise exception 'FALHA: iterações fracas aceitas'; exception when check_violation then null; end;
end $$;
set request.jwt.claim.sub = 'b4b4b4b4-0000-0000-0000-0000000000b4';
do $$ begin
  if (select count(*) from goal_items) <> 0 or (select count(*) from goal_keys) <> 0 then raise exception 'FALHA: outro usuário vê o cofre'; end if;
  update goal_items set data = 'x'; delete from goal_items; delete from goal_keys;
  begin insert into goal_items (user_id, iv, data) values ('a4a4a4a4-0000-0000-0000-0000000000a4', 'aXZpdml2aXY=', 'x');
    raise exception 'FALHA: gravou no cofre de outro usuário'; exception when insufficient_privilege then null; end;
end $$;
set request.jwt.claim.sub = 'a4a4a4a4-0000-0000-0000-0000000000a4';
do $$ begin
  if (select data from goal_items) <> 'Y2lmcmFkbw==' or (select count(*) from goal_keys) <> 1 then raise exception 'FALHA: outro usuário alterou/apagou o cofre'; end if;
end $$;
reset role;
