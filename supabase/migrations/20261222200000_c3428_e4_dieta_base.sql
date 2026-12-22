-- Quadro #3428 (C07): o editor recalcula o plano pela tabela; fibra; observações por refeição e do plano; complemento diário.
-- Aditiva e idempotente. Compatível com o front no ar: save_nutrition_plan ganha só p_notes opcional; sem as chaves novas,
-- observação e tipo da refeição ficam como estavam. Opção com o texto trocado deixa de herdar os valores antigos.
--
-- Reversão: recriar save_nutrition_plan(uuid, text, jsonb, timestamptz), restore_nutrition_plan_version (20261222150000) e
--   save_meal_option_items (20261204130000); drop function private.meal_lines(jsonb), public.save_nutrition_plan(uuid, text, jsonb, timestamptz, text);
--   alter table public.food_catalog drop column fiber_100; alter table public.meal_option_items drop column fiber_100g;
--   alter table public.meals drop column notes, drop column kind; alter table public.nutrition_plans drop column notes;
--   delete from public.schema_migration_log where version = '20261222200000';

alter table public.food_catalog add column if not exists fiber_100 numeric(7,2) check (fiber_100 is null or (fiber_100 >= 0 and fiber_100 <= 100));
comment on column public.food_catalog.fiber_100 is 'Fibra alimentar por 100 g. NULO = a fonte não traz o valor (sem dado); nunca estimado.';
alter table public.meal_option_items add column if not exists fiber_100g numeric(7,2) check (fiber_100g is null or (fiber_100g >= 0 and fiber_100g <= 100));
alter table public.meals add column if not exists notes text check (notes is null or char_length(notes) <= 500);
alter table public.meals add column if not exists kind text not null default 'refeicao' check (kind in ('refeicao', 'complemento'));
alter table public.nutrition_plans add column if not exists notes text check (notes is null or char_length(notes) <= 2000);

-- linhas de uma opção para comparar "mudou ou não" (sem vazias, sem diferença de maiúscula e espaço nas pontas)
create or replace function private.meal_lines(p jsonb) returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(lower(btrim(x)) order by o) filter (where btrim(x) <> ''), '{}')
    from jsonb_array_elements_text(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) with ordinality t(x, o)
$$;
revoke all on function private.meal_lines(jsonb) from public, anon, authenticated;

