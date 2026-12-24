-- Prova da C16. Cada linha que falha aparece como FALHA; a última linha é "asserções|falhas".
create temp table t (ok boolean, msg text);
grant all on t to authenticated;
create function pg_temp.ok(c boolean, m text) returns void language sql as $$ insert into t values (coalesce(c, false), m) $$;
create function pg_temp.denied(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when insufficient_privilege then return true; end $$;
create function pg_temp.as_profile(p text) returns void language sql as $$ select set_config('app.profile', p, false); select null::void $$;

-- clínica c1: pa = paciente, dr = médica vinculada, rec = recepção vinculada, fin = financeiro vinculado, fora = médico sem vínculo
\set c '''c0000000-0000-0000-0000-000000000001'''
\set p '''a0000000-0000-0000-0000-000000000001'''
\set p2 '''a0000000-0000-0000-0000-000000000002'''
\set pa '''10000000-0000-0000-0000-000000000001'''
\set dr '''20000000-0000-0000-0000-000000000001'''
\set rec '''20000000-0000-0000-0000-000000000002'''
\set fin '''20000000-0000-0000-0000-000000000003'''
\set fora '''20000000-0000-0000-0000-000000000004'''
\set prdr '''30000000-0000-0000-0000-000000000001'''
insert into public.profiles values (:pa,'Paciente Sintético'),(:dr,'Dra. Teste'),(:rec,'Recepção Teste'),(:fin,'Financeiro Teste'),(:fora,'Dr. Fora');
insert into public.patients (id, clinic_id, profile_id) values (:p, :c, :pa), (:p2, :c, null);
insert into public.professionals values (:prdr,:c,:dr,'active',null),('30000000-0000-0000-0000-000000000002',:c,:rec,'active',null),
  ('30000000-0000-0000-0000-000000000003',:c,:fin,'active',null),('30000000-0000-0000-0000-000000000004',:c,:fora,'active',null);
insert into public.clinic_staff_roles values (:c,'30000000-0000-0000-0000-000000000002','recepcao'),(:c,'30000000-0000-0000-0000-000000000003','financeiro');
insert into public.professional_patient_links values (:prdr,:p,'active',false),(:prdr,:p2,'active',false),
  ('30000000-0000-0000-0000-000000000002',:p,'active',false),('30000000-0000-0000-0000-000000000003',:p,'active',false);

-- remédios: 100 doses previstas em 4 semanas vigentes há 40 dias, 3 marcadas (3%)
create temp table ids as select private.brt_date(now()) as hoje;
insert into public.supplements (id, patient_id, kind, starts_on)
  select ('50000000-0000-0000-0000-00000000000' || g)::uuid, :p, 'medication', hoje - 40 from ids, generate_series(1,4) g;
insert into public.supplement_intakes select '50000000-0000-0000-0000-000000000001', :p, hoje - g from ids, generate_series(1,3) g;

select pg_temp.as_profile(:dr);
create temp table w1 as select public.patient_week_points(:p) as j;
select pg_temp.ok((j->'strong') = 'null'::jsonb, '3% das doses não gera ponto forte') from w1;
select pg_temp.ok(j::text !~* 'excelente|constância|consistente', '3% das doses não gera elogio') from w1;
select pg_temp.ok(j->'improve'->>'area' = 'remedios', 'ponto a melhorar = remédios') from w1;
select pg_temp.ok(j->>'strong_empty' like 'Nas últimas 4 semanas%', 'diz que nenhuma área chegou a 80%') from w1;

-- sem nada: nunca 0% nem elogio
create temp table w0 as select public.patient_week_points(:p2) as j;
select pg_temp.ok((j->'vri') = 'null'::jsonb and (j->'streak') = 'null'::jsonb and (j->>'goals_total')::int = 0 and (j->'strong') = 'null'::jsonb and (j->'improve') = 'null'::jsonb, 'sem dado: tudo vazio') from w0;
select pg_temp.ok(j->>'strong_empty' like 'Ainda não há registro suficiente%' and j->>'improve_empty' like 'Ainda não há registro suficiente%', 'sem dado: diz que falta registro') from w0;
select pg_temp.ok(j::text not like '%0\%%', 'sem dado: nenhum 0%') from w0;

-- treino: plano de 4 treinos por semana publicado há 40 dias
insert into public.workout_plans (id, patient_id, published_at) select '60000000-0000-0000-0000-000000000001', :p, now() - interval '40 days';
insert into public.workouts (id, workout_plan_id) select ('61000000-0000-0000-0000-00000000000' || g)::uuid, '60000000-0000-0000-0000-000000000001' from generate_series(1,4) g;
insert into public.workout_exercises select id from public.workouts;
-- 12 de 16 (75%): não elogia
insert into public.workout_session_logs select :p, hoje - g, null, now() from ids, generate_series(0,11) g;
select pg_temp.ok((public.patient_week_points(:p)->'strong') = 'null'::jsonb, '75% em 4 semanas não elogia treino');
select private.recompute_adherence_for(:p);
select pg_temp.ok(not ('Treinos consistentes' = any(positive_factors)), 'sinal Treinos consistentes não sai com 75%') from public.adherence_snapshots where patient_id = :p order by calculated_at desc limit 1;
-- 13 de 16 (81%): elogia
insert into public.workout_session_logs select :p, hoje - 12, null, now() from ids;
create temp table w2 as select public.patient_week_points(:p) as j;
select pg_temp.ok(j->'strong'->>'area' = 'treino' and j->'strong'->>'text' like 'Treinos consistentes: 13 de 16%', '81% em 4 semanas elogia treino') from w2;
select pg_temp.ok((j->>'goals_total')::int = 2 and (j->>'goals_met')::int = 1, 'metas da semana: treino cumprido, remédios não') from w2;
select pg_temp.ok((j->>'vri') is not null and j->>'streak' = '3', 'VRI e sequência quando há registro') from w2;
select private.recompute_adherence_for(:p);
select pg_temp.ok('Treinos consistentes' = any(positive_factors), 'sinal Treinos consistentes sai com 81%') from public.adherence_snapshots where patient_id = :p order by calculated_at desc limit 1;
-- plano com menos de 4 semanas não elogia, mesmo com 100%
update public.workout_plans set published_at = now() - interval '10 days';
select pg_temp.ok((public.patient_week_points(:p)->'strong') = 'null'::jsonb, 'plano de 10 dias não elogia');
update public.workout_plans set published_at = now() - interval '40 days';

-- recado: recepção, financeiro e paciente não publicam; o da médica aparece com nome e data
set role authenticated;
select pg_temp.as_profile(:rec);
select pg_temp.ok(pg_temp.denied(format('select public.set_weekly_note(%L, current_date, ''oi'')', :p)), 'recepção não publica recado');
select pg_temp.ok(pg_temp.denied(format('select public.patient_week_points(%L)', :p)), 'recepção não lê o card');
select pg_temp.ok(pg_temp.denied(format('select public.consult_prep(%L)', :p)), 'recepção não abre o preparo');
select pg_temp.ok(pg_temp.denied(format('select public.clinical_prep_copy(%L, ''Preparo X 01'', ''Preparo X 01 t'')', :p)), 'recepção não copia');
select pg_temp.as_profile(:fin);
select pg_temp.ok(pg_temp.denied(format('select public.consult_prep(%L)', :p)), 'financeiro não abre o preparo');
select pg_temp.as_profile(:fora);
select pg_temp.ok(pg_temp.denied(format('select public.consult_prep(%L)', :p)), 'profissional sem vínculo não abre o preparo');
select pg_temp.as_profile(:pa);
select pg_temp.ok(pg_temp.denied(format('select public.consult_prep(%L)', :p)), 'paciente não abre o preparo');
select pg_temp.ok(pg_temp.denied(format('select public.clinical_prep_copy(%L, ''Preparo X 01'', ''Preparo X 01 t'')', :p)), 'paciente não copia');
select pg_temp.ok(pg_temp.denied(format('select public.set_weekly_note(%L, current_date, ''oi'')', :p)), 'paciente não publica recado');
select pg_temp.ok(pg_temp.denied(format('select public.patient_week_points(%L)', :p2)), 'paciente não lê o card de outro');
select pg_temp.ok((public.patient_week_points(:p)->>'goals_total')::int = 2, 'paciente lê o próprio card');
select pg_temp.ok((public.patient_week_points(:p)->'note') = 'null'::jsonb, 'sem recado publicado não há recado');
reset role;
insert into public.weekly_team_notes (patient_id, week_start, body, author_profile_id) select :p, date_trunc('week', hoje::timestamp)::date, 'Recado antigo da recepção', :rec from ids;
select pg_temp.as_profile(:pa);
select pg_temp.ok((public.patient_week_points(:p)->'note') = 'null'::jsonb, 'recado antigo de recepção não aparece');
set role authenticated;
select pg_temp.as_profile(:dr);
select public.set_weekly_note(:p, current_date, 'Ótima semana.');
select pg_temp.as_profile(:pa);
select pg_temp.ok(public.patient_week_points(:p)->'note'->>'author' = 'Dra. Teste' and public.patient_week_points(:p)->'note'->>'body' = 'Ótima semana.' and public.patient_week_points(:p)->'note'->>'date' is not null, 'recado da médica com nome e data');
reset role;
select pg_temp.ok(not has_function_privilege('anon', 'public.consult_prep(uuid)', 'execute') and not has_function_privilege('anon', 'public.patient_week_points(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.clinical_prep_copy(uuid,text,text)', 'execute') and not has_function_privilege('authenticated', 'private.week_points(uuid,date)', 'execute'), 'sem execução para anon nem direta');

-- preparo
insert into public.clinical_encounters (id, clinic_id, patient_id, professional_id, template_snapshot, status, started_at, finalized_at, final_fields, return_in_days)
values ('70000000-0000-0000-0000-000000000001', :c, :p, :prdr, '{"sections":[]}', 'finalizado', now() - interval '30 days', now() - interval '30 days', '{"objetivo.queixa_principal":{"value":"Cansaço"}}', 30);
insert into public.clinical_encounter_items values ('70000000-0000-0000-0000-000000000001','hipotese',1,'Hipótese sintética',null),('70000000-0000-0000-0000-000000000001','conduta',1,'Caminhar',null);
insert into public.clinical_agreement_sends (encounter_id, text) values ('70000000-0000-0000-0000-000000000001','Beber água');
insert into public.exam_orders (id, patient_id, document_id, created_at) values ('71000000-0000-0000-0000-000000000001', :p, gen_random_uuid(), now() - interval '30 days');
insert into public.exam_order_items values ('71000000-0000-0000-0000-000000000001','Hemograma','received',0,now()),('71000000-0000-0000-0000-000000000001','TSH','pending',1,null);
insert into public.patient_documents (patient_id, exam_name, exam_date) select :p, 'Hemograma', hoje - 2 from ids;
select pg_temp.as_profile(:dr);
create temp table pr as select public.consult_prep(:p) as j;
select pg_temp.ok(j->'last'->>'professional' = 'Dra. Teste' and jsonb_array_length(j->'last'->'items') = 2 and j->'last'->'agreements'->>'text' = 'Beber água' and j->'last'->'fields'->'objetivo.queixa_principal'->>'value' = 'Cansaço', 'consulta anterior completa') from pr;
select pg_temp.ok(jsonb_array_length(j->'exams') = 2 and jsonb_array_length(j->'results') = 1 and jsonb_array_length(j->'adherence') = 5, 'exames, resultados e adesão') from pr;
select pg_temp.ok((j->'sleep') = 'null'::jsonb and (j->'water') = 'null'::jsonb, 'módulo sem dado fica nulo') from pr;
select pg_temp.ok((public.consult_prep(:p2)->'last') = 'null'::jsonb, 'paciente sem consulta anterior');

-- copiar: cria pelo caminho normal, não repete, não apaga
create temp table c1 as select public.clinical_prep_copy(:p, 'Preparo da consulta (anterior em 01/12/2026)', E'Preparo da consulta (anterior em 01/12/2026)\nlinha') as j;
select pg_temp.ok(not (j->>'already')::boolean and j->>'field' = 'Evolução do peso e do corpo', 'primeira cópia vai para a história') from c1;
update public.clinical_records set fields = jsonb_set(fields, '{historia.evolucao_peso_corpo,value}', to_jsonb((fields->'historia.evolucao_peso_corpo'->>'value') || E'\neditado à mão')) where encounter_id = (select (j->>'encounter_id')::uuid from c1);
create temp table c2 as select public.clinical_prep_copy(:p, 'Preparo da consulta (anterior em 01/12/2026)', E'Preparo da consulta (anterior em 01/12/2026)\nlinha') as j;
select pg_temp.ok((c2.j->>'already')::boolean and c2.j->>'encounter_id' = c1.j->>'encounter_id', 'segundo clique não repete nem abre outro') from c1, c2;
select pg_temp.ok((select count(*) from public.clinical_encounters where patient_id = :p and status = 'rascunho') = 1, 'um só atendimento aberto');
select pg_temp.ok((select fields->'historia.evolucao_peso_corpo'->>'value' from public.clinical_records r, c1 where r.encounter_id = (c1.j->>'encounter_id')::uuid) = E'Preparo da consulta (anterior em 01/12/2026)\nlinha\neditado à mão', 'texto preservado e uma vez só');
update public.clinical_records set fields = '{"historia.evolucao_peso_corpo":{"value":"Já escrito pela médica"}}' where encounter_id = (select (j->>'encounter_id')::uuid from c1);
select public.clinical_prep_copy(:p, 'Preparo da consulta (anterior em 01/12/2026)', E'Preparo da consulta (anterior em 01/12/2026)\nlinha');
select pg_temp.ok((select fields->'historia.evolucao_peso_corpo'->>'value' from public.clinical_records r, c1 where r.encounter_id = (c1.j->>'encounter_id')::uuid) = E'Já escrito pela médica\n\nPreparo da consulta (anterior em 01/12/2026)\nlinha', 'acrescenta sem apagar');

select 'FALHA: ' || msg from t where not ok;
select count(*) || '|' || count(*) filter (where not ok) from t;
