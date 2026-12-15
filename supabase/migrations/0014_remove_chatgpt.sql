-- =====================================================================
-- 0014 — Remove a integração com o ChatGPT (token do GPT personalizado)
--
-- A tabela gpt_tokens (criada pela antiga 0013) guardava só o hash de um token. A integração saiu do app
-- (o Diário de bordo tem chat próprio), então a tabela é apagada. Idempotente: pode ser reaplicada sem erro.
-- =====================================================================
drop table if exists public.gpt_tokens;
