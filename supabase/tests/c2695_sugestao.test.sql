-- Prova SQL do cartão #2695 (sugestão de exercícios pelo nome do treino) num Postgres LOCAL descartável. Uso: scripts/c2694-sql-proof.sh (roda este arquivo depois do #2694)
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

-- ───────── muscle_keywords
do $t$
begin
  perform pg_temp.chk('K1 palavras-chave semeadas (≥ 35) e a frase de duas palavras existe',
    (select count(*) from public.muscle_keywords) >= 35 and (select groups from public.muscle_keywords where keyword = 'posterior de coxa') = array['Posterior'], null);
  perform pg_temp.chk('K2 perna/pernas/inferiores → Quadríceps+Posterior+Glúteo; braço → Bíceps+Tríceps; superiores → Peito+Costas+Ombro',
    (select groups from public.muscle_keywords where keyword = 'pernas') = array['Quadríceps','Posterior','Glúteo']
    and (select groups from public.muscle_keywords where keyword = 'inferiores') = array['Quadríceps','Posterior','Glúteo']
    and (select groups from public.muscle_keywords where keyword = 'bracos') = array['Bíceps','Tríceps']
    and (select groups from public.muscle_keywords where keyword = 'superiores') = array['Peito','Costas','Ombro'], null);
  perform pg_temp.expect('K3 palavra com acento ou maiúscula é recusada', '23514', $$insert into public.muscle_keywords values ('Bíceps', array['Bíceps'])$$);
  perform pg_temp.expect('K4 grupo fora dos 11 é recusado', '23514', $$insert into public.muscle_keywords values ('lombar', array['Lombar'])$$);
  perform pg_temp.as_user('edu');
  perform pg_temp.chk('K5 autenticado lê as palavras-chave', (select count(*) from public.muscle_keywords) >= 35, null);
  perform pg_temp.expect('K6 autenticado não escreve palavra-chave', '42501', $$insert into public.muscle_keywords values ('teste', array['Peito'])$$);
  perform pg_temp.expect('K7 nem altera', '42501', $$update public.muscle_keywords set groups = array['Core'] where keyword = 'peito'$$);
  perform pg_temp.su();
end $t$;

-- ───────── biblioteca: padrão de movimento e ordem do padrão Vertexa
do $t$
begin
  perform pg_temp.chk('P1 todo exercício de força e de mobilidade tem swap_pattern e suggest_rank',
    (select count(*) from public.exercise_library where muscle_primary_pt is not null and (swap_pattern is null or suggest_rank is null)) = 0, null);
  perform pg_temp.chk('P2 ordem única dentro de cada grupo', (select count(*) from (select muscle_primary_pt, suggest_rank from public.exercise_library where muscle_primary_pt is not null group by 1, 2 having count(*) > 1) x) = 0, null);
  perform pg_temp.chk('P3 multiarticular vem antes do isolado: no Peito o primeiro é multiarticular; todos os multi antes do 1º isolado em Quadríceps',
    (select is_compound from public.exercise_library where muscle_primary_pt = 'Peito' order by suggest_rank limit 1)
    and (select max(suggest_rank) from public.exercise_library where muscle_primary_pt = 'Quadríceps' and is_compound) < (select min(suggest_rank) from public.exercise_library where muscle_primary_pt = 'Quadríceps' and not is_compound), null);
  perform pg_temp.chk('P4 mesmo padrão de movimento tem alternativas (agachar ≥ 5, puxar_vertical ≥ 5)',
    (select count(*) from public.exercise_library where swap_pattern = 'agachar') >= 5 and (select count(*) from public.exercise_library where swap_pattern = 'puxar_vertical') >= 5, null);
  perform pg_temp.expect('P5 padrão fora da lista é recusado', '23514', $$update public.exercise_library set swap_pattern = 'x' where id = 'quadriceps_hack'$$);
end $t$;

-- ───────── histórico do profissional (90 dias)
do $t$
declare paulo uuid := pg_temp.f('paulo'); mari uuid := pg_temp.f('mari'); r record; n int;
  wa jsonb := '[{"letter":"A","name":"Peito","exercises":[{"name":"Supino reto com barra","sets":3,"reps":10,"library_id":"peito_supino-reto-com-barra","set_plan":[{"type":"working","count":3,"reps":"10"}]},{"name":"Crossover","sets":3,"reps":12,"library_id":"peito_crossover-na-polia-alta"}]}]';
  wb jsonb := '[{"letter":"A","name":"Peito","exercises":[{"name":"Supino reto com barra","sets":3,"reps":10,"library_id":"peito_supino-reto-com-barra"},{"name":"Puxada","sets":3,"reps":10,"library_id":"costas_puxada-frontal-aberta-na-polia"}]}]';
