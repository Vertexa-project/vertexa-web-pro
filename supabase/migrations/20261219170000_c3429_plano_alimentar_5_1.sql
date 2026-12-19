-- =====================================================================================
-- VERTEXA — Quadro #3429: Plano alimentar 5.1 (app do paciente) — lado servidor.
-- ADITIVA e idempotente (pode rodar 2x). Não apaga nem renomeia nada que já existe; só acrescenta colunas, tabelas, funções e dois jobs.
--
-- O que o guia da cliente pedia já existia com outro nome, então NÃO se criam meal_plan_* nem food_logs:
--   meal_plan_meals = public.meals (+ code, dish)      meal_plan_options = opção 1 = a própria linha; 2+ = meals.options[] (jsonb, chaves novas code e name, sem DDL)
--   meal_plan_items = public.meal_option_items          food_logs = public.meal_logs (+ portion) e public.food_entries (+ meal_id, kcal_min/max, confirmed_by_patient)
--   foods = public.food_catalog (+ TBCA/rotulo_medio)   food_aliases e food_units = NOVAS
--
-- O que muda:
--   1) meals.code/dish; meal_logs.portion (0 = Pulei, 0.5, 1, 1.5; padrão 1); food_entries.meal_id/kcal_min/kcal_max/confirmed_by_patient e source ampliado (texto, foto, rotulo, codigo).
--   2) Desfazer recuperável: meal_logs_trash / food_entries_trash + gatilho BEFORE DELETE (o app continua apagando a linha; a cópia fica com deleted_at). Sem cópia quando o paciente inteiro é apagado (LGPD).
--   3) Calculadora: food_aliases (alias_norm único → alimento), food_units (medida caseira → gramas; food_id nulo = genérica), food_catalog aceita source 'TBCA' e 'rotulo_medio'
--      e recebe os alimentos que faltam na TACO (valores de referência no cabeçalho de supabase/functions/_shared/foodcalc/seed.ts). O bloco SEED abaixo é GERADO por esse arquivo (um teste confere).
--   4) Estimativa por foto: food_estimate_cache (SHA-256 da imagem → reconhecimento; sem acesso direto de usuário) e limite próprio de 8 fotos/dia (food_estimate_take_photo; o contador de texto, 30/dia, não muda).
--   5) save_nutrition_plan grava code/dish, options[].code/name e os itens de TODAS as opções (meal_option_items) vindos do JSON; sem essas chaves (editor antigo) herda do plano anterior (mesma refeição por nome+ordem).
--   6) private.food_diary multiplica o plano seguido pela porção (0 = Pulei, 0 kcal) e devolve, em cada refeição do plano, portion, code, dish e source 'plano'; em cada registro livre, source, meal_id, kcal_min/max, confirmed_by_patient.
--   7) Retenção de 90 dias: cron diário apaga cache e lixeiras antigos (SQL) e chama a função vertexa-food-photo-purge, que remove as FOTOS do bucket food-photos pela API do Storage.
--
-- Rollback (nesta ordem; os dados novos somem, os antigos ficam):
--   select cron.unschedule('c3429-food-retention'); select cron.unschedule('c3429-food-photo-purge');
--   drop function if exists private.c3429_food_retention(), private.invoke_food_photo_purge(), public.food_photos_expired(int, int), public.food_estimate_take_photo(uuid, int);
--   drop trigger if exists meal_logs_trash_bd on public.meal_logs; drop trigger if exists food_entries_trash_bd on public.food_entries;
--   drop function if exists private.meal_logs_to_trash(), private.food_entries_to_trash();
--   drop table if exists public.meal_logs_trash, public.food_entries_trash, public.food_estimate_cache, public.food_units, public.food_aliases;
--   delete from public.food_catalog where source in ('TBCA', 'rotulo_medio');
--   alter table public.food_catalog drop constraint if exists food_catalog_source_check; alter table public.food_catalog add constraint food_catalog_source_check check (source in ('TACO', 'rotulo', 'biblioteca'));
--   alter table public.food_estimate_usage drop column if exists photo_n;
--   alter table public.food_entries drop constraint if exists food_entries_source_check; alter table public.food_entries add constraint food_entries_source_check check (source in ('manual', 'estimativa_exemplo', 'ia'));
--   alter table public.food_entries drop column if exists meal_id, drop column if exists kcal_min, drop column if exists kcal_max, drop column if exists confirmed_by_patient;
--   alter table public.meal_logs drop column if exists portion; alter table public.meals drop column if exists code, drop column if exists dish;
--   recriar private.food_diary (20261210130000) e public.save_nutrition_plan (20261204130000); delete from public.schema_migration_log where version = '20261219170000';
-- =====================================================================================

-- ─────────────────────────────── 1) colunas
alter table public.meals
  add column if not exists code text check (code is null or (btrim(code) <> '' and length(code) <= 12)),
  add column if not exists dish text check (dish is null or (btrim(dish) <> '' and length(dish) <= 120));

alter table public.meal_logs
  add column if not exists portion numeric(2,1) not null default 1;
