-- Testes da migration 0013 (token do ChatGPT). Rodar com supabase/tests/run_local.sh.
\set ON_ERROR_STOP 1
reset role;
insert into auth.users values ('a7a7a7a7-0000-0000-0000-0000000000a7'), ('b8b8b8b8-0000-0000-0000-0000000000b8');

set role authenticated;
set request.jwt.claim.sub = 'a7a7a7a7-0000-0000-0000-0000000000a7';
insert into gpt_tokens (token_hash) values (repeat('a', 64));
do $$ begin
  if (select count(*) from gpt_tokens) <> 1 then raise exception 'FALHA: E não vê o próprio token'; end if;
  begin insert into gpt_tokens (token_hash) values (repeat('b', 64));
    raise exception 'FALHA: dois tokens para o mesmo usuário'; exception when unique_violation then null; end;
  begin insert into gpt_tokens (token_hash) values ('nao-e-hash');
    raise exception 'FALHA: hash inválido aceito'; exception when check_violation then null; end;
  begin perform token_hash from gpt_tokens;
    raise exception 'FALHA: usuário consegue ler o hash'; exception when insufficient_privilege then null; end;
  begin update gpt_tokens set last_used_at = now();
    raise exception 'FALHA: usuário altera a linha'; exception when insufficient_privilege then null; end;
end $$;

-- F não vê, não apaga e não cria token em nome de E
set request.jwt.claim.sub = 'b8b8b8b8-0000-0000-0000-0000000000b8';
do $$ begin
  if (select count(*) from gpt_tokens) <> 0 then raise exception 'FALHA: F vê token de E'; end if;
  delete from gpt_tokens;
  begin insert into gpt_tokens (user_id, token_hash) values ('a7a7a7a7-0000-0000-0000-0000000000a7', repeat('c', 64));
    raise exception 'FALHA: F criou token para E'; exception when insufficient_privilege then null; end;
end $$;
set request.jwt.claim.sub = 'a7a7a7a7-0000-0000-0000-0000000000a7';
do $$ begin
  if (select count(*) from gpt_tokens) <> 1 then raise exception 'FALHA: F apagou o token de E'; end if;
end $$;
delete from gpt_tokens;
do $$ begin
  if (select count(*) from gpt_tokens) <> 0 then raise exception 'FALHA: E não apaga o próprio token'; end if;
end $$;
reset role;
