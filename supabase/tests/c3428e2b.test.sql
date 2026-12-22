-- Prova do C04 (Quadro #3428 E2): peso, adesão, VRI do período, exames, datas futuras, injetável e outra clínica recusada.
\set ON_ERROR_STOP 1
create table public.t_res (n serial, ok boolean, what text);
create function public.t(ok boolean, what text) returns void language sql security definer as $$ insert into public.t_res (ok, what) values (coalesce(ok,false), what) $$;
grant execute on function public.t(boolean, text) to authenticated;
create function public.brt() returns date language sql stable as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;
grant execute on function public.brt() to authenticated;
-- A = clínica do teste, B = outra clínica
insert into public.profiles (id, auth_user_id, full_name) values
 ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000a1','Pro A'),
 ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000b1','Pro B'),
 ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000c1','Paciente Teste');
insert into public.clinics values ('10000000-0000-0000-0000-00000000000a','A'), ('10000000-0000-0000-0000-00000000000b','B');
insert into public.professionals (id, profile_id, clinic_id, clinic_role) values
 (gen_random_uuid(),'00000000-0000-0000-0000-0000000000a1','10000000-0000-0000-0000-00000000000a','admin'),
 (gen_random_uuid(),'00000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-00000000000b','admin');
insert into public.patients (id, profile_id, clinic_id, start_weight, current_weight) values
 ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-00000000000a', 90, 89),
 ('20000000-0000-0000-0000-000000000002',null,'10000000-0000-0000-0000-00000000000a', 70, 69);
-- peso: bio antiga, app válida, avaliação mais nova, pendente e recusada depois (não contam)
insert into public.body_assessments (patient_id, assessed_at, weight) values
 ('20000000-0000-0000-0000-000000000001', brt()-20, 88), ('20000000-0000-0000-0000-000000000001', brt()-3, 83.5);
insert into public.weight_logs (patient_id, weight_kg, measured_at, review_status) values
 ('20000000-0000-0000-0000-000000000001', 85, now()-interval '10 days', 'ok'),
 ('20000000-0000-0000-0000-000000000001', 60, now()-interval '2 days', 'pending'),
 ('20000000-0000-0000-0000-000000000001', 61, now()-interval '1 days', 'rejected');
-- treino: 6 dias (A a F) publicado há 13 dias (14 dias de janela); 4 treinos feitos
insert into public.workout_plans (id, patient_id, title, published_at, week_blocks) values
 ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','ABCDEF', now()-interval '13 days', '[{"kind":"cardio","name":"Caminhada","times_per_week":3}]');
insert into public.workouts (id, workout_plan_id, letter, name, day_index)
 select ('31000000-0000-0000-0000-00000000000'||i)::uuid, '30000000-0000-0000-0000-000000000001', chr(64+i), 'Treino '||chr(64+i), i from generate_series(1,6) i;
insert into public.workout_exercises (workout_id, name) select id, 'x' from public.workouts;
insert into public.workout_session_logs (patient_id, workout_id, performed_on, completed_at, total_duration_min)
 select '20000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', brt()-i, now(), 45 from generate_series(1,4) i;
-- dieta: 3 refeições há 9 dias; 6 marcações
insert into public.nutrition_plans (id, patient_id, title, created_at) values ('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','P', now()-interval '9 days');
insert into public.meals (id, nutrition_plan_id, name, calories, order_index)
 select ('41000000-0000-0000-0000-00000000000'||i)::uuid, '40000000-0000-0000-0000-000000000001', 'R'||i, 500, i from generate_series(1,3) i;
insert into public.meal_logs (patient_id, meal_id, consumed_on)
 select '20000000-0000-0000-0000-000000000001', ('41000000-0000-0000-0000-00000000000'||m)::uuid, brt()-d from generate_series(1,3) m, generate_series(1,2) d;
-- suplemento sem marcação nenhuma
insert into public.supplements (patient_id, name, created_at) values ('20000000-0000-0000-0000-000000000001','S', now()-interval '30 days');
insert into public.adherence_snapshots (patient_id, score, level, calculated_at) values
 ('20000000-0000-0000-0000-000000000001', 72, 'moderada', now()-interval '40 days'), ('20000000-0000-0000-0000-000000000001', 92, 'alta', now());
insert into public.patient_documents (patient_id, uploaded_by_role, kind, title, file_path, uploaded_at) values
 ('20000000-0000-0000-0000-000000000001','professional','exam','Unknown 30.pdf','x/1.pdf', now()-interval '1 day');

set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000a1"}', false);
select t((select weight_kg = 83.5 and source = 'assessment' and start_kg = 88 from public.patient_current_weights(array['20000000-0000-0000-0000-000000000001'::uuid])), 'peso atual = avaliação mais recente; pendente e recusada fora');
select t((select weight_kg = 85 from public.patient_current_weights(array['20000000-0000-0000-0000-000000000001'::uuid], brt()-5)), 'peso até a data: vale o app');
select t((select weight_kg = 70 and source = 'registration' from public.patient_current_weights(array['20000000-0000-0000-0000-000000000002'::uuid])), 'sem série: cadastro');
select t((select previsto = 12 and feito = 4 and percentual = 33 and dias_periodo = 14 from public.patient_adherence('20000000-0000-0000-0000-000000000001', brt()-27, brt()) where area='treino'), 'treino: 6 por semana desde a publicação (14 dias) = 12; 4 feitos = 33%');
select t((select previsto = 6 and feito = 0 and percentual is null from public.patient_adherence('20000000-0000-0000-0000-000000000001', brt()-27, brt()) where area='cardio'), 'cardio previsto sem registro: não registrado');
select t((select previsto = 30 and feito = 6 and percentual = 20 from public.patient_adherence('20000000-0000-0000-0000-000000000001', brt()-27, brt()) where area='dieta'), 'dieta: 3 refeições x 10 dias');
select t((select previsto = 28 and feito = 0 and percentual is null from public.patient_adherence('20000000-0000-0000-0000-000000000001', brt()-27, brt()) where area='suplementos'), 'suplemento sem marcação: não registrado');
select t((select previsto = 0 and percentual is null from public.patient_adherence('20000000-0000-0000-0000-000000000001', brt()-27, brt()) where area='remedios'), 'remédios sem previsão');
select t((select bool_and(previsto = 0 and percentual is null) from public.patient_adherence('20000000-0000-0000-0000-000000000002', brt()-27, brt())), 'sem plano: nada de 0%');
create temp table rep as select public.export_patient_report('20000000-0000-0000-0000-000000000001', brt()-27, brt(),
  array['identity','weight','anthropometry','workout_plan','nutrition_plan','supplements','adherence','recovery','workout_execution','documents','appointments','photos','achievements','timeline','hydration','supplement_intakes','sleep']) j;
select t((select (j->'patient'->>'current_weight')::numeric = 83.5 from rep), 'relatório: mesmo peso atual do painel');
select t((select jsonb_array_length(j->'sections'->'weight') = 3 and not (j->'sections'->'weight')::text like '%"weight_kg": 60%' from rep), 'relatório: pesagens que contam + avaliações');
select t((select (j->'sections'->'adherence'->>'score')::int = 92 and jsonb_array_length(j->'sections'->'adherence'->'areas') = 5 from rep), 'relatório: VRI atual e adesão por área');
select t((select (x->>'feito')::int = 4 and (x->>'previsto')::int = 12 from rep, jsonb_array_elements(j->'sections'->'adherence'->'areas') x where x->>'area'='treino'), 'relatório: mesma adesão do app e painel');
select t((select (j->'sections'->'documents'->0->>'title') = 'Exame sem nome' from rep), 'relatório: exame antigo sem nome, nunca o arquivo');
select t((select (public.export_patient_report('20000000-0000-0000-0000-000000000001', brt()-60, brt()-30, array['adherence'])->'sections'->'adherence'->>'score')::int = 72), 'VRI do período = último cálculo até a data final');
select t((select (r->>'peso_atual')::numeric = 83.5 from jsonb_array_elements(public.export_patients('10000000-0000-0000-0000-00000000000a', array['medidas'], 'backup', 'teste local')->'rows') r where r->>'nome' = 'Paciente Teste'), 'exportação da base: mesmo peso');
-- o próprio paciente vê os mesmos números
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000c1"}', false);
select t((select weight_kg = 83.5 from public.patient_current_weights(array['20000000-0000-0000-0000-000000000001'::uuid])), 'app: mesmo peso');
select t((select feito = 4 and previsto = 12 from public.patient_adherence('20000000-0000-0000-0000-000000000001', brt()-27, brt()) where area='treino'), 'app: mesma adesão');
-- outra clínica
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000b1"}', false);
select t((select count(*) = 0 from public.patient_current_weights(array['20000000-0000-0000-0000-000000000001'::uuid])), 'outra clínica: sem peso');
do $$ begin perform public.patient_adherence('20000000-0000-0000-0000-000000000001', brt()-6, brt()); perform public.t(false, 'outra clínica: adesão recusada');
exception when insufficient_privilege then perform public.t(true, 'outra clínica: adesão recusada'); end $$;
do $$ begin perform public.export_patient_report('20000000-0000-0000-0000-000000000001', brt()-6, brt(), array['identity']); perform public.t(false, 'outra clínica: relatório recusado');
exception when insufficient_privilege then perform public.t(true, 'outra clínica: relatório recusado'); end $$;
reset role;

-- datas futuras: só gravação nova
do $$ begin insert into public.weight_logs (patient_id, weight_kg, measured_at) values ('20000000-0000-0000-0000-000000000001', 80, now()+interval '2 days'); perform public.t(false,'peso futuro recusado');
exception when invalid_parameter_value then perform public.t(true,'peso futuro recusado'); end $$;
do $$ begin insert into public.body_assessments (patient_id, assessed_at, weight) values ('20000000-0000-0000-0000-000000000001', public.brt()+1, 80); perform public.t(false,'avaliação futura recusada');
exception when invalid_parameter_value then perform public.t(true,'avaliação futura recusada'); end $$;
alter table public.body_assessments disable trigger c3428_no_future;
insert into public.body_assessments (id, patient_id, assessed_at) values ('50000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002', brt()+30);
alter table public.body_assessments enable trigger c3428_no_future;
update public.body_assessments set method = 'manual' where id = '50000000-0000-0000-0000-000000000001';
select t((select method = 'manual' from public.body_assessments where id = '50000000-0000-0000-0000-000000000001'), 'linha antiga com data futura continua editável');

-- injetável semanal: previstas em -7 (hoje confirmada com atraso), +0, +7, +14
insert into public.med_items (id, clinic_id, patient_id, name) values ('60000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-00000000000a','20000000-0000-0000-0000-000000000001','Inj');
insert into public.med_schedules (id, clinic_id, patient_id, item_id, interval_kind, interval_n, anchor_on, generated_until) values ('61000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-00000000000a','20000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001','weekly',1,brt()-7,brt()+14);
insert into public.med_applications (id, clinic_id, patient_id, item_id, schedule_id, scheduled_on)
 select ('62000000-0000-0000-0000-00000000000'||i)::uuid, '10000000-0000-0000-0000-00000000000a','20000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001','61000000-0000-0000-0000-000000000001', brt()-7 + 7*(i-1) from generate_series(1,4) i;
insert into public.med_reminders (application_id, audience, due_on) select id, 'professional', scheduled_on - 7 from public.med_applications;
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000a1"}', false);
select t((select (public.med_overview('20000000-0000-0000-0000-000000000001')->'items'->0->>'missing_last_date')::boolean), 'sem última data: pendência');
select public.med_confirm_application('62000000-0000-0000-0000-000000000001', brt()-2, 2.5, 'mg', 'clinic');
select t((select not (public.med_overview('20000000-0000-0000-0000-000000000001')->'items'->0->>'missing_last_date')::boolean), 'confirmada: sem pendência');
reset role;
select t((select array_agg(scheduled_on order by scheduled_on) = array[brt()+5, brt()+12, brt()+19] from public.med_applications where status = 'planned'), 'próximas contam da data realizada');
select t((select scheduled_on = brt()-7 and done_on = brt()-2 and dose = 2.5 from public.med_applications where status = 'done'), 'realizada intacta');
select t((select bool_and(r.due_on = a.scheduled_on - 7) from public.med_reminders r join public.med_applications a on a.id = r.application_id where a.status='planned'), 'avisos acompanham');
set role authenticated;
select t((select feito = 1 from public.patient_adherence('20000000-0000-0000-0000-000000000001', brt()-27, brt()) where area='remedios'), 'remédios: aplicação feita conta');
reset role;

-- adesão semanal do snapshot: previsto do plano, nula sem plano
select private.recompute_adherence_for('20000000-0000-0000-0000-000000000001');
select private.recompute_adherence_for('20000000-0000-0000-0000-000000000002');
select t((select weekly_completion_rate = 67 from public.adherence_snapshots where patient_id='20000000-0000-0000-0000-000000000001' order by calculated_at desc limit 1), 'semanal: 4 de 6 = 67% (não 4 de 5)');
select t((select weekly_completion_rate is null from public.adherence_snapshots where patient_id='20000000-0000-0000-0000-000000000002' order by calculated_at desc limit 1), 'semanal sem plano: nula');

-- envio de exame pelo paciente (chamada antiga de 5 argumentos e nova)
insert into public.pre_consultas (id, patient_id) values ('70000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001');
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000c1"}', false);
select public.attach_pre_consulta_file('70000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001/pre-consulta/a.pdf','a.pdf','application/pdf',10);
select public.attach_pre_consulta_file('70000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001/pre-consulta/b.pdf','b.pdf','application/pdf',10,'Hemograma', brt()-4);
reset role;
select t((select exam_name = 'Hemograma' and title = 'Hemograma' and exam_date = brt()-4 from public.patient_documents where file_path like '%b.pdf'), 'envio com nome e data');

select what from public.t_res where not ok order by n;
select count(*) || '|' || count(*) filter (where not ok) from public.t_res;
