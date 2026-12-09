-- =====================================================================================
-- VERTEXA — Quadro #2693 (Fase 0 do editor de treino): treino sem exercício + rascunho do plano já publicado.
--
-- O que muda (tudo aditivo; nenhuma coluna ou tabela existente é alterada):
--  1) save_workout_plan_v2 (recriada igual à da P6, com 2 acréscimos):
--     a) recusa treino COM nome e sem nenhum exercício com nome: 'EMPTY_WORKOUT' (22023), detail = 'letra|nome'.
--        Vale para toda gravação (editor, rascunho da IA, importação de PDF), pois a v3 chama a v2.
--     b) apaga o rascunho guardado do paciente (workout_plan_drafts): o plano novo substitui tudo.
--  2) publish_workout_plan (recriada igual à da P6): ao publicar um rascunho, recusa se algum treino do plano tem 0 exercícios
--     ('EMPTY_WORKOUT', 22023, detail = 'letra|nome'). Plano já publicado segue devolvendo already_published.
--  3) workout_plan_drafts: edição guardada de um plano JÁ PUBLICADO, sem publicar. O paciente continua vendo o plano publicado.
--     Uma linha por paciente. RLS ligada SEM policy e sem grant: só as RPCs abaixo (security definer) leem e escrevem.
--  4) RPCs workout_plan_draft_save / _get / _discard.
--     save e discard: disciplina educador_fisico ou fisioterapeuta (private.can_write_discipline), como o salvar treino.
--     get: quem prescreve para o paciente (private.can_prescribe_for_patient: profissional vinculado ou admin); paciente não lê.
--     save exige plano publicado (senão 'NO_PUBLISHED_PLAN'), título e payload objeto de até 200 KB.
--
-- Reversão: drop function public.workout_plan_draft_save(uuid,jsonb), public.workout_plan_draft_get(uuid), public.workout_plan_draft_discard(uuid);
--   drop table public.workout_plan_drafts; e recriar save_workout_plan_v2 e publish_workout_plan com o corpo de 20261122100000.
-- =====================================================================================

