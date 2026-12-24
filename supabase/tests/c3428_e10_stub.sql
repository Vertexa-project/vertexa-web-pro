-- Stub MÍNIMO da prova SQL da Entrega 10 (Postgres LOCAL descartável). NÃO vai para produção.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
create schema if not exists private;
create table public.profiles (id uuid primary key default gen_random_uuid(), full_name text, email text, auth_user_id uuid, status text default 'active');
create table public.clinics (id uuid primary key, name text, owner_profile_id uuid);
create table public.patients (id uuid primary key default gen_random_uuid(), clinic_id uuid not null, profile_id uuid, cpf text, phone text, phone_key text);
create table public.professionals (id uuid primary key, clinic_id uuid not null, profile_id uuid not null, status text default 'active', clinic_role text);
create table public.clinic_staff_roles (clinic_id uuid, professional_id uuid, role text);
create table public.clinic_units (id uuid primary key, clinic_id uuid, name text, is_telemedicine boolean default false);
create table public.fin_services (id uuid primary key default gen_random_uuid(), clinic_id uuid, name text, default_price_cents int not null default 0, is_active boolean default true, updated_at timestamptz);
create table public.fin_service_unit_prices (service_id uuid, unit_id uuid, price_cents int, primary key (service_id, unit_id));
create table public.appointments (id uuid primary key default gen_random_uuid(), clinic_id uuid not null, patient_id uuid, professional_id uuid, title text default 'Consulta',
  starts_at timestamptz not null, ends_at timestamptz, notes text, type text not null default 'consulta', status text default 'confirmado', situation text not null default 'agendada',
  origin text not null default 'painel', service_id uuid, unit_id uuid, timezone text, price_cents int, payment_method text, payment_status text, created_at timestamptz default now());
create table public.fin_appointments (id uuid primary key default gen_random_uuid(), agenda_appointment_id uuid);
create table public.ag_requests (id uuid primary key default gen_random_uuid(), clinic_id uuid, service_id uuid);
create table public.ag_public_requests (appointment_id uuid, clinic_id uuid, name text);
create table public.doctoralia_import_items (kind text, target_id uuid, created boolean default true);
create table public.communication_log (id uuid primary key default gen_random_uuid(), clinic_id uuid not null, patient_id uuid, channel text not null, source text not null, subject text not null,
  body text not null, to_email text, status text not null, administrative boolean default false, created_at timestamptz default now());
create table public.clinic_comm_settings (clinic_id uuid primary key, email_enabled boolean not null default false);
create table public.followup_settings (clinic_id uuid primary key, activated_at timestamptz default now());
create table public.followup_steps (clinic_id uuid, step_key text, enabled boolean, days int, subject text, body text);
create table public.followup_sends (id uuid primary key default gen_random_uuid(), clinic_id uuid, patient_id uuid, step_key text, cycle_on date, sent_at timestamptz default now(), answered_at timestamptz);
create table public.workout_plans (patient_id uuid, published_at timestamptz, is_draft boolean);
create table public.workout_session_logs (patient_id uuid, performed_on date);
create table public.med_applications (patient_id uuid, clinic_id uuid, scheduled_on date, status text, place text, report_status text);
create table public.schema_migration_log (version text primary key, filename text, description text, session text);
create table public.stub_calls (what text);

create function private.current_profile_id() returns uuid language sql stable as $$ select nullif(current_setting('app.profile', true), '')::uuid $$;
create function private.clinic_is_operational(p uuid) returns boolean language sql stable as $$ select true $$;
create function private.brt_date(t timestamptz) returns date language sql stable as $$ select (t at time zone 'America/Sao_Paulo')::date $$;
create function private.is_clinic_admin(p uuid) returns boolean language sql stable security definer as $$
  select exists (select 1 from public.clinics where id = p and owner_profile_id = private.current_profile_id())
      or exists (select 1 from public.professionals where clinic_id = p and clinic_role = 'admin' and status = 'active' and profile_id = private.current_profile_id()) $$;
