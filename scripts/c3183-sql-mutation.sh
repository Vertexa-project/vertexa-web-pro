#!/usr/bin/env bash
# Mutação da prova SQL do cartão #3183 (guia de IC): cada mutante quebra UMA regra da migration e a prova TEM que falhar.
# Uso: scripts/c3183-sql-mutation.sh  (sai com erro se algum mutante sobreviver)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/supabase/migrations/20261217150000_c3183_guia_ic.sql"
T="$(mktemp -d /var/tmp/dizevolv-ops/mut-c3183sql-XXXXXX)"; trap 'rm -rf "$T"' EXIT
SURV=0
run() { # nome, trecho original, trecho mutante
  python3 - "$SRC" "$T/m.sql" "$2" "$3" <<'PY' || { echo "MUTANTE INVÁLIDO: $1"; SURV=1; return; }
import sys
s=open(sys.argv[1]).read()
assert s.count(sys.argv[3]) >= 1, "trecho não encontrado: "+sys.argv[3]
open(sys.argv[2],'w').write(s.replace(sys.argv[3], sys.argv[4], 1))
PY
  OUT="$(MIGRATION="$T/m.sql" "$ROOT/scripts/c3183-sql-proof.sh" "${PORT:-55832}" 2>&1)"; RC=$?
  if [ $RC -eq 0 ]; then echo "SOBREVIVEU  $1"; SURV=1; else echo "MORTO       $1 -> $(echo "$OUT" | grep -E 'FALHA|ERROR|falhou' | grep -v NOTICE | head -1 | cut -c1-140)"; fi
}
run "aprovar sem comparar medicamentos com a prescrição" "if private.guide_meds_norm(d.content->'medicamentos_lista') is distinct from private.guide_meds_norm(private.guide_meds(d.patient_id)) then" "if false then"
run "aprovar com campo não conferido" "if btrim(d.content->'meu_plano_individual'->k->>'valor') <> '' and (d.content->'meu_plano_individual'->k->>'confirmar')::boolean then" "if false then"
run "aprovar documento que não é rascunho (aprovado de novo)" "if d.status <> 'rascunho' then raise exception 'document is not a draft' using errcode = '55000', hint = 'GUIDE_LOCKED'; end if;
  v_err := private.guide_doc_library_error(d.clinic_id, d.model_key, d.library_version, d.content);" "v_err := private.guide_doc_library_error(d.clinic_id, d.model_key, d.library_version, d.content);"
run "salvar documento aprovado" "if d.status <> 'rascunho' then raise exception 'document is not a draft' using errcode = '55000', hint = 'GUIDE_LOCKED'; end if;
  if not private.guide_doc_valid(p_content)" "if not private.guide_doc_valid(p_content)"
run "exportar sem aprovação" "if d.status <> 'aprovado' then raise exception 'document is not approved' using errcode = '55000', hint = 'GUIDE_NOT_APPROVED'; end if;
  update public.patient_guide_docs set exported_at" "update public.patient_guide_docs set exported_at"
run "nova versão de documento não aprovado" "if d.status <> 'aprovado' then raise exception 'only an approved document starts a new version' using errcode = '55000', hint = 'GUIDE_NOT_APPROVED'; end if;" ""
run "acesso clínico não conferido (qualquer equipe)" "and private.clinical_can_access_patient(p_patient)
     and private.library_clinical_staff(private.patient_clinic(p_patient))" "and true"
run "recepção e financeiro entram (sem o filtro de equipe clínica)" "and private.clinical_can_access_patient(p_patient)
     and private.library_clinical_staff(private.patient_clinic(p_patient))" "and private.clinical_can_access_patient(p_patient)"
run "medicamento suspenso entra no guia" "i.kind = 'medication' and i.status = 'active'" "i.kind = 'medication'"
run "suplemento entra como medicamento" "i.kind = 'medication' and i.status = 'active'" "i.status = 'active'"
run "prescrição vencida entra" "and (v.valid_to is null or v.valid_to >= (now() at time zone 'America/Sao_Paulo')::date)" ""
run "relato sem prescrição entra (junta por item e não pela versão vigente)" "join public.med_prescription_versions v on v.id = i.current_version_id" "left join public.med_prescription_versions v on v.item_id = i.id"
run "peso inválido (5 kg) vira referência" "where w.kg between 20 and 400 order by w.t desc limit 1;" "order by w.t desc limit 1;"
run "retorno inclui consulta desmarcada" "and a.status <> 'desmarcado' and a.canceled_at is null" ""
run "contato de WhatsApp desconectado" "from public.wa_connections where clinic_id = v_clinic and status = 'connected';" "from public.wa_connections where clinic_id = v_clinic;"
run "consulta não finalizada entra no texto" "where ce.patient_id = p_patient and ce.status = 'finalizado'" "where ce.patient_id = p_patient"
run "seção fora da biblioteca passa" "and (s->>'ilustracao_id' is null or (ls->'ilustracoes_permitidas') ? (s->>'ilustracao_id')))) then" "and true)) then"
run "texto adaptado passa" "if exists (select 1 from jsonb_array_elements(p_content->'secoes') s where coalesce(btrim(s->>'texto_adaptado'), '') <> '') then" "if false then"
run "seção obrigatória pode sair" "and not exists (select 1 from jsonb_array_elements(p_content->'secoes') s where s->>'id_biblioteca' = ls->>'id' and (s->>'incluir')::boolean)) then" "and false) then"
run "outra clínica enxerga a biblioteca" "using (private.library_clinical_staff(clinic_id));" "using (true);"
run "outra clínica enxerga documentos" "create policy patient_guide_docs_select on public.patient_guide_docs for select to authenticated using (private.guide_can_use(patient_id));" "create policy patient_guide_docs_select on public.patient_guide_docs for select to authenticated using (true);"
run "usuário cria documento direto (grant da RPC de criação)" "revoke all on function public.guide_doc_create(uuid, uuid, text, jsonb, text, text, text, text) from public, anon, authenticated;" "grant execute on function public.guide_doc_create(uuid, uuid, text, jsonb, text, text, text, text) to authenticated;"
run "trilha editável" "create trigger guide_events_no_update before update on public.patient_guide_doc_events for each row execute function private.tg_guide_events_immutable();" ""
run "aprovado sem quem aprovou" "constraint patient_guide_docs_approved_chk check (status <> 'aprovado' or (approved_by is not null and approved_at is not null))" "constraint patient_guide_docs_approved_chk check (true)"
run "gerar por quem não é da clínica" "and pr.clinic_id = v_clinic and coalesce(pr.status, 'active') = 'active')
       or exists" "and true)
       or exists"
run "versão nova não substitui o rascunho anterior" "update public.patient_guide_docs set status = 'substituido', updated_at = now() where patient_id = p_patient and model_key = p_model_key and status = 'rascunho';" ""
if [ "$SURV" -eq 0 ]; then echo "TODOS OS MUTANTES MORRERAM"; else echo "HÁ MUTANTE VIVO"; exit 1; fi
