#!/usr/bin/env bash
# Prova SQL da Entrega 3 do cartão 2055 (mapa muscular, Quadro #2055; aplica antes as Entregas 1 e 2) num Postgres LOCAL descartável (nunca produção).
# Aplica fixture e as Entregas 1, 2 e 3 e roda supabase/tests/c2055_e3_mapa.test.sql.
# Uso: scripts/c2055-e2-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migration da Entrega 3 (usado em scripts/c2055-e2-mutation.sh).
set -euo pipefail
PORT="${1:-55512}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c2055e3-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database e3" >/dev/null
MIG="${MIGRATION:-$ROOT/supabase/migrations/20261204120000_c2055_e3_mapa.sql}"
E2="$ROOT/supabase/migrations/20261204110000_c2055_e2_semana.sql"
E1="$ROOT/supabase/migrations/20261204100000_c2055_e1_biblioteca_mobilidade.sql"
M="$ROOT/supabase/migrations"
for f in "$ROOT/supabase/tests/fin_local_stub.sql" "$ROOT/supabase/tests/c2055_e1_stub.sql" "$ROOT/supabase/tests/c2055_e2_stub.sql" \
         "$M/20261111140000_exercise_library.sql" "$M/20261111160000_exercise_library_reference_groups.sql" "$M/20261111180000_exercise_library_v5.sql" \
         "$M/20261111200000_exercise_library_muscle_groups.sql" "$M/20260702240000_workout_execution_logs.sql" "$E1" "$E2" "$MIG"; do
  "${P[@]}" -d e3 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e3 -q -At -F '|' -f "$ROOT/supabase/tests/c2055_e3_mapa.test.sql" 2>&1)" || true
echo "$OUT" | grep -E 'FALHA|ERROR|^[0-9]+\|[0-9]+$' || true
if echo "$OUT" | tail -1 | grep -q '|0$'; then echo "PROVA SQL OK (C2055 E3): $(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções"; else echo "PROVA SQL COM FALHAS" >&2; exit 1; fi
# regressão das Entregas 1 e 2 (as migrations delas não mudaram; as provas seguem verdes). Puladas nos mutantes (SKIP_REG=1).
if [ -z "${SKIP_REG:-}" ]; then
  "$ROOT/scripts/c2055-e1-sql-proof.sh" "$((PORT + 1))" || { echo "REGRESSÃO DA E1 FALHOU" >&2; exit 1; }
  "$ROOT/scripts/c2055-e2-sql-proof.sh" "$((PORT + 2))" || { echo "REGRESSÃO DA E2 FALHOU" >&2; exit 1; }
fi
