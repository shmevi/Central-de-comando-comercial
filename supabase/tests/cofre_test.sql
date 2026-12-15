-- Testes da migration 0015 (cofre de senhas). Rodar com supabase/tests/run_local.sh.
\set ON_ERROR_STOP 1
reset role;
insert into auth.users values ('a9a9a9a9-0000-0000-0000-0000000000a9'), ('b9b9b9b9-0000-0000-0000-0000000000b9');
set role authenticated;
set request.jwt.claim.sub = 'a9a9a9a9-0000-0000-0000-0000000000a9';
insert into vault_keys (salt, iterations, check_iv, check_data) values ('c2FsdHNhbHQ=', 600000, 'aXZpdml2aXY=', 'Y2hlY2s=');
insert into vault_items (iv, data) values ('aXZpdml2aXY=', 'Y2lmcmFkbw==');
do $$ begin
  if (select count(*) from vault_items) <> 1 or (select count(*) from vault_keys) <> 1 then raise exception 'FALHA: dono não vê o cofre'; end if;
  begin insert into vault_keys (salt, iterations, check_iv, check_data) values ('c2FsdHNhbHQ=', 600000, 'x', 'y');
    raise exception 'FALHA: duas chaves para o mesmo usuário'; exception when unique_violation then null; end;
  begin insert into vault_keys (salt, iterations, check_iv, check_data) values ('c2FsdHNhbHQ=', 10, 'x', 'y');
    raise exception 'FALHA: iterações fracas aceitas'; exception when check_violation then null; end;
end $$;
set request.jwt.claim.sub = 'b9b9b9b9-0000-0000-0000-0000000000b9';
do $$ begin
  if (select count(*) from vault_items) <> 0 or (select count(*) from vault_keys) <> 0 then raise exception 'FALHA: outro usuário vê o cofre'; end if;
  update vault_items set data = 'x'; delete from vault_items; delete from vault_keys;
  begin insert into vault_items (user_id, iv, data) values ('a9a9a9a9-0000-0000-0000-0000000000a9', 'aXZpdml2aXY=', 'x');
    raise exception 'FALHA: gravou no cofre de outro usuário'; exception when insufficient_privilege then null; end;
end $$;
set request.jwt.claim.sub = 'a9a9a9a9-0000-0000-0000-0000000000a9';
do $$ begin
  if (select data from vault_items) <> 'Y2lmcmFkbw==' or (select count(*) from vault_keys) <> 1 then raise exception 'FALHA: outro usuário alterou/apagou o cofre'; end if;
end $$;
reset role;
