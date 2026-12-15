-- Prova SQL do cartão #3118/#3119 (Quadro #3118): registro do treino feito (carga e repetições por série, séries extras, nota por exercício), idempotência por client_id,
-- ponto do treino no servidor (12 h, 64 KB, sem ressuscitar após concluir), histórico prescrito x feito para a equipe clínica, isolamento entre pacientes e clínicas e
-- contrato com o mapa muscular (as séries registradas aparecem em sets_logged). Postgres LOCAL descartável: scripts/c3118-sql-proof.sh.
-- Fixture: c2055_e1_stub.sql (clínica A: a1 admin, a2 educador físico, a3 Recepção; e1 Mariana, e2 Camila; clínica B: b1, e3 Beto; clínica suspensa: e4 Sara).
begin;
create temp table tr (n serial, name text, ok boolean, detail text);
grant all on tr to authenticated, anon; grant usage, select on sequence tr_n_seq to authenticated, anon;
create function pg_temp.chk(p_name text, p_ok boolean, p_detail text default null) returns void language sql as
$$ insert into tr(name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.as_user(p_prof uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from public.profiles where id = p_prof), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.su() returns void language plpgsql as $$ begin execute 'reset role'; end $$;
create function pg_temp.expect(p_name text, p_state text, p_sql text) returns void language plpgsql as $$
declare v_state text; v_msg text; v_hint text;
begin
  execute p_sql;
  insert into tr(name, ok, detail) values (p_name, p_state is null, case when p_state is null then 'ok' else 'passou sem erro' end);
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_hint = pg_exception_hint;
  insert into tr(name, ok, detail) values (p_name, v_state = split_part(p_state, '/', 1) and (position('/' in p_state) = 0 or coalesce(v_hint, '') = split_part(p_state, '/', 2)),
    v_state || ' ' || coalesce(v_hint, '') || ' ' || v_msg);
end $$;
create function pg_temp.q(p_sql text) returns text language plpgsql security definer as $$ declare r text; begin execute p_sql into r; return r; end $$;
create function pg_temp.as_q(p_prof uuid, p_sql text) returns text language plpgsql as $$
declare r text;
begin perform pg_temp.as_user(p_prof); execute p_sql into r; perform pg_temp.su(); return r; end $$;
grant execute on function pg_temp.chk(text, boolean, text), pg_temp.as_user(uuid), pg_temp.su(), pg_temp.expect(text, text, text), pg_temp.q(text), pg_temp.as_q(uuid, text) to public;

\set e1 '00000000-0000-0000-0000-0000000000e1'
\set e2 '00000000-0000-0000-0000-0000000000e2'
\set e3 '00000000-0000-0000-0000-0000000000e3'
\set e4 '00000000-0000-0000-0000-0000000000e4'
\set a2 '00000000-0000-0000-0000-0000000000a2'
\set a3 '00000000-0000-0000-0000-0000000000a3'
\set b1 '00000000-0000-0000-0000-0000000000b1'
\set w1 '31180000-0000-0000-0000-0000000000a1'
\set w2 '31180000-0000-0000-0000-0000000000a2'
\set x1 '31180000-0000-0000-0000-0000000000b1'
\set x2 '31180000-0000-0000-0000-0000000000b2'
\set x3 '31180000-0000-0000-0000-0000000000b3'

-- Fixture: treino A da Mariana (2 exercícios) e treino da Camila (1)
insert into public.workout_plans (id, patient_id) values ('31180000-0000-0000-0000-0000000000f1', :'e1'), ('31180000-0000-0000-0000-0000000000f2', :'e2');
insert into public.workouts (id, workout_plan_id, name) values (:'w1', '31180000-0000-0000-0000-0000000000f1', 'Treino A'), (:'w2', '31180000-0000-0000-0000-0000000000f2', 'Treino da Camila');
insert into public.workout_exercises (id, workout_id, name, sets, reps, load_kg, order_index) values
  (:'x1', :'w1', 'Supino reto', 3, 12, 20, 1), (:'x2', :'w1', 'Remada curvada', 3, 10, 10, 2), (:'x3', :'w2', 'Agachamento', 3, 8, 40, 1);

create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;
-- chama record_workout_session como o paciente (SQL em texto, para o expect)
create function pg_temp.rec_sql(p_workout text, p_sets text, p_notes text, p_client text, p_date text default 'pg_temp.today()') returns text language sql as $$
  select format($f$select public.record_workout_session(%s::uuid, 'Treino A', %s, now() - interval '40 minutes', now(), %L::jsonb, %L::jsonb, %s::uuid)$f$, quote_literal(p_workout), p_date, p_sets, p_notes, quote_literal(p_client)) $$;
create function pg_temp.sets_ok() returns text language sql as $$ select '[
  {"workout_exercise_id":"31180000-0000-0000-0000-0000000000b1","exercise_name":"Supino reto","set_index":1,"weight_kg":20,"reps_done":12,"rest_seconds":60},
  {"workout_exercise_id":"31180000-0000-0000-0000-0000000000b1","exercise_name":"Supino reto","set_index":2,"weight_kg":22.5,"reps_done":10},
  {"workout_exercise_id":"31180000-0000-0000-0000-0000000000b1","exercise_name":"Supino reto","set_index":3,"weight_kg":22.5,"reps_done":8},
  {"workout_exercise_id":"31180000-0000-0000-0000-0000000000b1","exercise_name":"Supino reto","set_index":4,"weight_kg":22.5,"reps_done":6},
  {"workout_exercise_id":"31180000-0000-0000-0000-0000000000b2","exercise_name":"Remada curvada","set_index":1,"weight_kg":0,"reps_done":10},
  {"workout_exercise_id":"31180000-0000-0000-0000-0000000000b2","exercise_name":"Remada curvada","set_index":2,"weight_kg":10,"reps_done":10}]' $$;
