-- Complementos para a prova SQL do cartão #2660 E3 (modelos de pedido de exame) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem DEPOIS de fin_local_stub + fin_e9_stub + FIN-E1..E9 e das funções tpl_* REAIS da E5 (extraídas da migration pelo script).
-- Aqui só o que o banco real já tem e o local não: pedido de exame da Secretária (exam_orders/items), brt_date e can_prescribe_for_patient.
do $$ begin if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if; end $$;
grant usage on schema public, private to service_role;
create table if not exists public.exam_orders (
  id uuid primary key default gen_random_uuid(), clinic_id uuid not null references public.clinics(id) on delete cascade, patient_id uuid not null references public.patients(id) on delete cascade,
  title text check (title is null or char_length(btrim(title)) between 1 and 80), due_on date, created_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists public.exam_order_items (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references public.exam_orders(id) on delete cascade, clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade, name text not null check (char_length(btrim(name)) between 1 and 80),
  status text not null default 'pending' check (status in ('pending','received','dismissed')), position int not null default 0, received_at timestamptz, received_by_profile_id uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create unique index if not exists exam_order_items_unique_name on public.exam_order_items (order_id, lower(btrim(name)));
grant select on public.exam_orders, public.exam_order_items to authenticated;
create or replace function private.brt_date(p_ts timestamptz) returns date language sql immutable set search_path = '' as $$ select (p_ts at time zone 'America/Sao_Paulo')::date $$;
-- no banco real: profissional comum vinculado ao paciente OU admin da clínica. Aqui: o mesmo acesso que os documentos já exigem.
create or replace function private.can_prescribe_for_patient(p_patient uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_access_patient(p_patient) $$;
grant execute on all functions in schema private to authenticated;
create or replace function private.clinic_is_operational(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.clinics c where c.id = p_clinic) $$;
grant execute on function private.clinic_is_operational(uuid) to authenticated;
