#!/usr/bin/env bash
# Prova SQL do C07 (#3428 E4 dieta) num Postgres LOCAL descartável: cadeia do 3428 E1 + as 3 migrações (DUAS vezes cada) + provas do 3428, do 3429 e da dieta.
# Uso: scripts/c3428e4-dieta-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migração base (prova de mutação).
set -euo pipefail
PORT="${1:-55834}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c3428e4d-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
M="$ROOT/supabase/migrations"; T="$ROOT/supabase/tests"
BASE="${MIGRATION:-$M/20261222200000_c3428_e4_dieta_base.sql}"; LIB="$M/20261222200200_c3428_e4_dieta_biblioteca.sql"
# o relatório como está em produção (última definição)
sed -n '/^CREATE OR REPLACE FUNCTION public.export_patient_report/,/^end \$function\$;/p' "$M/20261201160000_c2114_e4_vigencia_suplementos.sql" > "$D/report.sql"; echo ";" >> "$D/report.sql"; chmod 644 "$D/report.sql"
CHAIN=("$T/fin_local_stub.sql" "$T/c2055_e1_stub.sql" "$T/c2055_e4_stub.sql" "$T/c2575_stub.sql" "$T/c3429_stub.sql" "$M/20261030090000_wp_meal_options_a.sql"
  "$M/20261111140000_exercise_library.sql" "$M/20261111160000_exercise_library_reference_groups.sql" "$M/20261111180000_exercise_library_v5.sql"
  "$M/20261111200000_exercise_library_muscle_groups.sql" "$M/20260702240000_workout_execution_logs.sql" "$M/20261204100000_c2055_e1_biblioteca_mobilidade.sql"
  "$M/20261204130000_c2055_e4_simulador.sql" "$M/20261216120000_c3181_plano_compartilhavel.sql" "$M/20261210130000_c2575_diario_alimentar.sql"
  "$M/20261219170000_c3429_plano_alimentar_5_1.sql" "$T/c3428_stub.sql" "$D/report.sql" "$M/20261222150000_c3428_e1_fotos_plano.sql" "$BASE" "$BASE" "$M/20261222200100_c3428_e4_dieta_fibra_taco.sql" "$M/20261222200100_c3428_e4_dieta_fibra_taco.sql" "$LIB" "$LIB")
run() { # banco, prova
  "${P[@]}" -c "create database $1" >/dev/null
  for f in "${CHAIN[@]}"; do "${P[@]}" -d "$1" -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; grep -v NOTICE "$D/err" >&2; exit 1; }; done
  OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d "$1" -q -At -F '|' -f "$2" 2>&1)" || true
  if echo "$OUT" | grep -qE 'FALHA|ERROR' || ! echo "$OUT" | tail -1 | grep -q '|0$'; then echo "PROVA COM FALHAS ($2)" >&2; echo "$OUT" | grep -E 'FALHA|ERROR|\|0$|^[0-9]+\|' | head -30 >&2; exit 1; fi
  echo "PROVA SQL OK ($(basename "$2")): $(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções, 0 falhas"
}
run c3428 "$ROOT/scripts/c3428-proof.sql"
run c3429 "$ROOT/scripts/c3429-proof.sql"
run dieta "$ROOT/scripts/c3428e4-dieta-proof.sql"
