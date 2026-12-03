-- Stub MÍNIMO da prova SQL da Entrega 4 das Expedições (Mural, Quadro #2280) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem DEPOIS de fin_local_stub + stubs E1/E2/E3 + migrations reais (E1..E3). Acrescenta: clinic_staff_roles (como no banco real, Financeiro E1) e a EQUIPE:
-- Admin QA (clinic_role admin), Prof QA (clínico, sem papel), Recepção QA, Financeiro QA, Gestor QA, Prof C (clínico da Clínica C) e a paciente Dani (Clínica C).
create table public.clinic_staff_roles (id uuid primary key default gen_random_uuid(), clinic_id uuid not null references public.clinics(id), professional_id uuid not null references public.professionals(id),
  role text not null, all_units boolean not null default true, unit_ids uuid[] not null default '{}');
grant select on public.clinic_staff_roles to authenticated;
insert into public.profiles (id, auth_user_id, full_name, status) values
 ('00000000-0000-0000-0000-0000000000d1', gen_random_uuid(), 'Marta Admin QA', 'active'), ('00000000-0000-0000-0000-0000000000d2', gen_random_uuid(), 'Dr. Paulo Clínico QA', 'active'),
 ('00000000-0000-0000-0000-0000000000d3', gen_random_uuid(), 'Rita Recepção QA', 'active'), ('00000000-0000-0000-0000-0000000000d4', gen_random_uuid(), 'Fábio Financeiro QA', 'active'),
 ('00000000-0000-0000-0000-0000000000d5', gen_random_uuid(), 'Gilda Gestora QA', 'active'), ('00000000-0000-0000-0000-0000000000d6', gen_random_uuid(), 'Dra. Cláudia Clínica C', 'active'),
 ('00000000-0000-0000-0000-0000000000d7', gen_random_uuid(), 'Daniela Moreira', 'active');
insert into public.professionals (id, profile_id, clinic_id, status, clinic_role) values
 ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', '0772a4aa-bf03-482b-8512-ea6557f06a04', 'active', 'admin'),
 ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000d2', '0772a4aa-bf03-482b-8512-ea6557f06a04', 'active', 'member'),
 ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000d3', '0772a4aa-bf03-482b-8512-ea6557f06a04', 'active', 'member'),
 ('00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000d4', '0772a4aa-bf03-482b-8512-ea6557f06a04', 'active', 'member'),
 ('00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-0000000000d5', '0772a4aa-bf03-482b-8512-ea6557f06a04', 'active', 'member'),
 ('00000000-0000-0000-0000-0000000000e6', '00000000-0000-0000-0000-0000000000d6', '00000000-0000-0000-0000-00000000cc01', 'active', 'member');
insert into public.clinic_staff_roles (clinic_id, professional_id, role) values
 ('0772a4aa-bf03-482b-8512-ea6557f06a04', '00000000-0000-0000-0000-0000000000e3', 'recepcao'),
 ('0772a4aa-bf03-482b-8512-ea6557f06a04', '00000000-0000-0000-0000-0000000000e4', 'financeiro'),
 ('0772a4aa-bf03-482b-8512-ea6557f06a04', '00000000-0000-0000-0000-0000000000e5', 'gestor');
insert into public.patients (id, profile_id, clinic_id) values ('00000000-0000-0000-0000-0000000000fb', '00000000-0000-0000-0000-0000000000d7', '00000000-0000-0000-0000-00000000cc01');
