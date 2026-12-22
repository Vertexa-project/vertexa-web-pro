-- Prova SQL do cartão 3428 E1: fotos (enquadrar, data, trocar, apagar, restaurar) e plano com histórico. begin/rollback, Postgres LOCAL descartável. Roda por scripts/c3428-sql-proof.sh.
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
  a1 uuid := '00000000-0000-0000-0000-0000000000a1'; a4 uuid := '00000000-0000-0000-0000-0000000000a4'; b1 uuid := '00000000-0000-0000-0000-0000000000b1';
  e1 uuid := '00000000-0000-0000-0000-0000000000e1'; e4 uuid := '00000000-0000-0000-0000-0000000000e4';
  d date := date '2026-12-09';
  ph uuid; ph2 uuid; f1 text; f2 text; f3 text; t0 timestamptz; r jsonb; v_call text;
  pl uuid; pl2 uuid; cafe uuid; lanche uuid; alm uuid; stamp timestamptz; v1 uuid; lanche_mark uuid; eid uuid; idx smallint; n int;
begin
  -- ═════════ F. Fotos
  f1 := e1 || '/a.jpg'; f2 := e1 || '/b.jpg'; f3 := e1 || '/c.jpg';
  insert into storage.objects (bucket_id, name) values ('progress-photos', f1), ('progress-photos', f2), ('progress-photos', f3), ('progress-photos', e4 || '/x.jpg');
  insert into public.progress_photos (patient_id, storage_path, taken_at, pose) values (e1, f1, '2026-09-01 15:30-03', 'front') returning id into ph;
  insert into public.progress_photos (patient_id, storage_path, taken_at, pose) values (e1, f2, '2026-10-01 09:00-03', 'side') returning id into ph2;
  perform pg_temp.chk('F1 foto antiga: enquadramento nulo (foto inteira), data intacta', (select crop_x is null and crop_zoom is null and taken_at = '2026-09-01 15:30-03' and previous_paths = '[]' from public.progress_photos where id = ph));

  perform pg_temp.expect('F2 outra clínica não enquadra', '42501/PHOTO_NOT_AUTHORIZED', format('select pg_temp.as_q(%L, %L)', b1, format('select public.set_progress_photo_crop(%L, 0.5, 0.5, 2)::text', ph)));
  perform pg_temp.expect('F3 outra clínica não muda data', '42501/PHOTO_NOT_AUTHORIZED', format('select pg_temp.as_q(%L, %L)', b1, format('select public.set_progress_photo_date(%L, date ''2026-01-01'')::text', ph)));
  perform pg_temp.expect('F4 outra clínica não troca arquivo', '42501/PHOTO_NOT_AUTHORIZED', format('select pg_temp.as_q(%L, %L)', b1, format('select public.replace_progress_photo_file(%L, %L)::text', ph, f3)));
  perform pg_temp.expect('F5 outra clínica não apaga', '42501/PHOTO_NOT_AUTHORIZED', format('select pg_temp.as_q(%L, %L)', b1, format('select public.delete_progress_photo(%L)::text', ph)));
  perform pg_temp.expect('F6 o paciente não apaga (regra do profissional)', '42501/PHOTO_NOT_AUTHORIZED', format('select pg_temp.as_q(%L, %L)', e1, format('select public.delete_progress_photo(%L)::text', ph)));
  insert into public.progress_photos (patient_id, storage_path) values (e4, e4 || '/x.jpg') returning id into eid;
  perform pg_temp.expect('F7 clínica suspensa recusa', '42501/CLINIC_NOT_OPERATIONAL', format('select pg_temp.as_q(%L, %L)', b1, format('select public.delete_progress_photo(%L)::text', eid)));

  perform pg_temp.as_q(a1, format('select public.set_progress_photo_crop(%L, 0.25, 0.75, 2.5)::text', ph));
  perform pg_temp.chk('F8 enquadramento grava sem mexer no arquivo', (select crop_x = 0.25 and crop_y = 0.75 and crop_zoom = 2.5 and storage_path = f1 from public.progress_photos where id = ph));
  perform pg_temp.expect('F9 zoom fora do limite', '22023/PHOTO_INVALID_CROP', format('select pg_temp.as_q(%L, %L)', a1, format('select public.set_progress_photo_crop(%L, 0.5, 0.5, 9)::text', ph)));
  perform pg_temp.expect('F10 enquadramento pela metade', '22023/PHOTO_INVALID_CROP', format('select pg_temp.as_q(%L, %L)', a1, format('select public.set_progress_photo_crop(%L, 0.5, null, 2)::text', ph)));
  perform pg_temp.expect('F11 restrição na tabela', '23514', format('update public.progress_photos set crop_zoom = 0.5, crop_x = 0, crop_y = 0 where id = %L', ph));

  perform pg_temp.expect('F12 data futura recusada', '22023/PHOTO_INVALID_DATE', format('select pg_temp.as_q(%L, %L)', a1, format('select public.set_progress_photo_date(%L, %L)::text', ph, (now() at time zone 'America/Sao_Paulo')::date + 1)));
  perform pg_temp.as_q(a1, format('select public.set_progress_photo_date(%L, date ''2026-09-01'')::text', ph));
  perform pg_temp.chk('F13 mesma data não mexe na hora', (select taken_at = '2026-09-01 15:30-03' from public.progress_photos where id = ph));
  perform pg_temp.as_q(a1, format('select public.set_progress_photo_date(%L, date ''2026-11-15'')::text', ph));
  perform pg_temp.chk('F14 mudar a data reordena (meio-dia de Brasília)', (select array_agg(id order by taken_at) = array[ph2, ph] from public.progress_photos where patient_id = e1) and (select taken_at = '2026-11-15 12:00-03' from public.progress_photos where id = ph));

  perform pg_temp.expect('F15 trocar por arquivo de outro paciente', '22023/PHOTO_INVALID_PATH', format('select pg_temp.as_q(%L, %L)', a1, format('select public.replace_progress_photo_file(%L, %L)::text', ph, e4 || '/x.jpg')));
  perform pg_temp.expect('F16 trocar por arquivo de outra foto', '23505/PHOTO_ALREADY_REGISTERED', format('select pg_temp.as_q(%L, %L)', a1, format('select public.replace_progress_photo_file(%L, %L)::text', ph, f2)));
  perform pg_temp.as_q(a1, format('select public.replace_progress_photo_file(%L, %L)::text', ph, f3));
  perform pg_temp.chk('F17 trocar mantém data e posição, guarda o caminho anterior, volta à foto inteira', (select storage_path = f3 and pose = 'front' and taken_at = '2026-11-15 12:00-03' and crop_x is null and previous_paths->0->>'path' = f1 from public.progress_photos where id = ph));

  perform pg_temp.as_q(a1, format('select public.set_progress_photo_crop(%L, 0.1, 0.2, 3)::text', ph));
  perform pg_temp.as_q(a1, format('select public.delete_progress_photo(%L)::text', ph));
  perform pg_temp.chk('F18 apagada sai de progress_photos (galeria, pendências, lista, VRI) e vai à lixeira', (select count(*) from public.progress_photos where id = ph) = 0 and (select count(*) from public.progress_photos_trash where id = ph and deleted_by = a1) = 1);
  r := pg_temp.as_q(a1, format('select public.export_patient_report(%L, date ''2026-01-01'', date ''2026-12-22'', array[''photos''])::text', e1))::jsonb;
  perform pg_temp.chk('F19 apagada some do relatório', jsonb_array_length(r->'sections'->'photos') = 1 and r::text not like '%' || f3 || '%', r->'sections'->>'photos');
  perform pg_temp.chk('F20 lixeira: quem prescreve vê; outra clínica e o paciente não', pg_temp.as_q(a1, 'select count(*) from public.progress_photos_trash') = '1' and pg_temp.as_q(b1, 'select count(*) from public.progress_photos_trash') = '0' and pg_temp.as_q(e1, 'select count(*) from public.progress_photos_trash') = '0');
  perform pg_temp.expect('F21 ninguém escreve direto na lixeira', '42501', format('select pg_temp.as_q(%L, %L)', a1, 'with d as (delete from public.progress_photos_trash returning 1) select count(*) from d'));
  perform pg_temp.expect('F22 outra clínica não restaura', '42501/PHOTO_NOT_AUTHORIZED', format('select pg_temp.as_q(%L, %L)', b1, format('select public.restore_progress_photo(%L)::text', ph)));
  perform pg_temp.as_q(a1, format('select public.restore_progress_photo(%L)::text', ph));
  perform pg_temp.chk('F23 restaurar devolve tudo igual', (select storage_path = f3 and pose = 'front' and crop_zoom = 3 and taken_at = '2026-11-15 12:00-03' and previous_paths->0->>'path' = f1 from public.progress_photos where id = ph) and (select count(*) from public.progress_photos_trash) = 0);

  perform pg_temp.as_q(a1, format('select public.delete_progress_photo(%L)::text', ph));
  insert into public.account_deletion_requests (patient_id, clinic_id) values (e1, '0772a4aa-bf03-482b-8512-ea6557f06a04') returning id into eid;
  declare v_ok boolean;
  begin
    begin
      r := pg_temp.as_q(a1, format('select public.execute_account_deletion(%L)::text', eid))::jsonb;
      v_ok := r::text like '%' || f1 || '%' and r::text like '%' || f2 || '%' and r::text like '%' || f3 || '%'
        and (select count(*) from public.progress_photos_trash where patient_id = e1) = 0 and (select count(*) from public.progress_photos where patient_id = e1) = 0;
      raise exception 'desfaz' using errcode = 'P9999';   -- desfaz a exclusão para o resto da prova
    exception when sqlstate 'P9999' then null; end;
    perform pg_temp.chk('F24 excluir a conta remove a lixeira e devolve arquivos atuais, apagados e substituídos', v_ok, r::text);
  end;

  -- ═════════ P. Plano alimentar
  perform pg_temp.as_user(a4);
  pl := public.save_nutrition_plan(e1, 'Plano 1', jsonb_build_array(
    jsonb_build_object('time', '07:00', 'name', 'Café da manhã', 'items', jsonb_build_array('Banana — 100 g'), 'calories', 300.4, 'code', 'B1', 'dish', 'Vitamina',
      'options', jsonb_build_array(jsonb_build_object('items', jsonb_build_array('Pão — 50 g'), 'calories', 280, 'code', 'B2', 'name', 'Pão'), jsonb_build_object('items', jsonb_build_array('Tapioca — 60 g'), 'calories', 290, 'code', 'B3', 'name', 'Tapioca')),
      'option_items', jsonb_build_array(jsonb_build_object('option_index', 1, 'items', jsonb_build_array(jsonb_build_object('name', 'Banana', 'quantity', 100, 'unit', 'g'))),
                                        jsonb_build_object('option_index', 3, 'items', jsonb_build_array(jsonb_build_object('name', 'Tapioca', 'quantity', 60, 'unit', 'g'))))),
    jsonb_build_object('time', '10:00', 'name', 'Lanche', 'items', jsonb_build_array('Maçã — 1 un'), 'calories', 80)));
  perform pg_temp.su();
  select id into cafe from public.meals where nutrition_plan_id = pl and name = 'Café da manhã';
  select id into lanche from public.meals where nutrition_plan_id = pl and name = 'Lanche';
  perform pg_temp.chk('P1 kcal com casas decimais grava arredondada (antes falhava)', (select calories = 300 from public.meals where id = cafe));
  perform pg_temp.chk('P2 primeiro plano não cria versão', (select count(*) from public.nutrition_plan_versions) = 0);
  update public.nutrition_plans set target_kcal = 1800 where id = pl;
  insert into public.meal_logs (patient_id, meal_id, consumed_on, option_index) values (e1, cafe, d, null), (e1, cafe, d - 1, 3), (e1, cafe, d - 2, 2);
  insert into public.meal_logs (patient_id, meal_id, consumed_on) values (e1, lanche, d) returning id into lanche_mark;
  insert into public.food_entries (patient_id, eaten_on, note, source, meal_id) values (e1, d, 'foto', 'foto', lanche) returning id into eid;
  select created_at into stamp from public.nutrition_plans where id = pl;

  -- editar: acrescenta o almoço, renomeia o café, tira a opção B2 e o lanche
  perform pg_temp.as_user(a4);
  pl2 := public.save_nutrition_plan(e1, 'Plano 2', jsonb_build_array(
    jsonb_build_object('id', cafe, 'time', '07:30', 'name', 'Desjejum', 'items', jsonb_build_array('Banana — 120 g'), 'calories', 320, 'option_sources', jsonb_build_array(1, 3),
      'options', jsonb_build_array(jsonb_build_object('items', jsonb_build_array('Tapioca — 60 g'), 'calories', 290))),
    jsonb_build_object('time', '12:30', 'name', 'Almoço', 'items', jsonb_build_array('Arroz — 100 g'), 'calories', 500)), stamp);
  perform pg_temp.su();
  perform pg_temp.chk('P3 um plano só, mesmo id; a refeição mantém o id mesmo renomeada; almoço novo', pl2 = pl and (select count(*) from public.nutrition_plans where patient_id = e1) = 1
     and (select name = 'Desjejum' and code = 'B1' and options->0->>'code' = 'B3' and options->0->>'name' = 'Tapioca' from public.meals where id = cafe) and (select count(*) from public.meals where nutrition_plan_id = pl) = 2);
  perform pg_temp.chk('P4 marcações do paciente preservadas e a opção acompanha', (select count(*) from public.meal_logs where meal_id = cafe) = 2
     and (select option_index is null from public.meal_logs where meal_id = cafe and consumed_on = d) and (select option_index = 2 from public.meal_logs where meal_id = cafe and consumed_on = d - 1));
  -- #3428 C07: opção com o texto trocado (Banana 100 → 120 g) não herda os números velhos; a que não mudou acompanha
  perform pg_temp.chk('P5 itens calculados acompanham a opção que não mudou', (select string_agg(option_index || ':' || name, ',' order by option_index) from public.meal_option_items where meal_id = cafe) in ('2:Tapioca', case when not exists (select 1 from information_schema.columns where table_name = 'meals' and column_name = 'kind') then '1:Banana,2:Tapioca' end));
  perform pg_temp.chk('P6 meta do simulador fica', (select target_kcal = 1800 and title = 'Plano 2' and saved_by_name = 'Nutri A' from public.nutrition_plans where id = pl));
  select id into v1 from public.nutrition_plan_versions where patient_id = e1 and version = 1;
  perform pg_temp.chk('P7 versão 1 guardada: título, autor, data e cópia completa', (select title = 'Plano 1' and saved_by_name = 'Nutri A' and saved_at = stamp and jsonb_array_length(snapshot->'meals') = 2
     and snapshot->'meals'->0->>'name' = 'Café da manhã' and jsonb_array_length(snapshot->'meals'->0->'option_items') = 2 from public.nutrition_plan_versions where id = v1));
  perform pg_temp.chk('P8 marcações da refeição e da opção removidas ficam na versão', (select jsonb_array_length(snapshot->'meals'->1->'marks') = 1 and jsonb_array_length(snapshot->'meals'->1->'food_entry_ids') = 1
     and jsonb_array_length(snapshot->'meals'->0->'marks') = 1 and snapshot->'meals'->0->'marks'->0->>'option_index' = '2' from public.nutrition_plan_versions where id = v1));

  perform pg_temp.expect('P9 gravação por cima de versão antiga é recusada', '55000/PLAN_CHANGED', format('select pg_temp.as_q(%L, %L)', a4, format('select public.save_nutrition_plan(%L, ''x'', ''[]''::jsonb, %L)::text', e1, stamp)));
  perform pg_temp.expect('P10 sem disciplina de nutrição não restaura', '42501', format('select pg_temp.as_q(%L, %L)', a1, format('select public.restore_nutrition_plan_version(%L)::text', v1)));
  perform pg_temp.expect('P11 outra clínica não restaura', '42501', format('select pg_temp.as_q(%L, %L)', b1, format('select public.restore_nutrition_plan_version(%L)::text', v1)));
  perform pg_temp.chk('P12 leitura das versões: quem lê o plano sim, outra clínica não', pg_temp.as_q(a4, 'select count(*) from public.nutrition_plan_versions') = '1' and pg_temp.as_q(b1, 'select count(*) from public.nutrition_plan_versions') = '0');
  perform pg_temp.expect('P13 ninguém edita o histórico direto', '42501', format('select pg_temp.as_q(%L, %L)', a4, 'with d as (delete from public.nutrition_plan_versions returning 1) select count(*) from d'));

  perform pg_temp.as_q(a4, format('select public.restore_nutrition_plan_version(%L)::text', v1));
  perform pg_temp.chk('P14 restaurar vira versão nova (2 guardadas), com o conteúdo da 1', (select count(*) from public.nutrition_plan_versions where patient_id = e1) = 2 and (select title = 'Plano 1' from public.nutrition_plans where id = pl)
     and (select string_agg(name, ',' order by order_index) from public.meals where nutrition_plan_id = pl) = 'Café da manhã,Lanche'
     and (select jsonb_array_length(options) = 2 and options->0->>'code' = 'B2' from public.meals where id = cafe));
  perform pg_temp.chk('P15 restaurar devolve as marcações guardadas e o registro por foto', (select count(*) from public.meal_logs where meal_id = lanche) = 1 and (select count(*) from public.meal_logs where meal_id = cafe) = 3
     and (select meal_id = lanche from public.food_entries where id = eid));
  perform pg_temp.chk('P16 itens das opções voltam', (select string_agg(option_index || ':' || name, ',' order by option_index) from public.meal_option_items where meal_id = cafe) = '1:Banana,3:Tapioca');
  -- paciente desfaz a marca restaurada; restaurar de novo não a ressuscita
  delete from public.meal_logs where meal_id = lanche;
  perform pg_temp.as_q(a4, format('select public.restore_nutrition_plan_version(%L)::text', v1));
  perform pg_temp.chk('P17 marca desfeita não volta numa nova restauração', (select count(*) from public.meal_logs where meal_id = lanche) = 0);

  -- editor antigo / importação (3 parâmetros, sem id): casa por nome e preserva
  insert into public.meal_logs (patient_id, meal_id, consumed_on) values (e1, lanche, d);
  perform pg_temp.as_user(a4);
  pl2 := public.save_nutrition_plan(e1, 'Importado', jsonb_build_array(jsonb_build_object('name', 'Lanche', 'items', jsonb_build_array('Pera'), 'calories', 90), jsonb_build_object('name', 'Ceia', 'items', jsonb_build_array('Chá'), 'calories', 5)));
  perform pg_temp.su();
  perform pg_temp.chk('P18 chamada antiga preserva a marcação pelo nome', (select count(*) from public.meal_logs where meal_id = lanche and consumed_on = d) = 1 and (select order_index = 1 from public.meals where id = lanche));
  -- id de refeição de outro paciente não é aceito
  perform pg_temp.as_user(a4);
  perform public.save_nutrition_plan('00000000-0000-0000-0000-0000000000e2', 'Outro', jsonb_build_array(jsonb_build_object('id', lanche, 'name', 'Lanche', 'items', jsonb_build_array('x'))));
  perform pg_temp.su();
  perform pg_temp.chk('P19 id alheio não move refeição nem marca', (select nutrition_plan_id = pl from public.meals where id = lanche));
  perform pg_temp.chk('P20 migração registrada uma vez', (select count(*) from public.schema_migration_log where version = '20261222150000') = 1);
  delete from public.progress_photos where patient_id = '00000000-0000-0000-0000-0000000000e2';
  delete from public.progress_photos_trash where patient_id = '00000000-0000-0000-0000-0000000000e2';
  perform pg_temp.chk('P21 sem foto nenhuma: cadastro sem documento', not private.patient_deletion_assessment('00000000-0000-0000-0000-0000000000e2'));
  insert into public.progress_photos_trash (id, patient_id, data) values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000e2', '{}');
  perform pg_temp.chk('P22 só foto na lixeira: conta como documento', private.patient_deletion_assessment('00000000-0000-0000-0000-0000000000e2'));
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
