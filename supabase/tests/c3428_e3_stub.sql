-- Stub MÍNIMO da prova SQL do Quadro #3428 · Entrega 3. NÃO vai para produção.
-- Vem DEPOIS de local_stub.sql, c2055_e5_stub.sql, c2055_e5_fixture.sql e das migrations reais da consulta (20261113* e 20261204140000).
create function private.is_clinic_staff(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_clinic is not null and (private.is_clinic_admin(p_clinic)
    or exists(select 1 from public.professionals pr where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and coalesce(pr.status,'active') = 'active')) $$;
grant execute on function private.is_clinic_staff(uuid) to authenticated;
create table public.appointments (id uuid primary key default gen_random_uuid(), clinic_id uuid not null references public.clinics(id), patient_id uuid references public.patients(id) on delete set null,
  professional_id uuid, title text not null default 'Consulta', starts_at timestamptz not null, type text not null default 'consulta', origin text not null default 'painel', situation text not null default 'agendada');
create table public.clinical_documents (id uuid primary key default gen_random_uuid(), patient_id uuid not null, encounter_id uuid, doc_type text not null);
create table public.clinical_document_marks (document_id uuid not null references public.clinical_documents(id), kind text not null);
-- mesmas colunas e travas da 20261201190000
create table public.care_schedules (id uuid primary key default gen_random_uuid(), clinic_id uuid not null references public.clinics(id), patient_id uuid not null references public.patients(id),
  start_date date not null, status text not null default 'active' check (status in ('active','paused','discharged')), created_by_profile_id uuid);
create unique index care_schedules_one_open on public.care_schedules (patient_id) where status <> 'discharged';
create table public.care_milestones (id uuid primary key default gen_random_uuid(), schedule_id uuid not null references public.care_schedules(id), clinic_id uuid not null, patient_id uuid not null,
  position int not null, day_offset int not null check (day_offset between 0 and 365), title text not null, kind text not null check (kind in ('contact','consult','exams','assessment')),
  due_on date not null, original_due_on date not null, status text not null default 'planned');