create table if not exists public.workout_plan_drafts (
  patient_id uuid primary key references public.patients(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  based_on_plan uuid,
  saved_by uuid references public.professionals(id) on delete set null,
  saved_at timestamptz not null default now()
);
alter table public.workout_plan_drafts enable row level security;
revoke all on public.workout_plan_drafts from public, anon, authenticated;
grant select, insert, update, delete on public.workout_plan_drafts to service_role;

-- ───────── publicar: recusa treino sem exercício
create or replace function public.publish_workout_plan(p_plan_id uuid, p_notify boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_patient uuid; v_draft boolean; v_pub timestamptz; v_prof uuid; v_w int; v_ex int; v_empty text;
begin
  if private.current_profile_id() is null then
    raise exception 'publish_workout_plan: not authenticated' using errcode = '42501';
  end if;
  select patient_id, is_draft, published_at into v_patient, v_draft, v_pub from public.workout_plans where id = p_plan_id;
  if v_patient is null then raise exception 'publish_workout_plan: plan not found' using errcode = 'P0002'; end if;
  if not private.can_write_discipline(v_patient, array['educador_fisico','fisioterapeuta']) then
    raise exception 'forbidden: requires educador_fisico or fisioterapeuta discipline' using errcode = '42501';
  end if;
  select count(distinct w.id), count(e.id) into v_w, v_ex
    from public.workouts w left join public.workout_exercises e on e.workout_id = w.id where w.workout_plan_id = p_plan_id;
  if v_ex = 0 then raise exception 'workout_plan_empty' using errcode = '22023'; end if;
  if not v_draft then
    return jsonb_build_object('already_published', true, 'published_at', v_pub, 'workouts', v_w, 'exercises', v_ex);
  end if;
  select coalesce(w.letter, '') || '|' || w.name into v_empty
    from public.workouts w
   where w.workout_plan_id = p_plan_id and not exists (select 1 from public.workout_exercises e where e.workout_id = w.id)
   order by w.day_index limit 1;
  if v_empty is not null then
    raise exception 'EMPTY_WORKOUT' using errcode = '22023', detail = v_empty;
  end if;
  select pr.id into v_prof from public.professionals pr
   where pr.profile_id = private.current_profile_id() and pr.clinic_id = private.patient_clinic(v_patient) limit 1;
  update public.workout_plans set is_draft = false, published_at = now(), published_by = v_prof where id = p_plan_id
    returning published_at into v_pub;
  if p_notify then
    insert into public.notifications (patient_id, type, title, body)
    values (v_patient, 'professional', 'Treino novo liberado',
            'Seu treino já está no app. Você pode abrir qualquer dia e fazer quando quiser.');
  end if;
  return jsonb_build_object('already_published', false, 'published_at', v_pub, 'workouts', v_w, 'exercises', v_ex);
end $$;

-- ───────── salvar: recusa treino sem exercício e apaga o rascunho guardado
create or replace function public.save_workout_plan_v2(
  p_patient_id uuid, p_title text, p_goal text default null, p_workouts jsonb default '[]'::jsonb, p_publish boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_prev_draft boolean; v_prev_at timestamptz; v_prev_by uuid; v_has boolean := false; v_plan uuid; v_prof uuid; v_empty text;
begin
  if not private.can_write_discipline(p_patient_id, array['educador_fisico','fisioterapeuta']) then
    raise exception 'forbidden: requires educador_fisico or fisioterapeuta discipline' using errcode = '42501';
  end if;
  select coalesce(w.value->>'letter', '') || '|' || btrim(w.value->>'name') into v_empty
    from jsonb_array_elements(coalesce(p_workouts, '[]'::jsonb)) with ordinality as w(value, ord)
   where btrim(coalesce(w.value->>'name', '')) <> ''
     and not exists (select 1 from jsonb_array_elements(coalesce(w.value->'exercises', '[]'::jsonb)) x
                      where btrim(coalesce(x.value->>'name', '')) <> '')
   order by w.ord limit 1;
  if v_empty is not null then
    raise exception 'EMPTY_WORKOUT' using errcode = '22023', detail = v_empty;
  end if;
  select true, wp.is_draft, wp.published_at, wp.published_by into v_has, v_prev_draft, v_prev_at, v_prev_by
    from public.workout_plans wp where wp.patient_id = p_patient_id order by wp.created_at desc limit 1;
  v_plan := public.save_workout_plan(p_patient_id, p_title, p_goal, p_workouts);
  -- A save_workout_plan não grava a instrução (notes) nem o intervalo (rest_seconds) do exercício: acerta aqui, pela posição
  -- (treino = day_index, exercício = order_index), na mesma transação.
  update public.workout_exercises e
     set notes = nullif(left(btrim(coalesce(x.notes, '')), 500), ''),
         rest_seconds = case when x.rest between 0 and 1800 then x.rest end
    from (select wo.ord::int as wi, ex.ord::int as ei, ex.value->>'notes' as notes, nullif(ex.value->>'rest_seconds', '')::int as rest
            from jsonb_array_elements(coalesce(p_workouts, '[]'::jsonb)) with ordinality as wo(value, ord)
           cross join lateral jsonb_array_elements(coalesce(wo.value->'exercises', '[]'::jsonb)) with ordinality as ex(value, ord)) x
    join public.workouts w on w.workout_plan_id = v_plan and w.day_index = x.wi
   where e.workout_id = w.id and e.order_index = x.ei;
  select pr.id into v_prof from public.professionals pr
   where pr.profile_id = private.current_profile_id() and pr.clinic_id = private.patient_clinic(p_patient_id) limit 1;
  if p_publish then
    update public.workout_plans set is_draft = false, published_at = now(), published_by = v_prof where id = v_plan;
  elsif coalesce(v_has, false) and not v_prev_draft then
    update public.workout_plans set is_draft = false, published_at = v_prev_at, published_by = v_prev_by where id = v_plan;
  else
    update public.workout_plans set is_draft = true, published_at = null, published_by = null where id = v_plan;
  end if;
  -- o plano novo substitui tudo: o rascunho guardado deste paciente perde o sentido
  delete from public.workout_plan_drafts where patient_id = p_patient_id;
  return v_plan;
end $$;

revoke all on function public.publish_workout_plan(uuid, boolean), public.save_workout_plan_v2(uuid, text, text, jsonb, boolean) from public, anon;
grant execute on function public.publish_workout_plan(uuid, boolean), public.save_workout_plan_v2(uuid, text, text, jsonb, boolean) to authenticated;

-- ───────── rascunho do plano publicado
create or replace function public.workout_plan_draft_save(p_patient_id uuid, p_payload jsonb)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_plan uuid; v_prof uuid; v_at timestamptz;
begin
  if not private.can_write_discipline(p_patient_id, array['educador_fisico','fisioterapeuta']) then
    raise exception 'forbidden: requires educador_fisico or fisioterapeuta discipline' using errcode = '42501';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'workout_plan_draft_save: payload must be an object' using errcode = '22023';
  end if;
  if octet_length(p_payload::text) > 204800 then
    raise exception 'DRAFT_TOO_LARGE' using errcode = '22023';
  end if;
  if btrim(coalesce(p_payload->>'title', '')) = '' then
    raise exception 'title required' using errcode = '22023';
  end if;
  select wp.id into v_plan from public.workout_plans wp
   where wp.patient_id = p_patient_id and wp.is_draft = false order by wp.created_at desc limit 1;
  if v_plan is null then raise exception 'NO_PUBLISHED_PLAN' using errcode = 'P0002'; end if;
  select pr.id into v_prof from public.professionals pr
   where pr.profile_id = private.current_profile_id() and pr.clinic_id = private.patient_clinic(p_patient_id) limit 1;
  insert into public.workout_plan_drafts (patient_id, clinic_id, payload, based_on_plan, saved_by, saved_at)
  values (p_patient_id, private.patient_clinic(p_patient_id), p_payload, v_plan, v_prof, now())
  on conflict (patient_id) do update
    set payload = excluded.payload, based_on_plan = excluded.based_on_plan, saved_by = excluded.saved_by, saved_at = excluded.saved_at, clinic_id = excluded.clinic_id
  returning saved_at into v_at;
  return v_at;
end $$;

create or replace function public.workout_plan_draft_get(p_patient_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not private.can_prescribe_for_patient(p_patient_id) or private.is_self_patient(p_patient_id) then
    raise exception 'forbidden: no clinical access to this patient' using errcode = '42501';
  end if;
  select jsonb_build_object('payload', d.payload, 'saved_at', d.saved_at, 'based_on_plan', d.based_on_plan,
                            'saved_by_name', coalesce(nullif(btrim(p.full_name), ''), 'um profissional'))
    into r
    from public.workout_plan_drafts d
    left join public.professionals pr on pr.id = d.saved_by
    left join public.profiles p on p.id = pr.profile_id
   where d.patient_id = p_patient_id;
  return r;
end $$;

create or replace function public.workout_plan_draft_discard(p_patient_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_write_discipline(p_patient_id, array['educador_fisico','fisioterapeuta']) then
    raise exception 'forbidden: requires educador_fisico or fisioterapeuta discipline' using errcode = '42501';
  end if;
  delete from public.workout_plan_drafts where patient_id = p_patient_id;
end $$;

do $$
declare f text;
begin
  foreach f in array array['workout_plan_draft_save(uuid, jsonb)', 'workout_plan_draft_get(uuid)', 'workout_plan_draft_discard(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

insert into public.schema_migration_log (version, filename, description, session)
select '20261209230000', '20261209230000_c2693_treino_vazio_rascunho.sql',
       'Quadro #2693: treino sem exercício recusado ao salvar e publicar (EMPTY_WORKOUT); rascunho guardado do plano de treino já publicado (tabela com RLS sem policy e RPCs save/get/discard).',
       'C2693'
 where not exists (select 1 from public.schema_migration_log l where l.version = '20261209230000');