alter table public.meal_logs drop constraint if exists meal_logs_portion_check;
alter table public.meal_logs add constraint meal_logs_portion_check check (portion in (0, 0.5, 1, 1.5));

alter table public.food_entries
  add column if not exists meal_id uuid references public.meals(id) on delete set null,
  add column if not exists kcal_min numeric(7,1) check (kcal_min is null or (kcal_min >= 0 and kcal_min <= 20000)),
  add column if not exists kcal_max numeric(7,1) check (kcal_max is null or (kcal_max >= 0 and kcal_max <= 20000)),
  add column if not exists confirmed_by_patient boolean not null default true;
alter table public.food_entries drop constraint if exists food_entries_range_check;
alter table public.food_entries add constraint food_entries_range_check check (kcal_min is null or kcal_max is null or kcal_min <= kcal_max);
alter table public.food_entries drop constraint if exists food_entries_source_check;
alter table public.food_entries add constraint food_entries_source_check check (source in ('manual', 'estimativa_exemplo', 'ia', 'texto', 'foto', 'rotulo', 'codigo'));
create index if not exists food_entries_meal_idx on public.food_entries (meal_id) where meal_id is not null;

-- ─────────────────────────────── 2) lixeira do "Desfazer"
create table if not exists public.meal_logs_trash (
  trash_id uuid primary key default gen_random_uuid(),
  id uuid not null,
  patient_id uuid not null references public.patients(id) on delete cascade,
  meal_id uuid not null,
  consumed_on date not null,
  consumed_at timestamptz,
  source text,
  option_index smallint,
  portion numeric(2,1) not null default 1,
  deleted_at timestamptz not null default now(),
  deleted_by uuid
);
create index if not exists meal_logs_trash_patient_idx on public.meal_logs_trash (patient_id, deleted_at desc);

create table if not exists public.food_entries_trash (
  trash_id uuid primary key default gen_random_uuid(),
  id uuid not null,
  patient_id uuid not null references public.patients(id) on delete cascade,
  eaten_on date not null,
  meal_slot text,
  eaten_time time,
  note text,
  photo_path text,
  items jsonb not null default '[]'::jsonb,
  kcal numeric(7,1) not null default 0,
  protein_g numeric(6,1) not null default 0,
  carb_g numeric(6,1) not null default 0,
  fat_g numeric(6,1) not null default 0,
  source text,
  meal_id uuid,
  kcal_min numeric(7,1),
  kcal_max numeric(7,1),
  confirmed_by_patient boolean not null default true,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz not null default now(),
  deleted_by uuid
);
create index if not exists food_entries_trash_patient_idx on public.food_entries_trash (patient_id, deleted_at desc);

alter table public.meal_logs_trash enable row level security;
alter table public.food_entries_trash enable row level security;
revoke all on public.meal_logs_trash, public.food_entries_trash from anon, authenticated;
grant select on public.meal_logs_trash, public.food_entries_trash to authenticated;
drop policy if exists meal_logs_trash_select on public.meal_logs_trash;
create policy meal_logs_trash_select on public.meal_logs_trash for select to authenticated using (private.can_read_food_diary(patient_id));
drop policy if exists food_entries_trash_select on public.food_entries_trash;
create policy food_entries_trash_select on public.food_entries_trash for select to authenticated using (private.can_read_food_diary(patient_id));

-- Copia a linha antes de apagar. Se o paciente está sendo apagado (cascata), não copia: apagar a pessoa apaga os dados dela.
create or replace function private.meal_logs_to_trash() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.patients p where p.id = old.patient_id) then
    insert into public.meal_logs_trash (id, patient_id, meal_id, consumed_on, consumed_at, source, option_index, portion, deleted_by)
    values (old.id, old.patient_id, old.meal_id, old.consumed_on, old.consumed_at, old.source, old.option_index, old.portion, private.current_profile_id());
  end if;
  return old;
end $$;
create or replace function private.food_entries_to_trash() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.patients p where p.id = old.patient_id) then
    insert into public.food_entries_trash (id, patient_id, eaten_on, meal_slot, eaten_time, note, photo_path, items, kcal, protein_g, carb_g, fat_g, source, meal_id, kcal_min, kcal_max, confirmed_by_patient, created_at, updated_at, deleted_by)
    values (old.id, old.patient_id, old.eaten_on, old.meal_slot, old.eaten_time, old.note, old.photo_path, old.items, old.kcal, old.protein_g, old.carb_g, old.fat_g, old.source, old.meal_id, old.kcal_min, old.kcal_max, old.confirmed_by_patient, old.created_at, old.updated_at, private.current_profile_id());
  end if;
  return old;
end $$;
revoke all on function private.meal_logs_to_trash(), private.food_entries_to_trash() from public, anon, authenticated;
drop trigger if exists meal_logs_trash_bd on public.meal_logs;
create trigger meal_logs_trash_bd before delete on public.meal_logs for each row execute function private.meal_logs_to_trash();
drop trigger if exists food_entries_trash_bd on public.food_entries;
create trigger food_entries_trash_bd before delete on public.food_entries for each row execute function private.food_entries_to_trash();

