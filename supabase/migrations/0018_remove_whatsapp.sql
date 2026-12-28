-- =====================================================================
-- 0018 — Remove o WhatsApp da Central
--
-- As tabelas da antiga 0011 guardavam só quem podia usar (whatsapp_access) e avisos sem texto (wa_signals);
-- nenhuma conversa ficava no banco. Idempotente: pode ser reaplicada sem erro.
-- Os disparos (dispatches, dispatch_plans, dispatch_budgets) não têm relação com isto e não são alterados.
-- =====================================================================
drop table if exists public.wa_signals;
drop table if exists public.whatsapp_access;
