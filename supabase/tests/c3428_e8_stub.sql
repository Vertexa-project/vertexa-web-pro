-- Stub para a prova SQL do plano integrado (#3428 C15), depois da cadeia da E5. NÃO vai para produção.
alter table public.clinical_encounters add column if not exists final_fields jsonb;
alter table public.care_milestones add column if not exists encounter_id uuid references public.clinical_encounters(id) on delete set null;
create table public.clinical_encounter_items (
  id uuid primary key default gen_random_uuid(), encounter_id uuid not null references public.clinical_encounters(id) on delete cascade,
  kind text not null, position int not null default 1, text text not null, patient_visible boolean not null default false,
  created_at timestamptz not null default clock_timestamp());
