#!/usr/bin/env bash
# Prova SQL do C04 (Quadro #3428 E2) num Postgres LOCAL descartável (nunca produção): stub, funções reais de origem,
# as 4 migrações DUAS vezes (idempotência) e supabase/tests/c3428e2b.test.sql. Uso: scripts/c3428e2b-sql-proof.sh [porta]
set -euo pipefail
PORT="${1:-55828}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c3428e2b-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database c3428" >/dev/null
M="$ROOT/supabase/migrations"
for f in "$ROOT/supabase/tests/c3428e2b_stub.sql" "$M"/20261222170[0-3]00_c3428_e2b_*.sql "$M"/20261222170[0-3]00_c3428_e2b_*.sql; do
  "${P[@]}" -d c3428 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; grep -v NOTICE "$D/err" >&2; exit 1; }
done
OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d c3428 -q -At -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/c3428e2b.test.sql" 2>&1)" || { echo "$OUT" | grep -E 'ERROR|FATAL|CONTEXT|LINE' | head; exit 1; }
if echo "$OUT" | tail -1 | grep -q '|0$'; then echo "PROVA SQL OK: $(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções, migrações aplicadas 2x"; else echo "PROVA SQL COM FALHAS"; echo "$OUT" | tail -15; exit 1; fi
