#!/usr/bin/env bash
# Prova SQL do Quadro #3428 · Entrega 3 num Postgres LOCAL descartável (nunca produção): migration aplicada DUAS vezes, asserções,
# guia do paciente sem hipótese (sobre o stub do #3183), reversão e reaplicação. Uso: scripts/c3428-e3-sql-proof.sh [porta]
set -euo pipefail
PORT="${1:-55842}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c3428e3-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
M="$ROOT/supabase/migrations"; T="$ROOT/supabase/tests"
MIG="${MIGRATION:-$M/20261222180000_c3428_e3_prontuario_desfecho.sql}"
export PGOPTIONS="-c client_min_messages=warning"
apply() { local db="$1"; shift; for f in "$@"; do "${P[@]}" -d "$db" -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }; done; }
BASE=("$T/local_stub.sql" "$T/c2055_e5_stub.sql" "$T/c2055_e5_fixture.sql" "$M/20261113120000_clinical_encounters.sql" "$M/20261113123000_clinical_versions_rpc.sql" "$M/20261113130000_clinical_template_v2.sql" "$M/20261204140000_c2055_e5_prontuario_modelos.sql" "$T/c3428_e3_stub.sql")
run_tests() { local out; out="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d "$1" -q -At -f "$T/c3428_e3_prontuario_desfecho.test.sql" 2>&1)" || true
  echo "$out" | grep -E 'FALHA|ERROR|CONTEXT' || true
  echo "$out" | tail -1 | grep -q '|0$' || { echo "PROVA SQL COM FALHAS" >&2; echo "$out" | tail -20 >&2; exit 1; }
  echo "PROVA SQL OK: $(echo "$out" | tail -1 | cut -d'|' -f1) asserções ($1)"; }

"${P[@]}" -c "create database e3" >/dev/null
apply e3 "${BASE[@]}" "$MIG" "$MIG"
run_tests e3

# reversão e volta
"${P[@]}" -c "create database e3r" >/dev/null
apply e3r "${BASE[@]}" "$MIG" "$T/c3428_e3_rollback.sql"
LEFT="$("${P[@]}" -d e3r -At -c "select count(*) from information_schema.tables where table_name in ('clinic_features','clinical_encounter_items')")"
[ "$LEFT" = "0" ] || { echo "reversão deixou tabelas" >&2; exit 1; }
apply e3r "$MIG"
run_tests e3r

# guia do paciente
"${P[@]}" -c "create database g" >/dev/null
apply g "$T/fin_local_stub.sql" "$T/c2055_e1_stub.sql" "$T/c3183_stub.sql" "$M/20261217150000_c3183_guia_ic.sql"
"${P[@]}" -d g -c "alter table public.clinical_encounters add column template_snapshot jsonb" >/dev/null
awk '/-- ───────────────────────── 5\)/{on=1} /-- ───────────────────────── grants/{on=0} on' "$MIG" > "$D/guia.sql"
apply g "$D/guia.sql"
OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d g -q -At -f "$T/c3428_e3_guia.test.sql" 2>&1)" || true
echo "$OUT" | tail -1
echo "$OUT" | grep -q '^GUIA OK' || exit 1
