-- Stub MÍNIMO da prova SQL do cartão 2575 (diário alimentar) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem DEPOIS de fin_local_stub.sql, c2055_e1_stub.sql e c2055_e4_stub.sql. Aqui: as colunas de meal_logs que a produção já tem (patient_id, consumed_on),
-- storage.objects com RLS e o parser de pasta private.storage_object_patient (mesma regra da migration 20260720090000).
alter table public.meal_logs add column patient_id uuid references public.patients(id) on delete cascade, add column consumed_on date not null default current_date,
  add column source text default 'app';
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
grant select, insert, delete on storage.objects to authenticated;
create function private.storage_object_patient(p_name text) returns uuid language sql immutable set search_path = '' as $$
  select case when p_name like '%/%' and split_part(p_name, '/', 1) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then split_part(p_name, '/', 1)::uuid end $$;
grant execute on function private.storage_object_patient(text) to authenticated;
do $$ begin if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if; end $$;
grant usage on schema storage to authenticated;
grant select on storage.buckets to authenticated;
