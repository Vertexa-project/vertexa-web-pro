-- Prova SQL da Entrega 2 do cartão 2055 (Quadro #2055): semana de treinamento — força, cardio e mobilidade (realizado x meta travado em 100 com extras à parte),
-- calendário por dia (planejado, realizado, parcial, sem registro, descanso), cobertura, metas, isolamento entre clínicas e Recepção sem acesso. Postgres LOCAL descartável.
-- Uso: scripts/c2055-e2-sql-proof.sh. Fixture: c2055_e1_stub.sql + c2055_e2_stub.sql (clínica A: a1 admin, a2 educador físico, a3 Recepção, a4 nutricionista, a5 Financeiro; e1 Mariana, e2 Camila; clínica B: b1, e3 Beto).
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
create function pg_temp.ev(p_pat uuid, p_day date, p_action text, p_workout text) returns void language sql as
$$ insert into public.activity_events (patient_id, type, payload, created_at) values (p_pat, 'workout_checked', jsonb_build_object('workoutId', p_workout, 'action', p_action), pg_temp.at(p_day, 12)) $$;
create function pg_temp.st(r jsonb, i int) returns text language sql as $$ select r->'days'->i->>'state' $$;
-- lê a semana como o usuário (profissional) e devolve jsonb
create function pg_temp.wkq(p_prof uuid, p_pat uuid, p_week date) returns jsonb language plpgsql as $$
declare r jsonb;
begin perform pg_temp.as_user(p_prof); r := public.patient_training_week(p_pat, p_week); perform pg_temp.su(); return r; end $$;
grant execute on function pg_temp.at(date, int), pg_temp.ev(uuid, date, text, text), pg_temp.st(jsonb, int), pg_temp.wkq(uuid, uuid, date) to public;

do $t$ declare
  a1 uuid := '00000000-0000-0000-0000-0000000000a1'; a2 uuid := '00000000-0000-0000-0000-0000000000a2'; a3 uuid := '00000000-0000-0000-0000-0000000000a3';
  a4 uuid := '00000000-0000-0000-0000-0000000000a4'; a5 uuid := '00000000-0000-0000-0000-0000000000a5'; b1 uuid := '00000000-0000-0000-0000-0000000000b1';
  e1 uuid := '00000000-0000-0000-0000-0000000000e1'; e2 uuid := '00000000-0000-0000-0000-0000000000e2'; e3 uuid := '00000000-0000-0000-0000-0000000000e3'; e4 uuid := '00000000-0000-0000-0000-0000000000e4';
  p1 uuid := e1; p2 uuid := e2; p3 uuid := e3;
  today date := (now() at time zone 'America/Sao_Paulo')::date; cur date := date_trunc('week', (now() at time zone 'America/Sao_Paulo')::date::timestamp)::date;
  wk0 date := cur - 14; wk1 date := cur - 21; old date := cur - 140;
  r jsonb; r2 jsonb; plan1 uuid := gen_random_uuid(); plan2 uuid := gen_random_uuid(); w uuid; ses uuid; n int; t0 timestamptz; ms numeric;
  plan3 uuid := gen_random_uuid(); wa2 uuid := gen_random_uuid(); wa uuid := gen_random_uuid(); wb uuid := gen_random_uuid(); wc uuid := gen_random_uuid(); wx uuid := gen_random_uuid(); wy uuid := gen_random_uuid();
begin
  -- Fixture. Mariana (p1): plano A seg, B qua, C sex, criado 30 dias antes de wk0; Camila (p2): treino todo dia (dow 0..6), 1 exercício de 4 séries; Beto (p3, clínica B): sem plano.
  insert into public.workout_plans (id, patient_id, created_at) values (plan1, p1, pg_temp.at(wk0 - 30, 9)), (plan2, p2, pg_temp.at(wk1 - 30, 9));
  insert into public.workouts (id, workout_plan_id, letter, name, day_index) values (wa, plan1, 'A', 'Treino A', 1), (wb, plan1, 'B', 'Treino B', 3), (wc, plan1, 'C', 'Treino C', 5);
  insert into public.workouts (workout_plan_id, letter, name, day_index) select plan2, chr(65 + g), 'Treino ' || chr(65 + g), g from generate_series(0, 6) g;
  insert into public.workout_exercises (workout_id, sets) select id, 4 from public.workouts where workout_plan_id = plan2;
  -- rascunho mais novo da Mariana: não é o plano ativo
  insert into public.workout_plans (patient_id, created_at, is_draft) values (p1, pg_temp.at(wk0 - 1, 9), true);
  insert into public.workouts (workout_plan_id, letter, name, day_index) select id, 'Z', 'Rascunho', 2 from public.workout_plans where patient_id = p1 and is_draft;

  -- ═════════ A. Força: 5 de 4 = 100% + 1 extra (semana wk0 da Mariana: 5 treinos concluídos, 3 previstos)
  perform pg_temp.ev(p1, wk0, 'started', wa::text); perform pg_temp.ev(p1, wk0, 'completed', wa::text);   -- seg (A), started+completed = 1 treino
  perform pg_temp.ev(p1, wk0 + 1, 'completed', wx::text);   -- ter (sem treino previsto)
  perform pg_temp.ev(p1, wk0 + 2, 'completed', wb::text);   -- qua (B)
  perform pg_temp.ev(p1, wk0 + 3, 'completed', wy::text);   -- qui (sem treino previsto)
  perform pg_temp.ev(p1, wk0 + 4, 'completed', wc::text);   -- sex (C)
  r := pg_temp.wkq(a2, p1, wk0);
  perform pg_temp.chk('A1 sem meta definida: o padrão vem do plano ativo (3 dias previstos) e a tela sabe disso (goal_source = plano)', (r#>>'{strength,goal}')::int = 3 and r#>>'{strength,goal_source}' = 'plano', r->>'strength');
  perform pg_temp.as_user(a2); perform public.set_training_goals(p1, 4, null); perform pg_temp.su();
  r := pg_temp.wkq(a2, p1, wk0);
  perform pg_temp.chk('A2 5/4: força 5 de 4, cumprimento travado em 100% e 1 extra', (r#>>'{strength,done}')::int = 5 and (r#>>'{strength,goal}')::int = 4 and (r#>>'{strength,pct}')::int = 100 and (r#>>'{strength,extra}')::int = 1, r->>'strength');
  perform pg_temp.chk('A3 a meta definida vale mais que o plano (goal_source = definida)', r#>>'{strength,goal_source}' = 'definida', null);
  perform pg_temp.chk('A4 started + completed do mesmo treino contam 1 só (5, não 6)', (r#>>'{strength,done}')::int = 5, null);
  perform pg_temp.chk('A5 a semana vai de segunda a domingo (BRT), 7 dias', (r->>'week_start')::date = wk0 and (r->>'week_end')::date = wk0 + 6 and jsonb_array_length(r->'days') = 7 and (r->'days'->0->>'dow')::int = 1 and (r->'days'->6->>'dow')::int = 7, r->>'week_start');
  perform pg_temp.chk('A6 o rascunho (quarta/ter) não vira dia previsto: terça fica sem treino no plano', (r->'days'->1->>'planned')::int = 0, r->'days'->1->>'planned');
  -- 3 de 4 = 75% sem extra e 4/4 = 100% sem extra
  delete from public.activity_events where patient_id = p1 and payload->>'workoutId' in (wx::text, wy::text);
  r := pg_temp.wkq(a2, p1, wk0);
  perform pg_temp.chk('A7 3 de 4 = 75% e nenhum extra', (r#>>'{strength,done}')::int = 3 and (r#>>'{strength,pct}')::int = 75 and (r#>>'{strength,extra}')::int = 0, r->>'strength');
  perform pg_temp.ev(p1, wk0 + 1, 'completed', wx::text);
  r := pg_temp.wkq(a2, p1, wk0);
  perform pg_temp.chk('A8 4 de 4 = 100% e nenhum extra (o limite não vira extra)', (r#>>'{strength,pct}')::int = 100 and (r#>>'{strength,extra}')::int = 0, r->>'strength');
  perform pg_temp.ev(p1, wk0 + 3, 'completed', wy::text);
  -- calendário
  r := pg_temp.wkq(a2, p1, wk0);
  perform pg_temp.chk('A9 seg, qua e sex previstos e feitos = realizado', pg_temp.st(r, 0) = 'realizado' and pg_temp.st(r, 2) = 'realizado' and pg_temp.st(r, 4) = 'realizado', (select string_agg(x->>'state', ',') from jsonb_array_elements(r->'days') x));
  perform pg_temp.chk('A10 treino feito num dia sem previsão também é realizado (extra)', pg_temp.st(r, 1) = 'realizado' and pg_temp.st(r, 3) = 'realizado', null);
  perform pg_temp.chk('A11 sábado e domingo, sem treino no plano e sem registro, são descanso (não atraso)', pg_temp.st(r, 5) = 'descanso' and pg_temp.st(r, 6) = 'descanso', null);

  -- ═════════ B. Cardio em minutos e mobilidade em sessões: nunca se misturam
  insert into public.activity_sessions (patient_id, modality, duration_min, performed_at) values (p1, 'corrida', 30, pg_temp.at(wk0 + 1, 18)), (p1, 'ciclismo', 35, pg_temp.at(wk0 + 4, 7)), (p1, 'corrida', 20, pg_temp.at(wk0 + 7, 7)), (p1, 'corrida', 20, pg_temp.at(wk0 - 1, 23));
  insert into public.mobility_sessions (patient_id, performed_on, duration_min, regions, difficulty, context) values (p1, wk0 + 3, 10, array['quadril'], 3, 'independente');
  r := pg_temp.wkq(a2, p1, wk0);
  perform pg_temp.chk('B1 cardio soma MINUTOS (30 + 35 = 65) e só os da semana (segunda seguinte e domingo anterior ficam fora)', (r#>>'{cardio,minutes}')::int = 65 and (r#>>'{cardio,sessions}')::int = 2, r->>'cardio');
  perform pg_temp.chk('B2 cardio sem meta: meta e % nulos, nunca 0%', r#>'{cardio,goal}' = 'null'::jsonb and r#>'{cardio,pct}' = 'null'::jsonb and (r#>>'{cardio,extra_minutes}')::int = 0, r->>'cardio');
  perform pg_temp.as_user(a2); perform public.set_training_goals(p1, 4, 90); perform pg_temp.su();
  r := pg_temp.wkq(a2, p1, wk0);
  perform pg_temp.chk('B3 cardio 65 de 90 min = 72% sem extra', (r#>>'{cardio,goal}')::int = 90 and (r#>>'{cardio,pct}')::int = 72 and (r#>>'{cardio,extra_minutes}')::int = 0, r->>'cardio');
  perform pg_temp.as_user(a2); perform public.set_training_goals(p1, 4, 60); perform pg_temp.su();
  r := pg_temp.wkq(a2, p1, wk0);
  perform pg_temp.chk('B4 cardio 65 de 60 min = 100% e 5 minutos extras (extras em minutos, não em sessões)', (r#>>'{cardio,pct}')::int = 100 and (r#>>'{cardio,extra_minutes}')::int = 5, r->>'cardio');
  perform pg_temp.chk('B5 minutos e sessões separados: força segue 5 sessões, cardio 65 min, mobilidade 1 sessão e 10 min', (r#>>'{strength,done}')::int = 5 and (r#>>'{cardio,minutes}')::int = 65 and (r#>>'{mobility,done}')::int = 1 and (r#>>'{mobility,minutes}')::int = 10, null);
  perform pg_temp.chk('B6 o cardio não entra na força nem os minutos da mobilidade no cardio (mesma meta de força segue 4)', (r#>>'{strength,goal}')::int = 4 and (r#>>'{strength,extra}')::int = 1, r->>'strength');
  perform pg_temp.chk('B7 o dia traz sessões de força, minutos de cardio e sessões de mobilidade em campos separados', (r->'days'->1->>'cardio_min')::int = 30 and (r->'days'->1->>'strength_done')::int = 1 and (r->'days'->3->>'mobility_done')::int = 1, r->'days'->>1);
  perform pg_temp.chk('B8 a mobilidade usa a meta da Entrega 1 (sem meta = nula, nunca 0%)', r#>'{mobility,goal}' = 'null'::jsonb and r#>'{mobility,pct}' = 'null'::jsonb, r->>'mobility');
  perform pg_temp.as_user(a2); perform public.set_mobility_goal(p1, 3); perform pg_temp.su();
  r := pg_temp.wkq(a2, p1, wk0);
  perform pg_temp.chk('B9 mobilidade 1 de 3 = 33% (meta reaproveitada de patient_mobility_goals)', (r#>>'{mobility,goal}')::int = 3 and (r#>>'{mobility,pct}')::int = 33, r->>'mobility');
  perform pg_temp.as_user(a2); perform public.set_training_goals(p1, null, null); perform pg_temp.su();
  r := pg_temp.wkq(a2, p1, wk0);
  perform pg_temp.chk('B10 tirar as metas: cardio volta a sem meta e a força volta ao padrão do plano', r#>'{cardio,goal}' = 'null'::jsonb and r#>>'{strength,goal_source}' = 'plano' and (select count(*) from public.patient_training_goals where patient_id = p1) = 0, r->>'cardio');
  perform pg_temp.as_user(a2); perform public.set_training_goals(p1, 4, 60); perform pg_temp.su();

  -- ═════════ C. Sem meta nunca é 0%
  r := pg_temp.wkq(b1, p3, wk0);
  perform pg_temp.chk('C1 sem plano e sem meta: força, cardio e mobilidade sem meta e % nulos (nunca 0%)', r#>'{strength,goal}' = 'null'::jsonb and r#>'{strength,pct}' = 'null'::jsonb and r#>'{cardio,pct}' = 'null'::jsonb and r#>'{mobility,pct}' = 'null'::jsonb and r#>>'{strength,goal_source}' is null, r::text);
  perform pg_temp.chk('C2 sem meta o extra é 0 (nada é "além" de uma meta que não existe)', (r#>>'{strength,extra}')::int = 0 and (r#>>'{cardio,extra_minutes}')::int = 0, null);
  perform pg_temp.chk('C3 sem plano nem registro os dias são nada previsto (não descanso nem atraso)', (select bool_and(x->>'state' = 'nada_previsto') from jsonb_array_elements(r->'days') x), null);
  perform pg_temp.chk('C4 cobertura sem oportunidade também é não aplicável (nula)', r#>'{coverage,pct}' = 'null'::jsonb and (r#>>'{coverage,opportunities}')::int = 0, r->>'coverage');
  perform pg_temp.chk('C5 semana de antes do plano existir não vira meta nem atraso (plano novo não pune o passado)', (select (x#>>'{strength,goal}') is null and (select bool_and(y->>'state' = 'nada_previsto') from jsonb_array_elements(x->'days') y) from (select pg_temp.wkq(a2, p2, old)) _(x)), null);

  -- ═════════ D. Parcial, sem registro, descanso, cobertura (semana wk1 da Camila: treino todo dia, 4 séries cada)
  insert into public.workout_session_logs (id, patient_id, workout_id, performed_on, started_at, completed_at) select gen_random_uuid(), p2, w.id, wk1 + w.day_index - 1, pg_temp.at(wk1 + w.day_index - 1, 9), pg_temp.at(wk1 + w.day_index - 1, 10)
    from public.workouts w where w.workout_plan_id = plan2 and w.day_index = 1;                                  -- seg: concluída
  insert into public.workout_session_logs (id, patient_id, workout_id, performed_on, started_at, completed_at) select gen_random_uuid(), p2, w.id, wk1 + 1, pg_temp.at(wk1 + 1, 9), pg_temp.at(wk1 + 1, 10)
    from public.workouts w where w.workout_plan_id = plan2 and w.day_index = 2;                                  -- ter: concluída com 2 de 4 séries
  insert into public.workout_session_logs (id, patient_id, workout_id, performed_on, started_at) select gen_random_uuid(), p2, w.id, wk1 + 2, pg_temp.at(wk1 + 2, 9)
    from public.workouts w where w.workout_plan_id = plan2 and w.day_index = 3;                                  -- qua: iniciada, nunca concluída
  insert into public.workout_set_logs (session_log_id, exercise_name, set_index, weight_kg, reps_done) select l.id, 'Ex', g, 10, 10 from public.workout_session_logs l, generate_series(1, 4) g
    where l.patient_id = p2 and l.performed_on = wk1;                                                             -- seg: 4 séries
  insert into public.workout_set_logs (session_log_id, exercise_name, set_index, weight_kg, reps_done) select l.id, 'Ex', g, 10, 10 from public.workout_session_logs l, generate_series(1, 2) g
    where l.patient_id = p2 and l.performed_on = wk1 + 1;                                                         -- ter: 2 séries
  insert into public.rest_days (patient_id, rest_on) values (p2, wk1 + 4);                                        -- sex: descanso marcado
  r := pg_temp.wkq(a2, p2, wk1);
  perform pg_temp.chk('D1 sessão concluída com as séries previstas = realizado', pg_temp.st(r, 0) = 'realizado', (select string_agg(x->>'state', ',') from jsonb_array_elements(r->'days') x));
  perform pg_temp.chk('D2 concluída com séries abaixo do previsto (2 de 4) = parcial, e conta como treino feito', pg_temp.st(r, 1) = 'parcial', (select string_agg(x->>'state', ',') from jsonb_array_elements(r->'days') x));
  perform pg_temp.chk('D3 sessão iniciada sem concluir = parcial e NÃO conta no realizado', pg_temp.st(r, 2) = 'parcial' and (r#>>'{strength,done}')::int = 2, r->>'strength');
  perform pg_temp.chk('D4 passado planejado sem nada = sem registro', pg_temp.st(r, 3) = 'sem_registro' and pg_temp.st(r, 5) = 'sem_registro' and pg_temp.st(r, 6) = 'sem_registro', null);
  perform pg_temp.chk('D5 dia de descanso marcado pela paciente = descanso (não atraso, mesmo com treino previsto)', pg_temp.st(r, 4) = 'descanso', null);
  perform pg_temp.chk('D6 sem meta definida, força usa os 7 dias do plano e mostra % real (2 de 7 = 29%)', (r#>>'{strength,goal}')::int = 7 and r#>>'{strength,goal_source}' = 'plano' and (r#>>'{strength,pct}')::int = 29, r->>'strength');
  perform pg_temp.chk('D7 cobertura = dias com registro válido / oportunidades (dias com treino previsto que já passaram, sem o descanso marcado): 2 de 6 = 33%', (r#>>'{coverage,valid}')::int = 2 and (r#>>'{coverage,opportunities}')::int = 6 and (r#>>'{coverage,pct}')::int = 33, r->>'coverage');
  perform pg_temp.chk('D8 a sessão só iniciada (parcial) não conta como registro válido na cobertura', (r#>>'{coverage,valid}')::int = 2, null);
  -- Mariana wk0: seg, qua e sex previstos e todos com registro: cobertura 3 de 3
  r := pg_temp.wkq(a2, p1, wk0);
  perform pg_temp.chk('D9 cobertura da Mariana = 3 de 3 = 100% (extras de ter/qui não entram como oportunidade)', (r#>>'{coverage,valid}')::int = 3 and (r#>>'{coverage,opportunities}')::int = 3 and (r#>>'{coverage,pct}')::int = 100, r->>'coverage');

  -- dia com 2 treinos previstos e 1 feito (Beto): parcial, 1 de 2 pelo padrão do plano
  insert into public.workout_plans (id, patient_id, created_at) values (plan3, p3, pg_temp.at(wk0 - 30, 9));
  insert into public.workouts (id, workout_plan_id, letter, name, day_index) values (wa2, plan3, 'A', 'Treino A', 1), (gen_random_uuid(), plan3, 'B', 'Treino B', 1);
  perform pg_temp.ev(p3, wk0, 'completed', wa2::text);
  perform pg_temp.ev(p3, wk0 + 1, 'started', wa2::text);   -- terça: só iniciado
  r := pg_temp.wkq(b1, p3, wk0);
  perform pg_temp.chk('D10 dia com 2 treinos previstos e só 1 feito = parcial (não realizado); treino só iniciado (evento) é parcial e não conta', pg_temp.st(r, 0) = 'parcial' and pg_temp.st(r, 1) = 'parcial' and (r#>>'{strength,done}')::int = 1 and (r#>>'{strength,goal}')::int = 2 and (r#>>'{strength,pct}')::int = 50, r->>'strength');

  -- ═════════ E. Futuro não é atraso (semana atual da Camila: plano todo dia, nada registrado)
  delete from public.workout_session_logs where patient_id = p2 and performed_on >= cur;
  r := pg_temp.wkq(a2, p2, cur);
  perform pg_temp.chk('E1 hoje e os dias futuros previstos são "planejado" (nunca sem registro)', (select count(*) from jsonb_array_elements(r->'days') x where x->>'state' = 'planejado') = 8 - extract(isodow from today)::int, (select string_agg(x->>'state', ',') from jsonb_array_elements(r->'days') x));
  perform pg_temp.chk('E2 só os dias que já passaram viram sem registro', (select count(*) from jsonb_array_elements(r->'days') x where x->>'state' = 'sem_registro') = extract(isodow from today)::int - 1, null);
  perform pg_temp.chk('E3 nenhum dia futuro tem estado de atraso, parcial ou realizado', not exists (select 1 from jsonb_array_elements(r->'days') x where (x->>'date')::date > today and x->>'state' <> 'planejado'), null);
  perform pg_temp.chk('E4 a semana atual marca hoje e o futuro nos dias', (select count(*) from jsonb_array_elements(r->'days') x where (x->>'is_today')::boolean) = 1 and (select count(*) from jsonb_array_elements(r->'days') x where (x->>'is_future')::boolean) = 7 - (extract(isodow from today)::int - 1) - 1, null);
  perform pg_temp.chk('E5 cobertura na semana atual: dia de hoje sem registro ainda não é oportunidade perdida', (r#>>'{coverage,opportunities}')::int = extract(isodow from today)::int - 1, r->>'coverage');
  perform pg_temp.ev(p2, today, 'completed', (select id::text from public.workouts where workout_plan_id = plan2 and day_index = extract(dow from today)::int));
  r := pg_temp.wkq(a2, p2, cur);
  perform pg_temp.chk('E6 treino feito hoje: hoje = realizado e vira oportunidade com registro', (select x->>'state' from jsonb_array_elements(r->'days') x where (x->>'is_today')::boolean) = 'realizado' and (r#>>'{coverage,opportunities}')::int = extract(isodow from today)::int and (r#>>'{coverage,valid}')::int = 1, r->>'coverage');

  -- ═════════ F. Navegação por semanas
  r := pg_temp.wkq(a2, p1, cur);
  perform pg_temp.chk('F1 semana atual: tem semana anterior e não tem próxima', (r->>'is_current')::boolean and (r->>'prev_week')::date = cur - 7 and r->'next_week' = 'null'::jsonb, null);
  r := pg_temp.wkq(a2, p1, wk0);
  perform pg_temp.chk('F2 semana passada: anterior e próxima apontam para as segundas vizinhas', not (r->>'is_current')::boolean and (r->>'prev_week')::date = wk0 - 7 and (r->>'next_week')::date = wk0 + 7, null);
  r := pg_temp.wkq(a2, p1, cur + 21);
  perform pg_temp.chk('F3 pedir semana futura devolve a semana atual (não existe futuro para navegar)', (r->>'week_start')::date = cur and (r->>'is_current')::boolean, null);
  r := pg_temp.wkq(a2, p1, wk0 + 3);
  perform pg_temp.chk('F4 uma data no meio da semana abre a semana inteira (segunda)', (r->>'week_start')::date = wk0, null);
  r := pg_temp.wkq(a2, p1, null);
  perform pg_temp.chk('F5 sem data = semana atual', (r->>'week_start')::date = cur, null);
  perform pg_temp.chk('F6 um treino na semana vizinha não vaza (segunda 00h BRT é da semana nova)', (select (x#>>'{strength,done}')::int from (select pg_temp.wkq(a2, p1, wk0 + 7)) _(x)) = 0, null);

  -- ═════════ G. Quem lê e quem define (RLS e RPC)
  -- Mariana (paciente) lê a própria semana
  perform pg_temp.as_user(e1); r := public.my_training_week(wk0); perform pg_temp.su();
  perform pg_temp.chk('G1 a paciente lê a PRÓPRIA semana com os mesmos números do profissional', (r#>>'{strength,done}')::int = 5 and (r#>>'{cardio,minutes}')::int = 65 and r->'can_set_goal' is null, r->>'strength');
  perform pg_temp.as_user(e1); perform pg_temp.expect('G2 a paciente não lê a semana de outra paciente', '42501/NOT_ALLOWED', format($q$select public.patient_training_week(%L)$q$, p2)); perform pg_temp.su();
  perform pg_temp.as_user(e1); perform pg_temp.expect('G3 a paciente não define a meta (nem a dela)', '42501/NOT_ALLOWED', format($q$select public.set_training_goals(%L, 3, 30)$q$, p1)); perform pg_temp.su();
  perform pg_temp.as_user(a2); perform pg_temp.expect('G4 profissional não usa a semana "da paciente" (my_training_week)', '42501/NOT_PATIENT', $q$select public.my_training_week(null)$q$); perform pg_temp.su();
  -- Isolamento entre clínicas
  perform pg_temp.as_user(b1); perform pg_temp.expect('G5 outra clínica (B) não lê a semana de paciente da clínica A', '42501/NOT_ALLOWED', format($q$select public.patient_training_week(%L)$q$, p1)); perform pg_temp.su();
  perform pg_temp.as_user(b1); perform pg_temp.expect('G6 outra clínica (B) não define meta de paciente da clínica A', '42501/NOT_ALLOWED', format($q$select public.set_training_goals(%L, 3, 30)$q$, p1)); perform pg_temp.su();
  perform pg_temp.as_user(a1); perform pg_temp.expect('G7 admin da clínica A não lê paciente da clínica B', '42501/NOT_ALLOWED', format($q$select public.patient_training_week(%L)$q$, p3)); perform pg_temp.su();
  perform pg_temp.as_user(b1); perform pg_temp.expect('G7b mesmo o admin de clínica suspensa não lê a semana do paciente dela', '42501/NOT_ALLOWED', format($q$select public.patient_training_week(%L)$q$, e4)); perform pg_temp.su();
  perform pg_temp.as_user(b1); r := public.patient_training_week(p3, wk0); perform pg_temp.su();
  perform pg_temp.chk('G8 a clínica B lê o próprio paciente', (r->>'week_start')::date = wk0, null);
  perform pg_temp.as_user(b1); n := (select count(*) from public.patient_training_goals); perform pg_temp.su();
  perform pg_temp.chk('G9 a tabela de metas não vaza metas da clínica A para a B (RLS)', n = 0, n::text);
  -- Recepção e Financeiro sem acesso
  perform pg_temp.as_user(a3); perform pg_temp.expect('G10 Recepção não abre a semana de treinamento', '42501/NOT_ALLOWED', format($q$select public.patient_training_week(%L)$q$, p1)); perform pg_temp.su();
  perform pg_temp.as_user(a3); perform pg_temp.expect('G11 Recepção não define meta', '42501/NOT_ALLOWED', format($q$select public.set_training_goals(%L, 3, 30)$q$, p1)); perform pg_temp.su();
  perform pg_temp.as_user(a3); n := (select count(*) from public.patient_training_goals); perform pg_temp.su();
  perform pg_temp.chk('G12 Recepção não lê a tabela de metas', n = 0, n::text);
  perform pg_temp.as_user(a5); perform pg_temp.expect('G13 Financeiro não abre a semana de treinamento', '42501/NOT_ALLOWED', format($q$select public.patient_training_week(%L)$q$, p1)); perform pg_temp.su();
  perform pg_temp.as_user(a5); perform pg_temp.expect('G14 Financeiro não define meta', '42501/NOT_ALLOWED', format($q$select public.set_training_goals(%L, 3, 30)$q$, p1)); perform pg_temp.su();
  -- Quem define: mesma regra da mobilidade
  perform pg_temp.as_user(a4); r := public.patient_training_week(p1, wk0); perform pg_temp.su();
  perform pg_temp.chk('G15 nutricionista lê a semana mas a tela vem sem poder definir (can_set_goal = false)', (r#>>'{strength,done}')::int = 5 and (r->>'can_set_goal')::boolean = false, null);
  perform pg_temp.as_user(a4); perform pg_temp.expect('G16 nutricionista (sem disciplina de treino) não define meta', '42501/NOT_ALLOWED', format($q$select public.set_training_goals(%L, 3, 30)$q$, p1)); perform pg_temp.su();
  perform pg_temp.as_user(a2); r := public.patient_training_week(p1, wk0); perform pg_temp.su();
  perform pg_temp.chk('G17 educador físico define a meta (can_set_goal = true)', (r->>'can_set_goal')::boolean, null);
  perform pg_temp.as_user(a1); perform public.set_training_goals(p2, 3, 100); perform pg_temp.su();
  perform pg_temp.chk('G18 admin da clínica define a meta', (select strength_sessions_per_week = 3 and cardio_minutes_per_week = 100 from public.patient_training_goals where patient_id = p2), null);
  perform pg_temp.as_user(a2); perform public.set_training_goals(p2, null, null); perform pg_temp.su();
  -- Validação
  perform pg_temp.as_user(a2);
  perform pg_temp.expect('G19 meta de força 0 é recusada', '22023/GOAL_INVALID', format($q$select public.set_training_goals(%L, 0, null)$q$, p1));
  perform pg_temp.expect('G20 meta de força 15 é recusada', '22023/GOAL_INVALID', format($q$select public.set_training_goals(%L, 15, null)$q$, p1));
  perform pg_temp.expect('G21 meta de cardio de 5 minutos é recusada', '22023/GOAL_INVALID', format($q$select public.set_training_goals(%L, null, 5)$q$, p1));
  perform pg_temp.expect('G22 meta de cardio de 1501 minutos é recusada', '22023/GOAL_INVALID', format($q$select public.set_training_goals(%L, null, 1501)$q$, p1));
  perform pg_temp.su();
  -- Acesso anônimo e função privada
  execute 'set local role anon';
  perform pg_temp.expect('G23 anônimo não abre a semana', '42501', format($q$select public.patient_training_week(%L)$q$, p1));
  perform pg_temp.expect('G26 anônimo não executa a meta', '42501', format($q$select public.set_training_goals(%L, 3, 30)$q$, p1));
  perform pg_temp.su();
  perform pg_temp.as_user(a2);
  perform pg_temp.expect('G24 a função privada da semana não é chamada direto', '42501', format($q$select private.training_week(%L, null)$q$, p1));
  perform pg_temp.expect('G25 ninguém escreve direto na tabela de metas', '42501', format($q$insert into public.patient_training_goals (patient_id, strength_sessions_per_week) values (%L, 9)$q$, p2));
  perform pg_temp.su();

  -- ═════════ H. Desempenho: uma chamada por semana, com índice (3000 eventos e 400 atividades da paciente)
  insert into public.activity_events (patient_id, type, payload, created_at) select p1, case when g % 3 = 0 then 'workout_checked' else 'weight_logged' end, jsonb_build_object('workoutId', wa::text, 'action', 'completed'), now() - (g || ' hours')::interval from generate_series(1, 3000) g;
  insert into public.activity_sessions (patient_id, modality, duration_min, performed_at) select p1, 'corrida', 20, now() - (g || ' days')::interval from generate_series(1, 400) g;
  perform pg_temp.chk('H1 existe índice parcial dos treinos por paciente e data', exists (select 1 from pg_indexes where indexname = 'activity_events_patient_workout_idx'), null);
  t0 := clock_timestamp(); r := pg_temp.wkq(a2, p1, cur); ms := extract(epoch from clock_timestamp() - t0) * 1000;
  perform pg_temp.chk('H2 a semana abre em uma chamada e bem abaixo de 1 s com volume realista (' || round(ms) || ' ms)', ms < 1000, ms::text);
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
