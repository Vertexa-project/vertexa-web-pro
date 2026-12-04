-- Stub MÍNIMO da prova SQL da Entrega 7 do cartão 2055 (agenda com autoagendamento) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem DEPOIS de fin_local_stub, FIN-E1 e a3_stub (helpers de acesso). Aqui só o que a E7 lê e que no banco real vem de outras migrations:
-- appointments (com type/status) e as policies REAIS da WP-05B Fam6 (copiadas), notifications, communication_log, patient_documents/storage (A1), clinic_is_operational com suspensão.
do $$ begin if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if; end $$;
grant usage on schema public, private to service_role;
create schema if not exists storage;
create table storage.buckets (id text primary key, name text, public boolean default false);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid);
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated; grant select, insert, delete on storage.objects to authenticated;
insert into storage.buckets (id, name) values ('patient-documents','patient-documents');
create function private.storage_object_patient(p_name text) returns uuid language sql immutable set search_path = '' as $$
  select case when p_name like '%/%' and split_part(p_name,'/',1) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then split_part(p_name,'/',1)::uuid end $$;
create table public.patient_documents (id uuid primary key default gen_random_uuid(), patient_id uuid not null references public.patients(id) on delete cascade,
  uploaded_by_role text not null check (uploaded_by_role in ('professional','patient')), uploaded_by_professional_id uuid references public.professionals(id) on delete set null,
  kind text not null default 'exam', title text, file_path text not null, mime_type text, file_size_bytes bigint, uploaded_at timestamptz not null default now());
create table public.notifications (id uuid primary key default gen_random_uuid(), patient_id uuid not null references public.patients(id) on delete cascade,
  type text not null check (type in ('reminder','motivation','achievement','professional','retention','system')), title text not null, body text not null, read_at timestamptz, created_at timestamptz not null default now());
create table public.communication_log (
  id uuid primary key default gen_random_uuid(), clinic_id uuid not null references public.clinics(id) on delete cascade, patient_id uuid not null references public.patients(id) on delete cascade,
  channel text not null check (channel in ('app','email')), source text not null check (source in ('manual','care','secretary','reminder')), ref_id uuid,
  subject text not null, body text not null, to_email text, status text not null check (status in ('pending','sent','simulated','failed')), error text, provider_id text,
  administrative boolean not null default false, created_by_profile_id uuid, created_at timestamptz not null default clock_timestamp(), finished_at timestamptz);
alter table public.clinics add column if not exists status text not null default 'active';
create or replace function private.clinic_is_operational(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.clinics c where c.id = p_clinic and c.status = 'active') $$;
create or replace function private.is_clinic_staff(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_clinic is not null and private.clinic_is_operational(p_clinic) and (private.is_clinic_admin(p_clinic)
    or exists(select 1 from public.professionals pr where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and coalesce(pr.status,'active') = 'active')) $$;
create or replace function private.is_clinic_admin(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_clinic is not null and private.clinic_is_operational(p_clinic) and (exists(select 1 from public.clinics c where c.id = p_clinic and c.owner_profile_id = private.current_profile_id())
    or exists(select 1 from public.professionals pr where pr.clinic_id = p_clinic and pr.clinic_role = 'admin' and pr.profile_id = private.current_profile_id())) $$;
create or replace function private.owns_professional(p_prof uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.professionals pr where pr.id = p_prof and pr.profile_id = private.current_profile_id() and coalesce(pr.status,'active') = 'active' and private.clinic_is_operational(pr.clinic_id)) $$;
create table public.appointments (id uuid primary key default gen_random_uuid(), clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid references public.patients(id) on delete set null, professional_id uuid references public.professionals(id) on delete set null,
  title text not null, starts_at timestamptz not null, ends_at timestamptz, notes text, created_at timestamptz not null default now(),
  type text not null default 'consulta' check (type in ('consulta','retorno','previsao_retorno','outros')),
  status text not null default 'confirmado' check (status in ('confirmado','pendente','desmarcado')));
alter table public.appointments enable row level security;
-- policies REAIS (20260716091000_wp05b_fam6_agenda_clinic_rls.sql)
create policy appointments_select on public.appointments for select to authenticated using (
  private.is_clinic_admin(clinic_id) or (patient_id is not null and private.is_common_professional_of_patient(patient_id)) or (professional_id is not null and private.owns_professional(professional_id)));
create policy appointments_write_insert on public.appointments for insert to authenticated with check (
  private.is_clinic_admin(clinic_id) or (patient_id is not null and private.is_common_professional_of_patient(patient_id)) or (patient_id is null and professional_id is not null and private.owns_professional(professional_id)));
create policy appointments_write_update on public.appointments for update to authenticated
  using ( private.is_clinic_admin(clinic_id) or (patient_id is not null and private.is_common_professional_of_patient(patient_id)) or (patient_id is null and professional_id is not null and private.owns_professional(professional_id)) )
  with check ( private.is_clinic_admin(clinic_id) or (patient_id is not null and private.is_common_professional_of_patient(patient_id)) or (patient_id is null and professional_id is not null and private.owns_professional(professional_id)) );
create policy appointments_write_delete on public.appointments for delete to authenticated using (
  private.is_clinic_admin(clinic_id) or (patient_id is not null and private.is_common_professional_of_patient(patient_id)) or (patient_id is null and professional_id is not null and private.owns_professional(professional_id)));
grant select, insert, delete on public.appointments to authenticated;
grant update (professional_id, title, starts_at, ends_at, notes, type, status) on public.appointments to authenticated;
grant select on public.profiles, public.professionals, public.patients, public.clinics to authenticated;
grant execute on all functions in schema private to authenticated;
