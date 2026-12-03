-- Stub MÍNIMO para a prova SQL da Entrega 1 das Expedições (Quadro #2280) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem depois de fin_local_stub.sql (roles, auth.uid(), profiles, clinics, patients, current_profile_id). Aqui: o que a regra da sequência e as RPCs leem.
create function private.brt_date(p_ts timestamptz) returns date language sql immutable set search_path = '' as $$ select (p_ts at time zone 'America/Sao_Paulo')::date $$;
create function private.current_patient_id() returns uuid language sql stable security definer set search_path = '' as $$
  select pt.id from public.patients pt where pt.profile_id = private.current_profile_id() limit 1 $$;

create table public.activity_event_types (type text primary key, counts_as_adherence boolean not null, counts_as_interaction boolean not null, note text);
insert into public.activity_event_types values ('meal_logged', true, true, null), ('workout_checked', true, true, null), ('help_requested', false, true, null);
create table public.activity_events (id uuid primary key default gen_random_uuid(), patient_id uuid references public.patients(id) on delete cascade,
  type text not null references public.activity_event_types(type), payload jsonb, created_at timestamptz default now());
create table public.nutrition_plans (id uuid primary key default gen_random_uuid(), patient_id uuid references public.patients(id) on delete cascade, title text not null default 'Plano', status text default 'active', created_at timestamptz default now());
create table public.meals (id uuid primary key default gen_random_uuid(), nutrition_plan_id uuid references public.nutrition_plans(id) on delete cascade, time text, name text, items text[], calories int, order_index int);
create table public.meal_logs (id uuid primary key default gen_random_uuid(), patient_id uuid not null references public.patients(id) on delete cascade, meal_id uuid not null references public.meals(id) on delete cascade,
  consumed_on date not null default current_date, consumed_at timestamptz not null default now(), source text not null default 'app', unique (patient_id, meal_id, consumed_on));
create table public.supplements (id uuid primary key default gen_random_uuid(), patient_id uuid not null references public.patients(id) on delete cascade, name text not null, dose text, time_label text, order_index int not null default 0, created_at timestamptz not null default now());
create table public.supplement_intakes (id uuid primary key default gen_random_uuid(), patient_id uuid not null references public.patients(id) on delete cascade, supplement_id uuid not null references public.supplements(id) on delete cascade,
  taken_on date not null default current_date, taken_at timestamptz not null default now(), source text not null default 'app', unique (patient_id, supplement_id, taken_on));
create table public.workout_plans (id uuid primary key default gen_random_uuid(), patient_id uuid references public.patients(id) on delete cascade, title text not null default 'Treino', is_draft boolean not null default false, created_at timestamptz default now());
create table public.workouts (id uuid primary key default gen_random_uuid(), workout_plan_id uuid references public.workout_plans(id) on delete cascade, letter text, name text not null, day_index int, estimated_minutes int);
create table public.rest_days (id uuid primary key default gen_random_uuid(), patient_id uuid not null references public.patients(id) on delete cascade, rest_on date not null, created_at timestamptz not null default now(), unique (patient_id, rest_on));
alter table public.schema_migration_log add constraint schema_migration_log_version_key unique (version);

-- Fixture: clínica QA (a MESMA id do seed: Clínica Teste Hefesto), clínica B (não liga) e clínica C (liga no teste, para provar "outra clínica").
insert into public.profiles (id, auth_user_id, full_name, status) values
 ('00000000-0000-0000-0000-0000000000c1', gen_random_uuid(), 'Ana', 'active'), ('00000000-0000-0000-0000-0000000000c2', gen_random_uuid(), 'Bia', 'active'),
 ('00000000-0000-0000-0000-0000000000c3', gen_random_uuid(), 'Zé (clínica sem Expedições)', 'active'), ('00000000-0000-0000-0000-0000000000c4', gen_random_uuid(), 'Cris (clínica C)', 'active'),
 ('00000000-0000-0000-0000-0000000000a1', gen_random_uuid(), 'Dono', 'active');
insert into public.clinics (id, name, owner_profile_id) values
 ('0772a4aa-bf03-482b-8512-ea6557f06a04', 'Clínica Teste Hefesto (QA)', '00000000-0000-0000-0000-0000000000a1'),
 ('00000000-0000-0000-0000-00000000cb01', 'Clínica B', '00000000-0000-0000-0000-0000000000a1'),
 ('00000000-0000-0000-0000-00000000cc01', 'Clínica C', '00000000-0000-0000-0000-0000000000a1');
insert into public.patients (id, profile_id, clinic_id) values
 ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '0772a4aa-bf03-482b-8512-ea6557f06a04'),
 ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000c2', '0772a4aa-bf03-482b-8512-ea6557f06a04'),
 ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-00000000cb01'),
 ('00000000-0000-0000-0000-0000000000f4', '00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-00000000cc01');

-- Plano da Ana: 4 refeições + 1 suplemento + 1 treino no dia da semana de hoje = 6 previstos (cumprido = 3 ou mais).
do $$ declare np uuid := gen_random_uuid(); wp uuid := gen_random_uuid(); i int;
begin
  insert into public.nutrition_plans (id, patient_id) values (np, '00000000-0000-0000-0000-0000000000f1');
  for i in 1..4 loop insert into public.meals (nutrition_plan_id, time, name, order_index) values (np, (6 + i * 3) || ':00', 'Refeição ' || i, i); end loop;
  insert into public.supplements (patient_id, name, dose, order_index) values ('00000000-0000-0000-0000-0000000000f1', 'Whey', '30 g', 1);
  insert into public.workout_plans (id, patient_id) values (wp, '00000000-0000-0000-0000-0000000000f1');
  insert into public.workouts (workout_plan_id, letter, name, day_index, estimated_minutes) values (wp, 'B', 'Treino B · Costas e bíceps', extract(dow from private.brt_date(now()))::int, 44);
  -- Bia: mesmo desenho, com 2 refeições e nada mais (previsto = 2, cumprido com 1)
  np := gen_random_uuid();
  insert into public.nutrition_plans (id, patient_id) values (np, '00000000-0000-0000-0000-0000000000f2');
  insert into public.meals (nutrition_plan_id, time, name, order_index) values (np, '08:00', 'Café', 1), (np, '12:00', 'Almoço', 2);
end $$;

grant execute on function private.current_patient_id(), private.current_profile_id() to authenticated;  -- como o banco real
