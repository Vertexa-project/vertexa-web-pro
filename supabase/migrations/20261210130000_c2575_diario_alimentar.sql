-- =====================================================================================
-- VERTEXA — Quadro #2575: "Registrar o que comi" + Diário alimentar.
-- ADITIVA e idempotente (pode rodar 2x). NÃO altera meal_logs nem as tabelas do plano.
--
-- O que já existia e é REAPROVEITADO (nada duplicado):
--   · meal_logs (20260701120000 + option_index da 20261030090000): marca "comi a refeição do plano" (e a opção usada).
--   · meal_option_items / nutrition_plans.target_* (20261204130000): valores por 100 g e a meta do dia da nutricionista.
-- O que é NOVO:
--   · food_entries   — registro livre do paciente (texto e/ou foto → itens com kcal, proteína, carboidrato e gordura), editável.
--   · food_estimate_usage — contador por paciente/dia da estimativa por IA (limite de custo); só a função de servidor escreve.
--   · bucket privado food-photos ({patient_id}/arquivo) com RLS: o paciente sobe/apaga na própria pasta; equipe clínica lê.
--   · public.my_food_diary / public.patient_food_diary — o diário por dia: plano seguido (meal_logs) + registros livres vs meta.
-- Quem lê: o próprio paciente e a equipe CLÍNICA da clínica dele (private.library_clinical_staff: Recepção/Financeiro/Estoquista NÃO — regra E9).
-- Quem grava: só o próprio paciente (food_entries). A equipe só lê.
--
-- Rollback:
--   drop function if exists public.my_food_diary(date, date), public.patient_food_diary(uuid, date, date), private.food_diary(uuid, date, date),
--     public.food_estimate_take(uuid, int), private.can_read_food_diary(uuid), private.food_entries_touch();
--   drop policy if exists storage_food_photos_select on storage.objects; drop policy if exists storage_food_photos_insert_self on storage.objects; drop policy if exists storage_food_photos_delete_self on storage.objects;
--   drop table if exists public.food_estimate_usage, public.food_entries;  delete from storage.buckets where id = 'food-photos';
-- =====================================================================================

