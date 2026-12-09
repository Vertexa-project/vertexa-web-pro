-- Stub MÍNIMO da prova SQL do cartão #2694 (editor de treino) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem DEPOIS de fin_local_stub.sql e p6_stub.sql: só acrescenta o que as migrations da biblioteca leem (storage) e o log de execução.
create schema if not exists storage;
create table if not exists storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
create table if not exists public.clinic_staff_roles (id uuid primary key default gen_random_uuid(), clinic_id uuid references public.clinics(id), professional_id uuid references public.professionals(id), role text not null);
create function private.current_patient_id() returns uuid language sql stable security definer set search_path = '' as $$
  select pt.id from public.patients pt where pt.profile_id = private.current_profile_id() $$;
create function private.clinic_is_operational(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$ select p_clinic is not null $$;
create function private.can_access_patient(p_patient uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.clinic_is_operational(private.patient_clinic(p_patient))
     and (private.is_self_patient(p_patient) or private.is_common_professional_of_patient(p_patient) or private.is_clinic_admin(private.patient_clinic(p_patient))) $$;
grant execute on all functions in schema private to authenticated;