drop function if exists public.save_nutrition_plan(uuid, text, jsonb, timestamptz);
create or replace function public.save_nutrition_plan(p_patient_id uuid, p_title text, p_meals jsonb default '[]'::jsonb, p_expected_at timestamptz default null, p_notes text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_plan public.nutrition_plans; v_old public.meals; v_plan_id uuid; v_prof uuid; v_me uuid; v_me_name text;
  m jsonb; i int; n int; v_opts jsonb; v_meal_id uuid; v_match uuid[]; v_used uuid[] := '{}'; v_removed uuid[];
  v_snap jsonb; v_other record; v_src int[]; v_has_src boolean; v_code text; v_dish text; v_n_opts int;
  v_grp jsonb; v_item jsonb; v_pos int; v_lost jsonb; v_want uuid; v_old_meta jsonb; v_changed int[]; v_k int;
begin
  if not private.can_write_discipline(p_patient_id, array['nutricionista']) then raise exception 'forbidden: requires nutricionista discipline' using errcode = '42501'; end if;
  if btrim(coalesce(p_title,'')) = '' then raise exception 'title required' using errcode = '22023'; end if;
  p_meals := coalesce(p_meals, '[]'::jsonb);
  n := jsonb_array_length(p_meals);
  perform pg_advisory_xact_lock(hashtextextended('nutrition_plan:' || p_patient_id::text, 0));   -- uma gravação por vez por paciente
  v_me := private.current_profile_id();
  select full_name into v_me_name from public.profiles where id = v_me;
  select pr.id into v_prof from public.professionals pr where pr.profile_id = v_me and pr.clinic_id = (select clinic_id from public.patients where id = p_patient_id) limit 1;
  select * into v_plan from public.nutrition_plans where patient_id = p_patient_id order by created_at desc limit 1 for update;
  if p_expected_at is not null and v_plan.created_at is distinct from p_expected_at then
    raise exception 'plan changed by someone else' using errcode = '55000', hint = 'PLAN_CHANGED';
  end if;

  -- planos antigos sobrando (nunca pela tela): viram versão, com as marcações, e saem
  for v_other in select id from public.nutrition_plans where patient_id = p_patient_id and id is distinct from v_plan.id order by created_at loop
    v_snap := private.nutrition_snapshot(v_other.id);
    v_snap := jsonb_set(v_snap, '{meals}', coalesce((select jsonb_agg(e || jsonb_build_object(
          'marks', coalesce((select jsonb_agg(to_jsonb(l)) from public.meal_logs l where l.meal_id = (e->>'id')::uuid), '[]'::jsonb),
          'food_entry_ids', coalesce((select jsonb_agg(f.id) from public.food_entries f where f.meal_id = (e->>'id')::uuid), '[]'::jsonb)) order by o)
        from jsonb_array_elements(v_snap->'meals') with ordinality t(e, o)), '[]'::jsonb));
    perform private.save_nutrition_version(v_other.id, v_snap);
    delete from public.nutrition_plans where id = v_other.id;
  end loop;

  v_match := array_fill(null::uuid, array[greatest(n, 1)]);
  if v_plan.id is not null then
    v_snap := private.nutrition_snapshot(v_plan.id);
    -- casa as refeições: 1º pelo id (editor novo), depois pelo nome na ordem (importação e editor antigo)
    for i in 1..n loop
      v_want := nullif(p_meals->(i-1)->>'id', '')::uuid;
      if v_want is not null and not (v_want = any (v_used)) and exists (select 1 from public.meals where id = v_want and nutrition_plan_id = v_plan.id) then
        v_match[i] := v_want; v_used := v_used || v_want;
      end if;
    end loop;
    for i in 1..n loop
      continue when v_match[i] is not null;
      select id into v_want from public.meals ml where ml.nutrition_plan_id = v_plan.id and not (ml.id = any (v_used))
         and lower(btrim(coalesce(ml.name, ''))) = lower(btrim(coalesce(p_meals->(i-1)->>'name', '')))
       order by ml.order_index, ml.id limit 1;
      if v_want is not null then v_match[i] := v_want; v_used := v_used || v_want; end if;
    end loop;
    select coalesce(array_agg(id), '{}') into v_removed from public.meals where nutrition_plan_id = v_plan.id and not (id = any (v_used));
    -- refeição removida: as marcações do paciente vão para dentro da versão antes de sair
    v_snap := jsonb_set(v_snap, '{meals}', coalesce((select jsonb_agg(case when (e->>'id')::uuid = any (v_removed) then e || jsonb_build_object(
          'marks', coalesce((select jsonb_agg(to_jsonb(l)) from public.meal_logs l where l.meal_id = (e->>'id')::uuid), '[]'::jsonb),
          'food_entry_ids', coalesce((select jsonb_agg(f.id) from public.food_entries f where f.meal_id = (e->>'id')::uuid), '[]'::jsonb)) else e end order by o)
        from jsonb_array_elements(v_snap->'meals') with ordinality t(e, o)), '[]'::jsonb));
    v_old_meta := v_snap;
    perform private.save_nutrition_version(v_plan.id, v_snap);
    delete from public.meals where id = any (v_removed);
    v_plan_id := v_plan.id;
    update public.nutrition_plans set title = btrim(p_title), professional_id = coalesce(v_prof, professional_id), status = 'active',
           created_at = clock_timestamp(), saved_by = v_me, saved_by_name = v_me_name,
           notes = case when p_notes is null then notes else left(nullif(btrim(p_notes), ''), 2000) end
     where id = v_plan_id;
  else
    insert into public.nutrition_plans (patient_id, professional_id, title, status, created_at, saved_by, saved_by_name, notes)
    values (p_patient_id, v_prof, btrim(p_title), 'active', clock_timestamp(), v_me, v_me_name, left(nullif(btrim(p_notes), ''), 2000)) returning id into v_plan_id;
  end if;

  for i in 1..n loop
    m := p_meals->(i-1);
    v_old := null;
    if v_match[i] is not null then select * into v_old from public.meals where id = v_match[i]; end if;
    -- option_sources[k] = de qual opção antiga veio a opção k (o editor manda; sem isso, vale a posição)
    v_has_src := v_old.id is not null and coalesce(jsonb_typeof(m->'option_sources'), '') = 'array';
    v_src := case when v_has_src then array(select case when jsonb_typeof(x) = 'number' then (x #>> '{}')::int end
                                               from jsonb_array_elements(m->'option_sources') with ordinality t(x, o) order by o)
                  else array[1,2,3,4,5,6] end;
    select coalesce(jsonb_agg(
             jsonb_build_object('items', o.items, 'calories', o.cal)
             || case when o.code is not null then jsonb_build_object('code', o.code) else '{}'::jsonb end
             || case when o.nm is not null then jsonb_build_object('name', o.nm) else '{}'::jsonb end
             order by o.ord), '[]'::jsonb) into v_opts
    from (
      select ord,
             (select coalesce(jsonb_agg(btrim(x)) filter (where btrim(x) <> ''), '[]'::jsonb) from jsonb_array_elements_text(coalesce(op->'items','[]'::jsonb)) x) as items,
             round((op->>'calories')::numeric)::int as cal,
             nullif(btrim(case when op ? 'code' then op->>'code' when v_src[(ord + 1)::int] = 1 then v_old.code else v_old.options->(v_src[(ord + 1)::int] - 2)->>'code' end), '') as code,
             nullif(btrim(case when op ? 'name' then op->>'name' when v_src[(ord + 1)::int] = 1 then v_old.dish else v_old.options->(v_src[(ord + 1)::int] - 2)->>'name' end), '') as nm
      from jsonb_array_elements(case when jsonb_typeof(m->'options') = 'array' then m->'options' else '[]'::jsonb end) with ordinality as t(op, ord)
    ) o
    where jsonb_array_length(o.items) > 0;
    v_code := left(nullif(btrim(case when m ? 'code' then m->>'code' else v_old.code end), ''), 12);
    v_dish := left(nullif(btrim(case when m ? 'dish' then m->>'dish' else v_old.dish end), ''), 120);

    if v_old.id is not null then
      v_meal_id := v_old.id;
      update public.meals set time = m->>'time', name = m->>'name',
             items = coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(m->'items','[]'::jsonb)) x), '{}'),
             calories = round((m->>'calories')::numeric)::int, order_index = i, options = v_opts, code = v_code, dish = v_dish,
             -- chave ausente (tela antiga, importação) mantém o que havia
             notes = case when m ? 'notes' then left(nullif(btrim(m->>'notes'), ''), 500) else notes end,
             kind = case when m ? 'kind' then case when m->>'kind' = 'complemento' then 'complemento' else 'refeicao' end else kind end
       where id = v_meal_id;
    else
      -- id só é reaproveitado quando vem de uma versão deste paciente (Restaurar)
      v_want := nullif(m->>'id', '')::uuid;
      if v_want is null or exists (select 1 from public.meals where id = v_want)
         or not exists (select 1 from public.nutrition_plan_versions v where v.patient_id = p_patient_id
                          and v.snapshot->'meals' @> jsonb_build_array(jsonb_build_object('id', v_want))) then
        v_want := gen_random_uuid();
      end if;
      insert into public.meals (id, nutrition_plan_id, time, name, items, calories, order_index, options, code, dish, notes, kind)
      values (v_want, v_plan_id, m->>'time', m->>'name', coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(m->'items','[]'::jsonb)) x), '{}'),
              round((m->>'calories')::numeric)::int, i, v_opts, v_code, v_dish,
              left(nullif(btrim(m->>'notes'), ''), 500), case when m->>'kind' = 'complemento' then 'complemento' else 'refeicao' end)
      returning id into v_meal_id;
    end if;
    v_n_opts := 1 + jsonb_array_length(v_opts);

    if jsonb_typeof(m->'option_items') = 'array' and jsonb_array_length(m->'option_items') > 0 then
      -- itens estruturados novos (importação) valem no lugar dos anteriores
      delete from public.meal_option_items where meal_id = v_meal_id;
      for v_grp in select value from jsonb_array_elements(m->'option_items') loop
        continue when coalesce((v_grp->>'option_index')::int, 0) not between 1 and v_n_opts or coalesce(jsonb_typeof(v_grp->'items'), '') <> 'array';
        v_pos := 0;
        for v_item in select value from jsonb_array_elements(v_grp->'items') limit 30 loop
          continue when btrim(coalesce(v_item->>'name', '')) = '';
          v_pos := v_pos + 1;
          insert into public.meal_option_items (meal_id, option_index, position, name, quantity, unit, grams_per_unit, kcal_100g, protein_100g, carb_100g, fat_100g, optional, source, fiber_100g)
          values (v_meal_id, (v_grp->>'option_index')::smallint, v_pos, left(btrim(v_item->>'name'), 120),
                  case when nullif(v_item->>'quantity', '')::numeric > 0 then (v_item->>'quantity')::numeric end, left(nullif(btrim(coalesce(v_item->>'unit', '')), ''), 30),
                  case when nullif(v_item->>'grams_per_unit', '')::numeric > 0 then (v_item->>'grams_per_unit')::numeric end,
                  nullif(v_item->>'kcal_100g', '')::numeric, nullif(v_item->>'protein_100g', '')::numeric, nullif(v_item->>'carb_100g', '')::numeric, nullif(v_item->>'fat_100g', '')::numeric,
                  coalesce((v_item->>'optional')::boolean, false), left(nullif(btrim(coalesce(v_item->>'source', '')), ''), 80),
                  nullif(v_item->>'fiber_100g', '')::numeric);
        end loop;
      end loop;
    elsif v_old.id is not null then
      -- opção cujo texto mudou: os valores antigos não valem mais (trocar o alimento não pode manter os números velhos)
      v_changed := '{}';
      for v_k in 1..v_n_opts loop
        continue when v_src[v_k] is null;
        if private.meal_lines(case when v_src[v_k] = 1 then to_jsonb(v_old.items) else v_old.options->(v_src[v_k] - 2)->'items' end)
           is distinct from private.meal_lines(case when v_k = 1 then m->'items' else v_opts->(v_k - 2)->'items' end) then
          v_changed := v_changed || v_src[v_k];
        end if;
      end loop;
      delete from public.meal_option_items where meal_id = v_meal_id and option_index::int = any (v_changed);
      -- os itens (e as marcações) acompanham a opção de onde vieram
      delete from public.meal_option_items where meal_id = v_meal_id
         and not coalesce(option_index::int = any (v_src[1:v_n_opts]), false);
      update public.meal_option_items set option_index = array_position(v_src[1:v_n_opts], option_index::int) where meal_id = v_meal_id;
      if v_has_src then
        select coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb) into v_lost from public.meal_logs l
         where l.meal_id = v_meal_id and not coalesce(coalesce(l.option_index, 1)::int = any (v_src[1:v_n_opts]), false);
        if jsonb_array_length(v_lost) > 0 then      -- opção removida: a marcação fica guardada na versão
          update public.nutrition_plan_versions v set snapshot = jsonb_set(v.snapshot, '{meals}', (
                   select jsonb_agg(case when e->>'id' = v_meal_id::text then e || jsonb_build_object('marks', v_lost) else e end order by o)
                     from jsonb_array_elements(v.snapshot->'meals') with ordinality t(e, o)))
           where v.patient_id = p_patient_id and v.version = (select max(version) from public.nutrition_plan_versions where patient_id = p_patient_id);
          delete from public.meal_logs l where l.meal_id = v_meal_id and not coalesce(coalesce(l.option_index, 1)::int = any (v_src[1:v_n_opts]), false);
        end if;
        update public.meal_logs set option_index = nullif(array_position(v_src[1:v_n_opts], coalesce(option_index, 1)::int), 1) where meal_id = v_meal_id;
      end if;
    end if;
  end loop;
  return v_plan_id;
