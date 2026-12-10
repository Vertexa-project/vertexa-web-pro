#!/usr/bin/env bash
# Mutação da prova SQL do #2577: cada mutante da migration TEM de derrubar a prova. Uso: scripts/c2577-mutation.sh
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; SRC="$ROOT/supabase/migrations/20261210120000_c2577_whatsapp_crm.sql"; T="$(mktemp -d)"; fail=0
mut() { # nome, trecho original, trecho trocado
  python3 - "$SRC" "$T/m.sql" "$2" "$3" <<'P'
import sys
s=open(sys.argv[1]).read()
assert sys.argv[3] in s, "trecho não achado: "+sys.argv[3]
open(sys.argv[2],'w').write(s.replace(sys.argv[3], sys.argv[4], 1))
P
  if MIGRATION="$T/m.sql" "$ROOT/scripts/c2577-sql-proof.sh" >/dev/null 2>&1; then echo "MUTANTE SOBREVIVEU: $1"; fail=1; else echo "morto: $1"; fi
}
mut "plano não é o máximo" "p.sort_order = (select max(t.sort_order) from private.billing_plans t where t.status = 'active')" "true"
mut "sem dedupe por wamid" "on conflict (wamid) do nothing;
  get diagnostics v_ev" "on conflict do nothing;
  v_ev := 1; -- get diagnostics v_ev"
mut "recibo regride" "(p_status <> 'failed' and v_rank > v_cur.status_rank)" "(p_status <> 'failed')"
mut "Financeiro atende" "r.role in ('gestor', 'recepcao')
         and pr.clinic_id" "r.role in ('gestor', 'recepcao', 'financeiro')
         and pr.clinic_id"
mut "claim sem trava de estado" "where id = p_id and status = 'pending' returning * into o;" "where id = p_id returning * into o;"
mut "janela de 24 h ignorada" "select p_last_inbound is not null and p_last_inbound > now() - interval '24 hours'" "select true"
mut "idempotência do envio" "v_req := case when v_i = 1 then p_request else md5(p_request::text || ':' || v_i::text)::uuid end;" "v_req := gen_random_uuid();"
mut "reconciliar rebaixa" "(s.status <> 'failed' and s.status_rank > m.status_rank)" "(s.status <> 'failed')"
rm -rf "$T"; exit $fail
