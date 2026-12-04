-- Quadro #2055 · Entrega 4 — Simulador nutricional: uma opção por refeição do plano alimentar, total do dia ESTIMADO (kcal, proteína, carboidrato, gordura) contra a meta do plano, com margem de preparo.
-- Regra (especificacao-v2.txt):
--   · "Meal → MealOption → FoodItem … selecionar exatamente uma por refeição no simulador. Quantidade decimal, unidade e conversão para gramas quando conhecida. Energia declarada não substitui cálculo." (09/P1/NUT, linhas ~395-405)
--     → public.meal_option_items guarda o alimento da opção (quantidade decimal, unidade, gramas por unidade, macros por 100 g). O kcal digitado no plano (meals.calories / options[].calories) NUNCA entra no total: aparece à parte, como "informado".
--   · "Escolher opção 2 exclui opção 1 do total. Café sem quantidade não vira zero. Troca de pão não soma ambos." → só a opção escolhida entra; alimento sem quantidade, sem conversão ou sem macro fica de fora e é listado (counted=false + reason).
--   · "E04 … seleção de refeições, sobremesa, fruta e margem de preparo. Exemplo: 1.785 kcal, 164 g de proteína estimada e margem de 100 kcal" (linha 1214) → refeição de fruta/sobremesa pode ficar de fora (selected = 0);
--     margem de preparo em kcal, SEPARADA do total (total e total + margem), padrão 100 kcal (o exemplo da especificação) até a profissional definir a do plano.
--   · "NUT-04 … Selecionar uma opção por refeição; adicionar itens opcionais e ajustar porções … mostrar faixa entre alternativas e alertar quando dados faltarem. Não somar todas as opções. Evitar mensagens punitivas." (linhas 1395-1420)
--   · "Simulador: valores estimados e margem de preparo" (linha 1660) → o retorno traz notice e todos os números saem como estimativa.
-- Cálculo: UMA função no servidor (private.simulate_day), uma leitura por tabela (planos, refeições, itens), sem N+1. Fonte de cada número: itens de meal_option_items (valores por 100 g digitados pela profissional, campo source);
--   gramas = quantidade (g), quantidade x 1000 (kg) ou quantidade x grams_per_unit (qualquer outra unidade); macro = gramas / 100 x valor por 100 g; total = soma só das opções escolhidas.
-- A simulação NÃO grava nada e não altera o plano (a especificação não pede salvar simulação; decisão: não salvar).
-- Quem lê: o próprio paciente (my_nutrition_simulation) ou equipe CLÍNICA com acesso (patient_nutrition_simulation); Recepção, Financeiro e Estoque não abrem.
-- Quem grava os valores nutricionais e a meta: nutricionista da clínica do paciente (private.can_write_discipline), por RPC.
-- save_nutrition_plan apaga e recria o plano: os valores nutricionais e a meta SÃO REPASSADOS ao plano novo (mesma refeição pelo nome + mesma opção), para editar o texto do plano não zerar o simulador.
-- Reversão: drop das 4 funções public e private.simulate_day; drop table meal_option_items; alter table nutrition_plans drop column target_*, prep_margin_kcal; recriar save_nutrition_plan da 20261030090000.

alter table public.nutrition_plans
  add column if not exists target_kcal numeric(7,1) check (target_kcal is null or (target_kcal > 0 and target_kcal <= 20000)),
  add column if not exists target_protein_g numeric(6,1) check (target_protein_g is null or (target_protein_g >= 0 and target_protein_g <= 2000)),
  add column if not exists target_carb_g numeric(6,1) check (target_carb_g is null or (target_carb_g >= 0 and target_carb_g <= 3000)),
  add column if not exists target_fat_g numeric(6,1) check (target_fat_g is null or (target_fat_g >= 0 and target_fat_g <= 1000)),
  add column if not exists prep_margin_kcal numeric(6,1) check (prep_margin_kcal is null or (prep_margin_kcal >= 0 and prep_margin_kcal <= 1000));

