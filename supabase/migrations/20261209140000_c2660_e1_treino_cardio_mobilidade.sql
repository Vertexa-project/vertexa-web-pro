-- =====================================================================================
-- Quadro #2660 · Entrega 1 — o plano de treino passa a guardar aquecimento, cardio e mobilidade (além da força).
-- Importar PDF de treino lê esses blocos e a conferência os publica no plano; o app do paciente mostra no dia.
-- ADITIVA: só colunas novas com padrão que não muda o plano atual (tudo que existe vira kind = 'forca').
--   · workout_exercises.kind (forca | aquecimento | cardio | mobilidade) — padrão 'forca'
--   · duration_seconds (tempo de cada execução: 20 min = 1200; "2x30s" = 30 com sets = 2), distance_m, intensity (zona ou palavra,
--     ex.: "Zona 2", "Moderada"), hr_min/hr_max (faixa de frequência cardíaca), mobility_region (as 6 regiões da biblioteca)
--   · library_id → exercise_library(id) (vínculo com a biblioteca; on delete set null)
--   · workout_plans.week_blocks jsonb — blocos da SEMANA toda ("Cardio 3x por semana 30 min"): lista de objetos
--     {kind, name, times_per_week, sets, reps, duration_seconds, distance_m, intensity, hr_min, hr_max, mobility_region, library_id, notes}
--   · public.save_workout_plan_v3(...) = save_workout_plan_v2 (mesma disciplina, mesma transação) + acerta as colunas novas por posição
--     (treino = day_index, exercício = order_index, como a v2 faz com notes/rest_seconds) + grava week_blocks.
-- A v2 continua igual: a web só chama a v3 quando o plano tem algum bloco novo.
-- NÃO APLICAR sem ordem. Idempotente.
-- Reversão: drop function public.save_workout_plan_v3(uuid,text,text,jsonb,boolean,jsonb); alter table public.workout_plans drop column week_blocks;
--   alter table public.workout_exercises drop column kind, duration_seconds, distance_m, intensity, hr_min, hr_max, mobility_region, library_id.
-- =====================================================================================

alter table public.workout_exercises
  add column if not exists kind text not null default 'forca',
  add column if not exists duration_seconds int,
  add column if not exists distance_m int,
  add column if not exists intensity text,
  add column if not exists hr_min int,
  add column if not exists hr_max int,
  add column if not exists mobility_region text,
  add column if not exists library_id text references public.exercise_library(id) on delete set null;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'workout_exercises_kind_chk') then
    alter table public.workout_exercises add constraint workout_exercises_kind_chk
      check (kind in ('forca','aquecimento','cardio','mobilidade'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'workout_exercises_block_chk') then
    alter table public.workout_exercises add constraint workout_exercises_block_chk check (
      (duration_seconds is null or duration_seconds between 1 and 21600)
      and (distance_m is null or distance_m between 1 and 200000)
      and (intensity is null or char_length(intensity) <= 40)
      and (hr_min is null or hr_min between 30 and 230)
      and (hr_max is null or hr_max between 30 and 230)
      and (hr_min is null or hr_max is null or hr_min <= hr_max)
      and (mobility_region is null or mobility_region in ('quadril','tornozelo','coluna_toracica','ombros','core','equilibrio')));
  end if;
end $$;

create index if not exists workout_exercises_library_idx on public.workout_exercises (library_id) where library_id is not null;

alter table public.workout_plans
  add column if not exists week_blocks jsonb not null default '[]'::jsonb;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'workout_plans_week_blocks_chk') then
    alter table public.workout_plans add constraint workout_plans_week_blocks_chk
      check (jsonb_typeof(week_blocks) = 'array' and jsonb_array_length(week_blocks) <= 20);
  end if;
end $$;

