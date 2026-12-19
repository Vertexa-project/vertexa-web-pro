-- Stub MÍNIMO da prova SQL do cartão 3429 (plano alimentar 5.1) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem DEPOIS dos stubs do 2575: acrescenta o que a retenção de fotos lê em storage.objects (created_at).
alter table storage.objects add column if not exists created_at timestamptz not null default now();
-- Em produção o paciente já grava e apaga as próprias marcas (RLS de meal_logs); aqui só o mínimo para a prova do "Desfazer".
alter table public.meal_logs add column if not exists consumed_at timestamptz not null default now();   -- coluna que a produção já tem (conferida no banco)
alter table public.meal_logs enable row level security;
grant select, insert, delete on public.meal_logs to authenticated;
create policy meal_logs_stub_own on public.meal_logs for all to authenticated using (patient_id = private.current_patient_id()) with check (patient_id = private.current_patient_id());