-- ─────────────────────────────── 3) calculadora: aliases, medidas, alimentos novos
alter table public.food_catalog drop constraint if exists food_catalog_source_check;
alter table public.food_catalog add constraint food_catalog_source_check check (source in ('TACO', 'rotulo', 'biblioteca', 'TBCA', 'rotulo_medio'));

create table if not exists public.food_aliases (
  id uuid primary key default gen_random_uuid(),
  food_id uuid not null references public.food_catalog(id) on delete cascade,
  alias_norm text not null unique check (btrim(alias_norm) <> '' and length(alias_norm) <= 120),
  created_at timestamptz not null default now()
);
create index if not exists food_aliases_food_idx on public.food_aliases (food_id);

create table if not exists public.food_units (
  id uuid primary key default gen_random_uuid(),
  food_id uuid references public.food_catalog(id) on delete cascade,   -- nulo = medida genérica (qualquer alimento)
  unit_norm text not null check (unit_norm in ('un', 'fatia', 'col_sopa', 'col_cha', 'col_sobremesa', 'xicara', 'copo', 'concha', 'porcao', 'scoop', 'dose', 'pote', 'lata', 'pedaco', 'bife', 'file')),
  grams numeric(8,2) not null check (grams > 0 and grams <= 5000),
  created_at timestamptz not null default now()
);
create unique index if not exists food_units_uniq on public.food_units (coalesce(food_id, '00000000-0000-0000-0000-000000000000'::uuid), unit_norm);

alter table public.food_aliases enable row level security;
alter table public.food_units enable row level security;
revoke all on public.food_aliases, public.food_units from anon, authenticated;
grant select on public.food_aliases, public.food_units to authenticated;
drop policy if exists food_aliases_select on public.food_aliases;
create policy food_aliases_select on public.food_aliases for select to authenticated using (true);
drop policy if exists food_units_select on public.food_units;
create policy food_units_select on public.food_units for select to authenticated using (true);

-- BEGIN SEED (gerado por supabase/functions/_shared/foodcalc/seed.ts — não edite à mão)
insert into public.food_catalog (name, source, kcal_100, protein_100, carb_100, fat_100, grams_per_unit, household_default, base_unit, category)
select v.* from (values
  ('Leite desnatado (TBCA)', 'TBCA', 35, 3.4, 4.9, 0.2, 200, '1 copo (200 ml)', 'ml', 'laticínios'),
  ('Leite integral (TBCA)', 'TBCA', 61, 3.2, 4.7, 3.3, 200, '1 copo (200 ml)', 'ml', 'laticínios'),
  ('Whey protein (rótulo médio)', 'rotulo_medio', 400, 80, 8, 6, 30, '1 scoop (30 g)', 'g', 'suplementos'),
  ('Requeijão light (rótulo médio)', 'rotulo_medio', 170, 9, 5, 12, 20, '1 col. sopa (20 g)', 'g', 'laticínios'),
  ('Farinha panko seca (rótulo médio)', 'rotulo_medio', 367, 11, 76, 1.5, null, null, 'g', 'farináceos'),
  ('Salada mista (genérica)', 'TBCA', 30, 1.5, 6, 0.3, 100, '1 prato de sobremesa (100 g)', 'g', 'hortaliças')
) v(name, source, kcal_100, protein_100, carb_100, fat_100, grams_per_unit, household_default, base_unit, category)
where not exists (select 1 from public.food_catalog c where c.source = v.source and c.name = v.name);

