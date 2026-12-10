#!/usr/bin/env bash
# Prova SQL da Entrega 3 do cartão 2570 (página pública de agendamento para paciente novo) num Postgres LOCAL descartável (nunca produção).
# Aplica fin_local_stub + FIN-E1 + a3_stub + stub E7 + A1 + autoagenda E7 + agenda E2 + stub E3, aplica a migração da E3 DUAS vezes (idempotência) e roda
# scripts/c2570-e3-proof.sql (begin..rollback). Depois repete a prova da E7 e a da E2 em cima da migração nova (regressão). SKIP_REG=1 pula a regressão.
# Uso: scripts/c2570-e3-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migração da E3 (prova de mutação).
set -euo pipefail
PORT="${1:-55873}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c2570e3-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1 -c max_connections=60 -c jit=off' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
M="$ROOT/supabase/migrations"; T="$ROOT/supabase/tests"; S="$ROOT/scripts"
MIG="${MIGRATION:-$M/20261210150000_c2570_e3_pagina_publica.sql}"
export PGOPTIONS="-c client_min_messages=warning"
BASE=("$T/fin_local_stub.sql" "$M/20261113100000_fin_e1_base.sql" "$T/a3_stub.sql" "$T/c2055_e7_stub.sql" "$M/20261124100000_auto_a1_pre_consulta.sql" "$M/20261204170000_c2055_e7_autoagenda.sql" "$M/20261210100000_c2570_e2_agenda.sql" "$T/c2570_e3_stub.sql")
"${P[@]}" -c "create database e3" >/dev/null
for f in "${BASE[@]}" "$MIG" "$MIG"; do
  "${P[@]}" -d e3 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e3 -q -At -v ON_ERROR_STOP=1 -F '|' -f "${PROOF:-$S/c2570-e3-proof.sql}" 2>&1)" || true
echo "$OUT" | grep -E "FALHA|=>|ERROR|CONTEXT|PERF|^[0-9]+\|[0-9]+\$" | head -${TAILN:-40} || true
if echo "$OUT" | tail -1 | grep -q '|0$'; then echo "PROVA SQL OK (C2570 E3): $(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções; migração aplicada 2x"; else echo "PROVA SQL COM FALHAS" >&2; echo "$OUT" | tail -5 >&2; exit 1; fi
if [ -z "${SKIP_REG:-}" ]; then
  # regressão: a prova da E7 (autoagenda) e a da E2 inteiras, com a migração da E3 por cima
  "${P[@]}" -c "create database e7r" >/dev/null
  for f in "$T/fin_local_stub.sql" "$M/20261113100000_fin_e1_base.sql" "$T/a3_stub.sql" "$T/c2055_e7_stub.sql" "$M/20261124100000_auto_a1_pre_consulta.sql" "$M/20261204170000_c2055_e7_autoagenda.sql" "$M/20261210100000_c2570_e2_agenda.sql" "$T/c2570_e3_stub.sql" "$MIG"; do
    "${P[@]}" -d e7r -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f (e7r)" >&2; cat "$D/err" >&2; exit 1; }
  done
  O7="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e7r -q -At -v ON_ERROR_STOP=1 -F '|' -f "$T/c2055_e7_autoagenda.test.sql" 2>&1)" || true
  echo "$O7" | grep -E 'FALHA|=>|ERROR|CONTEXT' | head -20 || true
  if echo "$O7" | tail -1 | grep -q '|0$'; then echo "REGRESSÃO E7 OK: $(echo "$O7" | tail -1 | cut -d'|' -f1) asserções da autoagenda passam com a migração da E3"; else echo "REGRESSÃO DA E7 COM FALHAS" >&2; exit 1; fi
  "${P[@]}" -c "create database e2r" >/dev/null
  for f in "$T/fin_local_stub.sql" "$M/20261113100000_fin_e1_base.sql" "$T/a3_stub.sql" "$T/c2055_e7_stub.sql" "$M/20261124100000_auto_a1_pre_consulta.sql" "$M/20261204170000_c2055_e7_autoagenda.sql" "$S/c2570-e2-legacy-seed.sql" "$M/20261210100000_c2570_e2_agenda.sql" "$T/c2570_e3_stub.sql" "$MIG"; do
    "${P[@]}" -d e2r -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f (e2r)" >&2; cat "$D/err" >&2; exit 1; }
  done
  O2="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e2r -q -At -v ON_ERROR_STOP=1 -F '|' -f "$S/c2570-e2-proof.sql" 2>&1)" || true
  echo "$O2" | grep -E 'FALHA|=>|ERROR|CONTEXT' | head -20 || true
  if echo "$O2" | tail -1 | grep -q '|0$'; then echo "REGRESSÃO E2 OK: $(echo "$O2" | tail -1 | cut -d'|' -f1) asserções da agenda passam com a migração da E3"; else echo "REGRESSÃO DA E2 COM FALHAS" >&2; exit 1; fi
fi
