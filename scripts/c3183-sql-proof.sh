#!/usr/bin/env bash
# Prova SQL do cartão #3183 (guia educativo de IC) num Postgres LOCAL descartável (nunca produção).
# Aplica fixture (fin_local_stub + c2055_e1_stub + c3183_stub), a migration do cartão e roda supabase/tests/c3183_guia_ic.test.sql.
# Uso: scripts/c3183-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migration (usado em scripts/c3183-sql-mutation.sh).
set -euo pipefail
PORT="${1:-55831}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c3183-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database c3183" >/dev/null
MIG="${MIGRATION:-$ROOT/supabase/migrations/20261217150000_c3183_guia_ic.sql}"
for f in "$ROOT/supabase/tests/fin_local_stub.sql" "$ROOT/supabase/tests/c2055_e1_stub.sql" "$ROOT/supabase/tests/c3183_stub.sql" "$MIG"; do
  "${P[@]}" -d c3183 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
# a migration roda duas vezes sem erro (idempotente)
"${P[@]}" -d c3183 -f "$MIG" >/dev/null 2>"$D/err" || { echo "segunda aplicação falhou" >&2; cat "$D/err" >&2; exit 1; }
OUT="$(psql ${PSQL_OPTS:-} -h 127.0.0.1 -p "$PORT" -U postgres -d c3183 -q -At -F '|' -f "$ROOT/supabase/tests/c3183_guia_ic.test.sql" 2>&1)" || true
echo "$OUT" | grep -E 'FALHA|ERROR|^[0-9]+\|[0-9]+$' | tail -14 || true
if echo "$OUT" | tail -1 | grep -q '|0$'; then echo "PROVA SQL OK (C3183): $(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções"; else echo "PROVA SQL COM FALHAS" >&2; [ -n "${VERBOSE:-}" ] && echo "$OUT" >&2; exit 1; fi
