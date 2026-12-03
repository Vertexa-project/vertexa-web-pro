-- Stub MÍNIMO da prova SQL da Entrega 5 das Expedições (painel, Quadro #2280) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem DEPOIS dos stubs E1..E4 e das migrations reais E1..E4. Acrescenta: o schema storage (buckets/objects com RLS, como o do Supabase),
-- private.storage_object_clinic (a mesma da migration wp_clinic_brand_a) e um ADMIN só da Clínica C (Cadu), para provar que admin de uma clínica não liga a outra.
create schema if not exists storage;
create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid, metadata jsonb);
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated; grant select, insert, update, delete on storage.objects to authenticated;
create function private.storage_object_clinic(p_name text) returns uuid language sql immutable set search_path = '' as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then split_part(p_name, '/', 1)::uuid end $$;
grant execute on function private.storage_object_clinic(text) to authenticated;
insert into public.profiles (id, auth_user_id, full_name, status) values ('00000000-0000-0000-0000-0000000000d8', gen_random_uuid(), 'Cadu Admin C', 'active');
insert into public.professionals (id, profile_id, clinic_id, status, clinic_role) values
 ('00000000-0000-0000-0000-0000000000e8', '00000000-0000-0000-0000-0000000000d8', '00000000-0000-0000-0000-00000000cc01', 'active', 'admin');
