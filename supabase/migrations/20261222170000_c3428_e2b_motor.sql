-- Quadro #3428 · Entrega 2 · C04 — motor de dados único (peso atual e adesão).
-- · patient_current_weights: ÚNICA regra do peso atual (a mesma de src/lib/api/weight.ts + bodyMetrics.ts): avaliações
--   (bioimpedância e consulta) + pesagens do app que contam (ok/approved; pendente e recusada não), 20–400 kg, a mais recente
--   pela data de medição; sem série, o cadastro (peso inicial, depois o atual). SECURITY INVOKER: quem lê é quem a RLS já deixa.
-- · patient_adherence: previsto, feito e cobertura por área num período. Sem plano ou sem registro: percentual nulo
--   ("não registrado"), nunca 0%. Nunca passa de 100%.
-- · recompute_adherence_for: só a "adesão semanal" muda (deixa de ser dias ÷ 5 fixo). A fórmula do VRI NÃO muda.
-- · export_patients: peso_atual e ultima_medida pela mesma função.
-- Aditiva e idempotente. Reversão: recriar recompute_adherence_for (20261201150000) e export_patients (20261120100000);
--   drop function public.patient_adherence(uuid, date, date), private.patient_adherence_rows(uuid, date, date, boolean),
--   public.patient_current_weights(uuid[], date); delete from public.schema_migration_log where version = '20261222170000';

create or replace function public.patient_current_weights(p_ids uuid[], p_until date default null)
returns table (patient_id uuid, weight_kg numeric, measured_on date, source text, start_kg numeric, start_on date)
language sql stable security invoker set search_path = '' as $$
  select pt.id,
         coalesce(cur.kg, reg.kg), cur.d,
         case when cur.kg is not null then cur.src when reg.kg is not null then 'registration' end,
         coalesce(first.kg, reg.kg), first.d
    from public.patients pt
    left join lateral (
      select s.kg, s.d, s.src from (
        select b.weight::numeric as kg, b.assessed_at as d, (b.assessed_at::timestamp at time zone 'UTC') as ts, 'assessment'::text as src
          from public.body_assessments b where b.patient_id = pt.id and b.weight between 20 and 400 and b.assessed_at is not null
        union all
        select w.weight_kg::numeric, (w.measured_at at time zone 'America/Sao_Paulo')::date, w.measured_at, 'app'
          from public.weight_logs w where w.patient_id = pt.id and w.weight_kg between 20 and 400
           and coalesce(w.review_status, 'ok') in ('ok', 'approved')
      ) s where p_until is null or s.d <= p_until order by s.ts desc limit 1) cur on true
    left join lateral (
      select s.kg, s.d from (
        select b.weight::numeric as kg, b.assessed_at as d, (b.assessed_at::timestamp at time zone 'UTC') as ts
          from public.body_assessments b where b.patient_id = pt.id and b.weight between 20 and 400 and b.assessed_at is not null
        union all
        select w.weight_kg::numeric, (w.measured_at at time zone 'America/Sao_Paulo')::date, w.measured_at
          from public.weight_logs w where w.patient_id = pt.id and w.weight_kg between 20 and 400
           and coalesce(w.review_status, 'ok') in ('ok', 'approved')
      ) s where p_until is null or s.d <= p_until order by s.ts limit 1) first on true
    left join lateral (
      select case when pt.start_weight between 20 and 400 then pt.start_weight::numeric
                  when pt.current_weight between 20 and 400 then pt.current_weight::numeric end as kg) reg on true
   where pt.id = any (p_ids)
$$;
revoke all on function public.patient_current_weights(uuid[], date) from public, anon;
grant execute on function public.patient_current_weights(uuid[], date) to authenticated, service_role;

-- contas por área; sem checagem de acesso (quem chama confere). p_med inclui as aplicações de medicamento (dado clínico).
create or replace function private.patient_adherence_rows(p_patient uuid, p_from date, p_to date, p_med boolean)
returns table (area text, previsto int, feito int, unidade text, dias_periodo int, dias_com_registro int, percentual int, de date, ate date)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_tz constant text := 'America/Sao_Paulo';
  v_to date := least(p_to, (now() at time zone 'America/Sao_Paulo')::date);
  v_plan uuid; v_blocks jsonb; v_from date; v_days int; v_week numeric; v_prev int; v_done int; v_reg int; v_unit text;
  v_diet uuid; v_extra int; v_extra_done int;
