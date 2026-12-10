-- Stub MÍNIMO da prova SQL da Entrega 3 do cartão 2570 (página pública de agendamento) num Postgres LOCAL descartável. NÃO vai para produção.
-- Só o que a E3 lê e que no banco real vem de outras migrations: profiles.email, patients.birth_date e patient_import_origin (celular dos pacientes importados).
alter table public.profiles add column if not exists email text;
alter table public.patients add column if not exists birth_date date;
create table if not exists public.patient_import_origin (
  patient_id uuid primary key references public.patients(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  phone text, phone_key text
);
create index if not exists patient_import_origin_phone_idx on public.patient_import_origin (clinic_id, phone_key) where phone_key is not null;
