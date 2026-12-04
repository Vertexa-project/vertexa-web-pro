#!/usr/bin/env bash
# Mutação da prova SQL da Entrega 2 do cartão 2055 (semana de treinamento): cada mutante quebra UMA regra da migration e a prova TEM que falhar.
# Um mutante pode trocar 2 trechos quando a regra é checada em dois lugares (defesa em profundidade).
# Uso: scripts/c2055-e2-mutation.sh  (sai com erro se algum mutante sobreviver)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/supabase/migrations/20261204110000_c2055_e2_semana.sql"
T="$(mktemp -d /var/tmp/dizevolv-ops/mut-c2055e2-XXXXXX)"; trap 'rm -rf "$T"' EXIT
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
  OUT="$(SKIP_E1=1 MIGRATION="$T/m.sql" "$ROOT/scripts/c2055-e2-sql-proof.sh" "${PORT:-55523}" 2>&1)"; RC=$?
  if [ $RC -eq 0 ]; then echo "SOBREVIVEU  $1"; SURV=1; else echo "MORTO       $1 -> $(echo "$OUT" | grep -E 'FALHA|ERROR|falhou' | head -2 | cut -c1-130 | tr '\n' ' ')"; fi
}
run "sem meta de força vira 0%" "'pct', case when v_goal_s is null then null else" "'pct', case when v_goal_s is null then 0 else"
run "sem meta de cardio vira 0%" "'pct', case when v_goal_c is null then null else" "'pct', case when v_goal_c is null then 0 else"
run "força passa de 100% (5/4 = 125%)" "least(100, round(v_s_done * 100.0 / v_goal_s)::int)" "round(v_s_done * 100.0 / v_goal_s)::int"
run "cardio passa de 100%" "least(100, round(v_c_min * 100.0 / v_goal_c)::int)" "round(v_c_min * 100.0 / v_goal_c)::int"
run "extra de força nunca calculado" "case when v_goal_s is null then 0 else greatest(v_s_done - v_goal_s, 0) end" "0"
run "extra de cardio em sessões, não em minutos" "greatest(v_c_min - v_goal_c, 0)" "greatest(v_c_n - v_goal_c, 0)"
run "minutos de cardio recebem a contagem de sessões" "sum(st.c_min), sum(st.c_n)" "sum(st.c_n), sum(st.c_n)"
run "minutos de mobilidade somados ao cardio" "'cardio', jsonb_build_object('minutes', v_c_min," "'cardio', jsonb_build_object('minutes', v_c_min + (v_mob->>'minutes')::int,"
run "futuro planejado vira atraso" "when p.planned > 0 and p.d >= v_today then 'planejado'" "when p.planned > 0 and p.d > v_today + 400 then 'planejado'"
run "hoje planejado vira atraso" "when p.planned > 0 and p.d >= v_today then 'planejado'" "when p.planned > 0 and p.d > v_today then 'planejado'"
run "dia sem treino no plano vira atraso" "when v_plan is not null and p.d >= v_plan_from then 'descanso'" "when v_plan is not null and p.d >= v_plan_from then 'sem_registro'"
run "descanso marcado ignorado" "when p.is_rest then 'descanso'" "when false then 'descanso'"
run "treino só iniciado conta como feito (evento)" "bool_or(e.payload->>'action' = 'completed') as done" "bool_or(true) as done"
run "sessão sem conclusão conta como feita (log)" "(l.completed_at is not null) as done," "true as done,"
run "started e completed contam 2 treinos" "coalesce(e.payload->>'workoutId', 'sem-treino') as k" "e.id::text as k"
run "série abaixo do previsto não marca parcial" "between 1 and" "between 100000 and"
run "rascunho vira plano ativo" "and not coalesce(wp.is_draft, false)" "and true"
run "plano novo pune o passado" "ds.d >= v_plan_from and w.workout_plan_id" "w.workout_plan_id"
run "padrão do plano ignorado" "v_goal_s := coalesce(v_goal_s, nullif(v_planned, 0));" "v_goal_s := v_goal_s;"
run "origem da meta some" "v_src := case when v_goal_s is not null then 'definida' when v_planned > 0 then 'plano' else null end;" "v_src := null;"
run "semana de 8 dias" "v_end := v_start + 6;" "v_end := v_start + 7;"
run "semana futura aceita" "v_start := least(date_trunc('week', coalesce(p_week_start, v_today)::timestamp)::date, v_cur);" "v_start := date_trunc('week', coalesce(p_week_start, v_today)::timestamp)::date;"
run "próxima semana existe na atual" "'next_week', case when v_start < v_cur then v_start + 7 end" "'next_week', v_start + 7"
run "cobertura aceita sessão só iniciada" "(p.s_done + p.c_n + p.m_n > 0) as valid" "(p.s_done + p.c_n + p.m_n + p.s_part > 0) as valid"
run "cobertura conta dias futuros como oportunidade" "(st.d < v_today or st.valid)))::int
    into" "(st.d <= v_today + 7 or st.valid)))::int
    into"
