-- Stub MÍNIMO da prova SQL do cartão #3183 (guia de IC) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem DEPOIS de fin_local_stub.sql e c2055_e1_stub.sql (equipes: a1 admin, a2 educador físico, a3 Recepção, a4 nutricionista, a5 Financeiro, a6 gestor; clínica B; e1 Mariana, e2 Camila, e3 Beto).
-- Aqui: as tabelas e colunas que a migration lê (com as colunas das migrations reais) e os helpers de acesso com a MESMA regra dos reais.
alter table public.profiles add column email text;
alter table public.patients add column birth_date date, add column sex text, add column goal text;

create table public.weight_logs (id uuid primary key default gen_random_uuid(), patient_id uuid not null references public.patients(id) on delete cascade, weight_kg numeric not null, measured_at timestamptz not null default now());
create table public.body_assessments (id uuid primary key default gen_random_uuid(), patient_id uuid references public.patients(id) on delete cascade, assessed_at date default current_date, weight numeric);
create table public.med_items (id uuid primary key default gen_random_uuid(), clinic_id uuid not null, patient_id uuid not null references public.patients(id) on delete cascade, name text not null,
  name_key text generated always as (lower(btrim(regexp_replace(name, '\s+', ' ', 'g')))) stored, kind text not null default 'medication', status text not null default 'active', current_version_id uuid);
create table public.med_prescription_versions (id uuid primary key default gen_random_uuid(), item_id uuid not null references public.med_items(id) on delete cascade, patient_id uuid not null,
  version int not null default 1, dose numeric(12,3), unit text, route text, frequency text, valid_from date, valid_to date);
create table public.appointments (id uuid primary key default gen_random_uuid(), clinic_id uuid, patient_id uuid references public.patients(id) on delete set null, title text not null, starts_at timestamptz not null,
  status text not null default 'confirmado', canceled_at timestamptz);
create table public.care_milestones (id uuid primary key default gen_random_uuid(), patient_id uuid not null references public.patients(id) on delete cascade, title text not null, kind text not null, due_on date not null, status text not null default 'planned');
create table public.wa_connections (clinic_id uuid primary key references public.clinics(id) on delete cascade, display_phone text, status text not null default 'disconnected');
create table public.clinical_encounters (id uuid primary key default gen_random_uuid(), clinic_id uuid, patient_id uuid not null references public.patients(id) on delete cascade, status text not null default 'rascunho',
  started_at timestamptz not null default now(), finalized_at timestamptz, final_fields jsonb);
create table public.patient_import_origin (patient_id uuid primary key references public.patients(id) on delete cascade, phone text, cpf_key text);

-- mesma regra do helper real (E1 do #2055): equipe clínica = admin ou profissional ativo sem papel só administrativo
create function private.library_clinical_staff(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_clinic is not null and (
    private.is_clinic_admin(p_clinic)
    or exists (
      select 1 from public.professionals pr
       where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active'
         and not exists (select 1 from public.clinic_staff_roles r where r.professional_id = pr.id and r.clinic_id = p_clinic and r.role in ('recepcao','financeiro','estoquista'))))
$$;
-- aproximação MAIS FROUXA do helper real (E5 do #2055, que também barra papéis administrativos): admin da clínica ou profissional ativo da clínica do paciente
create function private.clinical_can_access_patient(p_patient uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_patient is not null and private.clinic_is_operational(private.patient_clinic(p_patient))
     and (private.is_clinic_admin(private.patient_clinic(p_patient)) or private.is_common_professional_of_patient(p_patient))   -- sem o filtro de papel: guide_can_use é que barra Recepção e Financeiro
$$;
grant execute on all functions in schema private to authenticated;

-- clínica da Dra. Juliana (semeada) e um profissional nela
insert into public.profiles (id, auth_user_id, full_name, status) values ('00000000-0000-0000-0000-0000000000d1', gen_random_uuid(), 'Dra Teste', 'active');
insert into public.clinics (id, name, owner_profile_id) values ('bb9c8385-e259-4a5d-b853-47ea9baab2c5', 'Clínica da Dra (teste)', '00000000-0000-0000-0000-0000000000d1');
update public.profiles set email = 'mariana@exemplo.com' where id = '00000000-0000-0000-0000-0000000000e1';
