-- Quadro #2055 · Entrega 2 — Semana de treinamento (força, cardio e mobilidade: realizado x meta, extras à parte, calendário do dia e cobertura).
-- Regra (especificacao-v2.txt, 12/P2/PERF, linhas 541-575): Cumprimento = min(realizado elegível / previsto, 1) × 100; meta ausente = não aplicável (nunca 0%);
-- extras separados; Cobertura = registros válidos / oportunidades de registro; não misturar minutos com sessões; janela e fuso consistentes (seg-dom, BRT).
-- Aceite: 5/4 = 100% + 1 extra; semana sem meta não mostra 0%; sessão futura não é atraso. Calendário por dia: planejado, realizado, parcial, sem registro e descanso (linhas 2648-2680).
--
-- · Metas: patient_training_goals (força em sessões/semana, cardio em minutos/semana); a de mobilidade continua em patient_mobility_goals (Entrega 1).
--   Quem define: a MESMA regra da meta de mobilidade (private.mobility_can_set_goal). Recepção, Financeiro e Estoque não leem nem definem.
-- · Força sem meta definida usa como padrão os dias planejados no plano de treino ativo (último plano publicado; conta só a partir do dia em que o plano passou a valer,
--   como a sequência: plano novo não pune o passado). goal_source diz 'definida' ou 'plano' para a tela explicar.
-- · Sessão de força feita = treino concluído: workout_checked/completed (o que o app grava hoje) ou workout_session_logs com completed_at; 1 por dia e treino (mesma regra dos selos).
--   Iniciado sem concluir = parcial (não conta no realizado). Série abaixo do previsto só marca parcial quando há workout_set_logs da sessão.
-- · Cardio = minutos de activity_sessions (todas as modalidades registradas como atividade complementar). Extras de cardio em MINUTOS; mobilidade e força em sessões.
-- · Uma chamada por semana (my_training_week / patient_training_week), sem N+1: tudo em uma consulta com CTEs, todas por índice de paciente+período.
-- Reversão: drop das 3 funções public, de private.training_week, da tabela patient_training_goals e do índice activity_events_patient_workout_idx.

create table if not exists public.patient_training_goals (
  patient_id uuid primary key references public.patients(id) on delete cascade,
  strength_sessions_per_week smallint check (strength_sessions_per_week is null or strength_sessions_per_week between 1 and 14),
  cardio_minutes_per_week int check (cardio_minutes_per_week is null or cardio_minutes_per_week between 10 and 1500),
  set_by uuid,
  updated_at timestamptz not null default now(),
  check (strength_sessions_per_week is not null or cardio_minutes_per_week is not null)
);
alter table public.patient_training_goals enable row level security;
revoke all on public.patient_training_goals from public, anon, authenticated;
grant select on public.patient_training_goals to authenticated;
drop policy if exists patient_training_goals_select on public.patient_training_goals;
create policy patient_training_goals_select on public.patient_training_goals for select to authenticated using (private.mobility_can_read(patient_id));

-- treinos concluídos da semana saem do activity_events: índice parcial por paciente e data (só os eventos de treino)
create index if not exists activity_events_patient_workout_idx on public.activity_events (patient_id, created_at) where type = 'workout_checked';

