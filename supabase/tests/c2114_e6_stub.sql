-- Stub MÍNIMO para a prova SQL da Entrega 6 (Quadro #2114) num Postgres LOCAL descartável. NÃO vai para produção.
-- appointments (colunas que a fila usa) e private.is_clinic_staff (mesmo contrato do banco real: admin ou profissional ativo).
create table public.appointments (id uuid primary key default gen_random_uuid(), clinic_id uuid not null references public.clinics(id),
  patient_id uuid references public.patients(id) on delete set null, professional_id uuid, title text not null default 'Consulta',
  starts_at timestamptz not null, status text not null default 'confirmado');
create function private.is_clinic_staff(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_clinic is not null and (private.is_clinic_admin(p_clinic)
    or exists(select 1 from public.professionals pr where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and coalesce(pr.status,'active') = 'active')) $$;
grant execute on function private.is_clinic_staff(uuid) to authenticated;
insert into public.clinic_staff_roles (clinic_id, professional_id, role)
  values ('00000000-0000-0000-0000-00000000ca01', '00000000-0000-0000-0000-0000000000e4', 'recepcao');
