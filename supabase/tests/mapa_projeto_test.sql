-- Testes da migration 0016 (mapa do projeto). Rodar com supabase/tests/run_local.sh.
\set ON_ERROR_STOP 1
reset role;
insert into auth.users values ('a6a6a6a6-0000-0000-0000-0000000000a6'), ('b6b6b6b6-0000-0000-0000-0000000000b6');
set role authenticated;
set request.jwt.claim.sub = 'a6a6a6a6-0000-0000-0000-0000000000a6';
insert into projects (id, name) values ('a6a6a6a6-1111-0000-0000-000000000001', 'Projeto A');
insert into project_maps (project_id, nodes, edges) values ('a6a6a6a6-1111-0000-0000-000000000001', '[{"id":"n1","x":0,"y":0,"text":"Início","done":false}]', '[]');
do $$ begin
  if (select count(*) from project_maps) <> 1 then raise exception 'FALHA: dono não vê o mapa'; end if;
  begin insert into project_maps (project_id) values ('a6a6a6a6-1111-0000-0000-000000000001');
    raise exception 'FALHA: dois mapas para o mesmo projeto'; exception when unique_violation then null; end;
  begin insert into project_maps (project_id, nodes) values ('a6a6a6a6-1111-0000-0000-000000000001', '{}');
    raise exception 'FALHA: nodes que não é lista aceito'; exception when check_violation or unique_violation then null; end;
end $$;
set request.jwt.claim.sub = 'b6b6b6b6-0000-0000-0000-0000000000b6';
do $$ begin
  if (select count(*) from project_maps) <> 0 then raise exception 'FALHA: outro usuário vê o mapa'; end if;
  update project_maps set nodes = '[]'; delete from project_maps;
  begin insert into project_maps (project_id) values ('a6a6a6a6-1111-0000-0000-000000000001');
    raise exception 'FALHA: mapa ligado ao projeto de outro usuário'; exception when insufficient_privilege then null; end;
end $$;
set request.jwt.claim.sub = 'a6a6a6a6-0000-0000-0000-0000000000a6';
do $$ begin
  if (select jsonb_array_length(nodes) from project_maps) <> 1 then raise exception 'FALHA: outro usuário alterou o mapa'; end if;
end $$;
delete from projects where id = 'a6a6a6a6-1111-0000-0000-000000000001';
do $$ begin
  if (select count(*) from project_maps) <> 0 then raise exception 'FALHA: apagar o projeto não apagou o mapa'; end if;
end $$;
reset role;
