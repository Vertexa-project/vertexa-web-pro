#!/usr/bin/env bash
# Prova SQL da Entrega 5 do Quadro #2660 (relatório de retorno: marcos "daqui a X semanas" + aviso ao paciente + entrega do PDF) num Postgres LOCAL descartável (nunca produção).
# Aplica stub + FIN-E1 + stub P6 + migration P6 + stub E6 + migration E6 + stub E7 + migration E7, roda supabase/tests/c2660_e5_relatorio_retorno.test.sql (a migration E5 é aplicada DUAS vezes: idempotência) e apaga tudo.
# Uso: scripts/c2660-e5-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migration (usado na prova de mutação).
set -euo pipefail
PORT="${1:-55665}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c2660e5-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database e5" >/dev/null
MIG="${MIGRATION:-$ROOT/supabase/migrations/20261209180000_c2660_e5_relatorio_retorno.sql}"
for f in "$ROOT/supabase/tests/fin_local_stub.sql" "$ROOT/supabase/migrations/20261113100000_fin_e1_base.sql" "$ROOT/supabase/tests/p6_stub.sql" "$ROOT/supabase/migrations/20261122100000_redesign_p6_treino_envio_lembretes.sql" "$ROOT/supabase/tests/c2114_e6_stub.sql" "$ROOT/supabase/migrations/20261201180000_c2114_e6_secretaria_hoje.sql" "$ROOT/supabase/tests/c2114_e7_stub.sql" "$ROOT/supabase/migrations/20261201190000_c2114_e7_cronograma_individual.sql" "$ROOT/supabase/tests/c2660_e5_stub.sql" "$MIG" "$MIG"; do
  "${P[@]}" -d e5 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e5 -q -At -F '|' -f "$ROOT/supabase/tests/c2660_e5_relatorio_retorno.test.sql" 2>&1)" || true
echo "$OUT" | grep -E 'FALHA|ERROR|^[0-9]+\|[0-9]+$' || true
echo "$OUT" | tail -1 | grep -q '|0$' && echo "PROVA SQL OK ($(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções)" || { echo "PROVA SQL COM FALHAS" >&2; exit 1; }
