#!/usr/bin/env bash
# Prova SQL da automação A1 (pré-consulta) num Postgres LOCAL descartável (nunca produção).
# Aplica stub local + migration A1 + migration C1497 (duas vezes: idempotência), roda a prova A1 (regressão) e supabase/tests/c1497_pre_consulta_secoes.test.sql, e apaga tudo.
# Uso: scripts/c1497-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migration (usado na prova de mutação).
set -euo pipefail
PORT="${1:-55438}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c1497-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database c1497" >/dev/null
A1="$ROOT/supabase/migrations/20261124100000_auto_a1_pre_consulta.sql"
MIG="${MIGRATION:-$ROOT/supabase/migrations/20261215150000_c1497_pre_consulta_secoes.sql}"
for f in "$ROOT/supabase/tests/fin_local_stub.sql" "$ROOT/supabase/tests/p6_stub.sql" "$ROOT/supabase/tests/a1_stub.sql" "$A1" "$MIG" "$MIG"; do
  "${P[@]}" -d c1497 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
for T in a1_pre_consulta c1497_pre_consulta_secoes; do
  OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d c1497 -q -At -F '|' -f "$ROOT/supabase/tests/$T.test.sql" 2>&1)" || true
  echo "$OUT" | grep -E 'FALHA|ERROR|^[0-9]+\|[0-9]+$' || true
  echo "$OUT" | tail -1 | grep -q '|0$' && echo "PROVA SQL OK $T ($(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções)" || { echo "PROVA SQL COM FALHAS $T" >&2; echo "$OUT" | tail -20 >&2; exit 1; }
done
# Script de aplicação (supabase/scripts): grava 84 perguntas e preserva auto_send
C=00000000-0000-0000-0000-00000000ca01
psql -h 127.0.0.1 -p "$PORT" -U postgres -d c1497 -q -c "insert into public.pre_consulta_settings (clinic_id, auto_send) values ('$C', true) on conflict (clinic_id) do update set auto_send = true" >/dev/null
psql -h 127.0.0.1 -p "$PORT" -U postgres -d c1497 -q -v ON_ERROR_STOP=1 -v clinic_id="$C" -f "$ROOT/supabase/scripts/c1497_aplicar_questionario.sql" >/dev/null
R="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d c1497 -q -At -c "select auto_send, jsonb_array_length(questions) from public.pre_consulta_settings where clinic_id = '$C'")"
[ "$R" = "t|84" ] && echo "SCRIPT DE APLICAÇÃO OK (84 perguntas, auto_send preservado)" || { echo "SCRIPT DE APLICAÇÃO FALHOU: $R" >&2; exit 1; }