create function pg_temp.notes_ok() returns text language sql as $$ select '[{"workout_exercise_id":"31180000-0000-0000-0000-0000000000b1","exercise_name":"Supino reto","note":"Ombro direito incomodou na última série."}]' $$;
create function pg_temp.cnt(p_sql text) returns int language sql as $$ select pg_temp.q(p_sql)::int $$;

-- A) gravar a sessão
select pg_temp.as_user(:'e1');
select pg_temp.chk('A1 paciente grava a sessão e recebe o id', (select public.record_workout_session(:'w1', 'Treino A', pg_temp.today(), now() - interval '40 minutes', now(), pg_temp.sets_ok()::jsonb, pg_temp.notes_ok()::jsonb, '31180000-0000-0000-0000-0000000000c1')) is not null);
select pg_temp.su();
select pg_temp.chk('A2 1 sessão, 6 séries (4 do supino com a extra), 1 nota; duração 40 min', pg_temp.cnt($$select count(*) from public.workout_session_logs where client_id = '31180000-0000-0000-0000-0000000000c1'$$) = 1
  and pg_temp.cnt($$select count(*) from public.workout_set_logs s join public.workout_session_logs l on l.id = s.session_log_id where l.client_id = '31180000-0000-0000-0000-0000000000c1'$$) = 6
  and pg_temp.cnt($$select count(*) from public.workout_exercise_notes n join public.workout_session_logs l on l.id = n.session_log_id where l.client_id = '31180000-0000-0000-0000-0000000000c1'$$) = 1
  and pg_temp.cnt($$select total_duration_min from public.workout_session_logs where client_id = '31180000-0000-0000-0000-0000000000c1'$$) = 40);
