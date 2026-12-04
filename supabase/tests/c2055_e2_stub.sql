-- Stub MÍNIMO da prova SQL da Entrega 2 do cartão 2055 (semana de treinamento) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem DEPOIS de c2055_e1_stub.sql: completa workouts/workout_exercises (colunas que a semana lê) e cria as tabelas de plano, eventos, cardio e descanso com as colunas reais.
create table public.workout_plans (id uuid primary key default gen_random_uuid(), patient_id uuid references public.patients(id) on delete cascade, title text not null default 'Plano',
  created_at timestamptz default now(), is_draft boolean not null default false, published_at timestamptz);
alter table public.workouts add column workout_plan_id uuid references public.workout_plans(id) on delete cascade, add column letter text, add column name text not null default 'Treino', add column day_index int;
alter table public.workout_exercises add column workout_id uuid references public.workouts(id) on delete cascade, add column name text not null default 'Ex', add column sets int;
create table public.activity_events (id uuid primary key default gen_random_uuid(), patient_id uuid references public.patients(id) on delete cascade, type text not null, payload jsonb, created_at timestamptz default now());
create table public.activity_sessions (id uuid primary key default gen_random_uuid(), patient_id uuid not null references public.patients(id) on delete cascade, modality text not null, duration_min int not null,
  calories int, source text not null default 'manual', performed_at timestamptz not null default now(), created_at timestamptz not null default now());
create index activity_sessions_patient_performed_idx on public.activity_sessions (patient_id, performed_at desc);
create table public.rest_days (id uuid primary key default gen_random_uuid(), patient_id uuid not null references public.patients(id) on delete cascade, rest_on date not null, created_at timestamptz not null default now(), unique (patient_id, rest_on));
