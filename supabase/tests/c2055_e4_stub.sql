-- Stub MÍNIMO da prova SQL da Entrega 4 do cartão 2055 (simulador nutricional) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem DEPOIS de fin_local_stub.sql e c2055_e1_stub.sql (equipes, pacientes e helpers). Aqui: as tabelas do plano alimentar com as colunas do schema base e meal_logs (a migration 20261030090000 altera as duas).
create table public.nutrition_plans (id uuid primary key default gen_random_uuid(), patient_id uuid references public.patients(id) on delete cascade, professional_id uuid references public.professionals(id),
  title text not null, status text default 'active', created_at timestamptz default now());
create table public.meals (id uuid primary key default gen_random_uuid(), nutrition_plan_id uuid references public.nutrition_plans(id) on delete cascade, time text, name text, items text[], calories int, order_index int);
create table public.meal_logs (id uuid primary key default gen_random_uuid(), meal_id uuid references public.meals(id) on delete cascade);
