-- Testes da migration 0017 (Google Agenda). Rodar com supabase/tests/run_local.sh.
\set ON_ERROR_STOP 1
reset role;
insert into auth.users values ('c1111111-1111-1111-1111-111111111111');
insert into google_connections (user_id, account, refresh_token_enc) values ('c1111111-1111-1111-1111-111111111111', 'a@b.com', 'cifrado');
insert into google_oauth_states values ('hash', 'c1111111-1111-1111-1111-111111111111', now() + interval '10 minutes');
insert into google_event_links (user_id, account, source, local_id, google_event_id, hash)
  values ('c1111111-1111-1111-1111-111111111111', 'a@b.com', 'evento', gen_random_uuid(), 'ccc1', 'h');
do $$ declare t text; r text; begin
  -- nem o próprio dono lê pelo app: só a Edge Function (service_role)
  foreach t in array array['google_connections','google_oauth_states','google_event_links'] loop
    if not (select relrowsecurity and relforcerowsecurity from pg_class where oid = ('public.'||t)::regclass) then raise exception 'FALHA: RLS desligado em %', t; end if;
    if exists (select 1 from pg_policies where schemaname = 'public' and tablename = t) then raise exception 'FALHA: % tem política', t; end if;
    foreach r in array array['anon','authenticated'] loop
      if has_table_privilege(r, 'public.'||t, 'select, insert, update, delete') then raise exception 'FALHA: % tem acesso a %', r, t; end if;
    end loop;
  end loop;
end $$;
select 'GOOGLE AGENDA OK' as resultado;
