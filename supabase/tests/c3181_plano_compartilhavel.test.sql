-- Prova SQL do cartão #3181 (Quadro #3181): base de alimentos (TACO + rótulo da clínica), rascunho do plano compartilhável e modelos de orientação, com RLS da equipe clínica.
-- Uso: scripts/c3181-sql-proof.sh. Fixture: c2055_e1_stub.sql (clínica A: a1 admin, a2 educador físico, a3 Recepção, a4 nutricionista, a5 Financeiro, a6 gestor; e1 Mariana, e2 Camila; clínica B: b1, e3 Beto; cd01 suspensa).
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
  execute 'reset role';
end $$;
-- consulta como dono do banco (vê tudo)
create function pg_temp.q(p_sql text) returns text language plpgsql security definer as $$ declare r text; begin execute p_sql into r; return r; end $$;
-- executa como o usuário e devolve o resultado (1 coluna) como texto; volta a ser dono depois
create function pg_temp.as_q(p_prof uuid, p_sql text) returns text language plpgsql as $$
declare r text;
begin perform pg_temp.as_user(p_prof); execute p_sql into r; perform pg_temp.su(); return r; end $$;
grant execute on function pg_temp.chk(text, boolean, text), pg_temp.as_user(uuid), pg_temp.su(), pg_temp.expect(text, text, text), pg_temp.q(text), pg_temp.as_q(uuid, text) to public;

create function pg_temp.xp(p_prof uuid, p_name text, p_state text, p_sql text) returns void language plpgsql as $$
begin perform pg_temp.as_user(p_prof); perform pg_temp.expect(p_name, p_state, p_sql); perform pg_temp.as_user(p_prof); end $$;
grant execute on function pg_temp.xp(uuid, text, text, text) to public;

do $t$ declare
  a1 uuid := '00000000-0000-0000-0000-0000000000a1'; a2 uuid := '00000000-0000-0000-0000-0000000000a2'; a3 uuid := '00000000-0000-0000-0000-0000000000a3';
  a4 uuid := '00000000-0000-0000-0000-0000000000a4'; a5 uuid := '00000000-0000-0000-0000-0000000000a5'; a6 uuid := '00000000-0000-0000-0000-0000000000a6';
  b1 uuid := '00000000-0000-0000-0000-0000000000b1'; e1 uuid := '00000000-0000-0000-0000-0000000000e1'; e2 uuid := '00000000-0000-0000-0000-0000000000e2'; e3 uuid := '00000000-0000-0000-0000-0000000000e3';
  cA uuid := '0772a4aa-bf03-482b-8512-ea6557f06a04'; cB uuid := '00000000-0000-0000-0000-00000000cb01';
  plan jsonb; n1 int; n2 int; t0 timestamptz; ms numeric; cnew uuid; yo uuid;
