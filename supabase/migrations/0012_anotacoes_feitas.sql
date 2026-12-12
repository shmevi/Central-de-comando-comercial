-- =====================================================================
-- 0012 — Anotações da tela Hoje podem ser marcadas como feitas
--
-- A anotação rápida virou lembrete em destaque: um toque marca como "feita" (sem apagar,
-- para continuar no relatório do dia). As não feitas dos últimos dias continuam aparecendo.
--
-- Não destrutiva (nenhum DROP) e idempotente: pode ser reaplicada sem erro e sem perder dados.
-- A tabela notes já tem RLS forçado e as 4 políticas da 0001 — a coluna nova herda tudo.
-- =====================================================================

alter table public.notes add column if not exists done boolean not null default false;
