#!/usr/bin/env bash
# Mutação da prova SQL da Entrega 3 do cartão 2055 (mapa muscular): cada mutante quebra UMA regra da migration e a prova TEM que falhar.
# Um mutante pode trocar 2 trechos quando a regra é checada em dois lugares (defesa em profundidade).
# Uso: scripts/c2055-e3-mutation.sh  (sai com erro se algum mutante sobreviver)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/supabase/migrations/20261204120000_c2055_e3_mapa.sql"
T="$(mktemp -d /var/tmp/dizevolv-ops/mut-c2055e3-XXXXXX)"; trap 'rm -rf "$T"' EXIT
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
  OUT="$(SKIP_REG=1 MIGRATION="$T/m.sql" "$ROOT/scripts/c2055-e3-sql-proof.sh" "${PORT:-55633}" 2>&1)"; RC=$?
  if [ $RC -eq 0 ]; then echo "SOBREVIVEU  $1"; SURV=1; else echo "MORTO       $1 -> $(echo "$OUT" | grep -E 'FALHA|ERROR|falhou' | head -2 | cut -c1-130 | tr '\n' ' ')"; fi
}
run "secundário passa a valer 1 (peso)" "select 0.5::numeric" "select 1::numeric"
run "secundário vira 0 (some do ponderado)" "select 0.5::numeric" "select 0::numeric"
run "ponderado ignora o peso" "(m.pl + m.pp) + v_w * (m.sl + m.sp)" "(m.pl + m.pp) + (m.sl + m.sp)"
run "primário também conta como secundário (duplica série)" "r.prim is distinct from k.key and k.key = any(r.sec) and r.src = 'registrada'" "k.key = any(r.sec) and r.src = 'registrada' and true"
run "secundário some da coluna" "coalesce(sum(r.n) filter (where r.prim is distinct from k.key and k.key = any(r.sec) and r.src = 'prevista'), 0)::int as sp" "0 as sp"
run "pendente entra na conta (vira força)" "case when c.status = 'pendente' then 'pendente' when c.modality = 'forca' then 'forca' else 'outra' end" "case when c.modality = 'forca' or c.prim is not null then 'forca' else 'outra' end"
run "não classificado não é somado" "coalesce(sum(r.n) filter (where r.kind = 'pendente'), 0)::int as unclassified" "0 as unclassified"
run "outra modalidade pinta músculo" "when c.modality = 'forca' then 'forca' else 'outra' end" "else 'forca' end"
run "outra modalidade some de other_sets" "coalesce(sum(r.n) filter (where r.kind = 'outra'), 0)::int as other" "0 as other"
run "registrada e prevista somadas no mesmo dia (conta em dobro)" "     where not exists (select 1 from set_units su where su.d = u.d and su.k = u.k))," "     ),"
run "previsto ignorado" "select u.d, u.k, we.name as exercise_name, coalesce(we.sets, 0) as n" "select u.d, u.k, we.name as exercise_name, 0 as n"
run "série registrada ignorada" "    select d, k, 'registrada'::text as src, exercise_name, lib, ver, 1 as n from sets" "    select d, k, 'registrada'::text as src, exercise_name, lib, ver, 0 as n from sets"
run "evento started conta como treino feito" "e.payload->>'action' = 'completed'
       and e.created_at" "e.payload->>'action' in ('started', 'completed')
       and e.created_at"
run "sessão não concluída conta como treino previsto" "select d, k, workout_id from lg where done)" "select d, k, workout_id from lg)"
run "evento e sessão do mesmo treino duplicam" "    union
    select d, k, workout_id from lg where done)" "    union all
    select d, k, workout_id from lg where done)"
run "versão da biblioteca ignorada (reescreve o histórico)" "left join public.exercise_library_versions v on v.exercise_id = r.lid and v.version = r.ver" "left join public.exercise_library_versions v on v.exercise_id = r.lid and v.version = 0"
run "série antiga sem vínculo some (sem busca por nome)" "where x.lib is null and (private.exercise_norm(l2.name)" "where false and (private.exercise_norm(l2.name)"
run "busca por nome ignora apelido" "or exists (select 1 from unnest(l2.aliases) a where private.exercise_norm(a) = private.exercise_norm(x.exercise_name)))
                 order by" "or false)
                 order by"
