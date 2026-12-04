-- Prova SQL da Entrega 4 do cartão 2055 (Quadro #2055): simulador nutricional — total só da opção escolhida, margem de preparo, alimento sem macro/quantidade/conversão fora do total (nunca zero), conversão de unidade,
-- uma opção por refeição, itens opcionais, a simulação não muda o plano, meta e valores sobrevivem a editar o plano, isolamento entre clínicas e Recepção/Financeiro/educador sem acesso. Postgres LOCAL descartável.
-- Uso: scripts/c2055-e4-sql-proof.sh. Fixture: c2055_e1_stub.sql (clínica A: a1 admin, a2 educador físico, a3 Recepção, a4 nutricionista, a5 Financeiro; e1 Mariana, e2 Camila; clínica B: b1, e3 Beto).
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

create function pg_temp.sim(p_prof uuid, p_pat uuid, p_sel jsonb default '{}', p_margin numeric default null) returns jsonb language plpgsql as $$
declare r jsonb; begin perform pg_temp.as_user(p_prof); r := public.patient_nutrition_simulation(p_pat, p_sel, p_margin); perform pg_temp.su(); return r; end $$;
create function pg_temp.mine(p_prof uuid, p_sel jsonb default '{}') returns jsonb language plpgsql as $$
declare r jsonb; begin perform pg_temp.as_user(p_prof); r := public.my_nutrition_simulation(p_sel); perform pg_temp.su(); return r; end $$;
grant execute on function pg_temp.sim(uuid, uuid, jsonb, numeric), pg_temp.mine(uuid, jsonb) to public;

do $t$ declare
  a1 uuid := '00000000-0000-0000-0000-0000000000a1'; a2 uuid := '00000000-0000-0000-0000-0000000000a2'; a3 uuid := '00000000-0000-0000-0000-0000000000a3';
  a4 uuid := '00000000-0000-0000-0000-0000000000a4'; a5 uuid := '00000000-0000-0000-0000-0000000000a5'; b1 uuid := '00000000-0000-0000-0000-0000000000b1';
  e1 uuid := '00000000-0000-0000-0000-0000000000e1'; e2 uuid := '00000000-0000-0000-0000-0000000000e2'; e3 uuid := '00000000-0000-0000-0000-0000000000e3';
  f3 uuid := '00000000-0000-0000-0000-0000000000f3';
  pl uuid; cafe uuid; alm uuid; fruta uuid; plb uuid; mb uuid; plc uuid; mc uuid; mel uuid;
  r jsonb; r2 jsonb; n1 int; n2 int; ms numeric; t0 timestamptz; k jsonb;
begin
  -- Plano da Mariana (e1), com a RPC REAL de salvar plano (a4 nutricionista): Café (opção 1 + 1 alternativa), Almoço (opção 1 + 1 alternativa só em texto), Fruta.
  insert into public.professional_disciplines values ('00000000-0000-0000-0000-0000000000f3', 'nutricionista');   -- Recepção com disciplina: só a regra "equipe clínica" a barra
  perform pg_temp.as_user(a4);
  pl := public.save_nutrition_plan(e1, 'Plano da Mariana', jsonb_build_array(
    jsonb_build_object('time', '07:00', 'name', 'Café da manhã', 'items', jsonb_build_array('2 pães franceses', '1,5 ovo', 'Café'), 'calories', 450,
      'options', jsonb_build_array(jsonb_build_object('items', jsonb_build_array('Iogurte com aveia'), 'calories', 300))),
    jsonb_build_object('time', '12:00', 'name', 'Almoço', 'items', jsonb_build_array('Arroz', 'Frango'), 'calories', 600,
      'options', jsonb_build_array(jsonb_build_object('items', jsonb_build_array('Macarrão com carne'), 'calories', 900))),
    jsonb_build_object('time', '15:00', 'name', 'Fruta', 'items', jsonb_build_array('1 banana'), 'calories', 90, 'options', '[]'::jsonb)));
  perform pg_temp.su();
  select id into cafe from public.meals where nutrition_plan_id = pl and name = 'Café da manhã';
  select id into alm from public.meals where nutrition_plan_id = pl and name = 'Almoço';
  select id into fruta from public.meals where nutrition_plan_id = pl and name = 'Fruta';
  -- Itens (RPC real de gravar valores, como a4). Café opção 1: pão (2 un x 50 g = 100 g), ovo (1,5 un decimal x 50 g = 75 g), café SEM quantidade.
  perform pg_temp.as_user(a4);
  perform public.save_meal_option_items(cafe, 1, jsonb_build_array(
    jsonb_build_object('name', 'Pão francês', 'quantity', 2, 'unit', 'unidade', 'grams_per_unit', 50, 'kcal_100g', 300, 'protein_100g', 8, 'carb_100g', 58, 'fat_100g', 3, 'source', 'rótulo'),
    jsonb_build_object('name', 'Ovo', 'quantity', 1.5, 'unit', 'unidade', 'grams_per_unit', 50, 'kcal_100g', 150, 'protein_100g', 12, 'carb_100g', 0, 'fat_100g', 10, 'source', 'rótulo'),
    jsonb_build_object('name', 'Café', 'unit', 'xícara', 'kcal_100g', 2, 'protein_100g', 0.1, 'carb_100g', 0, 'fat_100g', 0),
    jsonb_build_object('name', 'Mel', 'quantity', 10, 'unit', 'g', 'kcal_100g', 300, 'protein_100g', 0, 'carb_100g', 80, 'fat_100g', 0, 'optional', true)));
  perform public.save_meal_option_items(cafe, 2, jsonb_build_array(jsonb_build_object('name', 'Iogurte', 'quantity', 200, 'unit', 'g', 'kcal_100g', 60, 'protein_100g', 4, 'carb_100g', 6, 'fat_100g', 2)));
  perform public.save_meal_option_items(alm, 1, jsonb_build_array(
    jsonb_build_object('name', 'Arroz', 'quantity', 150, 'unit', 'g', 'kcal_100g', 128, 'protein_100g', 2, 'carb_100g', 25, 'fat_100g', 1),
    jsonb_build_object('name', 'Frango', 'quantity', 0.1, 'unit', 'kg', 'kcal_100g', 160, 'protein_100g', 32, 'carb_100g', 0, 'fat_100g', 3),
    jsonb_build_object('name', 'Molho caseiro', 'quantity', 100, 'unit', 'g'),                                          -- sem macros
    jsonb_build_object('name', 'Suco', 'quantity', 200, 'unit', 'ml', 'kcal_100g', 40, 'protein_100g', 0, 'carb_100g', 10, 'fat_100g', 0))); -- ml sem conversão
  perform public.save_meal_option_items(fruta, 1, jsonb_build_array(jsonb_build_object('name', 'Banana', 'quantity', 1, 'unit', 'unidade', 'grams_per_unit', 100, 'kcal_100g', 90, 'protein_100g', 1, 'carb_100g', 23, 'fat_100g', 0.3)));
  perform public.set_nutrition_targets(e1, 1000, 60, 150, 40, null);
  perform pg_temp.su();

  -- ═════════ A. Total e fonte de cada número. Padrão: opção 1 de cada refeição; Café = 300 + 112,5 (ovo decimal) + (café sem quantidade fora) = 412,5; Almoço = 192 + 160 (0,1 kg) = 352 (molho e suco fora); Fruta 90.
  r := pg_temp.sim(a4, e1);
  perform pg_temp.chk('A1 total do dia estimado soma só as opções 1: 854,5 kcal', (r#>>'{total,kcal}')::numeric = 854.5, r#>>'{total,kcal}');
  perform pg_temp.chk('A2 proteína, carboidrato e gordura somados: 53 / 118,5 / 15,3', (r#>>'{total,protein_g}')::numeric = 53 and (r#>>'{total,carb_g}')::numeric = 118.5 and (r#>>'{total,fat_g}')::numeric = 15.3, r#>>'{total}');
  perform pg_temp.chk('A3 quantidade decimal: 1,5 ovo x 50 g = 75 g = 112,5 kcal', (select (i->>'kcal')::numeric = 112.5 and (i->>'grams')::numeric = 75 from jsonb_array_elements(r#>'{meals,0,options,0,items}') i where i->>'name' = 'Ovo'), null);
  perform pg_temp.chk('A4 conversão: 0,1 kg de frango = 100 g (160 kcal)', (select (i->>'grams')::numeric = 100 and (i->>'kcal')::numeric = 160 from jsonb_array_elements(r#>'{meals,1,options,0,items}') i where i->>'name' = 'Frango'), null);
  perform pg_temp.chk('A5 vem marcado como estimado (aviso no retorno) e o plano mostra título e meta', r->>'notice' ilike 'Valores estimados%' and (r#>>'{target,kcal}')::numeric = 1000, r->>'notice');

  -- ═════════ B. Alimento sem informação fica fora e não vira zero
  perform pg_temp.chk('B1 café sem quantidade: fora do total, motivo sem_quantidade', (select not (i->>'counted')::boolean and i->>'reason' = 'sem_quantidade' and i->'kcal' = 'null'::jsonb from jsonb_array_elements(r#>'{meals,0,options,0,items}') i where i->>'name' = 'Café'), null);
  perform pg_temp.chk('B2 molho sem macros: fora do total, motivo sem_macros', (select not (i->>'counted')::boolean and i->>'reason' = 'sem_macros' and i->'kcal' = 'null'::jsonb from jsonb_array_elements(r#>'{meals,1,options,0,items}') i where i->>'name' = 'Molho caseiro'), null);
  perform pg_temp.chk('B3 200 ml sem conversão para gramas: fora, motivo sem_conversao', (select i->>'reason' = 'sem_conversao' from jsonb_array_elements(r#>'{meals,1,options,0,items}') i where i->>'name' = 'Suco'), null);
  perform pg_temp.chk('B4 o total avisa que há itens fora (3) e que não está completo, com as refeições citadas', (r#>>'{total,missing_items}')::int = 3 and not (r#>>'{total,complete}')::boolean and r#>'{total,incomplete_meals}' @> '["Café da manhã","Almoço"]'::jsonb and not r#>'{total,incomplete_meals}' @> '["Fruta"]'::jsonb, r#>>'{total}');
  perform pg_temp.chk('B5 o kcal escrito no plano (450 e 600) NÃO entra no total: aparece só como informado', (r#>>'{meals,0,options,0,declared_kcal}')::numeric = 450 and (r#>>'{total,kcal}')::numeric <> 450 + 600 + 90, null);
  perform pg_temp.chk('B6 opção só em texto (sem valores): nenhum item contado, kcal nulo e não zero; kcal informado à parte', (r#>>'{meals,1,options,1,counted_items}')::int = 0 and r#>'{meals,1,options,1,kcal}' = 'null'::jsonb and (r#>>'{meals,1,options,1,declared_kcal}')::numeric = 900 and r#>'{meals,1,options,1,text_items}' = '["Macarrão com carne"]'::jsonb, r#>>'{meals,1,options,1}');

  -- ═════════ C. Uma opção por refeição
  r := pg_temp.sim(a4, e1, jsonb_build_object('options', jsonb_build_object(cafe::text, 2)));
  perform pg_temp.chk('C1 escolher a opção 2 do café exclui a 1: 120 + 352 + 90 = 562', (r#>>'{total,kcal}')::numeric = 562 and (r#>>'{total,protein_g}')::numeric = 44, r#>>'{total,kcal}');
  perform pg_temp.chk('C2 a opção escolhida volta em selected e o total ignora a outra (nunca as duas)', (r#>>'{meals,0,selected}')::int = 2 and (r#>>'{total,kcal}')::numeric <> 562 + 300, null);
  r := pg_temp.sim(a4, e1, jsonb_build_object('options', jsonb_build_object(alm::text, 2)));
  perform pg_temp.chk('C3 almoço opção 2 sem valores: total = café 412,5 + fruta 90 = 502,5 e almoço aparece como incompleto', (r#>>'{total,kcal}')::numeric = 502.5 and r#>'{total,incomplete_meals}' @> '["Almoço"]'::jsonb, r#>>'{total}');
  r := pg_temp.sim(a4, e1, jsonb_build_object('options', jsonb_build_object(fruta::text, 0)));
  perform pg_temp.chk('C4 fruta pode ficar de fora (0): 764,5 kcal e a fruta some dos incompletos/total', (r#>>'{total,kcal}')::numeric = 764.5 and (r#>>'{meals,2,selected}')::int = 0, r#>>'{total,kcal}');
  perform pg_temp.expect('C5 refeição principal não pode ficar de fora (0)', '22023/OPTION_INVALID', format('select pg_temp.sim(%L, %L, %L)', a4, e1, jsonb_build_object('options', jsonb_build_object(cafe::text, 0))::text));
  perform pg_temp.expect('C6 opção que não existe (3 no café) é recusada', '22023/OPTION_INVALID', format('select pg_temp.sim(%L, %L, %L)', a4, e1, jsonb_build_object('options', jsonb_build_object(cafe::text, 3))::text));
  perform pg_temp.expect('C7 formato inválido da seleção é recusado', '22023/SELECTION_INVALID', format('select pg_temp.sim(%L, %L, %L)', a4, e1, '{"options":{"abc":1}}'));
  perform pg_temp.expect('C8 opção 7 ou negativa é recusada', '22023/SELECTION_INVALID', format('select pg_temp.sim(%L, %L, %L)', a4, e1, jsonb_build_object('options', jsonb_build_object(cafe::text, 10))::text));

  -- ═════════ D. Item opcional só entra quando escolhido
  select i.id into mel from public.meal_option_items i where i.meal_id = cafe and i.name = 'Mel';
  r := pg_temp.sim(a4, e1, jsonb_build_object('optional', jsonb_build_array(mel)));
  perform pg_temp.chk('D1 o mel opcional (10 g = 30 kcal) entra quando marcado: 884,5 (e 854,5 quando não)', (r#>>'{total,kcal}')::numeric = 884.5, r#>>'{total,kcal}');
  perform pg_temp.chk('D2 sem marcar o mel não soma e não conta como faltando', (pg_temp.sim(a4, e1)#>>'{total,kcal}')::numeric = 854.5, null);

  -- ═════════ E. Margem de preparo (separada do total) e meta
  r := pg_temp.sim(a4, e1);
  perform pg_temp.chk('E1 margem padrão de 100 kcal (exemplo da especificação) vem à parte: 854,5 → 954,5, fonte padrao', (r#>>'{total,kcal_with_margin}')::numeric = 954.5 and (r#>>'{margin,kcal}')::numeric = 100 and r#>>'{margin,source}' = 'padrao', r#>>'{margin}');
  perform pg_temp.chk('E2 meta 1000: faixa 854,5 a 954,5 fica abaixo da meta (status abaixo, diferença -145,5 a -45,5)', r#>>'{vs_target,status}' = 'abaixo' and (r#>>'{vs_target,kcal_diff_min}')::numeric = -145.5 and (r#>>'{vs_target,kcal_diff_max}')::numeric = -45.5, r#>>'{vs_target}');
  perform pg_temp.chk('E3 diferença de proteína (53 - 60 = -7), carboidrato e gordura', (r#>>'{vs_target,protein_g_diff}')::numeric = -7 and (r#>>'{vs_target,carb_g_diff}')::numeric = -31.5 and (r#>>'{vs_target,fat_g_diff}')::numeric = -24.7, r#>>'{vs_target}');
  r := pg_temp.sim(a4, e1, '{}', 200);
  perform pg_temp.chk('E4 margem 200 informada na simulação: 1054,5; a meta 1000 cai na faixa (dentro); fonte simulacao', (r#>>'{total,kcal_with_margin}')::numeric = 1054.5 and r#>>'{vs_target,status}' = 'dentro' and r#>>'{margin,source}' = 'simulacao', r#>>'{vs_target}');
  perform pg_temp.chk('E5 a margem não altera o total estimado (continua 854,5)', (r#>>'{total,kcal}')::numeric = 854.5, null);
  perform pg_temp.as_user(a4); perform public.set_nutrition_targets(e1, 800, 60, 150, 40, 50); perform pg_temp.su();
  r := pg_temp.sim(a4, e1);
  perform pg_temp.chk('E6 margem do plano (50) vale quando a simulação não informa (fonte plano); 854,5 está acima da meta 800 (status acima)', (r#>>'{margin,kcal}')::numeric = 50 and r#>>'{margin,source}' = 'plano' and r#>>'{vs_target,status}' = 'acima', r#>>'{margin}');
  perform pg_temp.expect('E7 margem fora do limite (-1, 1001) é recusada', '22023/MARGIN_INVALID', format('select pg_temp.sim(%L, %L, %L::jsonb, -1)', a4, e1, '{}'));
  perform pg_temp.as_user(a4); perform public.set_nutrition_targets(e1, null, null, null, null, null); perform pg_temp.su();
  r := pg_temp.sim(a4, e1);
  perform pg_temp.chk('E8 sem meta no plano: status sem_meta e sem diferença, o total continua', r#>>'{vs_target,status}' = 'sem_meta' and r#>'{vs_target,kcal_diff_min}' = 'null'::jsonb and (r#>>'{total,kcal}')::numeric = 854.5, r#>>'{vs_target}');
  perform pg_temp.as_user(a4); perform public.set_nutrition_targets(e1, 1000, 60, 150, 40, null); perform pg_temp.su();

  -- ═════════ F. A simulação não muda o plano nem os valores
  perform pg_temp.su();
  select count(*) into n1 from public.meal_option_items;
  perform pg_temp.sim(a4, e1, jsonb_build_object('options', jsonb_build_object(cafe::text, 2)), 300); perform pg_temp.mine(e1, '{}');
  select count(*) into n2 from public.meal_option_items;
  perform pg_temp.chk('F1 simular não grava nem apaga nada (itens, meta, plano e refeições iguais)', n1 = n2 and (select target_kcal from public.nutrition_plans where id = pl) = 1000 and (select prep_margin_kcal from public.nutrition_plans where id = pl) is null
    and (select count(*) from public.meals where nutrition_plan_id = pl) = 3 and (select calories from public.meals where id = cafe) = 450, null);

  -- ═════════ G. Paciente: só o próprio; mesma conta que a equipe
  r := pg_temp.mine(e1);
  perform pg_temp.chk('G1 Mariana abre a própria simulação e o total é o mesmo da equipe (854,5)', (r#>>'{total,kcal}')::numeric = 854.5 and (r#>>'{target,kcal}')::numeric = 1000, r#>>'{total,kcal}');
  perform pg_temp.chk('G2 Camila (sem plano) recebe has_plan=false, nunca o plano da Mariana', pg_temp.mine(e2)->>'has_plan' = 'false', pg_temp.mine(e2)::text);
  perform pg_temp.expect('G3 paciente não usa a leitura da equipe nem para si', '42501/NOT_ALLOWED', format('select pg_temp.sim(%L, %L)', e1, e1));
  perform pg_temp.expect('G4 profissional não usa a rota do paciente', '42501/NOT_PATIENT', format('select pg_temp.mine(%L)', a4));
  perform pg_temp.expect('G5 Mariana não escolhe refeição de outro plano', '22023/OPTION_INVALID', format('select pg_temp.mine(%L, %L)', e1, jsonb_build_object('options', jsonb_build_object(gen_random_uuid()::text, 1))::text));

  -- ═════════ H. Isolamento entre clínicas e perfis sem acesso clínico
  perform pg_temp.expect('H1 Recepção (mesmo com disciplina) não abre a simulação', '42501/NOT_ALLOWED', format('select pg_temp.sim(%L, %L)', a3, e1));
  perform pg_temp.expect('H2 Financeiro não abre a simulação', '42501/NOT_ALLOWED', format('select pg_temp.sim(%L, %L)', a5, e1));
  perform pg_temp.expect('H3 admin de outra clínica (B) não abre paciente da clínica A', '42501/NOT_ALLOWED', format('select pg_temp.sim(%L, %L)', b1, e1));
  perform pg_temp.expect('H4 nutricionista da clínica A não abre paciente da clínica B (Beto)', '42501/NOT_ALLOWED', format('select pg_temp.sim(%L, %L)', a4, e3));
  perform pg_temp.expect('H4b admin da clínica suspensa não abre paciente dela (clínica fora de operação)', '42501/NOT_ALLOWED', format('select pg_temp.sim(%L, %L)', b1, '00000000-0000-0000-0000-0000000000e4'));
  perform pg_temp.expect('H5 educador físico da clínica A abre (equipe clínica): leitura permitida', null, format('select pg_temp.sim(%L, %L)', a2, e1));
  perform pg_temp.expect('H6 Recepção não grava valores nutricionais', '42501/NOT_ALLOWED', format('select pg_temp.as_user(%L); select public.save_meal_option_items(%L, 1, %L::jsonb)', a3, cafe, '[]'));
  perform pg_temp.su();
  perform pg_temp.expect('H7 educador físico (sem disciplina de nutrição) não grava valores', '42501/NOT_ALLOWED', format('select pg_temp.as_user(%L); select public.save_meal_option_items(%L, 1, %L::jsonb)', a2, cafe, '[]'));
  perform pg_temp.su();
  perform pg_temp.expect('H8 admin da clínica B não grava valores em refeição da clínica A', '42501/NOT_ALLOWED', format('select pg_temp.as_user(%L); select public.save_meal_option_items(%L, 1, %L::jsonb)', b1, cafe, '[]'));
  perform pg_temp.su();
  perform pg_temp.expect('H9 Recepção não define meta', '42501/NOT_ALLOWED', format('select pg_temp.as_user(%L); select public.set_nutrition_targets(%L, 1, 1, 1, 1, 1)', a3, e1));
  perform pg_temp.su();
  perform pg_temp.expect('H10 educador físico não define meta', '42501/NOT_ALLOWED', format('select pg_temp.as_user(%L); select public.set_nutrition_targets(%L, 1, 1, 1, 1, 1)', a2, e1));
  perform pg_temp.su();
  perform pg_temp.expect('H11 gravar opção que não existe é recusado', '22023/OPTION_INVALID', format('select pg_temp.as_user(%L); select public.save_meal_option_items(%L, 4, %L::jsonb)', a4, cafe, '[]'));
  perform pg_temp.su();
  perform pg_temp.expect('H12 macro absurdo (proteína 150 g por 100 g) é recusado pelo banco', '23514', format('select pg_temp.as_user(%L); select public.save_meal_option_items(%L, 1, %L::jsonb)', a4, cafe, '[{"name":"X","protein_100g":150}]'));
  perform pg_temp.su();
  perform pg_temp.chk('H13 a leitura direta da tabela respeita a clínica: Mariana vê 10 itens, Camila 0, Recepção 0, Beto 0, a4 vê todos',
    (select count(*) from public.meal_option_items) = 10
    and pg_temp.as_q(e1, 'select count(*) from public.meal_option_items') = '10' and pg_temp.as_q(e2, 'select count(*) from public.meal_option_items') = '0'
    and pg_temp.as_q(a3, 'select count(*) from public.meal_option_items') = '0' and pg_temp.as_q(e3, 'select count(*) from public.meal_option_items') = '0' and pg_temp.as_q(a4, 'select count(*) from public.meal_option_items') = '10', null);
  perform pg_temp.expect('H14 ninguém grava direto na tabela (sem privilégio de escrita)', '42501', format('select pg_temp.as_user(%L); insert into public.meal_option_items (meal_id, option_index, name) values (%L, 1, %L)', a4, cafe, 'x'));
  perform pg_temp.su();
  perform pg_temp.chk('H15 as funções do cálculo e da gravação rodam com search_path vazio e a interna não é chamável pelo usuário',
    (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.proname in ('simulate_day', 'my_nutrition_simulation', 'patient_nutrition_simulation', 'save_meal_option_items', 'set_nutrition_targets')
       and p.prosecdef and coalesce(p.proconfig, '{}') @> array['search_path=""']) = 5
    and not has_function_privilege('authenticated', 'private.simulate_day(uuid, jsonb, numeric)', 'execute') and not has_function_privilege('anon', 'public.my_nutrition_simulation(jsonb)', 'execute'), null);

  -- ═════════ I. Editar o plano mantém meta e valores (mesma refeição pelo nome e opção); refeição renomeada perde os valores
  perform pg_temp.as_user(a4);
  pl := public.save_nutrition_plan(e1, 'Plano da Mariana v2', jsonb_build_array(
    jsonb_build_object('time', '07:00', 'name', 'Café da manhã', 'items', jsonb_build_array('2 pães franceses', '1,5 ovo', 'Café'), 'calories', 450,
      'options', jsonb_build_array(jsonb_build_object('items', jsonb_build_array('Iogurte com aveia'), 'calories', 300))),
    jsonb_build_object('time', '12:00', 'name', 'Almoço principal', 'items', jsonb_build_array('Arroz', 'Frango'), 'calories', 600, 'options', '[]'::jsonb),
    jsonb_build_object('time', '15:00', 'name', 'Fruta', 'items', jsonb_build_array('1 banana'), 'calories', 90, 'options', '[]'::jsonb)));
  perform pg_temp.su();
  r := pg_temp.sim(a4, e1);
  perform pg_temp.chk('I1 depois de editar o plano a meta 1000 continua', (r#>>'{target,kcal}')::numeric = 1000 and r->>'title' = 'Plano da Mariana v2', r#>>'{target}');
  perform pg_temp.chk('I2 café e fruta mantêm os valores (412,5 + 90); o almoço renomeado perde os valores e aparece incompleto',
    (r#>>'{total,kcal}')::numeric = 502.5 and r#>'{total,incomplete_meals}' @> '["Almoço principal"]'::jsonb, r#>>'{total}');
  perform pg_temp.chk('I3 a opção 2 do café (iogurte) também foi mantida', (select count(*) from public.meal_option_items i join public.meals m on m.id = i.meal_id where m.nutrition_plan_id = pl and i.option_index = 2) = 1, null);
  select m.id into cafe from public.meals m where m.nutrition_plan_id = pl and m.name = 'Café da manhã';
  r := pg_temp.sim(a4, e1, jsonb_build_object('options', jsonb_build_object(cafe::text, 2)));
  perform pg_temp.chk('I4 e escolher a opção 2 depois da edição soma 120 + 90 = 210', (r#>>'{total,kcal}')::numeric = 210, r#>>'{total,kcal}');

  -- ═════════ J. Plano sem nenhum valor nutricional: nada vira zero
  perform pg_temp.su();
  insert into public.nutrition_plans (id, patient_id, title) values (gen_random_uuid(), e2, 'Plano da Camila') returning id into plc;
  insert into public.meals (nutrition_plan_id, name, items, calories, order_index, options) values (plc, 'Café', '{"Pão"}', 200, 1, '[]') returning id into mc;
  perform pg_temp.expect('J0 Mariana não escolhe refeição do plano de outra paciente (Camila)', '22023/OPTION_INVALID', format('select pg_temp.mine(%L, %L)', e1, jsonb_build_object('options', jsonb_build_object(mc::text, 1))::text));
  r := pg_temp.mine(e2);
  perform pg_temp.chk('J1 sem valores nutricionais: total nulo (não 0), completo=false, margem não vira total', r#>'{total,kcal}' = 'null'::jsonb and r#>'{total,kcal_with_margin}' = 'null'::jsonb and not (r#>>'{total,complete}')::boolean and r#>>'{vs_target,status}' = 'sem_meta', r#>>'{total}');

  -- ═════════ K. Desempenho: 12 refeições x 6 opções x 10 itens (720 itens), uma chamada
  insert into public.meals (nutrition_plan_id, name, items, calories, order_index, options)
    select pl, 'Refeição ' || g, '{"a"}', 100, 10 + g, (select jsonb_agg(jsonb_build_object('items', jsonb_build_array('x'), 'calories', 100)) from generate_series(1, 5)) from generate_series(1, 12) g;
  insert into public.meal_option_items (meal_id, option_index, position, name, quantity, unit, grams_per_unit, kcal_100g, protein_100g, carb_100g, fat_100g)
    select m.id, o, p, 'Item ' || p, 1.5, 'unidade', 40, 100, 5, 10, 2 from public.meals m, generate_series(1, 6) o, generate_series(1, 10) p where m.nutrition_plan_id = pl and m.name like 'Refeição %';
  t0 := clock_timestamp(); r := pg_temp.sim(a4, e1); ms := extract(epoch from clock_timestamp() - t0) * 1000;
  perform pg_temp.chk('K1 plano grande abre em uma chamada e bem abaixo de 1 s (' || round(ms) || ' ms)', ms < 1000 and (r#>>'{total,counted_items}')::int > 100 and jsonb_array_length(r->'meals') = 15, ms::text);
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
