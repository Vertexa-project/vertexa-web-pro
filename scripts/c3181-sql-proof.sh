#!/usr/bin/env bash
# Prova SQL da cartão #3181 (plano compartilhável; aplica antes a E1 do #2055 por causa de library_clinical_staff) num Postgres LOCAL descartável (nunca produção).
# Aplica fixture, a migration das opções de refeição (20261030090000), a E1 e a E4 e roda supabase/tests/c3181_plano_compartilhavel.test.sql.
# Uso: scripts/c3181-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migration da E4 (usado em scripts/c2055-e4-mutation.sh). SKIP_REG=1 pula a regressão das E1 a E3.
set -euo pipefail
PORT="${1:-55731}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c3181-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database c3181" >/dev/null
M="$ROOT/supabase/migrations"
MIG="${MIGRATION:-$M/20261216120000_c3181_plano_compartilhavel.sql}"
for f in "$ROOT/supabase/tests/fin_local_stub.sql" "$ROOT/supabase/tests/c2055_e1_stub.sql" "$ROOT/supabase/tests/c2055_e4_stub.sql" "$M/20261030090000_wp_meal_options_a.sql" \
         "$M/20261111140000_exercise_library.sql" "$M/20261111160000_exercise_library_reference_groups.sql" "$M/20261111180000_exercise_library_v5.sql" \
         "$M/20261111200000_exercise_library_muscle_groups.sql" "$M/20260702240000_workout_execution_logs.sql" "$M/20261204100000_c2055_e1_biblioteca_mobilidade.sql" "$M/20261204130000_c2055_e4_simulador.sql" "$MIG"; do
  "${P[@]}" -d c3181 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
OUT="$(psql ${PSQL_OPTS:-} -h 127.0.0.1 -p "$PORT" -U postgres -d c3181 -q -At -F '|' -f "$ROOT/supabase/tests/c3181_plano_compartilhavel.test.sql" 2>&1)" || true
echo "$OUT" | grep -E 'FALHA|ERROR|^[0-9]+\|[0-9]+$' | tail -12 || true
if echo "$OUT" | tail -1 | grep -q '|0$'; then echo "PROVA SQL OK (C3181): $(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções"; else echo "PROVA SQL COM FALHAS" >&2; exit 1; fi