create or replace function private.training_week(p_patient uuid, p_week_start date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz constant text := 'America/Sao_Paulo';
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_cur date; v_start date; v_end date; v_from timestamptz; v_to timestamptz;
  v_plan uuid; v_plan_from date;
  v_goal_s int; v_goal_c int; v_src text; v_planned int;
  v_days jsonb; v_s_done int; v_s_part int; v_c_min int; v_c_n int; v_valid int; v_opp int; v_mob jsonb;
begin
  v_cur := date_trunc('week', v_today::timestamp)::date;
  v_start := least(date_trunc('week', coalesce(p_week_start, v_today)::timestamp)::date, v_cur);   -- nunca além da semana atual
  v_end := v_start + 6;
  v_from := v_start::timestamp at time zone v_tz;
  v_to := (v_end + 1)::timestamp at time zone v_tz;

  -- plano de treino ativo: o último publicado (rascunho não conta) e o dia em que passou a valer
  select wp.id, (coalesce(wp.published_at, wp.created_at) at time zone v_tz)::date into v_plan, v_plan_from
    from public.workout_plans wp where wp.patient_id = p_patient and not coalesce(wp.is_draft, false)
   order by wp.created_at desc limit 1;

  select g.strength_sessions_per_week, g.cardio_minutes_per_week into v_goal_s, v_goal_c from public.patient_training_goals g where g.patient_id = p_patient;
  v_mob := private.mobility_week(p_patient, v_start);

  with days as (select d::date as d from generate_series(v_start, v_end, interval '1 day') d),
  planned as (   -- treinos previstos por dia (day_index = dia da semana, 0 = domingo), só a partir de quando o plano valeu
    select ds.d, count(w.id)::int as n, coalesce(jsonb_agg(w.name order by w.letter, w.name) filter (where w.id is not null), '[]'::jsonb) as names
      from days ds left join public.workouts w on v_plan is not null and ds.d >= v_plan_from and w.workout_plan_id = v_plan and w.day_index = extract(dow from ds.d)::int
     group by ds.d),
  ev as (        -- o app grava started + completed por treino; 1 por dia e treino
    select (e.created_at at time zone v_tz)::date as d, coalesce(e.payload->>'workoutId', 'sem-treino') as k, bool_or(e.payload->>'action' = 'completed') as done, false as short
      from public.activity_events e
     where e.patient_id = p_patient and e.type = 'workout_checked' and e.created_at >= v_from and e.created_at < v_to and e.payload->>'action' in ('started', 'completed')
     group by 1, 2),
  lg as (
    select l.performed_on as d, coalesce(l.workout_id::text, l.id::text) as k, (l.completed_at is not null) as done,
           (l.completed_at is not null
            and (select count(*) from public.workout_set_logs s where s.session_log_id = l.id) between 1 and
                (select coalesce(sum(we.sets), 0) from public.workout_exercises we where we.workout_id = l.workout_id) - 1) as short
      from public.workout_session_logs l where l.patient_id = p_patient and l.performed_on between v_start and v_end),
  units as (select u.d, u.k, bool_or(u.done) as done, bool_or(u.short) as short from (select * from ev union all select * from lg) u group by u.d, u.k),
  strength as (select d, (count(*) filter (where done))::int as done, (count(*) filter (where not done or short))::int as part from units group by d),
  cardio as (
    select (a.performed_at at time zone v_tz)::date as d, sum(a.duration_min)::int as m, count(*)::int as n
      from public.activity_sessions a where a.patient_id = p_patient and a.performed_at >= v_from and a.performed_at < v_to and a.duration_min > 0 group by 1),
  mob as (select s.performed_on as d, count(*)::int as n from public.mobility_sessions s where s.patient_id = p_patient and s.performed_on between v_start and v_end group by 1),
  rest as (select r.rest_on as d from public.rest_days r where r.patient_id = p_patient and r.rest_on between v_start and v_end),
  per_day as (
    select ds.d, pl.n as planned, pl.names, coalesce(sd.done, 0) as s_done, coalesce(sd.part, 0) as s_part, coalesce(cd.m, 0) as c_min, coalesce(cd.n, 0) as c_n,
           coalesce(md.n, 0) as m_n, (rs.d is not null) as is_rest
      from days ds join planned pl on pl.d = ds.d left join strength sd on sd.d = ds.d left join cardio cd on cd.d = ds.d left join mob md on md.d = ds.d left join rest rs on rs.d = ds.d),
  st as (
    select p.*, (p.s_done + p.c_n + p.m_n > 0) as valid,
      case
        when p.s_done + p.c_n + p.m_n > 0 and p.s_part = 0 and p.s_done >= p.planned then 'realizado'
        when p.s_done + p.c_n + p.m_n > 0 or p.s_part > 0 then 'parcial'
        when p.is_rest then 'descanso'
        when p.planned > 0 and p.d >= v_today then 'planejado'            -- hoje e o futuro nunca são atraso
        when p.planned > 0 then 'sem_registro'                           -- passado planejado sem nada
        when v_plan is not null and p.d >= v_plan_from then 'descanso'   -- dia sem treino no plano é descanso planejado, não atraso
        else 'nada_previsto'
      end as state
      from per_day p)
  select jsonb_agg(jsonb_build_object('date', st.d, 'dow', extract(isodow from st.d)::int, 'state', st.state, 'planned', st.planned, 'planned_names', st.names,
           'strength_done', st.s_done, 'cardio_min', st.c_min, 'mobility_done', st.m_n, 'rest', st.is_rest, 'is_today', st.d = v_today, 'is_future', st.d > v_today) order by st.d),
         sum(st.s_done), sum(st.s_part), sum(st.c_min), sum(st.c_n), sum(st.planned),
         (count(*) filter (where st.planned > 0 and not st.is_rest and st.valid and st.d <= v_today))::int,
         (count(*) filter (where st.planned > 0 and not st.is_rest and (st.d < v_today or st.valid)))::int
    into v_days, v_s_done, v_s_part, v_c_min, v_c_n, v_planned, v_valid, v_opp
    from st;

  v_src := case when v_goal_s is not null then 'definida' when v_planned > 0 then 'plano' else null end;
  v_goal_s := coalesce(v_goal_s, nullif(v_planned, 0));
  return jsonb_build_object(
    'week_start', v_start, 'week_end', v_end, 'today', v_today, 'is_current', v_start = v_cur,
    'prev_week', v_start - 7, 'next_week', case when v_start < v_cur then v_start + 7 end,
    'strength', jsonb_build_object('done', v_s_done, 'goal', v_goal_s, 'goal_source', v_src, 'partial', v_s_part,
       'pct', case when v_goal_s is null then null else least(100, round(v_s_done * 100.0 / v_goal_s)::int) end, 'extra', case when v_goal_s is null then 0 else greatest(v_s_done - v_goal_s, 0) end),
    'cardio', jsonb_build_object('minutes', v_c_min, 'sessions', v_c_n, 'goal', v_goal_c,
       'pct', case when v_goal_c is null then null else least(100, round(v_c_min * 100.0 / v_goal_c)::int) end, 'extra_minutes', case when v_goal_c is null then 0 else greatest(v_c_min - v_goal_c, 0) end),
    'mobility', jsonb_build_object('done', v_mob->'done', 'minutes', v_mob->'minutes', 'goal', v_mob->'goal', 'pct', v_mob->'pct', 'extra', v_mob->'extra'),
    'coverage', jsonb_build_object('valid', v_valid, 'opportunities', v_opp, 'pct', case when v_opp = 0 then null else round(v_valid * 100.0 / v_opp)::int end),
    'has_plan', v_plan is not null, 'days', v_days);
end $$;

create or replace function public.my_training_week(p_week_start date default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_pat uuid := private.current_patient_id();
begin
  if v_pat is null then raise exception 'only patients use this' using errcode = '42501', hint = 'NOT_PATIENT'; end if;
  return private.training_week(v_pat, p_week_start);
end $$;

create or replace function public.patient_training_week(p_patient uuid, p_week_start date default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if p_patient is null or not private.can_access_patient(p_patient) or not private.library_clinical_staff(private.patient_clinic(p_patient)) then
    raise exception 'not allowed to read this patient' using errcode = '42501', hint = 'NOT_ALLOWED'; end if;
  return private.training_week(p_patient, p_week_start) || jsonb_build_object('can_set_goal', private.mobility_can_set_goal(p_patient));
end $$;

-- metas de força (sessões/semana) e cardio (minutos/semana); null em um campo tira a meta dele ("não aplicável"). A de mobilidade segue em set_mobility_goal.
create or replace function public.set_training_goals(p_patient uuid, p_strength int, p_cardio int) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_patient is null or not private.mobility_can_set_goal(p_patient) then raise exception 'not allowed to set this goal' using errcode = '42501', hint = 'NOT_ALLOWED'; end if;
  if p_strength is not null and (p_strength < 1 or p_strength > private.mobility_goal_max()) then raise exception 'strength goal must be 1 to % sessions a week', private.mobility_goal_max() using errcode = '22023', hint = 'GOAL_INVALID'; end if;
  if p_cardio is not null and (p_cardio < 10 or p_cardio > 1500) then raise exception 'cardio goal must be 10 to 1500 minutes a week' using errcode = '22023', hint = 'GOAL_INVALID'; end if;
  if p_strength is null and p_cardio is null then
    delete from public.patient_training_goals where patient_id = p_patient;
  else
    insert into public.patient_training_goals (patient_id, strength_sessions_per_week, cardio_minutes_per_week, set_by) values (p_patient, p_strength, p_cardio, private.current_profile_id())
      on conflict (patient_id) do update set strength_sessions_per_week = excluded.strength_sessions_per_week, cardio_minutes_per_week = excluded.cardio_minutes_per_week, set_by = excluded.set_by, updated_at = now();
  end if;
  return jsonb_build_object('strength', p_strength, 'cardio', p_cardio);
end $$;

revoke all on function private.training_week(uuid, date) from public, anon, authenticated;
revoke all on function public.my_training_week(date), public.patient_training_week(uuid, date), public.set_training_goals(uuid, int, int) from public, anon;
grant execute on function public.my_training_week(date), public.patient_training_week(uuid, date), public.set_training_goals(uuid, int, int) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261204110000', '20261204110000_c2055_e2_semana.sql', 'C2055-E2: semana de treinamento (força, cardio, mobilidade: realizado x meta travado em 100 com extras à parte, calendário por dia, cobertura); metas de força e cardio por paciente.', 'C2055-E2')
on conflict (version) do nothing;
