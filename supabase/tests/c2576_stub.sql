-- Complementos para a prova SQL do cartão #2576 (resumo por IA) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem DEPOIS de fin_local_stub + p6_stub + a8_stub (equipes, pacientes, vínculos, clinical_can_access_patient). Aqui: service_role e as tabelas que a leitura consulta.
do $$ begin if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if; end $$;
grant usage on schema public, private to service_role;
create table public.pre_consultas (id uuid primary key default gen_random_uuid(), clinic_id uuid not null references public.clinics(id), patient_id uuid not null references public.patients(id) on delete cascade,
  status text not null default 'enviada', questions jsonb not null default '[]', answers jsonb not null default '{}', sent_at timestamptz not null default now(), draft_saved_at timestamptz, answered_at timestamptz);
create table public.pre_consulta_files (id uuid primary key default gen_random_uuid(), pre_consulta_id uuid not null references public.pre_consultas(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade, document_id uuid not null unique references public.patient_documents(id) on delete cascade, created_at timestamptz not null default now());
create table public.clinical_encounters (id uuid primary key default gen_random_uuid(), clinic_id uuid not null references public.clinics(id), patient_id uuid not null references public.patients(id) on delete cascade,
  status text not null default 'rascunho', is_demo boolean not null default false, finalized_at timestamptz);
-- como em produção, o admin da clínica também tem linha em professionals (clinic_role = 'admin')
insert into public.professionals (id, profile_id, clinic_id, clinic_role) values
 ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000ca01', 'admin'),
 ('00000000-0000-0000-0000-0000000000eb', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000cb01', 'admin');
