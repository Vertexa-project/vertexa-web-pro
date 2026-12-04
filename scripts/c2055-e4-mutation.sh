#!/usr/bin/env bash
# Mutação da prova SQL da Entrega 4 do cartão 2055 (simulador nutricional): cada mutante quebra UMA regra da migration e a prova TEM que falhar.
# Um mutante pode trocar 2 trechos quando a regra é checada em dois lugares (defesa em profundidade).
# Uso: scripts/c2055-e4-mutation.sh  (sai com erro se algum mutante sobreviver)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/supabase/migrations/20261204130000_c2055_e4_simulador.sql"
T="$(mktemp -d /var/tmp/dizevolv-ops/mut-c2055e4-XXXXXX)"; trap 'rm -rf "$T"' EXIT
SURV=0; N=0
run() { # nome, trecho original, trecho mutante, [2º trecho original, 2º trecho mutante]
  N=$((N+1))
  python3 - "$SRC" "$T/m.sql" "$2" "$3" "${4:-}" "${5:-}" <<'PY'
import sys
s=open(sys.argv[1]).read()
assert s.count(sys.argv[3]) >= 1, "trecho do mutante não encontrado: "+sys.argv[3]
s=s.replace(sys.argv[3], sys.argv[4], 1)
if len(sys.argv) > 6 and sys.argv[5]:
    assert s.count(sys.argv[5]) >= 1, "trecho do 2º par não encontrado: "+sys.argv[5]
    s=s.replace(sys.argv[5], sys.argv[6], 1)
open(sys.argv[2],'w').write(s)
PY
  [ $? -eq 0 ] || { echo "MUTANTE INVÁLIDO: $1"; SURV=1; return; }
  OUT="$(SKIP_REG=1 MIGRATION="$T/m.sql" "$ROOT/scripts/c2055-e4-sql-proof.sh" "${PORT:-55833}" 2>&1)"; RC=$?
  if [ $RC -eq 0 ]; then echo "SOBREVIVEU  $1"; SURV=1; else echo "MORTO       $1 -> $(echo "$OUT" | grep -E 'FALHA|ERROR|falhou' | head -2 | cut -c1-130 | tr '\n' ' ')"; fi
}
run "opção não escolhida também soma (sem filtro pela escolha)" "on oj.meal_id = m.id and oj.idx = m.sel where m.sel <> 0" "on oj.meal_id = m.id where m.sel <> 0"
run "alimento sem macro vira zero e é contado" "and it.kcal_100g is not null and it.protein_100g is not null and it.carb_100g is not null and it.fat_100g is not null) as ok" "and true) as ok"
run "alimento sem quantidade vira zero (café contado)" "else i.quantity * i.grams_per_unit end as grams" "else coalesce(i.quantity, 0) * coalesce(i.grams_per_unit, 0) end as grams"
run "quilo não é convertido" "then i.quantity * 1000" "then i.quantity"
run "margem não é somada" "round(v_kcal + v_margin, 1) end)" "round(v_kcal, 1) end)"
run "margem padrão vira 0" "coalesce(p_margin, v_plan.prep_margin_kcal, 100)" "coalesce(p_margin, v_plan.prep_margin_kcal, 0)"
run "item opcional sempre entra" "(i.optional and not (i.id::text = any (v_optional))) as skipped_optional" "false as skipped_optional"
run "qualquer refeição pode ficar de fora" "or (e.value::int = 0 and lower(coalesce(ml.name, '')) ~ '(fruta|sobremesa)')" "or e.value::int = 0"
run "opção inexistente aceita" "e.value::int between 1 and 1 + jsonb_array_length(ml.options)" "e.value::int between 1 and 9"
run "refeição de outro plano aceita" "where ml.nutrition_plan_id = v_plan.id and ml.id::text = lower(e.key)" "where ml.id::text = lower(e.key)"
run "equipe só administrativa lê a simulação" "or not private.library_clinical_staff(private.patient_clinic(p_patient)) then
    raise exception 'not allowed to read this patient'" "then
    raise exception 'not allowed to read this patient'"
