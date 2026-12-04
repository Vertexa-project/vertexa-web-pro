-- Prova SQL da Entrega 1 do cartão 2055 (Quadro #2055): biblioteca estruturada (classificação, edição com versão) e mobilidade como modalidade acompanhada
-- (registro do paciente, meta semanal, semana feito/meta, isolamento entre clínicas, Recepção sem acesso). Postgres LOCAL descartável. Uso: scripts/c2055-e1-sql-proof.sh
-- Fixture (supabase/tests/c2055_e1_stub.sql): clínica A (a1 dono/admin, a2 educador físico, a3 Recepção, a4 nutricionista, a5 Financeiro, a6 gestor; pacientes e1 Mariana, e2 Camila),
-- clínica B (b1 admin; paciente e3 Beto), clínica suspensa (paciente e4 Sara).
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

do $t$ declare
  a1 uuid := '00000000-0000-0000-0000-0000000000a1'; a2 uuid := '00000000-0000-0000-0000-0000000000a2'; a3 uuid := '00000000-0000-0000-0000-0000000000a3';
  a4 uuid := '00000000-0000-0000-0000-0000000000a4'; a5 uuid := '00000000-0000-0000-0000-0000000000a5'; a6 uuid := '00000000-0000-0000-0000-0000000000a6';
  b1 uuid := '00000000-0000-0000-0000-0000000000b1';
  e1 uuid := '00000000-0000-0000-0000-0000000000e1'; e2 uuid := '00000000-0000-0000-0000-0000000000e2'; e3 uuid := '00000000-0000-0000-0000-0000000000e3'; e4 uuid := '00000000-0000-0000-0000-0000000000e4';
  p1 uuid := '00000000-0000-0000-0000-0000000000e1'; p2 uuid := '00000000-0000-0000-0000-0000000000e2'; p3 uuid := '00000000-0000-0000-0000-0000000000e3';
  today date := (now() at time zone 'America/Sao_Paulo')::date; wk date := date_trunc('week', (now() at time zone 'America/Sao_Paulo')::date::timestamp)::date;
  r jsonb; v text; k uuid := gen_random_uuid(); sl uuid;
begin
  -- ═════════ A. Biblioteca classificada
  perform pg_temp.chk('A1 a biblioteca tem 80 exercícios (75 + 5 de mobilidade/equilíbrio)', (select count(*) from public.exercise_library) = 80, (select count(*)::text from public.exercise_library));
  perform pg_temp.chk('A2 75 classificados e 5 pendentes de classificação', (select count(*) filter (where classification_status = 'classificado') from public.exercise_library) = 75
    and (select count(*) filter (where classification_status = 'pendente') from public.exercise_library) = 5, null);
  v := (select string_agg(id, ',' order by id) from public.exercise_library where classification_status = 'pendente');
  perform pg_temp.chk('A3 os pendentes são os 5 de dúvida real (nada chutado)', v = 'biceps_rosca-scott,cardio_escalador,quadriceps_agachamento-bulgaro,quadriceps_agachamento-goblet,quadriceps_sentar-levantar', v);
  perform pg_temp.chk('A4 todo exercício de força classificado tem músculo primário', not exists (select 1 from public.exercise_library where modality = 'forca' and classification_status = 'classificado' and primary_muscle is null), null);
  perform pg_temp.chk('A5 mobilidade/equilíbrio/estabilidade classificados têm região', not exists (select 1 from public.exercise_library where modality in ('mobilidade','equilibrio','estabilidade') and classification_status = 'classificado' and cardinality(mobility_regions) = 0), null);
  perform pg_temp.chk('A6 as 8 de mobilidade + equilíbrio cobrem as 6 regiões', (select count(distinct rg) from public.exercise_library, unnest(mobility_regions) rg) = 6, (select string_agg(distinct rg, ',') from public.exercise_library, unnest(mobility_regions) rg));
  perform pg_temp.chk('A7 os 5 novos entram ativos e sem mídia (placeholder no app)', (select count(*) from public.exercise_library where media_webp is null and media_gif is null and active) = 5, null);
  perform pg_temp.chk('A8 músculo primário/secundário só da lista fechada de 13', not exists (select 1 from public.exercise_library where (primary_muscle is not null and primary_muscle <> all (private.exercise_muscle_keys())) or not secondary_muscles <@ private.exercise_muscle_keys()), null);
  perform pg_temp.chk('A9 a lista de músculos é a do mapa corporal (13 chaves)', cardinality(private.exercise_muscle_keys()) = 13, null);
  perform pg_temp.chk('A10 o muscle_groups antigo continua como estava (editor de treino)', (select muscle_groups from public.exercise_library where id = 'quadriceps_hack') = array['quadriceps','glutes'], null);
  perform pg_temp.chk('A11 toda classificação inicial é versão 1, com linha em exercise_library_versions', (select count(*) from public.exercise_library where classification_version = 1) = 80 and (select count(*) from public.exercise_library_versions where version = 1) = 80, null);
  perform pg_temp.expect('A12 modalidade fora da lista é recusada pelo banco', '23514', $q$update public.exercise_library set modality = 'yoga' where id = 'cardio_burpee'$q$);
  perform pg_temp.expect('A13 músculo fora da lista é recusado', '23514', $q$update public.exercise_library set primary_muscle = 'peitoral' where id = 'peito_peck-deck'$q$);
  perform pg_temp.expect('A14 secundário igual ao primário é recusado', '23514', $q$update public.exercise_library set secondary_muscles = array['chest'] where id = 'peito_peck-deck'$q$);
  perform pg_temp.expect('A15 região fora da lista é recusada', '23514', $q$update public.exercise_library set mobility_regions = array['joelho'] where id = 'mobilidade_wall-slide'$q$);
  perform pg_temp.expect('A16 equipamento fora da lista é recusado', '23514', $q$update public.exercise_library set equipment = 'sofa' where id = 'peito_peck-deck'$q$);
  perform pg_temp.expect('A17 padrão de movimento fora da lista é recusado', '23514', $q$update public.exercise_library set movement_pattern = 'voar' where id = 'peito_peck-deck'$q$);

  -- ═════════ B. Edição com versão
  perform pg_temp.as_user(a2);
  r := public.update_exercise_classification('biceps_rosca-scott', 'forca', 'biceps', array['forearms'], 'barra', 'isolador', '{}');
  perform pg_temp.su();
  perform pg_temp.chk('B1 educador físico classifica: a versão sobe para 2 e sai da lista de pendentes', (r->>'version')::int = 2 and r->>'status' = 'classificado' and (r->>'changed')::boolean, r::text);
  perform pg_temp.chk('B2 a versão 1 (como era) e a 2 (como ficou) ficam guardadas', (select equipment from public.exercise_library_versions where exercise_id = 'biceps_rosca-scott' and version = 1) is null
    and (select equipment from public.exercise_library_versions where exercise_id = 'biceps_rosca-scott' and version = 2) = 'barra', null);
  perform pg_temp.chk('B3 a edição registra quem e de qual clínica', (select changed_clinic from public.exercise_library_versions where exercise_id = 'biceps_rosca-scott' and version = 2) = '0772a4aa-bf03-482b-8512-ea6557f06a04'
    and (select changed_by from public.exercise_library_versions where exercise_id = 'biceps_rosca-scott' and version = 2) = a2, null);
  perform pg_temp.as_user(a2);
  r := public.update_exercise_classification('biceps_rosca-scott', 'forca', 'biceps', array['forearms'], 'barra', 'isolador', '{}');
  perform pg_temp.su();
  perform pg_temp.chk('B4 salvar igual não sobe a versão', (r->>'version')::int = 2 and not (r->>'changed')::boolean, r::text);
  perform pg_temp.chk('B5 a edição leva o muscle_groups do editor de treino junto', (select muscle_groups from public.exercise_library where id = 'biceps_rosca-scott') = array['biceps','forearms'], null);
  perform pg_temp.chk('B6 pendentes agora são 4', (select count(*) from public.exercise_library where classification_status = 'pendente') = 4, null);
  perform pg_temp.as_user(a2);
  r := public.update_exercise_classification('cardio_escalador', 'cardio', null, '{}', 'peso_corporal', 'cardio_ciclico', '{}');
  perform pg_temp.su();
  perform pg_temp.chk('B7 cardio fecha sem músculo (classificado)', r->>'status' = 'classificado', r::text);
  perform pg_temp.as_user(a2);
  r := public.update_exercise_classification('quadriceps_agachamento-goblet', 'forca', 'quadriceps', array['abs','glutes','glutes'], null, 'agachar', '{}');
  perform pg_temp.su();
  perform pg_temp.chk('B8 sem equipamento continua pendente; secundário repetido vira um só', r->>'status' = 'pendente' and (select secondary_muscles from public.exercise_library where id = 'quadriceps_agachamento-goblet') = array['abs','glutes'], r::text);
  perform pg_temp.as_user(a1); r := public.update_exercise_classification('quadriceps_agachamento-goblet', 'forca', 'quadriceps', array['abs','glutes'], 'halteres', 'agachar', '{}'); perform pg_temp.su();
  perform pg_temp.chk('B9 admin da clínica também edita', (r->>'version')::int = 3, r::text);
  perform pg_temp.as_user(b1); r := public.update_exercise_classification('quadriceps_agachamento-goblet', 'forca', 'quadriceps', array['abs','glutes'], 'kettlebell', 'agachar', '{}'); perform pg_temp.su();
  perform pg_temp.chk('B10 o catálogo é global: admin de outra clínica edita e o registro guarda a clínica B', (r->>'version')::int = 4
    and (select changed_clinic from public.exercise_library_versions where exercise_id = 'quadriceps_agachamento-goblet' and version = 4) = '00000000-0000-0000-0000-00000000cb01', r::text);
  perform pg_temp.as_user(a3); perform pg_temp.expect('B11 Recepção não edita a classificação', '42501/NOT_EDITOR', $q$select public.update_exercise_classification('cardio_burpee', 'cardio', null, '{}', 'peso_corporal', 'cardio_ciclico', '{}')$q$); perform pg_temp.su();
  perform pg_temp.as_user(a5); perform pg_temp.expect('B12 Financeiro não edita', '42501/NOT_EDITOR', $q$select public.update_exercise_classification('cardio_burpee', 'cardio', null, '{}', 'peso_corporal', 'cardio_ciclico', '{}')$q$); perform pg_temp.su();
  perform pg_temp.as_user(a4); perform pg_temp.expect('B13 nutricionista (sem disciplina de treino) não edita', '42501/NOT_EDITOR', $q$select public.update_exercise_classification('cardio_burpee', 'cardio', null, '{}', 'peso_corporal', 'cardio_ciclico', '{}')$q$); perform pg_temp.su();
  perform pg_temp.as_user(a6); perform pg_temp.expect('B14 gestor sem disciplina de treino não edita', '42501/NOT_EDITOR', $q$select public.update_exercise_classification('cardio_burpee', 'cardio', null, '{}', 'peso_corporal', 'cardio_ciclico', '{}')$q$); perform pg_temp.su();
  perform pg_temp.as_user(e1); perform pg_temp.expect('B15 paciente não edita', '42501/NOT_EDITOR', $q$select public.update_exercise_classification('cardio_burpee', 'cardio', null, '{}', 'peso_corporal', 'cardio_ciclico', '{}')$q$); perform pg_temp.su();
  perform pg_temp.as_user(a2); perform pg_temp.expect('B16 não escreve direto na tabela', '42501', $q$update public.exercise_library set modality = 'cardio' where id = 'cardio_burpee'$q$); perform pg_temp.su();
  perform pg_temp.as_user(a2);
  perform pg_temp.expect('B17 modalidade inválida', '22023/MODALITY_INVALID', $q$select public.update_exercise_classification('cardio_burpee', 'yoga', null, '{}', 'peso_corporal', 'cardio_ciclico', '{}')$q$);
  perform pg_temp.expect('B18 músculo inválido', '22023/MUSCLE_INVALID', $q$select public.update_exercise_classification('cardio_burpee', 'cardio', 'coxa', '{}', 'peso_corporal', 'cardio_ciclico', '{}')$q$);
  perform pg_temp.expect('B19 secundário com o primário', '22023/SECONDARY_INVALID', $q$select public.update_exercise_classification('peito_peck-deck', 'forca', 'chest', array['chest'], 'maquina', 'isolador', '{}')$q$);
  perform pg_temp.expect('B20 equipamento inválido', '22023/EQUIPMENT_INVALID', $q$select public.update_exercise_classification('peito_peck-deck', 'forca', 'chest', '{}', 'sofa', 'isolador', '{}')$q$);
  perform pg_temp.expect('B21 região inválida', '22023/REGION_INVALID', $q$select public.update_exercise_classification('mobilidade_wall-slide', 'mobilidade', null, '{}', 'parede', 'mobilidade', array['joelho'])$q$);
  perform pg_temp.expect('B22 exercício que não existe', 'P0002/NOT_FOUND', $q$select public.update_exercise_classification('nao-existe', 'forca', 'chest', '{}', 'maquina', 'isolador', '{}')$q$);
  perform pg_temp.su();
  perform pg_temp.chk('B23 só o editor lê o histórico de versões (paciente vê 0 linhas)', pg_temp.as_q(e1, 'select count(*)::text from public.exercise_library_versions') = '0' and pg_temp.as_q(a2, 'select (count(*) > 0)::text from public.exercise_library_versions') = 'true', null);

  -- pendente de volta: tirar a região da mobilidade ou o músculo da força
  perform pg_temp.as_user(a2);
  r := public.update_exercise_classification('mobilidade_wall-slide', 'mobilidade', null, '{}', 'parede', 'mobilidade', '{}');
  perform pg_temp.su();
  perform pg_temp.chk('B24 mobilidade sem região volta a pendente', r->>'status' = 'pendente', r::text);
  perform pg_temp.as_user(a2);
  r := public.update_exercise_classification('mobilidade_wall-slide', 'mobilidade', null, '{}', 'parede', 'mobilidade', array['ombros','coluna_toracica']);
  perform pg_temp.su();
  perform pg_temp.chk('B24b com a região de volta, classificado de novo (versão 3)', r->>'status' = 'classificado' and (r->>'version')::int = 3, r::text);
  perform pg_temp.as_user(a2);
  r := public.update_exercise_classification('peito_peck-deck', 'forca', null, array['shoulders'], 'maquina', 'isolador', '{}');
  perform pg_temp.su();
  perform pg_temp.chk('B25 força sem músculo primário fica pendente', r->>'status' = 'pendente', r::text);
  perform pg_temp.as_user(a2);
  r := public.update_exercise_classification('peito_peck-deck', 'forca', 'chest', array['shoulders'], 'maquina', 'isolador', '{}');
  perform pg_temp.su();
  perform pg_temp.chk('B25b com o primário de volta, classificado', r->>'status' = 'classificado', r::text);
  perform pg_temp.as_user(a2);
  r := public.update_exercise_classification('mobilidade_agachamento-profundo', 'mobilidade', null, '{}', 'peso_corporal', 'mobilidade', array['quadril','tornozelo','core']);
  perform pg_temp.su();
  perform pg_temp.chk('B26 mobilidade editada sobe para a versão 2', (r->>'version')::int = 2, r::text);

  -- execução histórica: a série guarda a versão que o paciente viu
  insert into public.workout_session_logs (id, patient_id) values (gen_random_uuid(), p1) returning id into sl;
  insert into public.workout_set_logs (session_log_id, exercise_name, set_index, weight_kg, reps_done) values (sl, 'Rosca Scott', 1, 20, 10);
  insert into public.workout_set_logs (session_log_id, exercise_name, set_index, weight_kg, reps_done) values (sl, 'Agachamento   GOBLET', 1, 16, 10);
  insert into public.workout_set_logs (session_log_id, exercise_name, set_index, weight_kg, reps_done) values (sl, 'Exercício que a clínica digitou', 1, 0, 10);
  perform pg_temp.chk('C1 a série nasce com o id e a versão do exercício (nome, caixa e espaços não importam)', (select exercise_library_id || '@' || exercise_library_version from public.workout_set_logs where exercise_name = 'Rosca Scott') = 'biceps_rosca-scott@2'
    and (select exercise_library_id || '@' || exercise_library_version from public.workout_set_logs where exercise_name = 'Agachamento   GOBLET') is not null, null);
  perform pg_temp.chk('C2 exercício fora da biblioteca fica sem vínculo (não inventa)', (select exercise_library_id from public.workout_set_logs where exercise_name = 'Exercício que a clínica digitou') is null, null);
  perform pg_temp.as_user(a1); perform public.update_exercise_classification('biceps_rosca-scott', 'forca', 'biceps', array['forearms','lats'], 'polia', 'isolador', '{}'); perform pg_temp.su();
  perform pg_temp.chk('C3 editar não reescreve a execução histórica: a série segue na versão 2 e o exercício vai para a 3',
    (select exercise_library_version from public.workout_set_logs where exercise_name = 'Rosca Scott') = 2 and (select classification_version from public.exercise_library where id = 'biceps_rosca-scott') = 3, null);
  insert into public.workout_set_logs (session_log_id, exercise_name, set_index, weight_kg, reps_done) values (sl, 'rosca scott', 2, 20, 10);
  perform pg_temp.chk('C4 a série nova pega a versão nova', (select exercise_library_version from public.workout_set_logs where exercise_name = 'rosca scott') = 3, null);

  -- ═════════ D. Mobilidade: registro do paciente
  perform pg_temp.as_user(e1);
  r := public.log_mobility_session(array['quadril','tornozelo'], 10, 4, array['mobilidade_quadril-90-90','mobilidade_agachamento-profundo'], 'independente', null, today, k);
  perform pg_temp.su();
  perform pg_temp.chk('D1 a paciente registra a sessão (10 min, dificuldade 4, 2 exercícios) e a semana mostra 1', (r->'week'->>'done')::int = 1 and (r->'week'->>'minutes')::int = 10 and not (r->>'duplicate')::boolean, r::text);
  perform pg_temp.chk('D2 a sessão guarda o instantâneo dos exercícios (id, nome, versão)', (select exercises->0->>'id' || '@' || (exercises->0->>'version') from public.mobility_sessions where patient_id = p1) = 'mobilidade_quadril-90-90@1'
    and (select exercises->1->>'name' from public.mobility_sessions where patient_id = p1) = 'Agachamento profundo com pausa'
    and (select (exercises->1->>'version')::int from public.mobility_sessions where patient_id = p1 and performed_on = today and duration_min = 10 and context = 'independente') = 2, null);
  perform pg_temp.as_user(e1);
  r := public.log_mobility_session(array['quadril','tornozelo'], 10, 4, array['mobilidade_quadril-90-90','mobilidade_agachamento-profundo'], 'independente', null, today, k);
  perform pg_temp.su();
  perform pg_temp.chk('D3 toque duplo (mesma chave) não cria outra sessão', (r->>'duplicate')::boolean and (select count(*) from public.mobility_sessions where patient_id = p1) = 1, r::text);
  perform pg_temp.as_user(a2); perform pg_temp.su();
  perform pg_temp.chk('D4 editar a biblioteca depois não muda a sessão já registrada (versão 1 do instantâneo)', (select (exercises->0->>'version')::int from public.mobility_sessions where patient_id = p1) = 1, null);
  perform pg_temp.as_user(e1);
  perform pg_temp.expect('D5 sem região é recusado', '22023/REGION_INVALID', $q$select public.log_mobility_session('{}', 10, 4)$q$);
  perform pg_temp.expect('D6 região fora da lista é recusada', '22023/REGION_INVALID', $q$select public.log_mobility_session(array['joelho'], 10, 4)$q$);
  perform pg_temp.expect('D7 duração 0 é recusada', '22023/DURATION_INVALID', $q$select public.log_mobility_session(array['quadril'], 0, 4)$q$);
  perform pg_temp.expect('D8 duração acima de 180 é recusada', '22023/DURATION_INVALID', $q$select public.log_mobility_session(array['quadril'], 181, 4)$q$);
  perform pg_temp.expect('D9 dificuldade 11 é recusada', '22023/DIFFICULTY_INVALID', $q$select public.log_mobility_session(array['quadril'], 10, 11)$q$);
  perform pg_temp.expect('D10 dificuldade -1 é recusada', '22023/DIFFICULTY_INVALID', $q$select public.log_mobility_session(array['quadril'], 10, -1)$q$);
  perform pg_temp.expect('D11 dificuldade 0 e 10 valem (escala 0-10)', null, $q$select public.log_mobility_session(array['core'], 5, 0); select public.log_mobility_session(array['core'], 15, 10)$q$);
  perform pg_temp.expect('D12 exercício de força não entra na mobilidade', '22023/EXERCISES_INVALID', $q$select public.log_mobility_session(array['quadril'], 10, 4, array['costas_barra-fixa-pronada'])$q$);
  perform pg_temp.expect('D13 exercício que não existe é recusado', '22023/EXERCISES_INVALID', $q$select public.log_mobility_session(array['quadril'], 10, 4, array['nao-existe'])$q$);
  perform pg_temp.expect('D14 exercício repetido é recusado', '22023/EXERCISES_INVALID', $q$select public.log_mobility_session(array['quadril'], 10, 4, array['mobilidade_quadril-90-90','mobilidade_quadril-90-90'])$q$);
  perform pg_temp.expect('D15 contexto inválido', '22023/CONTEXT_INVALID', $q$select public.log_mobility_session(array['quadril'], 10, 4, '{}', 'academia')$q$);
  perform pg_temp.expect('D16 data futura é recusada', '22023/DATE_INVALID', format($q$select public.log_mobility_session(array['quadril'], 10, 4, '{}', 'independente', null, %L)$q$, today + 1));
  perform pg_temp.expect('D17 data com mais de 7 dias é recusada', '22023/DATE_INVALID', format($q$select public.log_mobility_session(array['quadril'], 10, 4, '{}', 'independente', null, %L)$q$, today - 8));
  perform pg_temp.expect('D18 aquecimento e final do treino valem, com o nome do treino', null, $q$select public.log_mobility_session(array['ombros'], 5, 2, '{}', 'aquecimento', 'Treino A · Peito'); select public.log_mobility_session(array['core'], 10, 3, array['core_dead-bug'], 'final', 'Treino A · Peito')$q$);
  perform pg_temp.su();
  perform pg_temp.chk('D19 contexto e treino ficam gravados', (select count(*) from public.mobility_sessions where patient_id = p1 and context = 'aquecimento' and workout_name = 'Treino A · Peito') = 1
    and (select count(*) from public.mobility_sessions where patient_id = p1 and context = 'final' and exercises->0->>'id' = 'core_dead-bug') = 1, null);
  perform pg_temp.as_user(e1);
  perform pg_temp.expect('D20 não insere direto na tabela', '42501', format($q$insert into public.mobility_sessions (patient_id, performed_on, duration_min, regions, difficulty) values (%L, current_date, 10, array['quadril'], 3)$q$, p1));
  perform pg_temp.expect('D21 não apaga direto', '42501', $q$delete from public.mobility_sessions$q$);
  perform pg_temp.expect('D22 não altera direto', '42501', $q$update public.mobility_sessions set difficulty = 0$q$);
  perform pg_temp.su();
  perform pg_temp.as_user(a2); perform pg_temp.expect('D23 profissional não registra sessão por paciente', '42501/NOT_PATIENT', $q$select public.log_mobility_session(array['quadril'], 10, 4)$q$); perform pg_temp.su();
  perform pg_temp.as_user(a3); perform pg_temp.expect('D24 Recepção não registra', '42501/NOT_PATIENT', $q$select public.log_mobility_session(array['quadril'], 10, 4)$q$); perform pg_temp.su();
  perform pg_temp.as_user(e4); perform pg_temp.expect('D25 paciente de clínica suspensa não registra', '42501/CLINIC_INACTIVE', $q$select public.log_mobility_session(array['quadril'], 10, 4)$q$); perform pg_temp.su();
  -- só o próprio: o RPC não aceita patient_id; a sessão da Camila (e2) vai para a Camila
  perform pg_temp.as_user(e2); perform public.log_mobility_session(array['ombros'], 15, 6); perform pg_temp.su();
  perform pg_temp.chk('D26 a sessão da Camila é da Camila e a da Mariana continua da Mariana', (select count(*) from public.mobility_sessions where patient_id = p2) = 1 and (select count(*) from public.mobility_sessions where patient_id = p1) = 5, null);
  perform pg_temp.as_user(e3); perform public.log_mobility_session(array['quadril'], 10, 5); perform pg_temp.su();

  -- ═════════ E. Isolamento: quem lê o quê
  perform pg_temp.chk('E1 a Mariana vê só as 5 dela', pg_temp.as_q(e1, 'select count(*)::text from public.mobility_sessions') = '5', null);
  perform pg_temp.chk('E2 a Camila vê só a dela', pg_temp.as_q(e2, 'select count(*)::text from public.mobility_sessions') = '1', null);
  perform pg_temp.chk('E3 educador físico da clínica A vê as 6 da clínica (e nenhuma da B)', pg_temp.as_q(a2, 'select count(*)::text from public.mobility_sessions') = '6', null);
  perform pg_temp.chk('E4 admin da clínica A vê as 6', pg_temp.as_q(a1, 'select count(*)::text from public.mobility_sessions') = '6', null);
  perform pg_temp.chk('E5 admin da clínica B vê só a do Beto', pg_temp.as_q(b1, 'select count(*)::text from public.mobility_sessions') = '1', null);
  perform pg_temp.chk('E6 Recepção não lê nenhuma', pg_temp.as_q(a3, 'select count(*)::text from public.mobility_sessions') = '0', null);
  perform pg_temp.chk('E7 Financeiro não lê nenhuma', pg_temp.as_q(a5, 'select count(*)::text from public.mobility_sessions') = '0', null);
  perform pg_temp.chk('E8 gestor (equipe clínica) lê da própria clínica', pg_temp.as_q(a6, 'select count(*)::text from public.mobility_sessions') = '6', null);
  perform pg_temp.as_user(a3); perform pg_temp.expect('E9 Recepção não abre a semana do paciente', '42501/NOT_ALLOWED', format($q$select public.patient_mobility_week(%L)$q$, p1)); perform pg_temp.su();
  perform pg_temp.as_user(a5); perform pg_temp.expect('E10 Financeiro não abre a semana', '42501/NOT_ALLOWED', format($q$select public.patient_mobility_week(%L)$q$, p1)); perform pg_temp.su();
  perform pg_temp.as_user(b1); perform pg_temp.expect('E11 admin de outra clínica não abre a semana da Mariana', '42501/NOT_ALLOWED', format($q$select public.patient_mobility_week(%L)$q$, p1)); perform pg_temp.su();
  perform pg_temp.as_user(a2); r := public.patient_mobility_week(p1); perform pg_temp.su();
  perform pg_temp.chk('E12 educador físico abre a semana da Mariana: 5 sessões, 5+5+10+15+10 = 45 min', (r->>'done')::int = 5 and (r->>'minutes')::int = 45 and jsonb_array_length(r->'sessions') = 5, r::text);
  perform pg_temp.as_user(e1); perform pg_temp.expect('E14 paciente não usa a leitura de profissional', '42501/NOT_ALLOWED', format($q$select public.patient_mobility_week(%L)$q$, p2)); perform pg_temp.su();
  perform pg_temp.as_user(a2); perform pg_temp.expect('E15 profissional não usa a leitura do paciente', '42501/NOT_PATIENT', $q$select public.my_mobility_week()$q$); perform pg_temp.su();

  -- ═════════ F. Meta semanal: sem meta nunca é 0%
  perform pg_temp.as_user(e1); r := public.my_mobility_week(); perform pg_temp.su();
  perform pg_temp.chk('F1 sem meta: goal nulo e pct nulo (a tela mostra "sem meta", nunca 0%)', r->'goal' = 'null'::jsonb and r->'pct' = 'null'::jsonb and (r->>'done')::int = 5, r::text);
  perform pg_temp.as_user(e3); r := public.my_mobility_week(wk - 7); perform pg_temp.su();
  perform pg_temp.chk('F2 sem meta e sem sessão na semana: continua sem meta (não vira 0%)', r->'goal' = 'null'::jsonb and r->'pct' = 'null'::jsonb and (r->>'done')::int = 0, r::text);
  perform pg_temp.as_user(a2); r := public.set_mobility_goal(p1, 3); perform pg_temp.su();
  perform pg_temp.chk('F3 educador físico define a meta: 3 sessões por semana', (r->>'goal')::int = 3 and (select sessions_per_week from public.patient_mobility_goals where patient_id = p1) = 3, r::text);
  perform pg_temp.as_user(e1); r := public.my_mobility_week(); perform pg_temp.su();
  perform pg_temp.chk('F4 com meta 3 e 5 feitas: pct trava em 100 e 2 contam como extra', (r->>'goal')::int = 3 and (r->>'pct')::int = 100 and (r->>'extra')::int = 2, r::text);
  perform pg_temp.as_user(a2); r := public.patient_mobility_week(p1); perform pg_temp.su();
  perform pg_temp.chk('F5 o profissional vê realizado/meta e pode editar a meta', (r->>'done')::int = 5 and (r->>'goal')::int = 3 and (r->>'can_set_goal')::boolean, r::text);
  perform pg_temp.as_user(a2); r := public.set_mobility_goal(p1, 10); r := public.patient_mobility_week(p1); perform pg_temp.su();
  perform pg_temp.chk('F6 meta 10 e 5 feitas: 50% e nenhum extra', (r->>'pct')::int = 50 and (r->>'extra')::int = 0, r::text);
  perform pg_temp.as_user(a2); r := public.set_mobility_goal(p2, 3); r := public.patient_mobility_week(p2); perform pg_temp.su();
  perform pg_temp.chk('F7 a meta de uma paciente não vaza para a outra (Camila: 1 de 3)', (r->>'goal')::int = 3 and (r->>'pct')::int = 33 and (select sessions_per_week from public.patient_mobility_goals where patient_id = p1) = 10, r::text);
  perform pg_temp.as_user(a3); perform pg_temp.expect('F8 Recepção não define meta', '42501/NOT_ALLOWED', format($q$select public.set_mobility_goal(%L, 3)$q$, p1)); perform pg_temp.su();
  perform pg_temp.as_user(a5); perform pg_temp.expect('F9 Financeiro não define meta', '42501/NOT_ALLOWED', format($q$select public.set_mobility_goal(%L, 3)$q$, p1)); perform pg_temp.su();
  perform pg_temp.as_user(a4); perform pg_temp.expect('F10 nutricionista (sem disciplina de treino) não define meta', '42501/NOT_ALLOWED', format($q$select public.set_mobility_goal(%L, 3)$q$, p1)); perform pg_temp.su();
  perform pg_temp.as_user(a6); perform pg_temp.expect('F11 gestor sem disciplina de treino não define meta', '42501/NOT_ALLOWED', format($q$select public.set_mobility_goal(%L, 3)$q$, p1)); perform pg_temp.su();
  perform pg_temp.as_user(b1); perform pg_temp.expect('F12 admin de outra clínica não define a meta da Mariana', '42501/NOT_ALLOWED', format($q$select public.set_mobility_goal(%L, 3)$q$, p1)); perform pg_temp.su();
  perform pg_temp.as_user(e1); perform pg_temp.expect('F13 a paciente não define a própria meta', '42501/NOT_ALLOWED', format($q$select public.set_mobility_goal(%L, 3)$q$, p1)); perform pg_temp.su();
  perform pg_temp.as_user(a1); perform pg_temp.expect('F14 admin da clínica define a meta', null, format($q$select public.set_mobility_goal(%L, 2)$q$, p1)); perform pg_temp.su();
  perform pg_temp.as_user(a2);
  perform pg_temp.expect('F15 meta 0 é recusada (para tirar a meta, envie nulo)', '22023/GOAL_INVALID', format($q$select public.set_mobility_goal(%L, 0)$q$, p1));
  perform pg_temp.expect('F16 meta acima de 14 é recusada', '22023/GOAL_INVALID', format($q$select public.set_mobility_goal(%L, 15)$q$, p1));
  r := public.set_mobility_goal(p1, null); r := public.patient_mobility_week(p1);
  perform pg_temp.su();
  perform pg_temp.chk('F17 tirar a meta volta a "sem meta" (goal e pct nulos, nada de 0%)', r->'goal' = 'null'::jsonb and r->'pct' = 'null'::jsonb and (r->>'done')::int = 5 and not exists (select 1 from public.patient_mobility_goals where patient_id = p1), r::text);
  perform pg_temp.chk('F18 a Camila lê a própria meta e não a da Mariana', pg_temp.as_q(e2, 'select count(*)::text from public.patient_mobility_goals') = '1' and pg_temp.as_q(e1, 'select count(*)::text from public.patient_mobility_goals') = '0', null);
  perform pg_temp.chk('F19 Recepção e outra clínica não leem metas', pg_temp.as_q(a3, 'select count(*)::text from public.patient_mobility_goals') = '0' and pg_temp.as_q(b1, 'select count(*)::text from public.patient_mobility_goals') = '0', null);
  perform pg_temp.as_user(e1); perform pg_temp.expect('F20 a meta não se grava direto', '42501', format($q$insert into public.patient_mobility_goals (patient_id, sessions_per_week) values (%L, 5)$q$, p1)); perform pg_temp.su();

  -- ═════════ G. Semana: segunda a domingo
  perform pg_temp.as_user(e2); perform public.log_mobility_session(array['core'], 10, 3, '{}', 'independente', null, wk - 1); perform pg_temp.su();
  perform pg_temp.as_user(e2); r := public.my_mobility_week(); perform pg_temp.su();
  perform pg_temp.chk('G1 a sessão de domingo passado não conta nesta semana (Camila: 1)', (r->>'done')::int = 1 and (r->>'week_start')::date = wk, r::text);
  perform pg_temp.as_user(e2); r := public.my_mobility_week(wk - 7); perform pg_temp.su();
  perform pg_temp.chk('G2 conta na semana anterior (e a meta de agora aparece lá também)', (r->>'done')::int = 1 and (r->>'week_end')::date = wk - 1, r::text);
  perform pg_temp.as_user(e2); r := public.my_mobility_week(wk + 3); perform pg_temp.su();
  perform pg_temp.chk('G3 qualquer dia da semana abre a mesma semana', (r->>'week_start')::date = wk, r::text);


  -- ═════════ Z. Superfície: anônimo e funções privadas
  execute 'set local role anon';
  perform pg_temp.expect('Z1 anônimo não registra mobilidade', '42501', $q$select public.log_mobility_session(array['quadril'], 10, 4)$q$);
  perform pg_temp.expect('Z2 anônimo não edita a classificação', '42501', $q$select public.update_exercise_classification('cardio_burpee', 'cardio', null, '{}', 'peso_corporal', 'cardio_ciclico', '{}')$q$);
  perform pg_temp.expect('Z3 anônimo não define meta', '42501', format($q$select public.set_mobility_goal(%L, 3)$q$, p1));
  perform pg_temp.expect('Z4 anônimo não lê a semana', '42501', $q$select public.my_mobility_week()$q$);
  perform pg_temp.expect('Z5 anônimo não lê a semana de paciente', '42501', format($q$select public.patient_mobility_week(%L)$q$, p1));
  perform pg_temp.expect('Z6 anônimo não lê as sessões', '42501', $q$select count(*) from public.mobility_sessions$q$);
  perform pg_temp.su();
  perform pg_temp.as_user(a2);
  perform pg_temp.expect('Z7 a função privada da semana não é chamada direto', '42501', format($q$select private.mobility_week(%L, null)$q$, p1));
  perform pg_temp.expect('Z8 o gatilho da série não é chamado direto', '42501', $q$select private.exercise_norm('x')$q$);
  perform pg_temp.su();
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
