#!/usr/bin/env bash
# Mutação rápida da prova SQL das Expedições E1: cada mutante tira uma regra da migration e a prova TEM que falhar (e dizer qual asserção).
# Uso: scripts/c2280-e1-mutation.sh  (sai com erro se algum mutante sobreviver)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/supabase/migrations/20261203100000_c2280_e1_expedicoes_base.sql"
T="$(mktemp -d /var/tmp/dizevolv-ops/mut-c2280-XXXXXX)"; trap 'rm -rf "$T"' EXIT
run() { # nome, python-replace(old,new), asserção que deve falhar
  python3 - "$SRC" "$T/m.sql" "$2" "$3" <<'PY'
import sys
s=open(sys.argv[1]).read()
assert sys.argv[3] in s, "trecho do mutante não encontrado: "+sys.argv[3]
open(sys.argv[2],'w').write(s.replace(sys.argv[3], sys.argv[4], 1))
PY
  [ $? -eq 0 ] || { echo "MUTANTE INVÁLIDO: $1"; return 2; }
  OUT="$(MIGRATION="$T/m.sql" "$ROOT/scripts/c2280-e1-sql-proof.sh" "${PORT:-55481}" 2>&1)"; RC=$?
  if [ $RC -eq 0 ]; then echo "SOBREVIVEU  $1"; SURV=1; else echo "MORTO       $1 -> $(echo "$OUT" | grep -E 'FALHA|ERROR' | head -2 | cut -c1-160 | tr '\n' ' ')"; fi
}
SURV=0
run "sem teto: altitude soma meters de cada expedição (não max por dia)" "(select max(d.meters) as m from public.expedition_days d where d.patient_id = p_patient group by d.day)" "(select d.meters as m from public.expedition_days d where d.patient_id = p_patient)"
run "sem idempotência: claim sem ON CONFLICT" "on conflict (participant_id, day) do nothing returning id into v_id;" "returning id into v_id;"
run "dia sempre cumprido (ignora a regra da sequência)" "select coalesce((select f.ok from (" "select true or coalesce((select f.ok from ("
run "teto do banco removido e metro por dia vira 150" "select 100 \$\$;" "select 150 \$\$;"
run "recusa de clínica desligada removida (join)" "if not private.expedition_enabled(v_clinic) then raise exception 'expeditions are not enabled for this clinic' using errcode = '42501', hint = 'EXPEDITIONS_OFF'; end if;
  if coalesce(p_mode" "if coalesce(p_mode"
run "recusa de expedição de outra clínica removida" "e.clinic_id is not null and e.clinic_id <> v_clinic" "false"
run "nível Acampamento 1 em 400 m em vez de 300" "(1,'Acampamento 1',300)" "(1,'Acampamento 1',400)"
exit $SURV
