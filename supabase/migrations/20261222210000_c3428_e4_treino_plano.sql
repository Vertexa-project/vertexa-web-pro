-- =====================================================================================
-- Quadro #3428 · Entrega 4 (C08) — observação geral do treino e dias da semana nos blocos de cardio/mobilidade.
-- ADITIVA e IDEMPOTENTE. O front no ar continua usando v2/v3 sem mudança; só o novo chama a v4.
-- save_workout_plan_v4 = save_workout_plan_v3 (mesma disciplina, mesma transação) + notes do plano + days por posição.
-- Reversão: drop function public.save_workout_plan_v4(uuid,text,text,jsonb,boolean,jsonb,text);
--   alter table public.workout_plans drop column notes; alter table public.workout_exercises drop column days.
-- =====================================================================================
alter table public.workout_plans add column if not exists notes text;
alter table public.workout_exercises add column if not exists days text[];

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'workout_plans_notes_chk') then
    alter table public.workout_plans add constraint workout_plans_notes_chk check (notes is null or char_length(notes) <= 1000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'workout_exercises_days_chk') then
    alter table public.workout_exercises add constraint workout_exercises_days_chk
      check (days is null or days <@ array['seg','ter','qua','qui','sex','sab','dom']::text[]);
  end if;
end $$;

create or replace function public.save_workout_plan_v4(
  p_patient_id uuid, p_title text, p_goal text default null, p_workouts jsonb default '[]'::jsonb,
  p_publish boolean default false, p_week_blocks jsonb default '[]'::jsonb, p_notes text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_plan uuid; v_week jsonb;
begin
  if not private.can_write_discipline(p_patient_id, array['educador_fisico','fisioterapeuta']) then
    raise exception 'forbidden: requires educador_fisico or fisioterapeuta discipline' using errcode = '42501';
  end if;
  v_plan := public.save_workout_plan_v3(p_patient_id, p_title, p_goal, p_workouts, p_publish, p_week_blocks);

  update public.workout_exercises e
     set days = (select array_agg(d) from unnest(array['seg','ter','qua','qui','sex','sab','dom']) d where x.days ? d)
    from (select wo.ord::int as wi, ex.ord::int as ei, ex.value->'days' as days
            from jsonb_array_elements(coalesce(p_workouts, '[]'::jsonb)) with ordinality as wo(value, ord)
           cross join lateral jsonb_array_elements(coalesce(wo.value->'exercises', '[]'::jsonb)) with ordinality as ex(value, ord)) x
    join public.workouts w on w.workout_plan_id = v_plan and w.day_index = x.wi
   where e.workout_id = w.id and e.order_index = x.ei and jsonb_typeof(x.days) = 'array';

  -- blocos da semana: a v3 grava na ordem recebida, pulando tipo inválido ou nome vazio; o mesmo filtro casa a posição
  select coalesce(jsonb_agg(s.value || case when d.days is null then '{}'::jsonb else jsonb_build_object('days', d.days) end order by s.ord), '[]'::jsonb)
    into v_week
    from (select wp.week_blocks from public.workout_plans wp where wp.id = v_plan) p
   cross join lateral jsonb_array_elements(p.week_blocks) with ordinality as s(value, ord)
    left join lateral (
      select (select jsonb_agg(k) from unnest(array['seg','ter','qua','qui','sex','sab','dom']) k where f.value->'days' ? k) as days
        from (select i.value, row_number() over (order by i.ord) as n
                from jsonb_array_elements(coalesce(p_week_blocks, '[]'::jsonb)) with ordinality as i(value, ord)
               where i.value->>'kind' in ('aquecimento','cardio','mobilidade') and btrim(coalesce(i.value->>'name', '')) <> '') f
       where f.n = s.ord) d on true;

  update public.workout_plans set week_blocks = v_week, notes = nullif(left(btrim(coalesce(p_notes, '')), 1000), '') where id = v_plan;
  return v_plan;
end $$;

revoke all on function public.save_workout_plan_v4(uuid, text, text, jsonb, boolean, jsonb, text) from public, anon;
grant execute on function public.save_workout_plan_v4(uuid, text, text, jsonb, boolean, jsonb, text) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
select '20261222210000', '20261222210000_c3428_e4_treino_plano.sql',
       'Quadro #3428 E4 (C08): workout_plans.notes (observação geral), workout_exercises.days e save_workout_plan_v4. Aditiva.', 'C3428'
 where not exists (select 1 from public.schema_migration_log l where l.version = '20261222210000');
