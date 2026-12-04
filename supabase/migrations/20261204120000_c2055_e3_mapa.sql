-- Quadro #2055 · Entrega 3 — Mapa muscular: volume de séries por músculo no período (semana atual, semana anterior, 4 semanas) e mobilidade por região, separada da força.
-- Regra (especificacao-v2.txt, 13/P2/PERF, linhas 580-600; "Mapa muscular", linhas 2049-2052; "Performance: mapa muscular", linhas 2605-2640; "Recuperação", linhas 2722-2724):
--   · "Usar séries efetivamente registradas por grupo primário; secundários separados ou ponderação explicitada." → primário conta 1 série; secundário vem SEPARADO (coluna própria)
--     e, na coluna 'weighted', com o peso 0,5 explícito (private.muscle_secondary_weight). O total global conta cada série UMA vez (só pelo primário): "Não duplicar séries no total global".
--   · "Volume de séries registradas, não ativação fisiológica nem hipertrofia" / "Não inferir recuperação fisiológica a partir de calendário ou mapa muscular isoladamente" → o texto de aviso vai no próprio retorno (notice).
--   · "Permitir filtro semanal e histórico" → p_period 'week' (atual, até hoje), 'prev_week' (a anterior inteira) e '4weeks' (a atual + 3 anteriores); cada um volta com o período comparável anterior.
-- Unidade (a fonte de cada número vai no retorno): séries REGISTRADAS = linhas de workout_set_logs (uma por série feita); sem nenhuma série registrada no treino do dia, vale o PREVISTO do treino
--   concluído (workout_checked/completed ou workout_session_logs concluída, 1 por dia e treino, como na E2): soma de workout_exercises.sets. As duas ficam separadas (sets_logged x sets_planned).
-- Classificação: série registrada usa a versão da biblioteca que a paciente viu (exercise_library_versions via workout_set_logs.exercise_library_version), então editar a biblioteca depois não
--   reescreve o histórico; série sem versão (antiga) e série prevista usam a classificação atual. Exercício sem correspondência na biblioteca ou 'pendente' NÃO entra no mapa: volta em unclassified_sets.
--   Só modalidade 'forca' pinta músculo; série de outra modalidade (mobilidade, cardio, equilíbrio) cai em other_sets e não entra na conta.
-- Mobilidade: mobility_sessions por região (sessões e minutos; a sessão com 2 ou 3 regiões divide os minutos igualmente entre elas; o total real da sessão fica em mobility.minutes). Nunca soma com séries.
-- Uma chamada, uma consulta (CTEs) para os dois períodos, só por índice: activity_events_patient_workout_idx (E2), workout_session_logs_patient_performed_idx, workout_set_logs_session_idx,
--   mobility_sessions_patient_idx e workout_exercises_workout_idx (novo). Quem lê: o próprio paciente ou equipe CLÍNICA com acesso (Recepção, Financeiro e Estoque não abrem).
-- Reversão: drop das 2 funções public, de private.muscle_map e private.muscle_secondary_weight e do índice workout_exercises_workout_idx.

create index if not exists workout_exercises_workout_idx on public.workout_exercises (workout_id);

create or replace function private.muscle_secondary_weight() returns numeric language sql immutable set search_path = '' as $$ select 0.5::numeric $$;

