-- Prova SQL da Entrega 3 do cartão 2055 (Quadro #2055): mapa muscular — peso primário (1) e secundário (0,5, separado), séries registradas x previstas, exercício pendente fora da conta,
-- período vazio, mobilidade separada da força, isolamento entre clínicas e Recepção/Financeiro sem acesso. Postgres LOCAL descartável.
-- Uso: scripts/c2055-e3-sql-proof.sh. Fixture: c2055_e1_stub.sql + c2055_e2_stub.sql (clínica A: a1 admin, a2 educador físico, a3 Recepção, a4 nutricionista, a5 Financeiro; e1 Mariana, e2 Camila; clínica B: b1, e3 Beto).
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
-- consulta como dono do banco (vê tudo)
create function pg_temp.q(p_sql text) returns text language plpgsql security definer as $$ declare r text; begin execute p_sql into r; return r; end $$;
-- executa como o usuário e devolve o resultado (1 coluna) como texto; volta a ser dono depois
create function pg_temp.as_q(p_prof uuid, p_sql text) returns text language plpgsql as $$
declare r text;
begin perform pg_temp.as_user(p_prof); execute p_sql into r; perform pg_temp.su(); return r; end $$;
grant execute on function pg_temp.chk(text, boolean, text), pg_temp.as_user(uuid), pg_temp.su(), pg_temp.expect(text, text, text), pg_temp.q(text), pg_temp.as_q(uuid, text) to public;
create function pg_temp.at(p_day date, p_hour int) returns timestamptz language sql as $$ select ((p_day + p_hour * interval '1 hour')::timestamp) at time zone 'America/Sao_Paulo' $$;
create function pg_temp.ev(p_pat uuid, p_day date, p_action text, p_workout text, p_hour int default 12) returns void language sql as
$$ insert into public.activity_events (patient_id, type, payload, created_at) values (p_pat, 'workout_checked', jsonb_build_object('workoutId', p_workout, 'action', p_action), pg_temp.at(p_day, p_hour)) $$;
-- lê o mapa como o usuário (profissional ou paciente) e devolve jsonb
create function pg_temp.mm(p_prof uuid, p_pat uuid, p_period text) returns jsonb language plpgsql as $$
declare r jsonb;
begin perform pg_temp.as_user(p_prof); r := public.patient_muscle_map(p_pat, p_period); perform pg_temp.su(); return r; end $$;
create function pg_temp.mine(p_prof uuid, p_period text) returns jsonb language plpgsql as $$
declare r jsonb;
begin perform pg_temp.as_user(p_prof); r := public.my_muscle_map(p_period); perform pg_temp.su(); return r; end $$;
-- campo de um músculo no período (cur|prev)
create function pg_temp.mu(r jsonb, p_which text, p_key text, p_field text) returns numeric language sql as
$$ select (m->>p_field)::numeric from jsonb_array_elements(r->p_which->'muscles') m where m->>'key' = p_key $$;
create function pg_temp.sum_primary(r jsonb, p_which text) returns numeric language sql as $$ select coalesce(sum((m->>'primary')::numeric), 0) from jsonb_array_elements(r->p_which->'muscles') m $$;
grant execute on function pg_temp.at(date, int), pg_temp.ev(uuid, date, text, text, int), pg_temp.mm(uuid, uuid, text), pg_temp.mine(uuid, text), pg_temp.mu(jsonb, text, text, text), pg_temp.sum_primary(jsonb, text) to public;

do $t$ declare
  a1 uuid := '00000000-0000-0000-0000-0000000000a1'; a2 uuid := '00000000-0000-0000-0000-0000000000a2'; a3 uuid := '00000000-0000-0000-0000-0000000000a3';
  a4 uuid := '00000000-0000-0000-0000-0000000000a4'; a5 uuid := '00000000-0000-0000-0000-0000000000a5'; b1 uuid := '00000000-0000-0000-0000-0000000000b1';
  e1 uuid := '00000000-0000-0000-0000-0000000000e1'; e2 uuid := '00000000-0000-0000-0000-0000000000e2'; e3 uuid := '00000000-0000-0000-0000-0000000000e3';
  p1 uuid := e1; p2 uuid := e2; p3 uuid := e3;
  cur date := date_trunc('week', (now() at time zone 'America/Sao_Paulo')::date::timestamp)::date;
  r jsonb; r2 jsonb; ses uuid; t0 timestamptz; ms numeric; n int;
  w1 uuid := gen_random_uuid(); w2 uuid := gen_random_uuid(); w3 uuid := gen_random_uuid(); w4 uuid := gen_random_uuid(); w5 uuid := gen_random_uuid(); wb uuid := gen_random_uuid(); wold uuid := gen_random_uuid(); wcur uuid := gen_random_uuid();
begin
  -- Fixture. Treinos da Mariana (p1) com exercícios REAIS da biblioteca (E1): Supino reto com halteres (peito; apoio: tríceps e ombros), Agachamento hack (quadríceps; apoio: glúteos),
  -- Rosca Scott (pendente de classificação), um exercício que não existe na biblioteca e Agachamento profundo com pausa (mobilidade: outra modalidade).
  insert into public.workouts (id, name) values (w1, 'Treino A'), (w2, 'Treino B'), (w3, 'Treino C'), (w4, 'Treino D'), (w5, 'Treino E'), (wb, 'Treino do Beto'), (wold, 'Treino antigo'), (wcur, 'Treino da semana');
  insert into public.workout_exercises (workout_id, name, sets) values
    (w1, 'Supino reto com halteres', 4), (w1, 'Agachamento hack na máquina', 3),
    (w2, 'Supino reto com halteres', 4),
    (w3, 'Rosca Scott', 3), (w3, 'Exercício que a clínica inventou', 2),
    (w4, 'Agachamento profundo com pausa', 2),
    (w5, 'Supino reto com halteres', 5),
    (wb, 'Supino reto com halteres', 9),
    (wold, 'Supino reto com halteres', 7),
    (wcur, 'Agachamento hack na máquina', 6);

  -- ═════════ A. Peso: primário conta 1, secundário vem separado (e ponderado 0,5); o total não duplica série. Só previsto (sem séries registradas).
  perform pg_temp.ev(p1, cur - 5, 'started', w1::text); perform pg_temp.ev(p1, cur - 5, 'completed', w1::text);
  r := pg_temp.mm(a2, p1, 'prev_week');
  perform pg_temp.chk('A1 peito: 4 séries de primário (supino) e 0 de secundário', pg_temp.mu(r, 'current', 'chest', 'primary') = 4 and pg_temp.mu(r, 'current', 'chest', 'secondary') = 0, r#>>'{current,muscles,0}');
  perform pg_temp.chk('A2 tríceps: 0 de primário e 4 de secundário (o supino apoia)', pg_temp.mu(r, 'current', 'triceps', 'primary') = 0 and pg_temp.mu(r, 'current', 'triceps', 'secondary') = 4, null);
  perform pg_temp.chk('A3 ombros: secundário 4 do supino', pg_temp.mu(r, 'current', 'shoulders', 'secondary') = 4, null);
  perform pg_temp.chk('A4 peso do secundário é 0,5 e está explícito no retorno: tríceps ponderado = 2', (r->>'secondary_weight')::numeric = 0.5 and pg_temp.mu(r, 'current', 'triceps', 'weighted') = 2, r->>'secondary_weight');
  perform pg_temp.chk('A5 peito ponderado = 4 (primário conta 1 inteiro)', pg_temp.mu(r, 'current', 'chest', 'weighted') = 4, null);
  perform pg_temp.chk('A6 quadríceps 3 de primário e glúteos 3 de secundário (hack)', pg_temp.mu(r, 'current', 'quadriceps', 'primary') = 3 and pg_temp.mu(r, 'current', 'glutes', 'secondary') = 3, null);
  perform pg_temp.chk('A7 o total global é 7 séries (4 + 3) e igual à soma dos primários: secundário não duplica série', (r#>>'{current,sets_total}')::int = 7 and pg_temp.sum_primary(r, 'current') = 7, r#>>'{current,sets_total}');
  perform pg_temp.chk('A8 a fonte diz que é previsto: sem série registrada, vale o previsto do treino concluído (7 previstas, 0 registradas)', r#>>'{current,source}' = 'prevista' and (r#>>'{current,sets_planned}')::int = 7 and (r#>>'{current,sets_logged}')::int = 0, r#>>'{current,source}');
  perform pg_temp.chk('A9 started + completed do mesmo treino contam 1 só (1 sessão)', (r#>>'{current,sessions}')::int = 1 and (r#>>'{current,sessions_without_sets}')::int = 0, r#>>'{current,sessions}');
  perform pg_temp.chk('A10 sempre os 13 músculos da lista fechada, na ordem', jsonb_array_length(r#>'{current,muscles}') = 13 and r#>>'{current,muscles,0,key}' = 'chest' and r#>>'{current,muscles,12,key}' = 'lower_back', null);
  -- o mesmo treino também em sessão concluída: continua 1 (evento + registro não duplicam)
  insert into public.workout_session_logs (patient_id, workout_id, performed_on, completed_at) values (p1, w1, cur - 5, pg_temp.at(cur - 5, 13));
  r := pg_temp.mm(a2, p1, 'prev_week');
  perform pg_temp.chk('A11 evento + sessão concluída do mesmo treino e dia não duplicam (continua 7 séries e 1 sessão)', (r#>>'{current,sets_total}')::int = 7 and (r#>>'{current,sessions}')::int = 1, r#>>'{current,sets_total}');

  -- treino só iniciado (sem concluir) e sessão não concluída e sem séries NÃO contam como treino feito
  perform pg_temp.ev(p1, cur - 3, 'started', w5::text);
  insert into public.workout_session_logs (patient_id, workout_id, performed_on, completed_at) values (p1, w5, cur - 3, null);
  r := pg_temp.mm(a2, p1, 'prev_week');
  perform pg_temp.chk('A12 treino só iniciado e sessão não concluída sem séries não entram (continua 7 séries e 1 sessão)', (r#>>'{current,sets_total}')::int = 7 and (r#>>'{current,sessions}')::int = 1, r#>>'{current,sets_total}');
  delete from public.activity_events where patient_id = p1 and payload->>'workoutId' = w5::text; delete from public.workout_session_logs where patient_id = p1 and workout_id = w5;

  -- ═════════ B. Registrado vale mais que o previsto (por treino e dia); as duas fontes ficam separadas
  perform pg_temp.ev(p1, cur - 4, 'completed', w2::text);
  insert into public.workout_session_logs (id, patient_id, workout_id, performed_on, completed_at) values (gen_random_uuid(), p1, w2, cur - 4, pg_temp.at(cur - 4, 13)) returning id into ses;
  insert into public.workout_set_logs (session_log_id, exercise_name, set_index, weight_kg, reps_done) values (ses, 'Supino reto com halteres', 1, 20, 10), (ses, 'Supino reto com halteres', 2, 20, 9);
  r := pg_temp.mm(a2, p1, 'prev_week');
  perform pg_temp.chk('B1 o treino com séries registradas conta as 2 feitas, não as 4 previstas (peito: 2 registradas + 4 previstas do dia A = 6)', pg_temp.mu(r, 'current', 'chest', 'primary') = 6 and pg_temp.mu(r, 'current', 'chest', 'primary_logged') = 2 and pg_temp.mu(r, 'current', 'chest', 'primary_planned') = 4, r#>>'{current,muscles,0}');
  perform pg_temp.chk('B2 fonte mista: 2 registradas e 7 previstas, separadas', r#>>'{current,source}' = 'mista' and (r#>>'{current,sets_logged}')::int = 2 and (r#>>'{current,sets_planned}')::int = 7, r->'current'->>'source');
  perform pg_temp.chk('B3 secundário registrado fica separado: tríceps 2 registrada + 4 previstas', pg_temp.mu(r, 'current', 'triceps', 'secondary_logged') = 2 and pg_temp.mu(r, 'current', 'triceps', 'secondary_planned') = 4, null);
  perform pg_temp.chk('B4 total global = 9 e continua igual à soma dos primários', (r#>>'{current,sets_total}')::int = 9 and pg_temp.sum_primary(r, 'current') = 9, r#>>'{current,sets_total}');
  perform pg_temp.chk('B5 a série registrada guardou a versão da biblioteca (gatilho da E1)', (select count(*) from public.workout_set_logs where session_log_id = ses and exercise_library_id = 'peito_supino-reto-halteres' and exercise_library_version = 1) = 2, null);
  -- série registrada sem vínculo (antiga): acha pelo nome
  update public.workout_set_logs set exercise_library_id = null, exercise_library_version = null, exercise_name = 'Supino reto halteres' where session_log_id = ses and set_index = 2;   -- só o apelido da biblioteca acha
  r := pg_temp.mm(a2, p1, 'prev_week');
  perform pg_temp.chk('B6 série antiga sem vínculo gravado ainda entra, achada pelo nome ou apelido da biblioteca (peito registrado continua 2)', pg_temp.mu(r, 'current', 'chest', 'primary_logged') = 2, null);
  -- a versão guardada nunca conta o mesmo músculo como primário e apoio ao mesmo tempo
  update public.exercise_library_versions set secondary_muscles = array['chest', 'triceps'] where exercise_id = 'peito_supino-reto-halteres' and version = 1;
  r := pg_temp.mm(a2, p1, 'prev_week');
  perform pg_temp.chk('B6b versão com o primário repetido no apoio: o peito não conta como apoio de si mesmo (apoio registrado 0, primário 2)', pg_temp.mu(r, 'current', 'chest', 'secondary_logged') = 0 and pg_temp.mu(r, 'current', 'chest', 'primary_logged') = 2, null);
  update public.exercise_library_versions set secondary_muscles = array['triceps', 'shoulders'] where exercise_id = 'peito_supino-reto-halteres' and version = 1;
  -- sessão iniciada, sem concluir, com série feita: a série feita conta
  insert into public.workout_session_logs (id, patient_id, workout_id, performed_on, completed_at) values (gen_random_uuid(), p1, w5, cur - 3, null) returning id into ses;
  insert into public.workout_set_logs (session_log_id, exercise_name, set_index, weight_kg, reps_done) values (ses, 'Supino reto com halteres', 1, 30, 8);
  r := pg_temp.mm(a2, p1, 'prev_week');
  perform pg_temp.chk('B7 série feita numa sessão não concluída conta (peito registrado 3); as 5 previstas desse treino NÃO entram', pg_temp.mu(r, 'current', 'chest', 'primary_logged') = 3 and pg_temp.mu(r, 'current', 'chest', 'primary_planned') = 4, null);
  delete from public.workout_set_logs where session_log_id = ses; delete from public.workout_session_logs where id = ses;

  -- ═════════ C. Pendente de classificação e exercício fora da biblioteca NÃO entram; voltam como "não classificado"
  perform pg_temp.ev(p1, cur - 2, 'completed', w3::text);
  r := pg_temp.mm(a2, p1, 'prev_week');
  perform pg_temp.chk('C1 Rosca Scott (pendente) e o exercício que não existe na biblioteca: 5 séries em "não classificado"', (r#>>'{current,unclassified_sets}')::int = 5, r#>>'{current,unclassified_sets}');
  perform pg_temp.chk('C2 o pendente não pinta músculo: bíceps e antebraços ficam 0', pg_temp.mu(r, 'current', 'biceps', 'primary') = 0 and pg_temp.mu(r, 'current', 'forearms', 'secondary') = 0, null);
  perform pg_temp.chk('C3 o pendente não entra no total global (continua 9) nem em séries previstas (7)', (r#>>'{current,sets_total}')::int = 9 and (r#>>'{current,sets_planned}')::int = 7, null);
  perform pg_temp.chk('C4 o treino com só séries sem classificação é sessão com séries (não "sem séries"), e vira has_strength', (r#>>'{current,sessions}')::int = 3 and (r#>>'{current,sessions_without_sets}')::int = 0 and (r#>>'{current,has_strength}')::boolean, r#>>'{current,sessions}');
  -- outra modalidade (mobilidade dentro do treino) não pinta músculo
  perform pg_temp.ev(p1, cur - 1, 'completed', w4::text);
  r := pg_temp.mm(a2, p1, 'prev_week');
  perform pg_temp.chk('C5 exercício de mobilidade dentro do treino fica em other_sets (2) e não entra na conta (total 9)', (r#>>'{current,other_sets}')::int = 2 and (r#>>'{current,sets_total}')::int = 9, r#>>'{current,other_sets}');

  -- ═════════ D. Mobilidade por região em minutos e sessões, separada da força
  insert into public.mobility_sessions (patient_id, performed_on, duration_min, regions, difficulty) values (p1, cur - 6, 10, array['quadril', 'tornozelo'], 3), (p1, cur - 2, 20, array['quadril'], 4);
  r := pg_temp.mm(a2, p1, 'prev_week');
  perform pg_temp.chk('D1 mobilidade: 2 sessões e 30 min no total real', (r#>>'{current,mobility,sessions}')::int = 2 and (r#>>'{current,mobility,minutes}')::int = 30, r#>>'{current,mobility}');
  perform pg_temp.chk('D2 quadril: 2 sessões e 25 min (10 min divididos em 2 regiões + 20); tornozelo: 1 sessão e 5 min',
    (select (g->>'sessions')::int = 2 and (g->>'minutes')::numeric = 25 from jsonb_array_elements(r#>'{current,mobility,regions}') g where g->>'region' = 'quadril')
    and (select (g->>'sessions')::int = 1 and (g->>'minutes')::numeric = 5 from jsonb_array_elements(r#>'{current,mobility,regions}') g where g->>'region' = 'tornozelo'), r#>>'{current,mobility,regions}');
  perform pg_temp.chk('D3 a mobilidade não mexe na força: total de séries continua 9 e glúteos/core intactos', (r#>>'{current,sets_total}')::int = 9 and pg_temp.mu(r, 'current', 'abs', 'primary') = 0, null);
  -- mobilidade de outros períodos: a da retrasada vira o comparativo; a de 30 dias atrás não entra em nada
  insert into public.mobility_sessions (patient_id, performed_on, duration_min, regions, difficulty) values (p1, cur - 10, 40, array['ombros'], 3), (p1, cur - 30, 99, array['core'], 3);
  r := pg_temp.mm(a2, p1, 'prev_week');
  perform pg_temp.chk('D5 a mobilidade da retrasada vai só para o comparativo (40 min em ombros) e não para o período atual (continua 30 min)', (r#>>'{previous,mobility,minutes}')::int = 40 and (r#>>'{previous,mobility,sessions}')::int = 1 and (r#>>'{current,mobility,minutes}')::int = 30
    and r#>>'{previous,mobility,regions,0,region}' = 'ombros' and not (r#>'{current,mobility,regions}')::text like '%ombros%', r#>>'{previous,mobility}');
  perform pg_temp.chk('D6 a mobilidade de 30 dias atrás não aparece em nenhum dos dois períodos', not (r#>'{current,mobility,regions}')::text like '%core%' and not (r#>'{previous,mobility,regions}')::text like '%core%', null);
  insert into public.mobility_sessions (patient_id, performed_on, duration_min, regions, difficulty) values (p2, cur - 2, 15, array['ombros'], 2);
  r2 := pg_temp.mm(a2, p2, 'prev_week');
  perform pg_temp.chk('D4 só mobilidade (Camila): força sem dado, mobilidade com dado (15 min, ombros)', not (r2#>>'{current,has_strength}')::boolean and (r2#>>'{current,mobility,has_data}')::boolean and (r2#>>'{current,mobility,minutes}')::int = 15 and (r2#>>'{current,sets_total}')::int = 0, r2#>>'{current,mobility}');
  delete from public.mobility_sessions where patient_id = p2;

  -- ═════════ E. Período vazio: nada registrado = sem dado (a tela diz "Sem treino registrado no período", nunca mapa zerado como resultado)
  r2 := pg_temp.mm(a2, p2, 'week');
  perform pg_temp.chk('E1 sem treino: has_strength falso, 0 séries, fonte "nenhuma", 0 sessões', not (r2#>>'{current,has_strength}')::boolean and (r2#>>'{current,sets_total}')::int = 0 and r2#>>'{current,source}' = 'nenhuma' and (r2#>>'{current,sessions}')::int = 0, r2#>>'{current}');
  perform pg_temp.chk('E2 sem mobilidade: has_data falso e regiões []', not (r2#>>'{current,mobility,has_data}')::boolean and r2#>'{current,mobility,regions}' = '[]'::jsonb, r2#>>'{current,mobility}');
  perform pg_temp.chk('E3 o aviso de leitura vai no retorno (não é ativação, hipertrofia nem recuperação)', r2->>'notice' like '%não ativação do músculo%' and r2->>'notice' like '%recuperação%', r2->>'notice');
  perform pg_temp.ev(p2, cur - 3, 'completed', gen_random_uuid()::text); perform pg_temp.ev(p2, cur - 3, 'completed', 'treino-de-teste-sem-uuid');
  r2 := pg_temp.mm(a2, p2, 'prev_week');
  perform pg_temp.chk('E4 treino apagado e id que não é uuid: 2 sessões sem séries, sem erro e sem mapa de resultado', (r2#>>'{current,sessions}')::int = 2 and (r2#>>'{current,sessions_without_sets}')::int = 2 and not (r2#>>'{current,has_strength}')::boolean, r2#>>'{current}');
  delete from public.activity_events where patient_id = p2;

  -- ═════════ F. Períodos: semana atual, anterior e 4 semanas, cada um com o período comparável anterior; fuso BRT
  perform pg_temp.ev(p1, cur, 'completed', wcur::text);           -- segunda desta semana (a semana atual sempre inclui a segunda)
  perform pg_temp.ev(p1, cur - 22, 'completed', wold::text);      -- 22 dias antes de segunda: cai no período anterior das 4 semanas
  perform pg_temp.ev(p1, cur - 60, 'completed', wold::text);      -- fora de tudo
  r := pg_temp.mm(a2, p1, 'week');
  perform pg_temp.chk('F1 semana atual: só os 6 de hack desta semana (quadríceps 6), sem nada da semana passada', pg_temp.mu(r, 'current', 'quadriceps', 'primary') = 6 and (r#>>'{current,sets_total}')::int = 6 and (r->>'partial')::boolean, r#>>'{current,sets_total}');
  perform pg_temp.chk('F2 o comparativo da semana atual é a semana anterior inteira (9 séries; peito 6)', (r#>>'{previous,sets_total}')::int = 9 and pg_temp.mu(r, 'previous', 'chest', 'primary') = 6, r#>>'{previous,sets_total}');
  perform pg_temp.chk('F3 os limites voltam no retorno (segunda a hoje; anterior de 7 dias)', (r#>>'{current,from}')::date = cur and (r#>>'{previous,from}')::date = cur - 7 and (r#>>'{previous,to}')::date = cur - 1 and (r#>>'{previous,days}')::int = 7, r#>>'{previous}');
  r := pg_temp.mm(a2, p1, 'prev_week');
  perform pg_temp.chk('F4 semana anterior: 9 séries (não inclui a segunda desta semana) e comparativo é a retrasada vazia', (r#>>'{current,sets_total}')::int = 9 and (r#>>'{previous,sets_total}')::int = 0 and not (r->>'partial')::boolean, r#>>'{previous}');
  perform pg_temp.ev(p1, cur - 18, 'completed', w2::text);  -- 18 dias antes de segunda: dentro das 4 semanas, fora das 3
  r := pg_temp.mm(a2, p1, '4weeks');
  perform pg_temp.chk('F5 4 semanas: 9 + 6 + 4 (treino de 18 dias antes de segunda) = 19 séries; o treino de 60 dias atrás não entra', (r#>>'{current,sets_total}')::int = 19, r#>>'{current,sets_total}');
  perform pg_temp.chk('F6 comparativo das 4 semanas: as 4 anteriores (o treino de 22 dias antes = 7 séries de supino)', (r#>>'{previous,sets_total}')::int = 7 and (r#>>'{previous,days}')::int = 28 and (r#>>'{previous,to}')::date = cur - 22, r#>>'{previous}');
  -- fuso: 23h30 de domingo (BRT) é domingo, não segunda em UTC
  perform pg_temp.ev(p1, cur - 1, 'completed', wold::text, 23);
  r := pg_temp.mm(a2, p1, 'prev_week');
  perform pg_temp.chk('F7 evento às 23h BRT de domingo fica na semana que termina nesse domingo (não vaza para a seguinte): 16 séries', (r#>>'{current,sets_total}')::int = 16, r#>>'{current,sets_total}');
  r := pg_temp.mm(a2, p1, 'week');
  perform pg_temp.chk('F8 ... e a semana atual continua com 6', (r#>>'{current,sets_total}')::int = 6, null);
  delete from public.activity_events where patient_id = p1 and payload->>'workoutId' = wold::text;
  perform pg_temp.expect('F9 período inválido é recusado', '22023/PERIOD_INVALID', format($q$select public.patient_muscle_map(%L, 'ano')$q$, p1));
  perform pg_temp.as_user(a2);
  perform pg_temp.expect('F10 período nulo é recusado', '22023/PERIOD_INVALID', format($q$select public.patient_muscle_map(%L, null)$q$, p1));
  perform pg_temp.su();

  -- ═════════ G. Quem lê: Recepção e Financeiro não abrem; outra clínica não abre; paciente vê só o seu
  perform pg_temp.as_user(a3);
  perform pg_temp.expect('G1 Recepção não abre o mapa muscular', '42501/NOT_ALLOWED', format($q$select public.patient_muscle_map(%L, 'week')$q$, p1));
  perform pg_temp.su(); perform pg_temp.as_user(a5);
  perform pg_temp.expect('G2 Financeiro não abre o mapa muscular', '42501/NOT_ALLOWED', format($q$select public.patient_muscle_map(%L, 'week')$q$, p1));
  perform pg_temp.su(); perform pg_temp.as_user(a2);
  perform pg_temp.expect('G3 a equipe da clínica A não abre paciente da clínica B', '42501/NOT_ALLOWED', format($q$select public.patient_muscle_map(%L, 'week')$q$, p3));
  perform pg_temp.su(); perform pg_temp.as_user(b1);
  perform pg_temp.expect('G4 a equipe da clínica B não abre paciente da clínica A', '42501/NOT_ALLOWED', format($q$select public.patient_muscle_map(%L, 'week')$q$, p1));
  perform pg_temp.su();
  perform pg_temp.chk('G5 o admin da clínica A abre', (pg_temp.mm(a1, p1, 'prev_week')#>>'{current,sets_total}')::int = 9, null);
  perform pg_temp.ev(p3, cur - 3, 'completed', wb::text);
  r := pg_temp.mm(b1, p3, 'prev_week');
  perform pg_temp.chk('G6 a clínica B vê só os dados do Beto (9 séries do supino dele; nada da Mariana)', (r#>>'{current,sets_total}')::int = 9 and pg_temp.mu(r, 'current', 'quadriceps', 'primary') = 0, r#>>'{current,sets_total}');
  perform pg_temp.chk('G7 a Mariana abre o próprio mapa (my_muscle_map) com os mesmos números da equipe', (pg_temp.mine(e1, 'prev_week')#>>'{current,sets_total}')::int = 9 and pg_temp.mine(e1, 'prev_week')->'current' = pg_temp.mm(a2, p1, 'prev_week')->'current', null);
  perform pg_temp.chk('G8 a Camila abre o dela, sem nada da Mariana (período vazio)', not (pg_temp.mine(e2, 'prev_week')#>>'{current,has_strength}')::boolean, null);
  perform pg_temp.as_user(a2);
  perform pg_temp.expect('G9 profissional não abre my_muscle_map', '42501/NOT_PATIENT', $q$select public.my_muscle_map('week')$q$);
  perform pg_temp.su(); perform pg_temp.as_user(e1);
  perform pg_temp.expect('G10 paciente não abre o mapa de outro paciente', '42501/NOT_ALLOWED', format($q$select public.patient_muscle_map(%L, 'week')$q$, p2));
  perform pg_temp.expect('G11 paciente não abre nem o próprio pela via do profissional', '42501/NOT_ALLOWED', format($q$select public.patient_muscle_map(%L, 'week')$q$, p1));
  perform pg_temp.expect('G12 a função privada não é chamada direto', '42501', format($q$select private.muscle_map(%L, 'week')$q$, p1));
  perform pg_temp.su(); execute 'set local role anon';
  perform pg_temp.expect('G13 anônimo não abre o mapa', '42501', format($q$select public.patient_muscle_map(%L, 'week')$q$, p1));
  perform pg_temp.expect('G14 anônimo não abre my_muscle_map', '42501', $q$select public.my_muscle_map('week')$q$);
  perform pg_temp.su();

  -- ═════════ H. A classificação da biblioteca: pendente que passa a classificado entra; editar depois NÃO reescreve o registrado
  perform pg_temp.as_user(a2);
  perform public.update_exercise_classification('biceps_rosca-scott', 'forca', 'biceps', array['forearms'], 'barra', 'isolador', '{}');
  perform pg_temp.su();
  r := pg_temp.mm(a2, p1, 'prev_week');
  perform pg_temp.chk('H1 Rosca Scott classificada: as 3 séries previstas entram (bíceps 3, antebraços 3 de apoio) e "não classificado" cai para 2', pg_temp.mu(r, 'current', 'biceps', 'primary') = 3 and pg_temp.mu(r, 'current', 'forearms', 'secondary') = 3 and (r#>>'{current,unclassified_sets}')::int = 2, r#>>'{current,unclassified_sets}');
  perform pg_temp.chk('H2 o total sobe para 12 e continua igual à soma dos primários', (r#>>'{current,sets_total}')::int = 12 and pg_temp.sum_primary(r, 'current') = 12, null);
  perform pg_temp.as_user(a2);
  perform public.update_exercise_classification('peito_supino-reto-halteres', 'forca', 'shoulders', array['triceps'], 'halteres', 'empurrar_horizontal', '{}');
  perform pg_temp.su();
  r := pg_temp.mm(a2, p1, 'prev_week');
  perform pg_temp.chk('H3 reclassificar o supino NÃO reescreve a série registrada: peito registrado continua 1 (a série com versão 1 mantém a classificação que a paciente viu; a antiga, sem vínculo, segue a atual)', pg_temp.mu(r, 'current', 'chest', 'primary_logged') = 1 and pg_temp.mu(r, 'current', 'shoulders', 'primary_logged') = 1, pg_temp.mu(r, 'current', 'chest', 'primary_logged')::text);
  perform pg_temp.chk('H4 o previsto usa a classificação atual: o supino previsto (4) agora pinta ombros como primário', pg_temp.mu(r, 'current', 'chest', 'primary_planned') = 0 and pg_temp.mu(r, 'current', 'shoulders', 'primary_planned') = 4, null);

  -- ═════════ I. Desempenho: uma chamada, com índice (3000 eventos, 6000 séries e 400 mobilidades da paciente)
  insert into public.activity_events (patient_id, type, payload, created_at) select p1, case when g % 3 = 0 then 'workout_checked' else 'weight_logged' end, jsonb_build_object('workoutId', w1::text, 'action', 'completed'), now() - (g || ' hours')::interval from generate_series(1, 3000) g;
  insert into public.workout_session_logs (patient_id, workout_id, performed_on, completed_at) select p1, w2, (now() at time zone 'America/Sao_Paulo')::date - g, now() - (g || ' days')::interval from generate_series(1, 300) g;
  insert into public.workout_set_logs (session_log_id, exercise_name, set_index, weight_kg, reps_done) select l.id, 'Supino reto com halteres', s, 10, 10 from public.workout_session_logs l, generate_series(1, 20) s where l.patient_id = p1;
  insert into public.mobility_sessions (patient_id, performed_on, duration_min, regions, difficulty) select p1, (now() at time zone 'America/Sao_Paulo')::date - g, 10, array['quadril'], 2 from generate_series(1, 400) g;
  perform pg_temp.chk('I1 existem os índices usados (eventos de treino, execuções, séries, mobilidade e exercícios do treino)', (select count(*) from pg_indexes where indexname in ('activity_events_patient_workout_idx', 'workout_session_logs_patient_performed_idx', 'workout_set_logs_session_idx', 'mobility_sessions_patient_idx', 'workout_exercises_workout_idx')) = 5, null);
  t0 := clock_timestamp(); r := pg_temp.mm(a2, p1, '4weeks'); ms := extract(epoch from clock_timestamp() - t0) * 1000;
  perform pg_temp.chk('I2 as 4 semanas abrem em uma chamada e bem abaixo de 1 s com volume realista (' || round(ms) || ' ms)', ms < 1000 and (r#>>'{current,sets_total}')::int > 0, ms::text);
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
