-- Testes da migration 0020 (metas em JSON e chave da IA). Rodar com supabase/tests/run_local.sh.
\set ON_ERROR_STOP 1
reset role;
insert into auth.users values ('a3a3a3a3-0000-0000-0000-0000000000a3'), ('b3b3b3b3-0000-0000-0000-0000000000b3');
set role authenticated;
set request.jwt.claim.sub = 'a3a3a3a3-0000-0000-0000-0000000000a3';
insert into goals (data) values ('{"title":"Meta A"}');
insert into ai_tokens (token_hash) values (repeat('a', 64));
do $$ begin
  if (select count(*) from goals) <> 1 or (select count(*) from ai_tokens) <> 1 then raise exception 'FALHA: dono não vê metas/chave'; end if;
  begin insert into goals (data) values ('[]'); raise exception 'FALHA: data que não é objeto aceito'; exception when check_violation then null; end;
  begin perform token_hash from ai_tokens; raise exception 'FALHA: usuário lê o hash da chave'; exception when insufficient_privilege then null; end;
  begin insert into ai_tokens (token_hash) values (repeat('b', 64)); raise exception 'FALHA: duas chaves para o mesmo usuário'; exception when unique_violation then null; end;
end $$;
set request.jwt.claim.sub = 'b3b3b3b3-0000-0000-0000-0000000000b3';
do $$ begin
  if (select count(*) from goals) <> 0 or (select count(*) from ai_tokens) <> 0 then raise exception 'FALHA: outro usuário vê metas/chave'; end if;
  update goals set data = '{}'; delete from goals; delete from ai_tokens;
  begin insert into goals (user_id, data) values ('a3a3a3a3-0000-0000-0000-0000000000a3', '{}'); raise exception 'FALHA: gravou meta de outro usuário'; exception when insufficient_privilege then null; end;
end $$;
set request.jwt.claim.sub = 'a3a3a3a3-0000-0000-0000-0000000000a3';
do $$ begin
  if (select data->>'title' from goals) <> 'Meta A' or (select count(*) from ai_tokens) <> 1 then raise exception 'FALHA: outro usuário mexeu nas metas/chave'; end if;
end $$;
reset role;