run "cobertura conta o descanso marcado" "st.planned > 0 and not st.is_rest and (st.d < v_today or st.valid)" "st.planned > 0 and (st.d < v_today or st.valid)"
run "cobertura sem oportunidade vira 0%" "case when v_opp = 0 then null else" "case when v_opp = 0 then 0 else"
run "dia com 2 treinos e 1 feito vira realizado" "and p.s_part = 0 and p.s_done >= p.planned then 'realizado'" "and p.s_part = 0 then 'realizado'"
run "só iniciado não vira parcial" "or p.s_part > 0 then 'parcial'" "then 'parcial'"
run "dia da semana pelo isodow (domingo = 7)" "w.day_index = extract(dow from ds.d)::int" "w.day_index = extract(isodow from ds.d)::int"
run "fuso UTC no lugar de BRT" "v_tz constant text := 'America/Sao_Paulo';" "v_tz constant text := 'UTC';"
run "meta de mobilidade não reaproveitada" "'goal', v_mob->'goal'" "'goal', null::int"
run "Recepção lê a semana (sem checar equipe clínica)" " or not private.library_clinical_staff(private.patient_clinic(p_patient)) then
    raise exception 'not allowed to read this patient'" " then
    raise exception 'not allowed to read this patient'"
run "outra clínica lê a semana" "if p_patient is null or not private.can_access_patient(p_patient) or" "if p_patient is null or"
run "meta definida sem checar permissão" "if p_patient is null or not private.mobility_can_set_goal(p_patient) then raise" "if p_patient is null then raise"
run "can_set_goal sempre verdadeiro" "jsonb_build_object('can_set_goal', private.mobility_can_set_goal(p_patient))" "jsonb_build_object('can_set_goal', true)"
run "profissional abre my_training_week" "if v_pat is null then raise exception 'only patients use this'" "if false then raise exception 'only patients use this'"
run "meta de força até 100" "p_strength < 1 or p_strength > private.mobility_goal_max()" "p_strength < 0 or p_strength > 100"
run "meta de cardio sem limite" "p_cardio < 10 or p_cardio > 1500" "p_cardio < 1 or p_cardio > 99999"
run "tirar as duas metas não apaga" "    delete from public.patient_training_goals where patient_id = p_patient;
  else" "    null;
  else"
run "leitura da tabela de metas aberta" "for select to authenticated using (private.mobility_can_read(patient_id));" "for select to authenticated using (true);"
run "escrita direta na tabela de metas" "grant select on public.patient_training_goals to authenticated;" "grant select, insert on public.patient_training_goals to authenticated; create policy goals_ins on public.patient_training_goals for insert to authenticated with check (true);"
run "anônimo executa a meta" "public.set_training_goals(uuid, int, int) to authenticated;" "public.set_training_goals(uuid, int, int) to authenticated, anon;"
run "função privada da semana exposta" "revoke all on function private.training_week(uuid, date) from public, anon, authenticated;" "revoke all on function private.training_week(uuid, date) from anon;"
run "índice dos treinos some" "create index if not exists activity_events_patient_workout_idx" "create index if not exists activity_events_patient_workout_idx_x"
echo "mutantes: $N"
exit $SURV
