-- Quadro #3428 · Entrega 1.
-- C01 — fotos de evolução: enquadramento (nulo = foto inteira; o arquivo original nunca é regravado), trocar arquivo
--        (o caminho anterior fica guardado), alterar data, apagar com lixeira e Restaurar.
-- C02 — plano alimentar sempre editável: a versão anterior é guardada antes de cada gravação, as refeições que continuam mantêm o id
--        (e as marcações "Comi esta" do paciente), histórico e Restaurar como nova versão.
-- Aditiva e idempotente. A assinatura de save_nutrition_plan ganha só um parâmetro opcional (o front no ar segue chamando com 3).
-- Foto apagada SAI de public.progress_photos e vai para public.progress_photos_trash: assim todas as leituras que já existem
-- (web, app, relatórios, pendências, lista de pacientes, VRI) deixam de contá-la sem mudar nenhuma delas.
--
-- Reversão (nesta ordem):
--   insert into public.progress_photos select (jsonb_populate_record(null::public.progress_photos, t.data)).* from public.progress_photos_trash t;
--   drop table public.progress_photos_trash, public.nutrition_plan_versions;
--   drop function public.set_progress_photo_crop(uuid, numeric, numeric, numeric), public.set_progress_photo_date(uuid, date),
--     public.replace_progress_photo_file(uuid, text), public.delete_progress_photo(uuid), public.restore_progress_photo(uuid),
--     public.restore_nutrition_plan_version(uuid, timestamptz), public.save_nutrition_plan(uuid, text, jsonb, timestamptz),
--     private.assert_photo_write(uuid), private.nutrition_snapshot(uuid), private.save_nutrition_version(uuid, jsonb);
--   recriar public.save_nutrition_plan (20261219170000) e public.execute_account_deletion (20261103090000);
--   alter table public.progress_photos drop column crop_x, drop column crop_y, drop column crop_zoom, drop column previous_paths;
--   alter table public.nutrition_plans drop column saved_by, drop column saved_by_name;
--   delete from public.schema_migration_log where version = '20261222150000';

-- ═════════════════════════════════ C01 · fotos
alter table public.progress_photos
  add column if not exists crop_x numeric(5,4),
  add column if not exists crop_y numeric(5,4),
  add column if not exists crop_zoom numeric(5,3),
  add column if not exists previous_paths jsonb not null default '[]'::jsonb;

alter table public.progress_photos drop constraint if exists progress_photos_crop_chk;
alter table public.progress_photos add constraint progress_photos_crop_chk check (
  (crop_x is null and crop_y is null and crop_zoom is null)
  or (crop_x is not null and crop_y is not null and crop_zoom is not null and crop_x between 0 and 1 and crop_y between 0 and 1 and crop_zoom between 1 and 5));

create table if not exists public.progress_photos_trash (
  id uuid primary key,
  patient_id uuid not null references public.patients(id) on delete cascade,
  data jsonb not null,
  deleted_at timestamptz not null default now(),
  deleted_by uuid references public.profiles(id) on delete set null
);
create index if not exists progress_photos_trash_patient_idx on public.progress_photos_trash (patient_id, deleted_at desc);
alter table public.progress_photos_trash enable row level security;
revoke all on public.progress_photos_trash from public, anon, authenticated;
grant select on public.progress_photos_trash to authenticated;
drop policy if exists progress_photos_trash_select on public.progress_photos_trash;
create policy progress_photos_trash_select on public.progress_photos_trash for select to authenticated
  using (private.can_prescribe_for_patient(patient_id));