create table if not exists public.meal_option_items (
  id uuid primary key default gen_random_uuid(),
  meal_id uuid not null references public.meals(id) on delete cascade,
  option_index smallint not null check (option_index between 1 and 6),     -- 1 = a própria refeição; 2..6 = meals.options[0..4]
  position int not null default 0,
  name text not null check (btrim(name) <> '' and length(name) <= 120),
  quantity numeric(10,3) check (quantity is null or quantity > 0),          -- decimal; nulo = "sem quantidade" (nunca vira zero)
  unit text check (unit is null or length(unit) <= 30),
  grams_per_unit numeric(10,3) check (grams_per_unit is null or grams_per_unit > 0),   -- conversão para gramas quando conhecida (g por 1 unidade)
  kcal_100g numeric(8,2) check (kcal_100g is null or (kcal_100g >= 0 and kcal_100g <= 1000)),
  protein_100g numeric(7,2) check (protein_100g is null or (protein_100g >= 0 and protein_100g <= 100)),
  carb_100g numeric(7,2) check (carb_100g is null or (carb_100g >= 0 and carb_100g <= 100)),
  fat_100g numeric(7,2) check (fat_100g is null or (fat_100g >= 0 and fat_100g <= 100)),
  optional boolean not null default false,
  source text check (source is null or length(source) <= 80),
  created_at timestamptz not null default now()
);
create index if not exists meal_option_items_meal_idx on public.meal_option_items (meal_id, option_index, position);
alter table public.meal_option_items enable row level security;
revoke all on public.meal_option_items from anon, authenticated;
grant select on public.meal_option_items to authenticated;
drop policy if exists meal_option_items_select on public.meal_option_items;
-- quem lê os valores: o próprio paciente ou a equipe CLÍNICA da clínica dele (helper definer: não depende do que a pessoa enxerga em meals)
create or replace function private.can_read_meal_nutrition(p_meal uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.meals m join public.nutrition_plans np on np.id = m.nutrition_plan_id
                  where m.id = p_meal and private.can_access_patient(np.patient_id)
                    and (private.is_self_patient(np.patient_id) or private.library_clinical_staff(private.patient_clinic(np.patient_id)))) $$;
revoke all on function private.can_read_meal_nutrition(uuid) from public, anon;
grant execute on function private.can_read_meal_nutrition(uuid) to authenticated;
create policy meal_option_items_select on public.meal_option_items for select to authenticated using (private.can_read_meal_nutrition(meal_id));

-- ─────────── Cálculo (uma chamada) ───────────
create or replace function private.simulate_day(p_patient uuid, p_sel jsonb, p_margin numeric) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_plan record; v_sel jsonb := coalesce(p_sel, '{}'::jsonb); v_opt jsonb; v_optional text[];
  v_margin numeric; v_msrc text; v_res jsonb; v_tot jsonb; v_kcal numeric; v_k jsonb; v_status text;
