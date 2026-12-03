-- Quadro #2280 · Entrega 2 (rodada D131): expedição concluída continua visível (hub.completed, catalog.completed_at)
-- e o dia de uma expedição concluída abre no estado 'cume conquistado' em vez de erro.

create or replace function public.my_expeditions_hub()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; v_today date := private.brt_date(now()); v_alt int; v_active jsonb; v_cat jsonb; v_done_list jsonb;
begin
  select pt.id, pt.clinic_id into v_pat, v_clinic from public.patients pt where pt.profile_id = private.current_profile_id() limit 1;
  if v_pat is null then return null; end if;
  if not private.expedition_enabled(v_clinic) then return jsonb_build_object('enabled', false); end if;
  perform private.expedition_settle(v_pat);
  v_alt := private.expedition_altitude(v_pat);

  select coalesce(jsonb_agg(a order by a_start desc), '[]'::jsonb) into v_active from (
    select p.started_on as a_start, jsonb_build_object(
      'participant_id', p.id, 'expedition_id', e.id, 'slug', e.slug, 'title', e.title, 'cover_url', e.cover_url, 'mode', p.mode,
      'day_index', greatest(1, least(e.duration_days, v_today - private.expedition_anchor(e.window_start, p.started_on) + 1)),
      'total_days', e.duration_days,
      'days_done', (select count(*) from public.expedition_days d where d.participant_id = p.id),
      'meters', coalesce((select sum(d.meters) from public.expedition_days d where d.participant_id = p.id), 0),
      'goal_meters', e.goal_meters,
      'today_claimed', exists (select 1 from public.expedition_days d where d.participant_id = p.id and d.day = v_today)
    ) as a
    from public.expedition_participants p join public.expeditions e on e.id = p.expedition_id
    where p.patient_id = v_pat and p.status = 'ativa'
  ) s;

  select coalesce(jsonb_agg(c order by c_sort, c_title), '[]'::jsonb) into v_cat from (
    select e.sort_order as c_sort, e.title as c_title, jsonb_build_object(
      'id', e.id, 'slug', e.slug, 'title', e.title, 'kind', e.kind, 'duration_days', e.duration_days, 'goal_meters', e.goal_meters,
      'mode', e.mode, 'window_start', e.window_start, 'window_end', e.window_end, 'season_label', e.season_label,
      'description', e.description, 'cover_url', e.cover_url, 'from_clinic', e.clinic_id is not null,
      'status', case when e.window_start is null then 'aberta' when v_today < e.window_start then 'em_breve' when v_today > e.window_end then 'encerrada' else 'aberta' end,
      'joined', exists (select 1 from public.expedition_participants p where p.expedition_id = e.id and p.patient_id = v_pat and p.status = 'ativa'),
      'climbing', (select count(*) from public.expedition_participants p where p.expedition_id = e.id and p.status = 'ativa'),
      'completed_at', (select max(p.finished_at) from public.expedition_participants p where p.expedition_id = e.id and p.patient_id = v_pat and p.status = 'concluida')
    ) as c
    from public.expeditions e
    where e.is_active and (e.clinic_id is null or e.clinic_id = v_clinic)
      and (e.window_end is null or e.window_end >= v_today)
  ) s;

  select coalesce(jsonb_agg(c order by c_fin desc), '[]'::jsonb) into v_done_list from (
    select p.finished_at as c_fin, jsonb_build_object('participant_id', p.id, 'expedition_id', e.id, 'slug', e.slug, 'title', e.title, 'cover_url', e.cover_url,
      'mode', p.mode, 'meters', coalesce((select sum(d.meters) from public.expedition_days d where d.participant_id = p.id), 0), 'goal_meters', e.goal_meters, 'finished_at', p.finished_at) as c
    from public.expedition_participants p join public.expeditions e on e.id = p.expedition_id
    where p.patient_id = v_pat and p.status = 'concluida' order by p.finished_at desc limit 20
  ) s;

  return jsonb_build_object('enabled', true, 'altitude', v_alt, 'level', private.expedition_level_info(v_alt), 'active', v_active, 'completed', v_done_list, 'catalog', v_cat);
end $$;

