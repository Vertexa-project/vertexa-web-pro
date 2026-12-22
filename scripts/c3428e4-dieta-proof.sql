-- Prova SQL do C07 (#3428 E4 dieta). begin/rollback, Postgres LOCAL descartável. Roda por scripts/c3428e4-dieta-sql-proof.sh.
begin;
create temp table tr (n serial, name text, ok boolean);
grant all on tr to authenticated; grant usage, select on sequence tr_n_seq to authenticated;
create function pg_temp.chk(p text, ok boolean) returns void language sql as $$ insert into tr(name, ok) values (p, coalesce(ok, false)) $$;
create function pg_temp.as_q(p_prof uuid, p_sql text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from public.profiles where id = p_prof), 'role', 'authenticated')::text, true);
  set local role authenticated; execute p_sql into r; reset role; return r;
end $$;
create function pg_temp.denied(p text, p_prof uuid, p_sql text) returns void language plpgsql as $$
begin
  perform pg_temp.as_q(p_prof, p_sql); perform pg_temp.chk(p, false);
exception when others then reset role; perform pg_temp.chk(p, sqlstate in ('42501', '22023'));
end $$;
grant execute on function pg_temp.chk(text, boolean), pg_temp.as_q(uuid, text) to public;

do $t$ declare
  a1 uuid := '00000000-0000-0000-0000-0000000000a4'; b1 uuid := '00000000-0000-0000-0000-0000000000b1';
  e1 uuid := '00000000-0000-0000-0000-0000000000e1'; cafe uuid; f uuid; t uuid; v uuid; r jsonb;
  item jsonb := '{"name":"Arroz","quantity":100,"unit":"g","kcal_100g":128,"protein_100g":2.5,"carb_100g":28,"fat_100g":0.2,"fiber_100g":1.6}';
  save text := 'select public.save_nutrition_plan(%L, %L, %L::jsonb)::text';