begin
  select np.id, np.title, np.target_kcal, np.target_protein_g, np.target_carb_g, np.target_fat_g, np.prep_margin_kcal into v_plan
    from public.nutrition_plans np where np.patient_id = p_patient order by np.created_at desc limit 1;
  if not found then return jsonb_build_object('has_plan', false); end if;
  if jsonb_typeof(v_sel) <> 'object' then raise exception 'selection must be an object' using errcode = '22023', hint = 'SELECTION_INVALID'; end if;
  v_opt := coalesce(v_sel->'options', '{}'::jsonb);
  if jsonb_typeof(v_opt) <> 'object' or jsonb_typeof(coalesce(v_sel->'optional', '[]'::jsonb)) <> 'array' then
    raise exception 'selection format is invalid' using errcode = '22023', hint = 'SELECTION_INVALID'; end if;
  if exists (select 1 from jsonb_each(v_opt) e where e.key !~ '^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$' or jsonb_typeof(e.value) <> 'number' or e.value::text !~ '^[0-9]$') then
    raise exception 'selection format is invalid' using errcode = '22023', hint = 'SELECTION_INVALID'; end if;
  v_optional := array(select jsonb_array_elements_text(coalesce(v_sel->'optional', '[]'::jsonb)));
  if p_margin is not null and (p_margin < 0 or p_margin > 1000) then raise exception 'margin out of range' using errcode = '22023', hint = 'MARGIN_INVALID'; end if;
  v_margin := coalesce(p_margin, v_plan.prep_margin_kcal, 100);
  v_msrc := case when p_margin is not null then 'simulacao' when v_plan.prep_margin_kcal is not null then 'plano' else 'padrao' end;

  -- cada refeição escolhida tem que ser deste plano, com opção existente; só fruta/sobremesa pode ficar de fora (0)
  if exists (
    select 1 from jsonb_each_text(v_opt) e
     where not exists (select 1 from public.meals ml where ml.nutrition_plan_id = v_plan.id and ml.id::text = lower(e.key)
                         and (e.value::int between 1 and 1 + jsonb_array_length(ml.options)
                              or (e.value::int = 0 and lower(coalesce(ml.name, '')) ~ '(fruta|sobremesa)')))) then
    raise exception 'meal or option is not part of this plan' using errcode = '22023', hint = 'OPTION_INVALID'; end if;

  with
  m as (
    select ml.id, ml.name, ml.time, ml.order_index, ml.calories, ml.items, ml.options, 1 + jsonb_array_length(ml.options) as n_opts,
           (lower(coalesce(ml.name, '')) ~ '(fruta|sobremesa)') as can_skip,
           coalesce((select e.value::int from jsonb_each_text(v_opt) e where lower(e.key) = ml.id::text), 1) as sel
      from public.meals ml where ml.nutrition_plan_id = v_plan.id),
  it as (
    select i.*, (i.optional and not (i.id::text = any (v_optional))) as skipped_optional,
           case when lower(btrim(coalesce(i.unit, ''))) in ('g', 'gr', 'grama', 'gramas') then i.quantity
                when lower(btrim(coalesce(i.unit, ''))) in ('kg', 'quilo', 'quilos') then i.quantity * 1000
                else i.quantity * i.grams_per_unit end as grams
      from public.meal_option_items i where i.meal_id in (select id from m)),
  itc as (
    select it.*, (it.grams is not null and it.kcal_100g is not null and it.protein_100g is not null and it.carb_100g is not null and it.fat_100g is not null) as ok,
           case when it.quantity is null then 'sem_quantidade' when it.grams is null then 'sem_conversao' else 'sem_macros' end as why,
           round(it.grams * it.kcal_100g / 100, 1) as kcal, round(it.grams * it.protein_100g / 100, 1) as protein,
           round(it.grams * it.carb_100g / 100, 1) as carb, round(it.grams * it.fat_100g / 100, 1) as fat
      from it),
  opts as (
    select m.id as meal_id, g.idx,
           case when g.idx = 1 then to_jsonb(coalesce(m.items, '{}'::text[])) else coalesce(m.options->(g.idx - 2)->'items', '[]'::jsonb) end as text_items,
           case when g.idx = 1 then m.calories::numeric else nullif(m.options->(g.idx - 2)->>'calories', '')::numeric end as declared_kcal
      from m cross join lateral generate_series(1, m.n_opts) g(idx)),
  oj as (
    select o.*, coalesce(s.items, '[]'::jsonb) as items, coalesce(s.n_counted, 0) as n_counted, coalesce(s.n_missing, 0) as n_missing,
           s.kcal, s.protein, s.carb, s.fat
      from opts o left join lateral (
        select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'quantity', c.quantity, 'unit', c.unit, 'optional', c.optional,
                 'counted', c.ok, 'included', c.ok and not c.skipped_optional, 'reason', case when c.ok then null else c.why end,
                 'grams', c.grams, 'grams_per_unit', c.grams_per_unit, 'kcal_100g', c.kcal_100g, 'protein_100g', c.protein_100g, 'carb_100g', c.carb_100g, 'fat_100g', c.fat_100g,
                 'kcal', case when c.ok then c.kcal end, 'protein_g', case when c.ok then c.protein end,
                 'carb_g', case when c.ok then c.carb end, 'fat_g', case when c.ok then c.fat end, 'source', c.source) order by c.position, c.id) as items,
               (count(*) filter (where c.ok and not c.skipped_optional))::int as n_counted,
               (count(*) filter (where not c.ok and not c.skipped_optional))::int as n_missing,
               sum(c.kcal) filter (where c.ok and not c.skipped_optional) as kcal, sum(c.protein) filter (where c.ok and not c.skipped_optional) as protein,
               sum(c.carb) filter (where c.ok and not c.skipped_optional) as carb, sum(c.fat) filter (where c.ok and not c.skipped_optional) as fat
          from itc c where c.meal_id = o.meal_id and c.option_index = o.idx) s on true),
  chosen as (select m.id, m.name, m.sel, oj.n_counted, oj.n_missing, oj.kcal, oj.protein, oj.carb, oj.fat from m left join oj on oj.meal_id = m.id and oj.idx = m.sel where m.sel <> 0)
  select jsonb_build_object(
      'meals', coalesce((select jsonb_agg(jsonb_build_object('meal_id', m.id, 'name', m.name, 'time', m.time, 'can_skip', m.can_skip, 'selected', m.sel,
          'range_kcal', (select case when count(*) filter (where x.n_counted > 0 and x.n_missing = 0) > 0 then jsonb_build_object('min', min(x.kcal) filter (where x.n_counted > 0 and x.n_missing = 0), 'max', max(x.kcal) filter (where x.n_counted > 0 and x.n_missing = 0)) end from oj x where x.meal_id = m.id),
          'options', (select jsonb_agg(jsonb_build_object('index', x.idx, 'text_items', x.text_items, 'declared_kcal', x.declared_kcal, 'items', x.items,
                        'counted_items', x.n_counted, 'missing_items', x.n_missing, 'kcal', x.kcal, 'protein_g', x.protein, 'carb_g', x.carb, 'fat_g', x.fat) order by x.idx) from oj x where x.meal_id = m.id))
          order by m.order_index, m.id) from m), '[]'::jsonb),
      'total', (select jsonb_build_object('counted_items', coalesce(sum(c.n_counted), 0)::int, 'missing_items', coalesce(sum(c.n_missing), 0)::int,
                  'kcal', case when coalesce(sum(c.n_counted), 0) > 0 then round(sum(coalesce(c.kcal, 0)), 1) end,
                  'protein_g', case when coalesce(sum(c.n_counted), 0) > 0 then round(sum(coalesce(c.protein, 0)), 1) end,
                  'carb_g', case when coalesce(sum(c.n_counted), 0) > 0 then round(sum(coalesce(c.carb, 0)), 1) end,
                  'fat_g', case when coalesce(sum(c.n_counted), 0) > 0 then round(sum(coalesce(c.fat, 0)), 1) end,
                  'complete', coalesce(bool_and(c.n_counted > 0 and c.n_missing = 0), false),
                  'incomplete_meals', coalesce(jsonb_agg(c.name order by c.id) filter (where c.n_counted = 0 or c.n_missing > 0), '[]'::jsonb)) from chosen c))
    into v_res;
  v_tot := v_res->'total';
  v_kcal := (v_tot->>'kcal')::numeric;
  v_tot := v_tot || jsonb_build_object('kcal_with_margin', case when v_kcal is not null then round(v_kcal + v_margin, 1) end);
  if v_plan.target_kcal is null or v_kcal is null then v_status := case when v_plan.target_kcal is null then 'sem_meta' else 'sem_total' end;
  elsif v_plan.target_kcal between v_kcal and v_kcal + v_margin then v_status := 'dentro';
  elsif v_kcal > v_plan.target_kcal then v_status := 'acima';
  else v_status := 'abaixo'; end if;
  v_k := jsonb_build_object('status', v_status,
    'kcal_diff_min', case when v_kcal is not null and v_plan.target_kcal is not null then round(v_kcal - v_plan.target_kcal, 1) end,
    'kcal_diff_max', case when v_kcal is not null and v_plan.target_kcal is not null then round(v_kcal + v_margin - v_plan.target_kcal, 1) end,
    'protein_g_diff', case when v_tot->>'protein_g' is not null and v_plan.target_protein_g is not null then round((v_tot->>'protein_g')::numeric - v_plan.target_protein_g, 1) end,
    'carb_g_diff', case when v_tot->>'carb_g' is not null and v_plan.target_carb_g is not null then round((v_tot->>'carb_g')::numeric - v_plan.target_carb_g, 1) end,
    'fat_g_diff', case when v_tot->>'fat_g' is not null and v_plan.target_fat_g is not null then round((v_tot->>'fat_g')::numeric - v_plan.target_fat_g, 1) end);
  return jsonb_build_object('has_plan', true, 'plan_id', v_plan.id, 'title', v_plan.title,
    'target', jsonb_build_object('kcal', v_plan.target_kcal, 'protein_g', v_plan.target_protein_g, 'carb_g', v_plan.target_carb_g, 'fat_g', v_plan.target_fat_g),
    'margin', jsonb_build_object('kcal', v_margin, 'source', v_msrc),
    'meals', v_res->'meals', 'total', v_tot, 'vs_target', v_k,
    'notice', 'Valores estimados: somam só a opção escolhida em cada refeição, com os valores por 100 g cadastrados. Alimento sem quantidade, conversão ou informação nutricional fica de fora do total. A margem de preparo (óleo, temperos, sobras) vem à parte, em kcal.');
