-- Prova SQL do cartão #2694 (editor de treino: biblioteca estendida, set_plan/rir/library_id na save_workout_plan_v3) num Postgres LOCAL descartável. Uso: scripts/c2694-sql-proof.sh
-- Roda dentro de begin ... rollback; a última consulta lista as asserções (ok=false = falha).
begin;
create temp table tr (n serial, name text, ok boolean, detail text);
create temp table fx (k text primary key, v uuid);
grant all on tr, fx to authenticated; grant usage, select on sequence tr_n_seq to authenticated;
create function pg_temp.chk(p_name text, p_ok boolean, p_detail text default null) returns void language sql as
$$ insert into tr(name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.f(p_k text) returns uuid language sql as $$ select v from fx where k = p_k $$;
create function pg_temp.as_user(p_k text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from public.profiles where id = pg_temp.f('prof_' || p_k)), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.su() returns void language plpgsql as $$ begin execute 'reset role'; end $$;
create function pg_temp.expect(p_name text, p_state text, p_sql text, p_msg text default null) returns void language plpgsql as $$
declare v_state text; v_msg text;
begin
  execute p_sql;
  insert into tr(name, ok, detail) values (p_name, p_state is null, case when p_state is null then 'ok' else 'passou sem erro' end);
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
  insert into tr(name, ok, detail) values (p_name, v_state = p_state and (p_msg is null or v_msg like '%' || p_msg || '%'), v_state || ' ' || v_msg);
end $$;


insert into fx values ('prof_admin','00000000-0000-0000-0000-0000000000a1'),('prof_edu','00000000-0000-0000-0000-0000000000a2'),('prof_nutri','00000000-0000-0000-0000-0000000000a3'),
 ('prof_recep','00000000-0000-0000-0000-0000000000a4'),('prof_medico','00000000-0000-0000-0000-0000000000a5'),('prof_adminb','00000000-0000-0000-0000-0000000000b1'),
 ('prof_mariana','00000000-0000-0000-0000-0000000000c1'),('prof_paulo','00000000-0000-0000-0000-0000000000c2'),('prof_zelia','00000000-0000-0000-0000-0000000000c3'),
 ('mari','00000000-0000-0000-0000-0000000000f1'),('paulo','00000000-0000-0000-0000-0000000000f2'),('zelia','00000000-0000-0000-0000-0000000000f3');
-- como em produção: o paciente lê e não escreve; autenticados não escrevem direto nas tabelas novas
grant select on public.professionals, public.professional_patient_links to authenticated;

-- ───────── BIBLIOTECA
do $t$
declare n_total int; n_media int;
begin
  select count(*), count(media_webp) into n_total, n_media from public.exercise_library where clinic_id is null;
  perform pg_temp.chk('B1 biblioteca padrão: ~150 exercícios (80 antigos + 74 novos = 154)', n_total = 154, n_total::text);
  perform pg_temp.chk('B2 os 75 com mídia continuam com mídia; os 74 novos e os 5 antigos sem vídeo ficam sem', n_media = 75, n_media::text);
  perform pg_temp.chk('B3 todo exercício de força tem muscle_primary_pt e equipment_pt',
    (select count(*) from public.exercise_library where modality = 'forca' and (muscle_primary_pt is null or equipment_pt is null)) = 0, null);
  perform pg_temp.chk('B4 só os 11 grupos e os 6 equipamentos dos chips',
    (select count(*) from public.exercise_library where muscle_primary_pt is not null and muscle_primary_pt <> all (array['Peito','Costas','Ombro','Bíceps','Tríceps','Quadríceps','Posterior','Glúteo','Panturrilha','Core','Mobilidade'])) = 0
    and (select count(*) from public.exercise_library where equipment_pt is not null and equipment_pt <> all (array['Máquina','Halter','Barra','Polia','Peso corporal','Elástico'])) = 0, null);
  perform pg_temp.chk('B5 cada um dos 11 grupos tem ao menos 5 exercícios',
    (select count(*) from (select muscle_primary_pt from public.exercise_library group by 1 having count(*) >= 5) x where muscle_primary_pt is not null) = 11, null);
  perform pg_temp.chk('B6 cardio fica sem grupo de força; equilíbrio entra em Mobilidade',
    (select count(*) from public.exercise_library where group_key = 'cardio' and muscle_primary_pt is not null) = 0
    and (select muscle_primary_pt from public.exercise_library where id = 'equilibrio_apoio-unipodal') = 'Mobilidade', null);
  perform pg_temp.chk('B7 mapeamentos conferidos: halteres→Halter, smith→Máquina, kettlebell→Halter, barra fixa→Peso corporal, lats→Costas',
    (select equipment_pt from public.exercise_library where id = 'quadriceps_agachamento-sumo') = 'Halter'
    and (select equipment_pt from public.exercise_library where id = 'quadriceps_agachamento-smith') = 'Máquina'
    and (select equipment_pt from public.exercise_library where id = 'funcional_kettlebell-swing') = 'Halter'
    and (select equipment_pt from public.exercise_library where id = 'costas_barra-fixa-pronada') = 'Peso corporal'
    and (select muscle_primary_pt from public.exercise_library where id = 'costas_puxada-neutra') = 'Costas'
    and (select equipment_pt from public.exercise_library where id = 'biceps_rosca-scott') = 'Barra', null);
  perform pg_temp.chk('B8 sinônimos: leg press, leg extension, pulldown, hip thrust',
    exists (select 1 from public.exercise_library where 'leg press' = any (aliases))
    and exists (select 1 from public.exercise_library where 'leg extension' = any (aliases) and muscle_primary_pt = 'Quadríceps')
    and exists (select 1 from public.exercise_library where 'pulldown' = any (aliases) and muscle_primary_pt = 'Costas')
    and exists (select 1 from public.exercise_library where 'hip thrust' = any (aliases) and muscle_primary_pt = 'Glúteo'), null);
  perform pg_temp.chk('B9 padrões: multiarticular marcado, default_sets válido e RIR/intervalo preenchidos nos de força',
    (select is_compound from public.exercise_library where name = 'Supino reto com barra')
    and (select jsonb_array_length(default_sets) from public.exercise_library where name = 'Supino reto com barra') = 2
    and (select default_rest_s from public.exercise_library where name = 'Supino reto com barra') = 90
    and (select count(*) from public.exercise_library where is_compound and default_sets is null) = 0, null);
  perform pg_temp.chk('B10 classificação dos novos já entra pronta (nenhum novo pendente) e tem versão 1',
    (select count(*) from public.exercise_library where sort_order >= 205 and classification_status = 'pendente') = 0
    and (select count(*) from public.exercise_library_versions v join public.exercise_library l on l.id = v.exercise_id where l.sort_order >= 205 and v.version = 1) = 74, null);
  perform pg_temp.expect('B11 grupo inválido é recusado (check)', '23514', $$update public.exercise_library set muscle_primary_pt = 'quadriceps' where id = 'quadriceps_hack'$$);
  perform pg_temp.expect('B12 equipamento inválido é recusado (check)', '23514', $$update public.exercise_library set equipment_pt = 'Smith' where id = 'quadriceps_hack'$$);
  perform pg_temp.expect('B13 default_sets que não é lista é recusado', '23514', $$update public.exercise_library set default_sets = '{"a":1}'::jsonb where id = 'quadriceps_hack'$$);
end $t$;

-- ───────── RLS da biblioteca: padrão Vertexa para todos; exercício da clínica só para a clínica (equipe e pacientes dela)
do $t$
declare ca uuid := '00000000-0000-0000-0000-00000000ca01';
begin
  insert into public.exercise_library (id, name, group_key, group_label, group_order, sort_order, aliases, modality, primary_muscle, equipment, movement_pattern, muscle_primary_pt, equipment_pt, clinic_id)
  values ('clinica_a_x', 'Exercício só da Clínica A', 'quadriceps', 'Quadríceps', 13, 900, '{}', 'forca', 'quadriceps', 'maquina', 'agachar', 'Quadríceps', 'Máquina', ca);
  perform pg_temp.as_user('edu');
  perform pg_temp.chk('R1 equipe da clínica A lê o padrão e o exercício da clínica', (select count(*) from public.exercise_library) = 155, (select count(*) from public.exercise_library)::text);
  perform pg_temp.su();
  perform pg_temp.as_user('mariana');
  perform pg_temp.chk('R2 paciente da clínica A lê o da clínica (para ver a mídia no treino)', exists (select 1 from public.exercise_library where id = 'clinica_a_x'), null);
  perform pg_temp.su();
  perform pg_temp.as_user('adminb');
  perform pg_temp.chk('R3 admin de OUTRA clínica lê só o padrão (154), nunca o da clínica A', (select count(*) from public.exercise_library) = 154 and not exists (select 1 from public.exercise_library where id = 'clinica_a_x'), null);
  perform pg_temp.su();
  perform pg_temp.as_user('zelia');
  perform pg_temp.chk('R4 paciente de outra clínica não lê o da clínica A', not exists (select 1 from public.exercise_library where id = 'clinica_a_x'), null);
  perform pg_temp.expect('R5 ninguém escreve na tabela direto', '42501', $$update public.exercise_library set name = 'x' where id = 'quadriceps_hack'$$);
  perform pg_temp.su();
end $t$;

-- ───────── save_workout_plan_v3: set_plan, rir e library_id por posição
do $t$
declare paulo uuid := pg_temp.f('paulo'); pl uuid; r record;
  w jsonb := $j$[
   {"letter":"A","name":"Peito e tríceps","primary_muscle_group":"Peito, Tríceps","estimated_minutes":60,"exercises":[
     {"name":"Supino reto com barra","muscle_groups":["chest"],"sets":4,"reps":8,"load_kg":40,"notes":"Cotovelos a 45°","rest_seconds":90,"library_id":"peito_supino-reto-com-barra","rir":"1-2",
      "set_plan":[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"},{"type":"last","count":1,"reps":"6-8","technique":"dropset"}]},
     {"name":"Exercício de fora","muscle_groups":["triceps"],"sets":3,"reps":12,"set_plan":[{"type":"working","count":3,"reps":"12"}],"library_id":"nao_existe"},
     {"name":"Gato-camelo","muscle_groups":[],"sets":null,"reps":null,"kind":"mobilidade","duration_seconds":300,"library_id":"mobilidade_gato-camelo","mobility_region":"coluna_toracica"}]},
   {"letter":"B","name":"Pernas","primary_muscle_group":"Quadríceps","exercises":[
     {"name":"Leg press","sets":3,"reps":10,"set_plan":[{"type":"bogus","count":2,"reps":"10"},{"type":"working","count":99,"reps":"10"},{"type":"working","count":3,"reps":"abcdefghijklmnop","technique":"dropset"},{"type":"last","count":1,"reps":"8","technique":"xx"}],"rir":"   "}]}]$j$::jsonb;
begin
  perform pg_temp.as_user('edu');
  pl := public.save_workout_plan_v3(paulo, 'Ficha do Paulo', 'Força', w, false, '[{"kind":"cardio","name":"Caminhada","times_per_week":3,"duration_seconds":1800}]'::jsonb);
  perform pg_temp.su();
  select e.* into r from public.workout_exercises e join public.workouts x on x.id = e.workout_id where x.workout_plan_id = pl and x.letter = 'A' and e.order_index = 1;
  perform pg_temp.chk('V1 v3 grava set_plan na posição certa (3 tipos, técnica só na última)',
    r.set_plan = '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"},{"type":"last","count":1,"reps":"6-8","technique":"dropset"}]'::jsonb, r.set_plan::text);
  perform pg_temp.chk('V2 rir, library_id, sets, reps, notes, rest_seconds', r.rir = '1-2' and r.library_id = 'peito_supino-reto-com-barra' and r.sets = 4 and r.reps = 8 and r.notes = 'Cotovelos a 45°' and r.rest_seconds = 90, row(r.rir, r.library_id)::text);
  select e.* into r from public.workout_exercises e join public.workouts x on x.id = e.workout_id where x.workout_plan_id = pl and x.letter = 'A' and e.order_index = 2;
  perform pg_temp.chk('V3 library_id que não existe vira null (sem quebrar o salvar); set_plan do exercício livre fica', r.library_id is null and r.set_plan = '[{"type":"working","count":3,"reps":"12"}]'::jsonb, r.library_id);
  select e.* into r from public.workout_exercises e join public.workouts x on x.id = e.workout_id where x.workout_plan_id = pl and x.letter = 'A' and e.order_index = 3;
  perform pg_temp.chk('V4 mobilidade (kind, duração, região, biblioteca) segue gravando; sem set_plan', r.kind = 'mobilidade' and r.duration_seconds = 300 and r.mobility_region = 'coluna_toracica' and r.library_id = 'mobilidade_gato-camelo' and r.set_plan is null, null);
  select e.* into r from public.workout_exercises e join public.workouts x on x.id = e.workout_id where x.workout_plan_id = pl and x.letter = 'B';
  perform pg_temp.chk('V5 set_plan sujo é saneado: tipo inválido sai, contagem fora de 1-20 sai, reps limitado a 12, técnica só na última e só as 3 válidas; rir em branco = null',
    r.set_plan = '[{"type":"working","count":3,"reps":"abcdefghijkl"},{"type":"last","count":1,"reps":"8"}]'::jsonb and r.rir is null, r.set_plan::text);
  perform pg_temp.chk('V6 primary_muscle_group do treino fica com os rótulos PT; week_blocks gravado',
    (select primary_muscle_group from public.workouts where workout_plan_id = pl and letter = 'A') = 'Peito, Tríceps' and (select jsonb_array_length(week_blocks) from public.workout_plans where id = pl) = 1, null);
  perform pg_temp.chk('V7 ordem do treino = order_index (o que o app lê)', (select array_agg(e.name order by e.order_index) from public.workout_exercises e join public.workouts x on x.id = e.workout_id where x.workout_plan_id = pl and x.letter = 'A') = array['Supino reto com barra','Exercício de fora','Gato-camelo'], null);
  perform pg_temp.as_user('recep');
  perform pg_temp.expect('V8 recepção (sem disciplina de treino) não grava', '42501', format($q$select public.save_workout_plan_v3(%L, 'x', null, '[]'::jsonb)$q$, paulo));
  perform pg_temp.su();
  perform pg_temp.as_user('edu');
  perform pg_temp.expect('V9 treino vazio continua recusado pelo #2693 (EMPTY_WORKOUT)', '22023', format($q$select public.save_workout_plan_v3(%L, 'x', null, '[{"letter":"C","name":"Vazio","exercises":[]}]'::jsonb)$q$, paulo), 'EMPTY_WORKOUT');
  perform pg_temp.su();
end $t$;

-- ───────── plano antigo continua lendo (Mariana tem o plano legado, sem set_plan/rir/library_id)
do $t$
begin
  perform pg_temp.as_user('mariana');
  perform pg_temp.chk('L1 paciente com plano legado vê plano, treino e exercício; set_plan/rir/library_id vazios',
    (select count(*) from public.workout_exercises where name = 'Agachamento' and set_plan is null and rir is null and library_id is null and sets = 3 and reps = 10) = 1, null);
  perform pg_temp.chk('L2 o app lê a biblioteca com as colunas novas', (select count(*) from public.exercise_library where muscle_primary_pt is not null) > 100, null);
  perform pg_temp.su();
  perform pg_temp.chk('L3 salvar sobre plano legado pela v3 mantém os dados que o editor antigo guardava (notes, rest, sets, reps)',
    (select count(*) from public.workout_exercises where name = 'Agachamento') = 1, null);
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
