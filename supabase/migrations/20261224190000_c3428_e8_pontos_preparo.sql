-- Quadro #3428 · Entrega 8 · C16: card de pontos semanal e preparo da consulta.
-- · public.patient_week_points: VRI, sequência, metas dos últimos 7 dias, um ponto forte (80% do previsto em 4 semanas),
--   um ponto a melhorar e o recado da equipe (só de profissional, com nome e data). Mesma regra para app, painel e PDF.
--   Só o próprio paciente ou quem tem acesso clínico.
-- · set_weekly_note: publicar ou apagar recado passa a exigir acesso clínico (Recepção e Financeiro não).
-- · recompute_adherence_for: "Treinos consistentes" deixa de ser 3 dias na semana e passa a 80% em 4 semanas.
-- · public.consult_prep: leitura única do preparo da consulta (só acesso clínico; nunca o paciente).
-- · public.clinical_prep_copy: copia o preparo para o atendimento aberto (ou abre um), sem apagar texto e sem repetir.
-- Não cria tabela nem coluna com dado de paciente: my_data_export não muda (o recado já está em weekly_team_notes).
-- Reversão: recriar set_weekly_note (20261102090000) e private.recompute_adherence_for (20261222170000);
--   drop function public.patient_week_points(uuid), private.week_points(uuid, date), public.consult_prep(uuid),
--   public.clinical_prep_copy(uuid, text, text); delete from public.schema_migration_log where version = '20261224190000';

