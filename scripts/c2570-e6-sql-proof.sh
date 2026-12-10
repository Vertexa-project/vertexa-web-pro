#!/usr/bin/env bash
# Prova SQL da Entrega 6 do cartão 2570 (relatórios da agenda) num Postgres LOCAL descartável (nunca produção).
# Aplica stubs + FIN-E1 + A1 + autoagenda E7 + migração da E2 + a migração da E6 DUAS vezes (idempotência) e roda scripts/c2570-e6-proof.sql
# (totais, outra clínica, papéis, lista sem dado clínico, desempenho com 5 mil consultas). Uso: scripts/c2570-e6-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migração da E6 (mutação).
set -euo pipefail
PORT="${1:-55876}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c2570e6-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1 -c max_connections=60' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database e6" >/dev/null
M="$ROOT/supabase/migrations"; T="$ROOT/supabase/tests"; S="$ROOT/scripts"
E2="$M/20261210100000_c2570_e2_agenda.sql"
MIG="${MIGRATION:-$M/20261210170000_c2570_e6_relatorios_agenda.sql}"
export PGOPTIONS="-c client_min_messages=warning"
for f in "$T/fin_local_stub.sql" "$M/20261113100000_fin_e1_base.sql" "$T/a3_stub.sql" "$T/c2055_e7_stub.sql" "$M/20261124100000_auto_a1_pre_consulta.sql" "$M/20261204170000_c2055_e7_autoagenda.sql" "$E2" "$MIG" "$MIG"; do
  "${P[@]}" -d e6 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e6 -q -At -v ON_ERROR_STOP=1 -F '|' -f "${PROOF:-$S/c2570-e6-proof.sql}" 2>&1)" || true
echo "$OUT" | grep -E "FALHA|=>|ERROR|CONTEXT|PERF" | head -${TAILN:-30} || true
if echo "$OUT" | tail -1 | grep -q '|0$'; then echo "PROVA SQL OK (C2570 E6): $(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções; migração aplicada 2x"; else echo "PROVA SQL COM FALHAS" >&2; echo "$OUT" | tail -5 >&2; exit 1; fi
