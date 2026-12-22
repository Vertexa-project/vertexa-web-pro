#!/usr/bin/env bash
# Prova SQL do #3428 E4 treino (C08) num Postgres LOCAL descartável (nunca produção): stubs + biblioteca + 2660 + #2693 + #2694
# + as migrations 202612222100xx_c3428_e4_treino_* (DUAS vezes) + supabase/tests/c3428_e4_treino.test.sql.
# Uso: scripts/c3428e4-treino-sql-proof.sh [porta]. MIGRATIONS_DIR=<pasta> troca as migrations (mutação). QUERY="select ..." só consulta.
set -euo pipefail
PORT="${1:-55708}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c3428e4t-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1 -c jit=off' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database e48" >/dev/null
"${P[@]}" -d e48 -c "create schema if not exists supabase_migrations; create table supabase_migrations.schema_migrations (version text primary key, name text, statements text[])" >/dev/null
"${P[@]}" -d e48 -c "create role service_role nologin" >/dev/null 2>&1 || true
M="$ROOT/supabase/migrations"; T="$ROOT/supabase/tests"; N="${MIGRATIONS_DIR:-$M}"
NEW=("$N"/20261222210*_c3428_e4_treino_*.sql)
EXTRA=()
for f in "$M"/*.sql; do case "$f" in *c2695_sugestao*|*c2705_exercicio*|*c2777*|*c3016*) EXTRA+=("$f");; esac; done
for f in "$T/fin_local_stub.sql" "$T/p6_stub.sql" "$T/c2694_stub.sql" \
  "$M/20261111140000_exercise_library.sql" "$M/20261111160000_exercise_library_reference_groups.sql" "$M/20261111180000_exercise_library_v5.sql" "$M/20261111200000_exercise_library_muscle_groups.sql" \
  "$M/20260702240000_workout_execution_logs.sql" "$M/20261122100000_redesign_p6_treino_envio_lembretes.sql" "$M/20261204100000_c2055_e1_biblioteca_mobilidade.sql" \
  "$M/20261209140000_c2660_e1_treino_cardio_mobilidade.sql" "$M/20261209230000_c2693_treino_vazio_rascunho.sql" "$M/20261209235000_c2694_editor_treino.sql" \
  "${EXTRA[@]}" "${NEW[@]}" "${NEW[@]}"; do
  "${P[@]}" -d e48 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; grep -v NOTICE "$D/err" >&2; exit 1; }
done
if [ -n "${QUERY:-}" ]; then psql -h 127.0.0.1 -p "$PORT" -U postgres -d e48 -At -F '|' -c "$QUERY"; exit 0; fi
OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e48 -q -At -F '|' -f "$T/c3428_e4_treino.test.sql" 2>&1)" || true
echo "$OUT" | grep -E 'FALHA|ERROR|^[0-9]+\|[0-9]+$' || true
echo "$OUT" | tail -1 | grep -q '|0$' && echo "PROVA SQL OK C3428 E4 treino ($(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções; migrations aplicadas 2x)" || { echo "PROVA SQL COM FALHAS" >&2; echo "$OUT" | tail -8 >&2; exit 1; }
