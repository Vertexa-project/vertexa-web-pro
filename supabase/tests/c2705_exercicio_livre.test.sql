-- Prova SQL do cartão #2705 (exercício livre: RPC exercise_library_add_clinic, duplicado, nome vazio, isolamento, recepção, similares) num Postgres LOCAL descartável. Uso: scripts/c2705-sql-proof.sh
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

-- clínica B ganha um educador físico (o admin B) para provar isolamento e mesmo nome em clínicas diferentes
insert into public.professionals (id, profile_id, clinic_id) values ('00000000-0000-0000-0000-0000000000eb', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000cb01');
insert into public.professional_disciplines values ('00000000-0000-0000-0000-0000000000eb', 'educador_fisico');

-- ───────── chave e similaridade
do $t$
begin
  perform pg_temp.chk('K1 chave ignora acento, caixa, c/, incl., halter e ordem',
    private.exercise_name_key('Supino incl. c/ Halter') = private.exercise_name_key('supino inclinado com halteres')
    and private.exercise_name_key('Agachamento no pêndulo') = private.exercise_name_key('pendulo agachamento'), private.exercise_name_key('Supino incl. c/ Halter'));
  perform pg_temp.chk('K2 similaridade: igual = 1, nada em comum = 0, meio parecido entre 0 e 1',
    private.exercise_name_similarity('Supino reto', 'supino  RETO') = 1 and private.exercise_name_similarity('Supino reto', 'Cadeira flexora') = 0
    and private.exercise_name_similarity('Supino reto com barra', 'Supino reto com halteres') between 0.4 and 0.9, null);
end $t$;

-- ───────── criar
do $t$
declare r jsonb; r2 jsonb; n0 int; row_ record;
begin
  select count(*) into n0 from public.exercise_library;
  perform pg_temp.as_user('edu');
  r := public.exercise_library_add_clinic('  agachamento   no pêndulo ', 'Quadríceps', 'Máquina');
  perform pg_temp.su();
  select * into row_ from public.exercise_library where id = r->>'id';
  perform pg_temp.chk('C1 educador físico cria: created=true, id clinic_*, nome limpo com 1ª maiúscula, clínica A',
    (r->>'created')::boolean and r->>'id' like 'clinic\_%' and row_.name = 'Agachamento no pêndulo' and row_.clinic_id = '00000000-0000-0000-0000-00000000ca01' and row_.active, r::text);
  perform pg_temp.chk('C2 grupo e equipamento gravados (rótulo PT, chave do mapa, equipamento) e grupo/ordem herdados do padrão',
    row_.muscle_primary_pt = 'Quadríceps' and row_.equipment_pt = 'Máquina' and row_.primary_muscle = 'quadriceps' and row_.muscle_groups = array['quadriceps'] and row_.equipment = 'maquina'
    and row_.modality = 'forca' and row_.group_key = (select group_key from public.exercise_library where id = 'quadriceps_hack'), row(row_.group_key, row_.muscle_groups)::text);
  perform pg_temp.chk('C3 versão 1 criada para o exercício novo', exists (select 1 from public.exercise_library_versions where exercise_id = r->>'id' and version = 1), null);

  perform pg_temp.as_user('edu');
  r2 := public.exercise_library_add_clinic('Pêndulo, agachamento no', null, null);
  perform pg_temp.su();
  perform pg_temp.chk('D1 mesmo nome (outra grafia) não duplica: devolve o mesmo id, created=false', r2->>'id' = r->>'id' and not (r2->>'created')::boolean, r2::text);
  perform pg_temp.as_user('edu');
  r2 := public.exercise_library_add_clinic('supino incl c/ halter');
  perform pg_temp.su();
  perform pg_temp.chk('D2 nome que já existe no padrão Vertexa devolve o do padrão, sem criar',
    r2->>'id' = 'peito_supino-inclinado-com-halteres' and not (r2->>'created')::boolean, r2::text);
  perform pg_temp.chk('D3 só 1 linha nova na biblioteca depois das 3 chamadas', (select count(*) from public.exercise_library) = n0 + 1, (select count(*) from public.exercise_library)::text);

  perform pg_temp.as_user('edu');
  r2 := public.exercise_library_add_clinic_many('[{"name":"Remada no banco 45 graus"},{"name":"Elevação pélvica unilateral","group":"Glúteo","equipment":"Peso corporal"},{"name":"Remada no banco 45 graus"},{"name":"Xyz","group":"Inventado","equipment":"Nave"}]'::jsonb);
  perform pg_temp.su();
  perform pg_temp.chk('M1 em lote: 4 respostas, a repetição dentro do mesmo lote não duplica, grupo/equipamento inválido vira nulo',
    jsonb_array_length(r2) = 4 and r2->0->>'id' = r2->2->>'id' and (r2->0->>'created')::boolean and not (r2->2->>'created')::boolean
    and (select muscle_primary_pt is null and equipment_pt is null from public.exercise_library where id = r2->3->>'id'), r2::text);
end $t$;

-- ───────── recusas
do $t$
declare n0 int;
begin
  select count(*) into n0 from public.exercise_library;
  perform pg_temp.as_user('edu');
  perform pg_temp.expect('E1 nome vazio recusado', '22023', $$select public.exercise_library_add_clinic('', 'Peito', null)$$, 'EMPTY_NAME');
  perform pg_temp.expect('E2 nome só com espaços recusado', '22023', $$select public.exercise_library_add_clinic('    ', null, null)$$, 'EMPTY_NAME');
  perform pg_temp.expect('E3 nome só com pontuação recusado', '22023', $$select public.exercise_library_add_clinic(' -- ', null, null)$$, 'EMPTY_NAME');
  perform pg_temp.expect('E4 lote com um nome vazio não cria nenhum', '22023', $$select public.exercise_library_add_clinic_many('[{"name":"Válido novo"},{"name":" "}]'::jsonb)$$, 'EMPTY_NAME');
  perform pg_temp.su();
  perform pg_temp.chk('E5 nada foi criado pelas recusas', (select count(*) from public.exercise_library) = n0, null);
  perform pg_temp.as_user('edu');
  perform pg_temp.chk('E6 nome com mais de 80 caracteres é cortado em 80', length((public.exercise_library_add_clinic(repeat('abc ', 40)))->>'name') <= 80, null);
  perform pg_temp.su();

  perform pg_temp.as_user('recep');
  perform pg_temp.expect('P1 recepção não cria', '42501', $$select public.exercise_library_add_clinic('Exercício da recepção', null, null)$$);
  perform pg_temp.su();
  perform pg_temp.as_user('nutri');
  perform pg_temp.expect('P2 nutricionista não cria', '42501', $$select public.exercise_library_add_clinic('Exercício da nutri', null, null)$$);
  perform pg_temp.su();
  perform pg_temp.as_user('medico');
  perform pg_temp.expect('P3 médico (sem disciplina de treino) não cria', '42501', $$select public.exercise_library_add_clinic('Exercício do médico', null, null)$$);
  perform pg_temp.su();
  perform pg_temp.as_user('mariana');
  perform pg_temp.expect('P4 paciente não cria', '42501', $$select public.exercise_library_add_clinic('Exercício do paciente', null, null)$$);
  perform pg_temp.su();
  perform pg_temp.expect('P5 sem login (anon) não chama', '42501', $$set local role anon; select public.exercise_library_add_clinic('x', null, null)$$);
  perform pg_temp.su();
  perform pg_temp.as_user('edu');
  perform pg_temp.expect('P6 escrita direta na tabela segue proibida', '42501', $$insert into public.exercise_library (id, name, group_key, group_label, clinic_id) values ('hack', 'Hack', 'x', 'X', '00000000-0000-0000-0000-00000000ca01')$$);
  perform pg_temp.su();
end $t$;

-- ───────── isolamento entre clínicas
do $t$
declare ca uuid := '00000000-0000-0000-0000-00000000ca01'; rb jsonb; rs jsonb;
begin
  perform pg_temp.as_user('adminb');
  perform pg_temp.chk('I1 clínica B não enxerga os itens da clínica A', not exists (select 1 from public.exercise_library where clinic_id = ca), (select count(*) from public.exercise_library where clinic_id = ca)::text);
  rb := public.exercise_library_add_clinic('Agachamento no pêndulo', 'Quadríceps', 'Máquina');
  perform pg_temp.chk('I2 clínica B cria o MESMO nome sem esbarrar na A (não vaza que existe), com id próprio e clínica B',
    (rb->>'created')::boolean and (select clinic_id from public.exercise_library where id = rb->>'id') = '00000000-0000-0000-0000-00000000cb01', rb::text);
  rs := public.exercise_library_similar('agachamento pendulo');
  perform pg_temp.chk('I3 similares da clínica B só trazem o dela e o padrão', not exists (select 1 from jsonb_array_elements(rs) x where x->>'id' in (select id from public.exercise_library where clinic_id = ca)), rs::text);
  perform pg_temp.su();
  perform pg_temp.as_user('edu');
  perform pg_temp.chk('I4 equipe da A não enxerga o item da B', not exists (select 1 from public.exercise_library where id = rb->>'id'), null);
  perform pg_temp.chk('I5 equipe da A enxerga o da A (busca na próxima vez)', exists (select 1 from public.exercise_library where name = 'Agachamento no pêndulo' and clinic_id = ca), null);
  perform pg_temp.su();
  perform pg_temp.as_user('mariana');
  perform pg_temp.chk('I6 paciente da A vê o item da A (para a mídia/nome no treino)', exists (select 1 from public.exercise_library where name = 'Agachamento no pêndulo' and clinic_id = ca), null);
  perform pg_temp.su();
  perform pg_temp.as_user('zelia');
  perform pg_temp.chk('I7 paciente da B não vê o da A', not exists (select 1 from public.exercise_library where clinic_id = ca), null);
  perform pg_temp.su();
end $t$;

-- ───────── "Você quis dizer…?"
do $t$
declare rs jsonb;
begin
  perform pg_temp.as_user('edu');
  rs := public.exercise_library_similar('Supino inclinado c/ halteres', 3);
  perform pg_temp.chk('S1 similares: o mais parecido vem primeiro com score 1', rs->0->>'id' = 'peito_supino-inclinado-com-halteres' and (rs->0->>'score')::numeric = 1, rs::text);
  rs := public.exercise_library_similar('Zzz qqq www', 3);
  perform pg_temp.chk('S2 nome sem nada parecido devolve lista vazia', jsonb_array_length(rs) = 0, rs::text);
  perform pg_temp.su();
  perform pg_temp.as_user('edu');
  perform pg_temp.chk('S3 o item da clínica aparece como parecido para a própria equipe', exists (select 1 from jsonb_array_elements(public.exercise_library_similar('Agachamento pendulo')) x where x->>'name' = 'Agachamento no pêndulo'), null);
  perform pg_temp.su();
end $t$;

-- ───────── o plano aceita o exercício livre e o que veio da biblioteca da clínica
do $t$
declare paulo uuid := pg_temp.f('paulo'); pl uuid; lid text; r record;
begin
  perform pg_temp.as_user('edu');
  lid := (public.exercise_library_add_clinic('Agachamento no pêndulo', 'Quadríceps', 'Máquina'))->>'id';
  pl := public.save_workout_plan_v3(paulo, 'Ficha livre', null, jsonb_build_array(jsonb_build_object('letter','D','name','Pernas','exercises', jsonb_build_array(
    jsonb_build_object('name','Agachamento no pêndulo','muscle_groups',jsonb_build_array('quadriceps'),'sets',3,'reps',8,'library_id',lid,'rir','1-2','rest_seconds',90,'set_plan',jsonb_build_array(jsonb_build_object('type','working','count',3,'reps','8-12'))),
    jsonb_build_object('name','Remada do meu jeito','muscle_groups',jsonb_build_array('lats'),'sets',3,'reps',10,'library_id',null,'set_plan',jsonb_build_array(jsonb_build_object('type','working','count',3,'reps','10')))))), false, '[]'::jsonb);
  perform pg_temp.su();
  select e.* into r from public.workout_exercises e join public.workouts x on x.id = e.workout_id where x.workout_plan_id = pl and e.order_index = 1;
  perform pg_temp.chk('W1 v3 grava o exercício da clínica com library_id', r.library_id = lid and r.name = 'Agachamento no pêndulo', r.library_id);
  select e.* into r from public.workout_exercises e join public.workouts x on x.id = e.workout_id where x.workout_plan_id = pl and e.order_index = 2;
  perform pg_temp.chk('W2 v3 aceita library_id nulo com nome livre, grupo em muscle_groups e set_plan', r.library_id is null and r.name = 'Remada do meu jeito' and r.muscle_groups = array['lats'] and r.set_plan is not null, null);
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
