-- Stub MÍNIMO da prova SQL da Entrega 1 do cartão 2055 (biblioteca + mobilidade) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem DEPOIS de fin_local_stub.sql (roles, auth.uid(), profiles, clinics, professionals, patients, current_profile_id, is_clinic_admin). Aqui: o que as migrations reais da biblioteca
-- (storage.buckets) e a migração do cartão leem, com a MESMA regra dos helpers reais (is_self_patient, patient_clinic, can_access_patient, can_write_discipline).
create schema if not exists storage;
create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);

create table public.clinic_staff_roles (id uuid primary key default gen_random_uuid(), clinic_id uuid references public.clinics(id), professional_id uuid references public.professionals(id), role text not null);
create table public.professional_disciplines (professional_id uuid not null references public.professionals(id) on delete cascade, discipline text not null, primary key (professional_id, discipline));
create table public.workouts (id uuid primary key default gen_random_uuid());
create table public.workout_exercises (id uuid primary key default gen_random_uuid());
alter table public.schema_migration_log add constraint schema_migration_log_version_key unique (version);

create function private.current_patient_id() returns uuid language sql stable security definer set search_path = '' as $$
  select pt.id from public.patients pt where pt.profile_id = private.current_profile_id() $$;
create function private.is_self_patient(p_patient uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.patients pt where pt.id = p_patient and pt.profile_id = private.current_profile_id()) $$;
create function private.patient_clinic(p_patient uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select pt.clinic_id from public.patients pt where pt.id = p_patient $$;
create function private.clinic_is_operational(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_clinic is not null and p_clinic <> '00000000-0000-0000-0000-00000000cd01' $$;   -- cd01 = clínica suspensa do teste
-- profissional "comum" do paciente (aproximação do vínculo real): profissional ativo da clínica dele
create function private.is_common_professional_of_patient(p_patient uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.professionals pr where pr.clinic_id = private.patient_clinic(p_patient) and pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active') $$;
create function private.can_access_patient(p_patient uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.clinic_is_operational(private.patient_clinic(p_patient))
     and (private.is_self_patient(p_patient) or private.is_common_professional_of_patient(p_patient) or private.is_clinic_admin(private.patient_clinic(p_patient))) $$;
create function private.can_prescribe_for_patient(p_patient uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_common_professional_of_patient(p_patient) or private.is_clinic_admin(private.patient_clinic(p_patient)) $$;
create function private.can_write_discipline(p_patient uuid, p_disciplines text[]) returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_prescribe_for_patient(p_patient) and exists (
    select 1 from public.professional_disciplines pd join public.professionals pr on pr.id = pd.professional_id
     where pr.profile_id = private.current_profile_id() and pr.clinic_id = private.patient_clinic(p_patient) and pd.discipline = any (p_disciplines)) $$;
grant execute on all functions in schema private to authenticated;

-- Fixture. Clínica A (QA), B e uma suspensa (cd01).
-- Equipe A: a1 dono/admin, a2 educador físico, a3 Recepção, a4 nutricionista (sem disciplina de treino), a5 Financeiro, a6 gestor.  Equipe B: b1 admin.
-- Pacientes: p1 Mariana (A), p2 Camila (A), pb Beto (B), ps Sara (clínica suspensa).
insert into public.profiles (id, auth_user_id, full_name, status) select ('00000000-0000-0000-0000-0000000000' || n)::uuid, gen_random_uuid(), nm, 'active'
  from (values ('a1','Admin A'),('a2','Edu Físico A'),('a3','Recepção A'),('a4','Nutri A'),('a5','Financeiro A'),('a6','Gestor A'),('b1','Admin B'),
               ('e1','Mariana'),('e2','Camila'),('e3','Beto'),('e4','Sara')) t(n, nm);
insert into public.clinics (id, name, owner_profile_id) values
  ('0772a4aa-bf03-482b-8512-ea6557f06a04', 'Clínica A (QA)', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-00000000cb01', 'Clínica B', '00000000-0000-0000-0000-0000000000b1'),
  ('00000000-0000-0000-0000-00000000cd01', 'Clínica suspensa', '00000000-0000-0000-0000-0000000000b1');
insert into public.professionals (id, profile_id, clinic_id, status, clinic_role) values
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000a2', '0772a4aa-bf03-482b-8512-ea6557f06a04', 'active', null),
  ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000a3', '0772a4aa-bf03-482b-8512-ea6557f06a04', 'active', null),
  ('00000000-0000-0000-0000-0000000000f4', '00000000-0000-0000-0000-0000000000a4', '0772a4aa-bf03-482b-8512-ea6557f06a04', 'active', null),
  ('00000000-0000-0000-0000-0000000000f5', '00000000-0000-0000-0000-0000000000a5', '0772a4aa-bf03-482b-8512-ea6557f06a04', 'active', null),
  ('00000000-0000-0000-0000-0000000000f6', '00000000-0000-0000-0000-0000000000a6', '0772a4aa-bf03-482b-8512-ea6557f06a04', 'active', null),
  ('00000000-0000-0000-0000-0000000000f7', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000cb01', 'active', 'admin');
insert into public.professional_disciplines values ('00000000-0000-0000-0000-0000000000f2', 'educador_fisico'), ('00000000-0000-0000-0000-0000000000f4', 'nutricionista');
insert into public.clinic_staff_roles (clinic_id, professional_id, role) values
  ('0772a4aa-bf03-482b-8512-ea6557f06a04', '00000000-0000-0000-0000-0000000000f3', 'recepcao'),
  ('0772a4aa-bf03-482b-8512-ea6557f06a04', '00000000-0000-0000-0000-0000000000f5', 'financeiro'),
  ('0772a4aa-bf03-482b-8512-ea6557f06a04', '00000000-0000-0000-0000-0000000000f6', 'gestor');
insert into public.patients (id, profile_id, clinic_id) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e1', '0772a4aa-bf03-482b-8512-ea6557f06a04'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e2', '0772a4aa-bf03-482b-8512-ea6557f06a04'),
  ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-00000000cb01'),
  ('00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-00000000cd01');