begin
  delete from public.nutrition_plans where patient_id = e1;
  perform pg_temp.as_q(a1, format(save, e1, 'P', jsonb_build_array(jsonb_build_object('name', 'Café', 'items', '["Arroz 100 g"]'::jsonb, 'calories', 128, 'notes', 'sem sal',
    'options', '[{"items":["Pão 1 fatia"],"calories":70}]'::jsonb, 'option_items', jsonb_build_array(jsonb_build_object('option_index', 1, 'items', jsonb_build_array(item)), jsonb_build_object('option_index', 2, 'items', jsonb_build_array(item)))))::text));
  select m.id into cafe from public.meals m join public.nutrition_plans p on p.id = m.nutrition_plan_id where p.patient_id = e1;
  perform pg_temp.chk('P1 fibra e observação gravadas', (select count(*) = 2 and min(fiber_100g) = 1.6 from public.meal_option_items where meal_id = cafe) and (select notes = 'sem sal' and kind = 'refeicao' from public.meals where id = cafe));
  insert into public.meal_logs (patient_id, meal_id, consumed_on) values (e1, cafe, date '2026-12-22');
  -- tela antiga: mesmo texto na opção 1, texto trocado na opção 2, sem itens
  perform pg_temp.as_q(a1, format(save, e1, 'P', jsonb_build_array(jsonb_build_object('id', cafe, 'name', 'Café', 'items', '["arroz 100 g "]'::jsonb, 'calories', 128,
    'options', '[{"items":["Banana 1 un"],"calories":90}]'::jsonb))::text));
  perform pg_temp.chk('R1 opção sem mudança mantém os valores', (select count(*) = 1 from public.meal_option_items where meal_id = cafe and option_index = 1));
  perform pg_temp.chk('R2 opção com alimento trocado perde os números velhos', not exists (select 1 from public.meal_option_items where meal_id = cafe and option_index = 2));
  perform pg_temp.chk('R3 marcação "Comi esta" continua', exists (select 1 from public.meal_logs where meal_id = cafe));
  perform pg_temp.chk('R4 sem a chave, observação fica', (select notes = 'sem sal' from public.meals where id = cafe));
  perform pg_temp.as_q(a1, format('select public.save_nutrition_plan(%L, %L, %L::jsonb, null, %L)::text', e1, 'P',
    jsonb_build_array(jsonb_build_object('id', cafe, 'name', 'Café', 'items', '["Arroz 100 g"]'::jsonb, 'calories', 128, 'notes', ''),
      jsonb_build_object('name', 'Complemento diário', 'items', '["Whey 30 g"]'::jsonb, 'calories', 120, 'kind', 'complemento'))::text, 'beba água'));
  perform pg_temp.chk('N1 observação do plano e complemento', (select notes = 'beba água' from public.nutrition_plans where patient_id = e1)
    and (select notes is null from public.meals where id = cafe) and (select count(*) = 1 from public.meals m join public.nutrition_plans p on p.id = m.nutrition_plan_id where p.patient_id = e1 and m.kind = 'complemento' and m.time is null));
  select id into v from public.nutrition_plan_versions where patient_id = e1 order by version desc limit 1;
  perform pg_temp.as_q(a1, format('select public.restore_nutrition_plan_version(%L)::text', v));
  perform pg_temp.chk('H1 restaurar volta a observação e os itens com fibra', (select notes = 'sem sal' from public.meals where id = cafe)
    and (select notes is null from public.nutrition_plans where patient_id = e1) and exists (select 1 from public.meal_option_items where meal_id = cafe and fiber_100g = 1.6));
  perform pg_temp.as_q(a1, format('select public.save_meal_option_items(%L, 1, %L::jsonb)::text', cafe, jsonb_build_array(item - 'fiber_100g')::text));
  perform pg_temp.chk('S1 editar pelo simulador não apaga a fibra', (select fiber_100g = 1.6 from public.meal_option_items where meal_id = cafe and option_index = 1));
  perform pg_temp.chk('F1 fibra da TACO oficial (arroz integral cozido = 2,75)', (select fiber_100 = 2.75 from public.food_catalog where taco_number = 1));
  perform pg_temp.chk('F2 sem valor na fonte fica nulo', (select count(*) > 0 from public.food_catalog where source = 'TACO' and fiber_100 is null));

  f := pg_temp.as_q(a1, format('select public.save_my_food(null, %L::jsonb)::text', '{"name":"Granola da casa","measure":"colher de sopa","measure_grams":"12.5","kcal":400,"protein":10,"carb":60,"fat":12,"fiber":""}'))::uuid;
  perform pg_temp.chk('A1 alimento próprio com medida caseira', (select household_default = '1 colher de sopa (12.5 g)' and grams_per_unit = 12.5 and fiber_100 is null and source = 'rotulo' from public.food_catalog where id = f));
  perform pg_temp.denied('A2 outra clínica não altera', b1, format('select public.remove_my_food(%L)::text', f));
  perform pg_temp.denied('A3 paciente não cadastra', e1, format('select public.save_my_food(null, %L::jsonb)::text', '{"name":"X","kcal":1,"protein":1,"carb":1,"fat":1}'));
  t := pg_temp.as_q(a1, format('select public.save_nutrition_template(%L, %L, %L::jsonb)::text', 'Base', 'Plano base', '[{"id":"zz","patient_id":"yy","name":"Café","items":["Banana"]}]'))::uuid;
  perform pg_temp.chk('M1 modelo sem id nem paciente', (select not (meals->0 ? 'id') and not (meals->0 ? 'patient_id') and meals->0->>'name' = 'Café' from public.nutrition_plan_templates where id = t));
  perform pg_temp.chk('M2 só o dono lê', pg_temp.as_q(b1, 'select count(*)::text from public.nutrition_plan_templates') = '0' and pg_temp.as_q(a1, 'select count(*)::text from public.nutrition_plan_templates') = '1');
  perform pg_temp.denied('M3 outra clínica não apaga', b1, format('select public.delete_nutrition_template(%L)::text', t));
  perform pg_temp.denied('M4 paciente não grava modelo', e1, 'select public.save_nutrition_template(''a'', ''a'', ''[{}]''::jsonb)::text');
  perform pg_temp.chk('G1 anon sem execução', not exists (select 1 from pg_proc p where p.proname in ('save_my_food', 'remove_my_food', 'save_nutrition_template', 'delete_nutrition_template', 'save_nutrition_plan') and has_function_privilege('anon', p.oid, 'execute')));
end $t$;
select name, 'FALHA' from tr where not ok;
select count(*), count(*) filter (where not ok) from tr;
rollback;
