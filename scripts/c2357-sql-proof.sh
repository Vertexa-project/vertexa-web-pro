#!/usr/bin/env bash
# Prova SQL do cartão 2357 (novos avatares, 19 keys) num Postgres LOCAL descartável (nunca produção).
# Monta o estado de HOJE (fin_local_stub + stubs/migrations E1-E3 da cordada + stub e migration P7 do avatar), grava DADOS ANTIGOS (8 keys do perfil, 8 da comunidade),
# aplica a migration 20261204180000 DUAS vezes (idempotência) e roda supabase/tests/c2357_avatares.test.sql (begin..rollback):
# aceita as 19, recusa key desconhecida, dados antigos seguem intactos, comunidade aceita as 19 + águia/capivara.
# Uso: scripts/c2357-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migration (usado em mutação).
set -euo pipefail
PORT="${1:-55572}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c2357-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database av" >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
M="$ROOT/supabase/migrations"; T="$ROOT/supabase/tests"
MIG="${MIGRATION:-$M/20261204180000_c2357_avatares.sql}"
apply() { "${P[@]}" -d av -f "$1" >/dev/null 2>"$D/err" || { echo "falhou aplicar $1" >&2; cat "$D/err" >&2; exit 1; }; }
for f in "$T/fin_local_stub.sql" "$T/c2280_e1_stub.sql" "$T/c2280_e2_stub.sql" "$T/c2280_e3_stub.sql" "$M/20261101090000_wp_streak_planned_a.sql" "$M/20261203100000_c2280_e1_expedicoes_base.sql" \
         "$M/20261203110000_c2280_e2_selos_medalhas.sql" "$M/20261203120000_c2280_e2_concluidas.sql" "$M/20261203130000_c2280_e3_cordada.sql" \
         "$T/c2357_stub.sql" "$M/20261123100000_redesign_p7_avatar_tigrezinho.sql" "$T/c2357_old_data.sql" "$MIG" "$MIG"; do apply "$f"; done
OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d av -q -At -v ON_ERROR_STOP=1 -F '|' -f "$T/c2357_avatares.test.sql" 2>&1)" || true
echo "$OUT" | grep -E 'FALHA|=>|ERROR|CONTEXT|^[0-9]+\|[0-9]+$' | head -${TAILN:-25} || true
if echo "$OUT" | tail -1 | grep -q '|0$'; then echo "PROVA SQL OK (C2357): $(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções; migration aplicada 2x"; else echo "PROVA SQL COM FALHAS" >&2; exit 1; fi