create or replace function public.save_workout_plan_v3(
  p_patient_id uuid, p_title text, p_goal text default null, p_workouts jsonb default '[]'::jsonb,
  p_publish boolean default false, p_week_blocks jsonb default '[]'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_plan uuid; v_blocks jsonb;
begin
  -- a v2 confere a disciplina (educador_fisico/fisioterapeuta), grava o plano e acerta o estado de publicação
  v_plan := public.save_workout_plan_v2(p_patient_id, p_title, p_goal, p_workouts, p_publish);

  update public.workout_exercises e
     set kind = case when x.kind in ('forca','aquecimento','cardio','mobilidade') then x.kind else 'forca' end,
         duration_seconds = case when x.dur between 1 and 21600 then x.dur end,
         distance_m = case when x.dist between 1 and 200000 then x.dist end,
         intensity = nullif(left(btrim(coalesce(x.intensity, '')), 40), ''),
         hr_min = case when x.hrmin between 30 and 230 and x.hrmax between 30 and 230 and x.hrmin <= x.hrmax then x.hrmin end,
         hr_max = case when x.hrmin between 30 and 230 and x.hrmax between 30 and 230 and x.hrmin <= x.hrmax then x.hrmax end,
         mobility_region = case when x.region in ('quadril','tornozelo','coluna_toracica','ombros','core','equilibrio') then x.region end,
         library_id = (select l.id from public.exercise_library l where l.id = x.lib)
    from (select wo.ord::int as wi, ex.ord::int as ei,
                 ex.value->>'kind' as kind,
                 nullif(ex.value->>'duration_seconds', '')::int as dur,
                 nullif(ex.value->>'distance_m', '')::int as dist,
                 ex.value->>'intensity' as intensity,
                 nullif(ex.value->>'hr_min', '')::int as hrmin,
                 nullif(ex.value->>'hr_max', '')::int as hrmax,
                 ex.value->>'mobility_region' as region,
                 ex.value->>'library_id' as lib
            from jsonb_array_elements(coalesce(p_workouts, '[]'::jsonb)) with ordinality as wo(value, ord)
           cross join lateral jsonb_array_elements(coalesce(wo.value->'exercises', '[]'::jsonb)) with ordinality as ex(value, ord)) x
    join public.workouts w on w.workout_plan_id = v_plan and w.day_index = x.wi
   where e.workout_id = w.id and e.order_index = x.ei;

  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'kind', b.kind, 'name', left(btrim(b.name), 80), 'times_per_week', case when b.times_per_week between 1 and 7 then b.times_per_week end,
           'sets', case when b.sets between 1 and 20 then b.sets end, 'reps', case when b.reps between 1 and 100 then b.reps end,
           'duration_seconds', case when b.duration_seconds between 1 and 21600 then b.duration_seconds end,
           'distance_m', case when b.distance_m between 1 and 200000 then b.distance_m end,
           'intensity', nullif(left(btrim(coalesce(b.intensity, '')), 40), ''),
           'hr_min', case when b.hr_min between 30 and 230 and b.hr_max between 30 and 230 and b.hr_min <= b.hr_max then b.hr_min end,
           'hr_max', case when b.hr_min between 30 and 230 and b.hr_max between 30 and 230 and b.hr_min <= b.hr_max then b.hr_max end,
           'mobility_region', case when b.mobility_region in ('quadril','tornozelo','coluna_toracica','ombros','core','equilibrio') then b.mobility_region end,
           'library_id', (select l.id from public.exercise_library l where l.id = b.library_id),
           'notes', nullif(left(btrim(coalesce(b.notes, '')), 200), ''))) ), '[]'::jsonb)
    into v_blocks
    from (select * from jsonb_to_recordset(coalesce(p_week_blocks, '[]'::jsonb))
            as r(kind text, name text, times_per_week int, sets int, reps int, duration_seconds int, distance_m int, intensity text,
                 hr_min int, hr_max int, mobility_region text, library_id text, notes text)
           where r.kind in ('aquecimento','cardio','mobilidade') and btrim(coalesce(r.name, '')) <> '' limit 20) b;
  update public.workout_plans set week_blocks = v_blocks where id = v_plan;
  return v_plan;
end $$;

revoke all on function public.save_workout_plan_v3(uuid, text, text, jsonb, boolean, jsonb) from public, anon;
grant execute on function public.save_workout_plan_v3(uuid, text, text, jsonb, boolean, jsonb) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261209140000', '20261209140000_c2660_e1_treino_cardio_mobilidade.sql',
  'Quadro #2660 E1: plano de treino guarda aquecimento, cardio e mobilidade. workout_exercises ganha kind, duration_seconds, distance_m, intensity, hr_min, hr_max, mobility_region, library_id; workout_plans ganha week_blocks (blocos da semana); save_workout_plan_v3 grava tudo na mesma transação da v2. Aditiva: o plano atual segue como forca.',
  'C2660')
on conflict (version) do nothing;
