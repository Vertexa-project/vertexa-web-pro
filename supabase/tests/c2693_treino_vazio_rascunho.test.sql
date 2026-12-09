-- Prova SQL do cartão #2693: treino sem exercício recusado + rascunho do plano publicado. Dados 100% sintéticos (fixture do p6_stub).
-- Uso: scripts/c2693-sql-proof.sh (cria o cluster local, aplica stub + P6 + migration do #2693 DUAS vezes, roda este arquivo e apaga tudo).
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

do $t$
declare mari uuid := pg_temp.f('mari'); paulo uuid := pg_temp.f('paulo'); at1 timestamptz; g jsonb; n int; d text; pl uuid; pl2 uuid;
  vazio jsonb := '[{"letter":"A","name":"Treino A","exercises":[{"name":"Supino","sets":3,"reps":10}]},{"letter":"C","name":"Pernas e glúteo","exercises":[{"name":"  ","sets":3,"reps":10}]}]'::jsonb;
  ok jsonb := '[{"letter":"A","name":"Treino A","exercises":[{"name":"Supino","sets":3,"reps":10}]},{"letter":"B","name":"Treino B","exercises":[{"name":"Remada","sets":3,"reps":10}]}]'::jsonb;
  payload jsonb := '{"title":"Plano editado","goal":"x","workouts":[{"letter":"A","name":"Treino A","exercises":[]}],"weekBlocks":[]}'::jsonb;
begin
  -- ───── A. EMPTY_WORKOUT em save_workout_plan_v2
  perform pg_temp.as_user('edu');
  perform pg_temp.expect('A1 v2 recusa treino com nome e exercício sem nome (EMPTY_WORKOUT)', '22023',
    format($q$ select public.save_workout_plan_v2(%L, 'Plano', null, %L::jsonb) $q$, mari, vazio), 'EMPTY_WORKOUT');
  perform pg_temp.expect('A2 v2 recusa treino com lista de exercícios vazia', '22023',
    format($q$ select public.save_workout_plan_v2(%L, 'Plano', null, '[{"letter":"B","name":"Costas","exercises":[]}]'::jsonb) $q$, mari), 'EMPTY_WORKOUT');
  perform pg_temp.expect('A3 v2 recusa treino sem a chave exercises', '22023',
    format($q$ select public.save_workout_plan_v2(%L, 'Plano', null, '[{"letter":"B","name":"Costas"}]'::jsonb) $q$, mari), 'EMPTY_WORKOUT');
  begin
    perform public.save_workout_plan_v2(mari, 'Plano', null, vazio);
  exception when others then get stacked diagnostics d = pg_exception_detail;
  end;
  perform pg_temp.chk('A4 detail traz letra|nome do treino vazio', d = 'C|Pernas e glúteo', d);
  perform pg_temp.su();
  perform pg_temp.chk('A5 plano anterior da Mariana ficou intacto (a recusa não apagou nada)',
    (select count(*) from public.workout_plans where patient_id = mari) = 1 and (select title from public.workout_plans where patient_id = mari) = 'Plano legado', null);

  -- ───── B. rascunho do plano publicado: salvar / ler / descartar
  perform pg_temp.as_user('edu');
  at1 := public.workout_plan_draft_save(mari, payload);
  perform pg_temp.su();
  perform pg_temp.chk('B1 educador guarda rascunho do plano publicado e recebe a data', at1 is not null, at1::text);
  perform pg_temp.chk('B2 o plano publicado não mudou (título, estado, 1 só plano)',
    (select count(*) from public.workout_plans where patient_id = mari) = 1
    and (select title from public.workout_plans where patient_id = mari) = 'Plano legado'
    and (select not is_draft from public.workout_plans where patient_id = mari), null);
  perform pg_temp.as_user('edu');
  g := public.workout_plan_draft_get(mari);
  perform pg_temp.su();
  perform pg_temp.chk('B3 get devolve payload, data e quem salvou', g->'payload' = payload and (g->>'saved_at')::timestamptz = at1 and g->>'saved_by_name' = 'Edu A', g::text);
  perform pg_temp.as_user('edu');
  perform public.workout_plan_draft_save(mari, jsonb_set(payload, '{title}', '"Plano editado 2"'));
  g := public.workout_plan_draft_get(mari);
  perform pg_temp.su();
  perform pg_temp.chk('B4 salvar de novo atualiza a mesma linha (1 rascunho por paciente)',
    (select count(*) from public.workout_plan_drafts where patient_id = mari) = 1 and g->'payload'->>'title' = 'Plano editado 2', null);
  perform pg_temp.as_user('edu');
  perform pg_temp.chk('B5 get de paciente sem rascunho devolve null', public.workout_plan_draft_get(paulo) is null, null);
  perform pg_temp.expect('B6 sem plano publicado: NO_PUBLISHED_PLAN (paciente sem plano)', 'P0002',
    format($q$ select public.workout_plan_draft_save(%L, %L::jsonb) $q$, paulo, payload), 'NO_PUBLISHED_PLAN');
  pl := public.save_workout_plan_v2(paulo, 'Ficha do Paulo', null, ok);
  perform pg_temp.chk('B7 plano ainda não publicado (rascunho) do Paulo', (select is_draft from public.workout_plans where id = pl), null);
  perform pg_temp.expect('B8 plano em rascunho também não aceita rascunho guardado', 'P0002',
    format($q$ select public.workout_plan_draft_save(%L, %L::jsonb) $q$, paulo, payload), 'NO_PUBLISHED_PLAN');
  perform pg_temp.expect('B9 payload sem título recusado', '22023',
    format($q$ select public.workout_plan_draft_save(%L, '{"title":"  ","workouts":[]}'::jsonb) $q$, mari), 'title required');
  perform pg_temp.expect('B10 payload que não é objeto recusado', '22023',
    format($q$ select public.workout_plan_draft_save(%L, '[]'::jsonb) $q$, mari), null);
  perform pg_temp.expect('B11 payload acima de 200 KB recusado', '22023',
    format($q$ select public.workout_plan_draft_save(%L, jsonb_build_object('title','x','pad',repeat('a',210000))) $q$, mari), 'DRAFT_TOO_LARGE');
  perform pg_temp.su();

  -- ───── C. quem não pode
  perform pg_temp.as_user('nutri');
  perform pg_temp.expect('C1 nutricionista (sem disciplina de treino) não guarda rascunho', '42501', format($q$ select public.workout_plan_draft_save(%L, %L::jsonb) $q$, mari, payload));
  perform pg_temp.expect('C2 nutricionista não descarta', '42501', format($q$ select public.workout_plan_draft_discard(%L) $q$, mari));
  perform pg_temp.su();
  perform pg_temp.as_user('medico');
  perform pg_temp.expect('C3 profissional sem disciplina não guarda', '42501', format($q$ select public.workout_plan_draft_save(%L, %L::jsonb) $q$, mari, payload));
  perform pg_temp.su();
  perform pg_temp.as_user('admin');
  perform pg_temp.expect('C4 admin sem disciplina não guarda', '42501', format($q$ select public.workout_plan_draft_save(%L, %L::jsonb) $q$, mari, payload));
  perform pg_temp.su();
  perform pg_temp.as_user('recep');
  perform pg_temp.expect('C5 recepção não guarda', '42501', format($q$ select public.workout_plan_draft_save(%L, %L::jsonb) $q$, mari, payload));
  perform pg_temp.expect('C6 recepção não lê', '42501', format($q$ select public.workout_plan_draft_get(%L) $q$, mari));
  perform pg_temp.su();
  perform pg_temp.as_user('adminb');
  perform pg_temp.expect('C7 admin de outra clínica não guarda', '42501', format($q$ select public.workout_plan_draft_save(%L, %L::jsonb) $q$, mari, payload));
  perform pg_temp.expect('C8 admin de outra clínica não lê', '42501', format($q$ select public.workout_plan_draft_get(%L) $q$, mari));
  perform pg_temp.su();
  perform pg_temp.as_user('mariana');
  perform pg_temp.expect('C9 paciente não guarda', '42501', format($q$ select public.workout_plan_draft_save(%L, %L::jsonb) $q$, mari, payload));
  perform pg_temp.expect('C10 paciente não lê o rascunho pela RPC', '42501', format($q$ select public.workout_plan_draft_get(%L) $q$, mari));
  perform pg_temp.expect('C11 paciente não descarta', '42501', format($q$ select public.workout_plan_draft_discard(%L) $q$, mari));
  perform pg_temp.expect('C12 paciente não lê a tabela workout_plan_drafts', '42501', $q$ select count(*) from public.workout_plan_drafts $q$);
  perform pg_temp.expect('C13 paciente não escreve na tabela', '42501', format($q$ delete from public.workout_plan_drafts where patient_id = %L $q$, mari));
  perform pg_temp.chk('C14 paciente continua vendo só o plano publicado', (select count(*) from public.workout_plans) = 1 and (select title from public.workout_plans) = 'Plano legado', null);
  perform pg_temp.su();
  perform pg_temp.as_user('edu');
  perform pg_temp.expect('C15 profissional também não lê a tabela direto', '42501', $q$ select count(*) from public.workout_plan_drafts $q$);
  perform pg_temp.su();
  perform pg_temp.chk('C16 rascunho continua guardado depois de todas as recusas', (select count(*) from public.workout_plan_drafts where patient_id = mari) = 1, null);

  -- ───── D. descartar e salvar de verdade
  perform pg_temp.as_user('edu');
  perform public.workout_plan_draft_discard(mari);
  perform pg_temp.chk('D1 descartar apaga o rascunho (get devolve null)', public.workout_plan_draft_get(mari) is null, null);
  perform public.workout_plan_draft_save(mari, payload);
  pl2 := public.save_workout_plan_v2(mari, 'Plano novo', null, ok);
  perform pg_temp.su();
  perform pg_temp.chk('D2 salvar de verdade apaga o rascunho guardado', (select count(*) from public.workout_plan_drafts where patient_id = mari) = 0, null);
  perform pg_temp.chk('D3 plano publicado continua publicado depois de salvar', (select not is_draft from public.workout_plans where id = pl2), null);
  perform pg_temp.chk('D4 salvar com treino válido grava os 2 treinos', (select count(*) from public.workouts where workout_plan_id = pl2) = 2, null);

  -- ───── E. publicar recusa treino sem exercício
  -- plano em rascunho com um treino vazio (inserido direto: o caminho que a v2 agora barra, como dado legado)
  insert into public.workout_plans (id, patient_id, title, is_draft) values ('00000000-0000-0000-0000-0000000000d9', paulo, 'Legado vazio', true);
  insert into public.workouts (id, workout_plan_id, letter, name, day_index) values
    ('00000000-0000-0000-0000-0000000000da', '00000000-0000-0000-0000-0000000000d9', 'A', 'Treino A', 1),
    ('00000000-0000-0000-0000-0000000000db', '00000000-0000-0000-0000-0000000000d9', 'C', 'Pernas e glúteo', 2);
  insert into public.workout_exercises (workout_id, name, sets, reps, order_index) values ('00000000-0000-0000-0000-0000000000da', 'Supino', 3, 10, 1);
  perform pg_temp.as_user('edu');
  perform pg_temp.expect('E1 publicar recusa plano com um treino sem exercício', '22023',
    $q$ select public.publish_workout_plan('00000000-0000-0000-0000-0000000000d9') $q$, 'EMPTY_WORKOUT');
  begin
    perform public.publish_workout_plan('00000000-0000-0000-0000-0000000000d9');
  exception when others then get stacked diagnostics d = pg_exception_detail;
  end;
  perform pg_temp.chk('E2 detail do publicar traz letra|nome', d = 'C|Pernas e glúteo', d);
  perform pg_temp.su();
  perform pg_temp.chk('E3 plano segue rascunho e sem aviso ao paciente', (select is_draft from public.workout_plans where id = '00000000-0000-0000-0000-0000000000d9')
    and (select count(*) from public.notifications where patient_id = paulo) = 0, null);
  insert into public.workout_exercises (workout_id, name, sets, reps, order_index) values ('00000000-0000-0000-0000-0000000000db', 'Agachamento', 3, 10, 1);
  perform pg_temp.as_user('edu');
  perform pg_temp.chk('E4 com todos os treinos preenchidos, publica', (public.publish_workout_plan('00000000-0000-0000-0000-0000000000d9')->>'already_published')::boolean = false, null);
  perform pg_temp.su();
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
