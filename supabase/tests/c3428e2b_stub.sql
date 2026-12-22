-- Stub da prova do C04 (Quadro #3428 E2) em Postgres LOCAL descartável. NÃO vai para produção.
-- Só o que as migrações c3428_e2b leem, com as mesmas regras de acesso (RLS) do banco real.
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create schema auth; create schema private;
grant usage on schema public, private, auth to authenticated, anon;
create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid $$;
create type public.patient_status as enum ('em_acompanhamento','atencao','em_risco','inativo');
create table public.schema_migration_log (version text, filename text, description text, session text, applied_at timestamptz default now());
create table public.profiles (id uuid primary key default gen_random_uuid(), auth_user_id uuid, full_name text, email text, status text default 'active');
create table public.clinics (id uuid primary key default gen_random_uuid(), name text);
create table public.professionals (id uuid primary key default gen_random_uuid(), profile_id uuid, clinic_id uuid, clinic_role text, status text default 'active');
create table public.patients (id uuid primary key default gen_random_uuid(), profile_id uuid, clinic_id uuid, sex text, birth_date date, height_cm numeric, goal text, start_date date,
  start_weight numeric, current_weight numeric, target_weight numeric);
create table public.professional_patient_links (professional_id uuid, patient_id uuid, status text default 'active', is_external boolean default false);
create table public.body_assessments (id uuid primary key default gen_random_uuid(), patient_id uuid, assessed_at date, method text, weight numeric, body_fat_pct numeric, measurements jsonb);
create table public.weight_logs (id uuid primary key default gen_random_uuid(), patient_id uuid, weight_kg numeric, measured_at timestamptz default now(), source text default 'app', review_status text not null default 'ok');
create table public.workout_plans (id uuid primary key default gen_random_uuid(), patient_id uuid, title text, goal text, created_at timestamptz default now(), published_at timestamptz, is_draft boolean default false, week_blocks jsonb not null default '[]');
create table public.workouts (id uuid primary key default gen_random_uuid(), workout_plan_id uuid references public.workout_plans(id) on delete cascade, letter text, name text, primary_muscle_group text, day_index int);
create table public.workout_exercises (id uuid primary key default gen_random_uuid(), workout_id uuid, name text, sets int, reps int, load_kg numeric, muscle_groups text[], order_index int, kind text default 'forca');
create table public.workout_session_logs (id uuid primary key default gen_random_uuid(), patient_id uuid, workout_id uuid, workout_name text, performed_on date, completed_at timestamptz, total_duration_min int, notes text);
create table public.activity_events (id uuid primary key default gen_random_uuid(), patient_id uuid, type text, payload jsonb default '{}', created_at timestamptz default now());
create table public.activity_event_types (type text, counts_as_interaction boolean, counts_as_adherence boolean);
create table public.activity_sessions (id uuid primary key default gen_random_uuid(), patient_id uuid, modality text, duration_min int, performed_at timestamptz default now());
create table public.patient_training_goals (patient_id uuid primary key, cardio_minutes_per_week int);
create table public.nutrition_plans (id uuid primary key default gen_random_uuid(), patient_id uuid, title text, created_at timestamptz default now());
create table public.meals (id uuid primary key default gen_random_uuid(), nutrition_plan_id uuid, time text, name text, items text[], calories int, order_index int);
create table public.meal_logs (id uuid primary key default gen_random_uuid(), patient_id uuid, meal_id uuid, consumed_on date, portion numeric default 1);
create table public.supplements (id uuid primary key default gen_random_uuid(), patient_id uuid, name text, dose text, time_label text, kind text default 'supplement', brand text, reminder_time time, starts_on date, ends_on date, order_index int, created_at timestamptz default now());
create table public.supplement_intakes (id uuid primary key default gen_random_uuid(), patient_id uuid, supplement_id uuid, taken_on date);
create table public.sleep_logs (id uuid primary key default gen_random_uuid(), patient_id uuid, slept_on date, hours numeric, quality int);
create table public.progress_photos (id uuid primary key default gen_random_uuid(), patient_id uuid, taken_at timestamptz default now(), storage_path text, photo_url text, captured_in_app boolean, pose text);
create table public.patient_documents (id uuid primary key default gen_random_uuid(), patient_id uuid, uploaded_by_role text, kind text, title text, file_path text, mime_type text, file_size_bytes bigint, uploaded_at timestamptz default now());
create table public.pre_consultas (id uuid primary key default gen_random_uuid(), patient_id uuid, status text default 'enviada');
create table public.pre_consulta_files (id uuid primary key default gen_random_uuid(), pre_consulta_id uuid, patient_id uuid, document_id uuid);
create table public.adherence_snapshots (id uuid primary key default gen_random_uuid(), patient_id uuid, score int, level text, status public.patient_status, streak int, weekly_completion_rate int, risk_factors text[], positive_factors text[], calculated_at timestamptz default now());
create table public.patient_import_origin (patient_id uuid, phone text, source_filename text);
create table public.patient_exports (id uuid primary key default gen_random_uuid(), clinic_id uuid, actor_profile_id uuid, actor_name text, reason_kind text, reason_text text, fields text[], row_count int);
create table public.report_exports (exported_by_profile_id uuid, patient_id uuid, clinic_id uuid, period_from date, period_to date, sections text[], record_count int, surface text, batch_id uuid);
create table public.muscle_recovery_states (patient_id uuid, muscle_group text, status text, last_trained_at timestamptz, last_intensity text);
create table public.appointments (patient_id uuid, title text, starts_at timestamptz, ends_at timestamptz, type text, status text);
create table public.achievements (code text, title text);
create table public.patient_achievements (patient_id uuid, achievement_code text, unlocked_at timestamptz);

create table public.med_items (id uuid primary key default gen_random_uuid(), clinic_id uuid, patient_id uuid, name text, kind text default 'medication', status text default 'active', suspended_reason text, suspended_at timestamptz, suspended_by_profile_id uuid, current_version_id uuid, name_key text);
create table public.med_prescription_versions (id uuid primary key default gen_random_uuid(), item_id uuid, version int, dose numeric);
create table public.med_schedules (id uuid primary key default gen_random_uuid(), clinic_id uuid, patient_id uuid, item_id uuid, interval_kind text, interval_n int, anchor_on date, place text default 'clinic', patient_notice_days int default 0, pro_notice_days int default 7, status text default 'active', generated_until date, updated_at timestamptz);
create table public.med_applications (id uuid primary key default gen_random_uuid(), clinic_id uuid, patient_id uuid, item_id uuid, schedule_id uuid, scheduled_on date, status text default 'planned', place text default 'clinic', done_on date, dose numeric, unit text, performed_by_name text, confirmed_by_profile_id uuid, confirmed_at timestamptz, done_note text, cancel_reason text, rescheduled_to_id uuid, report_status text default 'none', report_on date, report_at timestamptz, report_note text, report_resolved_by_profile_id uuid, stock_item_id uuid, stock_lot_code text, stock_lot_expiry date, stock_qty numeric, stock_movement_ids uuid[] default '{}', created_at timestamptz default now(), updated_at timestamptz);
create unique index med_applications_one_per_day on public.med_applications (item_id, scheduled_on) where status in ('planned','done');
create table public.med_reminders (id uuid primary key default gen_random_uuid(), clinic_id uuid, patient_id uuid, application_id uuid, audience text, due_on date, status text default 'scheduled', last_error text, attempts int, cancel_reason text, updated_at timestamptz, unique (application_id, audience));
create table public.med_audit (id uuid primary key default gen_random_uuid(), clinic_id uuid, patient_id uuid, item_id uuid, application_id uuid, action text, actor_profile_id uuid, actor_name text, detail jsonb, created_at timestamptz default now());
create table public.med_statements (id uuid primary key default gen_random_uuid(), patient_id uuid, name text, kind text, dose numeric, unit text, route text, frequency text, valid_from date, valid_to date, source text, note text, created_at timestamptz, name_key text, status text, reported_by_profile_id uuid);
create table public.med_application_exams (application_id uuid, exam_item_id uuid);
create table public.exam_order_items (id uuid primary key default gen_random_uuid(), name text, status text);
create table public.med_deliveries (id uuid primary key default gen_random_uuid(), patient_id uuid, item_id uuid, delivered_on date, quantity int, note text, stock_item_id uuid, created_by_profile_id uuid, created_at timestamptz);
create table public.clinic_med_settings (clinic_id uuid, patient_reminder_enabled boolean);
create table public.stock_items (id uuid, clinic_id uuid, is_active boolean);
create table public.clinic_units (id uuid, clinic_id uuid, is_active boolean);
create table public.stock_lots (id uuid, item_id uuid, unit_id uuid, clinic_id uuid, lot_code text, expiry_date date);

create function private.current_profile_id() returns uuid language sql stable security definer set search_path = '' as $$ select id from public.profiles where auth_user_id = auth.uid() $$;
create function private.patient_clinic(p uuid) returns uuid language sql stable security definer set search_path = '' as $$ select clinic_id from public.patients where id = p $$;
create function private.is_self_patient(p uuid) returns boolean language sql stable security definer set search_path = '' as $$ select exists(select 1 from public.patients where id = p and profile_id = private.current_profile_id()) $$;
create function private.clinical_can_access_patient(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.professionals pr join public.patients pt on pt.clinic_id = pr.clinic_id where pt.id = p and pr.profile_id = private.current_profile_id()
    and (pr.clinic_role = 'admin' or exists(select 1 from public.professional_patient_links l where l.professional_id = pr.id and l.patient_id = p))) $$;
create function private.can_access_patient_internal(p uuid) returns boolean language sql stable security definer set search_path = '' as $$ select private.is_self_patient(p) or private.clinical_can_access_patient(p) $$;
create function private.can_access_patient(p uuid) returns boolean language sql stable security definer set search_path = '' as $$ select private.can_access_patient_internal(p) $$;
create function private.can_prescribe_for_patient(p uuid) returns boolean language sql stable security definer set search_path = '' as $$ select private.clinical_can_access_patient(p) $$;
create function private.patient_export_allowed(c uuid) returns boolean language sql stable security definer set search_path = '' as $$ select exists(select 1 from public.professionals where clinic_id = c and clinic_role = 'admin' and profile_id = private.current_profile_id()) $$;
create function private.can_write_discipline(p uuid, d text[]) returns boolean language sql stable security definer set search_path = '' as $$ select private.clinical_can_access_patient(p) $$;
create function private.js_round(x double precision) returns int language sql immutable as $$ select floor(x + 0.5)::int $$;
create function private.days_ago_brt(a timestamptz, b timestamptz) returns int language sql immutable as $$ select ((b at time zone 'America/Sao_Paulo')::date - (a at time zone 'America/Sao_Paulo')::date) $$;
create function private.event_streak_brt(p uuid) returns int language sql stable as $$ select 0 $$;
create function private.med_require(p uuid, d text[]) returns void language plpgsql stable security definer set search_path = '' as $$ begin if not private.clinical_can_access_patient(p) then raise exception 'forbidden' using errcode = '42501'; end if; end $$;
create function private.med_require_read(p uuid) returns void language plpgsql stable security definer set search_path = '' as $$ begin if not private.clinical_can_access_patient(p) then raise exception 'forbidden' using errcode = '42501'; end if; end $$;
create function private.med_version_json(v public.med_prescription_versions) returns jsonb language sql stable as $$ select to_jsonb(v) $$;
create function private.brt_date(t timestamptz) returns date language sql stable as $$ select (t at time zone 'America/Sao_Paulo')::date $$;
create function private.med_my_name() returns text language sql stable security definer set search_path = '' as $$ select full_name from public.profiles where id = private.current_profile_id() $$;
create function private.med_clean(t text, n int) returns text language sql immutable as $$ select left(nullif(btrim(coalesce(t,'')), ''), n) $$;
create function private.med_log(c uuid, p uuid, i uuid, a uuid, act text, d jsonb default '{}') returns void language sql security definer set search_path = '' as $$ insert into public.med_audit (clinic_id, patient_id, item_id, application_id, action, detail) values (c,p,i,a,act,d) $$;
create function private.med_cancel_reminders(a uuid, r text) returns void language sql security definer set search_path = '' as $$ update public.med_reminders set status = 'cancelled' where application_id = a $$;
create function private.med_generate(s uuid) returns int language sql as $$ select 0 $$;
create function private.stock_exit(uuid, uuid, uuid, text, numeric, jsonb) returns jsonb language sql as $$ select '{}'::jsonb $$;
create function public.med_review_tasks(p_limit int default 100) returns table(reminder_id uuid, application_id uuid, item_name text, scheduled_on date, due_on date, pending_exams int, patient_id uuid) language sql as $$ select null::uuid, null::uuid, null::text, null::date, null::date, 0, null::uuid where false $$;

-- RLS como no banco real
do $$ declare t text; begin
  foreach t in array array['body_assessments','weight_logs','workout_plans','meal_logs','patient_documents'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy s on public.%I for select to authenticated using (private.can_access_patient_internal(patient_id))', t);
    execute format('create policy i on public.%I for insert to authenticated with check (private.can_access_patient_internal(patient_id))', t);
  end loop; end $$;
alter table public.patients enable row level security;
create policy s on public.patients for select to authenticated using (private.can_access_patient(id));
grant select, insert, update on all tables in schema public to authenticated;
grant execute on all functions in schema private, auth to authenticated;
