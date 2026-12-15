#!/usr/bin/env bash
# Prova SQL do cartão #2577 (WhatsApp CRM) num Postgres LOCAL descartável (nunca produção).
# Aplica stubs + migration e roda scripts/c2577-proof.sql (begin/rollback). Uso: scripts/c2577-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migration (mutação).
set -euo pipefail
PORT="${1:-55577}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c2577-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database c2577" >/dev/null
MIG="${MIGRATION:-$ROOT/supabase/migrations/20261210120000_c2577_whatsapp_crm.sql}"
COEX="$ROOT/supabase/migrations/20261215120000_c2577_coexistencia.sql"
for f in "$ROOT/supabase/tests/fin_local_stub.sql" "$ROOT/supabase/tests/c2577_stub.sql" "$MIG" "$MIG" "$COEX"; do
  "${P[@]}" -d c2577 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
# como no Supabase: service_role tem os grants das tabelas do schema public (e nenhum no private)
"${P[@]}" -d c2577 -c "grant all on all tables in schema public to service_role"
# idempotência: aplicar a migration de novo não pode falhar
for f in "$COEX"; do "${P[@]}" -d c2577 -f "$f" >/dev/null 2>"$D/err" || { echo "migration $f NÃO é idempotente" >&2; cat "$D/err" >&2; exit 1; }; done
OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d c2577 -q -At -F '|' -f "$ROOT/scripts/c2577-proof.sql" 2>&1)" || true
echo "$OUT" | grep -E 'FALHA|ERROR|^[0-9]+\|[0-9]+$' || true
echo "$OUT" | tail -1 | grep -q '|0$' && echo "PROVA SQL OK ($(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções; migration idempotente)" || { echo "PROVA SQL COM FALHAS" >&2; echo "$OUT" | tail -15 >&2; exit 1; }
