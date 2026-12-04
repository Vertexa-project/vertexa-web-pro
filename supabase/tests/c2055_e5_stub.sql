-- Stub MÍNIMO da prova SQL da Entrega 5 do cartão 2055 (modelos de prontuário) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem DEPOIS de local_stub.sql (clínica A "QA" e B, Prof QA admin vinculado à Mariana, Financeiro, Recepção, Bia). Aqui: o que as migrations reais leem
-- (disciplines, professional_disciplines, clinic_staff_roles, is_clinic_admin) e a equipe que faltava: Gestor, nutricionista, médica (Bia) e uma paciente da clínica B.
create table public.disciplines (code text primary key, label text not null, is_clinical boolean not null default true);
insert into public.disciplines (code, label) values ('medico', 'Médico'), ('nutricionista', 'Nutricionista'), ('fisioterapeuta', 'Fisioterapeuta'), ('educador_fisico', 'Educador físico');
create table public.professional_disciplines (professional_id uuid not null references public.professionals(id) on delete cascade, discipline text not null references public.disciplines(code), primary key (professional_id, discipline));
create table public.clinic_staff_roles (id uuid primary key default gen_random_uuid(), clinic_id uuid references public.clinics(id), professional_id uuid references public.professionals(id), role text not null);
grant select on public.disciplines, public.professional_disciplines, public.clinic_staff_roles to authenticated;

create function private.is_clinic_admin(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_clinic is not null and (exists(select 1 from public.clinics c where c.id = p_clinic and c.owner_profile_id = private.current_profile_id())
    or exists(select 1 from public.professionals pr where pr.clinic_id = p_clinic and pr.clinic_role = 'admin' and pr.profile_id = private.current_profile_id())) $$;
grant execute on all functions in schema private to authenticated;

