#!/usr/bin/env bash
# Roteiro de ponta a ponta do WhatsApp (#2577) num Postgres LOCAL descartável: handler REAL do webhook + banco REAL (migration aplicada), POSTs assinados
# com App Secret de teste. Nada vai a produção. Uso: scripts/c2577-simulate-local.sh [porta]
set -euo pipefail
PORT="${1:-55578}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c2577-sim-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database c2577sim" >/dev/null
for f in "$ROOT/supabase/tests/fin_local_stub.sql" "$ROOT/supabase/tests/c2577_stub.sql" "$ROOT/supabase/migrations/20261210120000_c2577_whatsapp_crm.sql"; do
  "${P[@]}" -d c2577sim -f "$f" >/dev/null
done
"${P[@]}" -d c2577sim -c "
  insert into public.profiles (id, auth_user_id, full_name) values ('25770000-0000-0000-0000-0000000000d1', '25770000-0000-0000-0000-0000000000d1', 'Admin Simulação');
  insert into public.clinics (id, name, owner_profile_id) values ('25770000-0000-0000-0000-00000000d001', 'Clínica Simulação', '25770000-0000-0000-0000-0000000000d1');
  insert into private.billing_commercial_contracts (clinic_id, plan_version_id, status, effective_from)
    select '25770000-0000-0000-0000-00000000d001', pv.id, 'active', now() - interval '1 day' from private.billing_plan_versions pv join private.billing_plans p on p.id = pv.plan_id where p.code = 'apex';"
cd "$ROOT"
deno run --no-lock --node-modules-dir=none --allow-net --allow-run --allow-env --allow-read scripts/c2577-simulate-inbound.ts --local --db "host=127.0.0.1 port=$PORT dbname=c2577sim user=postgres"
