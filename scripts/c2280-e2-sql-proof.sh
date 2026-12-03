#!/usr/bin/env bash
# Prova SQL da Entrega 2 das Expedições (Selos e Medalhas, Quadro #2280) num Postgres LOCAL descartável (nunca produção).
# Aplica fin_local_stub + stubs E1/E2 + a migration REAL da sequência (20261101090000) + migration E1 + migration E2,
# roda a prova da E2 (supabase/tests/c2280_e2_selos_medalhas.test.sql) E a prova da E1 de novo (regressão: a E2 reescreve claim e altitude) e apaga tudo.
# Uso: scripts/c2280-e2-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migration E2 (usado em scripts/c2280-e2-mutation.sh).
set -euo pipefail
PORT="${1:-55490}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c2280e2-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database e2" >/dev/null
MIG="${MIGRATION:-$ROOT/supabase/migrations/20261203110000_c2280_e2_selos_medalhas.sql}"
for f in "$ROOT/supabase/tests/fin_local_stub.sql" "$ROOT/supabase/tests/c2280_e1_stub.sql" "$ROOT/supabase/tests/c2280_e2_stub.sql" \
         "$ROOT/supabase/migrations/20261101090000_wp_streak_planned_a.sql" "$ROOT/supabase/migrations/20261203100000_c2280_e1_expedicoes_base.sql" "$MIG"; do
  "${P[@]}" -d e2 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
run() { # arquivo de teste → imprime FALHAs e devolve 0 se "|0" no total
  local OUT; OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e2 -q -At -F '|' -f "$1" 2>&1)" || true
  echo "$OUT" | grep -E 'FALHA|ERROR|^[0-9]+\|[0-9]+$' || true
  echo "$OUT" | tail -1 | grep -q '|0$' && { echo "OK $(basename "$1"): $(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções"; return 0; } || return 1
}
RC=0
run "$ROOT/supabase/tests/c2280_e2_selos_medalhas.test.sql" || RC=1
run "$ROOT/supabase/tests/c2280_e1_expedicoes.test.sql" || RC=1
[ $RC -eq 0 ] && echo "PROVA SQL OK (E2 + regressão E1)" || { echo "PROVA SQL COM FALHAS" >&2; exit 1; }
