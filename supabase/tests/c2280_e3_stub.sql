-- Stub MÍNIMO da prova SQL da Entrega 3 das Expedições (Cordada, Quadro #2280) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem DEPOIS de fin_local_stub + c2280_e1_stub + c2280_e2_stub + migrations reais (sequência, E1, E2). Só acrescenta pacientes COM login na Clínica QA:
-- Cao (leader), Duda, Edu, Fê, Gabi e Hugo, cada um com 2 refeições no plano (1 registro = dia cumprido, regra da sequência).
insert into public.profiles (id, auth_user_id, full_name, status) values
 ('00000000-0000-0000-0000-0000000000c5', gen_random_uuid(), 'Carlos Ornelas', 'active'), ('00000000-0000-0000-0000-0000000000c6', gen_random_uuid(), 'Duda Vasconcelos', 'active'),
 ('00000000-0000-0000-0000-0000000000c7', gen_random_uuid(), 'Eduardo Pimenta', 'active'), ('00000000-0000-0000-0000-0000000000c8', gen_random_uuid(), 'Fernanda Lacerda', 'active'),
 ('00000000-0000-0000-0000-0000000000c9', gen_random_uuid(), 'Gabriela Moraes', 'active'), ('00000000-0000-0000-0000-0000000000ca', gen_random_uuid(), 'Hugo Siqueira', 'active');
insert into public.patients (id, profile_id, clinic_id)
select ('00000000-0000-0000-0000-0000000000f' || n)::uuid, ('00000000-0000-0000-0000-0000000000c' || n)::uuid, '0772a4aa-bf03-482b-8512-ea6557f06a04' from unnest(array['5','6','7','8','9']) n;
insert into public.patients (id, profile_id, clinic_id) values ('00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-0000000000ca', '0772a4aa-bf03-482b-8512-ea6557f06a04');
do $$ declare np uuid; pid uuid;
begin
  foreach pid in array array['00000000-0000-0000-0000-0000000000f5','00000000-0000-0000-0000-0000000000f6','00000000-0000-0000-0000-0000000000f7',
                             '00000000-0000-0000-0000-0000000000f8','00000000-0000-0000-0000-0000000000f9','00000000-0000-0000-0000-0000000000fa']::uuid[] loop
    np := gen_random_uuid();
    insert into public.nutrition_plans (id, patient_id) values (np, pid);
    insert into public.meals (nutrition_plan_id, time, name, order_index) values (np, '08:00', 'Café', 1), (np, '12:00', 'Almoço', 2);
  end loop;
end $$;
