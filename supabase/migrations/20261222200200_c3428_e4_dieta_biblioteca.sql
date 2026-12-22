-- Quadro #3428 (C07): "Meus alimentos" (sobre food_catalog source='rotulo') e dietas modelo do profissional. Aditiva e idempotente.
-- Escrita só por RPC (security definer, com checagem). O cadastro pelo rótulo que está no ar segue funcionando.
-- Reversão: drop function public.save_my_food(uuid, jsonb), public.remove_my_food(uuid), public.save_nutrition_template(text, text, jsonb),
--   public.delete_nutrition_template(uuid), private.my_clinical_clinic(); drop table public.nutrition_plan_templates;
--   delete from public.schema_migration_log where version = '20261222200200';

create table if not exists public.nutrition_plan_templates (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  owner_profile_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  meals jsonb not null check (jsonb_typeof(meals) = 'array' and octet_length(meals::text) <= 200000),
  updated_at timestamptz not null default now()
);
create unique index if not exists nutrition_plan_templates_name_uidx on public.nutrition_plan_templates (owner_profile_id, clinic_id, lower(btrim(name)));
alter table public.nutrition_plan_templates enable row level security;
revoke all on public.nutrition_plan_templates from public, anon, authenticated;
grant select on public.nutrition_plan_templates to authenticated;
drop policy if exists nutrition_plan_templates_select on public.nutrition_plan_templates;
create policy nutrition_plan_templates_select on public.nutrition_plan_templates for select to authenticated
  using (owner_profile_id = private.current_profile_id() and private.library_clinical_staff(clinic_id));

-- clínica em que quem chama é equipe clínica (a mesma regra da base de alimentos)
create or replace function private.my_clinical_clinic() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v uuid;
begin
  select pr.clinic_id into v from public.professionals pr
   where pr.profile_id = private.current_profile_id() and pr.clinic_id is not null and private.library_clinical_staff(pr.clinic_id)
   order by pr.clinic_id limit 1;
  if v is null then raise exception 'forbidden: clinical staff only' using errcode = '42501', hint = 'NOT_ALLOWED'; end if;
  return v;
end $$;
revoke all on function private.my_clinical_clinic() from public, anon, authenticated;

create or replace function public.save_my_food(p_id uuid, p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid := private.my_clinical_clinic(); v_id uuid; v_name text; v_measure text; v_grams numeric; v_house text;
begin
  v_name := btrim(coalesce(p_data->>'name', ''));
  v_measure := nullif(btrim(coalesce(p_data->>'measure', '')), '');
  v_grams := nullif(p_data->>'measure_grams', '')::numeric;
  if char_length(v_name) not between 1 and 120 or nullif(p_data->>'kcal', '') is null or nullif(p_data->>'protein', '') is null
     or nullif(p_data->>'carb', '') is null or nullif(p_data->>'fat', '') is null then
    raise exception 'name and values are required' using errcode = '22023', hint = 'FOOD_INVALID'; end if;
  if (v_measure is null) <> (v_grams is null) or v_grams <= 0 then
    raise exception 'measure needs name and weight' using errcode = '22023', hint = 'MEASURE_INVALID'; end if;
  if v_measure is not null then v_house := left(format('1 %s (%s g)', v_measure, trim_scale(v_grams)), 120); end if;
  if p_id is null then
    insert into public.food_catalog (clinic_id, source, name, household_default, grams_per_unit, kcal_100, protein_100, carb_100, fat_100, fiber_100)
    values (v_clinic, 'rotulo', v_name, v_house, v_grams, (p_data->>'kcal')::numeric, (p_data->>'protein')::numeric, (p_data->>'carb')::numeric,
            (p_data->>'fat')::numeric, nullif(p_data->>'fiber', '')::numeric)
    returning id into v_id;
  else
    update public.food_catalog set name = v_name, household_default = v_house, grams_per_unit = v_grams, kcal_100 = (p_data->>'kcal')::numeric,
           protein_100 = (p_data->>'protein')::numeric, carb_100 = (p_data->>'carb')::numeric, fat_100 = (p_data->>'fat')::numeric,
           fiber_100 = nullif(p_data->>'fiber', '')::numeric, active = true
     where id = p_id and source = 'rotulo' and private.library_clinical_staff(clinic_id)
    returning id into v_id;
    if v_id is null then raise exception 'food not found' using errcode = '42501', hint = 'NOT_ALLOWED'; end if;
  end if;
  return v_id;
end $$;

-- "excluir" = deixar de usar (planos já salvos guardam os próprios valores)
create or replace function public.remove_my_food(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.food_catalog set active = false where id = p_id and source = 'rotulo' and private.library_clinical_staff(clinic_id);
  if not found then raise exception 'food not found' using errcode = '42501', hint = 'NOT_ALLOWED'; end if;
end $$;

-- modelo = só a dieta: nada de id, paciente ou observação do plano
create or replace function public.save_nutrition_template(p_name text, p_title text, p_meals jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid := private.my_clinical_clinic(); v_me uuid := private.current_profile_id(); v_meals jsonb; v_id uuid;
begin
  if btrim(coalesce(p_name, '')) = '' or coalesce(jsonb_typeof(p_meals), '') <> 'array' or jsonb_array_length(p_meals) not between 1 and 20 then
    raise exception 'template needs a name and meals' using errcode = '22023', hint = 'TEMPLATE_INVALID'; end if;
  select jsonb_agg(jsonb_build_object('time', m->'time', 'name', m->'name', 'items', m->'items', 'calories', m->'calories', 'options', m->'options',
           'notes', m->'notes', 'kind', m->'kind') order by o) into v_meals
    from jsonb_array_elements(p_meals) with ordinality t(m, o);
  insert into public.nutrition_plan_templates (clinic_id, owner_profile_id, name, title, meals)
  values (v_clinic, v_me, left(btrim(p_name), 80), left(coalesce(nullif(btrim(p_title), ''), btrim(p_name)), 120), v_meals)
  on conflict (owner_profile_id, clinic_id, lower(btrim(name))) do update set title = excluded.title, meals = excluded.meals, updated_at = now()
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.delete_nutrition_template(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.nutrition_plan_templates where id = p_id and owner_profile_id = private.current_profile_id() and private.library_clinical_staff(clinic_id);
  if not found then raise exception 'template not found' using errcode = '42501', hint = 'NOT_ALLOWED'; end if;
end $$;

revoke all on function public.save_my_food(uuid, jsonb), public.remove_my_food(uuid), public.save_nutrition_template(text, text, jsonb), public.delete_nutrition_template(uuid) from public, anon;
grant execute on function public.save_my_food(uuid, jsonb), public.remove_my_food(uuid), public.save_nutrition_template(text, text, jsonb), public.delete_nutrition_template(uuid) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
select '20261222200200', '20261222200200_c3428_e4_dieta_biblioteca.sql', 'Quadro #3428 C07: Meus alimentos e dietas modelo do profissional.', 'C3428'
 where not exists (select 1 from public.schema_migration_log where version = '20261222200200');