create function private.is_clinic_member(p uuid) returns boolean language sql stable security definer as $$
  select private.is_clinic_admin(p) or exists (select 1 from public.professionals where clinic_id = p and profile_id = private.current_profile_id()) $$;
create function private.fin_has_role(p uuid, r text[]) returns boolean language sql stable security definer as $$
  select exists (select 1 from public.clinic_staff_roles x join public.professionals pr on pr.id = x.professional_id where x.clinic_id = p and pr.profile_id = private.current_profile_id() and x.role = any (r)) $$;
create function private.ag_can_manage(p uuid) returns boolean language sql stable security definer as $$ select private.is_clinic_admin(p) or private.fin_has_role(p, array['recepcao','gestor']) $$;
create function private.clinic_feature_on(p uuid, k text) returns boolean language sql stable as $$ select true $$;
create function private.followup_now() returns timestamptz language sql stable as $$ select now() $$;
create function private.followup_calc(p_clinic uuid, p_today date, p_patient uuid default null)
returns table (patient_id uuid, closed boolean, paused_reason text, imported_no_login boolean, last_visit_on date, exam_ordered_on date, return_on date, next_appt_at timestamptz, exam_pending int)
language sql stable security definer as $$
  select a.patient_id, false, null::text, private.doctoralia_automation_blocked(a.patient_id), max(private.brt_date(a.starts_at)), null::date, null::date, null::timestamptz, 0
    from public.appointments a where a.clinic_id = p_clinic and a.starts_at <= now() and a.situation not in ('faltou','cancelada_profissional','cancelada_paciente') group by a.patient_id $$;
create function private.doctoralia_automation_blocked(p_patient uuid) returns boolean language sql stable as $$ select false $$;

-- o bastante dos gatilhos reais da agenda: cada envio registra uma chamada
create table public.pre_consulta_settings (clinic_id uuid, auto_send boolean);
create table public.pre_consultas (appointment_id uuid, status text, canceled_at timestamptz, appointment_starts_at timestamptz);
create table public.appointment_tele_rooms (appointment_id uuid primary key, clinic_id uuid, room text, origin text);
create function private.tele_room_name() returns text language sql as $$ select 'sala' $$;
create function private.ag_sync_reminder(a public.appointments) returns void language sql as $$ insert into public.stub_calls values ('lembrete') $$;
create function private.ag_msg_enqueue(a public.appointments, k text) returns boolean language sql as $$ insert into public.stub_calls values ('mensagem ' || k) returning true $$;
create function private.ag_dispatch(c uuid, a uuid) returns void language sql as $$ insert into public.stub_calls values ('envio') $$;
create function private.pre_consulta_open(p uuid, a uuid, s timestamptz, m text, b uuid) returns void language sql as $$ insert into public.stub_calls values ('pre_consulta') $$;

-- cadastro de paciente (versão curta do import_patients real: mesma assinatura e mesmo formato de resposta)
create function public.import_patients(p_clinic uuid, p_filename text, p_rows jsonb) returns jsonb language plpgsql security definer as $$
declare r jsonb; v_prof uuid; v_pat uuid; res jsonb := '[]';
begin
  for r in select * from jsonb_array_elements(p_rows) loop
    insert into public.profiles (full_name, email) values (r ->> 'name', r ->> 'email') returning id into v_prof;
    insert into public.patients (clinic_id, profile_id, cpf, phone_key) values (p_clinic, v_prof, r ->> 'cpf', private.import_phone_key(r ->> 'phone')) returning id into v_pat;
    res := res || jsonb_build_object('line', (r ->> 'line')::int, 'status', 'importado', 'patient_id', v_pat);
  end loop;
  return jsonb_build_object('results', res);
end $$;
create function public.delete_unused_patient_registration(p uuid) returns jsonb language plpgsql security definer as $$
begin
  if exists (select 1 from public.appointments where patient_id = p) then raise exception 'em uso'; end if;
  delete from public.patients where id = p; return '{}';
end $$;
