-- Prova SQL do #3428 E4 treino (C08). Roda em begin ... rollback; a última linha é "total|falhas".
begin;
create temp table tr (n serial, name text, ok boolean, detail text);
grant all on tr to authenticated; grant usage, select on sequence tr_n_seq to authenticated;
create function pg_temp.chk(p_name text, p_ok boolean, p_detail text default null) returns void language sql as
$$ insert into tr(name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from public.profiles where id = p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.expect(p_name text, p_state text, p_sql text) returns void language plpgsql as $$
declare v_state text;
begin
  execute p_sql;
  insert into tr(name, ok, detail) values (p_name, p_state is null, 'sem erro');
exception when others then
  get stacked diagnostics v_state = returned_sqlstate;
  insert into tr(name, ok, detail) values (p_name, v_state = p_state, v_state || ' ' || sqlerrm);
end $$;
grant select on public.professionals, public.professional_patient_links, public.profiles to authenticated;
insert into public.professional_disciplines values ('00000000-0000-0000-0000-0000000000e5', 'medico') on conflict do nothing;

select pg_temp.chk('M1 proposta semeada: 2 por músculo, 10 músculos', (select count(*) from public.muscle_mobility_map) = 20
  and (select count(distinct muscle) from public.muscle_mobility_map) = 10, (select count(*)::text from public.muscle_mobility_map));
select pg_temp.chk('M2 toda mobilidade da tabela tem GIF e é mobilidade', not exists (select 1 from public.muscle_mobility_map m join public.exercise_library l on l.id = m.library_id
  where l.media_gif is null or l.modality not in ('mobilidade','equilibrio')));
select pg_temp.chk('M3 nenhuma revisão semeada', not exists (select 1 from public.muscle_mobility_reviews));
select pg_temp.chk('G1 anon sem execução', not has_function_privilege('anon', 'public.save_workout_plan_v4(uuid,text,text,jsonb,boolean,jsonb,text)', 'execute')
  and not has_function_privilege('anon', 'public.mobility_map_review(text[])', 'execute')
  and not has_table_privilege('authenticated', 'public.muscle_mobility_map', 'insert')
  and not has_table_privilege('authenticated', 'public.muscle_mobility_reviews', 'insert'));

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select public.save_workout_plan_v4('00000000-0000-0000-0000-0000000000f1', 'Treino', null,
  '[{"letter":"A","name":"Pernas","exercises":[{"name":"Leg press","sets":3,"reps":10,"rir":"PSE 7","kind":"forca"},{"name":"Caminhada","kind":"cardio","duration_seconds":1200,"intensity":"Fala: conversa normal","days":["qua","seg","xyz"]}]}]', false,
  '[{"kind":"cardio","name":""},{"kind":"cardio","name":"Bike","times_per_week":3,"days":["sex","ter"]},{"kind":"mobilidade","name":"Gato"}]', '  Beba água.  ');
reset role;
select pg_temp.chk('V1 observação geral gravada', (select notes from public.workout_plans where patient_id = '00000000-0000-0000-0000-0000000000f1') = 'Beba água.');
select pg_temp.chk('V2 dias do bloco na ordem e só válidos', (select days from public.workout_exercises where name = 'Caminhada') = array['seg','qua']);
select pg_temp.chk('V3 PSE gravado no esforço; musculação sem dias', (select rir = 'PSE 7' and days is null from public.workout_exercises where name = 'Leg press'));
select pg_temp.chk('V4 dias do bloco da semana casam pela posição', (select week_blocks->0->>'name' = 'Bike' and week_blocks->0->'days' = '["ter","sex"]'::jsonb and not (week_blocks->1 ? 'days')
  from public.workout_plans where patient_id = '00000000-0000-0000-0000-0000000000f1'), (select week_blocks::text from public.workout_plans limit 1));

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.expect('P1 nutricionista não grava treino', '42501', $q$ select public.save_workout_plan_v4('00000000-0000-0000-0000-0000000000f1','x',null,'[]') $q$);
select pg_temp.expect('R1 quem não é médico não revisa', '42501', $q$ select public.mobility_map_review(array['Peito']) $q$);
select pg_temp.expect('R2 ninguém escreve a revisão direto', '42501', $q$ insert into public.muscle_mobility_reviews values (gen_random_uuid(),'Peito','{}',gen_random_uuid(),'x') $q$);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5');
select pg_temp.chk('R3 médico revisa 2 músculos', public.mobility_map_review(array['Peito','Core']) = 2);
select pg_temp.chk('R4 guarda quem e quando', (select count(*) from public.muscle_mobility_reviews where reviewed_by_name = 'Médico A' and reviewed_at is not null and array_length(library_ids,1) = 2) = 2);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.chk('R5 outra clínica não vê a revisão', (select count(*) from public.muscle_mobility_reviews) = 0);
reset role;
select name || ' FALHA ' || coalesce(detail, '') from tr where not ok order by n;
select count(*) || '|' || count(*) filter (where not ok) from tr;
rollback;