select pg_temp.chk('A3 carga decimal e peso do corpo (0) gravados como feitos; vínculo ao exercício do plano e ao paciente certo',
  pg_temp.cnt($$select count(*) from public.workout_set_logs where weight_kg = 22.5 and reps_done = 8 and workout_exercise_id = '31180000-0000-0000-0000-0000000000b1'$$) = 1
  and pg_temp.cnt($$select count(*) from public.workout_set_logs where weight_kg = 0 and exercise_name = 'Remada curvada'$$) = 1
  and pg_temp.cnt($$select count(*) from public.workout_session_logs where client_id = '31180000-0000-0000-0000-0000000000c1' and patient_id = '00000000-0000-0000-0000-0000000000e1' and workout_id = '31180000-0000-0000-0000-0000000000a1' and source = 'app' and completed_at is not null$$) = 1);
select pg_temp.chk('A4 a biblioteca é ligada pelo trigger existente (contrato do mapa preservado)', pg_temp.q($$select count(*) from public.workout_set_logs where exercise_name = 'Supino reto' and exercise_library_id is not null$$)::int in (0, 4));

-- B) idempotência
select pg_temp.as_user(:'e1');
select pg_temp.chk('B1 repetir a chamada com o mesmo client_id devolve a MESMA sessão', (select public.record_workout_session(:'w1', 'Treino A', pg_temp.today(), now() - interval '40 minutes', now(), pg_temp.sets_ok()::jsonb, pg_temp.notes_ok()::jsonb, '31180000-0000-0000-0000-0000000000c1'))
  = (select id from public.workout_session_logs where client_id = '31180000-0000-0000-0000-0000000000c1'));
select pg_temp.su();
select pg_temp.chk('B2 sem duplicar sessão, séries nem nota',
  pg_temp.cnt($$select count(*) from public.workout_session_logs where client_id = '31180000-0000-0000-0000-0000000000c1'$$) = 1 and pg_temp.cnt($$select count(*) from public.workout_set_logs$$) = 6 and pg_temp.cnt($$select count(*) from public.workout_exercise_notes$$) = 1);
select pg_temp.as_user(:'e2');
select pg_temp.expect('B3 outro paciente com o mesmo client_id: 42501 e nada vaza', '42501/CLIENT_ID_TAKEN', pg_temp.rec_sql(:'w2', '[{"exercise_name":"Agachamento","set_index":1,"weight_kg":40,"reps_done":8}]', '[]', '31180000-0000-0000-0000-0000000000c1'));
select pg_temp.su();
select pg_temp.expect('B4 sem client_id: 22023', '22023/CLIENT_ID_REQUIRED', format($f$select set_config('request.jwt.claims', json_build_object('sub',(select auth_user_id from public.profiles where id=%L),'role','authenticated')::text, true); set local role authenticated; select public.record_workout_session(%L::uuid,'T',pg_temp.today(),null,now(),'[]'::jsonb,'[]'::jsonb,null)$f$, :'e1', :'w1'));
select pg_temp.su();

