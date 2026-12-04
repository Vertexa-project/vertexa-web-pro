#!/usr/bin/env bash
# Prova SQL da Entrega 5 do cartão 2055 (prontuário com modelos, Quadro #2055) num Postgres LOCAL descartável (nunca produção).
# Aplica local_stub + c2055_e5_stub, as 3 migrations da consulta assistida (20261113*) e a da E5, roda supabase/tests/c2055_e5_modelos.test.sql e a prova de RLS da
# consulta assistida (clinical_rls_proof.sql) sobre o mesmo banco. Depois refaz as provas das E1 a E4 (SKIP_REG=1 pula).
# Uso: scripts/c2055-e5-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migration da E5 (usado em scripts/c2055-e5-mutation.sh).
set -euo pipefail
PORT="${1:-55812}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c2055e5-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database e5" >/dev/null
M="$ROOT/supabase/migrations"; T="$ROOT/supabase/tests"
MIG="${MIGRATION:-$M/20261204140000_c2055_e5_prontuario_modelos.sql}"
export PGOPTIONS="-c client_min_messages=warning"
for f in "$T/local_stub.sql" "$T/c2055_e5_stub.sql" "$T/c2055_e5_fixture.sql" "$M/20261113120000_clinical_encounters.sql" "$M/20261113123000_clinical_versions_rpc.sql" "$M/20261113130000_clinical_template_v2.sql" "$MIG"; do
  "${P[@]}" -d e5 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
OUT="$(psql ${PSQL_OPTS:-}  -h 127.0.0.1 -p "$PORT" -U postgres -d e5 -q -At -F '|' -f "$T/c2055_e5_modelos.test.sql" 2>&1)" || true
echo "$OUT" | grep -E 'FALHA|ERROR|CONTEXT|PL/pgSQL|^[0-9]+\|[0-9]+$' | tail -${TAILN:-15} || true
if echo "$OUT" | tail -1 | grep -q '|0$'; then echo "PROVA SQL OK (C2055 E5): $(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções"; else echo "PROVA SQL COM FALHAS" >&2; exit 1; fi
# prova de RLS da consulta assistida (a das migrations 20261113*), agora com a E5 aplicada: nada do que já existia pode ter quebrado
{ cat "$T/clinical_rls_proof.sql"; echo "select case when ok then 'OK  ' else 'FALHA' end || ' ' || t || ' | ' || coalesce(detail,'') from res order by n; select 'total=' || count(*) || ' falhas=' || count(*) filter (where not ok) from res;"; } > "$D/rls.sql"
"${P[@]}" -c "create database e5b" >/dev/null
for f in "$T/local_stub.sql" "$T/c2055_e5_stub.sql" "$M/20261113120000_clinical_encounters.sql" "$M/20261113123000_clinical_versions_rpc.sql" "$M/20261113130000_clinical_template_v2.sql" "$MIG"; do
  "${P[@]}" -d e5b -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f (RLS)" >&2; cat "$D/err" >&2; exit 1; }
done
RLS="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e5b -At -f "$D/rls.sql" 2>&1)" || true
echo "$RLS" | grep -E 'FALHA|ERROR|total=' | tail -8 || true
if echo "$RLS" | grep -q 'falhas=0'; then echo "REGRESSÃO DA PROVA DE RLS DA CONSULTA ASSISTIDA OK: $(echo "$RLS" | grep -o 'total=[0-9]*')"; else echo "PROVA DE RLS DA CONSULTA ASSISTIDA COM FALHAS" >&2; echo "$RLS" | tail -20 >&2; exit 1; fi
if [ -z "${SKIP_REG:-}" ]; then
  "$ROOT/scripts/c2055-e4-sql-proof.sh" "$((PORT + 10))" || { echo "REGRESSÃO DAS E1 A E4 FALHOU" >&2; exit 1; }
fi