insert into public.food_aliases (food_id, alias_norm)
select f.id, v.alias from (values
  ('arroz', 'T', '3'),
  ('arroz branco', 'T', '3'),
  ('arroz cozido', 'T', '3'),
  ('arroz branco cozido', 'T', '3'),
  ('arroz integral', 'T', '1'),
  ('arroz integral cozido', 'T', '1'),
  ('feijao', 'T', '561'),
  ('feijao cozido', 'T', '561'),
  ('feijao carioca', 'T', '561'),
  ('feijao carioca cozido', 'T', '561'),
  ('feijao preto cozido', 'T', '567'),
  ('frango', 'T', '410'),
  ('frango grelhado', 'T', '410'),
  ('peito de frango', 'T', '410'),
  ('peito de frango grelhado', 'T', '410'),
  ('frango pronto', 'T', '410'),
  ('file de frango grelhado', 'T', '410'),
  ('frango desfiado', 'T', '408'),
  ('frango desfiado cozido', 'T', '408'),
  ('patinho moido cozido', 'T', '377'),
  ('patinho moido', 'T', '377'),
  ('patinho', 'T', '377'),
  ('carne magra', 'T', '377'),
  ('carne bovina magra', 'T', '377'),
  ('carne moida', 'T', '377'),
  ('carne moida magra', 'T', '377'),
  ('ovo', 'T', '488'),
  ('ovos', 'T', '488'),
  ('ovo cozido', 'T', '488'),
  ('ovo para empanar', 'T', '488'),
  ('ovo inteiro', 'T', '488'),
  ('clara', 'T', '486'),
  ('claras', 'T', '486'),
  ('clara de ovo', 'T', '486'),
  ('pao integral', 'T', '52'),
  ('pao de forma integral', 'T', '52'),
  ('pao frances', 'T', '53'),
  ('pao', 'T', '53'),
  ('banana', 'T', '182'),
  ('aveia', 'T', '7'),
  ('aveia em flocos', 'T', '7'),
  ('iogurte', 'T', '448'),
  ('iogurte natural', 'T', '448'),
  ('maca', 'T', '222'),
  ('mamao', 'T', '225'),
  ('tomate', 'T', '157'),
  ('queijo minas', 'T', '461'),
  ('queijo minas frescal', 'T', '461'),
  ('queijo mucarela', 'T', '463'),
  ('queijo mussarela', 'T', '463'),
  ('batata cozida', 'T', '91'),
  ('batata inglesa cozida', 'T', '91'),
  ('batata doce', 'T', '88'),
  ('batata doce cozida', 'T', '88'),
  ('azeite', 'T', '260'),
  ('azeite de oliva', 'T', '260'),
  ('castanha', 'T', '588'),
  ('castanhas', 'T', '588'),
  ('castanha de caju', 'T', '588'),
  ('castanha do para', 'T', '589'),
  ('amendoim', 'T', '558'),
  ('amendoim torrado', 'T', '558'),
  ('legumes', 'T', '546'),
  ('legumes cozidos', 'T', '546'),
  ('legumes variados', 'T', '546'),
  ('cenoura', 'T', '110'),
  ('brocolis', 'T', '100'),
  ('alface', 'T', '79'),
  ('abobrinha', 'T', '70'),
  ('salada', 'N', 'Salada mista (genérica)'),
  ('salada mista', 'N', 'Salada mista (genérica)'),
  ('tomate e folhas', 'N', 'Salada mista (genérica)'),
  ('folhas verdes', 'N', 'Salada mista (genérica)'),
  ('leite desnatado', 'N', 'Leite desnatado (TBCA)'),
  ('leite', 'N', 'Leite integral (TBCA)'),
  ('leite integral', 'N', 'Leite integral (TBCA)'),
  ('whey', 'N', 'Whey protein (rótulo médio)'),
  ('whey protein', 'N', 'Whey protein (rótulo médio)'),
  ('proteina em po', 'N', 'Whey protein (rótulo médio)'),
  ('requeijao', 'N', 'Requeijão light (rótulo médio)'),
  ('requeijao light', 'N', 'Requeijão light (rótulo médio)'),
  ('panko', 'N', 'Farinha panko seca (rótulo médio)'),
  ('panko seca', 'N', 'Farinha panko seca (rótulo médio)'),
  ('farinha panko', 'N', 'Farinha panko seca (rótulo médio)'),
  ('farinha panko seca', 'N', 'Farinha panko seca (rótulo médio)')
) v(alias, k, r) join public.food_catalog f on (v.k = 'T' and f.source = 'TACO' and f.taco_number = v.r::int) or (v.k = 'N' and f.source in ('TBCA', 'rotulo_medio') and f.name = v.r)
on conflict (alias_norm) do nothing;

insert into public.food_units (food_id, unit_norm, grams)
select f.id, v.unit, v.grams from (values
  (null, null, 'col_sopa', 15),
  (null, null, 'col_sobremesa', 10),
  (null, null, 'col_cha', 5),
  (null, null, 'xicara', 240),
  (null, null, 'copo', 200),
  ('T', '182', 'un', 86),
  ('T', '488', 'un', 50),
  ('T', '486', 'un', 33),
  ('T', '52', 'fatia', 25),
  ('T', '53', 'un', 50),
  ('T', '222', 'un', 130),
  ('T', '225', 'fatia', 150),
  ('T', '461', 'fatia', 30),
  ('T', '463', 'fatia', 20),
  ('T', '157', 'un', 100),
  ('T', '448', 'pote', 170),
  ('T', '448', 'un', 170),
  ('T', '3', 'col_sopa', 25),
  ('T', '561', 'concha', 80),
  ('T', '7', 'col_sopa', 10),
  ('T', '558', 'col_sopa', 15),
  ('T', '260', 'col_sopa', 13),
  ('T', '260', 'col_cha', 5),
  ('N', 'Leite desnatado (TBCA)', 'copo', 200),
  ('N', 'Leite desnatado (TBCA)', 'xicara', 240),
  ('N', 'Leite integral (TBCA)', 'copo', 200),
  ('N', 'Leite integral (TBCA)', 'xicara', 240),
  ('N', 'Whey protein (rótulo médio)', 'scoop', 30),
  ('N', 'Whey protein (rótulo médio)', 'col_sopa', 15),
  ('N', 'Requeijão light (rótulo médio)', 'col_sopa', 20)
) v(k, r, unit, grams) left join public.food_catalog f on (v.k = 'T' and f.source = 'TACO' and f.taco_number = v.r::int) or (v.k = 'N' and f.source in ('TBCA', 'rotulo_medio') and f.name = v.r)
where (v.k is null or f.id is not null)
  and not exists (select 1 from public.food_units u where u.food_id is not distinct from f.id and u.unit_norm = v.unit);