end $$;
revoke all on function public.save_nutrition_plan(uuid, text, jsonb, timestamptz, text) from public, anon;
grant execute on function public.save_nutrition_plan(uuid, text, jsonb, timestamptz, text) to authenticated;

create or replace function public.restore_nutrition_plan_version(p_version_id uuid, p_expected_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v public.nutrition_plan_versions; v_plan uuid; v_meals jsonb; v_live uuid[]; e jsonb; o bigint; v_meal uuid; v_old uuid; v_n int;
begin
  select * into v from public.nutrition_plan_versions where id = p_version_id;
  if v.id is null or not private.can_write_discipline(v.patient_id, array['nutricionista']) then
    raise exception 'forbidden: requires nutricionista discipline' using errcode = '42501';
  end if;
  select coalesce(array_agg(ml.id), '{}') into v_live from public.meals ml join public.nutrition_plans np on np.id = ml.nutrition_plan_id where np.patient_id = v.patient_id;
  select coalesce(jsonb_agg(jsonb_build_object('id', t.e->>'id', 'time', t.e->>'time', 'name', t.e->>'name',
           'items', case when jsonb_typeof(t.e->'items') = 'array' then t.e->'items' else '[]'::jsonb end,
           'calories', t.e->'calories', 'notes', coalesce(t.e->>'notes', ''), 'kind', coalesce(t.e->>'kind', 'refeicao'), 'code', coalesce(t.e->>'code', ''), 'dish', coalesce(t.e->>'dish', ''),
           'options', coalesce((select jsonb_agg(jsonb_build_object('code', '', 'name', '') || x order by k) from jsonb_array_elements(t.e->'options') with ordinality q(x, k)), '[]'::jsonb))
         order by t.o), '[]'::jsonb) into v_meals
    from jsonb_array_elements(v.snapshot->'meals') with ordinality t(e, o);
  v_plan := public.save_nutrition_plan(v.patient_id, v.title, v_meals, p_expected_at, coalesce(v.snapshot->'plan'->>'notes', ''));
  update public.nutrition_plans set target_kcal = (v.snapshot->'plan'->>'target_kcal')::numeric, target_protein_g = (v.snapshot->'plan'->>'target_protein_g')::numeric,
         target_carb_g = (v.snapshot->'plan'->>'target_carb_g')::numeric, target_fat_g = (v.snapshot->'plan'->>'target_fat_g')::numeric,
         prep_margin_kcal = (v.snapshot->'plan'->>'prep_margin_kcal')::numeric
   where id = v_plan;

  for e, o in select t.e, t.o from jsonb_array_elements(v.snapshot->'meals') with ordinality t(e, o) loop
    select id into v_meal from public.meals where nutrition_plan_id = v_plan and order_index = o;
    v_old := (e->>'id')::uuid;
    delete from public.meal_option_items where meal_id = v_meal;
    insert into public.meal_option_items
      select (jsonb_populate_record(null::public.meal_option_items, x || jsonb_build_object('meal_id', v_meal, 'id', gen_random_uuid()))).*
        from jsonb_array_elements(e->'option_items') x;
    -- devolve as marcações que tinham sido guardadas quando a refeição (ou opção) saiu
    insert into public.meal_logs
      select (jsonb_populate_record(null::public.meal_logs, l || jsonb_build_object('meal_id', v_meal))).*
        from public.nutrition_plan_versions h, jsonb_array_elements(h.snapshot->'meals') he, jsonb_array_elements(he->'marks') l
       where h.patient_id = v.patient_id and he->>'id' = v_old::text
         and coalesce((l->>'option_index')::int, 1) <= 1 + (select jsonb_array_length(options) from public.meals where id = v_meal)
      on conflict do nothing;
    if not (v_old = any (v_live)) then
      update public.food_entries set meal_id = v_meal where meal_id is null and patient_id = v.patient_id
         and id in (select f::uuid from public.nutrition_plan_versions h, jsonb_array_elements(h.snapshot->'meals') he, jsonb_array_elements_text(he->'food_entry_ids') f
                     where h.patient_id = v.patient_id and he->>'id' = v_old::text);
    end if;
    -- já devolvidas: saem da cópia, para uma restauração futura não ressuscitar marcação que o paciente desfez
    v_n := 1 + (select jsonb_array_length(options) from public.meals where id = v_meal);
    update public.nutrition_plan_versions h set snapshot = jsonb_set(h.snapshot, '{meals}', (
             select jsonb_agg(case when x->>'id' = v_old::text then x || jsonb_build_object('food_entry_ids', '[]'::jsonb, 'marks',
                      coalesce((select jsonb_agg(l) from jsonb_array_elements(x->'marks') l where coalesce((l->>'option_index')::int, 1) > v_n), '[]'::jsonb)) else x end order by k)
               from jsonb_array_elements(h.snapshot->'meals') with ordinality q(x, k)))
     where h.patient_id = v.patient_id and exists (select 1 from jsonb_array_elements(h.snapshot->'meals') x
            where x->>'id' = v_old::text and (x->'marks' <> '[]'::jsonb or x->'food_entry_ids' <> '[]'::jsonb));
  end loop;
  return v_plan;
end $$;
revoke all on function public.restore_nutrition_plan_version(uuid, timestamptz) from public, anon;
grant execute on function public.restore_nutrition_plan_version(uuid, timestamptz) to authenticated;

create or replace function public.save_meal_option_items(p_meal uuid, p_option integer, p_items jsonb) returns integer language plpgsql security definer set search_path = '' as $$
declare v_prev jsonb; v_pat uuid; v_nopts int; v_n int := 0; x jsonb;
begin
  select np.patient_id, 1 + jsonb_array_length(m.options) into v_pat, v_nopts
    from public.meals m join public.nutrition_plans np on np.id = m.nutrition_plan_id where m.id = p_meal;
  if v_pat is null or not private.can_write_discipline(v_pat, array['nutricionista']) or not private.library_clinical_staff(private.patient_clinic(v_pat)) then
    raise exception 'forbidden: requires nutricionista discipline' using errcode = '42501', hint = 'NOT_ALLOWED'; end if;
  if p_option is null or p_option < 1 or p_option > v_nopts then raise exception 'option does not exist' using errcode = '22023', hint = 'OPTION_INVALID'; end if;
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_items, '[]'::jsonb)) > 30 then
    raise exception 'items must be a list of up to 30' using errcode = '22023', hint = 'ITEMS_INVALID'; end if;
  select coalesce(jsonb_agg(to_jsonb(o)), '[]'::jsonb) into v_prev from public.meal_option_items o where o.meal_id = p_meal and o.option_index = p_option;
  delete from public.meal_option_items where meal_id = p_meal and option_index = p_option;
  for x in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_n := v_n + 1;
    insert into public.meal_option_items (meal_id, option_index, position, name, quantity, unit, grams_per_unit, kcal_100g, protein_100g, carb_100g, fat_100g, optional, source, fiber_100g)
    values (p_meal, p_option, v_n, btrim(coalesce(x->>'name', '')), nullif(x->>'quantity', '')::numeric, nullif(btrim(coalesce(x->>'unit', '')), ''), nullif(x->>'grams_per_unit', '')::numeric,
            nullif(x->>'kcal_100g', '')::numeric, nullif(x->>'protein_100g', '')::numeric, nullif(x->>'carb_100g', '')::numeric, nullif(x->>'fat_100g', '')::numeric,
            coalesce((x->>'optional')::boolean, false), nullif(btrim(coalesce(x->>'source', '')), ''),
            -- o simulador não edita fibra: mantém a do alimento de mesmo nome
            coalesce(nullif(x->>'fiber_100g', '')::numeric, (select (o->>'fiber_100g')::numeric from jsonb_array_elements(v_prev) o where lower(o->>'name') = lower(btrim(coalesce(x->>'name', ''))) limit 1)));
  end loop;
  return v_n;
end $$;
revoke all on function public.save_meal_option_items(uuid, integer, jsonb) from public, anon;
grant execute on function public.save_meal_option_items(uuid, integer, jsonb) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
select '20261222200000', '20261222200000_c3428_e4_dieta_base.sql', 'Quadro #3428 C07: recálculo do plano, fibra, observações e complemento diário.', 'C3428'
 where not exists (select 1 from public.schema_migration_log where version = '20261222200000');