begin
  -- treino e cardio: plano de treino publicado (rascunho não conta), a partir do dia em que passou a valer
  select wp.id, wp.week_blocks, greatest(p_from, (coalesce(wp.published_at, wp.created_at) at time zone v_tz)::date)
    into v_plan, v_blocks, v_from
    from public.workout_plans wp where wp.patient_id = p_patient and not coalesce(wp.is_draft, false)
   order by wp.created_at desc limit 1;

  v_days := case when v_plan is null then 0 else greatest(v_to - v_from + 1, 0) end;
  select count(*) into v_week from public.workouts w
   where w.workout_plan_id = v_plan and exists (select 1 from public.workout_exercises e where e.workout_id = w.id);
  v_prev := round(v_week * v_days / 7.0);
  select count(*), count(distinct u.d) into v_done, v_reg from (
    select (e.created_at at time zone v_tz)::date as d, coalesce(e.payload->>'workoutId', 'dia') as k
      from public.activity_events e
     where e.patient_id = p_patient and e.type = 'workout_checked' and e.payload->>'action' = 'completed'
       and e.created_at >= (v_from::timestamp at time zone v_tz) and e.created_at < ((v_to + 1)::timestamp at time zone v_tz)
    union
    select l.performed_on, coalesce(l.workout_id::text, 'dia')
      from public.workout_session_logs l
     where l.patient_id = p_patient and l.completed_at is not null and l.performed_on between v_from and v_to
  ) u where v_days > 0;
  return query select 'treino'::text, v_prev, v_done, 'treinos'::text, v_days, v_reg,
    case when v_prev > 0 and v_reg > 0 then least(100, round(v_done * 100.0 / v_prev))::int end, v_from, v_to;

  -- cardio: blocos da semana do plano (sessões); sem eles, a meta de minutos definida pelo profissional
  select coalesce(sum((b->>'times_per_week')::int), 0) into v_week
    from jsonb_array_elements(coalesce(v_blocks, '[]'::jsonb)) b where b->>'kind' = 'cardio' and (b->>'times_per_week') ~ '^[0-9]+$';
  v_unit := 'sessões';
  if v_week = 0 then
    select g.cardio_minutes_per_week into v_week from public.patient_training_goals g where g.patient_id = p_patient;
    if coalesce(v_week, 0) > 0 then
      v_unit := 'min';
      if v_plan is null then v_from := p_from; v_days := greatest(v_to - p_from + 1, 0); end if;
    end if;
    v_week := coalesce(v_week, 0);
  end if;
  v_prev := round(v_week * v_days / 7.0);
  select case when v_unit = 'min' then coalesce(sum(s.duration_min), 0) else count(*) end,
         count(distinct (s.performed_at at time zone v_tz)::date)
    into v_done, v_reg
    from public.activity_sessions s
   where s.patient_id = p_patient and v_days > 0
     and s.performed_at >= (v_from::timestamp at time zone v_tz) and s.performed_at < ((v_to + 1)::timestamp at time zone v_tz);
  return query select 'cardio'::text, v_prev, v_done, v_unit, v_days, v_reg,
    case when v_prev > 0 and v_reg > 0 then least(100, round(v_done * 100.0 / v_prev))::int end, v_from, v_to;

  -- dieta: refeições do plano em uso x dias; conta desde que o plano existe (a edição não zera quem já marcava)
  select np.id, greatest(p_from, least((np.created_at at time zone v_tz)::date,
           coalesce((select min(l.consumed_on) from public.meal_logs l join public.meals m on m.id = l.meal_id
                      where m.nutrition_plan_id = np.id and l.patient_id = p_patient), (np.created_at at time zone v_tz)::date)))
    into v_diet, v_from
    from public.nutrition_plans np where np.patient_id = p_patient order by np.created_at desc limit 1;
  v_days := case when v_diet is null then 0 else greatest(v_to - v_from + 1, 0) end;
  select count(*) into v_week from public.meals m where m.nutrition_plan_id = v_diet;
  v_prev := v_week * v_days;
  select count(distinct (l.meal_id, l.consumed_on)) filter (where coalesce(l.portion, 1) > 0), count(distinct l.consumed_on)
    into v_done, v_reg
    from public.meal_logs l join public.meals m on m.id = l.meal_id
   where l.patient_id = p_patient and m.nutrition_plan_id = v_diet and v_days > 0 and l.consumed_on between v_from and v_to;
  return query select 'dieta'::text, v_prev, v_done, 'refeições'::text, v_days, v_reg,
    case when v_prev > 0 and v_reg > 0 then least(100, round(v_done * 100.0 / v_prev))::int end, v_from, v_to;

  -- suplementos e remédios: dias de vigência ∩ período (sem vigência, desde o cadastro); remédios somam as aplicações previstas
  for v_unit in select unnest(array['supplement', 'medication']) loop
    with it as (
      select s.id, greatest(p_from, coalesce(s.starts_on, (s.created_at at time zone v_tz)::date)) as a,
             least(v_to, coalesce(s.ends_on, v_to)) as b
        from public.supplements s where s.patient_id = p_patient and coalesce(s.kind, 'supplement') = v_unit),
    tk as (select i.supplement_id, i.taken_on from public.supplement_intakes i join it on it.id = i.supplement_id
            where i.patient_id = p_patient and i.taken_on between it.a and it.b)
    select coalesce((select sum(greatest(b - a + 1, 0)) from it), 0), (select count(distinct (supplement_id, taken_on)) from tk),
           (select count(distinct taken_on) from tk), (select min(a) from it where b >= a)
      into v_prev, v_done, v_reg, v_from;
    if v_unit = 'medication' and p_med then
      select count(*), count(*) filter (where a.status = 'done') into v_extra, v_extra_done
        from public.med_applications a where a.patient_id = p_patient and a.status in ('planned', 'done') and a.scheduled_on between p_from and v_to;
      v_prev := v_prev + v_extra;
      v_done := v_done + v_extra_done;
      v_reg := v_reg + v_extra_done;
      if v_extra > 0 then v_from := p_from; end if;
    end if;
    v_days := case when v_prev > 0 then greatest(v_to - coalesce(v_from, p_from) + 1, 0) else 0 end;
    return query select case when v_unit = 'supplement' then 'suplementos' else 'remedios' end::text, v_prev, v_done, 'doses'::text,
      v_days, least(v_reg, v_days), case when v_prev > 0 and v_reg > 0 then least(100, round(v_done * 100.0 / v_prev))::int end,
      coalesce(v_from, p_from), v_to;
  end loop;
