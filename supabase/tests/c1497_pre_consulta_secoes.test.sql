-- Prova SQL do Quadro #1497 (pré-consulta por seção e área) num Postgres LOCAL descartável. Uso: scripts/c1497-sql-proof.sh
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


-- ───────── fixture: agenda
insert into fx values ('a_future', gen_random_uuid()), ('a_other', gen_random_uuid());
grant select on public.professionals, public.professional_patient_links to authenticated;
grant select on public.patient_documents to authenticated;

do $t$
declare clinic uuid := '00000000-0000-0000-0000-00000000ca01'; mari uuid := pg_temp.f('mari'); paulo uuid := pg_temp.f('paulo'); zelia uuid := pg_temp.f('zelia');
  qs jsonb := private.pre_consulta_questionario_cardio_nutri(); pc uuid; pc2 uuid; pc3 uuid; ans jsonb; r jsonb;
begin
  -- validação: limites 1..120, section/area opcionais
  perform pg_temp.chk('V1 questionário da cliente passa na validação e volta idêntico', private.pre_consulta_clean_questions(qs) = qs, null);
  perform pg_temp.chk('V2 questionário tem 84 perguntas, ids únicos', jsonb_array_length(qs) = 84 and (select count(distinct e->>'id') from jsonb_array_elements(qs) e) = 84, null);
  perform pg_temp.chk('V3 120 perguntas aceitas', jsonb_array_length(private.pre_consulta_clean_questions((select jsonb_agg(jsonb_build_object('id','p'||g,'label','Pergunta '||g,'type','short')) from generate_series(1,120) g))) = 120, null);
  perform pg_temp.expect('V4 121 perguntas recusadas', '22023', $q$select private.pre_consulta_clean_questions((select jsonb_agg(jsonb_build_object('id','p'||g,'label','Pergunta '||g,'type','short')) from generate_series(1,121) g))$q$);
  perform pg_temp.chk('V5 pergunta antiga sai sem section/area',
    private.pre_consulta_clean_questions('[{"id":"A","label":"Pergunta um","type":"short"}]'::jsonb) = '[{"id":"a","label":"Pergunta um","type":"short"}]'::jsonb, null);
  perform pg_temp.expect('V6 área inválida recusada', '22023', $q$select private.pre_consulta_clean_questions('[{"id":"a","label":"Pergunta um","area":"outra"}]'::jsonb)$q$);
  perform pg_temp.expect('V7 seção com 81 caracteres recusada', '22023', format($q$select private.pre_consulta_clean_questions(jsonb_build_array(jsonb_build_object('id','a','label','Pergunta um','section',%L)))$q$, repeat('x', 81)));
  perform pg_temp.chk('V8 seção com 80 caracteres aceita; seção vazia some', private.pre_consulta_clean_questions(jsonb_build_array(jsonb_build_object('id','a','label','Pergunta um','section',repeat('x',80)), jsonb_build_object('id','b','label','Pergunta dois','section','  ')))->1 = '{"id":"b","label":"Pergunta dois","type":"long"}'::jsonb, null);
  perform pg_temp.chk('V9 questionário: nada de nome, nascimento, sexo, telefone ou e-mail (vêm do cadastro)', not exists (select 1 from jsonb_array_elements(qs) e where e->>'label' ~* 'nome completo|data de nascimento|sexo biológico|telefone'), null);
  perform pg_temp.chk('V10 questionário: áreas geral/cardio/nutri/ambas e seções do PDF em ordem',
    (select count(*) from jsonb_array_elements(qs) e where e->>'area' = 'geral') = 15
    and (qs->0->>'section') = 'Identificação do paciente' and (qs->83->>'section') like 'Anamnese integrada%', null);

  -- clínica carrega o questionário (admin) e o envio copia o retrato
  perform pg_temp.as_user('admin');
  perform public.set_pre_consulta_settings(clinic, false, qs);
  perform pg_temp.chk('S1 admin salva as 84 perguntas', (select jsonb_array_length(questions) = 84 and not auto_send from public.pre_consulta_settings where clinic_id = clinic), null);
  pc := (public.send_pre_consulta(mari)->>'id')::uuid;
  pc2 := (public.send_pre_consulta(paulo)->>'id')::uuid;
  perform pg_temp.su();
  perform pg_temp.chk('S2 pedido guarda o retrato com section/area', (select jsonb_array_length(questions) = 84 and questions->15->>'area' = 'cardio' from public.pre_consultas where id = pc), null);

  -- paciente: Cardiologia
  perform pg_temp.as_user('mariana');
  perform pg_temp.expect('A1 enviar sem escolher a especialidade é recusado', '22023', format($q$select public.submit_pre_consulta(%L, '{"profissao":"Professora"}'::jsonb)$q$, pc), 'escolha a especialidade');
  perform pg_temp.expect('A2 área inválida recusada', '22023', format($q$select public.submit_pre_consulta(%L, '{"profissao":"Professora"}'::jsonb, 'todas')$q$, pc));
  perform public.save_pre_consulta_draft(pc, '{"profissao":"Professora","card_dor_peito":"Às vezes","nutri_agua":"2 litros","int_sobrepeso":"Não sei"}'::jsonb, 'cardio');
  perform pg_temp.su();
  perform pg_temp.chk('A3 rascunho Cardiologia: guarda geral + cardio, descarta nutri e integrada',
    (select answers = '{"profissao":"Professora","card_dor_peito":"Às vezes"}'::jsonb and area_escolhida = 'cardio' and status = 'rascunho' from public.pre_consultas where id = pc), null);
  perform pg_temp.as_user('mariana');
  perform public.save_pre_consulta_draft(pc, '{"profissao":"Professora","card_dor_peito":"Às vezes","card_falta_ar":"Não se aplica"}'::jsonb);
  perform pg_temp.su();
  perform pg_temp.chk('A4 rascunho sem área mantém a área já escolhida', (select area_escolhida = 'cardio' and answers ? 'card_falta_ar' from public.pre_consultas where id = pc), null);
  perform pg_temp.as_user('mariana');
  perform public.submit_pre_consulta(pc, '{"profissao":"Professora","card_dor_peito":"Às vezes","card_falta_ar":"Não sei","nutri_agua":"2 litros"}'::jsonb);
  perform pg_temp.su();
  perform pg_temp.chk('A5 enviado como Cardiologia: Não sei guardado; nutri fora', (select status = 'respondida' and area_escolhida = 'cardio' and answers = '{"profissao":"Professora","card_dor_peito":"Às vezes","card_falta_ar":"Não sei"}'::jsonb from public.pre_consultas where id = pc), null);

  -- Nutrição e As duas
  perform pg_temp.as_user('paulo');
  perform public.submit_pre_consulta(pc2, '{"profissao":"Contador","card_dor_peito":"x","nutri_agua":"2 litros","int_sobrepeso":"Sim"}'::jsonb, 'nutri');
  perform pg_temp.su();
  perform pg_temp.chk('B1 Nutrição: geral + nutri; sem cardio nem integrada', (select answers = '{"profissao":"Contador","nutri_agua":"2 litros"}'::jsonb and area_escolhida = 'nutri' from public.pre_consultas where id = pc2), null);
  perform pg_temp.as_user('admin');
  pc3 := (public.send_pre_consulta(mari)->>'id')::uuid;
  perform pg_temp.su();
  perform pg_temp.as_user('mariana');
  perform public.submit_pre_consulta(pc3, '{"profissao":"Médica","card_dor_peito":"x","nutri_agua":"2 litros","int_sobrepeso":"Sim","xyz":"fora"}'::jsonb, 'ambas');
  perform pg_temp.su();
  perform pg_temp.chk('B2 As duas: todas as perguntas; chave desconhecida descartada', (select jsonb_object_keys_count = 4 and area_escolhida = 'ambas' from (select (select count(*) from jsonb_object_keys(answers)) jsonb_object_keys_count, area_escolhida from public.pre_consultas where id = pc3) z), null);

  -- compatibilidade: pedido antigo (perguntas sem seção/área), chamada antiga de 2 argumentos
  perform pg_temp.as_user('admin');
  perform public.set_pre_consulta_settings(clinic, false, null);
  perform pg_temp.su();
  perform pg_temp.chk('C1 padrão antigo sem área: 12 perguntas, todas gerais', jsonb_array_length(private.pre_consulta_default_questions()) = 12 and not private.pre_consulta_has_area_questions(private.pre_consulta_default_questions()), null);
  perform pg_temp.chk('C2 limpar respostas de pergunta antiga ignora área', private.pre_consulta_clean_answers(private.pre_consulta_default_questions(), '{"objetivo":"Emagrecer","xyz":"a"}'::jsonb, 'cardio') = '{"objetivo":"Emagrecer"}'::jsonb
     and private.pre_consulta_clean_answers(private.pre_consulta_default_questions(), '{"objetivo":"Emagrecer"}'::jsonb) = '{"objetivo":"Emagrecer"}'::jsonb, null);
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
