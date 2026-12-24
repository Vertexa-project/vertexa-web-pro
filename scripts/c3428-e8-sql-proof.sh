#!/usr/bin/env bash
# Prova SQL do plano de consulta e retorno (#3428 C15) num Postgres LOCAL descartável (nunca produção). Aplica a cadeia do
# relatório de retorno, a migração nova DUAS vezes, roda a prova nova e a antiga (o front anterior continua funcionando).
# Uso: scripts/c3428-e8-sql-proof.sh [porta]. MIGRATION=<arquivo> troca a migração (prova de mutação).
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
"${P[@]}" -c "create database e5 encoding 'UTF8' template template0" >/dev/null
M="$ROOT/supabase/migrations"; T="$ROOT/supabase/tests"
MIG="${MIGRATION:-$M/20261224180000_c3428_e8_plano_integrado.sql}"
for f in "$T/fin_local_stub.sql" "$M/20261113100000_fin_e1_base.sql" "$T/p6_stub.sql" "$M/20261122100000_redesign_p6_treino_envio_lembretes.sql" \
  "$T/c2114_e6_stub.sql" "$M/20261201180000_c2114_e6_secretaria_hoje.sql" "$T/c2114_e7_stub.sql" "$M/20261201190000_c2114_e7_cronograma_individual.sql" \
  "$T/c2660_e5_stub.sql" "$M/20261209180000_c2660_e5_relatorio_retorno.sql" "$T/c3428_e8_stub.sql" "$M/20261222184100_c3428_d269_retorno_fechamento.sql" "$MIG" "$MIG" "$M/20261224290000_c3428_e8_mesma_data_e_versao.sql" "$M/20261224290000_c3428_e8_mesma_data_e_versao.sql"; do
  "${P[@]}" -d e5 -f "$f" >/dev/null 2>"$D/err" || { echo "falhou aplicar $f" >&2; cat "$D/err" >&2; exit 1; }
done
FAIL=0
OUT="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e5 -q -At -F '|' -f "$T/c3428_e8_plano.test.sql" 2>&1)" || true
echo "$OUT" | grep -E 'FALHA|ERROR' || true
if echo "$OUT" | tail -1 | grep -q '|0$'; then echo "PROVA SQL OK plano ($(echo "$OUT" | tail -1 | cut -d'|' -f1) asserções)"; else echo "PROVA SQL COM FALHAS" >&2; echo "$OUT" | tail -15 >&2; FAIL=1; fi
# Regressão com o front anterior: a prova antiga roda inteira; só a E1 muda (a versão nova agora substitui as datas futuras).
OLD="$(psql -h 127.0.0.1 -p "$PORT" -U postgres -d e5 -q -At -F '|' -f "$T/c2660_e5_relatorio_retorno.test.sql" 2>&1)" || true
BAD="$(echo "$OLD" | grep '|FALHA|' | cut -d'|' -f3 | cut -d' ' -f1 | tr '\n' ' ')"
if echo "$OLD" | tail -1 | grep -qx '38|1' && [ "$BAD" = "E1 " ]; then echo "PROVA SQL ANTIGA OK (38 asserções; E1 esperada)"; else echo "PROVA ANTIGA DIFERENTE: $BAD" >&2; echo "$OLD" | tail -15 >&2; FAIL=1; fi
exit $FAIL