run "período atual sem a segunda-feira" "if p_period = 'week' then v_from := v_cur;" "if p_period = 'week' then v_from := v_cur + 1;"
run "semana anterior com 8 dias" "elsif p_period = 'prev_week' then v_from := v_cur - 7; v_to := v_cur - 1;" "elsif p_period = 'prev_week' then v_from := v_cur - 7; v_to := v_cur;"
run "4 semanas viram 3" "else v_from := v_cur - 21;" "else v_from := v_cur - 14;"
run "comparativo de 4 semanas errado" "v_pfrom := v_cur - 49; v_pto := v_cur - 22;" "v_pfrom := v_cur - 42; v_pto := v_cur - 22;"
run "comparativo da semana atual é ela mesma" "v_to := v_today; v_pfrom := v_cur - 7; v_pto := v_cur - 1;" "v_to := v_today; v_pfrom := v_cur; v_pto := v_today;"
run "fuso UTC no lugar de BRT" "v_tz constant text := 'America/Sao_Paulo';" "v_tz constant text := 'UTC';"
run "período inválido aceito" "if p_period is null or p_period not in ('week', 'prev_week', '4weeks') then" "if false then"
run "período nulo aceito (cai em 4 semanas)" "if p_period is null or p_period not in" "if p_period is not null and p_period not in"
run "has_strength sempre verdadeiro (mapa zerado vira resultado)" "'has_strength', t.sets_logged + t.sets_planned + t.unclassified > 0," "'has_strength', true,"
run "fonte sempre registrada" "case when t.sets_logged > 0 and t.sets_planned > 0 then 'mista' when t.sets_logged > 0 then 'registrada' when t.sets_planned > 0 then 'prevista' else 'nenhuma' end" "'registrada'"
run "total global soma o secundário (duplica)" "'sets_total', t.sets_logged + t.sets_planned," "'sets_total', t.sets_logged + t.sets_planned + (select coalesce(sum(m.sl + m.sp), 0) from mus m where m.per = t.per),"
run "só alguns músculos voltam (sem os zerados)" "left join rws r on r.per = p.per and r.kind = 'forca' and (r.prim = k.key or k.key = any(r.sec))
     group by p.per, k.key, k.ord)" "join rws r on r.per = p.per and r.kind = 'forca' and (r.prim = k.key or k.key = any(r.sec))
     group by p.per, k.key, k.ord)"
run "aviso de leitura some" "'notice', 'Volume de séries registradas, não ativação do músculo, ganho de massa ou lesão. Não use o mapa sozinho para concluir sobre recuperação: compare com o plano e com o que a pessoa relata.'," "'notice', 'Volume de séries.',"
run "minutos da sessão repetidos em cada região" "sum(m.duration_min::numeric / cardinality(m.regions))" "sum(m.duration_min::numeric)"
run "mobilidade soma sessões em dobro por região" "count(m.id)::int as n, coalesce(sum(m.duration_min), 0)::int as mins from pers p" "count(m.id)::int * 2 as n, coalesce(sum(m.duration_min), 0)::int as mins from pers p"
run "mobilidade entra nas séries de força" "      coalesce(sum(r.n) filter (where r.kind = 'forca' and r.src = 'registrada'), 0)::int as sets_logged," "      (coalesce(sum(r.n) filter (where r.kind = 'forca' and r.src = 'registrada'), 0) + (select coalesce(sum(duration_min),0) from mob where mob.per = p.per))::int as sets_logged,"
run "mobilidade de outro período entra" "    select s.id, s.duration_min, s.regions, case when s.performed_on between v_from and v_to then 'cur' else 'prev' end as per" "    select s.id, s.duration_min, s.regions, 'cur' as per"
run "sessões sem séries nunca contadas" "(count(u.d) filter (where not exists (select 1 from rws r where r.d = u.d and r.k = u.k)))::int" "0"
run "treino com id que não é uuid derruba" "case when k ~ '^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}\$' then k::uuid end" "k::uuid"
run "Recepção lê o mapa (sem checar equipe clínica)" " or not private.library_clinical_staff(private.patient_clinic(p_patient)) then
    raise exception 'not allowed to read this patient'" " then
    raise exception 'not allowed to read this patient'"
run "outra clínica lê o mapa (sem checar acesso nem equipe)" "if p_patient is null or not private.can_access_patient(p_patient) or not private.library_clinical_staff(private.patient_clinic(p_patient)) then" "if p_patient is null then"
run "profissional abre my_muscle_map" "if v_pat is null then raise exception 'only patients use this'" "if false then raise exception 'only patients use this'"
run "função privada exposta" "revoke all on function private.muscle_secondary_weight(), private.muscle_map(uuid, text) from public, anon, authenticated;" "revoke all on function private.muscle_secondary_weight() from public, anon, authenticated;"
run "anônimo executa o mapa" "grant execute on function public.my_muscle_map(text), public.patient_muscle_map(uuid, text) to authenticated;" "grant execute on function public.my_muscle_map(text), public.patient_muscle_map(uuid, text) to authenticated, anon;"
run "índice dos exercícios do treino some" "create index if not exists workout_exercises_workout_idx on public.workout_exercises (workout_id);" "create index if not exists workout_exercises_workout_idx_x on public.workout_exercises (workout_id);"
echo "mutantes: $N"
exit $SURV
