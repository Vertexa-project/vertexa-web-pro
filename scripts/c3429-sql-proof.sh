#!/usr/bin/env bash
# Prova SQL do cartão 3429 (plano alimentar 5.1; aplica antes a E1/E4 do 2055, a base de alimentos do 3181 e o diário do 2575) num Postgres LOCAL descartável (nunca produção).
# Aplica fixture, stubs, as migrations das refeições, a E1, a E4, a base de alimentos (3181), o diário (2575) e a do 3429 (DUAS vezes: idempotência) e roda scripts/c3429-proof.sql.
# Uso: scripts/c3429-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migration do 3429 (prova de mutação).
set -euo pipefail
PORT="${1:-55792}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c3429-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database e6" >/dev/null
M="$ROOT/supabase/migrations"
MIG="${MIGRATION:-$M/20261219170000_c3429_plano_alimentar_5_1.sql}"
for f in "$ROOT/supabase/tests/fin_local_stub.sql" "$ROOT/supabase/tests/c2055_e1_stub.sql" "$ROOT/supabase/tests/c2055_e4_stub.sql" "$ROOT/supabase/tests/c2575_stub.sql" "$ROOT/supabase/tests/c3429_stub.sql" "$M/20261030090000_wp_meal_options_a.sql" \
         "$M/20261111140000_exercise_library.sql" "$M/20261111160000_exercise_library_reference_groups.sql" "$M/20261111180000_exercise_library_v5.sql" \
         "$M/20261111200000_exercise_library_muscle_groups.sql" "$M/20260702240000_workout_execution_logs.sql" "$M/20261204100000_c2055_e1_biblioteca_mobilidade.sql" "$M/20261204130000_c2055_e4_simulador.sql" "$M/20261216120000_c3181_plano_compartilhavel.sql" "$M/20261210130000_c2575_diario_alimentar.sql" "$MIG" "$MIG"; do
  "${P[@]}" -d e6 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; grep -v NOTICE "$D/err" >&2; exit 1; }
done
OUT="$(psql ${PSQL_OPTS:-} -h 127.0.0.1 -p "$PORT" -U postgres -d e6 -q -At -F '|' -f "$ROOT/scripts/c3429-proof.sql" 2>&1)" || true
echo "$OUT" | grep -E 'FALHA|ERROR|^[0-9]+\|[0-9]+$' | tail -12 || true
RO="$(cd "$ROOT" && psql -h 127.0.0.1 -p "$PORT" -U postgres -d e6 -q -v ON_ERROR_STOP=1 -f scripts/c3429-reimport-proof.sql 2>&1 || true)"
echo "$RO" | grep -q "H aplicar OK" && echo "$RO" | grep -q "H desfazer OK" || { echo "PROVA DO REPROCESSAR COM FALHAS" >&2; echo "$RO" | grep -E "ERROR|FALHA" | head -5 >&2; exit 1; }
if echo "$OUT" | tail -2 | grep -q '|0$'; then echo "PROVA SQL OK (C3429): $(echo "$OUT" | grep -E '^[0-9]+\|[0-9]+$' | tail -1 | cut -d'|' -f1) asserções, migration aplicada 2x"; else echo "PROVA SQL COM FALHAS" >&2; echo "$OUT" | tail -8 >&2; exit 1; fi