end $$;

create or replace function public.my_nutrition_simulation(p_selection jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_pat uuid := private.current_patient_id();
begin
  if v_pat is null then raise exception 'only patients use this' using errcode = '42501', hint = 'NOT_PATIENT'; end if;
  return private.simulate_day(v_pat, p_selection, null);
end $$;

create or replace function public.patient_nutrition_simulation(p_patient uuid, p_selection jsonb default '{}'::jsonb, p_margin_kcal numeric default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if p_patient is null or not private.can_access_patient(p_patient) or not private.library_clinical_staff(private.patient_clinic(p_patient)) then
    raise exception 'not allowed to read this patient' using errcode = '42501', hint = 'NOT_ALLOWED'; end if;
  return private.simulate_day(p_patient, p_selection, p_margin_kcal);
end $$;

-- ─────────── Gravação (nutricionista) ───────────
create or replace function public.save_meal_option_items(p_meal uuid, p_option integer, p_items jsonb) returns integer language plpgsql security definer set search_path = '' as $$
declare v_pat uuid; v_nopts int; v_n int := 0; x jsonb;
begin
  select np.patient_id, 1 + jsonb_array_length(m.options) into v_pat, v_nopts
    from public.meals m join public.nutrition_plans np on np.id = m.nutrition_plan_id where m.id = p_meal;
  if v_pat is null or not private.can_write_discipline(v_pat, array['nutricionista']) or not private.library_clinical_staff(private.patient_clinic(v_pat)) then
    raise exception 'forbidden: requires nutricionista discipline' using errcode = '42501', hint = 'NOT_ALLOWED'; end if;
  if p_option is null or p_option < 1 or p_option > v_nopts then raise exception 'option does not exist' using errcode = '22023', hint = 'OPTION_INVALID'; end if;
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_items, '[]'::jsonb)) > 30 then
    raise exception 'items must be a list of up to 30' using errcode = '22023', hint = 'ITEMS_INVALID'; end if;
  delete from public.meal_option_items where meal_id = p_meal and option_index = p_option;
  for x in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_n := v_n + 1;
    insert into public.meal_option_items (meal_id, option_index, position, name, quantity, unit, grams_per_unit, kcal_100g, protein_100g, carb_100g, fat_100g, optional, source)
    values (p_meal, p_option, v_n, btrim(coalesce(x->>'name', '')), nullif(x->>'quantity', '')::numeric, nullif(btrim(coalesce(x->>'unit', '')), ''), nullif(x->>'grams_per_unit', '')::numeric,
            nullif(x->>'kcal_100g', '')::numeric, nullif(x->>'protein_100g', '')::numeric, nullif(x->>'carb_100g', '')::numeric, nullif(x->>'fat_100g', '')::numeric,
            coalesce((x->>'optional')::boolean, false), nullif(btrim(coalesce(x->>'source', '')), ''));
  end loop;
  return v_n;
