-- Stub MÍNIMO da prova SQL da Entrega 6 do cartão 2055 (medicamentos e aplicações) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem DEPOIS de fin_local_stub, FIN-E1/E2, a3_stub, FIN-E3 e da migration A3. Aqui só o que a E6 lê e que no banco real vem de outras entregas:
-- notifications e communication_log (E8 do cartão 2114), exam_orders/exam_order_items (E6 do cartão 2114) e private.is_clinic_staff.
-- (private.tpl_blocked_role e private.clinical_can_access_patient são EXTRAÍDAS da migration real da E5 pelo script da prova, não copiadas aqui.)
do $$ begin if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if; end $$;
grant usage on schema public, private to service_role;
create table if not exists public.notifications (id uuid primary key default gen_random_uuid(), patient_id uuid not null references public.patients(id), type text not null, title text not null, body text not null, read_at timestamptz, created_at timestamptz not null default now());
create table public.communication_log (
  id uuid primary key default gen_random_uuid(), clinic_id uuid not null references public.clinics(id) on delete cascade, patient_id uuid not null references public.patients(id) on delete cascade,
  channel text not null check (channel in ('app','email')), source text not null check (source in ('manual','care','secretary','reminder')), ref_id uuid,
  subject text not null, body text not null, to_email text, status text not null check (status in ('pending','sent','simulated','failed')), error text, provider_id text,
  administrative boolean not null default false, created_by_profile_id uuid, created_at timestamptz not null default clock_timestamp(), finished_at timestamptz);
create table public.exam_orders (id uuid primary key default gen_random_uuid(), clinic_id uuid not null references public.clinics(id) on delete cascade, patient_id uuid not null references public.patients(id) on delete cascade, title text, due_on date);
create table public.exam_order_items (id uuid primary key default gen_random_uuid(), order_id uuid not null references public.exam_orders(id) on delete cascade, clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade, name text not null, status text not null default 'pending' check (status in ('pending','received','dismissed')));
grant select on public.exam_orders, public.exam_order_items to authenticated;
create or replace function private.is_clinic_staff(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_clinic is not null and (private.is_clinic_admin(p_clinic)
    or exists(select 1 from public.professionals pr where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and coalesce(pr.status,'active') = 'active')) $$;
grant execute on function private.is_clinic_staff(uuid) to authenticated;
