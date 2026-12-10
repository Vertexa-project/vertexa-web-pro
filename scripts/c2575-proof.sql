-- Prova SQL do cartão 2575 (Quadro #2575): diário alimentar, em begin/rollback, num Postgres LOCAL descartável (nunca produção). Roda por scripts/c2575-sql-proof.sh (aplica a migration 2x).
-- Prova: paciente grava e lê só o próprio; equipe clínica lê e não grava; Recepção/Financeiro/outra clínica não leem; limite diário atômico; restrições; foto em bucket privado.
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
  a1 uuid := '00000000-0000-0000-0000-0000000000a1'; a2 uuid := '00000000-0000-0000-0000-0000000000a2'; a3 uuid := '00000000-0000-0000-0000-0000000000a3';
  a4 uuid := '00000000-0000-0000-0000-0000000000a4'; a5 uuid := '00000000-0000-0000-0000-0000000000a5'; a6 uuid := '00000000-0000-0000-0000-0000000000a6';
  b1 uuid := '00000000-0000-0000-0000-0000000000b1';
  e1 uuid := '00000000-0000-0000-0000-0000000000e1'; e2 uuid := '00000000-0000-0000-0000-0000000000e2';
  pl uuid; cafe uuid; alm uuid; d date := date '2026-12-09'; r jsonb; eid uuid; eid2 uuid;
begin
  -- Plano da Mariana: meta 2000 kcal; café 450 kcal declarados com 1 item com valores (2 pães = 300 kcal); almoço opção 2 só com kcal declaradas (500)
  insert into public.nutrition_plans (id, patient_id, title, target_kcal, target_protein_g, target_carb_g, target_fat_g) values (gen_random_uuid(), e1, 'Plano da Mariana', 2000, 120, 220, 60) returning id into pl;
  insert into public.meals (nutrition_plan_id, name, time, items, calories, order_index, options) values (pl, 'Café da manhã', '07:00', '{"Pão"}', 450, 1, '[]') returning id into cafe;
  insert into public.meals (nutrition_plan_id, name, time, items, calories, order_index, options) values (pl, 'Almoço', '12:00', '{"Arroz"}', 600, 2, '[{"items":["Salada"],"calories":500}]') returning id into alm;
  insert into public.meal_option_items (meal_id, option_index, position, name, quantity, unit, grams_per_unit, kcal_100g, protein_100g, carb_100g, fat_100g) values
    (cafe, 1, 0, 'Pão francês', 2, 'unidade', 50, 300, 8, 58, 3);
  insert into public.meal_option_items (meal_id, option_index, position, name, quantity, unit, grams_per_unit, kcal_100g, protein_100g, carb_100g, fat_100g, optional) values
    (cafe, 1, 1, 'Mel', 10, 'g', null, 300, 0, 80, 0, true);   -- opcional: não entra no total do diário
  insert into public.meal_logs (patient_id, meal_id, consumed_on) values (e1, cafe, d);
  insert into public.meal_logs (patient_id, meal_id, consumed_on, option_index) values (e1, alm, d, 2);

  -- ═════════ A. Paciente grava o próprio e vê o diário
  perform pg_temp.as_user(e1);
  insert into public.food_entries (patient_id, eaten_on, meal_slot, note, items, kcal, protein_g, carb_g, fat_g, source)
    values (e1, d, 'jantar', '2 fatias de pizza', '[{"name":"Pizza de calabresa","quantity_text":"2 fatias","kcal":600,"protein_g":24,"carb_g":70,"fat_g":24}]', 600, 24, 70, 24, 'estimativa_exemplo') returning id into eid;
  perform pg_temp.su();
  perform pg_temp.chk('A1 paciente grava o próprio registro', (select count(*) from public.food_entries where id = eid) = 1, null);
  perform pg_temp.as_user(e1); r := public.my_food_diary(d, d); perform pg_temp.su();
  perform pg_temp.chk('A2 diário do dia: plano 300 (pão; mel opcional fora) + 500 declaradas = 800 kcal', (r#>>'{days,0,plan,kcal}')::numeric = 800 and (r#>>'{days,0,plan,meals_done}')::int = 2, r#>>'{days,0}');
  perform pg_temp.chk('A3 registro livre 600 e total do dia 1400 contra a meta 2000', (r#>>'{days,0,free,kcal}')::numeric = 600 and (r#>>'{days,0,total,kcal}')::numeric = 1400 and (r#>>'{target,kcal}')::numeric = 2000, r#>>'{days,0,total}');
  perform pg_temp.chk('A4 o almoço sem valores cadastrados conta em incomplete_meals (1) e as proteínas só vêm dos itens (8+24)', (r#>>'{days,0,plan,incomplete_meals}')::int = 1 and (r#>>'{days,0,total,protein_g}')::numeric = 32, r#>>'{days,0,total}');
  perform pg_temp.chk('A5 o registro volta na lista do dia com texto e itens', r#>>'{days,0,entries,0,note}' = '2 fatias de pizza' and jsonb_array_length(r#>'{days,0,entries,0,items}') = 1, r#>>'{days,0,entries}');
  perform pg_temp.expect('A6 Mariana não grava registro em nome de outra paciente (Camila)', '42501', format('select pg_temp.as_q(%L, %L)', e1, format('insert into public.food_entries (patient_id, eaten_on, note) values (%L, %L, ''x'') returning 1', e2, d)));
  perform pg_temp.as_user(e1);
  perform pg_temp.chk('A7 período sem dados volta vazio, sem erro', jsonb_array_length((public.my_food_diary(date '2026-01-01', date '2026-01-07'))->'days') = 0, null);
  perform pg_temp.su();

  -- ═════════ B. Restrições do registro
  perform pg_temp.expect('B1 caloria negativa é recusada', '23514', format('select pg_temp.as_q(%L, %L)', e1, format('insert into public.food_entries (patient_id, eaten_on, note, kcal) values (%L, %L, ''x'', -5) returning 1', e1, d)));
  perform pg_temp.expect('B2 registro vazio (sem texto, foto nem itens) é recusado', '23514', format('select pg_temp.as_q(%L, %L)', e1, format('insert into public.food_entries (patient_id, eaten_on) values (%L, %L) returning 1', e1, d)));
  perform pg_temp.expect('B3 foto na pasta de outra pessoa é recusada', '23514', format('select pg_temp.as_q(%L, %L)', e1, format('insert into public.food_entries (patient_id, eaten_on, photo_path) values (%L, %L, %L) returning 1', e1, d, e2 || '/a.jpg')));
  perform pg_temp.expect('B4 refeição inventada é recusada', '23514', format('select pg_temp.as_q(%L, %L)', e1, format('insert into public.food_entries (patient_id, eaten_on, note, meal_slot) values (%L, %L, ''x'', ''brunch'') returning 1', e1, d)));
  perform pg_temp.expect('B5 período maior que 62 dias é recusado', '22023/PERIOD_INVALID', format('select pg_temp.as_q(%L, %L)', e1, 'select public.my_food_diary(date ''2026-01-01'', date ''2026-06-01'')::text'));

  -- ═════════ C. Editar e excluir: só o dono
  perform pg_temp.su();
  insert into public.food_entries (patient_id, eaten_on, note, kcal) values (e2, d, 'lanche da Camila', 200) returning id into eid2;
  perform pg_temp.chk('C1 Mariana edita o próprio registro (1 linha)', pg_temp.as_q(e1, format('with u as (update public.food_entries set kcal = 650, note = ''2 fatias grandes'' where id = %L returning 1) select count(*) from u', eid)) = '1', null);
  perform pg_temp.chk('C2 a edição ficou e updated_at andou', (select kcal = 650 and updated_at >= created_at from public.food_entries where id = eid), null);
  perform pg_temp.chk('C3 Mariana não edita o registro da Camila (0 linhas)', pg_temp.as_q(e1, format('with u as (update public.food_entries set kcal = 1 where id = %L returning 1) select count(*) from u', eid2)) = '0', null);
  perform pg_temp.chk('C4 Mariana não apaga o registro da Camila (0 linhas)', pg_temp.as_q(e1, format('with u as (delete from public.food_entries where id = %L returning 1) select count(*) from u', eid2)) = '0', null);
  perform pg_temp.chk('C5 Camila não enxerga o registro da Mariana', pg_temp.as_q(e2, format('select count(*) from public.food_entries where id = %L', eid)) = '0', null);
  perform pg_temp.expect('C6 Camila não lê o diário da Mariana', '42501/NOT_ALLOWED', format('select pg_temp.as_q(%L, %L)', e2, format('select public.patient_food_diary(%L, %L, %L)::text', e1, d, d)));

  -- ═════════ D. Equipe: clínica lê; Recepção/Financeiro/outra clínica não; ninguém da equipe grava
  perform pg_temp.chk('D1 nutricionista lê o diário (registro de 650)', pg_temp.as_q(a4, format('select public.patient_food_diary(%L, %L, %L)#>>''{days,0,entries,0,kcal}''', e1, d, d))::numeric = 650, null);
  perform pg_temp.chk('D2 dona da clínica lê (total 800 + 650)', pg_temp.as_q(a1, format('select public.patient_food_diary(%L, %L, %L)#>>''{days,0,total,kcal}''', e1, d, d))::numeric = 1450, null);
  perform pg_temp.chk('D3 educador físico (equipe clínica) lê', pg_temp.as_q(a2, format('select public.patient_food_diary(%L, %L, %L)#>>''{days,0,total,kcal}''', e1, d, d)) is not null, null);
  perform pg_temp.chk('D3b gestor (sem Recepção/Financeiro... com papel de gestão) segue a regra da clínica: lê a tabela', pg_temp.as_q(a6, format('select count(*) from public.food_entries where patient_id = %L', e1)) = '1', null);
  perform pg_temp.expect('D4 Recepção não lê o diário (E9)', '42501/NOT_ALLOWED', format('select pg_temp.as_q(%L, %L)', a3, format('select public.patient_food_diary(%L, %L, %L)::text', e1, d, d)));
  perform pg_temp.expect('D5 Financeiro não lê o diário (E9)', '42501/NOT_ALLOWED', format('select pg_temp.as_q(%L, %L)', a5, format('select public.patient_food_diary(%L, %L, %L)::text', e1, d, d)));
  perform pg_temp.expect('D6 outra clínica não lê o diário', '42501/NOT_ALLOWED', format('select pg_temp.as_q(%L, %L)', b1, format('select public.patient_food_diary(%L, %L, %L)::text', e1, d, d)));
  perform pg_temp.chk('D7 Recepção não enxerga a tabela direto (0 linhas)', pg_temp.as_q(a3, format('select count(*) from public.food_entries where patient_id = %L', e1)) = '0', null);
  perform pg_temp.chk('D8 Financeiro não enxerga a tabela direto (0 linhas)', pg_temp.as_q(a5, format('select count(*) from public.food_entries where patient_id = %L', e1)) = '0', null);
  perform pg_temp.chk('D9 outra clínica não enxerga a tabela direto (0 linhas)', pg_temp.as_q(b1, format('select count(*) from public.food_entries where patient_id = %L', e1)) = '0', null);
  perform pg_temp.expect('D10 nutricionista não grava registro do paciente', '42501', format('select pg_temp.as_q(%L, %L)', a4, format('insert into public.food_entries (patient_id, eaten_on, note) values (%L, %L, ''x'') returning 1', e1, d)));
  perform pg_temp.chk('D11 nutricionista não edita (0 linhas)', pg_temp.as_q(a4, format('with u as (update public.food_entries set kcal = 1 where id = %L returning 1) select count(*) from u', eid)) = '0', null);
  perform pg_temp.chk('D12 nutricionista não apaga (0 linhas)', pg_temp.as_q(a4, format('with u as (delete from public.food_entries where id = %L returning 1) select count(*) from u', eid)) = '0', null);
  perform pg_temp.expect('D13 profissional não chama my_food_diary (só paciente)', '42501/NOT_PATIENT', format('select pg_temp.as_q(%L, %L)', a4, format('select public.my_food_diary(%L, %L)::text', d, d)));

  -- ═════════ E. Foto do prato (bucket privado): paciente na própria pasta; equipe clínica lê
  perform pg_temp.chk('E1 bucket food-photos é privado', (select not public from storage.buckets where id = 'food-photos'), null);
  perform pg_temp.chk('E2 Mariana sobe foto na própria pasta', pg_temp.as_q(e1, format('with i as (insert into storage.objects (bucket_id, name) values (''food-photos'', %L) returning 1) select count(*) from i', e1 || '/prato.jpg')) = '1', null);
  perform pg_temp.expect('E3 Mariana não sobe foto na pasta da Camila', '42501', format('select pg_temp.as_q(%L, %L)', e1, format('with i as (insert into storage.objects (bucket_id, name) values (''food-photos'', %L) returning 1) select count(*) from i', e2 || '/prato.jpg')));
  perform pg_temp.chk('E4 nutricionista vê a foto', pg_temp.as_q(a4, 'select count(*) from storage.objects where bucket_id = ''food-photos''') = '1', null);
  perform pg_temp.chk('E5 Recepção não vê a foto', pg_temp.as_q(a3, 'select count(*) from storage.objects where bucket_id = ''food-photos''') = '0', null);
  perform pg_temp.chk('E6 Camila não vê a foto da Mariana', pg_temp.as_q(e2, 'select count(*) from storage.objects where bucket_id = ''food-photos''') = '0', null);
  perform pg_temp.chk('E7 nutricionista não apaga a foto (0 linhas)', pg_temp.as_q(a4, 'with u as (delete from storage.objects where bucket_id = ''food-photos'' returning 1) select count(*) from u') = '0', null);
  perform pg_temp.chk('E8 Mariana apaga a própria foto', pg_temp.as_q(e1, 'with u as (delete from storage.objects where bucket_id = ''food-photos'' returning 1) select count(*) from u') = '1', null);

  -- ═════════ F. Limite diário da estimativa por IA (custo)
  perform pg_temp.chk('F1 1ª e 2ª estimativas do dia passam (limite 2)', (public.food_estimate_take(e1, 2)->>'allowed')::boolean and (public.food_estimate_take(e1, 2)->>'allowed')::boolean, null);
  perform pg_temp.chk('F2 a 3ª é barrada e o contador não passa do limite', not (public.food_estimate_take(e1, 2)->>'allowed')::boolean and (select n from public.food_estimate_usage where patient_id = e1) = 2, null);
  perform pg_temp.chk('F3 outra paciente tem o próprio contador', (public.food_estimate_take(e2, 2)->>'allowed')::boolean, null);
  perform pg_temp.expect('F4 paciente logado não chama o contador (só o servidor)', '42501', format('select pg_temp.as_q(%L, %L)', e1, format('select public.food_estimate_take(%L, 99)::text', e1)));
  perform pg_temp.chk('F5 paciente não tem acesso à tabela do contador', not has_table_privilege('authenticated', 'public.food_estimate_usage', 'select'), null);

  -- ═════════ G. Registro livre não toca as marcas do plano
  delete from public.food_entries where patient_id = e2;
  perform pg_temp.chk('G1 as marcas do plano (meal_logs) seguem intactas', (select count(*) from public.meal_logs where patient_id = e1) = 2, null);
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
