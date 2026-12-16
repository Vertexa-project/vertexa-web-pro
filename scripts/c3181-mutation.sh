#!/usr/bin/env bash
# Teste de mutação da prova SQL do #3181: cada mutante enfraquece UMA regra da migration; a prova tem que FALHAR em todos.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/supabase/migrations/20261216120000_c3181_plano_compartilhavel.sql"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
mut() { # nome, python-expr de substituição (old, new)
  python3 - "$SRC" "$T/m.sql" "$2" "$3" <<'P'
import sys
s=open(sys.argv[1],encoding='utf-8').read(); a,b=sys.argv[3],sys.argv[4]
assert a in s, a
open(sys.argv[2],'w',encoding='utf-8').write(s.replace(a,b,1))
P
  if MIGRATION="$T/m.sql" "$ROOT/scripts/c3181-sql-proof.sh" "${PORT:-55741}" >/dev/null 2>&1; then echo "MUTANTE SOBREVIVEU: $1"; SURV=1; else echo "morto: $1"; fi
}
SURV=0
mut "rótulo visível a outras clínicas" "using (clinic_id is null or private.library_clinical_staff(clinic_id));" "using (true);"
mut "rascunho legível por qualquer logado" "using (private.can_access_patient(patient_id) and private.library_clinical_staff(clinic_id));
drop policy if exists meal_share_plans_staff_insert" "using (true);
drop policy if exists meal_share_plans_staff_insert"
mut "Recepção grava rascunho" "with check (private.can_access_patient(patient_id) and private.library_clinical_staff(private.patient_clinic(patient_id)));" "with check (private.can_access_patient(patient_id));"
mut "TACO editável pela API" "using (source = 'rotulo' and private.library_clinical_staff(clinic_id)) with check (source = 'rotulo' and private.library_clinical_staff(clinic_id));" "using (clinic_id is null or private.library_clinical_staff(clinic_id)) with check (true);"
mut "validação do rascunho desligada" "if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text) > 200000 then return false; end if;" "return true;"
mut "modelos sem isolamento por clínica" "create policy meal_guidance_models_staff_select on public.meal_guidance_models for select to authenticated using (private.library_clinical_staff(clinic_id));" "create policy meal_guidance_models_staff_select on public.meal_guidance_models for select to authenticated using (true);"
mut "clínica do rascunho vem do cliente" "new.clinic_id := private.patient_clinic(new.patient_id);" "null;"
[ $SURV -eq 0 ] && echo "TODOS OS MUTANTES MORTOS" || { echo "HÁ MUTANTE VIVO" >&2; exit 1; }