-- END SEED

-- ─────────────────────────────── 4) estimativa por foto: cache e limite próprio
create table if not exists public.food_estimate_cache (
  patient_id uuid not null references public.patients(id) on delete cascade,
  hash text not null check (length(hash) = 64),
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (patient_id, hash)
);
create index if not exists food_estimate_cache_created_idx on public.food_estimate_cache (created_at);
alter table public.food_estimate_cache enable row level security;
revoke all on public.food_estimate_cache from public, anon, authenticated;   -- só a função de servidor (service_role) lê e grava

alter table public.food_estimate_usage add column if not exists photo_n int not null default 0;

-- Reserva 1 FOTO do dia (fuso de São Paulo), atômica como food_estimate_take. O contador de texto (n) não muda.
create or replace function public.food_estimate_take_photo(p_patient uuid, p_limit int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_day date := (now() at time zone 'America/Sao_Paulo')::date; v_n int;
begin
  if p_patient is null or p_limit is null or p_limit < 1 then raise exception 'invalid arguments' using errcode = '22023'; end if;
  insert into public.food_estimate_usage as u (patient_id, day, n, photo_n) values (p_patient, v_day, 0, 1)
    on conflict (patient_id, day) do update set photo_n = u.photo_n + 1 where u.photo_n < p_limit
    returning u.photo_n into v_n;
  if v_n is null then return jsonb_build_object('allowed', false, 'used', p_limit, 'limit', p_limit); end if;
  return jsonb_build_object('allowed', true, 'used', v_n, 'limit', p_limit);
end $$;
revoke all on function public.food_estimate_take_photo(uuid, int) from public, anon, authenticated;
grant execute on function public.food_estimate_take_photo(uuid, int) to service_role;

-- ─────────────────────────────── 5) salvar o plano: código, prato, nome das opções e itens de todas as opções
create or replace function public.save_nutrition_plan(p_patient_id uuid, p_title text, p_meals jsonb default '[]'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_plan_id uuid; v_prof uuid; m jsonb; i int := 0; v_opts jsonb; v_keep jsonb; v_old record; v_meta jsonb; v_meal_id uuid; v_k text; v_rn int; v_prev jsonb;
  v_code text; v_dish text; v_fresh uuid[] := '{}'; v_n_opts int; v_grp jsonb; v_item jsonb; v_pos int;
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
  -- #3429: código, prato e rótulos das opções do plano atual, para o editor antigo (que não os conhece) não os perder
  select coalesce(jsonb_agg(jsonb_build_object('k', mm.k, 'rn', mm.rn, 'code', mm.code, 'dish', mm.dish, 'options', mm.options)), '[]'::jsonb) into v_meta
    from (select ml.code, ml.dish, ml.options, lower(btrim(coalesce(ml.name, ''))) as k, row_number() over (partition by lower(btrim(coalesce(ml.name, ''))) order by ml.order_index, ml.id) as rn
            from public.meals ml where ml.nutrition_plan_id = (select np.id from public.nutrition_plans np where np.patient_id = p_patient_id order by np.created_at desc limit 1)) mm;
  delete from public.nutrition_plans where patient_id = p_patient_id;
  insert into public.nutrition_plans (patient_id, professional_id, title, status, target_kcal, target_protein_g, target_carb_g, target_fat_g, prep_margin_kcal)
  values (p_patient_id, v_prof, btrim(p_title), 'active', v_old.target_kcal, v_old.target_protein_g, v_old.target_carb_g, v_old.target_fat_g, v_old.prep_margin_kcal) returning id into v_plan_id;
  for m in select value from jsonb_array_elements(coalesce(p_meals,'[]'::jsonb)) loop
    i := i + 1;
    v_k := lower(btrim(coalesce(m->>'name', '')));
    v_rn := 1 + (select count(*) from public.meals where nutrition_plan_id = v_plan_id and lower(btrim(coalesce(name, ''))) = v_k);
    select e into v_prev from jsonb_array_elements(v_meta) e where e->>'k' = v_k and (e->>'rn')::int = v_rn;
    select coalesce(jsonb_agg(
             jsonb_build_object('items', o.items, 'calories', o.cal)
             || case when o.code is not null then jsonb_build_object('code', o.code) else '{}'::jsonb end
             || case when o.nm is not null then jsonb_build_object('name', o.nm) else '{}'::jsonb end
             order by o.ord), '[]'::jsonb) into v_opts
    from (
      select ord,
             (select coalesce(jsonb_agg(btrim(x)) filter (where btrim(x) <> ''), '[]'::jsonb) from jsonb_array_elements_text(coalesce(op->'items','[]'::jsonb)) x) as items,
             (op->>'calories')::int as cal,
             -- chave presente no JSON vale (vazia = sem código); ausente herda do plano anterior, pela posição da opção
             nullif(btrim(case when op ? 'code' then op->>'code' else v_prev->'options'->((ord - 1)::int)->>'code' end), '') as code,
             nullif(btrim(case when op ? 'name' then op->>'name' else v_prev->'options'->((ord - 1)::int)->>'name' end), '') as nm
      from jsonb_array_elements(case when jsonb_typeof(m->'options') = 'array' then m->'options' else '[]'::jsonb end) with ordinality as t(op, ord)
    ) o
    where jsonb_array_length(o.items) > 0;
    v_code := left(nullif(btrim(case when m ? 'code' then m->>'code' else v_prev->>'code' end), ''), 12);
    v_dish := left(nullif(btrim(case when m ? 'dish' then m->>'dish' else v_prev->>'dish' end), ''), 120);
    insert into public.meals (nutrition_plan_id, time, name, items, calories, order_index, options, code, dish)
    values (v_plan_id, m->>'time', m->>'name', coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(m->'items','[]'::jsonb)) x), '{}'), (m->>'calories')::int, i, v_opts, v_code, v_dish)
    returning id into v_meal_id;
    -- itens estruturados de TODAS as opções (option_index 1..N): vêm do JSON (importação) e valem no lugar dos do plano anterior
    if jsonb_typeof(m->'option_items') = 'array' and jsonb_array_length(m->'option_items') > 0 then
      v_n_opts := 1 + jsonb_array_length(v_opts);
      v_fresh := v_fresh || v_meal_id;
      for v_grp in select value from jsonb_array_elements(m->'option_items') loop
        continue when coalesce((v_grp->>'option_index')::int, 0) not between 1 and v_n_opts or coalesce(jsonb_typeof(v_grp->'items'), '') <> 'array';
        v_pos := 0;
        for v_item in select value from jsonb_array_elements(v_grp->'items') limit 30 loop
          continue when btrim(coalesce(v_item->>'name', '')) = '';
          v_pos := v_pos + 1;
          insert into public.meal_option_items (meal_id, option_index, position, name, quantity, unit, grams_per_unit, kcal_100g, protein_100g, carb_100g, fat_100g, optional, source)
          values (v_meal_id, (v_grp->>'option_index')::smallint, v_pos, left(btrim(v_item->>'name'), 120),
                  case when nullif(v_item->>'quantity', '')::numeric > 0 then (v_item->>'quantity')::numeric end, left(nullif(btrim(coalesce(v_item->>'unit', '')), ''), 30),
                  case when nullif(v_item->>'grams_per_unit', '')::numeric > 0 then (v_item->>'grams_per_unit')::numeric end,
                  nullif(v_item->>'kcal_100g', '')::numeric, nullif(v_item->>'protein_100g', '')::numeric, nullif(v_item->>'carb_100g', '')::numeric, nullif(v_item->>'fat_100g', '')::numeric,
                  coalesce((v_item->>'optional')::boolean, false), left(nullif(btrim(coalesce(v_item->>'source', '')), ''), 80));
        end loop;
      end loop;
    end if;
  end loop;
  -- valores nutricionais do plano anterior: só nas refeições que não vieram com itens novos
  insert into public.meal_option_items (meal_id, option_index, position, name, quantity, unit, grams_per_unit, kcal_100g, protein_100g, carb_100g, fat_100g, optional, source)
  select nm.id, (k->>'option_index')::smallint, (k->>'position')::int, k->>'name', (k->>'quantity')::numeric, k->>'unit', (k->>'grams_per_unit')::numeric,
         (k->>'kcal_100g')::numeric, (k->>'protein_100g')::numeric, (k->>'carb_100g')::numeric, (k->>'fat_100g')::numeric, (k->>'optional')::boolean, k->>'source'
    from jsonb_array_elements(v_keep) k
    join (select ml.id, lower(btrim(coalesce(ml.name, ''))) as kk, 1 + jsonb_array_length(ml.options) as n_opts,
                 row_number() over (partition by lower(btrim(coalesce(ml.name, ''))) order by ml.order_index, ml.id) as rn
            from public.meals ml where ml.nutrition_plan_id = v_plan_id and not (ml.id = any (v_fresh))) nm
      on nm.kk = k->>'k' and nm.rn = (k->>'rn')::int and (k->>'option_index')::int <= nm.n_opts;
  return v_plan_id;
