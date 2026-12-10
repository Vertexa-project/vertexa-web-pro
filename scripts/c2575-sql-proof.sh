#!/usr/bin/env bash
# Prova SQL do cartão 2575 (diário alimentar; aplica antes a E1 e a E4 do 2055 por causa de library_clinical_staff e meal_option_items) num Postgres LOCAL descartável (nunca produção).
# Aplica fixture, stubs, as migrations das refeições, a E1, a E4 e a do 2575 (DUAS vezes: idempotência) e roda scripts/c2575-proof.sql.
# Uso: scripts/c2575-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migration do 2575 (prova de mutação).
set -euo pipefail
PORT="${1:-55775}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c2575-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database e5" >/dev/null
M="$ROOT/supabase/migrations"
MIG="${MIGRATION:-$M/20261210130000_c2575_diario_alimentar.sql}"
for f in "$ROOT/supabase/tests/fin_local_stub.sql" "$ROOT/supabase/tests/c2055_e1_stub.sql" "$ROOT/supabase/tests/c2055_e4_stub.sql" "$ROOT/supabase/tests/c2575_stub.sql" "$M/20261030090000_wp_meal_options_a.sql" \
         "$M/20261111140000_exercise_library.sql" "$M/20261111160000_exercise_library_reference_groups.sql" "$M/20261111180000_exercise_library_v5.sql" \
         "$M/20261111200000_exercise_library_muscle_groups.sql" "$M/20260702240000_workout_execution_logs.sql" "$M/20261204100000_c2055_e1_biblioteca_mobilidade.sql" "$M/20261204130000_c2055_e4_simulador.sql" "$MIG" "$MIG"; do
  "${P[@]}" -d e5 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; grep -v NOTICE "$D/err" >&2; exit 1; }
done
OUT="$(psql ${PSQL_OPTS:-} -h 127.0.0.1 -p "$PORT" -U postgres -d e5 -q -At -F '|' -f "$ROOT/scripts/c2575-proof.sql" 2>&1)" || true
echo "$OUT" | grep -E 'FALHA|ERROR|^[0-9]+\|[0-9]+$' | tail -12 || true
if echo "$OUT" | tail -2 | grep -q '|0$'; then echo "PROVA SQL OK (C2575): $(echo "$OUT" | grep -E '^[0-9]+\|[0-9]+$' | tail -1 | cut -d'|' -f1) asserções, migration aplicada 2x"; else echo "PROVA SQL COM FALHAS" >&2; echo "$OUT" | tail -8 >&2; exit 1; fi
