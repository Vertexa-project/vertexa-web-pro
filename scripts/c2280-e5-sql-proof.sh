#!/usr/bin/env bash
# Prova SQL da Entrega 5 das Expedições (painel do profissional, Quadro #2280) num Postgres LOCAL descartável (nunca produção).
# Aplica fin_local_stub + stubs E1/E2/E3/E4/E5 + migrations REAIS (sequência, E1, E2, E2-concluídas, E3, E4) + migration E5, roda a prova da E5
# (supabase/tests/c2280_e5_painel.test.sql) e a REGRESSÃO E4 + E3 + E2 + E1 (a E5 só acrescenta o painel; nada anterior pode mudar).
# Uso: scripts/c2280-e5-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migration E5 (usado em scripts/c2280-e5-mutation.sh).
set -euo pipefail
PORT="${1:-55594}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c2280e5-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database e5" >/dev/null
MIG="${MIGRATION:-$ROOT/supabase/migrations/20261203150000_c2280_e5_painel.sql}"
for f in "$ROOT/supabase/tests/fin_local_stub.sql" "$ROOT/supabase/tests/c2280_e1_stub.sql" "$ROOT/supabase/tests/c2280_e2_stub.sql" "$ROOT/supabase/tests/c2280_e3_stub.sql" "$ROOT/supabase/tests/c2280_e4_stub.sql" "$ROOT/supabase/tests/c2280_e5_stub.sql" \
         "$ROOT/supabase/migrations/20261101090000_wp_streak_planned_a.sql" "$ROOT/supabase/migrations/20261203100000_c2280_e1_expedicoes_base.sql" \
         "$ROOT/supabase/migrations/20261203110000_c2280_e2_selos_medalhas.sql" "$ROOT/supabase/migrations/20261203120000_c2280_e2_concluidas.sql" "$ROOT/supabase/migrations/20261203130000_c2280_e3_cordada.sql" \
         "$ROOT/supabase/migrations/20261203140000_c2280_e4_mural.sql" "$MIG"; do
  "${P[@]}" -d e5 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
run() { # arquivo de teste → imprime FALHAs e devolve 0 se "|0" no total
  local OUT; OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e5 -q -At -F '|' -f "$1" 2>&1)" || true
  echo "$OUT" | grep -E 'FALHA|ERROR|^[0-9]+\|[0-9]+$' || true
  echo "$OUT" | tail -1 | grep -q '|0$' && { echo "OK $(basename "$1"): $(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções"; return 0; } || return 1
}
RC=0
run "$ROOT/supabase/tests/c2280_e5_painel.test.sql" || RC=1
run "$ROOT/supabase/tests/c2280_e4_mural.test.sql" || RC=1
run "$ROOT/supabase/tests/c2280_e3_cordada.test.sql" || RC=1
run "$ROOT/supabase/tests/c2280_e2_selos_medalhas.test.sql" || RC=1
run "$ROOT/supabase/tests/c2280_e1_expedicoes.test.sql" || RC=1
[ $RC -eq 0 ] && echo "PROVA SQL OK (E5 + regressão E4 + E3 + E2 + E1)" || { echo "PROVA SQL COM FALHAS" >&2; exit 1; }
