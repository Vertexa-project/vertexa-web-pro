#!/usr/bin/env bash
# Prova SQL dos ajustes D196 do cartão 2570 num Postgres LOCAL descartável (nunca produção).
# Aplica stubs + FIN-E1 + A1 + E7 + E2 + stub E3 + E3 + E4 + E6 + a migração D196 DUAS vezes (idempotência) e roda scripts/c2570-d196-proof.sql (begin..rollback).
# Uso: scripts/c2570-d196-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migração D196 (prova de mutação).
set -euo pipefail
PORT="${1:-55877}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c2570d196-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1 -c max_connections=60 -c jit=off' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
M="$ROOT/supabase/migrations"; T="$ROOT/supabase/tests"; S="$ROOT/scripts"
MIG="${MIGRATION:-$M/20261210180000_c2570_d196_ajustes.sql}"
export PGOPTIONS="-c client_min_messages=warning"
"${P[@]}" -c "create database d196" >/dev/null
for f in "$T/fin_local_stub.sql" "$M/20261113100000_fin_e1_base.sql" "$T/a3_stub.sql" "$T/c2055_e7_stub.sql" "$M/20261124100000_auto_a1_pre_consulta.sql" "$M/20261204170000_c2055_e7_autoagenda.sql" \
         "$M/20261210100000_c2570_e2_agenda.sql" "$T/c2570_e3_stub.sql" "$M/20261210150000_c2570_e3_pagina_publica.sql" "$M/20261210160000_c2570_e4_teleconsulta.sql" "$M/20261210170000_c2570_e6_relatorios_agenda.sql" "$MIG" "$MIG"; do
  "${P[@]}" -d d196 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d d196 -q -At -v ON_ERROR_STOP=1 -F '|' -f "$S/c2570-d196-proof.sql" 2>&1)" || true
echo "$OUT" | grep -E "FALHA|=>|ERROR|CONTEXT|^[0-9]+\|[0-9]+\$" | head -${TAILN:-40} || true
if echo "$OUT" | tail -1 | grep -q '|0$'; then echo "PROVA SQL OK (C2570 D196): $(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções; migração aplicada 2x"; else echo "PROVA SQL COM FALHAS" >&2; echo "$OUT" | tail -5 >&2; exit 1; fi
# regressão: as provas da E3, E4 e E6 inteiras no MESMO banco (todas as migrações + D196 aplicadas). SKIP_REG=1 pula.
if [ -z "${SKIP_REG:-}" ]; then
  for pf in c2570-e3-proof.sql c2570-e4-proof.sql c2570-e6-proof.sql; do
    R="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d d196 -q -At -v ON_ERROR_STOP=1 -F '|' -f "$S/$pf" 2>&1)" || true
    echo "$R" | grep -E "FALHA|=>|ERROR|CONTEXT" | head -20 || true
    if echo "$R" | tail -1 | grep -q '|0$'; then echo "REGRESSÃO OK: $pf $(echo "$R" | tail -1 | cut -d'|' -f1) asserções com a D196 por cima"; else echo "REGRESSÃO COM FALHAS: $pf" >&2; echo "$R" | tail -5 >&2; exit 1; fi
  done
fi
