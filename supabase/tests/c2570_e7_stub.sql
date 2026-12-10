-- Complemento da prova SQL do cartão #2570 E7 (documentos ao paciente) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem DEPOIS do c2660_e3_stub: o banco real tem appointments.ends_at; o stub da E4 só tinha starts_at.
alter table public.appointments add column if not exists ends_at timestamptz;
grant select on public.appointments to authenticated;
-- no banco real o atendimento clínico tem início e fim
alter table public.clinical_encounters add column if not exists started_at timestamptz not null default now();
alter table public.clinical_encounters add column if not exists ended_at timestamptz;
