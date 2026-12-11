-- Testes da migration 0011 (WhatsApp: vínculo e sinais). Rodar com supabase/tests/run_local.sh.
\set ON_ERROR_STOP 1
reset role;
insert into auth.users values ('a1111111-1111-1111-1111-111111111111'), ('b2222222-2222-2222-2222-222222222222');
insert into whatsapp_access (user_id) values ('a1111111-1111-1111-1111-111111111111');
insert into wa_signals (user_id, chat_jid, kind) values ('a1111111-1111-1111-1111-111111111111', '5581999990000@s.whatsapp.net', 'message');
do $$ begin
  begin insert into wa_signals (user_id, chat_jid, kind) values ('a1111111-1111-1111-1111-111111111111', 'x', 'outro'); raise exception 'FALHA: tipo inválido aceito';
  exception when check_violation then null; end;
end $$;

set role authenticated;
set request.jwt.claim.sub = 'a1111111-1111-1111-1111-111111111111';
do $$ begin
  if (select count(*) from whatsapp_access) <> 1 then raise exception 'FALHA: A não vê o próprio vínculo'; end if;
  if (select count(*) from wa_signals) <> 1 then raise exception 'FALHA: A não vê os próprios sinais'; end if;
  begin delete from whatsapp_access; raise exception 'FALHA: A apagou o vínculo';
  exception when insufficient_privilege then null; end;
  begin insert into wa_signals (user_id, chat_jid, kind) values ('a1111111-1111-1111-1111-111111111111', 'x', 'message'); raise exception 'FALHA: A gravou sinal pelo app';
  exception when insufficient_privilege then null; end;
end $$;
set request.jwt.claim.sub = 'b2222222-2222-2222-2222-222222222222';
do $$ begin
  if (select count(*) from whatsapp_access) <> 0 then raise exception 'FALHA: B vê o vínculo de A'; end if;
  if (select count(*) from wa_signals) <> 0 then raise exception 'FALHA: B vê os sinais de A'; end if;
  begin insert into whatsapp_access (user_id) values ('b2222222-2222-2222-2222-222222222222'); raise exception 'FALHA: B se liberou sozinho';
  exception when insufficient_privilege then null; end;
end $$;
set role anon;
do $$ begin
  begin perform 1 from wa_signals; raise exception 'FALHA: anônimo leu wa_signals';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'WHATSAPP OK' as resultado;