create or replace function private.muscle_map(p_patient uuid, p_period text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz constant text := 'America/Sao_Paulo';
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_cur date; v_from date; v_to date; v_pfrom date; v_pto date;
  v_w numeric := private.muscle_secondary_weight();
  v_res jsonb;
begin
  if p_period is null or p_period not in ('week', 'prev_week', '4weeks') then
    raise exception 'period must be week, prev_week or 4weeks' using errcode = '22023', hint = 'PERIOD_INVALID'; end if;
  v_cur := date_trunc('week', v_today::timestamp)::date;
  if p_period = 'week' then v_from := v_cur; v_to := v_today; v_pfrom := v_cur - 7; v_pto := v_cur - 1;
  elsif p_period = 'prev_week' then v_from := v_cur - 7; v_to := v_cur - 1; v_pfrom := v_cur - 14; v_pto := v_cur - 8;
  else v_from := v_cur - 21; v_to := v_today; v_pfrom := v_cur - 49; v_pto := v_cur - 22; end if;

  with
  ev as (        -- treino concluído pelo app (1 por dia e treino)
    select (e.created_at at time zone v_tz)::date as d, coalesce(e.payload->>'workoutId', 'sem-treino') as k
      from public.activity_events e
     where e.patient_id = p_patient and e.type = 'workout_checked' and e.payload->>'action' = 'completed'
       and e.created_at >= v_pfrom::timestamp at time zone v_tz and e.created_at < (v_to + 1)::timestamp at time zone v_tz
     group by 1, 2),
  lg as (
    select l.id, l.performed_on as d, coalesce(l.workout_id::text, l.id::text) as k, l.workout_id, (l.completed_at is not null) as done
      from public.workout_session_logs l where l.patient_id = p_patient and l.performed_on between v_pfrom and v_to),
  sets as (      -- uma linha por série realmente feita
    select l.d, l.k, s.exercise_name, s.exercise_library_id as lib, s.exercise_library_version as ver
      from lg l join public.workout_set_logs s on s.session_log_id = l.id),
  set_units as (select distinct d, k from sets),
  done_units as (
    select d, k, case when k ~ '^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$' then k::uuid end as wid from ev
    union
    select d, k, workout_id from lg where done),
  all_units as (select d, k from done_units union select d, k from set_units),
  plan_sets as (  -- treino concluído sem nenhuma série registrada: vale o previsto do treino
    select u.d, u.k, we.name as exercise_name, coalesce(we.sets, 0) as n
      from done_units u join public.workout_exercises we on we.workout_id = u.wid
     where not exists (select 1 from set_units su where su.d = u.d and su.k = u.k)),
  src as (
    select d, k, 'registrada'::text as src, exercise_name, lib, ver, 1 as n from sets
    union all
    select d, k, 'prevista', exercise_name, null::text, null::int, n from plan_sets where n > 0),
  cls as (
    select r.d, r.k, r.src, r.n,
           case when r.d between v_from and v_to then 'cur' when r.d between v_pfrom and v_pto then 'prev' end as per,
           case when v.exercise_id is not null then v.modality else l.modality end as modality,
           case when v.exercise_id is not null then v.primary_muscle else l.primary_muscle end as prim,
           case when v.exercise_id is not null then v.secondary_muscles else l.secondary_muscles end as sec,
           private.exercise_class_status(
             case when v.exercise_id is not null then v.modality else l.modality end,
             case when v.exercise_id is not null then v.primary_muscle else l.primary_muscle end,
             case when v.exercise_id is not null then v.equipment else l.equipment end,
             case when v.exercise_id is not null then v.movement_pattern else l.movement_pattern end,
             case when v.exercise_id is not null then v.mobility_regions else l.mobility_regions end) as status
      from (select x.*, coalesce(x.lib, m.id) as lid
              from src x
              left join lateral (   -- série antiga, sem vínculo gravado: acha pelo nome ou apelido (mesma regra do gatilho)
                select l2.id from public.exercise_library l2
                 where x.lib is null and (private.exercise_norm(l2.name) = private.exercise_norm(x.exercise_name)
                       or exists (select 1 from unnest(l2.aliases) a where private.exercise_norm(a) = private.exercise_norm(x.exercise_name)))
                 order by (private.exercise_norm(l2.name) = private.exercise_norm(x.exercise_name)) desc limit 1) m on true) r
      left join public.exercise_library l on l.id = r.lid
      left join public.exercise_library_versions v on v.exercise_id = r.lid and v.version = r.ver),
  rws as (select c.*, case when c.status = 'pendente' then 'pendente' when c.modality = 'forca' then 'forca' else 'outra' end as kind from cls c where c.per is not null),
  pers as (select unnest(array['cur', 'prev']) as per),
  keys as (select k.key, k.ord from unnest(private.exercise_muscle_keys()) with ordinality as k(key, ord)),
  mus as (
    select p.per, k.key, k.ord,
      coalesce(sum(r.n) filter (where r.prim = k.key and r.src = 'registrada'), 0)::int as pl,
      coalesce(sum(r.n) filter (where r.prim = k.key and r.src = 'prevista'), 0)::int as pp,
      coalesce(sum(r.n) filter (where r.prim is distinct from k.key and k.key = any(r.sec) and r.src = 'registrada'), 0)::int as sl,
      coalesce(sum(r.n) filter (where r.prim is distinct from k.key and k.key = any(r.sec) and r.src = 'prevista'), 0)::int as sp
      from pers p cross join keys k
      left join rws r on r.per = p.per and r.kind = 'forca' and (r.prim = k.key or k.key = any(r.sec))
     group by p.per, k.key, k.ord),
  tot as (
    select p.per,
      coalesce(sum(r.n) filter (where r.kind = 'forca' and r.src = 'registrada'), 0)::int as sets_logged,
      coalesce(sum(r.n) filter (where r.kind = 'forca' and r.src = 'prevista'), 0)::int as sets_planned,
      coalesce(sum(r.n) filter (where r.kind = 'pendente'), 0)::int as unclassified,
      coalesce(sum(r.n) filter (where r.kind = 'outra'), 0)::int as other
      from pers p left join rws r on r.per = p.per group by p.per),
  un as (
    select p.per, count(u.d)::int as sessions,
           (count(u.d) filter (where not exists (select 1 from rws r where r.d = u.d and r.k = u.k)))::int as sessions_without_sets
      from pers p
      left join (select d, k, case when d between v_from and v_to then 'cur' when d between v_pfrom and v_pto then 'prev' end as per from all_units) u on u.per = p.per
     group by p.per),
  mob as (
    select s.id, s.duration_min, s.regions, case when s.performed_on between v_from and v_to then 'cur' else 'prev' end as per
      from public.mobility_sessions s where s.patient_id = p_patient and s.performed_on between v_pfrom and v_to
       and (s.performed_on between v_from and v_to or s.performed_on between v_pfrom and v_pto)),
  mob_tot as (select p.per, count(m.id)::int as n, coalesce(sum(m.duration_min), 0)::int as mins from pers p left join mob m on m.per = p.per group by p.per),
  mob_reg as (
    select m.per, g.region, count(*)::int as n, round(sum(m.duration_min::numeric / cardinality(m.regions)), 1) as mins
      from mob m cross join lateral unnest(m.regions) as g(region) group by m.per, g.region)
  select jsonb_object_agg(t.per, jsonb_build_object(
      'days', case when t.per = 'cur' then v_to - v_from + 1 else v_pto - v_pfrom + 1 end,
      'from', case when t.per = 'cur' then v_from else v_pfrom end, 'to', case when t.per = 'cur' then v_to else v_pto end,
      'has_strength', t.sets_logged + t.sets_planned + t.unclassified > 0,
      'sessions', u.sessions, 'sessions_without_sets', u.sessions_without_sets,
      'sets_logged', t.sets_logged, 'sets_planned', t.sets_planned, 'sets_total', t.sets_logged + t.sets_planned,
      'unclassified_sets', t.unclassified, 'other_sets', t.other,
      'source', case when t.sets_logged > 0 and t.sets_planned > 0 then 'mista' when t.sets_logged > 0 then 'registrada' when t.sets_planned > 0 then 'prevista' else 'nenhuma' end,
      'muscles', (select jsonb_agg(jsonb_build_object('key', m.key, 'primary', m.pl + m.pp, 'secondary', m.sl + m.sp, 'weighted', (m.pl + m.pp) + v_w * (m.sl + m.sp),
                    'primary_logged', m.pl, 'primary_planned', m.pp, 'secondary_logged', m.sl, 'secondary_planned', m.sp) order by m.ord) from mus m where m.per = t.per),
      'mobility', jsonb_build_object('sessions', mt.n, 'minutes', mt.mins, 'has_data', mt.n > 0,
                    'regions', (select coalesce(jsonb_agg(jsonb_build_object('region', g.region, 'sessions', g.n, 'minutes', g.mins) order by g.mins desc, g.region), '[]'::jsonb) from mob_reg g where g.per = t.per))))
    into v_res
    from tot t join un u on u.per = t.per join mob_tot mt on mt.per = t.per;

  return jsonb_build_object('period', p_period, 'today', v_today, 'partial', v_to = v_today, 'secondary_weight', v_w,
    'notice', 'Volume de séries registradas, não ativação do músculo, ganho de massa ou lesão. Não use o mapa sozinho para concluir sobre recuperação: compare com o plano e com o que a pessoa relata.',
    'current', v_res->'cur', 'previous', v_res->'prev');
end $$;

create or replace function public.my_muscle_map(p_period text default 'week') returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_pat uuid := private.current_patient_id();
begin
  if v_pat is null then raise exception 'only patients use this' using errcode = '42501', hint = 'NOT_PATIENT'; end if;
  return private.muscle_map(v_pat, p_period);
end $$;

create or replace function public.patient_muscle_map(p_patient uuid, p_period text default 'week') returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if p_patient is null or not private.can_access_patient(p_patient) or not private.library_clinical_staff(private.patient_clinic(p_patient)) then
    raise exception 'not allowed to read this patient' using errcode = '42501', hint = 'NOT_ALLOWED'; end if;
  return private.muscle_map(p_patient, p_period);
end $$;

revoke all on function private.muscle_secondary_weight(), private.muscle_map(uuid, text) from public, anon, authenticated;
revoke all on function public.my_muscle_map(text), public.patient_muscle_map(uuid, text) from public, anon;
grant execute on function public.my_muscle_map(text), public.patient_muscle_map(uuid, text) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261204120000', '20261204120000_c2055_e3_mapa.sql', 'C2055-E3: mapa muscular (séries por músculo primário/secundário no período, previstas x registradas, não classificado à parte) e mobilidade por região.', 'C2055-E3')
on conflict (version) do nothing;