end $$;

create or replace function public.set_nutrition_targets(p_patient uuid, p_kcal numeric, p_protein numeric, p_carb numeric, p_fat numeric, p_margin numeric) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_patient is null or not private.can_write_discipline(p_patient, array['nutricionista']) or not private.library_clinical_staff(private.patient_clinic(p_patient)) then
    raise exception 'forbidden: requires nutricionista discipline' using errcode = '42501', hint = 'NOT_ALLOWED'; end if;
  update public.nutrition_plans set target_kcal = p_kcal, target_protein_g = p_protein, target_carb_g = p_carb, target_fat_g = p_fat, prep_margin_kcal = p_margin
   where id = (select id from public.nutrition_plans where patient_id = p_patient order by created_at desc limit 1);
  if not found then raise exception 'patient has no nutrition plan' using errcode = '22023', hint = 'NO_PLAN'; end if;
end $$;

-- ─────────── Editar o plano mantém os valores nutricionais e a meta ───────────
create or replace function public.save_nutrition_plan(p_patient_id uuid, p_title text, p_meals jsonb default '[]'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_plan_id uuid; v_prof uuid; m jsonb; i int := 0; v_opts jsonb; v_keep jsonb; v_old record;
begin
  if not private.can_write_discipline(p_patient_id, array['nutricionista']) then raise exception 'forbidden: requires nutricionista discipline' using errcode = '42501'; end if;
  if btrim(coalesce(p_title,'')) = '' then raise exception 'title required' using errcode = '22023'; end if;
  select pr.id into v_prof from public.professionals pr where pr.profile_id = private.current_profile_id() and pr.clinic_id = (select clinic_id from public.patients where id = p_patient_id) limit 1;
  -- guarda meta e valores nutricionais do plano atual (chave: nome da refeição + ordem entre as de mesmo nome) antes de apagar
  select np.target_kcal, np.target_protein_g, np.target_carb_g, np.target_fat_g, np.prep_margin_kcal into v_old
    from public.nutrition_plans np where np.patient_id = p_patient_id order by np.created_at desc limit 1;
  select coalesce(jsonb_agg((to_jsonb(it) - 'id' - 'meal_id' - 'created_at') || jsonb_build_object('k', mm.k, 'rn', mm.rn)), '[]'::jsonb) into v_keep
    from (select ml.id, lower(btrim(coalesce(ml.name, ''))) as k, row_number() over (partition by lower(btrim(coalesce(ml.name, ''))) order by ml.order_index, ml.id) as rn
            from public.meals ml where ml.nutrition_plan_id = (select np.id from public.nutrition_plans np where np.patient_id = p_patient_id order by np.created_at desc limit 1)) mm
    join public.meal_option_items it on it.meal_id = mm.id;
  delete from public.nutrition_plans where patient_id = p_patient_id;
  insert into public.nutrition_plans (patient_id, professional_id, title, status, target_kcal, target_protein_g, target_carb_g, target_fat_g, prep_margin_kcal)
  values (p_patient_id, v_prof, btrim(p_title), 'active', v_old.target_kcal, v_old.target_protein_g, v_old.target_carb_g, v_old.target_fat_g, v_old.prep_margin_kcal) returning id into v_plan_id;
  for m in select value from jsonb_array_elements(coalesce(p_meals,'[]'::jsonb)) loop
    i := i + 1;
    select coalesce(jsonb_agg(jsonb_build_object('items', o.items, 'calories', o.cal) order by o.ord), '[]'::jsonb) into v_opts
    from (
      select ord,
             (select coalesce(jsonb_agg(btrim(x)) filter (where btrim(x) <> ''), '[]'::jsonb) from jsonb_array_elements_text(coalesce(op->'items','[]'::jsonb)) x) as items,
             (op->>'calories')::int as cal
      from jsonb_array_elements(case when jsonb_typeof(m->'options') = 'array' then m->'options' else '[]'::jsonb end) with ordinality as t(op, ord)
    ) o
    where jsonb_array_length(o.items) > 0;
    insert into public.meals (nutrition_plan_id, time, name, items, calories, order_index, options)
    values (v_plan_id, m->>'time', m->>'name', coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(m->'items','[]'::jsonb)) x), '{}'), (m->>'calories')::int, i, v_opts);
  end loop;
  insert into public.meal_option_items (meal_id, option_index, position, name, quantity, unit, grams_per_unit, kcal_100g, protein_100g, carb_100g, fat_100g, optional, source)
  select nm.id, (k->>'option_index')::smallint, (k->>'position')::int, k->>'name', (k->>'quantity')::numeric, k->>'unit', (k->>'grams_per_unit')::numeric,
         (k->>'kcal_100g')::numeric, (k->>'protein_100g')::numeric, (k->>'carb_100g')::numeric, (k->>'fat_100g')::numeric, (k->>'optional')::boolean, k->>'source'
    from jsonb_array_elements(v_keep) k
    join (select ml.id, lower(btrim(coalesce(ml.name, ''))) as kk, 1 + jsonb_array_length(ml.options) as n_opts,
                 row_number() over (partition by lower(btrim(coalesce(ml.name, ''))) order by ml.order_index, ml.id) as rn
            from public.meals ml where ml.nutrition_plan_id = v_plan_id) nm
      on nm.kk = k->>'k' and nm.rn = (k->>'rn')::int and (k->>'option_index')::int <= nm.n_opts;
  return v_plan_id;
end $$;

revoke all on function private.simulate_day(uuid, jsonb, numeric) from public, anon, authenticated;
revoke all on function public.my_nutrition_simulation(jsonb), public.patient_nutrition_simulation(uuid, jsonb, numeric), public.save_meal_option_items(uuid, integer, jsonb),
  public.set_nutrition_targets(uuid, numeric, numeric, numeric, numeric, numeric) from public, anon;
grant execute on function public.my_nutrition_simulation(jsonb), public.patient_nutrition_simulation(uuid, jsonb, numeric), public.save_meal_option_items(uuid, integer, jsonb),
  public.set_nutrition_targets(uuid, numeric, numeric, numeric, numeric, numeric) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261204130000', '20261204130000_c2055_e4_simulador.sql', 'C2055-E4: simulador nutricional (uma opção por refeição, total estimado, margem de preparo, meta do plano) e valores nutricionais por opção.', 'C2055-E4')
on conflict (version) do nothing;
