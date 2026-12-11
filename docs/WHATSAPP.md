# WhatsApp na Central

A tela **WhatsApp** (menu *Dia a dia*) mostra as conversas do seu número, conectado por QR code, como no WhatsApp Web:
lista de conversas, não lidas, grupos, enviar texto e arquivos, ouvir áudios, ver fotos, baixar documentos, respostas
rápidas e nova conversa pelo número (ou por alguém da equipe com telefone cadastrado).

## Como funciona

```
Central (navegador) ──► Edge Function `whatsapp` (Supabase) ──► servidor Evolution API ──► WhatsApp
                    ◄── wa_signals (Realtime) ◄── webhook ◄──────────────┘
```

- A conexão usa a **Evolution API** (código aberto), num servidor ligado 24 h. **Não é oficial do WhatsApp**: existe risco
  de bloqueio do número, maior se usado para disparos em massa. Use para atender.
- As mensagens **não ficam no banco da Central**. Ficam no servidor da Evolution e passam pela função `whatsapp`, que
  guarda a chave do servidor (segredos do Supabase) e só atende contas liberadas em `whatsapp_access`.
- Quando chega mensagem, a Evolution avisa a função (webhook), que grava em `wa_signals` só "chegou algo na conversa X"
  (sem texto). A tela escuta essa tabela e atualiza na hora; por garantia, também atualiza a cada 20 s.
- Na Central em modo local (sem Supabase), a tela mostra conversas de exemplo.

## O que já está pronto no Supabase

- Migration `supabase/migrations/0011_whatsapp.sql` (tabelas `whatsapp_access` e `wa_signals`, com RLS e Realtime).
- Edge Function `whatsapp` (`supabase/functions/whatsapp/index.ts`, arquivo único), publicada com **Verify JWT desligado**
  (o webhook não tem login; a função confere o login ela mesma).
- Segredo `WA_WEBHOOK_SECRET` (senha do webhook).
- A sua conta liberada em `whatsapp_access`.

## O que falta: o servidor da Evolution API

### Opção A — Railway (mais simples, ~US$ 5–10/mês)

1. Crie uma conta em railway.com e procure o template **Evolution API** (vem com Postgres e Redis).
2. Na variável `AUTHENTICATION_API_KEY`, coloque uma chave longa e aleatória (guarde-a).
3. Depois do deploy, em *Settings → Networking*, gere o domínio público (ex.: `https://evolution-xxxx.up.railway.app`).

### Opção B — VPS com Docker (~R$ 30–60/mês)

1. Numa VPS (Ubuntu) com Docker, copie `deploy/evolution/docker-compose.yml` e `deploy/evolution/.env.exemplo`
   (renomeado para `.env`), troque os valores e rode `docker compose up -d`.
2. Aponte um domínio para a VPS com HTTPS (ex.: Caddy ou Nginx + Let's Encrypt) para a porta 8080.

### Ligar na Central

1. Supabase → **Edge Functions → Secrets** → adicione:
   - `EVOLUTION_URL` = endereço público do servidor (ex.: `https://evolution-xxxx.up.railway.app`)
   - `EVOLUTION_API_KEY` = a chave do passo 2
   - (opcional) `EVOLUTION_INSTANCE` = nome da conexão (padrão `central`)
2. Abra a Central → **WhatsApp** → **Conectar WhatsApp** → leia o QR code com o celular
   (WhatsApp → Aparelhos conectados → Conectar um aparelho).

## Liberar outra conta

No SQL Editor do Supabase:

```sql
insert into public.whatsapp_access (user_id) select id from auth.users where email = '<e-mail>';
```

Todas as contas liberadas veem **o mesmo número** conectado.

## Publicar a função de novo (depois de mudar o código)

Supabase → Edge Functions → `whatsapp` → *Code* → cole o conteúdo de `supabase/functions/whatsapp/index.ts` → *Deploy*
(mantenha **Verify JWT** desligado). Pela CLI: `supabase functions deploy whatsapp --no-verify-jwt`.

## Limites desta versão

- Arquivos de até 8 MB por envio.
- Gravar áudio pelo navegador ainda não (dá para enviar um arquivo de áudio).
- Fotos de perfil não aparecem (avatar com as iniciais).
- As conversas antigas aparecem conforme o celular sincroniza com o servidor no primeiro QR code.