begin
  -- ═════════ A. Base importada (como dono do banco)
  perform pg_temp.chk('A1 TACO: 597 alimentos da 4ª edição', (select count(*) from public.food_catalog where source = 'TACO') = 597, (select count(*) from public.food_catalog where source = 'TACO')::text);
  perform pg_temp.chk('A2 biblioteca do cliente: 79 alimentos, 53 ligados à TACO e 26 sem par', (select count(*) from public.food_catalog where library_key is not null) = 79
     and (select count(*) from public.food_catalog where library_key is not null and source = 'TACO') = 53 and (select count(*) from public.food_catalog where source = 'biblioteca') = 26, null);
  perform pg_temp.chk('A3 sem par na TACO = sem nutrientes (nunca inventado)', (select count(*) from public.food_catalog where source = 'biblioteca' and (kcal_100 is not null or protein_100 is not null or carb_100 is not null or fat_100 is not null)) = 0, null);
  perform pg_temp.chk('A4 Arroz branco cozido ligado à TACO 3: 128,26 kcal, emoji, categoria e medida da biblioteca', (select kcal_100 = 128.26 and emoji = '🍚' and category = 'arroz, massas e tubérculos' and household_default = '1 col. de sopa (25 g)' and grams_per_unit = 25 and taco_name = 'Arroz, tipo 1, cozido' from public.food_catalog where library_key = 'Arroz branco cozido'), null);
  perform pg_temp.chk('A5 Leite integral (TACO 458 sem valores na planilha) fica ligado e SEM kcal, em ml', (select kcal_100 is null and base_unit = 'ml' and taco_number = 458 and grams_per_unit = 200 from public.food_catalog where library_key = 'Leite integral'), null);
  perform pg_temp.chk('A6 nenhum valor negativo e nenhum rótulo semeado', (select count(*) from public.food_catalog where kcal_100 < 0 or carb_100 < 0 or protein_100 < 0 or fat_100 < 0) = 0 and (select count(*) from public.food_catalog where source = 'rotulo') = 0, null);
  perform pg_temp.chk('A7 busca sem acento: "pao frances" acha o Pão francês, "acai" o Açaí', (select count(*) from public.food_catalog where name_norm like 'pao frances%') = 1 and (select count(*) from public.food_catalog where name_norm like '%acai%') >= 2, null);
  perform pg_temp.chk('A8 medida por unidade: Morango 10 unidades (120 g) = 12 g cada; Manga ½ unidade (100 g) = 200 g', (select grams_per_unit from public.food_catalog where library_key = 'Morango') = 12 and (select grams_per_unit from public.food_catalog where library_key = 'Manga') = 200, null);
  perform pg_temp.chk('A9 as 3 clínicas do teste receberam os 6 modelos de orientação', (select count(*) from public.meal_guidance_models where is_seed) = 18
     and (select count(*) from public.meal_guidance_models where clinic_id = cA and name in ('Geral','Hipertrofia','Emagrecimento','Gestação','Hipertensão','Diabetes')) = 6, null);

  -- ═════════ B. Base de alimentos: leitura e rótulo da clínica
  perform pg_temp.chk('B1 nutricionista (clínica A) lê a TACO inteira', pg_temp.as_q(a4, 'select count(*) from public.food_catalog where source = ''TACO''')::int = 597, null);
  perform pg_temp.as_user(a4);
  insert into public.food_catalog (clinic_id, source, name, brand, emoji, household_default, kcal_100, protein_100, carb_100, fat_100)
    values (cA, 'rotulo', 'YoPRO 15 g de proteína', 'Danone', '🥤', '1 unidade', 60, 6, 4.8, 1.2);
  perform pg_temp.su();
  select id into yo from public.food_catalog where source = 'rotulo';
  perform pg_temp.chk('B2 nutricionista cadastra alimento de rótulo da clínica; autor e nome normalizado vêm do servidor', (select created_by = '00000000-0000-0000-0000-0000000000a4' and name_norm = 'yopro 15 g de proteina danone' from public.food_catalog where id = yo), (select name_norm from public.food_catalog where id = yo));
  perform pg_temp.chk('B3 a clínica B NÃO enxerga o rótulo da A (e A enxerga)', pg_temp.as_q(b1, 'select count(*) from public.food_catalog where source = ''rotulo''')::int = 0 and pg_temp.as_q(a4, 'select count(*) from public.food_catalog where source = ''rotulo''')::int = 1, null);
  perform pg_temp.chk('B3b educador físico (equipe clínica) enxerga o rótulo; Recepção não', pg_temp.as_q(a2, 'select count(*) from public.food_catalog where source = ''rotulo''')::int = 1 and pg_temp.as_q(a3, 'select count(*) from public.food_catalog where source = ''rotulo''')::int = 0, null);
  perform pg_temp.as_user(a3);
  perform pg_temp.xp(a3, 'B4 Recepção não cadastra rótulo', '42501', format('insert into public.food_catalog (clinic_id, source, name) values (%L, ''rotulo'', ''Whey'')', cA));
  perform pg_temp.as_user(a4);
  perform pg_temp.xp(a4, 'B5 ninguém grava alimento da TACO pela API', '42501', 'insert into public.food_catalog (source, name, taco_number) values (''TACO'', ''Inventado'', 9999)');
  perform pg_temp.xp(a4, 'B6 rótulo em nome de OUTRA clínica é barrado', '42501', format('insert into public.food_catalog (clinic_id, source, name) values (%L, ''rotulo'', ''Whey B'')', cB));
  perform pg_temp.xp(a4, 'B7 rótulo com kcal negativa é barrado', '23514', format('insert into public.food_catalog (clinic_id, source, name, kcal_100) values (%L, ''rotulo'', ''Ruim'', -1)', cA));
  update public.food_catalog set kcal_100 = 62 where id = yo; get diagnostics n1 = row_count;
  update public.food_catalog set kcal_100 = 1 where source = 'TACO'; get diagnostics n2 = row_count;
  perform pg_temp.su();
  perform pg_temp.chk('B8 edita o próprio rótulo (1 linha) e NÃO altera a TACO (0 linhas)', n1 = 1 and n2 = 0 and (select kcal_100 from public.food_catalog where id = yo) = 62 and (select kcal_100 from public.food_catalog where library_key = 'Arroz branco cozido') = 128.26, n1 || '/' || n2);
  perform pg_temp.as_user(a4);
  perform pg_temp.xp(a4, 'B9 não troca a clínica do rótulo', '42501', format('update public.food_catalog set clinic_id = %L where id = %L', cB, yo));
  delete from public.food_catalog where source = 'TACO'; get diagnostics n1 = row_count;
  perform pg_temp.su();
  perform pg_temp.chk('B10 apagar TACO pela API não apaga nada', n1 = 0 and (select count(*) from public.food_catalog where source = 'TACO') = 597, n1::text);
  perform pg_temp.as_user(b1);
  update public.food_catalog set kcal_100 = 1 where id = yo; get diagnostics n1 = row_count;
  delete from public.food_catalog where id = yo; get diagnostics n2 = row_count;
  perform pg_temp.su();
  perform pg_temp.chk('B11 clínica B não edita nem apaga o rótulo da A', n1 = 0 and n2 = 0 and exists (select 1 from public.food_catalog where id = yo), null);

  -- ═════════ C. Rascunho do plano compartilhável
  plan := jsonb_build_object('versao', 1, 'paciente_nome', 'Mariana Teste', 'saudacao', 'Seu plano', 'faixa_kcal_min', 1700, 'faixa_kcal_max', 1800,
    'rodape', jsonb_build_object('profissional_nome', 'Dra. Teste', 'registro', 'CRN 0000'),
    'refeicoes', jsonb_build_array(jsonb_build_object('id', 'r1', 'nome', 'Café da manhã', 'horario', '07:00', 'emoji', '☕️', 'ordem', 1,
      'itens_comuns', jsonb_build_array(jsonb_build_object('nome', 'Café', 'alimento_id', null, 'quantidade', 50, 'unidade', 'ml', 'medida_caseira', '1 xícara')),
      'opcoes', jsonb_build_array(jsonb_build_object('letra', 'A', 'nome', 'Pão com ovos', 'incluida', true, 'ordem', 1,
        'itens', jsonb_build_array(jsonb_build_object('nome', 'Pão francês', 'alimento_id', yo, 'quantidade', 1, 'unidade', 'un', 'medida_caseira', '1 unidade'))),
        jsonb_build_object('letra', 'B', 'nome', 'Mingau', 'observacao', 'Cozinhe a aveia no leite', 'incluida', true, 'ordem', 2, 'itens', '[]'::jsonb)))),
    'orientacoes', jsonb_build_array(jsonb_build_object('id', 'o1', 'emoji', '💧', 'titulo', 'Água', 'texto', 'Beba 2,5 L por dia', 'ordem', 1, 'refeicao_id', null)));
  perform pg_temp.as_user(a4);
  insert into public.meal_share_plans (patient_id, data) values (e1, plan);
  perform pg_temp.su();
  perform pg_temp.chk('C1 nutricionista salva o rascunho; clínica e versão vêm do servidor', (select clinic_id = cA and version = 1 and updated_by = '00000000-0000-0000-0000-0000000000a4' from public.meal_share_plans where patient_id = e1), null);
  perform pg_temp.as_user(a4);
  perform pg_temp.xp(a4, 'C2 segundo rascunho do mesmo paciente é barrado (um por paciente)', '23505', format('insert into public.meal_share_plans (patient_id, data) values (%L, %L)', e1, plan::text));
  perform pg_temp.xp(a4, 'C3 unidade fora de g/ml/un é barrada', '23514', format('update public.meal_share_plans set data = %L::jsonb where patient_id = %L', replace(plan::text, '"unidade": "ml"', '"unidade": "kg"'), e1));
  perform pg_temp.xp(a4, 'C4 letra de opção inválida é barrada', '23514', format('update public.meal_share_plans set data = %L::jsonb where patient_id = %L', replace(plan::text, '"letra": "B"', '"letra": "Z"'), e1));
  perform pg_temp.xp(a4, 'C5 faixa de kcal invertida é barrada', '23514', format('update public.meal_share_plans set data = %L::jsonb where patient_id = %L', replace(plan::text, '"faixa_kcal_min": 1700', '"faixa_kcal_min": 1900'), e1));
  perform pg_temp.xp(a4, 'C6 refeicoes que não é lista é barrado', '23514', format('update public.meal_share_plans set data = %L::jsonb where patient_id = %L', '{"refeicoes": "x"}', e1));
  perform pg_temp.xp(a4, 'C7 quantidade negativa é barrada', '23514', format('update public.meal_share_plans set data = %L::jsonb where patient_id = %L', replace(plan::text, '"quantidade": 50', '"quantidade": -5'), e1));
  perform pg_temp.xp(a4, 'C8 orientação sem título é barrada', '23514', format('update public.meal_share_plans set data = %L::jsonb where patient_id = %L', replace(plan::text, '"titulo": "Água"', '"titulo": ""'), e1));
  update public.meal_share_plans set data = jsonb_set(plan, '{saudacao}', '"Olá"'), exported_at = now(), export_channel = 'whatsapp' where patient_id = e1;
  perform pg_temp.su();
  perform pg_temp.chk('C9 salvar de novo sobe a versão (2) e registra a exportação pelo WhatsApp', (select version = 2 and export_channel = 'whatsapp' and exported_at is not null and data->>'saudacao' = 'Olá' from public.meal_share_plans where patient_id = e1), null);
  perform pg_temp.as_user(a4);
  perform pg_temp.xp(a4, 'C10 canal de exportação inválido é barrado', '23514', format('update public.meal_share_plans set export_channel = ''email'' where patient_id = %L', e1));
  perform pg_temp.su();
  perform pg_temp.chk('C11 equipe clínica da clínica (educador físico, gestor e admin) lê o rascunho', pg_temp.as_q(a2, 'select count(*) from public.meal_share_plans')::int = 1 and pg_temp.as_q(a6, 'select count(*) from public.meal_share_plans')::int = 1 and pg_temp.as_q(a1, 'select count(*) from public.meal_share_plans')::int = 1, null);
  perform pg_temp.chk('C12 Recepção, Financeiro, clínica B e a própria paciente NÃO leem', pg_temp.as_q(a3, 'select count(*) from public.meal_share_plans')::int = 0 and pg_temp.as_q(a5, 'select count(*) from public.meal_share_plans')::int = 0
     and pg_temp.as_q(b1, 'select count(*) from public.meal_share_plans')::int = 0 and pg_temp.as_q(e1, 'select count(*) from public.meal_share_plans')::int = 0, null);
  perform pg_temp.as_user(a3);
  perform pg_temp.xp(a3, 'C13 Recepção não grava rascunho', '42501', format('insert into public.meal_share_plans (patient_id, data) values (%L, %L)', e2, plan::text));
  perform pg_temp.as_user(b1);
  perform pg_temp.xp(b1, 'C14 clínica B não grava rascunho de paciente da A', '42501', format('insert into public.meal_share_plans (patient_id, data) values (%L, %L)', e2, plan::text));
  update public.meal_share_plans set data = plan where patient_id = e1; get diagnostics n1 = row_count;
  delete from public.meal_share_plans where patient_id = e1; get diagnostics n2 = row_count;
  perform pg_temp.su();
  perform pg_temp.chk('C15 clínica B não edita nem apaga o rascunho da A', n1 = 0 and n2 = 0 and exists (select 1 from public.meal_share_plans where patient_id = e1), null);
  perform pg_temp.as_user(a4);
  perform pg_temp.xp(a4, 'C16 não troca o paciente do rascunho', '42501', format('update public.meal_share_plans set patient_id = %L where patient_id = %L', e2, e1));
  perform pg_temp.xp(a4, 'C17 clínica não vem do cliente', '42501', format('insert into public.meal_share_plans (patient_id, clinic_id, data) values (%L, %L, %L)', e2, cB, plan::text));
  perform pg_temp.xp(a4, 'C18 paciente de outra clínica (Beto, B) é barrado para a nutricionista da A', '42501', format('insert into public.meal_share_plans (patient_id, data) values (%L, %L)', e3, plan::text));
  insert into public.meal_share_plans (patient_id, data) values (e2, plan);
  perform pg_temp.su();
  perform pg_temp.chk('C19 a nutricionista vê os 2 rascunhos da clínica dela', pg_temp.as_q(a4, 'select count(*) from public.meal_share_plans')::int = 2, null);

  -- ═════════ D. Modelos de orientação
  perform pg_temp.chk('D1 clínica A lê os 6 modelos semeados; B lê os dela e nenhum da A', pg_temp.as_q(a4, 'select count(*) from public.meal_guidance_models')::int = 6 and pg_temp.as_q(b1, 'select count(*) from public.meal_guidance_models where clinic_id = ''00000000-0000-0000-0000-00000000cb01''')::int = 6
     and pg_temp.as_q(b1, 'select count(*) from public.meal_guidance_models where clinic_id = ''0772a4aa-bf03-482b-8512-ea6557f06a04''')::int = 0, null);
  perform pg_temp.chk('D2 Recepção não lê modelos', pg_temp.as_q(a3, 'select count(*) from public.meal_guidance_models')::int = 0, null);
  perform pg_temp.chk('D3 modelo Hipertrofia tem 3 orientações; Geral mantém o [X] a preencher', (select jsonb_array_length(orientations) = 3 from public.meal_guidance_models where clinic_id = cA and name = 'Hipertrofia')
     and (select orientations::text like '%[X]%' from public.meal_guidance_models where clinic_id = cA and name = 'Geral'), null);
  perform pg_temp.as_user(a4);
  insert into public.meal_guidance_models (clinic_id, name, orientations) values (cA, 'Pós-parto', '[{"emoji":"🤱","titulo":"Água","texto":"Beba mais água."}]'::jsonb);
  perform pg_temp.xp(a4, 'D4 nome repetido na mesma clínica (sem diferenciar maiúscula) é barrado', '23505', format('insert into public.meal_guidance_models (clinic_id, name, orientations) values (%L, ''pós-PARTO'', ''[]'')', cA));
  perform pg_temp.xp(a4, 'D5 modelo com orientação sem título é barrado', '23514', format('insert into public.meal_guidance_models (clinic_id, name, orientations) values (%L, ''Vazio'', ''[{"emoji":"x","titulo":"","texto":"t"}]'')', cA));
  perform pg_temp.xp(a4, 'D6 modelo em nome de outra clínica é barrado', '42501', format('insert into public.meal_guidance_models (clinic_id, name, orientations) values (%L, ''Intruso'', ''[]'')', cB));
  update public.meal_guidance_models set orientations = '[{"emoji":"🤱","titulo":"Água","texto":"Beba 3 L."}]'::jsonb where name = 'Pós-parto'; get diagnostics n1 = row_count;
  perform pg_temp.xp(a4, 'D7 não marca o modelo como semente pela API', '42501', 'update public.meal_guidance_models set is_seed = true');
  perform pg_temp.su();
  perform pg_temp.chk('D8 nutricionista cria e edita modelo próprio (criador gravado)', n1 = 1 and (select created_by = '00000000-0000-0000-0000-0000000000a4' and not is_seed and orientations->0->>'texto' = 'Beba 3 L.' from public.meal_guidance_models where name = 'Pós-parto'), null);
  perform pg_temp.as_user(b1);
  delete from public.meal_guidance_models where name = 'Pós-parto'; get diagnostics n1 = row_count;
  perform pg_temp.su();
  perform pg_temp.chk('D9 clínica B não apaga modelo da A', n1 = 0, null);
  perform pg_temp.as_user(a4);
  delete from public.meal_guidance_models where name = 'Pós-parto'; get diagnostics n1 = row_count;
  perform pg_temp.su();
  perform pg_temp.chk('D10 a clínica dona do modelo apaga', n1 = 1, null);
  cnew := gen_random_uuid();
  insert into public.clinics (id, name, owner_profile_id) values (cnew, 'Clínica nova', b1);
  perform pg_temp.chk('D11 clínica criada depois já nasce com os 6 modelos', (select count(*) from public.meal_guidance_models where clinic_id = cnew and is_seed) = 6, null);

  -- ═════════ E. Desempenho da busca de alimento (676 linhas)
  t0 := clock_timestamp();
  for n1 in 1..20 loop perform pg_temp.as_q(a4, 'select count(*) from public.food_catalog where name_norm like ''%arroz%'' or name_norm like ''pao%'''); end loop;
  ms := extract(epoch from clock_timestamp() - t0) * 1000 / 20;
  perform pg_temp.chk('E1 busca por nome em 676 alimentos, abaixo de 50 ms por chamada (' || round(ms, 1) || ' ms)', ms < 50, ms::text);
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
