-- Stub da prova SQL da C17 (#3428 E6): só o que a migração nova lê e que no banco real vem de outras migrações. NÃO vai para produção.
alter table public.profiles add column if not exists role text;
alter table public.profiles add column if not exists email text;
alter table public.patients add column if not exists birth_date date;
alter table public.patients add column if not exists start_date date;
create table public.patient_import_origin (patient_id uuid primary key references public.patients(id) on delete cascade, clinic_id uuid not null, phone text, phone_key text, cpf_key text);
create table public.ag_public_requests (id uuid primary key default gen_random_uuid(), clinic_id uuid not null, patient_id uuid references public.patients(id) on delete set null,
  phone text not null, status text not null default 'novo', linked_existing boolean not null default false, handled_by_profile_id uuid, created_at timestamptz not null default now());
create function private.identity_email_lock(p_email text) returns void language sql set search_path = '' as $$ select null::void $$;
create function private.billing_clinical_product_permitted(p_clinic uuid) returns boolean language sql stable as $$ select true $$;
alter table public.patients add column if not exists sex text, add column if not exists height_cm numeric, add column if not exists goal text,
  add column if not exists start_weight numeric, add column if not exists target_weight numeric;
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text);