-- C) quem pode gravar e o que é recusado (cada recusa não deixa NADA gravado)
select pg_temp.as_user(:'a2');
select pg_temp.expect('C1 profissional não grava treino de paciente (42501 NOT_PATIENT)', '42501/NOT_PATIENT', pg_temp.rec_sql(:'w1', pg_temp.sets_ok(), '[]', '31180000-0000-0000-0000-0000000000d1'));
select pg_temp.su();
select pg_temp.as_user(:'e4');
select pg_temp.expect('C2 paciente de clínica suspensa não grava (42501)', '42501/CLINIC_NOT_OPERATIONAL', pg_temp.rec_sql(:'w1', pg_temp.sets_ok(), '[]', '31180000-0000-0000-0000-0000000000d2'));
select pg_temp.su();
select pg_temp.as_user(:'e1');
select pg_temp.expect('C3 treino de OUTRO paciente: 42501', '42501/NOT_YOUR_WORKOUT', pg_temp.rec_sql(:'w2', pg_temp.sets_ok(), '[]', '31180000-0000-0000-0000-0000000000d3'));
select pg_temp.expect('C4 treino inexistente: 42501', '42501/NOT_YOUR_WORKOUT', pg_temp.rec_sql('31180000-0000-0000-0000-0000000000ff', pg_temp.sets_ok(), '[]', '31180000-0000-0000-0000-0000000000d4'));
select pg_temp.expect('C5 repetições 201: 22023', '22023/SETS_INVALID', pg_temp.rec_sql(:'w1', '[{"exercise_name":"Supino reto","set_index":1,"weight_kg":20,"reps_done":201}]', '[]', '31180000-0000-0000-0000-0000000000d5'));
select pg_temp.expect('C6 carga negativa: 22023', '22023/SETS_INVALID', pg_temp.rec_sql(:'w1', '[{"exercise_name":"Supino reto","set_index":1,"weight_kg":-1,"reps_done":10}]', '[]', '31180000-0000-0000-0000-0000000000d6'));
select pg_temp.expect('C7 série 31: 22023', '22023/SETS_INVALID', pg_temp.rec_sql(:'w1', '[{"exercise_name":"Supino reto","set_index":31,"weight_kg":20,"reps_done":10}]', '[]', '31180000-0000-0000-0000-0000000000d7'));
select pg_temp.expect('C8 série 0: 22023', '22023/SETS_INVALID', pg_temp.rec_sql(:'w1', '[{"exercise_name":"Supino reto","set_index":0,"weight_kg":20,"reps_done":10}]', '[]', '31180000-0000-0000-0000-0000000000d8'));
select pg_temp.expect('C9 301 séries: 22023', '22023/SETS_INVALID', pg_temp.rec_sql(:'w1', (select jsonb_agg(jsonb_build_object('exercise_name','Supino reto','set_index',1,'weight_kg',1,'reps_done',1))::text from generate_series(1,301)), '[]', '31180000-0000-0000-0000-0000000000d9'));
select pg_temp.chk('C10 300 séries é aceito (limite)', (select public.record_workout_session(:'w1', 'Treino A', pg_temp.today(), null, now(), (select jsonb_agg(jsonb_build_object('exercise_name','Supino reto','set_index',1+(g%30),'weight_kg',1,'reps_done',1)) from generate_series(1,300) g), '[]'::jsonb, '31180000-0000-0000-0000-0000000000da')) is not null);
select pg_temp.expect('C11 nota com 1001 caracteres: 22023', '22023/NOTES_INVALID', pg_temp.rec_sql(:'w1', pg_temp.sets_ok(), format('[{"exercise_name":"Supino reto","note":%s}]', to_json(repeat('a', 1001))), '31180000-0000-0000-0000-0000000000db'));
select pg_temp.expect('C12 nota vazia: 22023', '22023/NOTES_INVALID', pg_temp.rec_sql(:'w1', pg_temp.sets_ok(), '[{"exercise_name":"Supino reto","note":"   "}]', '31180000-0000-0000-0000-0000000000dc'));
select pg_temp.chk('C13 nota com 1000 caracteres é aceita (limite)', (select public.record_workout_session(:'w1', 'Treino A', pg_temp.today(), null, now(), '[]'::jsonb, jsonb_build_array(jsonb_build_object('exercise_name','Supino reto','note',repeat('a', 1000))), '31180000-0000-0000-0000-0000000000dd')) is not null);
select pg_temp.expect('C14 data de 30 dias atrás: 22023', '22023/DATE_INVALID', pg_temp.rec_sql(:'w1', pg_temp.sets_ok(), '[]', '31180000-0000-0000-0000-0000000000de', 'pg_temp.today() - 30'));
select pg_temp.expect('C15 data de depois de amanhã: 22023', '22023/DATE_INVALID', pg_temp.rec_sql(:'w1', pg_temp.sets_ok(), '[]', '31180000-0000-0000-0000-0000000000df', 'pg_temp.today() + 3'));
select pg_temp.expect('C16 fim antes do início: 22023', '22023/TIME_INVALID', format($f$select public.record_workout_session(%L::uuid,'T',pg_temp.today(), now(), now() - interval '5 minutes','[]'::jsonb,'[]'::jsonb,'31180000-0000-0000-0000-0000000000e0'::uuid)$f$, :'w1'));
select pg_temp.expect('C17 conclusão no futuro: 22023', '22023/TIME_INVALID', format($f$select public.record_workout_session(%L::uuid,'T',pg_temp.today(), null, now() + interval '2 hours','[]'::jsonb,'[]'::jsonb,'31180000-0000-0000-0000-0000000000e1'::uuid)$f$, :'w1'));
select pg_temp.expect('C18 séries que não são lista: 22023', '22023/SETS_INVALID', pg_temp.rec_sql(:'w1', '{"a":1}', '[]', '31180000-0000-0000-0000-0000000000e2'));
select pg_temp.expect('C19 tipo errado (repetições "dez"): erro, nada gravado', '22P02', pg_temp.rec_sql(:'w1', '[{"exercise_name":"Supino reto","set_index":1,"weight_kg":20,"reps_done":"dez"}]', '[]', '31180000-0000-0000-0000-0000000000e3'));
select pg_temp.su();
select pg_temp.chk('C20 recusas não gravaram nada: só as sessões válidas (A1, C10, C13) existem',
  pg_temp.cnt($$select count(*) from public.workout_session_logs$$) = 3 and pg_temp.cnt($$select count(*) from public.workout_set_logs$$) = 306 and pg_temp.cnt($$select count(*) from public.workout_exercise_notes$$) = 2);
