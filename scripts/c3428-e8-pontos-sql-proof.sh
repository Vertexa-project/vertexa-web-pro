#!/usr/bin/env bash
# Prova SQL da C16 (#3428 E8) num Postgres LOCAL descartável (nunca produção). Motor de adesão e regras de acesso vêm das
# migrações reais; a migração nova é aplicada DUAS vezes. Uso: scripts/c3428-e8-pontos-sql-proof.sh [porta]
set -euo pipefail
PORT="${1:-55898}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c3428e8-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres -E UTF8 >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database e8 encoding 'UTF8' template template0" >/dev/null
M="$ROOT/supabase/migrations"
export PGOPTIONS="-c client_min_messages=warning"
export PGTZ="America/Sao_Paulo"
MOTOR="$M/20261222170000_c3428_e2b_motor.sql"
{ sed -n '/^create or replace function private.tpl_blocked_role/,/^\$\$;/p' "$M/20261204140000_c2055_e5_prontuario_modelos.sql"
  sed -n '/^create or replace function private.clinical_can_access_patient/,/^\$\$;/p' "$M/20261204140000_c2055_e5_prontuario_modelos.sql"
  sed -n '/^create or replace function private.clinical_current_professional/,/^\$\$;/p;/^create or replace function public.clinical_save_field/,/^end \$\$;/p' "$M/20261113120000_clinical_encounters.sql"
  sed -n '/^create or replace function private.clinical_template_has_key/,/^\$\$;/p' "$M/20261113130000_clinical_template_v2.sql"
  sed -n '/^create or replace function public.patient_current_weights/,/^grant execute on function public.patient_current_weights/p;/^create or replace function private.patient_adherence_rows/,/^revoke all on function private.patient_adherence_rows/p' "$MOTOR"
} > "$D/real.sql"; chmod 644 "$D/real.sql"
MIG="${MIGRATION:-$M/20261224190000_c3428_e8_pontos_preparo.sql}"
for f in "$ROOT/supabase/tests/c3428_e8_pontos_stub.sql" "$D/real.sql" "$MIG" "$MIG"; do
  "${P[@]}" -d e8 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
OUT="$("${P[@]}" -d e8 -At -f "$ROOT/scripts/c3428-e8-pontos-proof.sql" 2>&1)" || { echo "$OUT" | tail -30 >&2; exit 1; }
if echo "$OUT" | tail -1 | grep -q '|0$'; then echo "PROVA SQL OK (C3428 E8): $(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções, 0 falhas"; else echo "PROVA SQL COM FALHAS" >&2; echo "$OUT" | grep -E 'FALHA|ERROR|\|' | tail -30 >&2; exit 1; fi
