#!/usr/bin/env bash
# Prova SQL da Entrega 5 do cartão 2570 (mensagens automáticas da consulta + mensagens rápidas) num Postgres LOCAL descartável (nunca produção).
# Aplica fin_local_stub + FIN-E1 + a3_stub + stub E7 + A1 + autoagenda E7 + agenda E2 + stub E3 + E3 + E4, o stub da E5 e a migração da E5 DUAS vezes
# (idempotência) e roda scripts/c2570-e5-proof.sql (begin..rollback). Depois (SKIP_REG=1 pula) monta a cadeia completa E3+E4+E6+D196+E5 e roda em cima dela as
# provas E3, E4, E6 e D196 (regressão). Uso: scripts/c2570-e5-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migração da E5 (prova de mutação).
set -euo pipefail
PORT="${1:-55875}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c2570e5-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1 -c max_connections=60 -c jit=off' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
M="$ROOT/supabase/migrations"; T="$ROOT/supabase/tests"; S="$ROOT/scripts"
MIG="${MIGRATION:-$M/20261210200000_c2570_e5_mensagens_automaticas.sql}"
export PGOPTIONS="-c client_min_messages=warning"
BASE=("$T/fin_local_stub.sql" "$M/20261113100000_fin_e1_base.sql" "$T/a3_stub.sql" "$T/c2055_e7_stub.sql" "$M/20261124100000_auto_a1_pre_consulta.sql" "$M/20261204170000_c2055_e7_autoagenda.sql" "$M/20261210100000_c2570_e2_agenda.sql" "$T/c2570_e3_stub.sql" "$M/20261210150000_c2570_e3_pagina_publica.sql" "$M/20261210160000_c2570_e4_teleconsulta.sql")
apply() { # db arquivo...
  local db="$1"; shift
  for f in "$@"; do "${P[@]}" -d "$db" -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f ($db)" >&2; cat "$D/err" >&2; exit 1; }; done
}
run() { # db arquivo
  psql -h 127.0.0.1 -p "$PORT" -U postgres -d "$1" -q -At -v ON_ERROR_STOP=1 -F '|' -f "$2" 2>&1 || true
}
verdict() { # nome saída
  echo "$2" | grep -E "FALHA|=>|ERROR|CONTEXT|^[0-9]+\|[0-9]+\$" | head -${TAILN:-40} || true
  if echo "$2" | tail -1 | grep -q '|0$'; then echo "$1 OK: $(echo "$2" | tail -1 | cut -d'|' -f1) asserções"; else echo "$1 COM FALHAS" >&2; echo "$2" | tail -5 >&2; exit 1; fi
}
"${P[@]}" -c "create database e5" >/dev/null
apply e5 "${BASE[@]}" "$T/c2570_e5_stub.sql" "$MIG" "$MIG"
verdict "PROVA SQL (C2570 E5; migração aplicada 2x)" "$(run e5 "$S/c2570-e5-proof.sql")"
if [ -z "${SKIP_REG:-}" ]; then
  # cadeia completa em produção: E3 + E4 + E6 + D196 e, por cima, a E5; cada prova de regressão roda numa cópia limpa
  "${P[@]}" -c "create database chain" >/dev/null
  apply chain "${BASE[@]}" "$M/20261210170000_c2570_e6_relatorios_agenda.sql" "$M/20261210180000_c2570_d196_ajustes.sql" "$T/c2570_e5_stub.sql" "$MIG"
  for r in e3 e4 e6 d196; do
    "${P[@]}" -c "create database reg_$r template chain" >/dev/null
    verdict "REGRESSÃO ${r^^} com a E5 por cima" "$(run "reg_$r" "$S/c2570-$r-proof.sql")"
  done
fi
