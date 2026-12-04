#!/usr/bin/env bash
# Prova SQL da Entrega 7 do cartão 2055 (agenda com autoagendamento pelo paciente, Quadro #2055) num Postgres LOCAL descartável (nunca produção).
# Aplica fin_local_stub + FIN-E1 + a3_stub + stub E7 (policies reais de appointments) + migration A1 (o gatilho da pré-consulta tem que seguir funcionando)
# + a migration E7 (DUAS vezes: idempotência), roda supabase/tests/c2055_e7_autoagenda.test.sql (begin..rollback) e depois a CONCORRÊNCIA REAL
# (supabase/tests/c2055_e7_concurrency.sh: várias sessões psql ao mesmo tempo, só uma reserva) e refaz as provas E1 a E6 (SKIP_REG=1 pula).
# Uso: scripts/c2055-e7-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migration da E7 (usado em scripts/c2055-e7-mutation.sh). SKIP_CONC=1 pula a concorrência.
set -euo pipefail
PORT="${1:-55851}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c2055e7-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1 -c max_connections=60' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database e7" >/dev/null
M="$ROOT/supabase/migrations"; T="$ROOT/supabase/tests"
MIG="${MIGRATION:-$M/20261204170000_c2055_e7_autoagenda.sql}"
export PGOPTIONS="-c client_min_messages=warning"
for f in "$T/fin_local_stub.sql" "$M/20261113100000_fin_e1_base.sql" "$T/a3_stub.sql" "$T/c2055_e7_stub.sql" "$M/20261124100000_auto_a1_pre_consulta.sql" "$MIG" "$MIG"; do
  "${P[@]}" -d e7 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e7 -q -At -v ON_ERROR_STOP=1 -F '|' -f "$T/c2055_e7_autoagenda.test.sql" 2>&1)" || true
echo "$OUT" | grep -E 'FALHA|=>|ERROR|CONTEXT|^[0-9]+\|[0-9]+$' | head -${TAILN:-25} || true
if echo "$OUT" | tail -1 | grep -q '|0$'; then echo "PROVA SQL OK (C2055 E7): $(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções; migration aplicada 2x"; else echo "PROVA SQL COM FALHAS" >&2; exit 1; fi
if [ -z "${SKIP_CONC:-}" ]; then
  PORT="$PORT" "$T/c2055_e7_concurrency.sh" || { echo "CONCORRÊNCIA FALHOU" >&2; exit 1; }
fi
if [ -z "${SKIP_REG:-}" ]; then
  "$ROOT/scripts/c2055-e6-sql-proof.sh" "$((PORT + 10))" || { echo "REGRESSÃO DAS E1 A E6 FALHOU" >&2; exit 1; }
fi