end $$;

-- ─────────────────────────────── 6) diário: porção (0 = Pulei), código/prato e origem
create or replace function private.food_diary(p_patient uuid, p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_plan record; v_days jsonb;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'invalid period' using errcode = '22023', hint = 'PERIOD_INVALID'; end if;
  select np.id, np.title, np.target_kcal, np.target_protein_g, np.target_carb_g, np.target_fat_g into v_plan
    from public.nutrition_plans np where np.patient_id = p_patient order by np.created_at desc limit 1;

  with logs as (
    select ml.consumed_on as d, ml.meal_id, coalesce(ml.option_index, 1)::int as opt, ml.portion, m.name, m.time,
           case when coalesce(ml.option_index, 1) = 1 then m.code else nullif(m.options->(ml.option_index - 2)->>'code', '') end as code,
           case when coalesce(ml.option_index, 1) = 1 then m.dish else nullif(m.options->(ml.option_index - 2)->>'name', '') end as dish,
           case when coalesce(ml.option_index, 1) = 1 then m.calories::numeric else nullif(m.options->(ml.option_index - 2)->>'calories', '')::numeric end as declared
      from public.meal_logs ml join public.meals m on m.id = ml.meal_id
     where ml.patient_id = p_patient and ml.consumed_on between p_from and p_to),
  per_meal as (
    select l.*, s.n_ok, s.n_bad, s.kcal, s.protein, s.carb, s.fat
      from logs l left join lateral (
        select count(*) filter (where c.ok)::int as n_ok, count(*) filter (where not c.ok)::int as n_bad,
               sum(c.g * c.kcal_100g / 100) filter (where c.ok) as kcal, sum(c.g * c.protein_100g / 100) filter (where c.ok) as protein,
               sum(c.g * c.carb_100g / 100) filter (where c.ok) as carb, sum(c.g * c.fat_100g / 100) filter (where c.ok) as fat
          from (select i.*, (g.g is not null and i.kcal_100g is not null and i.protein_100g is not null and i.carb_100g is not null and i.fat_100g is not null) as ok, g.g
                  from public.meal_option_items i
                  cross join lateral (select case when lower(btrim(coalesce(i.unit, ''))) in ('g', 'gr', 'grama', 'gramas') then i.quantity
                                                  when lower(btrim(coalesce(i.unit, ''))) in ('kg', 'quilo', 'quilos') then i.quantity * 1000
                                                  else i.quantity * i.grams_per_unit end as g) g
                 where i.meal_id = l.meal_id and i.option_index = l.opt and not i.optional) c) s on true),
  plan_day as (
    select d, (count(*) filter (where portion > 0))::int as meals_done, (count(*) filter (where portion = 0))::int as meals_skipped,
           round(sum(case when n_ok > 0 then kcal else coalesce(declared, 0) end * portion), 1) as kcal,
           round(coalesce(sum(protein * portion) filter (where n_ok > 0), 0), 1) as protein, round(coalesce(sum(carb * portion) filter (where n_ok > 0), 0), 1) as carb, round(coalesce(sum(fat * portion) filter (where n_ok > 0), 0), 1) as fat,
           (count(*) filter (where portion > 0 and (n_ok = 0 or n_bad > 0)))::int as incomplete_meals,
           jsonb_agg(jsonb_build_object('meal_id', meal_id, 'name', name, 'time', time, 'option', opt, 'portion', portion, 'code', code, 'dish', dish, 'source', 'plano',
                                        'kcal', round(case when n_ok > 0 then kcal else declared end * portion, 1)) order by time, name) as meals
      from per_meal group by d),
  free_day as (
    select e.eaten_on as d, (count(*) filter (where e.confirmed_by_patient))::int as n, round(coalesce(sum(e.kcal) filter (where e.confirmed_by_patient), 0), 1) as kcal, round(coalesce(sum(e.protein_g) filter (where e.confirmed_by_patient), 0), 1) as protein,
           round(coalesce(sum(e.carb_g) filter (where e.confirmed_by_patient), 0), 1) as carb, round(coalesce(sum(e.fat_g) filter (where e.confirmed_by_patient), 0), 1) as fat,
           jsonb_agg(jsonb_build_object('id', e.id, 'meal_slot', e.meal_slot, 'meal_id', e.meal_id, 'eaten_time', e.eaten_time, 'note', e.note, 'photo_path', e.photo_path, 'items', e.items,
             'kcal', e.kcal, 'kcal_min', e.kcal_min, 'kcal_max', e.kcal_max, 'protein_g', e.protein_g, 'carb_g', e.carb_g, 'fat_g', e.fat_g, 'source', e.source,
             'confirmed_by_patient', e.confirmed_by_patient, 'created_at', e.created_at) order by e.eaten_time nulls last, e.created_at) as entries
      from public.food_entries e where e.patient_id = p_patient and e.eaten_on between p_from and p_to group by e.eaten_on),
  days as (select coalesce(p.d, f.d) as d, p, f from plan_day p full join free_day f on f.d = p.d)
  select coalesce(jsonb_agg(jsonb_build_object(
      'day', d,
      'plan', jsonb_build_object('meals_done', coalesce((p).meals_done, 0), 'meals_skipped', coalesce((p).meals_skipped, 0), 'kcal', coalesce((p).kcal, 0), 'protein_g', coalesce((p).protein, 0), 'carb_g', coalesce((p).carb, 0), 'fat_g', coalesce((p).fat, 0),
                                'incomplete_meals', coalesce((p).incomplete_meals, 0), 'meals', coalesce((p).meals, '[]'::jsonb)),
      'free', jsonb_build_object('count', coalesce((f).n, 0), 'kcal', coalesce((f).kcal, 0), 'protein_g', coalesce((f).protein, 0), 'carb_g', coalesce((f).carb, 0), 'fat_g', coalesce((f).fat, 0)),
      'total', jsonb_build_object('kcal', round(coalesce((p).kcal, 0) + coalesce((f).kcal, 0), 1), 'protein_g', round(coalesce((p).protein, 0) + coalesce((f).protein, 0), 1),
                                  'carb_g', round(coalesce((p).carb, 0) + coalesce((f).carb, 0), 1), 'fat_g', round(coalesce((p).fat, 0) + coalesce((f).fat, 0), 1)),
      'entries', coalesce((f).entries, '[]'::jsonb)) order by d desc), '[]'::jsonb)
    into v_days from days;

  return jsonb_build_object('has_plan', v_plan.id is not null, 'plan_title', v_plan.title,
    'target', case when v_plan.id is null then null else jsonb_build_object('kcal', v_plan.target_kcal, 'protein_g', v_plan.target_protein_g, 'carb_g', v_plan.target_carb_g, 'fat_g', v_plan.target_fat_g) end,
    'from', p_from, 'to', p_to, 'days', v_days,
    'notice', 'Valores estimados: o plano seguido soma as refeições marcadas como feitas (pela porção: ½, 1 ou 1,5; "pulei" = 0); os registros livres vêm de estimativa e podem ser corrigidos pelo paciente.');
end $$;
revoke all on function private.food_diary(uuid, date, date) from public, anon, authenticated;

-- ─────────────────────────────── 7) retenção de 90 dias
-- Fotos expiradas (lista só para a função de servidor; quem apaga é a função vertexa-food-photo-purge pela API do Storage, que remove o arquivo de verdade).
create or replace function public.food_photos_expired(p_days int default 90, p_limit int default 500) returns table (name text) language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o
   where o.bucket_id = 'food-photos' and o.created_at < now() - make_interval(days => greatest(coalesce(p_days, 90), 1))
   order by o.created_at limit least(greatest(coalesce(p_limit, 500), 1), 1000)
