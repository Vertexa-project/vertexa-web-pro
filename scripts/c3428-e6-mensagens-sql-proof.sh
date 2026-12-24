#!/usr/bin/env bash
# Prova SQL da C18 (#3428 E6: link da consulta, Pix e avaliação) num Postgres LOCAL descartável (nunca produção). Uso: scripts/c3428-e6-mensagens-sql-proof.sh [porta]
set -euo pipefail
PORT="${1:-55897}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c3428e6m-$$"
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
"${P[@]}" -c "create database e6" >/dev/null
NEW="$M/20261224130000_c3428_e6_mensagens_agenda.sql"
apply e6 "${BASE[@]}" "$M/20261210170000_c2570_e6_relatorios_agenda.sql" "$M/20261210180000_c2570_d196_ajustes.sql" "$T/c2570_e5_stub.sql" "$MIG" "$M/20261224110000_c3428_e6_agenda_servico_valor.sql" "$NEW" "$NEW"
# mesmo cenário da prova da E5 (até a linha Z0) e as asserções novas
{ sed -n '1,/^select pg_temp.chk(.Z0/p' "$S/c2570-e5-proof.sql"; cat "$S/c3428-e6-mensagens-proof.sql"; } > "$D/prova.sql"; chmod 644 "$D/prova.sql"
verdict "PROVA SQL (C3428 E6 mensagens; migração aplicada 2x)" "$(run e6 "$D/prova.sql")"