-- mesma regra do envio pelo profissional: pode prescrever para o paciente e a clínica está operacional
create or replace function private.assert_photo_write(p_patient uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or private.current_profile_id() is null then
    raise exception 'not authenticated' using errcode = '42501', hint = 'NOT_AUTHENTICATED';
  end if;
  if p_patient is null then raise exception 'photo not found' using errcode = 'P0002', hint = 'PHOTO_NOT_FOUND'; end if;
  if not private.can_prescribe_for_patient(p_patient) then
    raise exception 'not authorized for this patient' using errcode = '42501', hint = 'PHOTO_NOT_AUTHORIZED';
  end if;
  if not private.clinic_is_operational(private.patient_clinic(p_patient)) then
    raise exception 'clinic not operational' using errcode = '42501', hint = 'CLINIC_NOT_OPERATIONAL';
  end if;
end $$;
revoke all on function private.assert_photo_write(uuid) from public, anon, authenticated;

create or replace function public.set_progress_photo_crop(p_photo_id uuid, p_x numeric default null, p_y numeric default null, p_zoom numeric default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_patient uuid;
begin
  select patient_id into v_patient from public.progress_photos where id = p_photo_id;
  perform private.assert_photo_write(v_patient);
  if not ((p_x is null and p_y is null and p_zoom is null)
          or (p_x is not null and p_y is not null and p_zoom is not null and p_x between 0 and 1 and p_y between 0 and 1 and p_zoom between 1 and 5)) then
    raise exception 'invalid crop' using errcode = '22023', hint = 'PHOTO_INVALID_CROP';
  end if;
  update public.progress_photos set crop_x = p_x, crop_y = p_y, crop_zoom = p_zoom where id = p_photo_id;
end $$;

create or replace function public.set_progress_photo_date(p_photo_id uuid, p_taken_on date)
returns void language plpgsql security definer set search_path = '' as $$
declare v_patient uuid;
begin
  select patient_id into v_patient from public.progress_photos where id = p_photo_id;
  perform private.assert_photo_write(v_patient);
  if p_taken_on is null or p_taken_on > (now() at time zone 'America/Sao_Paulo')::date or p_taken_on < date '2000-01-01' then
    raise exception 'invalid photo date' using errcode = '22023', hint = 'PHOTO_INVALID_DATE';
  end if;
  -- mesmo dia: não mexe (a hora original fica)
  update public.progress_photos set taken_at = (p_taken_on + time '12:00') at time zone 'America/Sao_Paulo'
   where id = p_photo_id and (taken_at is null or (taken_at at time zone 'America/Sao_Paulo')::date <> p_taken_on);
end $$;

create or replace function public.replace_progress_photo_file(p_photo_id uuid, p_storage_path text)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.progress_photos;
begin
  select * into v from public.progress_photos where id = p_photo_id for update;
  perform private.assert_photo_write(v.patient_id);
  if p_storage_path is null or private.storage_object_patient(p_storage_path) is distinct from v.patient_id then
    raise exception 'storage path must start with the patient id' using errcode = '22023', hint = 'PHOTO_INVALID_PATH';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'progress-photos' and o.name = p_storage_path) then
    raise exception 'file not uploaded' using errcode = '22023', hint = 'PHOTO_FILE_MISSING';
  end if;
  if exists (select 1 from public.progress_photos x where x.patient_id = v.patient_id
              and (x.storage_path = p_storage_path or x.previous_paths @> jsonb_build_array(jsonb_build_object('path', p_storage_path))))
     or exists (select 1 from public.progress_photos_trash t where t.patient_id = v.patient_id and t.data->>'storage_path' = p_storage_path) then
    raise exception 'photo already registered' using errcode = '23505', hint = 'PHOTO_ALREADY_REGISTERED';
  end if;
  -- data e posição ficam; o enquadramento era do arquivo antigo
  update public.progress_photos
     set previous_paths = previous_paths || jsonb_build_object('path', v.storage_path, 'url', v.photo_url, 'replaced_at', now(), 'replaced_by', private.current_profile_id()),
         storage_path = p_storage_path, photo_url = null, crop_x = null, crop_y = null, crop_zoom = null
   where id = p_photo_id;
end $$;

create or replace function public.delete_progress_photo(p_photo_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.progress_photos;
begin
  select * into v from public.progress_photos where id = p_photo_id for update;
  perform private.assert_photo_write(v.patient_id);
  insert into public.progress_photos_trash (id, patient_id, data, deleted_by) values (v.id, v.patient_id, to_jsonb(v), private.current_profile_id());
  delete from public.progress_photos where id = v.id;
end $$;

create or replace function public.restore_progress_photo(p_photo_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.progress_photos_trash;
begin
  select * into t from public.progress_photos_trash where id = p_photo_id for update;
  perform private.assert_photo_write(t.patient_id);
  if exists (select 1 from public.progress_photos x where x.storage_path = t.data->>'storage_path') then
    raise exception 'photo already registered' using errcode = '23505', hint = 'PHOTO_ALREADY_REGISTERED';
  end if;
  insert into public.progress_photos select (jsonb_populate_record(null::public.progress_photos, t.data)).*;
  delete from public.progress_photos_trash where id = t.id;
end $$;

revoke all on function public.set_progress_photo_crop(uuid, numeric, numeric, numeric), public.set_progress_photo_date(uuid, date),
  public.replace_progress_photo_file(uuid, text), public.delete_progress_photo(uuid), public.restore_progress_photo(uuid) from public, anon;
grant execute on function public.set_progress_photo_crop(uuid, numeric, numeric, numeric), public.set_progress_photo_date(uuid, date),
  public.replace_progress_photo_file(uuid, text), public.delete_progress_photo(uuid), public.restore_progress_photo(uuid) to authenticated;

-- LGPD: a exclusão da conta também apaga a lixeira de fotos e devolve os arquivos apagados/substituídos para remoção
create or replace function public.execute_account_deletion(p_request uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.account_deletion_requests; v_prof uuid; v_auth uuid; v_files jsonb; v_old_email text;
begin
  select * into r from public.account_deletion_requests where id = p_request for update;
  if r.id is null or not private.is_clinic_admin(r.clinic_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if r.status <> 'open' then raise exception 'request not open' using errcode = '22023'; end if;
  select pa.profile_id into v_prof from public.patients pa where pa.id = r.patient_id;
  select auth_user_id into v_auth from public.profiles where id = v_prof;

  with photos as (
    select storage_path, previous_paths from public.progress_photos where patient_id = r.patient_id
    union all
    select t.data->>'storage_path', coalesce(t.data->'previous_paths', '[]'::jsonb) from public.progress_photos_trash t where t.patient_id = r.patient_id),
  f as (
    select 'progress-photos' b, storage_path pth from photos where storage_path is not null
    union select 'progress-photos', e->>'path' from photos, jsonb_array_elements(previous_paths) e
           where private.storage_object_patient(e->>'path') = r.patient_id   -- só arquivos da própria pasta
    union all select 'patient-documents', file_path from public.patient_documents where patient_id = r.patient_id
    union all select 'profile-avatars', avatar_path from public.profiles where id = v_prof and avatar_path is not null)
  select coalesce(jsonb_agg(jsonb_build_object('bucket', b, 'path', pth)), '[]'::jsonb) into v_files from f;

  delete from public.progress_photos where patient_id = r.patient_id;
  delete from public.progress_photos_trash where patient_id = r.patient_id;
  delete from public.patient_documents where patient_id = r.patient_id;
  delete from public.media_pieces where patient_id = r.patient_id;
  delete from public.media_consents where patient_id = r.patient_id;
  delete from public.weekly_team_notes where patient_id = r.patient_id;

  update public.patients set birth_date = null, sex = null, goal = null where id = r.patient_id;
  update public.profiles set full_name = 'Paciente removido', email = null, avatar_url = null, avatar_path = null, status = 'inactive' where id = v_prof;
  if v_auth is not null then
    update auth.users set banned_until = 'infinity', email = 'removido+' || id::text || '@invalid.local', phone = null,
           raw_user_meta_data = '{}'::jsonb where id = v_auth;
  end if;
  update public.account_deletion_requests set status = 'done', resolved_at = now(), resolved_by = private.current_profile_id(), pending_files = v_files where id = r.id;
  return v_files;
end $$;

-- ═════════════════════════════════ C02 · plano alimentar com histórico
alter table public.nutrition_plans
  add column if not exists saved_by uuid references public.profiles(id) on delete set null,
  add column if not exists saved_by_name text;

create table if not exists public.nutrition_plan_versions (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete cascade,
  plan_id uuid not null,                       -- sem FK: a cópia sobrevive ao plano
  version int not null,
  title text not null,
  saved_at timestamptz not null,               -- quando esta versão tinha sido gravada
  saved_by uuid references public.profiles(id) on delete set null,
  saved_by_name text,
  replaced_at timestamptz not null default now(),
  snapshot jsonb not null,                     -- {plan, meals:[{..., option_items, marks, food_entry_ids}]}
  unique (patient_id, version)
);
alter table public.nutrition_plan_versions enable row level security;
revoke all on public.nutrition_plan_versions from public, anon, authenticated;
grant select on public.nutrition_plan_versions to authenticated;
drop policy if exists nutrition_plan_versions_select on public.nutrition_plan_versions;
create policy nutrition_plan_versions_select on public.nutrition_plan_versions for select to authenticated
  using (private.can_access_patient_internal(patient_id));      -- a mesma leitura de nutrition_plans

-- cópia completa do plano como está agora (marcações só entram quando saem do plano vivo)
create or replace function private.nutrition_snapshot(p_plan uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('plan', to_jsonb(np), 'meals', coalesce((
    select jsonb_agg(to_jsonb(m) || jsonb_build_object(
             'option_items', coalesce((select jsonb_agg(to_jsonb(i) order by i.option_index, i.position, i.id) from public.meal_option_items i where i.meal_id = m.id), '[]'::jsonb),
             'marks', '[]'::jsonb, 'food_entry_ids', '[]'::jsonb) order by m.order_index, m.id)
      from public.meals m where m.nutrition_plan_id = np.id), '[]'::jsonb))
    from public.nutrition_plans np where np.id = p_plan
$$;
revoke all on function private.nutrition_snapshot(uuid) from public, anon, authenticated;

create or replace function private.save_nutrition_version(p_plan uuid, p_snapshot jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare np public.nutrition_plans; v_by uuid; v_name text; v_id uuid;
begin
  select * into np from public.nutrition_plans where id = p_plan;
  v_by := np.saved_by; v_name := np.saved_by_name;
  if v_by is null then
    select pr.profile_id, p.full_name into v_by, v_name
      from public.professionals pr join public.profiles p on p.id = pr.profile_id where pr.id = np.professional_id;
  end if;
  insert into public.nutrition_plan_versions (patient_id, plan_id, version, title, saved_at, saved_by, saved_by_name, snapshot)
  values (np.patient_id, np.id, 1 + coalesce((select max(version) from public.nutrition_plan_versions where patient_id = np.patient_id), 0),
          np.title, np.created_at, v_by, v_name, p_snapshot)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function private.save_nutrition_version(uuid, jsonb) from public, anon, authenticated;

drop function if exists public.save_nutrition_plan(uuid, text, jsonb);
create or replace function public.save_nutrition_plan(p_patient_id uuid, p_title text, p_meals jsonb default '[]'::jsonb, p_expected_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_plan public.nutrition_plans; v_old public.meals; v_plan_id uuid; v_prof uuid; v_me uuid; v_me_name text;
  m jsonb; i int; n int; v_opts jsonb; v_meal_id uuid; v_match uuid[]; v_used uuid[] := '{}'; v_removed uuid[];
  v_snap jsonb; v_other record; v_src int[]; v_has_src boolean; v_code text; v_dish text; v_n_opts int;
  v_grp jsonb; v_item jsonb; v_pos int; v_lost jsonb; v_want uuid; v_old_meta jsonb;
begin
  if not private.can_write_discipline(p_patient_id, array['nutricionista']) then raise exception 'forbidden: requires nutricionista discipline' using errcode = '42501'; end if;
  if btrim(coalesce(p_title,'')) = '' then raise exception 'title required' using errcode = '22023'; end if;
  p_meals := coalesce(p_meals, '[]'::jsonb);
  n := jsonb_array_length(p_meals);
  perform pg_advisory_xact_lock(hashtextextended('nutrition_plan:' || p_patient_id::text, 0));   -- uma gravação por vez por paciente
  v_me := private.current_profile_id();
  select full_name into v_me_name from public.profiles where id = v_me;
  select pr.id into v_prof from public.professionals pr where pr.profile_id = v_me and pr.clinic_id = (select clinic_id from public.patients where id = p_patient_id) limit 1;
  select * into v_plan from public.nutrition_plans where patient_id = p_patient_id order by created_at desc limit 1 for update;
  if p_expected_at is not null and v_plan.created_at is distinct from p_expected_at then
    raise exception 'plan changed by someone else' using errcode = '55000', hint = 'PLAN_CHANGED';
  end if;

  -- planos antigos sobrando (nunca pela tela): viram versão, com as marcações, e saem
  for v_other in select id from public.nutrition_plans where patient_id = p_patient_id and id is distinct from v_plan.id order by created_at loop
    v_snap := private.nutrition_snapshot(v_other.id);
    v_snap := jsonb_set(v_snap, '{meals}', coalesce((select jsonb_agg(e || jsonb_build_object(
          'marks', coalesce((select jsonb_agg(to_jsonb(l)) from public.meal_logs l where l.meal_id = (e->>'id')::uuid), '[]'::jsonb),
          'food_entry_ids', coalesce((select jsonb_agg(f.id) from public.food_entries f where f.meal_id = (e->>'id')::uuid), '[]'::jsonb)) order by o)
        from jsonb_array_elements(v_snap->'meals') with ordinality t(e, o)), '[]'::jsonb));
    perform private.save_nutrition_version(v_other.id, v_snap);
    delete from public.nutrition_plans where id = v_other.id;
  end loop;

  v_match := array_fill(null::uuid, array[greatest(n, 1)]);
  if v_plan.id is not null then
    v_snap := private.nutrition_snapshot(v_plan.id);
    -- casa as refeições: 1º pelo id (editor novo), depois pelo nome na ordem (importação e editor antigo)
    for i in 1..n loop
      v_want := nullif(p_meals->(i-1)->>'id', '')::uuid;
      if v_want is not null and not (v_want = any (v_used)) and exists (select 1 from public.meals where id = v_want and nutrition_plan_id = v_plan.id) then
        v_match[i] := v_want; v_used := v_used || v_want;
      end if;
    end loop;
    for i in 1..n loop
      continue when v_match[i] is not null;
      select id into v_want from public.meals ml where ml.nutrition_plan_id = v_plan.id and not (ml.id = any (v_used))
         and lower(btrim(coalesce(ml.name, ''))) = lower(btrim(coalesce(p_meals->(i-1)->>'name', '')))
       order by ml.order_index, ml.id limit 1;
      if v_want is not null then v_match[i] := v_want; v_used := v_used || v_want; end if;
    end loop;
    select coalesce(array_agg(id), '{}') into v_removed from public.meals where nutrition_plan_id = v_plan.id and not (id = any (v_used));
    -- refeição removida: as marcações do paciente vão para dentro da versão antes de sair
    v_snap := jsonb_set(v_snap, '{meals}', coalesce((select jsonb_agg(case when (e->>'id')::uuid = any (v_removed) then e || jsonb_build_object(
          'marks', coalesce((select jsonb_agg(to_jsonb(l)) from public.meal_logs l where l.meal_id = (e->>'id')::uuid), '[]'::jsonb),
          'food_entry_ids', coalesce((select jsonb_agg(f.id) from public.food_entries f where f.meal_id = (e->>'id')::uuid), '[]'::jsonb)) else e end order by o)
        from jsonb_array_elements(v_snap->'meals') with ordinality t(e, o)), '[]'::jsonb));
    v_old_meta := v_snap;
    perform private.save_nutrition_version(v_plan.id, v_snap);
    delete from public.meals where id = any (v_removed);
    v_plan_id := v_plan.id;
    update public.nutrition_plans set title = btrim(p_title), professional_id = coalesce(v_prof, professional_id), status = 'active',
           created_at = clock_timestamp(), saved_by = v_me, saved_by_name = v_me_name
     where id = v_plan_id;
  else
    insert into public.nutrition_plans (patient_id, professional_id, title, status, created_at, saved_by, saved_by_name)
    values (p_patient_id, v_prof, btrim(p_title), 'active', clock_timestamp(), v_me, v_me_name) returning id into v_plan_id;
  end if;

  for i in 1..n loop
    m := p_meals->(i-1);
    v_old := null;
    if v_match[i] is not null then select * into v_old from public.meals where id = v_match[i]; end if;
    -- option_sources[k] = de qual opção antiga veio a opção k (o editor manda; sem isso, vale a posição)
    v_has_src := v_old.id is not null and coalesce(jsonb_typeof(m->'option_sources'), '') = 'array';
    v_src := case when v_has_src then array(select case when jsonb_typeof(x) = 'number' then (x #>> '{}')::int end
                                               from jsonb_array_elements(m->'option_sources') with ordinality t(x, o) order by o)
                  else array[1,2,3,4,5,6] end;
    select coalesce(jsonb_agg(
             jsonb_build_object('items', o.items, 'calories', o.cal)
             || case when o.code is not null then jsonb_build_object('code', o.code) else '{}'::jsonb end
             || case when o.nm is not null then jsonb_build_object('name', o.nm) else '{}'::jsonb end
             order by o.ord), '[]'::jsonb) into v_opts
    from (
      select ord,
             (select coalesce(jsonb_agg(btrim(x)) filter (where btrim(x) <> ''), '[]'::jsonb) from jsonb_array_elements_text(coalesce(op->'items','[]'::jsonb)) x) as items,
             round((op->>'calories')::numeric)::int as cal,
             nullif(btrim(case when op ? 'code' then op->>'code' when v_src[(ord + 1)::int] = 1 then v_old.code else v_old.options->(v_src[(ord + 1)::int] - 2)->>'code' end), '') as code,
             nullif(btrim(case when op ? 'name' then op->>'name' when v_src[(ord + 1)::int] = 1 then v_old.dish else v_old.options->(v_src[(ord + 1)::int] - 2)->>'name' end), '') as nm
      from jsonb_array_elements(case when jsonb_typeof(m->'options') = 'array' then m->'options' else '[]'::jsonb end) with ordinality as t(op, ord)
    ) o
    where jsonb_array_length(o.items) > 0;
    v_code := left(nullif(btrim(case when m ? 'code' then m->>'code' else v_old.code end), ''), 12);
    v_dish := left(nullif(btrim(case when m ? 'dish' then m->>'dish' else v_old.dish end), ''), 120);

    if v_old.id is not null then
      v_meal_id := v_old.id;
      update public.meals set time = m->>'time', name = m->>'name',
             items = coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(m->'items','[]'::jsonb)) x), '{}'),
             calories = round((m->>'calories')::numeric)::int, order_index = i, options = v_opts, code = v_code, dish = v_dish
       where id = v_meal_id;
    else
      -- id só é reaproveitado quando vem de uma versão deste paciente (Restaurar)
      v_want := nullif(m->>'id', '')::uuid;
      if v_want is null or exists (select 1 from public.meals where id = v_want)
         or not exists (select 1 from public.nutrition_plan_versions v where v.patient_id = p_patient_id
                          and v.snapshot->'meals' @> jsonb_build_array(jsonb_build_object('id', v_want))) then
        v_want := gen_random_uuid();
      end if;
      insert into public.meals (id, nutrition_plan_id, time, name, items, calories, order_index, options, code, dish)
      values (v_want, v_plan_id, m->>'time', m->>'name', coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(m->'items','[]'::jsonb)) x), '{}'),
              round((m->>'calories')::numeric)::int, i, v_opts, v_code, v_dish)
      returning id into v_meal_id;
    end if;
    v_n_opts := 1 + jsonb_array_length(v_opts);

    if jsonb_typeof(m->'option_items') = 'array' and jsonb_array_length(m->'option_items') > 0 then
      -- itens estruturados novos (importação) valem no lugar dos anteriores
      delete from public.meal_option_items where meal_id = v_meal_id;
      for v_grp in select value from jsonb_array_elements(m->'option_items') loop
        continue when coalesce((v_grp->>'option_index')::int, 0) not between 1 and v_n_opts or coalesce(jsonb_typeof(v_grp->'items'), '') <> 'array';
        v_pos := 0;
        for v_item in select value from jsonb_array_elements(v_grp->'items') limit 30 loop
          continue when btrim(coalesce(v_item->>'name', '')) = '';
          v_pos := v_pos + 1;
          insert into public.meal_option_items (meal_id, option_index, position, name, quantity, unit, grams_per_unit, kcal_100g, protein_100g, carb_100g, fat_100g, optional, source)
          values (v_meal_id, (v_grp->>'option_index')::smallint, v_pos, left(btrim(v_item->>'name'), 120),
                  case when nullif(v_item->>'quantity', '')::numeric > 0 then (v_item->>'quantity')::numeric end, left(nullif(btrim(coalesce(v_item->>'unit', '')), ''), 30),
                  case when nullif(v_item->>'grams_per_unit', '')::numeric > 0 then (v_item->>'grams_per_unit')::numeric end,
                  nullif(v_item->>'kcal_100g', '')::numeric, nullif(v_item->>'protein_100g', '')::numeric, nullif(v_item->>'carb_100g', '')::numeric, nullif(v_item->>'fat_100g', '')::numeric,
                  coalesce((v_item->>'optional')::boolean, false), left(nullif(btrim(coalesce(v_item->>'source', '')), ''), 80));
        end loop;
      end loop;
    elsif v_old.id is not null then
      -- os itens (e as marcações) acompanham a opção de onde vieram
      delete from public.meal_option_items where meal_id = v_meal_id
         and not coalesce(option_index::int = any (v_src[1:v_n_opts]), false);
      update public.meal_option_items set option_index = array_position(v_src[1:v_n_opts], option_index::int) where meal_id = v_meal_id;
      if v_has_src then
        select coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb) into v_lost from public.meal_logs l
         where l.meal_id = v_meal_id and not coalesce(coalesce(l.option_index, 1)::int = any (v_src[1:v_n_opts]), false);
        if jsonb_array_length(v_lost) > 0 then      -- opção removida: a marcação fica guardada na versão
          update public.nutrition_plan_versions v set snapshot = jsonb_set(v.snapshot, '{meals}', (
                   select jsonb_agg(case when e->>'id' = v_meal_id::text then e || jsonb_build_object('marks', v_lost) else e end order by o)
                     from jsonb_array_elements(v.snapshot->'meals') with ordinality t(e, o)))
           where v.patient_id = p_patient_id and v.version = (select max(version) from public.nutrition_plan_versions where patient_id = p_patient_id);
          delete from public.meal_logs l where l.meal_id = v_meal_id and not coalesce(coalesce(l.option_index, 1)::int = any (v_src[1:v_n_opts]), false);
        end if;
        update public.meal_logs set option_index = nullif(array_position(v_src[1:v_n_opts], coalesce(option_index, 1)::int), 1) where meal_id = v_meal_id;
      end if;
    end if;
  end loop;
  return v_plan_id;
end $$;
revoke all on function public.save_nutrition_plan(uuid, text, jsonb, timestamptz) from public, anon;
grant execute on function public.save_nutrition_plan(uuid, text, jsonb, timestamptz) to authenticated;

-- Restaurar = gravar o conteúdo da versão como uma versão NOVA (a atual também fica no histórico)
create or replace function public.restore_nutrition_plan_version(p_version_id uuid, p_expected_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v public.nutrition_plan_versions; v_plan uuid; v_meals jsonb; v_live uuid[]; e jsonb; o bigint; v_meal uuid; v_old uuid; v_n int;
begin
  select * into v from public.nutrition_plan_versions where id = p_version_id;
  if v.id is null or not private.can_write_discipline(v.patient_id, array['nutricionista']) then
    raise exception 'forbidden: requires nutricionista discipline' using errcode = '42501';
  end if;
  select coalesce(array_agg(ml.id), '{}') into v_live from public.meals ml join public.nutrition_plans np on np.id = ml.nutrition_plan_id where np.patient_id = v.patient_id;
  select coalesce(jsonb_agg(jsonb_build_object('id', t.e->>'id', 'time', t.e->>'time', 'name', t.e->>'name',
           'items', case when jsonb_typeof(t.e->'items') = 'array' then t.e->'items' else '[]'::jsonb end,
           'calories', t.e->'calories', 'code', coalesce(t.e->>'code', ''), 'dish', coalesce(t.e->>'dish', ''),
           'options', coalesce((select jsonb_agg(jsonb_build_object('code', '', 'name', '') || x order by k) from jsonb_array_elements(t.e->'options') with ordinality q(x, k)), '[]'::jsonb))
         order by t.o), '[]'::jsonb) into v_meals
    from jsonb_array_elements(v.snapshot->'meals') with ordinality t(e, o);
  v_plan := public.save_nutrition_plan(v.patient_id, v.title, v_meals, p_expected_at);
  update public.nutrition_plans set target_kcal = (v.snapshot->'plan'->>'target_kcal')::numeric, target_protein_g = (v.snapshot->'plan'->>'target_protein_g')::numeric,
         target_carb_g = (v.snapshot->'plan'->>'target_carb_g')::numeric, target_fat_g = (v.snapshot->'plan'->>'target_fat_g')::numeric,
         prep_margin_kcal = (v.snapshot->'plan'->>'prep_margin_kcal')::numeric
   where id = v_plan;

  for e, o in select t.e, t.o from jsonb_array_elements(v.snapshot->'meals') with ordinality t(e, o) loop
    select id into v_meal from public.meals where nutrition_plan_id = v_plan and order_index = o;
    v_old := (e->>'id')::uuid;
    delete from public.meal_option_items where meal_id = v_meal;
    insert into public.meal_option_items
      select (jsonb_populate_record(null::public.meal_option_items, x || jsonb_build_object('meal_id', v_meal, 'id', gen_random_uuid()))).*
        from jsonb_array_elements(e->'option_items') x;
    -- devolve as marcações que tinham sido guardadas quando a refeição (ou opção) saiu
    insert into public.meal_logs
      select (jsonb_populate_record(null::public.meal_logs, l || jsonb_build_object('meal_id', v_meal))).*
        from public.nutrition_plan_versions h, jsonb_array_elements(h.snapshot->'meals') he, jsonb_array_elements(he->'marks') l
       where h.patient_id = v.patient_id and he->>'id' = v_old::text
         and coalesce((l->>'option_index')::int, 1) <= 1 + (select jsonb_array_length(options) from public.meals where id = v_meal)
      on conflict do nothing;
    if not (v_old = any (v_live)) then
      update public.food_entries set meal_id = v_meal where meal_id is null and patient_id = v.patient_id
         and id in (select f::uuid from public.nutrition_plan_versions h, jsonb_array_elements(h.snapshot->'meals') he, jsonb_array_elements_text(he->'food_entry_ids') f
                     where h.patient_id = v.patient_id and he->>'id' = v_old::text);
    end if;
    -- já devolvidas: saem da cópia, para uma restauração futura não ressuscitar marcação que o paciente desfez
    v_n := 1 + (select jsonb_array_length(options) from public.meals where id = v_meal);
    update public.nutrition_plan_versions h set snapshot = jsonb_set(h.snapshot, '{meals}', (
             select jsonb_agg(case when x->>'id' = v_old::text then x || jsonb_build_object('food_entry_ids', '[]'::jsonb, 'marks',
                      coalesce((select jsonb_agg(l) from jsonb_array_elements(x->'marks') l where coalesce((l->>'option_index')::int, 1) > v_n), '[]'::jsonb)) else x end order by k)
               from jsonb_array_elements(h.snapshot->'meals') with ordinality q(x, k)))
     where h.patient_id = v.patient_id and exists (select 1 from jsonb_array_elements(h.snapshot->'meals') x
            where x->>'id' = v_old::text and (x->'marks' <> '[]'::jsonb or x->'food_entry_ids' <> '[]'::jsonb));
  end loop;
  return v_plan;
end $$;
revoke all on function public.restore_nutrition_plan_version(uuid, timestamptz) from public, anon;
grant execute on function public.restore_nutrition_plan_version(uuid, timestamptz) to authenticated;

-- "Excluir cadastro sem uso": paciente com foto na lixeira TEM documento (senão o cadastro sairia e os arquivos ficariam órfãos).
do $do$
declare
  v_fn regprocedure := to_regprocedure('private.patient_deletion_assessment(uuid)');
  v_old text := 'or exists (select 1 from public.progress_photos x where x.patient_id = p_patient_id)';
  v_def text;
begin
  if v_fn is null then raise exception 'private.patient_deletion_assessment não existe'; end if;
  v_def := pg_get_functiondef(v_fn);
  if position('progress_photos_trash' in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception 'patient_deletion_assessment mudou: rever a checagem de fotos'; end if;
  execute replace(v_def, v_old, v_old || E'\n    or exists (select 1 from public.progress_photos_trash x where x.patient_id = p_patient_id)');
end $do$;

insert into public.schema_migration_log (version, filename, description, session)
select '20261222150000', '20261222150000_c3428_e1_fotos_plano.sql',
  'Quadro #3428 E1: enquadramento, troca de arquivo, data e lixeira das fotos de evolução; plano alimentar com versões, marcações preservadas e Restaurar.', 'C3428'
 where not exists (select 1 from public.schema_migration_log where version = '20261222150000');
