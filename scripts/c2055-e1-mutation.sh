#!/usr/bin/env bash
# Mutação da prova SQL da Entrega 1 do cartão 2055 (biblioteca + mobilidade): cada mutante quebra UMA regra da migration e a prova TEM que falhar.
# Um mutante pode trocar 2 trechos quando a regra é checada em dois lugares (defesa em profundidade).
# Uso: scripts/c2055-e1-mutation.sh  (sai com erro se algum mutante sobreviver)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/supabase/migrations/20261204100000_c2055_e1_biblioteca_mobilidade.sql"
T="$(mktemp -d /var/tmp/dizevolv-ops/mut-c2055e1-XXXXXX)"; trap 'rm -rf "$T"' EXIT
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
  OUT="$(MIGRATION="$T/m.sql" "$ROOT/scripts/c2055-e1-sql-proof.sh" "${PORT:-55513}" 2>&1)"; RC=$?
  if [ $RC -eq 0 ]; then echo "SOBREVIVEU  $1"; SURV=1; else echo "MORTO       $1 -> $(echo "$OUT" | grep -E 'FALHA|ERROR|falhou' | head -2 | cut -c1-130 | tr '\n' ' ')"; fi
}
run "Rosca Scott ganha equipamento no seed (some dos pendentes)" "('biceps_rosca-scott', 'forca', 'biceps', array['forearms']::text[], null::text," "('biceps_rosca-scott', 'forca', 'biceps', array['forearms']::text[], 'barra',"
run "Escalador vira 'cardio' por chute" "('cardio_escalador', null::text," "('cardio_escalador', 'cardio',"
run "lista de músculos ganha 'peitoral'" "'quadriceps','hamstrings','glutes','calves','traps','lower_back'] \$\$;" "'quadriceps','hamstrings','glutes','calves','traps','lower_back','peitoral'] \$\$;"
run "lista de regiões ganha 'joelho'" "array['quadril','tornozelo','coluna_toracica','ombros','core','equilibrio'] \$\$;" "array['quadril','tornozelo','coluna_toracica','ombros','core','equilibrio','joelho'] \$\$;"
run "lista de equipamentos ganha 'sofa'" "'banco','step','parede','colchonete'] \$\$;" "'banco','step','parede','colchonete','sofa'] \$\$;"
run "lista de padrões ganha 'voar'" "'cardio_ciclico','mobilidade','equilibrio'] \$\$;" "'cardio_ciclico','mobilidade','equilibrio','voar'] \$\$;"
run "lista de modalidades ganha 'yoga'" "array['forca','cardio','mobilidade','equilibrio','estabilidade'] \$\$;" "array['forca','cardio','mobilidade','equilibrio','estabilidade','yoga'] \$\$;"
run "secundário pode repetir o primário" "and (primary_muscle is null or not (primary_muscle = any (secondary_muscles))))," "),"
run "força sem músculo primário conta como classificada" "when p_modality = 'forca' and p_primary is null then 'pendente'" "when false then 'pendente'"
run "mobilidade sem região conta como classificada" "and coalesce(cardinality(p_regions), 0) = 0 then 'pendente'" "and false then 'pendente'"
run "sem equipamento conta como classificada" "when p_modality is null or p_equipment is null or p_pattern is null then 'pendente'" "when p_modality is null or p_pattern is null then 'pendente'"
run "recepção edita a classificação" "r.role in ('recepcao','financeiro','estoquista'))))
\$\$;

-- edita" "r.role in ('financeiro','estoquista'))))
\$\$;

-- edita"
run "financeiro edita a classificação" "r.role in ('recepcao','financeiro','estoquista'))))
\$\$;

-- edita" "r.role in ('recepcao','estoquista'))))
\$\$;

-- edita"
run "nutricionista edita a classificação" "d.discipline in ('educador_fisico','fisioterapeuta'))))
  or exists" "d.discipline in ('educador_fisico','fisioterapeuta','nutricionista'))))
  or exists"