create or replace function private.week_points(p_patient uuid, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz constant text := 'America/Sao_Paulo';
  v_week date := date_trunc('week', p_to::timestamp)::date;
  v_has boolean; v_goals jsonb; v_met int; v_total int; v_any4 boolean; v_strong jsonb; v_improve jsonb; v_note jsonb; v_vri int;
begin
  with four as (
    select r.*, array_position(array['treino','dieta','cardio','suplementos','remedios'], r.area) as ord
      from private.patient_adherence_rows(p_patient, p_to - 27, p_to, true) r),
  -- área com 4 semanas inteiras de plano, previsão que permite julgar e algum registro
  judged as (select * from four where dias_periodo >= 28 and previsto >= 4 and dias_com_registro > 0)
  select exists (select 1 from four where dias_com_registro > 0),
         exists (select 1 from judged),
         (select jsonb_build_object('area', j.area, 'text',
                   case j.area when 'treino' then 'Treinos consistentes' when 'cardio' then 'Cardio constante'
                        when 'dieta' then 'Refeições do plano em dia' when 'suplementos' then 'Suplementos registrados com constância'
                        else 'Remédios registrados com constância' end
                   || ': ' || j.feito || ' de ' || j.previsto || ' ' || j.unidade || ' nas últimas 4 semanas.')
            from judged j where j.feito * 100 >= j.previsto * 80
           order by least(1.0, j.feito::numeric / j.previsto) desc, j.ord limit 1)
    into v_has, v_any4, v_strong;

  -- metas da semana: cada área com previsão nos últimos 7 dias; cumprida com 80% do previsto
  with week as (
    select r.area, r.feito, r.previsto, r.unidade, r.dias_com_registro,
           array_position(array['treino','dieta','cardio','suplementos','remedios'], r.area) as ord,
           case r.area when 'treino' then 'Treino' when 'cardio' then 'Cardio' when 'dieta' then 'Dieta'
                when 'suplementos' then 'Suplementos' else 'Remédios' end as label,
           case when r.dias_com_registro = 0 then 'sem_registro' when r.feito * 100 >= r.previsto * 80 then 'cumprida' else 'em_andamento' end as status
      from private.patient_adherence_rows(p_patient, p_to - 6, p_to, true) r
     where r.previsto > 0)
  select coalesce(jsonb_agg(jsonb_build_object('area', area, 'label', label, 'done', feito, 'expected', previsto, 'unit', unidade, 'status', status) order by ord), '[]'::jsonb),
         count(*) filter (where status = 'cumprida'), count(*),
         (select jsonb_build_object('area', w.area, 'text', case when w.status = 'sem_registro'
                    then w.label || ': ainda não há registro nos últimos 7 dias. Quando der, marque no app para a equipe acompanhar.'
                    else w.label || ': ' || w.feito || ' de ' || w.previsto || ' ' || w.unidade || ' registrados nos últimos 7 dias. Cada registro conta, um passo de cada vez.' end)
            from week w where w.status <> 'cumprida'
           order by w.feito::numeric / w.previsto, w.ord limit 1)
    into v_goals, v_met, v_total, v_improve
    from week;

  v_has := v_has or exists (select 1 from public.activity_events e
                             where e.patient_id = p_patient and e.created_at >= ((p_to - 27)::timestamp at time zone v_tz));
  if v_has then
    select s.score into v_vri from public.adherence_snapshots s where s.patient_id = p_patient order by s.calculated_at desc, s.id desc limit 1;
  end if;

  -- recado: só o escrito ou aprovado por profissional com acesso clínico (admin da clínica ou fora de recepção e financeiro)
  select jsonb_build_object('body', n.body, 'author', pf.full_name, 'date', (n.updated_at at time zone v_tz)::date)
    into v_note
    from public.weekly_team_notes n
    join public.patients pt on pt.id = n.patient_id
    join public.profiles pf on pf.id = n.author_profile_id
    join public.professionals pr on pr.profile_id = n.author_profile_id and pr.clinic_id = pt.clinic_id
   where n.patient_id = p_patient and n.week_start = v_week
     and (pr.clinic_role = 'admin' or not private.tpl_blocked_role(pt.clinic_id, pr.id))
   limit 1;

  return jsonb_build_object(
    'from', p_to - 6, 'to', p_to, 'week_start', v_week, 'vri', v_vri,
    'streak', case when v_has then private.event_streak_brt(p_patient) end,
    'goals', v_goals, 'goals_met', v_met, 'goals_total', v_total,
    'strong', v_strong,
    'strong_empty', case when v_strong is not null then null
                         when v_any4 then 'Nas últimas 4 semanas, nenhuma área chegou a 80% do previsto ainda.'
                         else 'Ainda não há registro suficiente para apontar um ponto forte.' end,
    'improve', v_improve,
    'improve_empty', case when v_improve is not null then null
                          when v_total > 0 then 'Nada a destacar nos últimos 7 dias.'
                          else 'Ainda não há registro suficiente.' end,
    'note', v_note);
end $$;
revoke all on function private.week_points(uuid, date) from public, anon, authenticated;

create or replace function public.patient_week_points(p_patient uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (coalesce(private.is_self_patient(p_patient), false) or coalesce(private.clinical_can_access_patient(p_patient), false)) then
    raise exception 'patient_week_points: not authorized for this patient' using errcode = '42501';
  end if;
  return private.week_points(p_patient, private.brt_date(now()));
end $$;
revoke all on function public.patient_week_points(uuid) from public, anon;
grant execute on function public.patient_week_points(uuid) to authenticated;

create or replace function public.set_weekly_note(p_patient uuid, p_week date, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_week date := date_trunc('week', p_week::timestamp)::date; v_body text := btrim(coalesce(p_body, '')); v_id uuid;
begin
  if p_patient is null or p_week is null then raise exception 'patient and week required' using errcode = '22023'; end if;
  if not coalesce(private.clinical_can_access_patient(p_patient), false) or coalesce(private.is_self_patient(p_patient), false) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_body = '' then
    delete from public.weekly_team_notes where patient_id = p_patient and week_start = v_week;
    return null;
  end if;
  if char_length(v_body) > 300 then raise exception 'note too long' using errcode = '22023'; end if;
  insert into public.weekly_team_notes (patient_id, week_start, body, author_profile_id)
  values (p_patient, v_week, v_body, private.current_profile_id())
  on conflict (patient_id, week_start) do update set body = excluded.body, author_profile_id = excluded.author_profile_id, updated_at = now()
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.set_weekly_note(uuid, date, text) from public, anon;
grant execute on function public.set_weekly_note(uuid, date, text) to authenticated;

-- ───────────────────────── preparo da consulta (interno: nunca para o paciente)
create or replace function public.consult_prep(p_patient uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz constant text := 'America/Sao_Paulo';
  v_today date := private.brt_date(now());
  e public.clinical_encounters; v_since date; v_last jsonb; v_exams jsonb; v_results jsonb; v_adh jsonb;
  v_sleep jsonb; v_water jsonb; v_weight jsonb; v_risks jsonb;
begin
  if not coalesce(private.clinical_can_access_patient(p_patient), false) or coalesce(private.is_self_patient(p_patient), false) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  select * into e from public.clinical_encounters c
   where c.patient_id = p_patient and c.status = 'finalizado' and not c.is_demo order by c.finalized_at desc limit 1;
  v_since := greatest(coalesce((e.started_at at time zone v_tz)::date, v_today - 27), v_today - 365);

  if e.id is not null then
    select jsonb_build_object(
      'id', e.id, 'date', (e.started_at at time zone v_tz)::date,
      'professional', (select pf.full_name from public.professionals pr join public.profiles pf on pf.id = pr.profile_id where pr.id = e.professional_id),
      'sections', e.template_snapshot -> 'sections', 'fields', coalesce(e.final_fields, '{}'::jsonb),
      'items', coalesce((select jsonb_agg(jsonb_build_object('kind', i.kind, 'text', i.text, 'cid', i.cid) order by i.kind, i.position)
                           from public.clinical_encounter_items i where i.encounter_id = e.id), '[]'::jsonb),
      'return_in_days', e.return_in_days, 'return_on', e.return_on, 'no_exams', e.no_exams,
      'agreements', (select jsonb_build_object('text', s.text, 'date', (s.sent_at at time zone v_tz)::date)
                       from public.clinical_agreement_sends s where s.encounter_id = e.id order by s.sent_at desc limit 1),
      'addenda', coalesce((select jsonb_agg(jsonb_build_object('text', a.text, 'date', (a.created_at at time zone v_tz)::date) order by a.created_at)
                             from public.clinical_addenda a where a.encounter_id = e.id), '[]'::jsonb))
      into v_last;
  end if;

  -- pedidos de exame válidos: os da última consulta em diante e os mais antigos que ainda têm pendência
  select coalesce(jsonb_agg(x.o order by x.created_at desc, x.position), '[]'::jsonb) into v_exams from (
    select o.created_at, i.position, jsonb_build_object('ordered_on', (o.created_at at time zone v_tz)::date, 'name', i.name,
             'status', i.status, 'received_on', (i.received_at at time zone v_tz)::date) as o
      from public.exam_orders o join public.exam_order_items i on i.order_id = o.id
     where o.patient_id = p_patient and i.status <> 'dismissed'
       and ((o.created_at at time zone v_tz)::date >= v_since or i.status = 'pending')
       and not exists (select 1 from public.clinical_document_marks m where m.document_id = o.document_id and m.kind = 'invalidated')
     order by o.created_at desc limit 80) x;

  -- resultados anexados desde a última consulta (o arquivo; valores e referências não são gravados)
  select coalesce(jsonb_agg(jsonb_build_object('name', d.exam_name, 'date', d.exam_date) order by d.exam_date desc), '[]'::jsonb) into v_results
    from (select exam_name, exam_date from public.patient_documents
           where patient_id = p_patient and exam_name is not null
             and coalesce(exam_date, (uploaded_at at time zone v_tz)::date) >= v_since
           order by exam_date desc nulls last limit 40) d;

  select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into v_adh from private.patient_adherence_rows(p_patient, v_since, v_today, true) r;

  select case when count(*) > 0 then jsonb_build_object('avg', round(avg(hours), 1), 'days', count(*)) end into v_sleep
    from public.sleep_logs where patient_id = p_patient and slept_on >= v_since;
  select case when count(*) > 0 then jsonb_build_object('avg', round(avg(liters), 1), 'days', count(*)) end into v_water from (
    select sum(case when coalesce(a.payload->>'liters', a.payload->>'amount') ~ '^[0-9]+([.][0-9]+)?$'
                    then coalesce(a.payload->>'liters', a.payload->>'amount')::numeric else 0 end) as liters
      from public.activity_events a
     where a.patient_id = p_patient and a.type = 'hydration_logged' and a.created_at >= (v_since::timestamp at time zone v_tz)
     group by (a.created_at at time zone v_tz)::date) w where liters > 0;

  select jsonb_build_object('then_kg', b.weight_kg, 'then_on', b.measured_on, 'now_kg', n.weight_kg, 'now_on', n.measured_on) into v_weight
    from public.patient_current_weights(array[p_patient]) n
    left join lateral (select weight_kg, measured_on from public.patient_current_weights(array[p_patient], v_since)) b on true;

  select coalesce((select to_jsonb(s.risk_factors) from public.adherence_snapshots s where s.patient_id = p_patient
                    order by s.calculated_at desc, s.id desc limit 1), '[]'::jsonb) into v_risks;

  return jsonb_build_object('today', v_today, 'since', v_since, 'last', v_last, 'exams', v_exams, 'results', v_results,
    'adherence', v_adh, 'sleep', v_sleep, 'water', v_water, 'weight', v_weight, 'risks', coalesce(v_risks, '[]'::jsonb));
end $$;
revoke all on function public.consult_prep(uuid) from public, anon;
grant execute on function public.consult_prep(uuid) to authenticated;

-- Copia o preparo para o atendimento aberto de quem pede (ou abre um pelo caminho normal). Acrescenta, nunca apaga;
-- o cabeçalho (data da consulta anterior) já presente em qualquer campo = não repete. Trava por paciente contra clique duplo.
create or replace function public.clinical_prep_copy(p_patient uuid, p_header text, p_text text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.clinical_encounters; v_id uuid; v_prof uuid; v_fields jsonb; v_key text; v_label text; v_old text; v_new text; v_already boolean;
begin
  if not coalesce(private.clinical_can_access_patient(p_patient), false) or coalesce(private.is_self_patient(p_patient), false) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_header, ''))) < 8 or position(p_header in coalesce(p_text, '')) <> 1 then
    raise exception 'INVALID_VALUE' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vertexa:prep-copy:' || p_patient::text, 0));
  v_prof := private.clinical_current_professional((select clinic_id from public.patients where id = p_patient));
  if v_prof is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;

  select * into e from public.clinical_encounters c
   where c.patient_id = p_patient and c.professional_id = v_prof and c.status in ('rascunho','gravando','processando') and not c.is_demo
     and c.started_at > coalesce((select max(f.finalized_at) from public.clinical_encounters f
                                   where f.patient_id = p_patient and f.status = 'finalizado' and not f.is_demo), '-infinity')
   order by c.started_at desc limit 1;
  if e.id is null then
    -- id numa variável: a função cria linha e não pode ser chamada dentro do where
    v_id := public.clinical_start_encounter(p_patient);
    select * into e from public.clinical_encounters where id = v_id;
  end if;

  select fields into v_fields from public.clinical_records where encounter_id = e.id;
  v_already := exists (select 1 from jsonb_each(coalesce(v_fields, '{}'::jsonb)) x where position(p_header in coalesce(x.value ->> 'value', '')) > 0);

  -- campo de destino: texto livre, senão a história, senão o primeiro campo de texto do modelo
  select k.key, k.label into v_key, v_label from (
    select (s.value ->> 'id') || '.' || (f.value ->> 'id') as key, f.value ->> 'label' as label, s.ordinality as so, f.ordinality as fo
      from jsonb_array_elements(e.template_snapshot -> 'sections') with ordinality s,
           jsonb_array_elements(s.value -> 'fields') with ordinality f
     where coalesce((s.value ->> 'system')::boolean, false) = false and coalesce(f.value ->> 'type', 'text') = 'text') k
   order by case k.key when 'livre.texto' then 1 when 'historia.evolucao_peso_corpo' then 2 else 3 end, k.so, k.fo limit 1;
  if v_key is null then raise exception 'INVALID_FIELD' using errcode = '22023'; end if;

  if not v_already then
    v_old := btrim(coalesce(v_fields -> v_key ->> 'value', ''), E' \n\r\t');
    v_new := case when v_old = '' then p_text else (v_fields -> v_key ->> 'value') || E'\n\n' || p_text end;
    perform public.clinical_save_field(e.id, v_key, v_new);
  end if;
  return jsonb_build_object('encounter_id', e.id, 'already', v_already, 'field', v_label);
end $$;
revoke all on function public.clinical_prep_copy(uuid, text, text) from public, anon;
grant execute on function public.clinical_prep_copy(uuid, text, text) to authenticated;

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
  -- elogio de treino só com 80% do previsto em 4 semanas inteiras (mesma regra do card de pontos)
  if exists (select 1 from private.patient_adherence_rows(v_patient, v_today - 27, v_today, false) r
              where r.area = 'treino' and r.dias_periodo >= 28 and r.previsto >= 4 and r.dias_com_registro > 0
                and r.feito * 100 >= r.previsto * 80) then v_pos := array_append(v_pos, 'Treinos consistentes'); end if;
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

insert into public.schema_migration_log (version, filename, description, session)
values ('20261224190000', '20261224190000_c3428_e8_pontos_preparo.sql', 'Quadro #3428 E8 C16: card de pontos semanal, recado aprovado e preparo da consulta.', 'C3428-E8')
on conflict (version) do nothing;