$$;
revoke all on function public.food_photos_expired(int, int) from public, anon, authenticated;
grant execute on function public.food_photos_expired(int, int) to service_role;

-- SQL puro: cache da estimativa e lixeiras (90 dias)
create or replace function private.c3429_food_retention() returns jsonb language plpgsql security definer set search_path = '' as $$
declare a int; b int; c int;
begin
  delete from public.food_estimate_cache where created_at < now() - interval '90 days'; get diagnostics a = row_count;
  delete from public.meal_logs_trash where deleted_at < now() - interval '90 days'; get diagnostics b = row_count;
  delete from public.food_entries_trash where deleted_at < now() - interval '90 days'; get diagnostics c = row_count;
  return jsonb_build_object('cache', a, 'meal_logs_trash', b, 'food_entries_trash', c);
end $$;
revoke all on function private.c3429_food_retention() from public, anon, authenticated, service_role;
grant execute on function private.c3429_food_retention() to postgres;

-- Chamada da função de purga das fotos (mesmo desenho do cron do Asaas: URL e chave só pelo nome no Vault, sem literal)
create or replace function private.invoke_food_photo_purge() returns bigint language plpgsql security definer set search_path = '' as $$
declare v_url text; v_key text; v_request_id bigint;
begin
  select ds.decrypted_secret into v_url from vault.decrypted_secrets ds where ds.name = 'vertexa_project_url' limit 1;
  select ds.decrypted_secret into v_key from vault.decrypted_secrets ds where ds.name = 'vertexa_asaas_processor_cron_key' limit 1;
  v_url := btrim(coalesce(v_url, '')); v_key := btrim(coalesce(v_key, ''));
  if v_url = '' or v_key = '' then raise exception 'invoke_food_photo_purge: vault names missing' using errcode = 'P0001', hint = 'VAULT_NOT_PROVISIONED'; end if;
  select net.http_post(url := v_url || '/functions/v1/vertexa-food-photo-purge', headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', v_key),
                       body := '{}'::jsonb, timeout_milliseconds := 120000) into v_request_id;
  return v_request_id;
end $$;
revoke all on function private.invoke_food_photo_purge() from public, anon, authenticated, service_role;
grant execute on function private.invoke_food_photo_purge() to postgres;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('c3429-food-retention', '20 6 * * *', $job$select private.c3429_food_retention();$job$);        -- 03:20 America/Sao_Paulo
    perform cron.schedule('c3429-food-photo-purge', '40 6 * * *', $job$select private.invoke_food_photo_purge();$job$);   -- 03:40 America/Sao_Paulo
  end if;
end $cron$;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261219170000', '20261219170000_c3429_plano_alimentar_5_1.sql',
  'Quadro #3429: plano alimentar 5.1 — meals.code/dish, meal_logs.portion, food_entries (meal_id, faixa kcal, confirmado, origem ampliada), lixeiras do Desfazer, calculadora (food_aliases, food_units, TBCA/rótulo médio), cache e limite de 8 fotos/dia, save_nutrition_plan com itens de todas as opções, diário com porção, retenção de 90 dias. Aditiva.',
  'C3429')
on conflict (version) do nothing;
