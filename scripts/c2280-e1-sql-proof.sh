#!/usr/bin/env bash
# Prova SQL da Entrega 1 das Expedições (Quadro #2280) num Postgres LOCAL descartável (nunca produção).
# Aplica fin_local_stub + stub E1 + a migration REAL da sequência (20261101090000: private.streak_walk, a regra de "dia cumprido") + a migration E1,
# roda supabase/tests/c2280_e1_expedicoes.test.sql e apaga tudo.
# Uso: scripts/c2280-e1-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migration (usado na prova de mutação: scripts/c2280-e1-mutation.sh).
set -euo pipefail
PORT="${1:-55480}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c2280e1-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database e1" >/dev/null
MIG="${MIGRATION:-$ROOT/supabase/migrations/20261203100000_c2280_e1_expedicoes_base.sql}"
for f in "$ROOT/supabase/tests/fin_local_stub.sql" "$ROOT/supabase/tests/c2280_e1_stub.sql" "$ROOT/supabase/migrations/20261101090000_wp_streak_planned_a.sql" "$MIG"; do
  "${P[@]}" -d e1 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e1 -q -At -F '|' -f "$ROOT/supabase/tests/c2280_e1_expedicoes.test.sql" 2>&1)" || true
echo "$OUT" | grep -E 'FALHA|ERROR|^[0-9]+\|[0-9]+$' || true
echo "$OUT" | tail -1 | grep -q '|0$' && echo "PROVA SQL OK ($(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções)" || { echo "PROVA SQL COM FALHAS" >&2; exit 1; }
