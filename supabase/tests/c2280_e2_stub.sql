-- Stub MÍNIMO da prova SQL da Entrega 2 (Selos e Medalhas, Quadro #2280) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem DEPOIS de fin_local_stub + c2280_e1_stub + migrations reais (sequência e E1). Só acrescenta o que a E2 lê além da E1.
alter table public.patients add column if not exists start_date date default current_date;
create table public.care_milestones (id uuid primary key default gen_random_uuid(), patient_id uuid not null references public.patients(id) on delete cascade,
  kind text not null, status text not null default 'planned', due_on date not null, done_at timestamptz);
-- Pacientes só de regra (sem login; chamados por private.expedition_award como dono). Todos na Clínica QA.
insert into public.patients (id, clinic_id) select ('00000000-0000-0000-0000-0000000000' || n)::uuid, '0772a4aa-bf03-482b-8512-ea6557f06a04'
  from unnest(array['d1','d2','d3','d4','d5','d6','d7','d8','d9','da']) n;
-- Dani (d1): plano com 5 refeições para "Prato em Dia".
do $$ declare np uuid := gen_random_uuid(); i int;
begin
  insert into public.nutrition_plans (id, patient_id) values (np, '00000000-0000-0000-0000-0000000000d1');
  for i in 1..5 loop insert into public.meals (nutrition_plan_id, time, name, order_index) values (np, (5 + i * 3) || ':00', 'Refeição ' || i, i); end loop;
end $$;
