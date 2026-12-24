-- Stub MÍNIMO da prova SQL da Entrega 8 (C16) num Postgres LOCAL descartável. NÃO vai para produção.
-- Só o que a migração 20261224190000 e o motor de adesão leem; as regras de acesso clínico são copiadas do real pelo roteiro.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
create schema private;
grant usage on schema public to anon, authenticated, service_role;
create type public.patient_status as enum ('novo','em_acompanhamento','atencao','em_risco','inativo');
create table public.profiles (id uuid primary key, full_name text);
create table public.patients (id uuid primary key, clinic_id uuid not null, profile_id uuid, start_weight numeric, current_weight numeric);
create table public.professionals (id uuid primary key, clinic_id uuid not null, profile_id uuid not null, status text, clinic_role text);
create table public.clinic_staff_roles (clinic_id uuid, professional_id uuid, role text);
create table public.professional_patient_links (professional_id uuid, patient_id uuid, status text, is_external boolean);
create function private.current_profile_id() returns uuid language sql stable as $$ select nullif(current_setting('app.profile', true), '')::uuid $$;
create function private.clinic_is_operational(p uuid) returns boolean language sql stable as $$ select true $$;
create function private.is_self_patient(p uuid) returns boolean language sql stable security definer as $$
  select exists (select 1 from public.patients where id = p and profile_id = private.current_profile_id()) $$;
create function private.brt_date(t timestamptz) returns date language sql stable as $$ select (t at time zone 'America/Sao_Paulo')::date $$;
create function private.days_ago_brt(a timestamptz, b timestamptz) returns int language sql stable as $$ select private.brt_date(b) - private.brt_date(a) $$;
create function private.js_round(n double precision) returns int language sql immutable as $$ select floor(n + 0.5)::int $$;
create function private.event_streak_brt(p uuid) returns int language sql stable as $$ select 3 $$;

create table public.workout_plans (id uuid primary key default gen_random_uuid(), patient_id uuid, week_blocks jsonb, published_at timestamptz, created_at timestamptz default now(), is_draft boolean default false);
create table public.workouts (id uuid primary key default gen_random_uuid(), workout_plan_id uuid);
create table public.workout_exercises (workout_id uuid);
create table public.activity_event_types (type text primary key, counts_as_interaction boolean, counts_as_adherence boolean);
create table public.activity_events (patient_id uuid, type text, created_at timestamptz default now(), payload jsonb default '{}');
create table public.workout_session_logs (patient_id uuid, performed_on date, workout_id uuid, completed_at timestamptz);
create table public.activity_sessions (patient_id uuid, performed_at timestamptz, duration_min int);
create table public.patient_training_goals (patient_id uuid primary key, cardio_minutes_per_week int);
create table public.nutrition_plans (id uuid primary key default gen_random_uuid(), patient_id uuid, created_at timestamptz default now());
create table public.meals (id uuid primary key default gen_random_uuid(), nutrition_plan_id uuid);
create table public.meal_logs (meal_id uuid, patient_id uuid, consumed_on date, portion numeric);
create table public.supplements (id uuid primary key default gen_random_uuid(), patient_id uuid, kind text, starts_on date, ends_on date, created_at timestamptz default now());
create table public.supplement_intakes (supplement_id uuid, patient_id uuid, taken_on date);
create table public.med_applications (patient_id uuid, status text, scheduled_on date);
create table public.adherence_snapshots (id uuid primary key default gen_random_uuid(), patient_id uuid, score int, level text, status public.patient_status, streak int,
  weekly_completion_rate int, risk_factors text[], positive_factors text[], calculated_at timestamptz default clock_timestamp());
create table public.weight_logs (patient_id uuid, weight_kg numeric, measured_at timestamptz, review_status text);
create table public.body_assessments (patient_id uuid, weight numeric, assessed_at date);
create table public.progress_photos (patient_id uuid, taken_at timestamptz);
create table public.sleep_logs (patient_id uuid, slept_on date, hours numeric);
create table public.weekly_team_notes (id uuid primary key default gen_random_uuid(), patient_id uuid, week_start date, body text, author_profile_id uuid,
  updated_at timestamptz default now(), unique (patient_id, week_start));
create table public.clinical_encounters (id uuid primary key default gen_random_uuid(), clinic_id uuid, patient_id uuid, professional_id uuid,
  template_snapshot jsonb not null, status text not null default 'rascunho', started_at timestamptz not null default now(), finalized_at timestamptz,
  final_fields jsonb, is_demo boolean not null default false, return_in_days int, return_on date, no_exams boolean default false);
create table public.clinical_records (encounter_id uuid primary key, clinic_id uuid, fields jsonb not null default '{}', version int not null default 1, updated_at timestamptz default now());
create table public.clinical_record_versions (id bigint generated always as identity, encounter_id uuid, clinic_id uuid, action text, field_key text,
  before_value jsonb, after_value jsonb, actor_professional_id uuid);
create table public.clinical_encounter_items (encounter_id uuid, kind text, position int, text text, cid text);
create table public.clinical_agreement_sends (encounter_id uuid, text text, sent_at timestamptz default now());
create table public.clinical_addenda (encounter_id uuid, text text, created_at timestamptz default now());
create table public.exam_orders (id uuid primary key default gen_random_uuid(), patient_id uuid, document_id uuid, created_at timestamptz default now());
create table public.exam_order_items (order_id uuid, name text, status text default 'pending', position int default 0, received_at timestamptz);
create table public.clinical_document_marks (document_id uuid, kind text);
create table public.patient_documents (patient_id uuid, exam_name text, exam_date date, uploaded_at timestamptz default now());
create table public.schema_migration_log (version text primary key, filename text, description text, session text);

-- abre atendimento como o real (modelo de retorno com campos de texto); só o necessário para a cópia
create function public.clinical_start_encounter(p_patient uuid) returns uuid language plpgsql security definer as $$
declare v_id uuid; c uuid;
begin
  select clinic_id into c from public.patients where id = p_patient;
  insert into public.clinical_encounters (clinic_id, patient_id, professional_id, template_snapshot)
  values (c, p_patient, private.clinical_current_professional(c), jsonb_build_object('sections', jsonb_build_array(
    jsonb_build_object('id','objetivo','fields', jsonb_build_array(jsonb_build_object('id','queixa_principal','label','Queixa principal','type','text'))),
    jsonb_build_object('id','historia','fields', jsonb_build_array(jsonb_build_object('id','evolucao_peso_corpo','label','Evolução do peso e do corpo','type','text'))))))
  returning id into v_id;
  insert into public.clinical_records (encounter_id, clinic_id) values (v_id, c);
  return v_id;
end $$;
