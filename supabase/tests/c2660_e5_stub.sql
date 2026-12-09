-- Stub MÍNIMO para a prova SQL da Entrega 5 (Quadro #2660) num Postgres LOCAL descartável. NÃO vai para produção.
-- clinical_encounters real é grande; a E5 só precisa de id + patient_id para a chave estrangeira e a checagem de dono.
create table public.clinical_encounters (id uuid primary key default gen_random_uuid(), patient_id uuid not null references public.patients(id) on delete cascade);
