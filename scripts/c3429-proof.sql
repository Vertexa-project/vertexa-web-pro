-- Prova SQL do cartão 3429 (Quadro #3429): plano alimentar 5.1 (colunas, lixeira, calculadora, limite de fotos, salvar plano, diário com porção, retenção), em begin/rollback, num Postgres LOCAL descartável (nunca produção). Roda por scripts/c3429-sql-proof.sh (aplica a migration 2x).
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


do $t$ declare
  a1 uuid := '00000000-0000-0000-0000-0000000000a1'; a4 uuid := '00000000-0000-0000-0000-0000000000a4'; a3 uuid := '00000000-0000-0000-0000-0000000000a3';
  e1 uuid := '00000000-0000-0000-0000-0000000000e1'; e2 uuid := '00000000-0000-0000-0000-0000000000e2';
  d date := date '2026-12-09'; r jsonb; pl uuid; pl2 uuid; cafe uuid; cafe2 uuid; alm uuid; lid uuid; eid uuid;
  opts jsonb;
begin
  -- ═════════ A. Colunas novas e restrições
  perform pg_temp.chk('A1 meals.code/dish, meal_logs.portion (padrão 1), food_entries novas colunas existem',
    (select count(*) from information_schema.columns where table_schema = 'public' and ((table_name = 'meals' and column_name in ('code', 'dish')) or (table_name = 'meal_logs' and column_name = 'portion')
       or (table_name = 'food_entries' and column_name in ('meal_id', 'kcal_min', 'kcal_max', 'confirmed_by_patient')))) = 7
    and (select column_default from information_schema.columns where table_name = 'meal_logs' and column_name = 'portion') = '1', null);
  insert into public.nutrition_plans (patient_id, title, target_kcal) values (e1, 'Plano 5.1', 1800) returning id into pl;
  insert into public.meals (nutrition_plan_id, name, time, items, calories, order_index, options, code, dish) values (pl, 'Café da manhã', '07:00', '{"Banana — 100 g"}', 453, 1, '[]', 'B1', 'Vitamina banana + whey') returning id into cafe;
  perform pg_temp.chk('A2 código e prato gravam', (select code = 'B1' and dish = 'Vitamina banana + whey' from public.meals where id = cafe), null);
  perform pg_temp.expect('A3 código vazio é recusado', '23514', 'insert into public.meals (nutrition_plan_id, name, code) values (' || quote_literal(pl) || ', ''x'', ''  '')');
  perform pg_temp.expect('A4 porção 2 é recusada', '23514', format('insert into public.meal_logs (patient_id, meal_id, consumed_on, portion) values (%L, %L, %L, 2)', e1, cafe, d));
  perform pg_temp.expect('A5 porção 0,3 é recusada', '23514', format('insert into public.meal_logs (patient_id, meal_id, consumed_on, portion) values (%L, %L, %L, 0.3)', e1, cafe, d));
  perform pg_temp.expect('A6 origem inventada do registro livre é recusada', '23514', format('insert into public.food_entries (patient_id, eaten_on, note, source) values (%L, %L, ''x'', ''bola de cristal'')', e1, d));
  perform pg_temp.expect('A7 faixa invertida (mín > máx) é recusada', '23514', format('insert into public.food_entries (patient_id, eaten_on, note, kcal_min, kcal_max) values (%L, %L, ''x'', 600, 500)', e1, d));
  insert into public.food_entries (patient_id, eaten_on, note, source, kcal, kcal_min, kcal_max, meal_id) values (e1, d, 'foto do prato', 'foto', 540, 475, 605, cafe) returning id into eid;
  perform pg_temp.chk('A8 registro por foto com faixa e refeição grava (confirmado por padrão)', (select source = 'foto' and kcal_min = 475 and kcal_max = 605 and meal_id = cafe and confirmed_by_patient from public.food_entries where id = eid), null);
  perform pg_temp.chk('A9 refeição apagada solta o registro (meal_id vira nulo; o registro fica)', (select count(*) from public.food_entries where id = eid) = 1, null);

  -- ═════════ B. Desfazer recuperável (lixeira)
  perform pg_temp.su();
  insert into public.meal_logs (patient_id, meal_id, consumed_on, portion, option_index) values (e1, cafe, d, 1.5, null) returning id into lid;
  perform pg_temp.chk('B1 Mariana apaga a própria marca do plano (Desfazer)', pg_temp.as_q(e1, format('with u as (delete from public.meal_logs where id = %L returning 1) select count(*) from u', lid)) = '1', null);
  perform pg_temp.chk('B2 a linha foi para a lixeira com a porção e deleted_at', (select portion = 1.5 and deleted_at is not null and patient_id = e1 and meal_id = cafe from public.meal_logs_trash where id = lid), null);
  perform pg_temp.chk('B3 a marca sumiu de meal_logs (leitores antigos não veem)', (select count(*) from public.meal_logs where id = lid) = 0, null);
  perform pg_temp.chk('B4 Mariana apaga o registro livre (Desfazer)', pg_temp.as_q(e1, format('with u as (delete from public.food_entries where id = %L returning 1) select count(*) from u', eid)) = '1', null);
  perform pg_temp.chk('B4b e ele vai para a lixeira inteiro (faixa, origem, texto)', (select kcal = 540 and kcal_min = 475 and note = 'foto do prato' and source = 'foto' from public.food_entries_trash where id = eid), null);
  perform pg_temp.chk('B5 Mariana lê a própria lixeira; Camila e a Recepção não', pg_temp.as_q(e1, 'select count(*) from public.meal_logs_trash') = '1' and pg_temp.as_q(e2, 'select count(*) from public.meal_logs_trash') = '0' and pg_temp.as_q(a3, 'select count(*) from public.food_entries_trash') = '0', null);
  perform pg_temp.chk('B6 a nutricionista (equipe clínica) lê a lixeira', pg_temp.as_q(a4, 'select count(*) from public.food_entries_trash') = '1', null);
  perform pg_temp.expect('B7 paciente não grava direto na lixeira', '42501', format('select pg_temp.as_q(%L, %L)', e1, format('insert into public.meal_logs_trash (id, patient_id, meal_id, consumed_on) values (gen_random_uuid(), %L, %L, %L) returning 1', e1, cafe, d)));
  perform pg_temp.expect('B8 paciente não apaga da lixeira', '42501', format('select pg_temp.as_q(%L, %L)', e1, 'with u as (delete from public.meal_logs_trash returning 1) select count(*) from u'));
  -- apagar a PESSOA apaga a lixeira dela (LGPD) e a cascata não tenta copiar para a lixeira
  insert into public.meal_logs (patient_id, meal_id, consumed_on) values (e2, cafe, d);
  delete from public.patients where id = e2;
  perform pg_temp.chk('B9 paciente apagado: nada dela fica na lixeira', (select count(*) from public.meal_logs_trash where patient_id = e2) = 0 and (select count(*) from public.food_entries_trash where patient_id = e2) = 0, null);

  -- ═════════ C. Limite de fotos (8/dia) sem mexer no contador de texto
  perform pg_temp.chk('C1 8 fotos passam', (select bool_and((public.food_estimate_take_photo(e1, 8)->>'allowed')::boolean) from generate_series(1, 8)), null);
  perform pg_temp.chk('C2 a 9ª foto é barrada e o contador para em 8', not (public.food_estimate_take_photo(e1, 8)->>'allowed')::boolean and (select photo_n from public.food_estimate_usage where patient_id = e1) = 8, null);
  perform pg_temp.chk('C3 o contador de texto está zerado depois das 8 fotos e a 1ª reserva de texto passa', (select n from public.food_estimate_usage where patient_id = e1) = 0 and (public.food_estimate_take(e1, 30)->>'allowed')::boolean, null);
  perform pg_temp.chk('C4 e cada contador segue no seu: n = 1, photo_n = 8', (select n = 1 and photo_n = 8 from public.food_estimate_usage where patient_id = e1), null);
  perform pg_temp.expect('C5 paciente logado não chama a reserva de foto (só o servidor)', '42501', format('select pg_temp.as_q(%L, %L)', e1, format('select public.food_estimate_take_photo(%L, 99)::text', e1)));
  perform pg_temp.expect('C6 limite inválido', '22023', format('select public.food_estimate_take_photo(%L, 0)', e1));
  perform pg_temp.chk('C7 cache: paciente não lê nem grava direto', not has_table_privilege('authenticated', 'public.food_estimate_cache', 'select') and not has_table_privilege('authenticated', 'public.food_estimate_cache', 'insert'), null);
  insert into public.food_estimate_cache (patient_id, hash, result, created_at) values (e1, repeat('a', 64), '{"dish":"x","items":[]}', now() - interval '100 days'), (e1, repeat('b', 64), '{"dish":"y","items":[]}', now());
  perform pg_temp.expect('C8 hash que não é SHA-256 é recusado', '23514', format('insert into public.food_estimate_cache (patient_id, hash, result) values (%L, ''curto'', ''{}'')', e1));

  -- ═════════ D. Calculadora: sementes
  perform pg_temp.chk('D1 alimentos novos entram com fonte TBCA e rótulo médio', (select count(*) from public.food_catalog where source = 'TBCA') = 3 and (select count(*) from public.food_catalog where source = 'rotulo_medio') = 3, null);
  perform pg_temp.chk('D2 alias "arroz cozido" aponta para Arroz branco cozido (TACO 3, 128 kcal)', (select f.name = 'Arroz branco cozido' and f.kcal_100 > 100 from public.food_aliases a join public.food_catalog f on f.id = a.food_id where a.alias_norm = 'arroz cozido'), null);
  perform pg_temp.chk('D3 "leite desnatado" vai para a linha com valores, não para a TACO sem valores', (select f.source = 'TBCA' and f.kcal_100 = 35 from public.food_aliases a join public.food_catalog f on f.id = a.food_id where a.alias_norm = 'leite desnatado'), null);
  perform pg_temp.chk('D4 todo alias aponta para alimento com calorias', (select count(*) from public.food_aliases a join public.food_catalog f on f.id = a.food_id where f.kcal_100 is null) = 0 and (select count(*) from public.food_aliases) >= 80, (select count(*)::text from public.food_aliases));
  perform pg_temp.chk('D5 medidas: ovo = 50 g, fatia de pão integral = 25 g, banana = 86 g, colher de sopa genérica = 15 g', (select count(*) from public.food_units u join public.food_catalog f on f.id = u.food_id where (f.taco_number = 488 and u.unit_norm = 'un' and u.grams = 50) or (f.taco_number = 52 and u.unit_norm = 'fatia' and u.grams = 25) or (f.taco_number = 182 and u.unit_norm = 'un' and u.grams = 86)) = 3
     and (select grams from public.food_units where food_id is null and unit_norm = 'col_sopa') = 15, null);
  perform pg_temp.expect('D6 alias repetido é recusado', '23505', format('insert into public.food_aliases (food_id, alias_norm) select food_id, alias_norm from public.food_aliases limit 1'));
  perform pg_temp.expect('D7 medida repetida (genérica) é recusada', '23505', 'insert into public.food_units (food_id, unit_norm, grams) values (null, ''col_sopa'', 14)');
  perform pg_temp.expect('D8 unidade inventada é recusada', '23514', 'insert into public.food_units (food_id, unit_norm, grams) values (null, ''bacia'', 14)');
  perform pg_temp.chk('D9 logado lê aliases e medidas; ninguém grava', pg_temp.as_q(e1, 'select count(*) > 0 from public.food_aliases') = 'true' and not has_table_privilege('authenticated', 'public.food_aliases', 'insert') and not has_table_privilege('authenticated', 'public.food_units', 'update'), null);
  perform pg_temp.chk('D10 rodar 2x não duplica (aplicada duas vezes pelo script)', (select count(*) from (select alias_norm from public.food_aliases group by 1 having count(*) > 1) x) = 0 and (select count(*) from (select name, source from public.food_catalog where source in ('TBCA', 'rotulo_medio') group by 1, 2 having count(*) > 1) y) = 0, null);

  -- ═════════ E. Salvar o plano: código, prato, nome das opções e itens de todas as opções
  perform pg_temp.su();
  perform pg_temp.as_user(a4);
  pl2 := public.save_nutrition_plan(e1, 'Plano importado', jsonb_build_array(
    jsonb_build_object('time', null, 'name', 'Café da manhã', 'items', jsonb_build_array('Banana — 100 g', 'Whey — 30 g'), 'calories', 453, 'code', 'B1', 'dish', 'Vitamina banana + whey',
      'options', jsonb_build_array(jsonb_build_object('items', jsonb_build_array('Ovos — 2 un'), 'calories', 375, 'code', 'B2', 'name', 'Ovos + pão + fruta')),
      'option_items', jsonb_build_array(
        jsonb_build_object('option_index', 1, 'items', jsonb_build_array(
          jsonb_build_object('name', 'Banana', 'quantity', 100, 'unit', 'g', 'grams_per_unit', null, 'kcal_100g', 98.25, 'protein_100g', 1.27, 'carb_100g', 25.96, 'fat_100g', 0.07, 'source', 'calculadora: Banana'),
          jsonb_build_object('name', 'Whey', 'quantity', 30, 'unit', 'g', 'kcal_100g', 400, 'protein_100g', 80, 'carb_100g', 8, 'fat_100g', 6))),
        jsonb_build_object('option_index', 2, 'items', jsonb_build_array(jsonb_build_object('name', 'Ovos', 'quantity', 2, 'unit', 'un', 'grams_per_unit', 50, 'kcal_100g', 145.7, 'protein_100g', 13.3, 'carb_100g', 0.6, 'fat_100g', 9.5))),
        jsonb_build_object('option_index', 9, 'items', jsonb_build_array(jsonb_build_object('name', 'Fantasma', 'quantity', 1, 'unit', 'g'))))),
    jsonb_build_object('time', '12:00', 'name', 'Almoço', 'items', jsonb_build_array('Arroz — 150 g'), 'calories', 570, 'code', 'A1', 'dish', 'Frango, arroz e legumes')));
  perform pg_temp.su();
  select id into cafe2 from public.meals where nutrition_plan_id = pl2 and name = 'Café da manhã';
  select id into alm from public.meals where nutrition_plan_id = pl2 and name = 'Almoço';
  perform pg_temp.chk('E1 nutricionista salva: code e dish nas 2 refeições', (select count(*) from public.meals where nutrition_plan_id = pl2 and code in ('B1', 'A1') and dish is not null) = 2, null);
  perform pg_temp.chk('E2 options[0] guarda code e name além de items e calories', (select options->0 = jsonb_build_object('items', jsonb_build_array('Ovos — 2 un'), 'calories', 375, 'code', 'B2', 'name', 'Ovos + pão + fruta') from public.meals where id = cafe2), (select options::text from public.meals where id = cafe2));
  perform pg_temp.chk('E3 itens de TODAS as opções: opção 1 (2 linhas) e opção 2 (1 linha); opção 9 inexistente é ignorada', (select count(*) from public.meal_option_items where meal_id = cafe2 and option_index = 1) = 2 and (select count(*) from public.meal_option_items where meal_id = cafe2 and option_index = 2) = 1
     and (select count(*) from public.meal_option_items where meal_id = cafe2) = 3, null);
  perform pg_temp.chk('E4 valores por 100 g e gramas por unidade gravados', (select kcal_100g = 98.25 and quantity = 100 and unit = 'g' and source = 'calculadora: Banana' and position = 1 from public.meal_option_items where meal_id = cafe2 and name = 'Banana')
     and (select grams_per_unit = 50 and quantity = 2 and unit = 'un' from public.meal_option_items where meal_id = cafe2 and name = 'Ovos'), null);
  perform pg_temp.chk('E5 a meta do plano anterior foi herdada (1800)', (select target_kcal = 1800 from public.nutrition_plans where id = pl2), null);
  perform pg_temp.chk('E6 o simulador (#2055) lê os itens novos: opção 1 do café = 98,25 + 120 = 218,3 kcal',
    (select ((o->>'kcal')::numeric = 218.3) from jsonb_array_elements(private.simulate_day(e1, '{}'::jsonb, 0)->'meals'->0->'options') o where (o->>'index')::int = 1), private.simulate_day(e1, '{}'::jsonb, 0)#>>'{meals,0,options,0}');
  -- editor antigo: não conhece code/dish/option_items → herda do plano anterior (mesma refeição por nome+ordem) e mantém os itens
  perform pg_temp.as_user(a4);
  pl := public.save_nutrition_plan(e1, 'Plano editado', jsonb_build_array(
    jsonb_build_object('time', '07:30', 'name', 'Café da manhã', 'items', jsonb_build_array('Banana — 100 g', 'Whey — 30 g'), 'calories', 453,
      'options', jsonb_build_array(jsonb_build_object('items', jsonb_build_array('Ovos — 2 un'), 'calories', 375))),
    jsonb_build_object('time', '12:00', 'name', 'Almoço', 'items', jsonb_build_array('Arroz — 150 g'), 'calories', 570)));
  perform pg_temp.su();
  select id into cafe from public.meals where nutrition_plan_id = pl and name = 'Café da manhã';
  perform pg_temp.chk('E7 editor sem code/dish: o plano editado mantém B1/A1 e o nome da opção', (select code = 'B1' and dish = 'Vitamina banana + whey' and options->0->>'code' = 'B2' and options->0->>'name' = 'Ovos + pão + fruta' from public.meals where id = cafe), (select options::text from public.meals where id = cafe));
  perform pg_temp.chk('E8 e os itens com valores por 100 g seguem (3 linhas no café), sem duplicar', (select count(*) from public.meal_option_items where meal_id = cafe) = 3, null);
  perform pg_temp.expect('E10 recepção não salva plano', '42501', format('select pg_temp.as_q(%L, %L)', a3, format('select public.save_nutrition_plan(%L, ''x'', ''[]''::jsonb)::text', e1)));
  perform pg_temp.expect('E11 título vazio', '22023', format('select pg_temp.as_q(%L, %L)', a4, format('select public.save_nutrition_plan(%L, '' '', ''[]''::jsonb)::text', e1)));

  -- ═════════ F. Diário: porção, Pulei, código/prato e origem
  select id into alm from public.meals where nutrition_plan_id = pl and name = 'Almoço';
  insert into public.meal_logs (patient_id, meal_id, consumed_on, portion) values (e1, cafe, d, 0.5), (e1, alm, d, 0);
  perform pg_temp.as_user(e1); r := public.my_food_diary(d, d); perform pg_temp.su();
  perform pg_temp.chk('F1 café com valores: 218,25 kcal × ½ = 109,1; almoço "Pulei" = 0; total do plano 109,1', (r#>>'{days,0,plan,kcal}')::numeric = 109.1, r#>>'{days,0,plan}');
  perform pg_temp.chk('F2 meals_done = 1 (só o que foi comido) e meals_skipped = 1', (r#>>'{days,0,plan,meals_done}')::int = 1 and (r#>>'{days,0,plan,meals_skipped}')::int = 1, r#>>'{days,0,plan}');
  perform pg_temp.chk('F3 cada refeição do plano traz portion, code, dish e origem plano', (select bool_and(m->>'source' = 'plano') and count(*) filter (where m->>'code' = 'B1' and (m->>'portion')::numeric = 0.5 and m->>'dish' = 'Vitamina banana + whey') = 1
      and count(*) filter (where m->>'code' = 'A1' and (m->>'portion')::numeric = 0 and (m->>'kcal')::numeric = 0) = 1 from jsonb_array_elements(r#>'{days,0,plan,meals}') m), r#>>'{days,0,plan,meals}');
  perform pg_temp.chk('F4 "Pulei" não conta como refeição incompleta (sem valores no almoço)', (r#>>'{days,0,plan,incomplete_meals}')::int = 0, r#>>'{days,0,plan}');
  -- porção 1,5 e opção 2 com nome
  delete from public.meal_logs where patient_id = e1;
  insert into public.meal_logs (patient_id, meal_id, consumed_on, portion, option_index) values (e1, cafe, d, 1.5, 2);
  perform pg_temp.as_user(e1); r := public.my_food_diary(d, d); perform pg_temp.su();
  perform pg_temp.chk('F5 opção 2 (itens com valores: 2 ovos = 145,7 kcal; valem mais que a declarada) × 1,5 = 218,6; code B2 e nome da opção', (r#>>'{days,0,plan,kcal}')::numeric = 218.6 and r#>>'{days,0,plan,meals,0,code}' = 'B2' and r#>>'{days,0,plan,meals,0,dish}' = 'Ovos + pão + fruta', r#>>'{days,0,plan}');
  insert into public.food_entries (patient_id, eaten_on, note, source, kcal, kcal_min, kcal_max, confirmed_by_patient) values (e1, d, 'foto', 'foto', 500, 440, 560, true), (e1, d, 'rascunho', 'texto', 300, null, null, false);
  perform pg_temp.as_user(e1); r := public.my_food_diary(d, d); perform pg_temp.su();
  perform pg_temp.chk('F6 registro livre: origem e faixa voltam; o não confirmado aparece na lista mas não soma', (r#>>'{days,0,free,kcal}')::numeric = 500 and (r#>>'{days,0,free,count}')::int = 1 and jsonb_array_length(r#>'{days,0,entries}') = 2
      and (select count(*) from jsonb_array_elements(r#>'{days,0,entries}') e where e->>'source' in ('foto', 'texto')) = 2 and (select count(*) from jsonb_array_elements(r#>'{days,0,entries}') e where (e->>'kcal_min')::numeric = 440) = 1, r#>>'{days,0,entries}');
  perform pg_temp.chk('F7 total do dia = plano 218,6 + livre 500', (r#>>'{days,0,total,kcal}')::numeric = 718.6, r#>>'{days,0,total}');

  -- ═════════ G. Retenção de 90 dias
  perform pg_temp.su();
  insert into storage.objects (bucket_id, name, created_at) values ('food-photos', e1 || '/velha.jpg', now() - interval '91 days'), ('food-photos', e1 || '/nova.jpg', now() - interval '2 days'), ('clinical-audio', e1 || '/audio.webm', now() - interval '200 days');
  perform pg_temp.chk('G1 só a foto com mais de 90 dias do bucket food-photos aparece na lista de purga', (select count(*) from public.food_photos_expired(90, 500)) = 1 and (select name from public.food_photos_expired(90, 500)) = e1 || '/velha.jpg', null);
  perform pg_temp.chk('G2 a lista é só do servidor (paciente e equipe não chamam)', not has_function_privilege('authenticated', 'public.food_photos_expired(int, int)', 'execute') and has_function_privilege('service_role', 'public.food_photos_expired(int, int)', 'execute'), null);
  update public.meal_logs_trash set deleted_at = now() - interval '91 days';
  insert into public.food_entries_trash (id, patient_id, eaten_on, deleted_at) values (gen_random_uuid(), e1, d, now() - interval '120 days'), (gen_random_uuid(), e1, d, now());
  r := private.c3429_food_retention();
  perform pg_temp.chk('G3 retenção apaga cache, lixeira de marcas e de registros com mais de 90 dias, e só eles', (r->>'cache')::int = 1 and (r->>'meal_logs_trash')::int = 3 and (r->>'food_entries_trash')::int = 1
    and (select count(*) from public.food_estimate_cache) = 1 and (select count(*) from public.food_entries_trash) >= 2, r::text);
  perform pg_temp.chk('G4 as funções de retenção e de chamada da purga só rodam pelo cron (postgres)', not has_function_privilege('authenticated', 'private.c3429_food_retention()', 'execute') and not has_function_privilege('service_role', 'private.invoke_food_photo_purge()', 'execute'), null);
  perform pg_temp.chk('G5 migração registrada no log', (select count(*) from public.schema_migration_log where version = '20261219170000') = 1, null);

  -- ═════════ H. Reimportar por cima
  -- reimportar por cima de um plano que já tem itens: os itens novos valem no lugar dos antigos (nada duplica)
  perform pg_temp.as_user(a4);
  pl := public.save_nutrition_plan(e1, 'Plano reimportado', jsonb_build_array(
    jsonb_build_object('time', null, 'name', 'Café da manhã', 'items', jsonb_build_array('Aveia — 40 g'), 'calories', 158, 'code', 'B9', 'dish', 'Aveia pura',
      'option_items', jsonb_build_array(jsonb_build_object('option_index', 1, 'items', jsonb_build_array(jsonb_build_object('name', 'Aveia', 'quantity', 40, 'unit', 'g', 'kcal_100g', 393.82, 'protein_100g', 13.92, 'carb_100g', 66.64, 'fat_100g', 8.5))))),
    jsonb_build_object('time', '12:00', 'name', 'Almoço', 'items', jsonb_build_array('Arroz — 150 g'), 'calories', 570)));
  perform pg_temp.su();
  perform pg_temp.chk('H1 reimportar com itens novos substitui (café: só 1 linha, Aveia); o almoço sem itens novos herda os antigos (0 aqui)', (select count(*) from public.meal_option_items where meal_id = (select id from public.meals where nutrition_plan_id = pl and name = 'Café da manhã')) = 1
     and (select name from public.meal_option_items where meal_id = (select id from public.meals where nutrition_plan_id = pl and name = 'Café da manhã')) = 'Aveia'
     and (select code = 'B9' from public.meals where nutrition_plan_id = pl and name = 'Café da manhã'), null);
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
