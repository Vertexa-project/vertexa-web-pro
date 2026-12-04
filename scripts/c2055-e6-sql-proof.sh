#!/usr/bin/env bash
# Prova SQL da Entrega 6 do cartão 2055 (conciliação de medicamentos e aplicações, Quadro #2055) num Postgres LOCAL descartável (nunca produção).
# Aplica fin_local_stub + FIN-E1/E2 + a3_stub + FIN-E3 + migration A3 + semente A3 + stub E6 + as funções REAIS de acesso da E5 (extraídas da migration, não copiadas)
# + a migration E6 (DUAS vezes: idempotência da cópia da A3), roda supabase/tests/c2055_e6_medicamentos.test.sql e depois refaz as provas da E1 à E5 (SKIP_REG=1 pula).
# Uso: scripts/c2055-e6-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migration da E6 (usado em scripts/c2055-e6-mutation.sh).
set -euo pipefail
PORT="${1:-55841}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c2055e6-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database e6" >/dev/null
M="$ROOT/supabase/migrations"; T="$ROOT/supabase/tests"
MIG="${MIGRATION:-$M/20261204150000_c2055_e6_medicamentos.sql}"
# funções reais da E5 que a E6 usa (tpl_blocked_role e clinical_can_access_patient)
python3 - "$M/20261204140000_c2055_e5_prontuario_modelos.sql" "$D/e5_helpers.sql" <<'PY'
import re, sys
s = open(sys.argv[1]).read(); out = []
for name in ("private.tpl_blocked_role", "private.clinical_can_access_patient"):
    i = s.index("create or replace function " + name + "(")
    j = s.index("$$;", s.index("$$", s.index("as $$", i) + 5)) + 3
    out.append(s[i:j])
open(sys.argv[2], "w").write("\n\n".join(out) + "\ngrant execute on all functions in schema private to authenticated;\n")
PY
export PGOPTIONS="-c client_min_messages=warning"
for f in "$T/fin_local_stub.sql" "$M/20261113100000_fin_e1_base.sql" "$M/20261113180000_fin_e2_vendas.sql" "$T/a3_stub.sql" "$M/20261113230000_fin_e3_estoque.sql" "$M/20261124130000_auto_a3_medicacao.sql" \
         "$T/c2055_e6_a3_seed.sql" "$T/c2055_e6_stub.sql" "$D/e5_helpers.sql" "$MIG" "$MIG"; do
  "${P[@]}" -d e6 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e6 -q -At -F '|' -f "$T/c2055_e6_medicamentos.test.sql" 2>&1)" || true
echo "$OUT" | grep -E 'FALHA|=>|ERROR|CONTEXT|^[0-9]+\|[0-9]+$' | tail -${TAILN:-25} || true
if echo "$OUT" | tail -1 | grep -q '|0$'; then echo "PROVA SQL OK (C2055 E6): $(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções; migration aplicada 2x"; else echo "PROVA SQL COM FALHAS" >&2; exit 1; fi
if [ -z "${SKIP_REG:-}" ]; then
  "$ROOT/scripts/c2055-e5-sql-proof.sh" "$((PORT + 10))" || { echo "REGRESSÃO DAS E1 A E5 FALHOU" >&2; exit 1; }
fi