run "outra clínica lê a simulação" "if p_patient is null or not private.can_access_patient(p_patient) or not private.library_clinical_staff(private.patient_clinic(p_patient)) then
    raise exception 'not allowed to read this patient'" "if p_patient is null or not private.library_clinical_staff(private.patient_clinic(p_patient)) then
    raise exception 'not allowed to read this patient'"
run "Recepção grava valores nutricionais" "if v_pat is null or not private.can_write_discipline(v_pat, array['nutricionista']) or not private.library_clinical_staff(private.patient_clinic(v_pat)) then" "if v_pat is null or not private.can_write_discipline(v_pat, array['nutricionista']) then"
run "quem não é nutricionista grava valores" "if v_pat is null or not private.can_write_discipline(v_pat, array['nutricionista']) or" "if v_pat is null or"
run "quem não é nutricionista define meta" "if p_patient is null or not private.can_write_discipline(p_patient, array['nutricionista']) or not private.library_clinical_staff(private.patient_clinic(p_patient)) then" "if p_patient is null or not private.library_clinical_staff(private.patient_clinic(p_patient)) then"
run "editar o plano perde os valores" "      on nm.kk = k->>'k' and nm.rn" "      on false and nm.kk = k->>'k' and nm.rn"
run "editar o plano perde a meta" "'active', v_old.target_kcal," "'active', null,"
run "tabela de valores legível por todos" "using (private.can_read_meal_nutrition(meal_id))" "using (true)"
run "cálculo sem search_path fixo" "create or replace function private.simulate_day(p_patient uuid, p_sel jsonb, p_margin numeric) returns jsonb language plpgsql stable security definer set search_path = '' as \$\$" "create or replace function private.simulate_day(p_patient uuid, p_sel jsonb, p_margin numeric) returns jsonb language plpgsql stable security definer as \$\$"
run "meta dentro da faixa só se igual ao total" "elsif v_plan.target_kcal between v_kcal and v_kcal + v_margin then" "elsif v_plan.target_kcal = v_kcal then"
run "total sem informação vira zero" "'kcal', case when coalesce(sum(c.n_counted), 0) > 0 then round(sum(coalesce(c.kcal, 0)), 1) end," "'kcal', round(coalesce(sum(c.kcal), 0), 1),"
run "quantidade decimal arredondada na gravação" "nullif(x->>'quantity', '')::numeric" "round(nullif(x->>'quantity', '')::numeric)"
run "margem fora do limite aceita" "if p_margin is not null and (p_margin < 0 or p_margin > 1000) then" "if false then"
run "total sempre completo" "'complete', coalesce(bool_and(c.n_counted > 0 and c.n_missing = 0), false)," "'complete', true,"
run "função interna chamável pelo usuário" "revoke all on function private.simulate_day(uuid, jsonb, numeric) from public, anon, authenticated;" "revoke all on function private.simulate_day(uuid, jsonb, numeric) from anon, authenticated;"
run "kcal informado no plano entra no total quando não há cálculo" "'kcal', case when coalesce(sum(c.n_counted), 0) > 0 then round(sum(coalesce(c.kcal, 0)), 1) end," "'kcal', round(sum(coalesce(c.kcal, 0)) + coalesce((select sum(declared_kcal) from oj where false), 0) + case when coalesce(sum(c.n_counted), 0) = 0 then 1 else 0 end, 1),"
run "sem meta ainda compara" "if v_plan.target_kcal is null or v_kcal is null then v_status" "if v_kcal is null then v_status"
echo "---"; echo "$N mutantes"
[ "$SURV" -eq 0 ] && echo "TODOS OS MUTANTES MORRERAM" || { echo "HÁ MUTANTE VIVO OU INVÁLIDO" >&2; exit 1; }
