-- Complementos para a prova SQL do cartão #2577 (WhatsApp CRM) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem DEPOIS de fin_local_stub.sql. Aqui: service_role, papéis do financeiro, cadastro importado de pacientes, catálogo de planos/contratos
-- (mesmas colunas usadas pela migration), is_platform_admin, storage.buckets e unicidade do log de migrations.
do $$ begin if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if; end $$;
grant usage on schema public, private to service_role;
alter table public.schema_migration_log add constraint schema_migration_log_version_key unique (version);
alter table public.profiles add column role text not null default 'professional';
alter table public.professionals add column type text not null default 'other';
create table public.clinic_staff_roles (id uuid primary key default gen_random_uuid(), clinic_id uuid not null references public.clinics(id) on delete cascade,
  professional_id uuid not null references public.professionals(id) on delete cascade, role text not null check (role in ('gestor','financeiro','recepcao','estoquista')), unique (professional_id, role));
create table public.patient_import_origin (patient_id uuid primary key references public.patients(id) on delete cascade, clinic_id uuid not null references public.clinics(id) on delete cascade,
  phone text, phone_key text, imported_at timestamptz not null default now());
create table private.billing_plans (id uuid primary key default gen_random_uuid(), code text not null unique, display_name text not null, sort_order int not null, status text not null);
create table private.billing_plan_versions (id uuid primary key default gen_random_uuid(), plan_id uuid not null references private.billing_plans(id), version int not null default 1);
create table private.billing_commercial_contracts (id uuid primary key default gen_random_uuid(), clinic_id uuid not null references public.clinics(id), plan_version_id uuid not null references private.billing_plan_versions(id),
  contracted_price_cents integer not null default 0, contracted_currency text not null default 'BRL', billing_cycle text not null default 'monthly',
  status text not null, effective_from timestamptz not null, effective_until timestamptz);
create unique index on private.billing_commercial_contracts (clinic_id) where status = 'active';
insert into private.billing_plans (code, display_name, sort_order, status) values ('pulse','Pulse',10,'active'),('sync','Sync',20,'active'),('apex','Apex',30,'active');
insert into private.billing_plan_versions (plan_id) select id from private.billing_plans;
create function private.is_platform_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(current_setting('request.jwt.claims', true)::jsonb->>'platform', '') = 'yes' $$;
create schema if not exists storage;
create table storage.buckets (id text primary key, name text not null, public boolean not null default false);
grant execute on all functions in schema private to authenticated;
