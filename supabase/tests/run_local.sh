#!/usr/bin/env bash
# Aplica a migration em um PostgreSQL local descartável e roda os testes de RLS.
# Requer binários do PostgreSQL (initdb/pg_ctl/psql). Não toca em nenhum projeto Supabase.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1)}"
D="$(mktemp -d)"; PORT="${PORT:-5499}"
RUN() { if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
[ "$(id -u)" = 0 ] && chown postgres "$D"
RUN "$PGBIN/initdb -U postgres -D $D/data -A trust >/dev/null && $PGBIN/pg_ctl -D $D/data -o '-p $PORT -k $D' -l $D/log -w start >/dev/null"
trap 'RUN "$PGBIN/pg_ctl -D $D/data stop -m fast" >/dev/null; rm -rf "$D"' EXIT
P="psql -h $D -p $PORT -U postgres -d postgres -q -v ON_ERROR_STOP=1"
$P -f "$ROOT/supabase/tests/auth_stub.sql"
$P -f "$ROOT/supabase/tests/storage_stub.sql"
# Todas as migrations, em ordem
for f in "$ROOT"/supabase/migrations/*.sql; do $P -f "$f"; done
$P -f "$ROOT/supabase/tests/rls_test.sql"
$P -f "$ROOT/supabase/tests/notion_sync_test.sql"
$P -f "$ROOT/supabase/tests/report_logo_test.sql"
$P -f "$ROOT/supabase/tests/notion_access_test.sql"
$P -f "$ROOT/supabase/tests/person_metrics_test.sql"
$P -f "$ROOT/supabase/tests/rotina_off_test.sql"
$P -f "$ROOT/supabase/tests/ligacoes_test.sql"
$P -f "$ROOT/supabase/tests/disparos_arquivos_test.sql"
$P -f "$ROOT/supabase/tests/cofre_test.sql"
$P -f "$ROOT/supabase/tests/metas_test.sql"
$P -f "$ROOT/supabase/tests/ia_mcp_test.sql"
$P -f "$ROOT/supabase/tests/mapa_projeto_test.sql"
$P -f "$ROOT/supabase/tests/google_agenda_test.sql"
# A 0002 precisa poder ser reaplicada num banco de teste sem erro
$P -f "$ROOT/supabase/migrations/0002_notion_sync.sql"
# A 0003 também (não destrutiva, idempotente)
$P -f "$ROOT/supabase/migrations/0003_relatorios_e_logo.sql"
$P -f "$ROOT/supabase/migrations/0004_logo_5mb.sql"
$P -f "$ROOT/supabase/migrations/0005_notion_access.sql"
$P -f "$ROOT/supabase/migrations/0006_tarefas_atribuicao.sql"
# A 0007 pode ser reaplicada sem erro
$P -f "$ROOT/supabase/migrations/0007_person_metrics.sql"
# A 0008 pode ser reaplicada sem erro
$P -f "$ROOT/supabase/migrations/0008_rotina_dias_sem_blocos.sql"
# A 0009 pode ser reaplicada sem erro
$P -f "$ROOT/supabase/migrations/0009_ligacoes.sql"
# A 0010 pode ser reaplicada sem erro
$P -f "$ROOT/supabase/migrations/0010_disparos_e_arquivos.sql"
# A 0014 pode ser reaplicada sem erro
$P -f "$ROOT/supabase/migrations/0014_remove_chatgpt.sql"
# A 0015 pode ser reaplicada sem erro
$P -f "$ROOT/supabase/migrations/0015_cofre_senhas.sql"
# A 0016 pode ser reaplicada sem erro
$P -f "$ROOT/supabase/migrations/0016_mapa_do_projeto.sql"
# A 0017 pode ser reaplicada sem erro
$P -f "$ROOT/supabase/migrations/0017_google_agenda.sql"
# A 0018 pode ser reaplicada sem erro
$P -f "$ROOT/supabase/migrations/0018_remove_whatsapp.sql"
# A 0019 pode ser reaplicada sem erro
$P -f "$ROOT/supabase/migrations/0019_metas_pessoais.sql"
# A 0020 pode ser reaplicada sem erro
$P -f "$ROOT/supabase/migrations/0020_ia_mcp_e_metas.sql"
# Conferência da 0010 (supabase/conferir_0010.sql): nenhuma linha FALTANDO
OUT="$($P -At -F" " -f "$ROOT/supabase/conferir_0010.sql")"; echo "$OUT"
if echo "$OUT" | grep -q FALTANDO; then echo "conferir_0010 falhou"; exit 1; fi