end $$;
revoke all on function private.patient_adherence_rows(uuid, date, date, boolean) from public, anon, authenticated;

create or replace function public.patient_adherence(p_patient uuid, p_from date, p_to date)
returns table (area text, previsto int, feito int, unidade text, dias_periodo int, dias_com_registro int, percentual int, de date, ate date)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.can_access_patient_internal(p_patient), false) then
    raise exception 'patient_adherence: not authorized for this patient' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then
    raise exception 'patient_adherence: invalid period' using errcode = '22023';
  end if;
  return query select * from private.patient_adherence_rows(p_patient, p_from, p_to,
    coalesce(private.is_self_patient(p_patient), false) or coalesce(private.clinical_can_access_patient(p_patient), false));
end $$;
revoke all on function public.patient_adherence(uuid, date, date) from public, anon;
grant execute on function public.patient_adherence(uuid, date, date) to authenticated;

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
  -- adesão semanal = treino feito ÷ previsto no plano nos últimos 7 dias; nula sem plano ou sem registro
  v_weekly := (select r.percentual from private.patient_adherence_rows(v_patient, v_today - 6, v_today, false) r where r.area = 'treino');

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

create or replace function public.export_patients(p_clinic uuid, p_fields text[], p_reason_kind text, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c_max constant integer := 20000;
  v_actor uuid := private.current_profile_id();
  v_fields text[];
  v_reason text := btrim(coalesce(p_reason, ''));
  v_rows jsonb; v_count integer; v_id uuid; v_name text;
begin
  if v_actor is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_clinic is null then raise exception 'clinic_id required' using errcode = '22023'; end if;
  if not private.patient_export_allowed(p_clinic) then
    raise exception 'forbidden: PATIENT_EXPORT_MANAGER_REQUIRED' using errcode = '42501', hint = 'PATIENT_EXPORT_MANAGER_REQUIRED';
  end if;
  select coalesce(array_agg(distinct f order by f), '{}') into v_fields from unnest(coalesce(p_fields, '{}')) f;
  if cardinality(v_fields) = 0 or exists (select 1 from unnest(v_fields) f where f not in ('cadastro', 'contato', 'medidas', 'adesao')) then
    raise exception 'invalid fields' using errcode = '22023', hint = 'PATIENT_EXPORT_FIELDS_INVALID';
  end if;
  if p_reason_kind is null or p_reason_kind not in ('backup', 'migracao', 'auditoria', 'pedido_titular', 'outro') then
    raise exception 'reason kind required' using errcode = '22023', hint = 'PATIENT_EXPORT_REASON_REQUIRED';
  end if;
  if char_length(v_reason) < 5 or char_length(v_reason) > 300 then
    raise exception 'reason text required' using errcode = '22023', hint = 'PATIENT_EXPORT_REASON_REQUIRED';
  end if;

  select count(*) into v_count
    from public.patients pt join public.profiles pr on pr.id = pt.profile_id
   where pt.clinic_id = p_clinic and coalesce(pr.status, '') <> 'inactive';
  if v_count > c_max then raise exception 'too many patients' using errcode = '54000', hint = 'PATIENT_EXPORT_TOO_LARGE'; end if;

  select coalesce(jsonb_agg(x.o order by x.sort_name), '[]'::jsonb) into v_rows from (
    select lower(pr.full_name) as sort_name,
      jsonb_build_object('nome', pr.full_name)
      || case when 'cadastro' = any (v_fields) then jsonb_build_object(
           'nascimento', pt.birth_date, 'sexo', pt.sex, 'objetivo', pt.goal, 'inicio', pt.start_date, 'origem', o.source_filename) else '{}'::jsonb end
      || case when 'contato' = any (v_fields) then jsonb_build_object('email', pr.email, 'telefone', o.phone) else '{}'::jsonb end
      || case when 'medidas' = any (v_fields) then jsonb_build_object(
           'altura_cm', pt.height_cm, 'peso_inicial', pt.start_weight, 'meta_peso', pt.target_weight,
           'peso_atual', w.weight_kg,
           'ultima_medida', w.measured_on) else '{}'::jsonb end
      || case when 'adesao' = any (v_fields) then jsonb_build_object(
           'status', s.status::text, 'pontuacao', s.score, 'adesao_semanal', s.weekly_completion_rate) else '{}'::jsonb end as o
      from public.patients pt
      join public.profiles pr on pr.id = pt.profile_id
      left join public.patient_import_origin o on o.patient_id = pt.id
      left join public.patient_current_weights(
             case when 'medidas' = any (v_fields)
                  then array(select p2.id from public.patients p2 where p2.clinic_id = p_clinic) else '{}'::uuid[] end) w on w.patient_id = pt.id
      left join lateral (select a.status, a.score, a.weekly_completion_rate from public.adherence_snapshots a where a.patient_id = pt.id
                          order by a.calculated_at desc limit 1) s on 'adesao' = any (v_fields)
     where pt.clinic_id = p_clinic and coalesce(pr.status, '') <> 'inactive'
  ) x;

  select full_name into v_name from public.profiles where id = v_actor;
  -- Auditoria e linhas saem juntas: se este insert falhar, nada é devolvido.
  insert into public.patient_exports (clinic_id, actor_profile_id, actor_name, reason_kind, reason_text, fields, row_count)
  values (p_clinic, v_actor, v_name, p_reason_kind, v_reason, v_fields, v_count)
  returning id into v_id;

  return jsonb_build_object('export_id', v_id, 'row_count', v_count, 'fields', to_jsonb(v_fields), 'rows', v_rows);
end $$;
revoke all on function public.export_patients(uuid, text[], text, text) from public, anon;
grant execute on function public.export_patients(uuid, text[], text, text) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
select '20261222170000', '20261222170000_c3428_e2b_motor.sql', 'Quadro #3428 E2 C04: peso atual e adesão por funções únicas; adesão semanal pelo previsto do plano.', 'C3428'
 where not exists (select 1 from public.schema_migration_log where version = '20261222170000');