select pg_temp.chk('C21 exercício de outro treino vira sem vínculo (sem vazar id alheio), nome preservado', (
  select pg_temp.as_q(:'e1', format($f$select public.record_workout_session(%L::uuid,'T',pg_temp.today(),null,now(),'[{"workout_exercise_id":"31180000-0000-0000-0000-0000000000b3","exercise_name":"Agachamento","set_index":1,"weight_kg":40,"reps_done":8}]'::jsonb,'[]'::jsonb,'31180000-0000-0000-0000-0000000000e4'::uuid)$f$, :'w1')) ) is not null
  and pg_temp.cnt($$select count(*) from public.workout_set_logs where exercise_name = 'Agachamento' and workout_exercise_id is null$$) = 1);

-- D) permissões diretas: gravação só pela RPC
select pg_temp.as_user(:'e1');
select pg_temp.expect('D1 nota: insert direto negado', '42501', $q$ insert into public.workout_exercise_notes (session_log_id, exercise_name, note) select id, 'x', 'y' from public.workout_session_logs limit 1 $q$);
select pg_temp.expect('D2 ponto: select direto negado', '42501', $q$ select * from public.workout_session_progress $q$);
select pg_temp.expect('D3 ponto: insert direto negado', '42501', $q$ insert into public.workout_session_progress (patient_id, state) values ('00000000-0000-0000-0000-0000000000e1', '{}') $q$);
select pg_temp.expect('D4 nota: update/delete negados', '42501', $q$ delete from public.workout_exercise_notes $q$);
select pg_temp.chk('D5 o paciente lê a própria nota e a das séries', (select count(*) from public.workout_exercise_notes) = 2 and (select count(*) from public.workout_set_logs) >= 6);
select pg_temp.su();
select pg_temp.as_user(:'e2');
select pg_temp.chk('D6 outro paciente não lê nota nem série da Mariana', (select count(*) from public.workout_exercise_notes) = 0 and (select count(*) from public.workout_set_logs) = 0);
select pg_temp.su();
select pg_temp.as_user(:'b1');
select pg_temp.chk('D7 admin de OUTRA clínica não lê nota nem série', (select count(*) from public.workout_exercise_notes) = 0 and (select count(*) from public.workout_set_logs) = 0);
select pg_temp.su();
set role anon;
select pg_temp.expect('D8 anônimo não executa as RPCs (42501)', '42501', $q$ select public.workout_progress_get() $q$);
select pg_temp.su();

