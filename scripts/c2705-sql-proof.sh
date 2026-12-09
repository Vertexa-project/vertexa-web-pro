#!/usr/bin/env bash
# Prova SQL do cartão #2705 (exercício livre / biblioteca da clínica) num Postgres LOCAL descartável (nunca produção).
# Aplica stubs + biblioteca + P6 + 2055 E1 + 2660 E1 + #2693 + a migration do #2694 (DUAS vezes: idempotência), roda supabase/tests/c2705_editor_treino.test.sql
# (e, se existir, c2695_sugestao.test.sql com a migration da sugestão, também 2x) e apaga tudo.
# Uso: scripts/c2705-sql-proof.sh [porta]. MIGRATION=<arquivo> / MIGRATION95=<arquivo> trocam as migrations (prova de mutação).
set -euo pipefail
PORT="${1:-55705}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c2705-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1 -c jit=off' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database e94" >/dev/null
"${P[@]}" -d e94 -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if; end \$\$" >/dev/null
M="$ROOT/supabase/migrations"; T="$ROOT/supabase/tests"
MIG="${MIGRATION:-$M/20261209235000_c2694_editor_treino.sql}"
M05="${MIGRATION05:-$M/20261210010000_c2705_exercicio_livre.sql}"
S95="${MIGRATION95:-$M/20261209236000_c2695_sugestao.sql}"
FILES=("$T/fin_local_stub.sql" "$T/p6_stub.sql" "$T/c2694_stub.sql"
  "$M/20261111140000_exercise_library.sql" "$M/20261111160000_exercise_library_reference_groups.sql" "$M/20261111180000_exercise_library_v5.sql" "$M/20261111200000_exercise_library_muscle_groups.sql"
  "$M/20260702240000_workout_execution_logs.sql" "$M/20261122100000_redesign_p6_treino_envio_lembretes.sql" "$M/20261204100000_c2055_e1_biblioteca_mobilidade.sql"
  "$M/20261209140000_c2660_e1_treino_cardio_mobilidade.sql" "$M/20261209230000_c2693_treino_vazio_rascunho.sql" "$MIG" "$MIG")
[ -f "$S95" ] && FILES+=("$S95" "$S95")
FILES+=("$M/20261209237000_c2695_padrao_troca_ajuste.sql" "$M05" "$M05")
for f in "${FILES[@]}"; do
  "${P[@]}" -d e94 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; grep -v NOTICE "$D/err" >&2; exit 1; }
done
for t in c2705_exercicio_livre; do
  [ -f "$T/$t.test.sql" ] || continue
  OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e94 -q -At -F '|' -f "$T/$t.test.sql" 2>&1)" || true
  echo "$OUT" | grep -E 'FALHA|ERROR|^[0-9]+\|[0-9]+$' || true
  echo "$OUT" | tail -1 | grep -q '|0$' && echo "PROVA SQL OK $t ($(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções; migrations aplicadas 2x)" || { echo "PROVA SQL COM FALHAS ($t)" >&2; echo "$OUT" | tail -5 >&2; exit 1; }
done