run "qualquer equipe clínica edita (gestor)" "(private.is_clinic_admin(pr.clinic_id)
            or exists (select 1 from public.professional_disciplines d" "(true
            or exists (select 1 from public.professional_disciplines d"
run "qualquer um logado edita (paciente)" "and private.is_clinic_admin(c.id))
\$\$;

-- leitura" "and private.is_clinic_admin(c.id)) or private.current_profile_id() is not null
\$\$;

-- leitura"
run "a versão não sobe" "classification_version = e.classification_version + 1," "classification_version = e.classification_version,"
run "salvar igual também sobe a versão" "  if v_changed then
    select pr.clinic_id" "  if true then
    select pr.clinic_id"
run "histórico de versão guarda versão errada" "values (e.id, e.classification_version, e.modality," "values (e.id, e.classification_version + 100, e.modality,"
run "edição não leva o muscle_groups" "muscle_groups = case when p_primary_muscle is not null then array[p_primary_muscle] || v_sec else e.muscle_groups end" "muscle_groups = e.muscle_groups"
run "secundário repetido não é limpo" "v_sec := (select coalesce(array_agg(distinct x order by x), '{}') from unnest(v_sec) x);" "v_sec := v_sec;"
run "validação de modalidade some (RPC e tabela diferem no erro)" "if p_modality is not null and p_modality <> all (private.exercise_modalities()) then raise" "if false then raise"
run "validação de equipamento some" "if p_equipment is not null and p_equipment <> all (private.exercise_equipment_keys()) then raise" "if false then raise"
run "edição não registra a clínica de quem editou" "values (e.id, e.classification_version, e.modality, e.primary_muscle, e.secondary_muscles, e.equipment, e.movement_pattern, e.mobility_regions, private.current_profile_id(), v_clinic);" "values (e.id, e.classification_version, e.modality, e.primary_muscle, e.secondary_muscles, e.equipment, e.movement_pattern, e.mobility_regions, private.current_profile_id(), null);"
run "histórico de versões legível por todos" "using (private.exercise_library_editor());" "using (true);"
run "série não guarda a versão da biblioteca" "select l.id, l.classification_version into new.exercise_library_id" "select l.id, 1 into new.exercise_library_id"
run "série não normaliza nome (caixa e espaços)" "select btrim(regexp_replace(translate(lower(p_name), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), '\\s+', ' ', 'g'))" "select p_name"
run "registro sem checar que é paciente" "if v_pat is null then raise exception 'only patients log mobility'" "if false then raise exception 'only patients log mobility'"
run "paciente de clínica suspensa registra" "if not private.clinic_is_operational(private.patient_clinic(v_pat)) then" "if false then"
run "região vazia/inválida aceita" "if cardinality(v_regions) < 1 or not (v_regions <@ private.mobility_region_keys()) then raise" "if false then raise"
run "duração máxima 180 vira 360" "if p_duration_min is null or p_duration_min < 1 or p_duration_min > 180 then" "if p_duration_min is null or p_duration_min < 1 or p_duration_min > 360 then"
run "dificuldade até 11" "if p_difficulty is null or p_difficulty < 0 or p_difficulty > 10 then" "if p_difficulty is null or p_difficulty < 0 or p_difficulty > 11 then"
run "contexto qualquer" "if p_context is null or p_context <> all (private.mobility_contexts()) then raise" "if false then raise"
run "data futura aceita" "if v_day > v_today or v_day < v_today - 7 then" "if v_day < v_today - 7 then"
run "data antiga sem limite (70 dias)" "if v_day > v_today or v_day < v_today - 7 then" "if v_day > v_today or v_day < v_today - 70 then"
run "exercício de força entra na mobilidade" "and l.modality in ('mobilidade','equilibrio','estabilidade');" ";"
run "exercício repetido aceito (checado em 2 lugares)" "or (select count(distinct x) from unnest(v_ids) x) <> cardinality(v_ids) then raise" "then raise" "if jsonb_array_length(v_snap) <> cardinality(v_ids) then raise" "if jsonb_array_length(v_snap) > cardinality(v_ids) then raise"
run "toque duplo cria outra sessão" "  if p_client_key is not null then
    select * into v_row" "  if false then
    select * into v_row"
run "instantâneo guarda versão 1 fixa" "'version', l.classification_version) order by array_position" "'version', 1) order by array_position"
run "política de leitura aberta (sessões)" "using (private.mobility_can_read(patient_id));
drop policy if exists patient_mobility_goals_select" "using (true);
drop policy if exists patient_mobility_goals_select"
run "política de leitura aberta (metas)" "for select to authenticated using (private.mobility_can_read(patient_id));
drop policy if exists exercise_library_versions_select" "for select to authenticated using (true);
drop policy if exists exercise_library_versions_select"
run "Recepção lê dado clínico de mobilidade (tabela e semana)" "or (private.can_access_patient(p_patient) and private.library_clinical_staff(private.patient_clinic(p_patient)))
\$\$;" "or private.can_access_patient(p_patient)
\$\$;" " or not private.library_clinical_staff(private.patient_clinic(p_patient)) then
    raise exception 'not allowed to read this patient'" " then
    raise exception 'not allowed to read this patient'"
run "abrir a semana sem checar acesso ao paciente (outra clínica)" "if p_patient is null or not private.can_access_patient(p_patient) or not private.library_clinical_staff(private.patient_clinic(p_patient)) then" "if p_patient is null then"
run "meta definida sem checar disciplina de treino" "or private.can_write_discipline(p_patient, array['educador_fisico','fisioterapeuta']))" "or true)"
run "meta definida por quem não é da clínica (RPC sem checar permissão)" "if p_patient is null or not private.mobility_can_set_goal(p_patient) then raise" "if p_patient is null then raise"
run "meta máxima 14 vira 20" "private.mobility_goal_max() returns int language sql immutable set search_path = '' as \$\$ select 14 \$\$;" "private.mobility_goal_max() returns int language sql immutable set search_path = '' as \$\$ select 20 \$\$;"
run "sem meta vira 0%" "'pct', case when v_goal is null then null else" "'pct', case when v_goal is null then 0 else"
run "pct passa de 100% com treino extra" "least(100, round(v_done * 100.0 / v_goal)::int)" "round(v_done * 100.0 / v_goal)::int"
run "extra nunca calculado" "'extra', case when v_goal is null then 0 else greatest(v_done - v_goal, 0) end" "'extra', 0"
run "semana começa em outro dia" "v_start := date_trunc('week', coalesce(p_week_start, (now() at time zone 'America/Sao_Paulo')::date)::timestamp)::date;" "v_start := coalesce(p_week_start, (now() at time zone 'America/Sao_Paulo')::date);"
run "semana de 8 dias" "v_end := v_start + 6;" "v_end := v_start + 7;"
run "remover meta não remove" "    delete from public.patient_mobility_goals where patient_id = p_patient;
    return" "    return"
run "minutos da semana não somam" "coalesce(sum(duration_min), 0) into v_done, v_min" "0 into v_done, v_min"
run "anônimo executa o registro (função e política)" "public.log_mobility_session(text[], int, int, text[], text, text, date, uuid) to authenticated;" "public.log_mobility_session(text[], int, int, text[], text, text, date, uuid) to authenticated, anon;"
run "autenticado escreve direto na sessão (grant + política + helper)" "grant select on public.mobility_sessions, public.patient_mobility_goals, public.exercise_library_versions to authenticated;" "grant select on public.mobility_sessions, public.patient_mobility_goals, public.exercise_library_versions to authenticated; grant insert on public.mobility_sessions to authenticated; create policy mobility_sessions_ins on public.mobility_sessions for insert to authenticated with check (true);" "grant execute on function private.library_clinical_staff(uuid), private.exercise_library_editor(), private.mobility_can_read(uuid) to authenticated;" "grant execute on function private.library_clinical_staff(uuid), private.exercise_library_editor(), private.mobility_can_read(uuid), private.mobility_contexts(), private.mobility_region_keys() to authenticated;"
run "autenticado escreve direto na meta (grant + política)" "grant select on public.mobility_sessions, public.patient_mobility_goals, public.exercise_library_versions to authenticated;" "grant select on public.mobility_sessions, public.patient_mobility_goals, public.exercise_library_versions to authenticated; grant insert on public.patient_mobility_goals to authenticated; create policy goals_ins on public.patient_mobility_goals for insert to authenticated with check (true);"
run "função privada da semana exposta" "private.mobility_week(uuid, date), private.exercise_norm(text), private.tg_set_log_library_ref() from public, anon, authenticated;" "private.exercise_norm(text), private.tg_set_log_library_ref() from public, anon, authenticated;"
run "edição de classificação exposta ao anônimo" "public.update_exercise_classification(text, text, text, text[], text, text, text[]), public.my_mobility_week(date),
  public.patient_mobility_week(uuid, date), public.set_mobility_goal(uuid, int),
  public.log_mobility_session(text[], int, int, text[], text, text, date, uuid) to authenticated;" "public.update_exercise_classification(text, text, text, text[], text, text, text[]), public.my_mobility_week(date),
  public.patient_mobility_week(uuid, date), public.set_mobility_goal(uuid, int),
  public.log_mobility_session(text[], int, int, text[], text, text, date, uuid) to authenticated, anon;"
echo "mutantes: $N"
exit $SURV