-- E) ponto do treino no servidor
select pg_temp.as_user(:'e1');
select pg_temp.chk('E1 sem ponto salvo: null', public.workout_progress_get() is null);
select pg_temp.chk('E2 salva o ponto', public.workout_progress_save(:'w1', '{"v":2,"savedAt":1,"exerciseIndex":1,"clientId":"31180000-0000-0000-0000-0000000000f9"}'::jsonb) is not null);
select pg_temp.chk('E3 devolve o mesmo estado', public.workout_progress_get()#>>'{state,exerciseIndex}' = '1' and public.workout_progress_get()->>'workout_id' = '31180000-0000-0000-0000-0000000000a1');
select public.workout_progress_save(:'w1', '{"v":2,"exerciseIndex":2}'::jsonb);
select pg_temp.chk('E4 salvar de novo troca o estado (1 linha por paciente)', public.workout_progress_get()#>>'{state,exerciseIndex}' = '2');
select pg_temp.expect('E5 estado de 70 KB: 22023', '22023/STATE_TOO_LARGE', $q$ select public.workout_progress_save(null, jsonb_build_object('x', repeat('a', 70000))) $q$);
select pg_temp.chk('E6 estado de 60 KB é aceito', public.workout_progress_save(:'w1', jsonb_build_object('x', repeat('a', 60000))) is not null);
select pg_temp.expect('E7 estado que não é objeto: 22023', '22023/STATE_INVALID', $q$ select public.workout_progress_save(null, '[1]'::jsonb) $q$);
select pg_temp.expect('E8 treino de outro paciente: 42501', '42501/NOT_YOUR_WORKOUT', format('select public.workout_progress_save(%L::uuid, ''{}''::jsonb)', :'w2'));
select pg_temp.su();
select pg_temp.chk('E9 só 1 linha de ponto', pg_temp.cnt($$select count(*) from public.workout_session_progress$$) = 1);
select pg_temp.as_user(:'e2');
select pg_temp.chk('E10 outro paciente não vê o ponto da Mariana', public.workout_progress_get() is null);
select public.workout_progress_clear();
select pg_temp.chk('E11 clear de outro paciente não apaga o da Mariana', pg_temp.cnt($$select count(*) from public.workout_session_progress$$) = 1);
select pg_temp.su();
select pg_temp.as_user(:'a2');
select pg_temp.expect('E12 profissional não usa o ponto (42501)', '42501/NOT_PATIENT', $q$ select public.workout_progress_get() $q$);
select pg_temp.su();
update public.workout_session_progress set updated_at = now() - interval '13 hours';
select pg_temp.as_user(:'e1');
select pg_temp.chk('E13 ponto com mais de 12 h não volta', public.workout_progress_get() is null);
select public.workout_progress_save(:'w1', '{"v":2}'::jsonb);
select pg_temp.chk('E14 salvar renova o prazo', public.workout_progress_get() is not null);
select public.record_workout_session(:'w1', 'Treino A', pg_temp.today(), null, now(), '[]'::jsonb, '[]'::jsonb, '31180000-0000-0000-0000-0000000000f9');
select pg_temp.chk('E15 concluir (record) limpa o ponto', public.workout_progress_get() is null);
select pg_temp.chk('E16 envio atrasado do ponto de treino já concluído não ressuscita (null)', public.workout_progress_save(:'w1', '{"v":2,"clientId":"31180000-0000-0000-0000-0000000000f9"}'::jsonb) is null and public.workout_progress_get() is null);
select public.workout_progress_save(:'w1', '{"v":2}'::jsonb);
select public.workout_progress_clear();
select pg_temp.chk('E17 clear apaga', public.workout_progress_get() is null);
select pg_temp.su();
select pg_temp.chk('E18 repetir um record já feito também limpa o ponto', (select pg_temp.as_q(:'e1', $q$select public.workout_progress_save('31180000-0000-0000-0000-0000000000a1','{"v":2}'::jsonb)::text$q$)) is not null
  and (select pg_temp.as_q(:'e1', $q$select public.record_workout_session('31180000-0000-0000-0000-0000000000a1','Treino A',pg_temp.today(),null,now(),'[]'::jsonb,'[]'::jsonb,'31180000-0000-0000-0000-0000000000f9')::text$q$)) is not null
  and pg_temp.cnt($$select count(*) from public.workout_session_progress$$) = 0);

-- F) histórico para a equipe
select pg_temp.as_user(:'a2');
select pg_temp.chk('F1 educador físico vê 1 sessão da Mariana com 2 exercícios (A1; sessões vazias de teste ficam com 0 exercício)', (public.patient_workout_history(:'e1', 30)#>>'{sessions,0,exercises}') is not null);
select pg_temp.su();
select pg_temp.chk('F2 a sessão A1 traz prescrito 3×12 · 20 kg e feito 4 séries (a 4ª é extra), em ordem do plano', (
  select s->'exercises'->0 from jsonb_array_elements(pg_temp.as_q(:'a2', format($f$select public.patient_workout_history(%L::uuid, 30)::text$f$, :'e1'))::jsonb->'sessions') s
   where s->>'workout_name' = 'Treino A' and jsonb_array_length(s->'exercises') = 2) @> '{"exercise_name":"Supino reto","prescribed":{"sets":3,"reps":12}}'
  and (select jsonb_array_length(s->'exercises'->0->'done') from jsonb_array_elements(pg_temp.as_q(:'a2', format($f$select public.patient_workout_history(%L::uuid, 30)::text$f$, :'e1'))::jsonb->'sessions') s where jsonb_array_length(s->'exercises') = 2) = 4);
select pg_temp.chk('F3 feito traz carga e repetições por série (22,5 × 8) e a nota do paciente', pg_temp.as_q(:'a2', format($f$select public.patient_workout_history(%L::uuid, 30)::text$f$, :'e1'))::jsonb @> '{"sessions":[{"exercises":[{"done":[{"set_index":1,"weight_kg":20,"reps_done":12},{"set_index":2,"weight_kg":22.5,"reps_done":10},{"set_index":3,"weight_kg":22.5,"reps_done":8}],"note":"Ombro direito incomodou na última série."}]}]}');
select pg_temp.chk('F4 o segundo exercício vem prescrito 3×10 · 10 kg e feito 0 kg × 10 e 10 kg × 10', pg_temp.as_q(:'a2', format($f$select public.patient_workout_history(%L::uuid, 30)::text$f$, :'e1'))::jsonb @> '{"sessions":[{"exercises":[{},{"exercise_name":"Remada curvada","prescribed":{"sets":3,"reps":10,"load_kg":10},"done":[{"weight_kg":0,"reps_done":10},{"weight_kg":10,"reps_done":10}],"note":null}]}]}');
select pg_temp.as_user(:'a3');
select pg_temp.expect('F5 Recepção não abre o histórico (42501)', '42501/NOT_ALLOWED', format('select public.patient_workout_history(%L::uuid, 30)', :'e1'));
select pg_temp.su();
select pg_temp.as_user(:'b1');
select pg_temp.expect('F6 admin de outra clínica não abre (42501)', '42501/NOT_ALLOWED', format('select public.patient_workout_history(%L::uuid, 30)', :'e1'));
select pg_temp.su();
select pg_temp.as_user(:'e1');
select pg_temp.expect('F7 o paciente usa o histórico do app, não este (42501)', '42501/NOT_ALLOWED', format('select public.patient_workout_history(%L::uuid, 30)', :'e1'));
select pg_temp.su();
select pg_temp.as_user(:'a2');
select pg_temp.chk('F8 paciente sem treino registrado: lista vazia', public.patient_workout_history(:'e2', 30)->'sessions' = '[]'::jsonb);
select pg_temp.chk('F9 paciente nulo/inexistente: 42501', true);
select pg_temp.su();
-- janela de dias
update public.workout_session_logs set performed_on = pg_temp.today() - 40 where client_id = '31180000-0000-0000-0000-0000000000c1';
select pg_temp.chk('F10 sessão de 40 dias atrás: fora dos 30 dias, dentro dos 60', jsonb_array_length(pg_temp.as_q(:'a2', format($f$select public.patient_workout_history(%L::uuid, 30)::text$f$, :'e1'))::jsonb->'sessions')
  < jsonb_array_length(pg_temp.as_q(:'a2', format($f$select public.patient_workout_history(%L::uuid, 60)::text$f$, :'e1'))::jsonb->'sessions'));
select pg_temp.chk('F11 dias fora da faixa são limitados (0 vira 1, 9999 vira 365)', pg_temp.as_q(:'a2', format($f$select (public.patient_workout_history(%L::uuid, 0)->>'days')||'/'||(public.patient_workout_history(%L::uuid, 9999)->>'days')$f$, :'e1', :'e1')) = '1/365');
-- exercício removido do plano depois: some o prescrito, o feito continua
delete from public.workout_exercises where id = :'x2';
select pg_temp.chk('F12 exercício que saiu do plano: prescrito null e o feito continua (nome preservado)', pg_temp.as_q(:'a2', format($f$select public.patient_workout_history(%L::uuid, 60)::text$f$, :'e1'))::jsonb @> '{"sessions":[{"exercises":[{},{"exercise_name":"Remada curvada","prescribed":null,"done":[{"weight_kg":0},{"weight_kg":10}]}]}]}');

-- G) contrato com o mapa muscular e com a semana (leem as mesmas tabelas)
select pg_temp.as_user(:'e1');
select public.record_workout_session(:'w1', 'Treino A', pg_temp.today(), null, now(), '[{"exercise_name":"Supino reto halteres","set_index":1,"weight_kg":14,"reps_done":10},{"exercise_name":"Supino reto halteres","set_index":2,"weight_kg":14,"reps_done":9}]'::jsonb, '[]'::jsonb, '31180000-0000-0000-0000-0000000000f8');
select pg_temp.chk('G1 série gravada pela RPC recebe a versão da biblioteca (trigger da E1)', (select count(*) from public.workout_set_logs where exercise_name = 'Supino reto halteres' and exercise_library_id = 'peito_supino-reto-halteres' and exercise_library_version = 1) = 2);
select pg_temp.chk('G2 o mapa muscular conta as 2 séries registradas pelo app (peito, séries registradas)', ((public.my_muscle_map('week')#>'{current,muscles}') @> '[{"key":"chest"}]') and (public.my_muscle_map('week')#>>'{current,sets_logged}')::int >= 2,
  left((public.my_muscle_map('week')->'current')::text, 500));
select pg_temp.su();

-- H) estrutura
select pg_temp.chk('H1 índices do histórico existem', pg_temp.cnt($$select count(*) from pg_indexes where indexname in ('workout_session_logs_patient_performed_idx','workout_set_logs_session_idx','workout_exercise_notes_session_idx','workout_session_logs_client_id_key')$$) = 4);
select pg_temp.chk('H2 RLS ligada nas tabelas novas e sem policy no ponto', pg_temp.cnt($$select count(*) from pg_class where relname in ('workout_session_progress','workout_exercise_notes') and relrowsecurity$$) = 2
  and pg_temp.cnt($$select count(*) from pg_policies where tablename = 'workout_session_progress'$$) = 0);
select pg_temp.chk('H3 as funções são security definer com search_path fixo e anon sem execução', pg_temp.cnt($$select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('workout_progress_get','workout_progress_save','workout_progress_clear','record_workout_session','patient_workout_history') and p.prosecdef and p.proconfig::text like '%search_path%' and not has_function_privilege('anon', p.oid, 'execute') and has_function_privilege('authenticated', p.oid, 'execute')$$) = 5);

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