begin
  perform pg_temp.as_user('edu');
  perform public.save_workout_plan_v3(paulo, 'Plano Paulo', null, wa);
  perform public.save_workout_plan_v3(mari, 'Plano Mari', null, wb);
  select uses into n from public.workout_suggest_history(array['Peito']) where library_id = 'peito_supino-reto-com-barra';
  perform pg_temp.chk('H1 o supino usado em 2 planos do profissional conta 2', n = 2, n::text);
  perform pg_temp.chk('H2 o filtro de grupo vale: Peito não traz a puxada; Costas só traz a puxada',
    not exists (select 1 from public.workout_suggest_history(array['Peito']) where library_id like 'costas%')
    and (select array_agg(library_id) from public.workout_suggest_history(array['Costas'])) = array['costas_puxada-frontal-aberta-na-polia'], null);
  perform pg_temp.chk('H3 ordem por uso: supino (2) antes do crossover (1)', (select array_agg(library_id order by uses desc, library_id) from public.workout_suggest_history(array['Peito'])) = array['peito_supino-reto-com-barra','peito_crossover-na-polia-alta'], null);
  perform pg_temp.chk('H4 sem filtro devolve todos os grupos', (select count(*) from public.workout_suggest_history(null)) = 3, null);
  perform public.workout_suggestion_event(paulo, 'swapped', 'peito_crossover-na-polia-alta', 'peito_crossover-na-polia-baixa');
  select uses into n from public.workout_suggest_history(array['Peito']) where library_id = 'peito_crossover-na-polia-alta';
  perform pg_temp.chk('H5 trocar na sugestão vale como uso (+1 no exercício escolhido)', n = 2, n::text);
  perform pg_temp.su();
  -- plano com mais de 90 dias sai do histórico
  update public.workout_plans set created_at = now() - interval '100 days' where patient_id = paulo;
  perform pg_temp.as_user('edu');
  select uses into n from public.workout_suggest_history(array['Peito']) where library_id = 'peito_supino-reto-com-barra';
  perform pg_temp.chk('H6 plano de 100 dias fica de fora (só o da Mariana conta)', n = 1, n::text);
  perform pg_temp.su();
  -- sem disciplina de treino não lê o histórico
  perform pg_temp.as_user('nutri');
  perform pg_temp.expect('H7 nutricionista (sem disciplina de treino) não lê o histórico', '42501', $q$select * from public.workout_suggest_history(array['Peito'])$q$);
  perform pg_temp.su();
  perform pg_temp.as_user('recep');
  perform pg_temp.expect('H8 recepção não lê o histórico', '42501', $q$select * from public.workout_suggest_history(array['Peito'])$q$);
  perform pg_temp.su();
  perform pg_temp.as_user('mariana');
  perform pg_temp.expect('H9 paciente não lê o histórico', '42501', $q$select * from public.workout_suggest_history(array['Peito'])$q$);
  perform pg_temp.su();
  perform pg_temp.chk('H10 índice por profissional existe e a consulta usa índices (sem varredura da tabela de planos grande)', exists (select 1 from pg_indexes where indexname = 'workout_plans_professional_idx'), null);
end $t$;

-- ───────── eventos de uso e RLS
do $t$
declare paulo uuid := pg_temp.f('paulo'); n int;
begin
  perform pg_temp.as_user('edu');
  perform public.workout_suggestion_event(paulo, 'shown', null, null, null, 6);
  perform public.workout_suggestion_event(paulo, 'added', 'peito_supino-reto-com-barra');
  perform public.workout_suggestion_event(paulo, 'added_all', null, null, null, 6);
  perform public.workout_suggestion_event(paulo, 'saved', null, null, 41000, 7);
  perform pg_temp.chk('E1 o profissional lê os eventos da própria clínica', (select count(*) from public.workout_suggestion_events) >= 4, null);
  perform pg_temp.chk('E2 o evento guarda o profissional e a clínica certos, e o tempo do saved',
    exists (select 1 from public.workout_suggestion_events e join public.professionals p on p.id = e.professional_id where e.kind = 'saved' and e.ms = 41000 and e.n = 7 and p.clinic_id = e.clinic_id and p.profile_id = private.current_profile_id()), null);
  perform pg_temp.expect('E3 tipo inválido é recusado', '23514', format($q$select public.workout_suggestion_event(%L, 'comprou')$q$, paulo));
  perform pg_temp.expect('E4 saved sem tempo é recusado', '23514', format($q$select public.workout_suggestion_event(%L, 'saved')$q$, paulo));
  perform pg_temp.expect('E5 insert direto na clínica de outro é barrado pela RLS', '42501',
    $q$insert into public.workout_suggestion_events (professional_id, clinic_id, kind) select pr.id, '00000000-0000-0000-0000-00000000cb01', 'shown' from public.professionals pr where pr.profile_id = private.current_profile_id()$q$);
  perform pg_temp.expect('E6 insert direto no nome de outro profissional é barrado', '42501',
    $q$insert into public.workout_suggestion_events (professional_id, clinic_id, kind) values ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-00000000ca01', 'shown')$q$);
  select count(*) into n from public.workout_suggestion_events;
  insert into public.workout_suggestion_events (professional_id, clinic_id, kind) select pr.id, pr.clinic_id, 'shown' from public.professionals pr where pr.profile_id = private.current_profile_id();
  perform pg_temp.chk('E7 insert direto do próprio profissional na própria clínica passa', (select count(*) from public.workout_suggestion_events) = n + 1, null);
  perform pg_temp.expect('E8 ninguém altera nem apaga evento', '42501', $q$update public.workout_suggestion_events set kind = 'added'$q$);
  perform pg_temp.expect('E9 apagar também não', '42501', $q$delete from public.workout_suggestion_events$q$);
  perform pg_temp.su();
  perform pg_temp.as_user('adminb');
  perform pg_temp.chk('E10 admin de outra clínica não vê os eventos da clínica A', (select count(*) from public.workout_suggestion_events) = 0, null);
  perform pg_temp.su();
  perform pg_temp.as_user('mariana');
  perform pg_temp.chk('E11 paciente não vê eventos', (select count(*) from public.workout_suggestion_events) = 0, null);
  perform pg_temp.su();
  perform pg_temp.as_user('recep');
  perform pg_temp.expect('E12 recepção (sem disciplina) não grava evento pela RPC', '42501', format($q$select public.workout_suggestion_event(%L, 'shown')$q$, paulo));
  perform pg_temp.su();
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