-- ─────────── Quem pode ler ───────────
create or replace function private.can_read_food_diary(p_patient uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_patient is not null and (
    private.is_self_patient(p_patient)
    or (private.can_access_patient(p_patient) and private.library_clinical_staff(private.patient_clinic(p_patient))))
$$;
revoke all on function private.can_read_food_diary(uuid) from public, anon;
grant execute on function private.can_read_food_diary(uuid) to authenticated;

-- ─────────── Registro livre ───────────
create table if not exists public.food_entries (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete cascade,
  eaten_on date not null,                                   -- dia LOCAL do paciente (o app envia)
  meal_slot text not null default 'outro' check (meal_slot in ('cafe', 'lanche_manha', 'almoco', 'lanche_tarde', 'jantar', 'ceia', 'outro')),
  eaten_time time,                                          -- horário aproximado, opcional
  note text check (note is null or length(note) <= 1000),   -- o que o paciente escreveu
  photo_path text check (photo_path is null or (length(photo_path) <= 200 and split_part(photo_path, '/', 1) = patient_id::text)),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 30),
  kcal numeric(7,1) not null default 0 check (kcal >= 0 and kcal <= 20000),
  protein_g numeric(6,1) not null default 0 check (protein_g >= 0 and protein_g <= 2000),
  carb_g numeric(6,1) not null default 0 check (carb_g >= 0 and carb_g <= 3000),
  fat_g numeric(6,1) not null default 0 check (fat_g >= 0 and fat_g <= 1000),
  source text not null default 'manual' check (source in ('manual', 'estimativa_exemplo', 'ia')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (note is not null or photo_path is not null or jsonb_array_length(items) > 0)
);
create index if not exists food_entries_patient_day_idx on public.food_entries (patient_id, eaten_on desc);

create or replace function private.food_entries_touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists food_entries_touch on public.food_entries;
create trigger food_entries_touch before update on public.food_entries for each row execute function private.food_entries_touch();

alter table public.food_entries enable row level security;
revoke all on public.food_entries from anon, authenticated;
grant select, insert, update, delete on public.food_entries to authenticated;
drop policy if exists food_entries_select on public.food_entries;
create policy food_entries_select on public.food_entries for select to authenticated using (private.can_read_food_diary(patient_id));
drop policy if exists food_entries_insert_self on public.food_entries;
create policy food_entries_insert_self on public.food_entries for insert to authenticated with check (patient_id = private.current_patient_id());
drop policy if exists food_entries_update_self on public.food_entries;
create policy food_entries_update_self on public.food_entries for update to authenticated using (patient_id = private.current_patient_id()) with check (patient_id = private.current_patient_id());
drop policy if exists food_entries_delete_self on public.food_entries;
create policy food_entries_delete_self on public.food_entries for delete to authenticated using (patient_id = private.current_patient_id());

-- ─────────── Limite diário da estimativa por IA (custo) ───────────
create table if not exists public.food_estimate_usage (
  patient_id uuid not null references public.patients(id) on delete cascade,
  day date not null,
  n int not null default 0,
  primary key (patient_id, day)
);
alter table public.food_estimate_usage enable row level security;
revoke all on public.food_estimate_usage from anon, authenticated;

-- Reserva 1 estimativa do dia (fuso de São Paulo). Atômica: duas chamadas juntas nunca passam do limite. Só a função de servidor chama.
create or replace function public.food_estimate_take(p_patient uuid, p_limit int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_day date := (now() at time zone 'America/Sao_Paulo')::date; v_n int;
begin
  if p_patient is null or p_limit is null or p_limit < 1 then raise exception 'invalid arguments' using errcode = '22023'; end if;
  insert into public.food_estimate_usage as u (patient_id, day, n) values (p_patient, v_day, 1)
    on conflict (patient_id, day) do update set n = u.n + 1 where u.n < p_limit
    returning u.n into v_n;
  if v_n is null then return jsonb_build_object('allowed', false, 'used', p_limit, 'limit', p_limit); end if;
  return jsonb_build_object('allowed', true, 'used', v_n, 'limit', p_limit);
end $$;
revoke all on function public.food_estimate_take(uuid, int) from public, anon, authenticated;
grant execute on function public.food_estimate_take(uuid, int) to service_role;

-- ─────────── Foto do prato: bucket privado ───────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('food-photos', 'food-photos', false, 6291456, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists storage_food_photos_select on storage.objects;
create policy storage_food_photos_select on storage.objects for select to authenticated
  using (bucket_id = 'food-photos' and private.can_read_food_diary(private.storage_object_patient(name)));
drop policy if exists storage_food_photos_insert_self on storage.objects;
create policy storage_food_photos_insert_self on storage.objects for insert to authenticated
  with check (bucket_id = 'food-photos' and private.storage_object_patient(name) = private.current_patient_id());
drop policy if exists storage_food_photos_delete_self on storage.objects;
create policy storage_food_photos_delete_self on storage.objects for delete to authenticated
  using (bucket_id = 'food-photos' and private.storage_object_patient(name) = private.current_patient_id());

-- ─────────── Diário: plano seguido + registros livres, por dia, contra a meta ───────────
-- Plano seguido = refeições marcadas em meal_logs naquele dia, com a opção usada: soma dos itens com valores por 100 g (sem os opcionais);
-- refeição sem valores cadastrados entra pelas calorias declaradas no plano (só kcal) e conta em incomplete_meals. Nunca vira "0" no lugar de dado que falta.
create or replace function private.food_diary(p_patient uuid, p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_plan record; v_days jsonb;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'invalid period' using errcode = '22023', hint = 'PERIOD_INVALID'; end if;
  select np.id, np.title, np.target_kcal, np.target_protein_g, np.target_carb_g, np.target_fat_g into v_plan
    from public.nutrition_plans np where np.patient_id = p_patient order by np.created_at desc limit 1;

  with logs as (
    select ml.consumed_on as d, ml.meal_id, coalesce(ml.option_index, 1)::int as opt, m.name, m.time,
           case when coalesce(ml.option_index, 1) = 1 then m.calories::numeric else nullif(m.options->(ml.option_index - 2)->>'calories', '')::numeric end as declared
      from public.meal_logs ml join public.meals m on m.id = ml.meal_id
     where ml.patient_id = p_patient and ml.consumed_on between p_from and p_to),
  per_meal as (
    select l.*, s.n_ok, s.n_bad, s.kcal, s.protein, s.carb, s.fat
      from logs l left join lateral (
        select count(*) filter (where c.ok)::int as n_ok, count(*) filter (where not c.ok)::int as n_bad,
               sum(c.g * c.kcal_100g / 100) filter (where c.ok) as kcal, sum(c.g * c.protein_100g / 100) filter (where c.ok) as protein,
               sum(c.g * c.carb_100g / 100) filter (where c.ok) as carb, sum(c.g * c.fat_100g / 100) filter (where c.ok) as fat
          from (select i.*, (g.g is not null and i.kcal_100g is not null and i.protein_100g is not null and i.carb_100g is not null and i.fat_100g is not null) as ok, g.g
                  from public.meal_option_items i
                  cross join lateral (select case when lower(btrim(coalesce(i.unit, ''))) in ('g', 'gr', 'grama', 'gramas') then i.quantity
                                                  when lower(btrim(coalesce(i.unit, ''))) in ('kg', 'quilo', 'quilos') then i.quantity * 1000
                                                  else i.quantity * i.grams_per_unit end as g) g
                 where i.meal_id = l.meal_id and i.option_index = l.opt and not i.optional) c) s on true),
  plan_day as (
    select d, count(*)::int as meals_done,
           round(sum(case when n_ok > 0 then kcal else coalesce(declared, 0) end), 1) as kcal,
           round(coalesce(sum(protein) filter (where n_ok > 0), 0), 1) as protein, round(coalesce(sum(carb) filter (where n_ok > 0), 0), 1) as carb, round(coalesce(sum(fat) filter (where n_ok > 0), 0), 1) as fat,
           count(*) filter (where n_ok = 0 or n_bad > 0)::int as incomplete_meals,
           jsonb_agg(jsonb_build_object('meal_id', meal_id, 'name', name, 'time', time, 'option', opt, 'kcal', case when n_ok > 0 then round(kcal, 1) else declared end) order by time, name) as meals
      from per_meal group by d),
  free_day as (
    select e.eaten_on as d, count(*)::int as n, round(sum(e.kcal), 1) as kcal, round(sum(e.protein_g), 1) as protein, round(sum(e.carb_g), 1) as carb, round(sum(e.fat_g), 1) as fat,
           jsonb_agg(jsonb_build_object('id', e.id, 'meal_slot', e.meal_slot, 'eaten_time', e.eaten_time, 'note', e.note, 'photo_path', e.photo_path, 'items', e.items,
             'kcal', e.kcal, 'protein_g', e.protein_g, 'carb_g', e.carb_g, 'fat_g', e.fat_g, 'source', e.source, 'created_at', e.created_at) order by e.eaten_time nulls last, e.created_at) as entries
      from public.food_entries e where e.patient_id = p_patient and e.eaten_on between p_from and p_to group by e.eaten_on),
  days as (select coalesce(p.d, f.d) as d, p, f from plan_day p full join free_day f on f.d = p.d)
  select coalesce(jsonb_agg(jsonb_build_object(
      'day', d,
      'plan', jsonb_build_object('meals_done', coalesce((p).meals_done, 0), 'kcal', coalesce((p).kcal, 0), 'protein_g', coalesce((p).protein, 0), 'carb_g', coalesce((p).carb, 0), 'fat_g', coalesce((p).fat, 0),
                                'incomplete_meals', coalesce((p).incomplete_meals, 0), 'meals', coalesce((p).meals, '[]'::jsonb)),
      'free', jsonb_build_object('count', coalesce((f).n, 0), 'kcal', coalesce((f).kcal, 0), 'protein_g', coalesce((f).protein, 0), 'carb_g', coalesce((f).carb, 0), 'fat_g', coalesce((f).fat, 0)),
      'total', jsonb_build_object('kcal', round(coalesce((p).kcal, 0) + coalesce((f).kcal, 0), 1), 'protein_g', round(coalesce((p).protein, 0) + coalesce((f).protein, 0), 1),
                                  'carb_g', round(coalesce((p).carb, 0) + coalesce((f).carb, 0), 1), 'fat_g', round(coalesce((p).fat, 0) + coalesce((f).fat, 0), 1)),
      'entries', coalesce((f).entries, '[]'::jsonb)) order by d desc), '[]'::jsonb)
    into v_days from days;

  return jsonb_build_object('has_plan', v_plan.id is not null, 'plan_title', v_plan.title,
    'target', case when v_plan.id is null then null else jsonb_build_object('kcal', v_plan.target_kcal, 'protein_g', v_plan.target_protein_g, 'carb_g', v_plan.target_carb_g, 'fat_g', v_plan.target_fat_g) end,
    'from', p_from, 'to', p_to, 'days', v_days,
    'notice', 'Valores estimados: o plano seguido soma as refeições marcadas como feitas; os registros livres vêm de estimativa e podem ser corrigidos pelo paciente.');
end $$;
revoke all on function private.food_diary(uuid, date, date) from public, anon, authenticated;

create or replace function public.my_food_diary(p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_pat uuid := private.current_patient_id();
begin
  if v_pat is null then raise exception 'only patients use this' using errcode = '42501', hint = 'NOT_PATIENT'; end if;
  return private.food_diary(v_pat, p_from, p_to);
end $$;

create or replace function public.patient_food_diary(p_patient uuid, p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_read_food_diary(p_patient) then raise exception 'not allowed to read this patient' using errcode = '42501', hint = 'NOT_ALLOWED'; end if;
  return private.food_diary(p_patient, p_from, p_to);
end $$;
revoke all on function public.my_food_diary(date, date), public.patient_food_diary(uuid, date, date) from public, anon;
grant execute on function public.my_food_diary(date, date), public.patient_food_diary(uuid, date, date) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261210130000', '20261210130000_c2575_diario_alimentar.sql',
  'Quadro #2575: food_entries (registro livre do paciente, RLS: paciente grava o próprio, equipe clínica lê), food_estimate_usage + food_estimate_take (limite diário da IA), bucket privado food-photos, my_food_diary / patient_food_diary (plano seguido por meal_logs + registros livres vs meta). Aditiva.',
  'C2575')
on conflict (version) do nothing;
