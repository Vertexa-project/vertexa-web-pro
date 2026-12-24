#!/usr/bin/env bash
# Prova SQL do cartão #3428 E4 (blocos de exames salvos) (exames laboratoriais favoritos) num Postgres LOCAL descartável (nunca produção).
# Aplica stub + FIN-E1..E9 + funções tpl_* reais da E5 + stub E3 + migration E3 (modelos) + a migration do #3428 E4 (blocos de exames salvos) (DUAS vezes: idempotência), roda supabase/tests/c3428_e4_blocos.test.sql e apaga tudo.
# Uso: scripts/c3428e4-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migration (prova de mutação).
set -euo pipefail
PORT="${1:-55660}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="/var/tmp/dizevolv-ops/pg-c3428e4-$$"
mkdir -p "$D" && chown postgres "$D"
cleanup() { su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"; }
trap cleanup EXIT
if ss -ltn | grep -q ":$PORT "; then echo "porta $PORT ocupada" >&2; exit 2; fi
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1 -c jit=off' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1)
"${P[@]}" -c "create database e84" >/dev/null
M="$ROOT/supabase/migrations"; T="$ROOT/supabase/tests"
E3MIG="$M/20261209160000_c2660_e3_pedido_exame_modelos.sql"
MIG="${MIGRATION:-$M/20261222190000_c3428_e4_pedido_em_bloco.sql}"
LAY="$M/20261223230000_c3428_e4_forma_pdf_exames.sql"
# funções tpl_* reais da E5 (modelos): extraídas da migration, não copiadas
python3 - "$M/20261204140000_c2055_e5_prontuario_modelos.sql" "$D/e5_helpers.sql" <<'PY'
import sys
s = open(sys.argv[1]).read(); out = []
for name in ("blocked_role", "no_desk_role", "my_prof", "my_clinic", "is_manager", "reads_institutional", "reads_platform", "can_read", "can_write"):
    i = s.index("create or replace function private.tpl_" + name + "(")
    j = s.index("$$;", s.index("as $$", i) + 5) + 3
    out.append(s[i:j])
open(sys.argv[2], "w").write("\n\n".join(out) + "\ngrant execute on all functions in schema private to authenticated;\n")
PY
export PGOPTIONS="-c client_min_messages=warning"
for f in "$T/fin_local_stub.sql" "$T/fin_e9_stub.sql" "$M/20261113100000_fin_e1_base.sql" "$M/20261113180000_fin_e2_vendas.sql" "$T/fin_e4_stub.sql" "$T/fin_e5_stub.sql" \
         "$M/20261113230000_fin_e3_estoque.sql" "$M/20261114090000_fin_e4_atendimento.sql" "$M/20261114100000_fin_e4_clinical_pro.sql" "$T/fin_e6_stub.sql" \
         "$M/20261114180000_fin_e5_repasse.sql" "$M/20261115100000_fin_e6_fechamento.sql" "$M/20261115120000_fin_e6_answer_refresh.sql" "$M/20261116100000_fin_e7_painel.sql" "$M/20261116120000_fin_titles_by_settled.sql" \
         "$M/20261117100000_fin_e8_inventario.sql" "$M/20261117120000_fin_e8_reverse_keep_avg.sql" "$M/20261118100000_fin_e9_documentos.sql" "$M/20261118140000_fin_e9_docs_fixes.sql" \
         "$T/c2660_e3_stub.sql" "$D/e5_helpers.sql" "$E3MIG" "$MIG" "$MIG" "$LAY" "$LAY"; do
  "${P[@]}" -d e84 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
# tabela CID-10 (2x: idempotência): total oficial, leitura só para quem está logado, sem escrita
for i in 1 2; do "${P[@]}" -d e84 -f "$M/20261222190100_c3428_e4_cid10.sql" >/dev/null 2>"$D/err" || { cat "$D/err" >&2; exit 1; }; done
CID="$("${P[@]}" -d e84 -At -c "select count(*) || ' ' || has_table_privilege('authenticated','public.cid10_codes','select') || ' ' || has_table_privilege('anon','public.cid10_codes','select') || ' ' || has_table_privilege('authenticated','public.cid10_codes','insert') from public.cid10_codes")"
[ "$CID" = "14233 true false false" ] && echo "CID-10 OK: $CID" || { echo "CID-10 FALHOU: $CID" >&2; exit 1; }
# TUSS 22 (2x): 5998 códigos oficiais; a proposta de vínculo não é lida por quem está logado (só revisão)
for i in 1 2; do "${P[@]}" -d e84 -f "$M/20261222190200_c3428_e4_tuss.sql" >/dev/null 2>"$D/err" || { cat "$D/err" >&2; exit 1; }; done
TUSS="$("${P[@]}" -d e84 -At -c "select (select count(*) from public.tuss_procedures) || ' ' || (select count(*) from public.tuss_exam_proposals where status='proposta') || ' ' || has_table_privilege('authenticated','public.tuss_exam_proposals','select') || ' ' || has_table_privilege('anon','public.tuss_procedures','select')")"
[ "$TUSS" = "5998 40 false false" ] && echo "TUSS OK: $TUSS" || { echo "TUSS FALHOU: $TUSS" >&2; exit 1; }
OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e84 -q -At -F '|' -f "$T/c3428_e4_blocos.test.sql" 2>&1)" || true
echo "$OUT" | grep -E 'FALHA|ERROR|^[0-9]+\|[0-9]+$' || true
echo "$OUT" | tail -1 | grep -q '|0$' && echo "PROVA SQL OK C3428 E4 ($(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções; migration aplicada 2x)" || { echo "PROVA SQL COM FALHAS" >&2; exit 1; }
