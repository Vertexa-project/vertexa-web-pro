-- Quadro #2114 · Entrega 3 (BUG-04): adesão semanal limitada a 100%; treinos acima da meta são extras, não 120%.
-- Igual a 20260815090000 (recompute_adherence_for), só muda v_weekly. Reversível: reaplicar a função de 20260815090000.
create or replace function private.recompute_adherence_for(p_patient uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_patient uuid := p_patient;
  v_today date := private.brt_date(now());
  v_most_recent timestamptz;
  v_most_recent_adherence timestamptz;
  v_days_without int;
  v_days_without_adherence int;
  v_habits_today int := 0;
  v_workouts_week int := 0;
  v_activity_week int := 0;
  v_last_weight timestamptz;
  v_last_photo timestamptz;
  v_weight_recent boolean;
  v_photo_recent boolean;
  v_plan_viewed boolean;
  v_streak int;
  v_meal_total int := 0; v_meal_done int := 0; v_meal_ratio double precision := 0;
  v_supp_total int := 0; v_supp_taken int := 0; v_supp_ratio double precision := 0;
  v_engagement int := 0;
  v_recency int;
  v_signal double precision;
  v_normalized double precision;
  v_score int;
  v_level text;
  v_status public.patient_status;
  v_weekly int;
  v_risk text[] := array[]::text[];
  v_pos  text[] := array[]::text[];
  v_last_score int; v_last_level text;
  v_last_status public.patient_status;
  v_last_streak int;
  v_last_weekly int;
  v_last_risk text[];
  v_last_pos text[];
begin
  -- Guarda de contrato, não de autorização (a autorização é do invólucro). Sem ela, um
  -- p_patient nulo cairia no caminho "sem eventos" e gravaria um snapshot órfão.
  if v_patient is null then
    raise exception 'recompute_adherence_for: p_patient is required' using errcode = '22023';
  end if;

  -- WP-08B1: serializa APP + batch no mesmo patient_id. Sem tabela de lock.
  perform pg_catalog.pg_advisory_xact_lock(808150901, pg_catalog.hashtext(v_patient::text));

  with ev as (
    select e.type, e.created_at, private.brt_date(e.created_at) as d, private.days_ago_brt(e.created_at, now()) as ago,
           coalesce(t.counts_as_interaction, false) as is_interaction,
           coalesce(t.counts_as_adherence,   false) as is_adherence
    from public.activity_events e
    left join public.activity_event_types t on t.type = e.type
    where e.patient_id = v_patient order by e.created_at desc limit 500
  )
  select max(created_at) filter (where is_interaction),
    max(created_at) filter (where is_adherence),
    count(*) filter (where type in ('hydration_logged','sleep_logged','mood_logged') and d = v_today),
    count(distinct d) filter (where type = 'workout_checked' and ago <= 6),
    count(distinct d) filter (where type = 'activity_logged' and ago <= 6)
  into v_most_recent, v_most_recent_adherence, v_habits_today, v_workouts_week, v_activity_week from ev;

  v_days_without := case when v_most_recent is null then 30 else private.days_ago_brt(v_most_recent, now()) end;
  v_days_without_adherence := case when v_most_recent_adherence is null then 30 else private.days_ago_brt(v_most_recent_adherence, now()) end;
  v_streak := private.event_streak_brt(v_patient);

  select max(measured_at) into v_last_weight from public.weight_logs where patient_id = v_patient;
  select max(taken_at)    into v_last_photo  from public.progress_photos where patient_id = v_patient;
  v_weight_recent := v_last_weight is not null and private.days_ago_brt(v_last_weight, now()) <= 7;
  v_photo_recent  := v_last_photo  is not null and private.days_ago_brt(v_last_photo,  now()) <= 30;
  v_plan_viewed   := v_days_without_adherence <= 3;

  with plan as (select id from public.nutrition_plans where patient_id = v_patient order by created_at desc limit 1),
  plan_meals as (select m.id from public.meals m where m.nutrition_plan_id = (select id from plan)),
  done as (select distinct meal_id from public.meal_logs where patient_id = v_patient and consumed_on = v_today)
  select count(pm.id), count(pm.id) filter (where d.meal_id is not null)
  into v_meal_total, v_meal_done from plan_meals pm left join done d on d.meal_id = pm.id;
  v_meal_ratio := case when v_meal_total > 0 then v_meal_done::double precision / v_meal_total else 0 end;

  with lst as (select id from public.supplements where patient_id = v_patient),
  taken as (select distinct supplement_id from public.supplement_intakes where patient_id = v_patient and taken_on = v_today)
  select count(l.id), count(l.id) filter (where t.supplement_id is not null)
  into v_supp_total, v_supp_taken from lst l left join taken t on t.supplement_id = l.id;
  v_supp_ratio := case when v_supp_total > 0 then v_supp_taken::double precision / v_supp_total else 0 end;

  v_engagement :=
      least(v_habits_today * 3, 12) + least(v_workouts_week * 4, 16)
    + (case when v_weight_recent then 5 else 0 end) + (case when v_photo_recent then 5 else 0 end)
    + (case when v_plan_viewed then 3 else 0 end)
    + (case when v_streak >= 30 then 10 when v_streak >= 14 then 7 when v_streak >= 7 then 4 else 0 end)
    + (case when v_meal_ratio > 0 then private.js_round(least(1, v_meal_ratio) * 6) else 0 end)
    + (case when v_activity_week > 0 then least(v_activity_week, 3) * 2 else 0 end)
    + (case when v_supp_ratio > 0 then private.js_round(least(1, v_supp_ratio) * 4) else 0 end);

  v_recency := case when v_days_without <= 1 then 12 when v_days_without <= 3 then 8
                    when v_days_without <= 6 then 4 when v_days_without <= 14 then 1 else 0 end;
  v_signal := v_recency + v_engagement;
  v_normalized := least(1, greatest(0, v_signal / 75.0));
  v_score := greatest(0, least(100, private.js_round(70 + 30 * power(v_normalized, 0.42))));
  v_level := case when v_score >= 80 then 'alta' when v_score >= 50 then 'moderada' when v_score >= 20 then 'baixa' else 'risco' end;
  v_status := (case when v_days_without >= 15 then 'inativo' when v_score < 20 then 'em_risco'
                    when v_score < 50 then 'atencao' else 'em_acompanhamento' end)::public.patient_status;
  v_weekly := least(100, private.js_round((v_workouts_week::double precision / 5) * 100));

  if v_days_without >= 3   then v_risk := array_append(v_risk, v_days_without || ' dias sem interação'); end if;
  if v_habits_today = 0    then v_risk := array_append(v_risk, 'Nenhum hábito registrado hoje'); end if;
  if v_workouts_week < 2   then v_risk := array_append(v_risk, 'Poucos treinos esta semana'); end if;
  if not v_weight_recent   then v_risk := array_append(v_risk, 'Peso não registrado recentemente'); end if;
  if not v_photo_recent    then v_risk := array_append(v_risk, 'Foto mensal pendente'); end if;

  if v_streak >= 7         then v_pos := array_append(v_pos, 'Sequência de ' || v_streak || ' dias'); end if;
  if v_habits_today >= 3   then v_pos := array_append(v_pos, 'Hábitos em dia'); end if;
  if v_workouts_week >= 3  then v_pos := array_append(v_pos, 'Treinos consistentes'); end if;
  if v_weight_recent       then v_pos := array_append(v_pos, 'Peso atualizado'); end if;
  if v_plan_viewed         then v_pos := array_append(v_pos, 'Plano acompanhado'); end if;
  if v_meal_ratio >= 0.6   then v_pos := array_append(v_pos, 'Refeições do dia em dia'); end if;
  if v_activity_week >= 2  then v_pos := array_append(v_pos, 'Atividades complementares na semana'); end if;
  if v_supp_ratio >= 0.6   then v_pos := array_append(v_pos, 'Suplementos em dia'); end if;

  select score, level, status, streak, weekly_completion_rate, risk_factors, positive_factors
    into v_last_score, v_last_level, v_last_status, v_last_streak, v_last_weekly, v_last_risk, v_last_pos
  from public.adherence_snapshots
  where patient_id = v_patient
  order by calculated_at desc, id desc
  limit 1;
  if v_last_score is not distinct from v_score
     and v_last_level is not distinct from v_level
     and v_last_status is not distinct from v_status
     and v_last_streak is not distinct from v_streak
     and v_last_weekly is not distinct from v_weekly
     and v_last_risk is not distinct from v_risk
     and v_last_pos is not distinct from v_pos
  then
    return;
  end if;

  insert into public.adherence_snapshots
    (patient_id, score, level, status, streak, weekly_completion_rate, risk_factors, positive_factors)
  values (v_patient, v_score, v_level, v_status, v_streak, v_weekly, v_risk, v_pos);
end $$;

revoke all on function private.recompute_adherence_for(uuid) from public, anon, authenticated;
