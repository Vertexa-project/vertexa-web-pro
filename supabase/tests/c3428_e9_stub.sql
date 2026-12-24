-- Stub MÍNIMO da prova SQL da Entrega 9 num Postgres LOCAL descartável. NÃO vai para produção.
-- Só o que as migrações 20261224200000/210000/220000 leem; as regras de acesso e a chave por clínica são copiadas do real pelo roteiro.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
create schema if not exists private;
grant usage on schema public to anon, authenticated, service_role;
create table public.profiles (id uuid primary key, full_name text, email text, auth_user_id uuid, status text default 'active', created_at timestamptz default now());
create table public.clinics (id uuid primary key, name text, owner_profile_id uuid);
create table public.patients (id uuid primary key default gen_random_uuid(), clinic_id uuid not null, profile_id uuid, accepts_email boolean not null default true,
  birth_date date, sex text, height_cm numeric, goal text, start_date date, start_weight numeric, current_weight numeric, target_weight numeric, phone text, cpf text, postal_code text, address text);
create table public.professionals (id uuid primary key, clinic_id uuid not null, profile_id uuid not null, status text default 'active', clinic_role text);
create table public.clinic_staff_roles (clinic_id uuid, professional_id uuid, role text);
create table public.professional_patient_links (professional_id uuid, patient_id uuid, status text default 'active', is_external boolean default false);
create function private.current_profile_id() returns uuid language sql stable as $$ select nullif(current_setting('app.profile', true), '')::uuid $$;
create function private.clinic_is_operational(p uuid) returns boolean language sql stable as $$ select true $$;
create function private.brt_date(t timestamptz) returns date language sql stable as $$ select (t at time zone 'America/Sao_Paulo')::date $$;
create table public.appointments (id uuid primary key default gen_random_uuid(), clinic_id uuid not null, patient_id uuid, professional_id uuid, type text default 'consulta',
  situation text default 'agendada', starts_at timestamptz not null, ends_at timestamptz, origin text default 'painel', patient_confirmed_at timestamptz);
create table public.clinical_encounters (id uuid primary key default gen_random_uuid(), clinic_id uuid, patient_id uuid, status text default 'finalizado', finalized_at timestamptz, return_on date, is_demo boolean default false);
create table public.patient_reminders (id uuid primary key default gen_random_uuid(), patient_id uuid, clinic_id uuid, kind text, due_on date, done_at timestamptz);
create table public.exam_orders (id uuid primary key default gen_random_uuid(), clinic_id uuid, patient_id uuid, created_at timestamptz default now());
create table public.exam_order_items (id uuid primary key default gen_random_uuid(), order_id uuid, clinic_id uuid, patient_id uuid, name text, status text default 'pending', received_at timestamptz);
create table public.communication_log (id uuid primary key default gen_random_uuid(), clinic_id uuid not null, patient_id uuid, channel text not null, source text not null
  check (source in ('manual','care','secretary','reminder','auto','quick')), subject text not null, body text not null, to_email text, status text not null, error text,
  ref_id uuid, msg_kind text, administrative boolean not null default false, created_by_profile_id uuid, created_at timestamptz not null default clock_timestamp(), finished_at timestamptz);
create table public.notifications (id uuid primary key default gen_random_uuid(), patient_id uuid, type text, title text, body text, link text, created_at timestamptz default now());
create table public.clinic_comm_settings (clinic_id uuid primary key, email_enabled boolean not null default false);
create table public.clinic_features (clinic_id uuid not null, feature_key text not null, enabled boolean not null default false, updated_at timestamptz default now(), updated_by_profile_id uuid, primary key (clinic_id, feature_key));
create table public.med_items (id uuid primary key default gen_random_uuid(), name text);
create table public.med_applications (id uuid primary key default gen_random_uuid(), clinic_id uuid, patient_id uuid, item_id uuid, scheduled_on date, status text default 'planned', place text default 'home', report_status text default 'none');
create table public.med_reminders (id uuid primary key default gen_random_uuid(), clinic_id uuid, patient_id uuid, application_id uuid, audience text default 'patient', status text default 'scheduled',
  due_on date, attempts int default 0, cancel_reason text, last_error text, sent_at timestamptz, updated_at timestamptz);
create table public.clinic_med_settings (clinic_id uuid primary key, patient_reminder_enabled boolean);
create table public.workout_plans (id uuid primary key default gen_random_uuid(), patient_id uuid, published_at timestamptz, is_draft boolean default false);
create table public.workout_session_logs (patient_id uuid, performed_on date);
create table public.adherence_snapshots (patient_id uuid, score int, calculated_at timestamptz default now());
create table public.ag_settings (clinic_id uuid primary key, public_slug text, public_booking_enabled boolean default false);
create table public.wa_connections (clinic_id uuid, status text);
create table public.campaign_broadcasts (id uuid primary key default gen_random_uuid(), clinic_id uuid, sender_profile_id uuid, audience text, inactive_days integer, title text, body text, recipients integer);
create table public.campaign_sends (id uuid primary key default gen_random_uuid(), campaign_id uuid, patient_id uuid, period_key text, unique (campaign_id, patient_id, period_key));
create table public.reengagement_sends (id uuid primary key default gen_random_uuid(), patient_id uuid, anchor_day date, step int, unique (patient_id, anchor_day, step));
create table public.stub_imported (patient_id uuid primary key);
create function private.doctoralia_automation_blocked(p uuid) returns boolean language sql stable security definer as $$ select exists (select 1 from public.stub_imported where patient_id = p) $$;
create table public.schema_migration_log (version text primary key, filename text, description text, session text);
do $$ declare t text; begin
  foreach t in array array['weight_logs','meal_logs','activity_events','activity_sessions','sleep_logs','supplements','supplement_intakes','body_assessments','nutrition_plans',
    'rest_days','progress_photos','patient_achievements','weekly_team_notes','media_consents','patient_documents'] loop
    execute format('create table public.%I (patient_id uuid)', t);
  end loop;
end $$;
-- agenda: o bastante para rodar private.ag_dispatch com uma cobrança
create table public.ag_msg_settings (clinic_id uuid primary key, review_url text);
create table public.ag_reminders (id uuid primary key default gen_random_uuid(), clinic_id uuid, appointment_id uuid, patient_id uuid, kind text, ref_starts_at timestamptz, due_at timestamptz,
  status text default 'scheduled', attempts int default 0, cancel_reason text, last_error text, sent_at timestamptz, updated_at timestamptz);
create function private.ag_msg_cfg(c uuid, k text) returns jsonb language sql stable as $$ select '{"enabled":true,"subject":"s","body":"b","send_app":true,"send_email":false}'::jsonb $$;
create function private.ag_charge_block(a public.appointments) returns text language sql stable as $$ select null::text $$;
create function private.ag_msg_recipient(a public.appointments) returns jsonb language sql stable as $$ select '{"known":true}'::jsonb $$;
create function private.ag_msg_vars(a public.appointments, n text) returns jsonb language sql stable as $$ select '{}'::jsonb $$;
create function private.ag_msg_render(t text, v jsonb) returns text language sql immutable as $$ select t $$;
create function private.ag_msg_deliver(a public.appointments, k text, s text, b text, p boolean, e boolean, u uuid, l text, r jsonb) returns jsonb language sql volatile as $$
  insert into public.notifications (patient_id, type, title, body) values (a.patient_id, 'reminder', k, b); select '{"app":{"status":"sent"}}'::jsonb $$;
alter table public.activity_events add column if not exists created_at timestamptz default now();