create or replace function public.expedition_today(p_expedition uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_pat uuid; v_clinic uuid; v_today date := private.brt_date(now()); v_dow int := extract(dow from private.brt_date(now()))::int;
  p public.expedition_participants%rowtype; e public.expeditions%rowtype;
  v_tasks jsonb; v_planned int; v_done int; v_wk_done int; v_np uuid; v_wp uuid; v_alt int; v_meters int; v_fulfilled boolean; v_claimed boolean;
begin
  select pt.id, pt.clinic_id into v_pat, v_clinic from public.patients pt where pt.profile_id = private.current_profile_id() limit 1;
  if v_pat is null then return null; end if;
  if not private.expedition_enabled(v_clinic) then raise exception 'expeditions are not enabled for this clinic' using errcode = '42501', hint = 'EXPEDITIONS_OFF'; end if;
  select * into p from public.expedition_participants x where x.expedition_id = p_expedition and x.patient_id = v_pat and x.status in ('ativa','concluida')
    order by (x.status = 'ativa') desc, x.finished_at desc nulls last limit 1;
  if not found then raise exception 'not climbing this expedition' using errcode = 'P0002', hint = 'NOT_PARTICIPATING'; end if;
  select * into e from public.expeditions x where x.id = p_expedition;

  select id into v_np from public.nutrition_plans where patient_id = v_pat order by created_at desc limit 1;
  select id into v_wp from public.workout_plans where patient_id = v_pat order by created_at desc limit 1;
  select count(*)::int into v_wk_done from public.activity_events ev where ev.patient_id = v_pat and ev.type = 'workout_checked' and private.brt_date(ev.created_at) = v_today;

  with wk as (
    select w.id, w.name, w.estimated_minutes, row_number() over (order by w.letter, w.name) as rn
    from public.workouts w where w.workout_plan_id = v_wp and w.day_index = v_dow
  ), tasks as (
    select 1 as g, rn::int as o, jsonb_build_object('kind','workout','id',id,'title',name,'detail', case when estimated_minutes is not null then 'do seu plano · cerca de ' || estimated_minutes || ' min' else 'do seu plano' end,
           'done', rn <= v_wk_done) as t from wk
    union all
    select 2, coalesce(m.order_index, 0), jsonb_build_object('kind','meal','id',m.id,'title',m.name,'detail', coalesce(m.time, ''),
           'done', exists (select 1 from public.meal_logs ml where ml.patient_id = v_pat and ml.meal_id = m.id and ml.consumed_on = v_today))
      from public.meals m where m.nutrition_plan_id = v_np
    union all
    select 3, s.order_index, jsonb_build_object('kind','supplement','id',s.id,'title',s.name,'detail', coalesce(s.dose, ''),
           'done', exists (select 1 from public.supplement_intakes si where si.patient_id = v_pat and si.supplement_id = s.id and si.taken_on = v_today))
      from public.supplements s where s.patient_id = v_pat and private.brt_date(s.created_at) <= v_today
  )
  select coalesce(jsonb_agg(t order by g, o), '[]'::jsonb), count(*)::int, (count(*) filter (where (t->>'done')::boolean))::int
    into v_tasks, v_planned, v_done from tasks;

  v_fulfilled := private.expedition_day_fulfilled(v_pat, v_today);
  v_claimed := exists (select 1 from public.expedition_days d where d.participant_id = p.id and d.day = v_today);
  v_alt := private.expedition_altitude(v_pat);
  select coalesce(sum(d.meters), 0)::int into v_meters from public.expedition_days d where d.participant_id = p.id;

  return jsonb_build_object(
    'expedition_id', e.id, 'title', e.title, 'slug', e.slug, 'cover_url', e.cover_url, 'participant_id', p.id,
    'date', v_today,
    'day_index', greatest(1, least(e.duration_days, v_today - private.expedition_anchor(e.window_start, p.started_on) + 1)),
    'total_days', e.duration_days, 'goal_meters', e.goal_meters, 'meters', v_meters,
    'day_meters', private.expedition_day_meters(),
    'tasks', v_tasks, 'planned', v_planned, 'done_count', v_done,
    'fallback_rule', v_planned = 0,                       -- nada previsto: vale qualquer registro de adesão (regra da sequência)
    'fulfilled', v_fulfilled, 'claimed', v_claimed, 'completed', p.status = 'concluida', 'finished_at', p.finished_at,
    'altitude', v_alt, 'level', private.expedition_level_info(v_alt));
end $$;
