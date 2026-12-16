-- Quadro #3181: plano alimentar compartilhável (PDF de celular). Base de alimentos (TACO + rótulo da clínica), rascunho do plano por paciente e modelos de orientação por clínica.
-- GERADO por scripts/c3181/build-migration.py (cabeça + dados da TACO + cauda). Não edite o trecho de dados à mão: rode o script de novo.
--
-- Fonte da base padrão: TACO, Tabela Brasileira de Composição de Alimentos, 4ª edição (NEPA/UNICAMP, 2011), dado público.
--   Versão tratada usada: github.com/brolesi/taco (licença MIT sobre o tratamento; dado de origem da NEPA/UNICAMP), arquivo data/processed/taco/taco_composicao.csv
--   commit ed37fe8b224be49467f7648c7bc84dca9590685c (597 alimentos). Valores por 100 g de parte comestível.
--   Tratamento aqui: arredondado a 2 casas; 'Tr' (traço, vem como 1e-05) vira 0; as 4 médias negativas de carboidrato por diferença (de -0,007 a -0,045 g) viram 0;
--   campo vazio (não analisado) continua NULO: nunca inventamos valor. Ex.: 'Leite, de vaca, integral' (n. 458) não tem kcal na planilha original.
--
-- Estrutura (reaproveita o que já existe: clínica, paciente, private.library_clinical_staff/can_access_patient/patient_clinic do cartão #2055; NÃO mexe em meals nem em meal_option_items):
--   public.food_catalog          alimentos: TACO e 'biblioteca' (clinic_id nulo, leitura para todos os logados; só esta migração grava) + 'rotulo' (por clínica, RLS da clínica)
--   public.meal_share_plans      rascunho do plano compartilhável por paciente (jsonb validado por private.meal_share_plan_valid)
--   public.meal_guidance_models  modelos de orientação por clínica (semeados com os 6 modelos do cliente; trigger semeia clínica nova)
-- RLS: só a equipe clínica da clínica do paciente (admin/gestor e profissional clínico ativo; Recepção, Financeiro e Estoque ficam de fora), a mesma regra do simulador (#2055 E4).
--
-- ROLLBACK (comentado):
--   drop trigger if exists clinics_seed_meal_guidance on public.clinics;
--   drop table if exists public.meal_share_plans, public.meal_guidance_models, public.food_catalog;
--   drop function if exists private.meal_share_plan_valid(jsonb), private.meal_guidance_valid(jsonb), private.food_norm(text), private.seed_meal_guidance_models(uuid),
--     private.tg_clinics_seed_meal_guidance(), private.tg_food_catalog_guard(), private.tg_meal_share_plans_guard(), private.tg_meal_guidance_models_guard();
--   delete from public.schema_migration_log where version = '20261216120000';

-- ───────────── Normalização de nome (sem acento, minúsculo) para a busca; igual à do navegador (src/lib/domain/mealShare/normalize.ts)
create or replace function private.food_norm(p text) returns text language sql immutable parallel safe set search_path = '' as $$
  select btrim(regexp_replace(translate(lower(coalesce(p, '')), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'), '\s+', ' ', 'g'))
$$;

-- ───────────── Base de alimentos
create table if not exists public.food_catalog (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid references public.clinics(id) on delete cascade,        -- nulo = base padrão (TACO/biblioteca); preenchido = rótulo da clínica
  source text not null check (source in ('TACO', 'rotulo', 'biblioteca')),
  taco_number integer,                                                   -- numero_alimento da TACO 4ª ed.
  library_key text,                                                      -- nome do alimento no alimentos-emojis.json do cliente
  name text not null check (char_length(btrim(name)) between 1 and 120),
  taco_name text,                                                        -- descrição original da TACO quando o nome mostrado é o da biblioteca
  category text check (category is null or char_length(category) <= 80),
  brand text check (brand is null or char_length(brand) <= 80),
  emoji text check (emoji is null or char_length(emoji) <= 16),
  household_default text check (household_default is null or char_length(household_default) <= 120),  -- medida caseira padrão, ex.: '1 unidade pequena (50 g)'
  grams_per_unit numeric(8,2) check (grams_per_unit is null or grams_per_unit > 0),                   -- g (ou ml) de 1 'un' da medida padrão
  base_unit text not null default 'g' check (base_unit in ('g', 'ml')),
  kcal_100 numeric(8,2) check (kcal_100 is null or (kcal_100 >= 0 and kcal_100 <= 1000)),
  protein_100 numeric(7,2) check (protein_100 is null or (protein_100 >= 0 and protein_100 <= 100)),
  carb_100 numeric(7,2) check (carb_100 is null or (carb_100 >= 0 and carb_100 <= 100)),
  fat_100 numeric(7,2) check (fat_100 is null or (fat_100 >= 0 and fat_100 <= 100)),
  name_norm text not null default '',
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint food_catalog_scope_chk check ((source = 'rotulo' and clinic_id is not null) or (source <> 'rotulo' and clinic_id is null)),
  constraint food_catalog_biblioteca_chk check (source <> 'biblioteca' or (kcal_100 is null and protein_100 is null and carb_100 is null and fat_100 is null)),
  constraint food_catalog_taco_chk check ((source = 'TACO') = (taco_number is not null))
);
comment on table public.food_catalog is 'Quadro #3181: base de alimentos do plano compartilhável. TACO (4ª ed., NEPA/UNICAMP) e biblioteca sem par na TACO (sem valores) são da plataforma; rótulo é da clínica. Valor ausente é NULO, nunca zero inventado.';
create unique index if not exists food_catalog_taco_uidx on public.food_catalog (taco_number) where source = 'TACO';
create unique index if not exists food_catalog_library_uidx on public.food_catalog (library_key) where library_key is not null;
create index if not exists food_catalog_clinic_idx on public.food_catalog (clinic_id) where clinic_id is not null;
create index if not exists food_catalog_norm_idx on public.food_catalog (name_norm text_pattern_ops);

create or replace function private.tg_food_catalog_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.name := btrim(new.name);
  new.name_norm := private.food_norm(new.name || ' ' || coalesce(new.taco_name, '') || ' ' || coalesce(new.brand, ''));
  if tg_op = 'INSERT' then
    if new.source = 'rotulo' then new.created_by := private.current_profile_id(); end if;
    new.created_at := now();
  else
    if new.clinic_id is distinct from old.clinic_id or new.source is distinct from old.source or new.taco_number is distinct from old.taco_number then
      raise exception 'food scope cannot change' using errcode = '42501', hint = 'FOOD_SCOPE_LOCKED'; end if;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function private.tg_food_catalog_guard() from public, anon, authenticated;
drop trigger if exists food_catalog_guard on public.food_catalog;
create trigger food_catalog_guard before insert or update on public.food_catalog for each row execute function private.tg_food_catalog_guard();

alter table public.food_catalog enable row level security;
revoke all on public.food_catalog from anon, authenticated;
grant select on public.food_catalog to authenticated;
grant insert (clinic_id, source, name, brand, category, emoji, household_default, grams_per_unit, base_unit, kcal_100, protein_100, carb_100, fat_100) on public.food_catalog to authenticated;
grant update (name, brand, category, emoji, household_default, grams_per_unit, base_unit, kcal_100, protein_100, carb_100, fat_100, active) on public.food_catalog to authenticated;
grant delete on public.food_catalog to authenticated;
drop policy if exists food_catalog_select on public.food_catalog;
create policy food_catalog_select on public.food_catalog for select to authenticated
  using (clinic_id is null or private.library_clinical_staff(clinic_id));
drop policy if exists food_catalog_insert on public.food_catalog;
create policy food_catalog_insert on public.food_catalog for insert to authenticated
  with check (source = 'rotulo' and clinic_id is not null and private.library_clinical_staff(clinic_id));
drop policy if exists food_catalog_update on public.food_catalog;
create policy food_catalog_update on public.food_catalog for update to authenticated
  using (source = 'rotulo' and private.library_clinical_staff(clinic_id)) with check (source = 'rotulo' and private.library_clinical_staff(clinic_id));
drop policy if exists food_catalog_delete on public.food_catalog;
create policy food_catalog_delete on public.food_catalog for delete to authenticated
  using (source = 'rotulo' and private.library_clinical_staff(clinic_id));

-- ───────────── Validação do rascunho do plano compartilhável (estrutura do cartão: Plano / Refeição / Opção / Item / Orientação)
create or replace function private.meal_share_item_valid(p jsonb) returns boolean language plpgsql immutable set search_path = '' as $$
begin
  return jsonb_typeof(p) = 'object'
    and jsonb_typeof(p->'nome') = 'string' and char_length(btrim(p->>'nome')) between 1 and 120
    and (p->'alimento_id' is null or jsonb_typeof(p->'alimento_id') in ('null', 'string'))
    and (p->'quantidade' is null or jsonb_typeof(p->'quantidade') = 'null' or (jsonb_typeof(p->'quantidade') = 'number' and (p->>'quantidade')::numeric between 0 and 100000))
    and (p->>'unidade') in ('g', 'ml', 'un')
    and (p->'medida_caseira' is null or jsonb_typeof(p->'medida_caseira') in ('null', 'string'))
    and char_length(coalesce(p->>'medida_caseira', '')) <= 120;
end $$;

create or replace function private.meal_share_plan_valid(p jsonb) returns boolean language plpgsql immutable set search_path = '' as $$
declare r jsonb; o jsonb; i jsonb; g jsonb; n int;
begin
  if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text) > 200000 then return false; end if;
  if jsonb_typeof(p->'refeicoes') is distinct from 'array' or jsonb_array_length(p->'refeicoes') > 15 then return false; end if;
  if jsonb_typeof(coalesce(p->'orientacoes', '[]'::jsonb)) is distinct from 'array' or jsonb_array_length(coalesce(p->'orientacoes', '[]'::jsonb)) > 40 then return false; end if;
  if char_length(coalesce(p->>'paciente_nome', '')) > 120 or char_length(coalesce(p->>'saudacao', '')) > 300 then return false; end if;
  if (p->>'faixa_kcal_min') is not null and ((p->>'faixa_kcal_min')::numeric not between 0 and 20000) then return false; end if;
  if (p->>'faixa_kcal_max') is not null and ((p->>'faixa_kcal_max')::numeric not between 0 and 20000) then return false; end if;
  if (p->>'faixa_kcal_min') is not null and (p->>'faixa_kcal_max') is not null and (p->>'faixa_kcal_min')::numeric > (p->>'faixa_kcal_max')::numeric then return false; end if;
  if p->'rodape' is not null and jsonb_typeof(p->'rodape') <> 'null' and (jsonb_typeof(p->'rodape') <> 'object'
     or char_length(coalesce(p->'rodape'->>'profissional_nome', '')) > 120 or char_length(coalesce(p->'rodape'->>'registro', '')) > 60) then return false; end if;
  for r in select value from jsonb_array_elements(p->'refeicoes') loop
    if jsonb_typeof(r) <> 'object' or char_length(btrim(coalesce(r->>'nome', ''))) not between 1 and 80
       or char_length(coalesce(r->>'horario', '')) > 10 or char_length(coalesce(r->>'emoji', '')) > 16 or char_length(coalesce(r->>'aviso', '')) > 500
       or jsonb_typeof(coalesce(r->'itens_comuns', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(r->'itens_comuns', '[]'::jsonb)) > 40
       or jsonb_typeof(r->'opcoes') is distinct from 'array' or jsonb_array_length(r->'opcoes') > 8 then return false; end if;
    for i in select value from jsonb_array_elements(coalesce(r->'itens_comuns', '[]'::jsonb)) loop
      if not private.meal_share_item_valid(i) then return false; end if;
    end loop;
    for o in select value from jsonb_array_elements(r->'opcoes') loop
      if jsonb_typeof(o) <> 'object' or (o->>'letra') !~ '^[A-H]$' or char_length(coalesce(o->>'nome', '')) > 80 or char_length(coalesce(o->>'observacao', '')) > 400
         or jsonb_typeof(o->'incluida') is distinct from 'boolean'
         or jsonb_typeof(o->'itens') is distinct from 'array' or jsonb_array_length(o->'itens') > 40 then return false; end if;
      for i in select value from jsonb_array_elements(o->'itens') loop
        if not private.meal_share_item_valid(i) then return false; end if;
      end loop;
    end loop;
  end loop;
  for g in select value from jsonb_array_elements(coalesce(p->'orientacoes', '[]'::jsonb)) loop
    if jsonb_typeof(g) <> 'object' or char_length(btrim(coalesce(g->>'titulo', ''))) not between 1 and 80 or char_length(coalesce(g->>'texto', '')) > 1000
       or char_length(coalesce(g->>'emoji', '')) > 16 then return false; end if;
  end loop;
  return true;
exception when others then
  return false;
end $$;

create or replace function private.meal_guidance_valid(p jsonb) returns boolean language plpgsql immutable set search_path = '' as $$
declare g jsonb;
begin
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) > 40 then return false; end if;
  for g in select value from jsonb_array_elements(p) loop
    if jsonb_typeof(g) <> 'object' or char_length(btrim(coalesce(g->>'titulo', ''))) not between 1 and 80 or char_length(coalesce(g->>'texto', '')) > 1000
       or char_length(coalesce(g->>'emoji', '')) > 16 then return false; end if;
  end loop;
  return true;
exception when others then
  return false;
end $$;
revoke all on function private.meal_share_item_valid(jsonb), private.meal_share_plan_valid(jsonb), private.meal_guidance_valid(jsonb) from public, anon;
grant execute on function private.meal_share_item_valid(jsonb), private.meal_share_plan_valid(jsonb), private.meal_guidance_valid(jsonb) to authenticated;

-- ───────────── Rascunho do plano compartilhável (um por paciente)
create table if not exists public.meal_share_plans (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null unique references public.patients(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  data jsonb not null,
  version integer not null default 1,
  exported_at timestamptz,
  export_channel text check (export_channel is null or export_channel in ('download', 'share', 'whatsapp')),
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint meal_share_plans_data_chk check (private.meal_share_plan_valid(data))
);
comment on table public.meal_share_plans is 'Quadro #3181: rascunho do plano alimentar compartilhável (PDF de celular) por paciente. exported_at/export_channel registram a última exportação (download, compartilhar do aparelho ou WhatsApp); não entrega nada ao app do paciente.';

create or replace function private.tg_meal_share_plans_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.clinic_id := private.patient_clinic(new.patient_id);
    new.version := 1;
    new.created_at := now();
  else
    if new.patient_id is distinct from old.patient_id then raise exception 'patient cannot change' using errcode = '42501', hint = 'PATIENT_LOCKED'; end if;
    new.clinic_id := old.clinic_id;
    new.created_at := old.created_at;
    new.version := old.version + 1;
  end if;
  new.updated_by := private.current_profile_id();
  new.updated_at := now();
  return new;
end $$;
revoke all on function private.tg_meal_share_plans_guard() from public, anon, authenticated;
drop trigger if exists meal_share_plans_guard on public.meal_share_plans;
create trigger meal_share_plans_guard before insert or update on public.meal_share_plans for each row execute function private.tg_meal_share_plans_guard();

alter table public.meal_share_plans enable row level security;
revoke all on public.meal_share_plans from anon, authenticated;
grant select, delete on public.meal_share_plans to authenticated;
grant insert (patient_id, data) on public.meal_share_plans to authenticated;
grant update (data, exported_at, export_channel) on public.meal_share_plans to authenticated;
drop policy if exists meal_share_plans_staff_select on public.meal_share_plans;
create policy meal_share_plans_staff_select on public.meal_share_plans for select to authenticated
  using (private.can_access_patient(patient_id) and private.library_clinical_staff(clinic_id));
drop policy if exists meal_share_plans_staff_insert on public.meal_share_plans;
create policy meal_share_plans_staff_insert on public.meal_share_plans for insert to authenticated
  with check (private.can_access_patient(patient_id) and private.library_clinical_staff(private.patient_clinic(patient_id)));
drop policy if exists meal_share_plans_staff_update on public.meal_share_plans;
create policy meal_share_plans_staff_update on public.meal_share_plans for update to authenticated
  using (private.can_access_patient(patient_id) and private.library_clinical_staff(clinic_id))
  with check (private.can_access_patient(patient_id) and private.library_clinical_staff(clinic_id));
drop policy if exists meal_share_plans_staff_delete on public.meal_share_plans;
create policy meal_share_plans_staff_delete on public.meal_share_plans for delete to authenticated
  using (private.can_access_patient(patient_id) and private.library_clinical_staff(clinic_id));

-- ───────────── Modelos de orientação por clínica
create table if not exists public.meal_guidance_models (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  orientations jsonb not null default '[]'::jsonb check (private.meal_guidance_valid(orientations)),
  is_seed boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.meal_guidance_models is 'Quadro #3181: modelos de orientação do plano compartilhável (ModeloOrientacao {nome, orientacoes[]}) por clínica. Os 6 do cliente são semeados; texto entre colchetes é preenchido pelo profissional.';
create unique index if not exists meal_guidance_models_name_uidx on public.meal_guidance_models (clinic_id, lower(btrim(name)));

create or replace function private.tg_meal_guidance_models_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.name := btrim(new.name);
  if tg_op = 'INSERT' then
    if new.created_by is null then new.created_by := private.current_profile_id(); end if;
    new.created_at := now();
  else
    if new.clinic_id is distinct from old.clinic_id then raise exception 'model clinic cannot change' using errcode = '42501', hint = 'CLINIC_LOCKED'; end if;
    new.created_by := old.created_by; new.created_at := old.created_at; new.is_seed := old.is_seed;
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function private.tg_meal_guidance_models_guard() from public, anon, authenticated;
drop trigger if exists meal_guidance_models_guard on public.meal_guidance_models;
create trigger meal_guidance_models_guard before insert or update on public.meal_guidance_models for each row execute function private.tg_meal_guidance_models_guard();

alter table public.meal_guidance_models enable row level security;
revoke all on public.meal_guidance_models from anon, authenticated;
grant select, delete on public.meal_guidance_models to authenticated;
grant insert (clinic_id, name, orientations) on public.meal_guidance_models to authenticated;
grant update (name, orientations) on public.meal_guidance_models to authenticated;
drop policy if exists meal_guidance_models_staff_select on public.meal_guidance_models;
create policy meal_guidance_models_staff_select on public.meal_guidance_models for select to authenticated using (private.library_clinical_staff(clinic_id));
drop policy if exists meal_guidance_models_staff_insert on public.meal_guidance_models;
create policy meal_guidance_models_staff_insert on public.meal_guidance_models for insert to authenticated with check (private.library_clinical_staff(clinic_id));
drop policy if exists meal_guidance_models_staff_update on public.meal_guidance_models;
create policy meal_guidance_models_staff_update on public.meal_guidance_models for update to authenticated
  using (private.library_clinical_staff(clinic_id)) with check (private.library_clinical_staff(clinic_id));
drop policy if exists meal_guidance_models_staff_delete on public.meal_guidance_models;
create policy meal_guidance_models_staff_delete on public.meal_guidance_models for delete to authenticated using (private.library_clinical_staff(clinic_id));

-- ───────────── Dados: TACO 4ª ed. (597 alimentos; 53 deles com nome, emoji, categoria e medida da biblioteca do cliente)

insert into public.food_catalog (source, taco_number, library_key, name, taco_name, category, emoji, household_default, grams_per_unit, base_unit, kcal_100, protein_100, carb_100, fat_100) values
  ('TACO',1,'Arroz integral cozido','Arroz integral cozido','Arroz, integral, cozido','arroz, massas e tubérculos','🍚','1 col. de sopa (25 g)',25.0,'g',123.53,2.59,25.81,1.0),
  ('TACO',2,null,'Arroz, integral, cru',null,'Cereais e derivados',null,null,null,'g',359.68,7.32,77.45,1.86),
  ('TACO',3,'Arroz branco cozido','Arroz branco cozido','Arroz, tipo 1, cozido','arroz, massas e tubérculos','🍚','1 col. de sopa (25 g)',25.0,'g',128.26,2.52,28.06,0.23),
  ('TACO',4,null,'Arroz, tipo 1, cru',null,'Cereais e derivados',null,null,null,'g',357.79,7.16,78.76,0.34),
  ('TACO',5,null,'Arroz, tipo 2, cozido',null,'Cereais e derivados',null,null,null,'g',130.12,2.57,28.19,0.36),
  ('TACO',6,null,'Arroz, tipo 2, cru',null,'Cereais e derivados',null,null,null,'g',358.12,7.24,78.88,0.28),
  ('TACO',7,'Aveia em flocos','Aveia em flocos','Aveia, flocos, crua','pães e cereais','🌾','1 col. de sopa rasa (10 g)',10.0,'g',393.82,13.92,66.64,8.5),
  ('TACO',8,null,'Biscoito, doce, maisena',null,'Cereais e derivados',null,null,null,'g',442.82,8.07,75.23,11.97),
  ('TACO',9,null,'Biscoito, doce, recheado com chocolate',null,'Cereais e derivados',null,null,null,'g',471.82,6.4,70.55,19.58),
  ('TACO',10,null,'Biscoito, doce, recheado com morango',null,'Cereais e derivados',null,null,null,'g',471.17,5.72,71.01,19.57),
  ('TACO',11,null,'Biscoito, doce, wafer, recheado de chocolate',null,'Cereais e derivados',null,null,null,'g',502.46,5.56,67.54,24.67),
  ('TACO',12,null,'Biscoito, doce, wafer, recheado de morango',null,'Cereais e derivados',null,null,null,'g',513.45,4.52,67.35,26.4),
  ('TACO',13,null,'Biscoito, salgado, cream cracker',null,'Cereais e derivados',null,null,null,'g',431.73,10.06,68.73,14.44),
  ('TACO',14,null,'Bolo, mistura para',null,'Cereais e derivados',null,null,null,'g',418.63,6.16,84.71,6.13),
  ('TACO',15,null,'Bolo, pronto, aipim',null,'Cereais e derivados',null,null,null,'g',323.85,4.42,47.86,12.75),
  ('TACO',16,null,'Bolo, pronto, chocolate',null,'Cereais e derivados',null,null,null,'g',410.01,6.22,54.72,18.47),
  ('TACO',17,null,'Bolo, pronto, coco',null,'Cereais e derivados',null,null,null,'g',333.44,5.67,52.28,11.3),
  ('TACO',18,null,'Bolo, pronto, milho',null,'Cereais e derivados',null,null,null,'g',311.39,4.8,45.11,12.41),
  ('TACO',19,null,'Canjica, branca, crua',null,'Cereais e derivados',null,null,null,'g',357.6,7.2,78.06,0.97),
  ('TACO',20,null,'Canjica, com leite integral',null,'Cereais e derivados',null,null,null,'g',112.46,2.36,23.63,1.24),
  ('TACO',21,null,'Cereais, milho, flocos, com sal',null,'Cereais e derivados',null,null,null,'g',369.6,7.29,80.83,1.6),
  ('TACO',22,null,'Cereais, milho, flocos, sem sal',null,'Cereais e derivados',null,null,null,'g',363.34,6.88,80.45,1.18),
  ('TACO',23,null,'Cereais, mingau, milho, infantil',null,'Cereais e derivados',null,null,null,'g',394.43,6.43,87.27,1.09),
  ('TACO',24,null,'Cereais, mistura para vitamina, trigo, cevada e aveia',null,'Cereais e derivados',null,null,null,'g',381.13,8.9,81.62,2.12),
  ('TACO',25,'Cereal sem açúcar','Cereal sem açúcar','Cereal matinal, milho','pães e cereais','🥣','1 xícara (30 g)',30.0,'g',365.35,7.16,83.82,0.96),
  ('TACO',26,null,'Cereal matinal, milho, açúcar',null,'Cereais e derivados',null,null,null,'g',376.56,4.74,88.84,0.67),
  ('TACO',27,null,'Creme de arroz, pó',null,'Cereais e derivados',null,null,null,'g',386.0,7.03,83.87,1.23),
  ('TACO',28,null,'Creme de milho, pó',null,'Cereais e derivados',null,null,null,'g',333.03,4.82,86.15,1.64),
  ('TACO',29,null,'Curau, milho verde',null,'Cereais e derivados',null,null,null,'g',78.43,2.36,13.94,1.64),
  ('TACO',30,null,'Curau, milho verde, mistura para',null,'Cereais e derivados',null,null,null,'g',402.29,2.22,79.82,13.37),
  ('TACO',31,null,'Farinha, de arroz, enriquecida',null,'Cereais e derivados',null,null,null,'g',363.06,1.27,85.5,0.3),
  ('TACO',32,null,'Farinha, de centeio, integral',null,'Cereais e derivados',null,null,null,'g',335.78,12.52,73.3,1.75),
  ('TACO',33,null,'Farinha, de milho, amarela',null,'Cereais e derivados',null,null,null,'g',350.59,7.19,79.08,1.47),
  ('TACO',34,null,'Farinha, de rosca',null,'Cereais e derivados',null,null,null,'g',370.58,11.38,75.79,1.46),
  ('TACO',35,null,'Farinha, de trigo',null,'Cereais e derivados',null,null,null,'g',360.47,9.79,75.09,1.37),
  ('TACO',36,null,'Farinha, láctea, de cereais',null,'Cereais e derivados',null,null,null,'g',414.85,11.88,77.77,5.79),
  ('TACO',37,null,'Lasanha, massa fresca, cozida',null,'Cereais e derivados',null,null,null,'g',163.76,5.81,32.52,1.16),
  ('TACO',38,null,'Lasanha, massa fresca, crua',null,'Cereais e derivados',null,null,null,'g',220.31,7.01,45.06,1.34),
  ('TACO',39,null,'Macarrão, instantâneo',null,'Cereais e derivados',null,null,null,'g',435.86,8.79,62.43,17.24),
  ('TACO',40,null,'Macarrão, trigo, cru',null,'Cereais e derivados',null,null,null,'g',371.12,10.0,77.94,1.3),
  ('TACO',41,null,'Macarrão, trigo, cru, com ovos',null,'Cereais e derivados',null,null,null,'g',370.57,10.32,76.62,1.97),
  ('TACO',42,null,'Milho, amido, cru',null,'Cereais e derivados',null,null,null,'g',361.37,0.6,87.15,0.0),
  ('TACO',43,null,'Milho, fubá, cru',null,'Cereais e derivados',null,null,null,'g',353.48,7.21,78.87,1.9),
  ('TACO',44,null,'Milho, verde, cru',null,'Cereais e derivados',null,null,null,'g',138.17,6.59,28.56,0.61),
  ('TACO',45,'Milho','Milho','Milho, verde, enlatado, drenado','vegetais','🌽','2 col. de sopa (40 g)',20.0,'g',97.56,3.23,17.14,2.35),
  ('TACO',46,null,'Mingau tradicional, pó',null,'Cereais e derivados',null,null,null,'g',373.42,0.58,89.34,0.37),
  ('TACO',47,null,'Pamonha, barra para cozimento, pré-cozida',null,'Cereais e derivados',null,null,null,'g',171.22,2.55,30.68,4.85),
  ('TACO',48,null,'Pão, aveia, forma',null,'Cereais e derivados',null,null,null,'g',343.09,12.35,59.57,5.69),
  ('TACO',49,null,'Pão, de soja',null,'Cereais e derivados',null,null,null,'g',308.73,11.34,56.51,3.58),
  ('TACO',50,null,'Pão, glúten, forma',null,'Cereais e derivados',null,null,null,'g',252.99,11.95,44.12,2.73),
  ('TACO',51,null,'Pão, milho, forma',null,'Cereais e derivados',null,null,null,'g',292.01,8.3,56.4,3.11),
  ('TACO',52,'Pão integral','Pão integral','Pão, trigo, forma, integral','pães e cereais','🍞','1 fatia (25 g)',25.0,'g',253.19,9.43,49.94,3.65),
  ('TACO',53,'Pão francês','Pão francês','Pão, trigo, francês','pães e cereais','🥖','1 unidade pequena (50 g)',50.0,'g',299.81,7.95,58.65,3.1),
  ('TACO',54,null,'Pão, trigo, sovado',null,'Cereais e derivados',null,null,null,'g',310.96,8.4,61.45,2.84),
  ('TACO',55,null,'Pastel, de carne, cru',null,'Cereais e derivados',null,null,null,'g',288.7,10.74,42.02,8.79),
  ('TACO',56,null,'Pastel, de carne, frito',null,'Cereais e derivados',null,null,null,'g',388.37,10.1,43.77,20.14),
  ('TACO',57,null,'Pastel, de queijo, cru',null,'Cereais e derivados',null,null,null,'g',308.47,9.85,45.95,9.63),
  ('TACO',58,null,'Pastel, de queijo, frito',null,'Cereais e derivados',null,null,null,'g',422.11,8.71,48.13,22.67),
  ('TACO',59,null,'Pastel, massa, crua',null,'Cereais e derivados',null,null,null,'g',310.2,6.9,57.38,5.48),
  ('TACO',60,null,'Pastel, massa, frita',null,'Cereais e derivados',null,null,null,'g',569.67,6.02,49.34,40.86),
  ('TACO',61,null,'Pipoca, com óleo de soja, sem sal',null,'Cereais e derivados',null,null,null,'g',448.33,9.93,70.31,15.94),
  ('TACO',62,null,'Polenta, pré-cozida',null,'Cereais e derivados',null,null,null,'g',102.74,2.29,23.31,0.3),
  ('TACO',63,null,'Torrada, pão francês',null,'Cereais e derivados',null,null,null,'g',377.42,10.52,74.56,3.3),
  ('TACO',64,null,'Abóbora, cabotian, cozida',null,'Verduras, hortaliças e derivados',null,null,null,'g',48.04,1.44,10.76,0.73),
  ('TACO',65,null,'Abóbora, cabotian, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',38.6,1.75,8.36,0.54),
  ('TACO',66,null,'Abóbora, menina brasileira, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',13.61,0.61,3.3,0.0),
  ('TACO',67,null,'Abóbora, moranga, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',12.36,0.96,2.67,0.06),
  ('TACO',68,null,'Abóbora, moranga, refogada',null,'Verduras, hortaliças e derivados',null,null,null,'g',29.0,0.39,5.98,0.8),
  ('TACO',69,null,'Abóbora, pescoço, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',24.47,0.67,6.12,0.12),
  ('TACO',70,'Abobrinha','Abobrinha','Abobrinha, italiana, cozida','vegetais','🥒','3 col. de sopa (60 g)',20.0,'g',15.04,1.12,2.98,0.2),
  ('TACO',71,null,'Abobrinha, italiana, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',19.28,1.14,4.29,0.14),
  ('TACO',72,null,'Abobrinha, italiana, refogada',null,'Verduras, hortaliças e derivados',null,null,null,'g',24.43,1.07,4.19,0.82),
  ('TACO',73,null,'Abobrinha, paulista, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',30.81,0.64,7.87,0.14),
  ('TACO',74,null,'Acelga, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',20.94,1.44,4.63,0.11),
  ('TACO',75,null,'Agrião, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',16.58,2.69,2.25,0.24),
  ('TACO',76,null,'Aipo, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',19.09,0.76,4.27,0.07),
  ('TACO',77,null,'Alface, americana, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',8.79,0.61,1.75,0.13),
  ('TACO',78,null,'Alface, crespa, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',10.68,1.35,1.7,0.16),
  ('TACO',79,null,'Alface, lisa, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',13.82,1.69,2.43,0.12),
  ('TACO',80,null,'Alface, roxa, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',12.72,0.91,2.49,0.19),
  ('TACO',81,null,'Alfavaca, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',29.18,2.66,5.24,0.48),
  ('TACO',82,null,'Alho, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',113.13,7.01,23.91,0.22),
  ('TACO',83,null,'Alho-poró, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',31.51,1.41,6.88,0.14),
  ('TACO',84,null,'Almeirão, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',18.03,1.77,3.34,0.22),
  ('TACO',85,null,'Almeirão, refogado',null,'Verduras, hortaliças e derivados',null,null,null,'g',65.08,1.7,5.7,4.85),
  ('TACO',86,null,'Batata, baroa, cozida',null,'Verduras, hortaliças e derivados',null,null,null,'g',80.12,0.85,18.95,0.17),
  ('TACO',87,null,'Batata, baroa, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',100.98,1.05,23.98,0.17),
  ('TACO',88,'Batata-doce cozida','Batata-doce cozida','Batata, doce, cozida','arroz, massas e tubérculos','🍠','1 col. cheia (40 g)',40.0,'g',76.76,0.64,18.42,0.09),
  ('TACO',89,null,'Batata, doce, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',118.24,1.26,28.2,0.13),
  ('TACO',90,null,'Batata, frita, tipo chips, industrializada',null,'Verduras, hortaliças e derivados',null,null,null,'g',542.73,5.58,51.22,36.62),
  ('TACO',91,'Batata inglesa cozida','Batata inglesa cozida','Batata, inglesa, cozida','arroz, massas e tubérculos','🥔','1 col. cheia (30 g)',30.0,'g',51.59,1.16,11.94,0.0),
  ('TACO',92,null,'Batata, inglesa, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',64.37,1.77,14.69,0.0),
  ('TACO',93,null,'Batata, inglesa, frita',null,'Verduras, hortaliças e derivados',null,null,null,'g',267.16,4.97,35.64,13.11),
  ('TACO',94,null,'Batata, inglesa, sauté',null,'Verduras, hortaliças e derivados',null,null,null,'g',67.89,1.29,14.09,0.9),
  ('TACO',95,null,'Berinjela, cozida',null,'Verduras, hortaliças e derivados',null,null,null,'g',18.85,0.68,4.47,0.15),
  ('TACO',96,null,'Berinjela, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',19.63,1.22,4.43,0.1),
  ('TACO',97,null,'Beterraba, cozida',null,'Verduras, hortaliças e derivados',null,null,null,'g',32.15,1.29,7.23,0.09),
  ('TACO',98,null,'Beterraba, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',48.83,1.95,11.11,0.09),
  ('TACO',99,null,'Biscoito, polvilho doce',null,'Verduras, hortaliças e derivados',null,null,null,'g',437.55,1.29,80.54,12.25),
  ('TACO',100,'Brócolis','Brócolis','Brócolis, cozido','vegetais','🥦','3 ramos (60 g)',20.0,'g',24.64,2.13,4.37,0.46),
  ('TACO',101,null,'Brócolis, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',25.5,3.64,4.03,0.27),
  ('TACO',102,null,'Cará, cozido',null,'Verduras, hortaliças e derivados',null,null,null,'g',77.58,1.53,18.85,0.11),
  ('TACO',103,null,'Cará, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',95.63,2.28,22.95,0.14),
  ('TACO',104,null,'Caruru, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',34.03,3.2,5.97,0.58),
  ('TACO',105,null,'Catalonha, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',23.89,1.87,4.75,0.28),
  ('TACO',106,null,'Catalonha, refogada',null,'Verduras, hortaliças e derivados',null,null,null,'g',63.45,1.95,4.81,4.81),
  ('TACO',107,null,'Cebola, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',39.42,1.71,8.85,0.08),
  ('TACO',108,null,'Cebolinha, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',19.52,1.87,3.37,0.35),
  ('TACO',109,null,'Cenoura, cozida',null,'Verduras, hortaliças e derivados',null,null,null,'g',29.86,0.85,6.69,0.22),
  ('TACO',110,'Cenoura','Cenoura','Cenoura, crua','vegetais','🥕','3 col. de sopa (40 g)',13.33,'g',34.14,1.32,7.66,0.17),
  ('TACO',111,null,'Chicória, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',13.84,1.14,2.85,0.14),
  ('TACO',112,null,'Chuchu, cozido',null,'Verduras, hortaliças e derivados',null,null,null,'g',18.54,0.41,4.79,0.0),
  ('TACO',113,null,'Chuchu, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',16.98,0.7,4.14,0.06),
  ('TACO',114,null,'Coentro, folhas desidratadas',null,'Verduras, hortaliças e derivados',null,null,null,'g',309.07,20.88,47.95,10.39),
  ('TACO',115,null,'Couve, manteiga, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',27.06,2.87,4.33,0.55),
  ('TACO',116,null,'Couve, manteiga, refogada',null,'Verduras, hortaliças e derivados',null,null,null,'g',90.34,1.67,8.71,6.59),
  ('TACO',117,null,'Couve-flor, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',22.56,1.91,4.52,0.21),
  ('TACO',118,null,'Couve-flor, cozida',null,'Verduras, hortaliças e derivados',null,null,null,'g',19.11,1.24,3.88,0.27),
  ('TACO',119,null,'Espinafre, Nova Zelândia, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',16.1,2.0,2.57,0.24),
  ('TACO',120,null,'Espinafre, Nova Zelândia, refogado',null,'Verduras, hortaliças e derivados',null,null,null,'g',67.25,2.72,4.24,5.43),
  ('TACO',121,null,'Farinha, de mandioca, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',360.87,1.55,87.9,0.28),
  ('TACO',122,null,'Farinha, de mandioca, torrada',null,'Verduras, hortaliças e derivados',null,null,null,'g',365.27,1.23,89.19,0.29),
  ('TACO',123,null,'Farinha, de puba',null,'Verduras, hortaliças e derivados',null,null,null,'g',360.18,1.62,87.29,0.47),
  ('TACO',124,null,'Fécula, de mandioca',null,'Verduras, hortaliças e derivados',null,null,null,'g',330.85,0.52,81.15,0.28),
  ('TACO',125,null,'Feijão, broto, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',38.72,4.17,7.76,0.1),
  ('TACO',126,null,'Inhame, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',96.7,2.05,23.23,0.21),
  ('TACO',127,null,'Jiló, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',27.37,1.4,6.19,0.22),
  ('TACO',128,null,'Jurubeba, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',125.81,4.41,23.06,3.91),
  ('TACO',129,'Mandioca cozida','Mandioca cozida','Mandioca, cozida','arroz, massas e tubérculos','🥔','1 pedaço (60 g)',60.0,'g',125.36,0.57,30.09,0.3),
  ('TACO',130,null,'Mandioca, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',151.42,1.13,36.17,0.3),
  ('TACO',131,null,'Mandioca, farofa, temperada',null,'Verduras, hortaliças e derivados',null,null,null,'g',405.69,2.06,80.3,9.12),
  ('TACO',132,null,'Mandioca, frita',null,'Verduras, hortaliças e derivados',null,null,null,'g',300.06,1.38,50.25,11.2),
  ('TACO',133,null,'Manjericão, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',21.15,1.99,3.64,0.39),
  ('TACO',134,null,'Maxixe, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',13.75,1.39,2.73,0.07),
  ('TACO',135,null,'Mostarda, folha, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',18.11,2.11,3.24,0.17),
  ('TACO',136,null,'Nhoque, batata, cozido',null,'Verduras, hortaliças e derivados',null,null,null,'g',180.78,5.86,36.78,1.94),
  ('TACO',137,null,'Nabo, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',18.19,1.2,4.15,0.05),
  ('TACO',138,null,'Palmito, juçara, em conserva',null,'Verduras, hortaliças e derivados',null,null,null,'g',23.2,1.79,4.33,0.4),
  ('TACO',139,null,'Palmito, pupunha, em conserva',null,'Verduras, hortaliças e derivados',null,null,null,'g',29.43,2.46,5.51,0.45),
  ('TACO',140,null,'Pão, de queijo, assado',null,'Verduras, hortaliças e derivados',null,null,null,'g',363.08,5.12,34.24,24.57),
  ('TACO',141,null,'Pão, de queijo, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',294.54,3.65,38.51,13.99),
  ('TACO',142,'Pepino','Pepino','Pepino, cru','vegetais','🥒','½ unidade (60 g)',120.0,'g',9.53,0.87,2.04,0.0),
  ('TACO',143,null,'Pimentão, amarelo, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',27.93,1.22,5.96,0.44),
  ('TACO',144,null,'Pimentão, verde, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',21.29,1.05,4.89,0.15),
  ('TACO',145,null,'Pimentão, vermelho, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',23.28,1.04,5.47,0.15),
  ('TACO',146,null,'Polvilho, doce',null,'Verduras, hortaliças e derivados',null,null,null,'g',351.23,0.43,86.77,0.0),
  ('TACO',147,null,'Quiabo, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',29.94,1.92,6.37,0.3),
  ('TACO',148,null,'Rabanete, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',13.74,1.39,2.73,0.07),
  ('TACO',149,null,'Repolho, branco, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',17.12,0.88,3.86,0.14),
  ('TACO',150,null,'Repolho, roxo, cru',null,'Verduras, hortaliças e derivados',null,null,null,'g',30.91,1.91,7.2,0.06),
  ('TACO',151,null,'Repolho, roxo, refogado',null,'Verduras, hortaliças e derivados',null,null,null,'g',41.77,1.8,7.56,1.24),
  ('TACO',152,null,'Rúcula, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',13.13,1.77,2.22,0.11),
  ('TACO',153,null,'Salsa, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',33.42,3.26,5.71,0.61),
  ('TACO',154,null,'Seleta de legumes, enlatada',null,'Verduras, hortaliças e derivados',null,null,null,'g',56.53,3.42,12.67,0.35),
  ('TACO',155,null,'Serralha, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',30.4,2.67,4.95,0.74),
  ('TACO',156,null,'Taioba, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',34.21,2.9,5.43,0.93),
  ('TACO',157,'Tomate','Tomate','Tomate, com semente, cru','vegetais','🍅','4 rodelas (60 g)',15.0,'g',15.34,1.1,3.14,0.17),
  ('TACO',158,null,'Tomate, extrato',null,'Verduras, hortaliças e derivados',null,null,null,'g',60.93,2.43,14.96,0.19),
  ('TACO',159,null,'Tomate, molho industrializado',null,'Verduras, hortaliças e derivados',null,null,null,'g',38.45,1.38,7.71,0.9),
  ('TACO',160,null,'Tomate, purê',null,'Verduras, hortaliças e derivados',null,null,null,'g',27.94,1.36,6.89,0.0),
  ('TACO',161,null,'Tomate, salada',null,'Verduras, hortaliças e derivados',null,null,null,'g',20.55,0.81,5.12,0.0),
  ('TACO',162,null,'Vagem, crua',null,'Verduras, hortaliças e derivados',null,null,null,'g',24.9,1.79,5.35,0.17),
  ('TACO',163,'Abacate','Abacate','Abacate, cru','frutas','🥑','2 col. de sopa (45 g)',22.5,'g',96.15,1.24,6.03,8.4),
  ('TACO',164,'Abacaxi','Abacaxi','Abacaxi, cru','frutas','🍍','1 fatia (100 g)',100.0,'g',48.32,0.86,12.33,0.12),
  ('TACO',165,null,'Abacaxi, polpa, congelada',null,'Frutas e derivados',null,null,null,'g',30.59,0.47,7.8,0.11),
  ('TACO',166,null,'Abiu, cru',null,'Frutas e derivados',null,null,null,'g',62.42,0.83,14.93,0.7),
  ('TACO',167,null,'Açaí, polpa, com xarope de guaraná e glucose',null,'Frutas e derivados',null,null,null,'g',110.3,0.72,21.46,3.66),
  ('TACO',168,'Açaí sem açúcar','Açaí sem açúcar','Açaí, polpa, congelada','frutas','🫐','1 tigela pequena (rótulo)',null,'g',58.05,0.8,6.21,3.94),
  ('TACO',169,null,'Acerola, crua',null,'Frutas e derivados',null,null,null,'g',33.46,0.91,7.97,0.21),
  ('TACO',170,null,'Acerola, polpa, congelada',null,'Frutas e derivados',null,null,null,'g',21.94,0.59,5.54,0.0),
  ('TACO',171,null,'Ameixa, calda, enlatada',null,'Frutas e derivados',null,null,null,'g',182.85,0.41,46.89,0.0),
  ('TACO',172,null,'Ameixa, crua',null,'Frutas e derivados',null,null,null,'g',52.54,0.77,13.85,0.0),
  ('TACO',173,null,'Ameixa, em calda, enlatada, drenada',null,'Frutas e derivados',null,null,null,'g',177.36,1.02,47.66,0.28),
  ('TACO',174,null,'Atemóia, crua',null,'Frutas e derivados',null,null,null,'g',96.97,0.97,25.33,0.3),
  ('TACO',175,null,'Banana, da terra, crua',null,'Frutas e derivados',null,null,null,'g',128.02,1.43,33.67,0.24),
  ('TACO',176,null,'Banana, doce em barra',null,'Frutas e derivados',null,null,null,'g',280.11,2.17,75.67,0.05),
  ('TACO',177,null,'Banana, figo, crua',null,'Frutas e derivados',null,null,null,'g',105.08,1.13,27.8,0.14),
  ('TACO',178,null,'Banana, maçã, crua',null,'Frutas e derivados',null,null,null,'g',86.81,1.75,22.34,0.06),
  ('TACO',179,null,'Banana, nanica, crua',null,'Frutas e derivados',null,null,null,'g',91.53,1.4,23.85,0.12),
  ('TACO',180,null,'Banana, ouro, crua',null,'Frutas e derivados',null,null,null,'g',112.37,1.48,29.34,0.21),
  ('TACO',181,null,'Banana, pacova, crua',null,'Frutas e derivados',null,null,null,'g',77.91,1.23,20.31,0.08),
  ('TACO',182,'Banana','Banana','Banana, prata, crua','frutas','🍌','1 unidade pequena (80 g)',80.0,'g',98.25,1.27,25.96,0.07),
  ('TACO',183,null,'Cacau, cru',null,'Frutas e derivados',null,null,null,'g',74.29,0.95,19.41,0.14),
  ('TACO',184,null,'Cajá-Manga, cru',null,'Frutas e derivados',null,null,null,'g',45.58,1.28,11.43,0.0),
  ('TACO',185,null,'Cajá, polpa, congelada',null,'Frutas e derivados',null,null,null,'g',26.33,0.59,6.37,0.17),
  ('TACO',186,null,'Caju, cru',null,'Frutas e derivados',null,null,null,'g',43.07,0.97,10.29,0.33),
  ('TACO',187,null,'Caju, polpa, congelada',null,'Frutas e derivados',null,null,null,'g',36.57,0.48,9.35,0.15),
  ('TACO',188,null,'Caju, suco concentrado, envasado',null,'Frutas e derivados',null,null,null,'g',45.11,0.4,10.73,0.2),
  ('TACO',189,null,'Caqui, chocolate, cru',null,'Frutas e derivados',null,null,null,'g',71.35,0.36,19.33,0.07),
  ('TACO',190,null,'Carambola, crua',null,'Frutas e derivados',null,null,null,'g',45.74,0.87,11.48,0.18),
  ('TACO',191,null,'Ciriguela, crua',null,'Frutas e derivados',null,null,null,'g',75.59,1.4,18.86,0.36),
  ('TACO',192,null,'Cupuaçu, cru',null,'Frutas e derivados',null,null,null,'g',49.42,1.16,10.43,0.95),
  ('TACO',193,null,'Cupuaçu, polpa, congelada',null,'Frutas e derivados',null,null,null,'g',48.8,0.84,11.39,0.59),
  ('TACO',194,null,'Figo, cru',null,'Frutas e derivados',null,null,null,'g',41.45,0.97,10.25,0.16),
  ('TACO',195,null,'Figo, enlatado, em calda',null,'Frutas e derivados',null,null,null,'g',184.36,0.56,50.34,0.15),
  ('TACO',196,null,'Fruta-pão, crua',null,'Frutas e derivados',null,null,null,'g',67.05,1.08,17.17,0.19),
  ('TACO',197,null,'Goiaba, branca, com casca, crua',null,'Frutas e derivados',null,null,null,'g',51.74,0.9,12.4,0.49),
  ('TACO',198,null,'Goiaba, doce em pasta',null,'Frutas e derivados',null,null,null,'g',268.96,0.58,74.12,0.0),
  ('TACO',199,null,'Goiaba, doce, cascão',null,'Frutas e derivados',null,null,null,'g',285.59,0.41,78.7,0.1),
  ('TACO',200,null,'Goiaba, vermelha, com casca, crua',null,'Frutas e derivados',null,null,null,'g',54.17,1.09,13.01,0.44),
  ('TACO',201,null,'Graviola, crua',null,'Frutas e derivados',null,null,null,'g',61.62,0.85,15.84,0.21),
  ('TACO',202,null,'Graviola, polpa, congelada',null,'Frutas e derivados',null,null,null,'g',38.27,0.57,9.78,0.14),
  ('TACO',203,null,'Jabuticaba, crua',null,'Frutas e derivados',null,null,null,'g',58.05,0.61,15.26,0.13),
  ('TACO',204,null,'Jaca, crua',null,'Frutas e derivados',null,null,null,'g',87.92,1.4,22.5,0.27),
  ('TACO',205,null,'Jambo, cru',null,'Frutas e derivados',null,null,null,'g',26.91,0.89,6.49,0.07),
  ('TACO',206,null,'Jamelão, cru',null,'Frutas e derivados',null,null,null,'g',41.01,0.55,10.63,0.11),
  ('TACO',207,'Kiwi','Kiwi','Kiwi, cru','frutas','🥝','1 unidade (75 g)',75.0,'g',51.14,1.34,11.5,0.63),
  ('TACO',208,null,'Laranja, baía, crua',null,'Frutas e derivados',null,null,null,'g',45.44,0.98,11.47,0.1),
  ('TACO',209,null,'Laranja, baía, suco',null,'Frutas e derivados',null,null,null,'g',36.65,0.65,8.7,0.0),
  ('TACO',210,null,'Laranja, da terra, crua',null,'Frutas e derivados',null,null,null,'g',51.47,1.08,12.86,0.19),
  ('TACO',211,null,'Laranja, da terra, suco',null,'Frutas e derivados',null,null,null,'g',40.96,0.67,9.57,0.14),
  ('TACO',212,null,'Laranja, lima, crua',null,'Frutas e derivados',null,null,null,'g',45.7,1.06,11.53,0.08),
  ('TACO',213,null,'Laranja, lima, suco',null,'Frutas e derivados',null,null,null,'g',39.34,0.71,9.17,0.12),
  ('TACO',214,'Laranja','Laranja','Laranja, pêra, crua','frutas','🍊','1 unidade média (130 g)',130.0,'g',36.77,1.04,8.95,0.13),
  ('TACO',215,null,'Laranja, pêra, suco',null,'Frutas e derivados',null,null,null,'g',32.71,0.74,7.55,0.07),
  ('TACO',216,null,'Laranja, valência, crua',null,'Frutas e derivados',null,null,null,'g',46.11,0.77,11.72,0.16),
  ('TACO',217,null,'Laranja, valência, suco',null,'Frutas e derivados',null,null,null,'g',36.2,0.48,8.55,0.12),
  ('TACO',218,null,'Limão, cravo, suco',null,'Frutas e derivados',null,null,null,'g',14.1,0.33,5.25,0.0),
  ('TACO',219,null,'Limão, galego, suco',null,'Frutas e derivados',null,null,null,'g',22.23,0.57,7.32,0.07),
  ('TACO',220,null,'Limão, tahiti, cru',null,'Frutas e derivados',null,null,null,'g',31.82,0.94,11.08,0.14),
  ('TACO',221,null,'Maçã, Argentina, com casca, crua',null,'Frutas e derivados',null,null,null,'g',62.53,0.23,16.59,0.25),
  ('TACO',222,'Maçã','Maçã','Maçã, Fuji, com casca, crua','frutas','🍎','1 unidade (130 g)',130.0,'g',55.52,0.29,15.15,0.0),
  ('TACO',223,null,'Macaúba, crua',null,'Frutas e derivados',null,null,null,'g',404.28,2.08,13.95,40.66),
  ('TACO',224,null,'Mamão, doce em calda, drenado',null,'Frutas e derivados',null,null,null,'g',195.63,0.19,54.0,0.07),
  ('TACO',225,'Mamão','Mamão','Mamão, Formosa, cru','frutas','🍈','1 xícara picada (150 g)',150.0,'g',45.34,0.82,11.55,0.12),
  ('TACO',226,null,'Mamão, Papaia, cru',null,'Frutas e derivados',null,null,null,'g',40.16,0.46,10.44,0.12),
  ('TACO',227,null,'Mamão verde, doce em calda, drenado',null,'Frutas e derivados',null,null,null,'g',209.38,0.32,57.64,0.1),
  ('TACO',228,null,'Manga, Haden, crua',null,'Frutas e derivados',null,null,null,'g',63.5,0.41,16.66,0.26),
  ('TACO',229,null,'Manga, Palmer, crua',null,'Frutas e derivados',null,null,null,'g',72.49,0.41,19.35,0.17),
  ('TACO',230,null,'Manga, polpa, congelada',null,'Frutas e derivados',null,null,null,'g',48.31,0.38,12.52,0.23),
  ('TACO',231,'Manga','Manga','Manga, Tommy Atkins, crua','frutas','🥭','½ unidade (100 g)',200.0,'g',50.69,0.86,12.77,0.22),
  ('TACO',232,null,'Maracujá, cru',null,'Frutas e derivados',null,null,null,'g',68.44,1.99,12.26,2.1),
  ('TACO',233,null,'Maracujá, polpa, congelada',null,'Frutas e derivados',null,null,null,'g',38.76,0.81,9.6,0.18),
  ('TACO',234,null,'Maracujá, suco concentrado, envasado',null,'Frutas e derivados',null,null,null,'g',41.97,0.77,9.64,0.19),
  ('TACO',235,'Melancia','Melancia','Melancia, crua','frutas','🍉','1 fatia (200 g)',200.0,'g',32.61,0.88,8.14,0.0),
  ('TACO',236,null,'Melão, cru',null,'Frutas e derivados',null,null,null,'g',29.37,0.68,7.53,0.0),
  ('TACO',237,null,'Mexerica, Murcote, crua',null,'Frutas e derivados',null,null,null,'g',57.59,0.88,14.86,0.13),
  ('TACO',238,null,'Mexerica, Rio, crua',null,'Frutas e derivados',null,null,null,'g',36.87,0.65,9.34,0.13),
  ('TACO',239,'Morango','Morango','Morango, cru','frutas','🍓','10 unidades (120 g)',12.0,'g',30.15,0.89,6.82,0.31),
  ('TACO',240,null,'Nêspera, crua',null,'Frutas e derivados',null,null,null,'g',42.54,0.31,11.53,0.0),
  ('TACO',241,null,'Pequi, cru',null,'Frutas e derivados',null,null,null,'g',204.97,2.34,12.97,17.97),
  ('TACO',242,null,'Pêra, Park, crua',null,'Frutas e derivados',null,null,null,'g',60.59,0.24,16.07,0.23),
  ('TACO',243,'Pera','Pera','Pêra, Williams, crua','frutas','🍐','1 unidade (130 g)',130.0,'g',53.31,0.57,14.02,0.11),
  ('TACO',244,null,'Pêssego, Aurora, cru',null,'Frutas e derivados',null,null,null,'g',36.33,0.82,9.32,0.0),
  ('TACO',245,null,'Pêssego, enlatado, em calda',null,'Frutas e derivados',null,null,null,'g',63.14,0.71,16.88,0.0),
  ('TACO',246,null,'Pinha, crua',null,'Frutas e derivados',null,null,null,'g',88.47,1.49,22.45,0.32),
  ('TACO',247,null,'Pitanga, crua',null,'Frutas e derivados',null,null,null,'g',41.42,0.93,10.24,0.17),
  ('TACO',248,null,'Pitanga, polpa, congelada',null,'Frutas e derivados',null,null,null,'g',19.11,0.29,4.76,0.12),
  ('TACO',249,null,'Romã, crua',null,'Frutas e derivados',null,null,null,'g',55.74,0.4,15.11,0.0),
  ('TACO',250,null,'Tamarindo, cru',null,'Frutas e derivados',null,null,null,'g',275.7,3.21,72.53,0.46),
  ('TACO',251,null,'Tangerina, Poncã, crua',null,'Frutas e derivados',null,null,null,'g',37.83,0.85,9.61,0.07),
  ('TACO',252,null,'Tangerina, Poncã, suco',null,'Frutas e derivados',null,null,null,'g',36.11,0.52,8.8,0.0),
  ('TACO',253,null,'Tucumã, cru',null,'Frutas e derivados',null,null,null,'g',262.02,2.09,26.47,19.08),
  ('TACO',254,null,'Umbu, cru',null,'Frutas e derivados',null,null,null,'g',37.02,0.84,9.4,0.0),
  ('TACO',255,null,'Umbu, polpa, congelada',null,'Frutas e derivados',null,null,null,'g',33.94,0.51,8.79,0.07),
  ('TACO',256,'Uva','Uva','Uva, Itália, crua','frutas','🍇','1 cacho pequeno (100 g)',100.0,'g',52.87,0.75,13.57,0.2),
  ('TACO',257,null,'Uva, Rubi, crua',null,'Frutas e derivados',null,null,null,'g',49.06,0.61,12.7,0.16),
  ('TACO',258,null,'Uva, suco concentrado, envasado',null,'Frutas e derivados',null,null,null,'g',57.66,0.0,14.71,0.0),
  ('TACO',259,null,'Azeite, de dendê',null,'Gorduras e óleos',null,null,null,'g',884.0,null,null,100.0),
  ('TACO',260,'Azeite de oliva','Azeite de oliva','Azeite, de oliva, extra virgem','gorduras','🫒','1 col. de chá (5 ml)',5.0,'ml',884.0,null,null,100.0),
  ('TACO',261,null,'Manteiga, com sal',null,'Gorduras e óleos',null,null,null,'g',725.97,0.41,0.06,82.36),
  ('TACO',262,null,'Manteiga, sem sal',null,'Gorduras e óleos',null,null,null,'g',757.54,0.4,0.0,86.04),
  ('TACO',263,null,'Margarina, com óleo hidrogenado, com sal (65% de lipídeos)',null,'Gorduras e óleos',null,null,null,'g',596.12,0.0,0.0,67.43),
  ('TACO',264,null,'Margarina, com óleo hidrogenado, sem sal (80% de lipídeos)',null,'Gorduras e óleos',null,null,null,'g',722.53,0.0,0.0,81.73),
  ('TACO',265,null,'Margarina, com óleo interesterificado, com sal (65%de lipídeos)',null,'Gorduras e óleos',null,null,null,'g',594.45,0.0,0.0,67.25),
  ('TACO',266,null,'Margarina, com óleo interesterificado, sem sal (65% de lipídeos)',null,'Gorduras e óleos',null,null,null,'g',593.14,0.0,0.0,67.1),
  ('TACO',267,null,'Óleo, de babaçu',null,'Gorduras e óleos',null,null,null,'g',884.0,null,null,100.0),
  ('TACO',268,null,'Óleo, de canola',null,'Gorduras e óleos',null,null,null,'g',884.0,null,null,100.0),
  ('TACO',269,null,'Óleo, de girassol',null,'Gorduras e óleos',null,null,null,'g',884.0,null,null,100.0),
  ('TACO',270,null,'Óleo, de milho',null,'Gorduras e óleos',null,null,null,'g',884.0,null,null,100.0),
  ('TACO',271,null,'Óleo, de pequi',null,'Gorduras e óleos',null,null,null,'g',884.0,null,null,100.0),
  ('TACO',272,null,'Óleo, de soja',null,'Gorduras e óleos',null,null,null,'g',884.0,null,null,100.0),
  ('TACO',273,null,'Abadejo, filé, congelado, assado',null,'Pescados e frutos do mar',null,null,null,'g',111.62,23.52,0.0,1.24),
  ('TACO',274,null,'Abadejo, filé, congelado,cozido',null,'Pescados e frutos do mar',null,null,null,'g',91.1,19.35,0.0,0.94),
  ('TACO',275,null,'Abadejo, filé, congelado, cru',null,'Pescados e frutos do mar',null,null,null,'g',59.11,13.08,0.0,0.36),
  ('TACO',276,null,'Abadejo, filé, congelado, grelhado',null,'Pescados e frutos do mar',null,null,null,'g',129.64,27.61,0.0,1.3),
  ('TACO',277,null,'Atum, conserva em óleo',null,'Pescados e frutos do mar',null,null,null,'g',165.91,26.19,0.0,6.0),
  ('TACO',278,null,'Atum, fresco, cru',null,'Pescados e frutos do mar',null,null,null,'g',117.5,25.68,0.0,0.87),
  ('TACO',279,null,'Bacalhau, salgado, cru',null,'Pescados e frutos do mar',null,null,null,'g',135.89,29.04,0.0,1.32),
  ('TACO',280,null,'Bacalhau, salgado, refogado',null,'Pescados e frutos do mar',null,null,null,'g',139.66,23.98,1.22,3.61),
  ('TACO',281,null,'Cação, posta, com farinha de trigo, frita',null,'Pescados e frutos do mar',null,null,null,'g',208.33,24.95,3.1,9.95),
  ('TACO',282,null,'Cação, posta, cozida',null,'Pescados e frutos do mar',null,null,null,'g',116.01,25.59,0.0,0.75),
  ('TACO',283,null,'Cação, posta, crua',null,'Pescados e frutos do mar',null,null,null,'g',83.33,17.85,0.0,0.79),
  ('TACO',284,null,'Camarão, Rio Grande, grande, cozido',null,'Pescados e frutos do mar',null,null,null,'g',90.01,18.97,0.0,1.0),
  ('TACO',285,null,'Camarão, Rio Grande, grande, cru',null,'Pescados e frutos do mar',null,null,null,'g',47.18,9.99,0.0,0.5),
  ('TACO',286,null,'Camarão, Sete Barbas, sem cabeça, com casca, frito',null,'Pescados e frutos do mar',null,null,null,'g',231.25,18.39,2.88,15.62),
  ('TACO',287,null,'Caranguejo, cozido',null,'Pescados e frutos do mar',null,null,null,'g',82.72,18.48,0.0,0.42),
  ('TACO',288,null,'Corimba, cru',null,'Pescados e frutos do mar',null,null,null,'g',128.16,17.37,0.0,5.99),
  ('TACO',289,null,'Corimbatá, assado',null,'Pescados e frutos do mar',null,null,null,'g',261.45,19.9,0.0,19.57),
  ('TACO',290,null,'Corimbatá, cozido',null,'Pescados e frutos do mar',null,null,null,'g',238.7,20.13,0.0,16.93),
  ('TACO',291,null,'Corvina de água doce, crua',null,'Pescados e frutos do mar',null,null,null,'g',101.01,18.92,0.0,2.24),
  ('TACO',292,null,'Corvina do mar, crua',null,'Pescados e frutos do mar',null,null,null,'g',94.0,18.57,0.0,1.58),
  ('TACO',293,null,'Corvina grande, assada',null,'Pescados e frutos do mar',null,null,null,'g',146.53,26.77,0.0,3.57),
  ('TACO',294,null,'Corvina grande, cozida',null,'Pescados e frutos do mar',null,null,null,'g',100.08,23.44,0.0,2.56),
  ('TACO',295,null,'Dourada de água doce, fresca',null,'Pescados e frutos do mar',null,null,null,'g',131.21,18.81,0.0,5.64),
  ('TACO',296,null,'Lambari, congelado, cru',null,'Pescados e frutos do mar',null,null,null,'g',130.84,16.81,0.0,6.55),
  ('TACO',297,null,'Lambari, congelado, frito',null,'Pescados e frutos do mar',null,null,null,'g',326.87,28.43,0.0,22.78),
  ('TACO',298,null,'Lambari, fresco, cru',null,'Pescados e frutos do mar',null,null,null,'g',151.6,15.65,0.0,9.4),
  ('TACO',299,null,'Manjuba, com farinha de trigo, frita',null,'Pescados e frutos do mar',null,null,null,'g',343.55,23.45,10.24,22.59),
  ('TACO',300,null,'Manjuba, frita',null,'Pescados e frutos do mar',null,null,null,'g',349.33,30.14,0.0,24.46),
  ('TACO',301,null,'Merluza, filé, assado',null,'Pescados e frutos do mar',null,null,null,'g',121.91,26.6,0.0,0.92),
  ('TACO',302,null,'Merluza, filé, cru',null,'Pescados e frutos do mar',null,null,null,'g',89.13,16.61,0.0,2.02),
  ('TACO',303,null,'Merluza, filé, frito',null,'Pescados e frutos do mar',null,null,null,'g',191.63,26.93,0.0,8.5),
  ('TACO',304,null,'Pescada, branca, crua',null,'Pescados e frutos do mar',null,null,null,'g',110.88,16.26,0.0,4.59),
  ('TACO',305,null,'Pescada, branca, frita',null,'Pescados e frutos do mar',null,null,null,'g',223.04,27.36,0.0,11.78),
  ('TACO',306,null,'Pescada, filé, com farinha de trigo, frito',null,'Pescados e frutos do mar',null,null,null,'g',283.43,21.44,5.03,19.11),
  ('TACO',307,null,'Pescada, filé, cru',null,'Pescados e frutos do mar',null,null,null,'g',107.21,16.65,0.0,4.0),
  ('TACO',308,null,'Pescada, filé, frito',null,'Pescados e frutos do mar',null,null,null,'g',154.27,28.59,0.0,3.57),
  ('TACO',309,null,'Pescada, filé, molho escabeche',null,'Pescados e frutos do mar',null,null,null,'g',141.96,11.75,5.02,8.02),
  ('TACO',310,null,'Pescadinha, crua',null,'Pescados e frutos do mar',null,null,null,'g',76.41,15.48,0.0,1.14),
  ('TACO',311,null,'Pintado, assado',null,'Pescados e frutos do mar',null,null,null,'g',191.56,36.45,0.0,3.98),
  ('TACO',312,null,'Pintado, cru',null,'Pescados e frutos do mar',null,null,null,'g',91.08,18.56,0.0,1.31),
  ('TACO',313,null,'Pintado, grelhado',null,'Pescados e frutos do mar',null,null,null,'g',152.19,30.8,0.0,2.29),
  ('TACO',314,null,'Porquinho, cru',null,'Pescados e frutos do mar',null,null,null,'g',93.02,20.49,0.0,0.61),
  ('TACO',315,null,'Salmão, filé, com pele, fresco,  grelhado',null,'Pescados e frutos do mar',null,null,null,'g',228.73,23.92,0.0,14.04),
  ('TACO',316,null,'Salmão, sem pele, fresco, cru',null,'Pescados e frutos do mar',null,null,null,'g',169.78,19.25,0.0,9.71),
  ('TACO',317,'Salmão','Salmão','Salmão, sem pele, fresco, grelhado','proteínas','🐟','1 posta (100 g)',100.0,'g',242.71,26.14,0.0,14.53),
  ('TACO',318,null,'Sardinha, assada',null,'Pescados e frutos do mar',null,null,null,'g',164.35,32.18,0.0,2.99),
  ('TACO',319,null,'Sardinha, conserva em óleo',null,'Pescados e frutos do mar',null,null,null,'g',284.98,15.94,0.0,24.05),
  ('TACO',320,null,'Sardinha, frita',null,'Pescados e frutos do mar',null,null,null,'g',257.04,33.38,0.0,12.69),
  ('TACO',321,null,'Sardinha, inteira, crua',null,'Pescados e frutos do mar',null,null,null,'g',113.9,21.08,0.0,2.65),
  ('TACO',322,null,'Tucunaré, filé, congelado, cru',null,'Pescados e frutos do mar',null,null,null,'g',87.69,17.96,0.0,1.22),
  ('TACO',323,null,'Apresuntado',null,'Carnes e derivados',null,null,null,'g',128.86,13.45,2.86,6.69),
  ('TACO',324,null,'Caldo de carne, tablete',null,'Carnes e derivados',null,null,null,'g',240.62,7.82,15.05,16.57),
  ('TACO',325,null,'Caldo de galinha, tablete',null,'Carnes e derivados',null,null,null,'g',251.45,6.28,10.65,20.42),
  ('TACO',326,null,'Carne, bovina, acém, moído, cozido',null,'Carnes e derivados',null,null,null,'g',212.42,26.69,0.0,10.92),
  ('TACO',327,null,'Carne, bovina, acém, moído, cru',null,'Carnes e derivados',null,null,null,'g',136.56,19.42,0.0,5.95),
  ('TACO',328,null,'Carne, bovina, acém, sem gordura, cozido',null,'Carnes e derivados',null,null,null,'g',214.61,27.27,0.0,10.88),
  ('TACO',329,null,'Carne, bovina, acém, sem gordura, cru',null,'Carnes e derivados',null,null,null,'g',144.03,20.82,0.0,6.11),
  ('TACO',330,null,'Carne, bovina, almôndegas, cruas',null,'Carnes e derivados',null,null,null,'g',189.26,12.31,9.79,11.2),
  ('TACO',331,null,'Carne, bovina, almôndegas, fritas',null,'Carnes e derivados',null,null,null,'g',271.81,18.16,14.29,15.78),
  ('TACO',332,null,'Carne, bovina, bucho, cozido',null,'Carnes e derivados',null,null,null,'g',133.02,21.64,0.0,4.5),
  ('TACO',333,null,'Carne, bovina, bucho, cru',null,'Carnes e derivados',null,null,null,'g',137.3,20.53,0.0,5.5),
  ('TACO',334,null,'Carne, bovina, capa de contra-filé, com gordura, crua',null,'Carnes e derivados',null,null,null,'g',216.91,19.2,0.0,14.96),
  ('TACO',335,null,'Carne, bovina, capa de contra-filé, com gordura, grelhada',null,'Carnes e derivados',null,null,null,'g',311.7,30.69,0.0,20.03),
  ('TACO',336,null,'Carne, bovina, capa de contra-filé, sem gordura, crua',null,'Carnes e derivados',null,null,null,'g',131.06,21.54,0.0,4.33),
  ('TACO',337,null,'Carne, bovina, capa de contra-filé, sem gordura, grelhada',null,'Carnes e derivados',null,null,null,'g',239.44,35.06,0.0,9.95),
  ('TACO',338,null,'Carne, bovina, charque, cozido',null,'Carnes e derivados',null,null,null,'g',262.78,36.36,0.0,11.92),
  ('TACO',339,null,'Carne, bovina, charque, cru',null,'Carnes e derivados',null,null,null,'g',248.86,22.71,0.0,16.84),
  ('TACO',340,null,'Carne, bovina, contra-filé, à milanesa',null,'Carnes e derivados',null,null,null,'g',351.59,20.61,12.17,24.0),
  ('TACO',341,null,'Carne, bovina, contra-filé de costela, cru',null,'Carnes e derivados',null,null,null,'g',202.44,19.8,0.0,13.07),
  ('TACO',342,null,'Carne, bovina, contra-filé de costela, grelhado',null,'Carnes e derivados',null,null,null,'g',274.91,29.88,0.0,16.33),
  ('TACO',343,null,'Carne, bovina, contra-filé, com gordura, cru',null,'Carnes e derivados',null,null,null,'g',205.86,21.15,0.0,12.81),
  ('TACO',344,null,'Carne, bovina, contra-filé, com gordura, grelhado',null,'Carnes e derivados',null,null,null,'g',278.05,32.4,0.0,15.49),
  ('TACO',345,null,'Carne, bovina, contra-filé, sem gordura, cru',null,'Carnes e derivados',null,null,null,'g',156.62,24.0,0.0,6.0),
  ('TACO',346,null,'Carne, bovina, contra-filé, sem gordura, grelhado',null,'Carnes e derivados',null,null,null,'g',193.69,35.88,0.0,4.49),
  ('TACO',347,null,'Carne, bovina, costela, assada',null,'Carnes e derivados',null,null,null,'g',373.04,28.81,0.0,27.72),
  ('TACO',348,null,'Carne, bovina, costela, crua',null,'Carnes e derivados',null,null,null,'g',357.72,16.71,0.0,31.75),
  ('TACO',349,null,'Carne, bovina, coxão duro, sem gordura, cozido',null,'Carnes e derivados',null,null,null,'g',216.62,31.88,0.0,8.92),
  ('TACO',350,null,'Carne, bovina, coxão duro, sem gordura, cru',null,'Carnes e derivados',null,null,null,'g',147.97,21.51,0.0,6.22),
  ('TACO',351,null,'Carne, bovina, coxão mole, sem gordura, cozido',null,'Carnes e derivados',null,null,null,'g',218.68,32.38,0.0,8.91),
  ('TACO',352,null,'Carne, bovina, coxão mole, sem gordura, cru',null,'Carnes e derivados',null,null,null,'g',169.07,21.23,0.0,8.69),
  ('TACO',353,null,'Carne, bovina, cupim, assado',null,'Carnes e derivados',null,null,null,'g',330.1,28.63,0.0,23.04),
  ('TACO',354,null,'Carne, bovina, cupim, cru',null,'Carnes e derivados',null,null,null,'g',221.4,19.54,0.0,15.3),
  ('TACO',355,null,'Carne, bovina, fígado, cru',null,'Carnes e derivados',null,null,null,'g',141.05,20.71,1.11,5.36),
  ('TACO',356,null,'Carne, bovina, fígado, grelhado',null,'Carnes e derivados',null,null,null,'g',225.03,29.86,4.2,9.01),
  ('TACO',357,null,'Carne, bovina, filé mingnon, sem gordura, cru',null,'Carnes e derivados',null,null,null,'g',142.86,21.6,0.0,5.61),
  ('TACO',358,null,'Carne, bovina, filé mingnon, sem gordura, grelhado',null,'Carnes e derivados',null,null,null,'g',219.7,32.8,0.0,8.83),
  ('TACO',359,null,'Carne, bovina, flanco, sem gordura, cozido',null,'Carnes e derivados',null,null,null,'g',195.58,29.38,0.0,7.77),
  ('TACO',360,null,'Carne, bovina, flanco, sem gordura, cru',null,'Carnes e derivados',null,null,null,'g',141.46,20.0,0.0,6.22),
  ('TACO',361,null,'Carne, bovina, fraldinha, com gordura, cozida',null,'Carnes e derivados',null,null,null,'g',338.45,24.24,0.0,26.05),
  ('TACO',362,null,'Carne, bovina, fraldinha, com gordura, crua',null,'Carnes e derivados',null,null,null,'g',220.72,17.58,0.0,16.15),
  ('TACO',363,null,'Carne, bovina, lagarto, cozido',null,'Carnes e derivados',null,null,null,'g',222.47,32.86,0.0,9.11),
  ('TACO',364,null,'Carne, bovina, lagarto, cru',null,'Carnes e derivados',null,null,null,'g',134.86,20.54,0.0,5.23),
  ('TACO',365,null,'Carne, bovina, língua, cozida',null,'Carnes e derivados',null,null,null,'g',314.9,21.37,0.0,24.8),
  ('TACO',366,null,'Carne, bovina, língua, crua',null,'Carnes e derivados',null,null,null,'g',215.25,17.09,0.0,15.77),
  ('TACO',367,null,'Carne, bovina, maminha, crua',null,'Carnes e derivados',null,null,null,'g',152.77,20.93,0.0,7.03),
  ('TACO',368,null,'Carne, bovina, maminha, grelhada',null,'Carnes e derivados',null,null,null,'g',153.09,30.74,0.0,2.42),
  ('TACO',369,null,'Carne, bovina, miolo de alcatra, sem gordura, cru',null,'Carnes e derivados',null,null,null,'g',162.87,21.61,0.0,7.83),
  ('TACO',370,null,'Carne, bovina, miolo de alcatra, sem gordura, grelhado',null,'Carnes e derivados',null,null,null,'g',241.36,31.93,0.0,11.64),
  ('TACO',371,null,'Carne, bovina, músculo, sem gordura, cozido',null,'Carnes e derivados',null,null,null,'g',193.8,31.23,0.0,6.7),
  ('TACO',372,null,'Carne, bovina, músculo, sem gordura, cru',null,'Carnes e derivados',null,null,null,'g',141.58,21.56,0.0,5.49),
  ('TACO',373,null,'Carne, bovina, paleta, com gordura, crua',null,'Carnes e derivados',null,null,null,'g',158.71,21.41,0.0,7.46),
  ('TACO',374,null,'Carne, bovina, paleta, sem gordura, cozida',null,'Carnes e derivados',null,null,null,'g',193.65,29.72,0.0,7.4),
  ('TACO',375,null,'Carne, bovina, paleta, sem gordura, crua',null,'Carnes e derivados',null,null,null,'g',140.94,21.03,0.0,5.67),
  ('TACO',376,null,'Carne, bovina, patinho, sem gordura, cru',null,'Carnes e derivados',null,null,null,'g',133.47,21.72,0.0,4.51),
  ('TACO',377,'Carne bovina magra','Carne bovina magra','Carne, bovina, patinho, sem gordura, grelhado','proteínas','🥩','1 bife pequeno (80 g)',80.0,'g',219.26,35.9,0.0,7.31),
  ('TACO',378,null,'Carne, bovina, peito, sem gordura, cozido',null,'Carnes e derivados',null,null,null,'g',338.47,22.25,0.0,26.99),
  ('TACO',379,null,'Carne, bovina, peito, sem gordura, cru',null,'Carnes e derivados',null,null,null,'g',259.28,17.56,0.0,20.43),
  ('TACO',380,null,'Carne, bovina, picanha, com gordura, crua',null,'Carnes e derivados',null,null,null,'g',212.88,18.82,0.0,14.69),
  ('TACO',381,null,'Carne, bovina, picanha, com gordura, grelhada',null,'Carnes e derivados',null,null,null,'g',288.77,26.42,0.0,19.51),
  ('TACO',382,null,'Carne, bovina, picanha, sem gordura, crua',null,'Carnes e derivados',null,null,null,'g',133.52,21.25,0.0,4.74),
  ('TACO',383,null,'Carne, bovina, picanha, sem gordura, grelhada',null,'Carnes e derivados',null,null,null,'g',238.47,31.91,0.0,11.33),
  ('TACO',384,null,'Carne, bovina, seca, cozida',null,'Carnes e derivados',null,null,null,'g',312.8,26.93,0.0,21.93),
  ('TACO',385,null,'Carne, bovina, seca, crua',null,'Carnes e derivados',null,null,null,'g',312.75,19.66,0.0,25.37),
  ('TACO',386,null,'Coxinha de frango, frita',null,'Carnes e derivados',null,null,null,'g',283.05,9.61,34.52,11.84),
  ('TACO',387,null,'Croquete, de carne, cru',null,'Carnes e derivados',null,null,null,'g',245.77,12.04,13.95,15.56),
  ('TACO',388,null,'Croquete, de carne, frito',null,'Carnes e derivados',null,null,null,'g',346.74,16.86,18.15,22.67),
  ('TACO',389,null,'Empada de frango, pré-cozida, assada',null,'Carnes e derivados',null,null,null,'g',358.19,6.94,47.49,15.61),
  ('TACO',390,null,'Empada, de frango, pré-cozida',null,'Carnes e derivados',null,null,null,'g',377.48,7.34,35.53,22.89),
  ('TACO',391,null,'Frango, asa, com pele, crua',null,'Carnes e derivados',null,null,null,'g',213.19,18.1,0.0,15.07),
  ('TACO',392,null,'Frango, caipira, inteiro, com pele, cozido',null,'Carnes e derivados',null,null,null,'g',242.89,23.88,0.0,15.62),
  ('TACO',393,null,'Frango, caipira, inteiro, sem pele, cozido',null,'Carnes e derivados',null,null,null,'g',195.76,29.57,0.0,7.7),
  ('TACO',394,null,'Frango, coração, cru',null,'Carnes e derivados',null,null,null,'g',221.5,12.58,0.0,18.6),
  ('TACO',395,null,'Frango, coração, grelhado',null,'Carnes e derivados',null,null,null,'g',207.27,22.44,0.61,12.1),
  ('TACO',396,null,'Frango, coxa, com pele, assada',null,'Carnes e derivados',null,null,null,'g',215.12,28.49,0.06,10.36),
  ('TACO',397,null,'Frango, coxa, com pele, crua',null,'Carnes e derivados',null,null,null,'g',161.47,17.09,0.0,9.81),
  ('TACO',398,null,'Frango, coxa, sem pele, cozida',null,'Carnes e derivados',null,null,null,'g',167.43,26.86,0.0,5.85),
  ('TACO',399,null,'Frango, coxa, sem pele, crua',null,'Carnes e derivados',null,null,null,'g',119.95,17.81,0.02,4.86),
  ('TACO',400,null,'Frango, fígado, cru',null,'Carnes e derivados',null,null,null,'g',106.48,17.59,0.0,3.49),
  ('TACO',401,null,'Frango, filé, à milanesa',null,'Carnes e derivados',null,null,null,'g',220.87,28.46,7.51,7.79),
  ('TACO',402,null,'Frango, inteiro, com pele, cru',null,'Carnes e derivados',null,null,null,'g',226.32,16.44,0.0,17.31),
  ('TACO',403,null,'Frango, inteiro, sem pele, assado',null,'Carnes e derivados',null,null,null,'g',187.34,28.02,0.0,7.5),
  ('TACO',404,null,'Frango, inteiro, sem pele, cozido',null,'Carnes e derivados',null,null,null,'g',170.39,24.99,0.0,7.06),
  ('TACO',405,null,'Frango, inteiro, sem pele, cru',null,'Carnes e derivados',null,null,null,'g',129.1,20.59,0.0,4.57),
  ('TACO',406,null,'Frango, peito, com pele, assado',null,'Carnes e derivados',null,null,null,'g',211.68,33.42,0.0,7.65),
  ('TACO',407,null,'Frango, peito, com pele, cru',null,'Carnes e derivados',null,null,null,'g',149.47,20.78,0.0,6.73),
  ('TACO',408,'Frango desfiado','Frango desfiado','Frango, peito, sem pele, cozido','proteínas','🍗','1 col. cheia (25 g)',25.0,'g',162.87,31.47,0.0,3.16),
  ('TACO',409,null,'Frango, peito, sem pele, cru',null,'Carnes e derivados',null,null,null,'g',119.16,21.53,0.0,3.02),
  ('TACO',410,'Frango grelhado','Frango grelhado','Frango, peito, sem pele, grelhado','proteínas','🍗','1 filé pequeno (70 g)',70.0,'g',159.19,32.03,0.0,2.48),
  ('TACO',411,null,'Frango, sobrecoxa, com pele, assada',null,'Carnes e derivados',null,null,null,'g',259.6,28.7,0.0,15.19),
  ('TACO',412,null,'Frango, sobrecoxa, com pele, crua',null,'Carnes e derivados',null,null,null,'g',254.53,15.46,0.0,20.9),
  ('TACO',413,null,'Frango, sobrecoxa, sem pele, assada',null,'Carnes e derivados',null,null,null,'g',232.88,29.18,0.0,12.01),
  ('TACO',414,null,'Frango, sobrecoxa, sem pele, crua',null,'Carnes e derivados',null,null,null,'g',161.8,17.57,0.0,9.62),
  ('TACO',415,null,'Hambúrguer, bovino, cru',null,'Carnes e derivados',null,null,null,'g',214.84,13.16,4.15,16.18),
  ('TACO',416,null,'Hambúrguer, bovino, frito',null,'Carnes e derivados',null,null,null,'g',258.28,19.97,6.32,17.01),
  ('TACO',417,null,'Hambúrguer, bovino, grelhado',null,'Carnes e derivados',null,null,null,'g',209.83,13.16,11.33,12.43),
  ('TACO',418,null,'Lingüiça, frango, crua',null,'Carnes e derivados',null,null,null,'g',218.11,14.24,0.0,17.44),
  ('TACO',419,null,'Lingüiça, frango, frita',null,'Carnes e derivados',null,null,null,'g',245.46,18.32,0.0,18.54),
  ('TACO',420,null,'Lingüiça, frango, grelhada',null,'Carnes e derivados',null,null,null,'g',243.66,18.19,0.0,18.4),
  ('TACO',421,null,'Lingüiça, porco, crua',null,'Carnes e derivados',null,null,null,'g',227.2,16.06,0.0,17.58),
  ('TACO',422,null,'Lingüiça, porco, frita',null,'Carnes e derivados',null,null,null,'g',279.54,20.45,0.0,21.31),
  ('TACO',423,null,'Lingüiça, porco, grelhada',null,'Carnes e derivados',null,null,null,'g',296.49,23.17,0.0,21.9),
  ('TACO',424,null,'Mortadela',null,'Carnes e derivados',null,null,null,'g',268.82,11.95,5.82,21.65),
  ('TACO',425,null,'Peru, congelado, assado',null,'Carnes e derivados',null,null,null,'g',163.07,26.2,0.0,5.67),
  ('TACO',426,null,'Peru, congelado, cru',null,'Carnes e derivados',null,null,null,'g',93.72,18.08,0.0,1.83),
  ('TACO',427,null,'Porco, bisteca, crua',null,'Carnes e derivados',null,null,null,'g',164.12,21.5,0.0,8.02),
  ('TACO',428,null,'Porco, bisteca, frita',null,'Carnes e derivados',null,null,null,'g',311.17,33.75,0.0,18.52),
  ('TACO',429,null,'Porco, bisteca, grelhada',null,'Carnes e derivados',null,null,null,'g',280.08,28.89,0.0,17.38),
  ('TACO',430,null,'Porco, costela, assada',null,'Carnes e derivados',null,null,null,'g',402.17,30.22,0.0,30.28),
  ('TACO',431,null,'Porco, costela, crua',null,'Carnes e derivados',null,null,null,'g',255.61,18.0,0.0,19.82),
  ('TACO',432,null,'Porco, lombo, assado',null,'Carnes e derivados',null,null,null,'g',210.23,35.73,0.0,6.4),
  ('TACO',433,null,'Porco, lombo, cru',null,'Carnes e derivados',null,null,null,'g',175.63,22.6,0.0,8.77),
  ('TACO',434,null,'Porco, orelha, salgada, crua',null,'Carnes e derivados',null,null,null,'g',258.49,18.52,0.0,19.89),
  ('TACO',435,null,'Porco, pernil, assado',null,'Carnes e derivados',null,null,null,'g',262.26,32.13,0.0,13.86),
  ('TACO',436,null,'Porco, pernil, cru',null,'Carnes e derivados',null,null,null,'g',186.06,20.12,0.0,11.1),
  ('TACO',437,null,'Porco, rabo, salgado, cru',null,'Carnes e derivados',null,null,null,'g',377.42,15.58,0.0,34.47),
  ('TACO',438,null,'Presunto, com capa de gordura',null,'Carnes e derivados',null,null,null,'g',127.85,14.37,1.4,6.77),
  ('TACO',439,null,'Presunto, sem capa de gordura',null,'Carnes e derivados',null,null,null,'g',93.74,14.29,2.15,2.71),
  ('TACO',440,null,'Quibe, assado',null,'Carnes e derivados',null,null,null,'g',136.23,14.59,12.86,2.68),
  ('TACO',441,null,'Quibe, cru',null,'Carnes e derivados',null,null,null,'g',109.49,12.35,10.77,1.67),
  ('TACO',442,null,'Quibe, frito',null,'Carnes e derivados',null,null,null,'g',253.83,14.89,12.34,15.8),
  ('TACO',443,null,'Salame',null,'Carnes e derivados',null,null,null,'g',397.84,25.81,2.91,30.64),
  ('TACO',444,null,'Toucinho, cru',null,'Carnes e derivados',null,null,null,'g',592.53,11.48,0.0,60.26),
  ('TACO',445,null,'Toucinho, frito',null,'Carnes e derivados',null,null,null,'g',696.56,27.28,0.0,64.31),
  ('TACO',446,null,'Bebida láctea, pêssego',null,'Leite e derivados',null,null,null,'g',55.16,2.13,7.57,1.91),
  ('TACO',447,null,'Creme de Leite',null,'Leite e derivados',null,null,null,'g',221.48,1.51,4.51,22.48),
  ('TACO',448,'Iogurte natural','Iogurte natural','Iogurte, natural','laticínios','🥛','1 pote (170 g)',170.0,'g',51.49,4.06,1.92,3.04),
  ('TACO',449,null,'Iogurte, natural, desnatado',null,'Leite e derivados',null,null,null,'g',41.49,3.83,5.77,0.32),
  ('TACO',450,null,'Iogurte, sabor abacaxi',null,'Leite e derivados',null,null,null,'g',null,null,null,null),
  ('TACO',451,null,'Iogurte, sabor morango',null,'Leite e derivados',null,null,null,'g',69.57,2.71,9.69,2.33),
  ('TACO',452,null,'Iogurte, sabor pêssego',null,'Leite e derivados',null,null,null,'g',67.85,2.53,9.43,2.34),
  ('TACO',453,null,'Leite, condensado',null,'Leite e derivados',null,null,null,'g',312.57,7.67,57.0,6.74),
  ('TACO',454,null,'Leite, de cabra',null,'Leite e derivados',null,null,null,'g',66.42,3.07,5.25,3.75),
  ('TACO',455,null,'Leite, de vaca, achocolatado',null,'Leite e derivados',null,null,null,'g',82.82,2.1,14.16,2.17),
  ('TACO',456,null,'Leite, de vaca, desnatado, pó',null,'Leite e derivados',null,null,null,'g',361.61,34.69,53.04,0.93),
  ('TACO',457,'Leite desnatado','Leite desnatado','Leite, de vaca, desnatado, UHT','laticínios','🥛','1 copo (200 ml)',200.0,'ml',null,null,null,null),
  ('TACO',458,'Leite integral','Leite integral','Leite, de vaca, integral','laticínios','🥛','1 copo (200 ml)',200.0,'ml',null,null,null,null),
  ('TACO',459,null,'Leite, de vaca, integral, pó',null,'Leite e derivados',null,null,null,'g',496.65,25.42,39.18,26.9),
  ('TACO',460,null,'Leite, fermentado',null,'Leite e derivados',null,null,null,'g',69.62,1.89,15.67,0.1),
  ('TACO',461,'Queijo minas frescal','Queijo minas frescal','Queijo, minas, frescal','laticínios','🧀','1 fatia (30 g)',30.0,'g',264.27,17.41,3.24,20.18),
  ('TACO',462,null,'Queijo, minas, meia cura',null,'Leite e derivados',null,null,null,'g',320.72,21.21,3.57,24.61),
  ('TACO',463,'Queijo muçarela','Queijo muçarela','Queijo, mozarela','laticínios','🧀','1 fatia (20 g)',20.0,'g',329.87,22.65,3.05,25.18),
  ('TACO',464,null,'Queijo, parmesão',null,'Leite e derivados',null,null,null,'g',452.96,35.55,1.66,33.53),
  ('TACO',465,null,'Queijo, pasteurizado',null,'Leite e derivados',null,null,null,'g',303.08,9.36,5.68,27.44),
  ('TACO',466,null,'Queijo, petit suisse, morango',null,'Leite e derivados',null,null,null,'g',121.11,5.79,18.46,2.84),
  ('TACO',467,null,'Queijo, prato',null,'Leite e derivados',null,null,null,'g',359.88,22.66,1.88,29.11),
  ('TACO',468,null,'Queijo, requeijão, cremoso',null,'Leite e derivados',null,null,null,'g',256.58,9.63,2.43,23.44),
  ('TACO',469,null,'Queijo, ricota',null,'Leite e derivados',null,null,null,'g',139.73,12.6,3.79,8.11),
  ('TACO',470,null,'Bebida isotônica, sabores variados',null,'Bebidas (alcoólicas e não alcoólicas)',null,null,null,'g',25.61,0.0,6.4,0.0),
  ('TACO',471,'Café sem açúcar','Café sem açúcar','Café, infusão 10%','bebidas','☕️','1 xícara (50 ml)',50.0,'ml',9.07,0.71,1.48,0.07),
  ('TACO',472,null,'Cana, aguardente 1',null,'Bebidas (alcoólicas e não alcoólicas)',null,null,null,'g',215.66,null,null,null),
  ('TACO',473,null,'Cana, caldo de',null,'Bebidas (alcoólicas e não alcoólicas)',null,null,null,'g',65.34,0.0,18.15,0.0),
  ('TACO',474,null,'Cerveja, pilsen 2',null,'Bebidas (alcoólicas e não alcoólicas)',null,null,null,'g',40.72,0.56,3.32,0.0),
  ('TACO',475,null,'Chá, erva-doce, infusão 5%',null,'Bebidas (alcoólicas e não alcoólicas)',null,null,null,'g',1.4,0.0,0.39,0.0),
  ('TACO',476,null,'Chá, mate, infusão 5%',null,'Bebidas (alcoólicas e não alcoólicas)',null,null,null,'g',2.73,0.0,0.64,0.05),
  ('TACO',477,'Chá sem açúcar','Chá sem açúcar','Chá, preto, infusão 5%','bebidas','🍵','1 xícara (200 ml)',200.0,'ml',2.25,0.0,0.63,0.0),
  ('TACO',478,'Água de coco','Água de coco','Coco, água de','bebidas','🥥','1 copo (200 ml)',200.0,'ml',21.51,0.0,5.28,0.0),
  ('TACO',479,null,'Refrigerante, tipo água tônica',null,'Bebidas (alcoólicas e não alcoólicas)',null,null,null,'g',30.78,0.0,7.95,0.0),
  ('TACO',480,null,'Refrigerante, tipo cola',null,'Bebidas (alcoólicas e não alcoólicas)',null,null,null,'g',33.51,0.0,8.66,0.0),
  ('TACO',481,null,'Refrigerante, tipo guaraná',null,'Bebidas (alcoólicas e não alcoólicas)',null,null,null,'g',38.7,0.0,10.0,0.0),
  ('TACO',482,null,'Refrigerante, tipo laranja',null,'Bebidas (alcoólicas e não alcoólicas)',null,null,null,'g',45.63,0.0,11.79,0.0),
  ('TACO',483,null,'Refrigerante, tipo limão',null,'Bebidas (alcoólicas e não alcoólicas)',null,null,null,'g',39.72,0.0,10.26,0.0),
  ('TACO',484,null,'Omelete, de queijo',null,'Ovos e derivados',null,null,null,'g',268.01,15.57,0.44,22.01),
  ('TACO',485,null,'Ovo, de codorna, inteiro, cru',null,'Ovos e derivados',null,null,null,'g',176.89,13.69,0.77,12.68),
  ('TACO',486,'Clara de ovo','Clara de ovo','Ovo, de galinha, clara, cozida/10minutos','proteínas','🥚','1 clara (33 g)',33.0,'g',59.44,13.45,0.0,0.09),
  ('TACO',487,null,'Ovo, de galinha, gema, cozida/10minutos',null,'Ovos e derivados',null,null,null,'g',352.67,15.9,1.56,30.78),
  ('TACO',488,'Ovo inteiro','Ovo inteiro','Ovo, de galinha, inteiro, cozido/10minutos','proteínas','🥚','1 unidade (50 g)',50.0,'g',145.7,13.29,0.61,9.48),
  ('TACO',489,null,'Ovo, de galinha, inteiro, cru',null,'Ovos e derivados',null,null,null,'g',143.11,13.03,1.64,8.9),
  ('TACO',490,null,'Ovo, de galinha, inteiro, frito',null,'Ovos e derivados',null,null,null,'g',240.19,15.62,1.19,18.59),
  ('TACO',491,null,'Achocolatado, pó',null,'Produtos açucarados',null,null,null,'g',401.02,4.2,91.18,2.17),
  ('TACO',492,null,'Açúcar, cristal',null,'Produtos açucarados',null,null,null,'g',386.85,0.32,99.61,0.0),
  ('TACO',493,null,'Açúcar, mascavo',null,'Produtos açucarados',null,null,null,'g',368.55,0.76,94.45,0.09),
  ('TACO',494,null,'Açúcar, refinado',null,'Produtos açucarados',null,null,null,'g',386.57,0.32,99.54,0.0),
  ('TACO',495,null,'Chocolate, ao leite',null,'Produtos açucarados',null,null,null,'g',539.59,7.22,59.58,30.27),
  ('TACO',496,null,'Chocolate, ao leite, com castanha do Pará',null,'Produtos açucarados',null,null,null,'g',558.88,7.41,55.38,34.19),
  ('TACO',497,null,'Chocolate, ao leite, dietético',null,'Produtos açucarados',null,null,null,'g',556.82,6.9,56.32,33.77),
  ('TACO',498,'Chocolate 70%','Chocolate 70%','Chocolate, meio amargo','açúcares','🍫','2 quadradinhos (10 g)',5.0,'g',474.92,4.86,62.42,29.86),
  ('TACO',499,null,'Cocada branca',null,'Produtos açucarados',null,null,null,'g',448.85,1.12,81.38,13.59),
  ('TACO',500,null,'Doce, de abóbora, cremoso',null,'Produtos açucarados',null,null,null,'g',198.94,0.92,54.61,0.21),
  ('TACO',501,null,'Doce, de leite, cremoso',null,'Produtos açucarados',null,null,null,'g',306.31,5.48,59.49,5.99),
  ('TACO',502,null,'Geléia, mocotó, natural',null,'Produtos açucarados',null,null,null,'g',106.09,2.12,24.23,0.07),
  ('TACO',503,null,'Glicose de milho',null,'Produtos açucarados',null,null,null,'g',292.12,0.0,79.38,0.0),
  ('TACO',504,null,'Maria mole',null,'Produtos açucarados',null,null,null,'g',301.24,3.81,73.55,0.19),
  ('TACO',505,null,'Maria mole, coco queimado',null,'Produtos açucarados',null,null,null,'g',306.63,3.93,75.06,0.09),
  ('TACO',506,null,'Marmelada',null,'Produtos açucarados',null,null,null,'g',257.24,0.4,70.76,0.14),
  ('TACO',507,'Mel','Mel','Mel, de abelha','açúcares','🍯','1 col. de chá (7 g)',7.0,'g',309.24,0.0,84.03,0.0),
  ('TACO',508,null,'Melado',null,'Produtos açucarados',null,null,null,'g',296.51,0.0,76.62,0.0),
  ('TACO',509,null,'Quindim',null,'Produtos açucarados',null,null,null,'g',411.35,4.74,46.3,24.43),
  ('TACO',510,null,'Rapadura',null,'Produtos açucarados',null,null,null,'g',351.96,0.99,90.79,0.07),
  ('TACO',511,null,'Café, pó, torrado',null,'Miscelâneas',null,null,null,'g',418.62,14.7,65.75,11.95),
  ('TACO',512,null,'Capuccino, pó',null,'Miscelâneas',null,null,null,'g',417.41,11.31,73.61,8.63),
  ('TACO',513,null,'Fermento em pó, químico',null,'Miscelâneas',null,null,null,'g',89.72,0.48,43.91,0.07),
  ('TACO',514,null,'Fermento, biológico, levedura, tablete',null,'Miscelâneas',null,null,null,'g',89.79,16.96,7.7,1.52),
  ('TACO',515,null,'Gelatina, sabores variados, pó',null,'Miscelâneas',null,null,null,'g',380.22,8.89,89.22,0.0),
  ('TACO',516,null,'Sal, dietético',null,'Miscelâneas',null,null,null,'g',null,null,null,null),
  ('TACO',517,null,'Sal, grosso',null,'Miscelâneas',null,null,null,'g',null,null,null,null),
  ('TACO',518,null,'Shoyu',null,'Miscelâneas',null,null,null,'g',60.93,3.31,11.65,0.33),
  ('TACO',519,null,'Tempero a base de sal',null,'Miscelâneas',null,null,null,'g',21.33,2.67,2.07,0.26),
  ('TACO',520,null,'Azeitona, preta, conserva',null,'Outros alimentos industrializados',null,null,null,'g',194.15,1.16,5.54,20.34),
  ('TACO',521,null,'Azeitona, verde, conserva',null,'Outros alimentos industrializados',null,null,null,'g',136.94,0.95,4.1,14.22),
  ('TACO',522,null,'Chantilly, spray, com gordura vegetal',null,'Outros alimentos industrializados',null,null,null,'g',314.96,0.53,16.86,27.27),
  ('TACO',523,null,'Leite, de coco',null,'Outros alimentos industrializados',null,null,null,'g',166.16,1.01,2.19,18.36),
  ('TACO',524,null,'Maionese, tradicional com ovos',null,'Outros alimentos industrializados',null,null,null,'g',302.15,0.58,7.9,30.5),
  ('TACO',525,null,'Acarajé',null,'Alimentos preparados',null,null,null,'g',289.21,8.35,19.11,19.93),
  ('TACO',526,null,'Arroz carreteiro',null,'Alimentos preparados',null,null,null,'g',153.77,10.83,11.58,7.12),
  ('TACO',527,null,'Baião de dois, arroz e feijão-de-corda',null,'Alimentos preparados',null,null,null,'g',135.68,6.24,20.42,3.23),
  ('TACO',528,null,'Barreado',null,'Alimentos preparados',null,null,null,'g',164.98,18.27,0.24,9.53),
  ('TACO',529,null,'Bife à cavalo, com contra filé',null,'Alimentos preparados',null,null,null,'g',291.23,23.66,0.0,21.15),
  ('TACO',530,null,'Bolinho de arroz',null,'Alimentos preparados',null,null,null,'g',273.51,8.04,41.68,8.29),
  ('TACO',531,null,'Camarão à baiana',null,'Alimentos preparados',null,null,null,'g',100.78,7.94,3.17,5.97),
  ('TACO',532,null,'Charuto, de repolho',null,'Alimentos preparados',null,null,null,'g',78.23,6.78,10.13,1.12),
  ('TACO',533,'Cuscuz de milho','Cuscuz de milho','Cuscuz, de milho, cozido com sal','pães e cereais','🌽','1 fatia (100 g)',100.0,'g',113.46,2.16,25.28,0.68),
  ('TACO',534,null,'Cuscuz, paulista',null,'Alimentos preparados',null,null,null,'g',142.12,2.56,22.51,4.65),
  ('TACO',535,null,'Cuxá, molho',null,'Alimentos preparados',null,null,null,'g',80.09,5.64,5.74,3.59),
  ('TACO',536,null,'Dobradinha',null,'Alimentos preparados',null,null,null,'g',124.5,19.77,0.0,4.44),
  ('TACO',537,null,'Estrogonofe de carne',null,'Alimentos preparados',null,null,null,'g',173.14,15.03,2.98,10.8),
  ('TACO',538,null,'Estrogonofe de frango',null,'Alimentos preparados',null,null,null,'g',156.81,17.55,2.59,7.96),
  ('TACO',539,null,'Feijão tropeiro mineiro',null,'Alimentos preparados',null,null,null,'g',151.56,10.17,19.58,6.79),
  ('TACO',540,null,'Feijoada',null,'Alimentos preparados',null,null,null,'g',116.93,8.67,11.64,6.48),
  ('TACO',541,null,'Frango, com açafrão',null,'Alimentos preparados',null,null,null,'g',112.78,9.7,4.06,6.17),
  ('TACO',542,null,'Macarrão, molho bolognesa',null,'Alimentos preparados',null,null,null,'g',119.53,4.93,22.52,0.89),
  ('TACO',543,null,'Maniçoba',null,'Alimentos preparados',null,null,null,'g',134.22,9.96,3.42,8.7),
  ('TACO',544,null,'Quibebe',null,'Alimentos preparados',null,null,null,'g',86.35,8.56,6.64,2.67),
  ('TACO',545,null,'Salada, de legumes, com maionese',null,'Alimentos preparados',null,null,null,'g',96.1,1.05,8.92,7.04),
  ('TACO',546,'Legumes cozidos','Legumes cozidos','Salada, de legumes, cozida no vapor','vegetais','🥦','3 col. de sopa (90 g)',30.0,'g',35.41,2.01,7.09,0.31),
  ('TACO',547,null,'Salpicão, de frango',null,'Alimentos preparados',null,null,null,'g',147.86,13.93,4.57,7.84),
  ('TACO',548,null,'Sarapatel',null,'Alimentos preparados',null,null,null,'g',122.98,18.47,1.09,4.42),
  ('TACO',549,null,'Tabule',null,'Alimentos preparados',null,null,null,'g',57.45,2.05,10.58,1.21),
  ('TACO',550,null,'Tacacá',null,'Alimentos preparados',null,null,null,'g',46.89,6.96,3.39,0.36),
  ('TACO',551,null,'Tapioca, com manteiga',null,'Alimentos preparados',null,null,null,'g',347.83,0.09,63.59,10.91),
  ('TACO',552,null,'Tucupi, com pimenta-de-cheiro',null,'Alimentos preparados',null,null,null,'g',27.18,2.06,4.74,0.28),
  ('TACO',553,null,'Vaca atolada',null,'Alimentos preparados',null,null,null,'g',144.9,5.12,10.06,9.32),
  ('TACO',554,null,'Vatapá',null,'Alimentos preparados',null,null,null,'g',254.89,6.0,9.75,23.23),
  ('TACO',555,null,'Virado à paulista',null,'Alimentos preparados',null,null,null,'g',306.95,10.18,14.11,25.59),
  ('TACO',556,null,'Yakisoba',null,'Alimentos preparados',null,null,null,'g',112.8,7.52,18.25,2.61),
  ('TACO',557,null,'Amendoim, grão, cru',null,'Leguminosas e derivados',null,null,null,'g',544.05,27.19,20.31,43.85),
  ('TACO',558,'Amendoim','Amendoim','Amendoim, torrado, salgado','oleaginosas','🥜','1 col. de sopa (15 g)',15.0,'g',605.78,22.48,18.7,53.96),
  ('TACO',559,null,'Ervilha, em vagem',null,'Leguminosas e derivados',null,null,null,'g',88.09,7.45,14.23,0.47),
  ('TACO',560,null,'Ervilha, enlatada, drenada',null,'Leguminosas e derivados',null,null,null,'g',73.84,4.6,13.44,0.38),
  ('TACO',561,'Feijão cozido','Feijão cozido','Feijão, carioca, cozido','leguminosas','🫘','1 concha pequena (80 g)',80.0,'g',76.42,4.78,13.59,0.54),
  ('TACO',562,null,'Feijão, carioca, cru',null,'Leguminosas e derivados',null,null,null,'g',329.03,19.98,61.22,1.26),
  ('TACO',563,null,'Feijão, fradinho, cozido',null,'Leguminosas e derivados',null,null,null,'g',78.01,5.09,13.5,0.64),
  ('TACO',564,null,'Feijão, fradinho, cru',null,'Leguminosas e derivados',null,null,null,'g',339.16,20.21,61.24,2.37),
  ('TACO',565,null,'Feijão, jalo, cozido',null,'Leguminosas e derivados',null,null,null,'g',92.74,6.14,16.5,0.51),
  ('TACO',566,null,'Feijão, jalo, cru',null,'Leguminosas e derivados',null,null,null,'g',327.91,20.1,61.48,0.95),
  ('TACO',567,null,'Feijão, preto, cozido',null,'Leguminosas e derivados',null,null,null,'g',77.03,4.48,14.01,0.54),
  ('TACO',568,null,'Feijão, preto, cru',null,'Leguminosas e derivados',null,null,null,'g',323.57,21.34,58.75,1.24),
  ('TACO',569,null,'Feijão, rajado, cozido',null,'Leguminosas e derivados',null,null,null,'g',84.7,5.54,15.27,0.4),
  ('TACO',570,null,'Feijão, rajado, cru',null,'Leguminosas e derivados',null,null,null,'g',325.84,17.27,62.93,1.17),
  ('TACO',571,null,'Feijão, rosinha, cozido',null,'Leguminosas e derivados',null,null,null,'g',67.87,4.54,11.82,0.48),
  ('TACO',572,null,'Feijão, rosinha, cru',null,'Leguminosas e derivados',null,null,null,'g',336.96,20.92,62.22,1.33),
  ('TACO',573,null,'Feijão, roxo, cozido',null,'Leguminosas e derivados',null,null,null,'g',76.89,5.72,12.91,0.54),
  ('TACO',574,null,'Feijão, roxo, cru',null,'Leguminosas e derivados',null,null,null,'g',331.41,22.17,59.99,1.24),
  ('TACO',575,null,'Grão-de-bico, cru',null,'Leguminosas e derivados',null,null,null,'g',354.7,21.23,57.88,5.43),
  ('TACO',576,null,'Guandu, cru',null,'Leguminosas e derivados',null,null,null,'g',344.13,18.96,64.0,2.13),
  ('TACO',577,'Lentilha','Lentilha','Lentilha, cozida','leguminosas','🫘','2 col. de sopa (40 g)',20.0,'g',92.64,6.31,16.3,0.52),
  ('TACO',578,null,'Lentilha, crua',null,'Leguminosas e derivados',null,null,null,'g',339.14,23.15,62.0,0.77),
  ('TACO',579,null,'Paçoca, amendoim',null,'Leguminosas e derivados',null,null,null,'g',486.93,16.0,52.38,26.08),
  ('TACO',580,null,'Pé-de-moleque, amendoim',null,'Leguminosas e derivados',null,null,null,'g',503.19,13.16,54.73,28.05),
  ('TACO',581,null,'Soja, farinha',null,'Leguminosas e derivados',null,null,null,'g',403.96,36.03,38.44,14.63),
  ('TACO',582,null,'Soja, extrato solúvel, natural, fluido',null,'Leguminosas e derivados',null,null,null,'g',39.1,2.38,4.28,1.61),
  ('TACO',583,null,'Soja, extrato solúvel, pó',null,'Leguminosas e derivados',null,null,null,'g',458.9,35.69,28.48,26.18),
  ('TACO',584,'Tofu','Tofu','Soja, queijo (tofu)','proteínas','🧈','1 fatia (60 g)',60.0,'g',64.49,6.55,2.13,3.95),
  ('TACO',585,null,'Tremoço, cru',null,'Leguminosas e derivados',null,null,null,'g',381.28,33.58,43.79,10.34),
  ('TACO',586,null,'Tremoço, em conserva',null,'Leguminosas e derivados',null,null,null,'g',120.64,11.11,12.39,3.78),
  ('TACO',587,null,'Amêndoa, torrada, salgada',null,'Nozes e sementes',null,null,null,'g',580.75,18.55,29.55,47.32),
  ('TACO',588,'Castanha de caju','Castanha de caju','Castanha-de-caju, torrada, salgada','oleaginosas','🥜','10 unidades (15 g)',1.5,'g',570.17,18.51,29.13,46.28),
  ('TACO',589,'Castanha-do-pará','Castanha-do-pará','Castanha-do-Brasil, crua','oleaginosas','🌰','2 unidades (8 g)',4.0,'g',642.96,14.54,15.08,63.46),
  ('TACO',590,null,'Coco, cru',null,'Nozes e sementes',null,null,null,'g',406.49,3.69,10.4,41.98),
  ('TACO',591,null,'Coco,  verde, cru',null,'Nozes e sementes',null,null,null,'g',null,null,null,null),
  ('TACO',592,null,'Farinha, de mesocarpo de babaçu, crua',null,'Nozes e sementes',null,null,null,'g',328.77,1.41,79.17,0.2),
  ('TACO',593,null,'Gergelim, semente',null,'Nozes e sementes',null,null,null,'g',583.55,21.16,21.62,50.43),
  ('TACO',594,null,'Linhaça, semente',null,'Nozes e sementes',null,null,null,'g',495.1,14.08,43.31,32.25),
  ('TACO',595,null,'Pinhão, cozido',null,'Nozes e sementes',null,null,null,'g',174.37,2.98,43.92,0.75),
  ('TACO',596,null,'Pupunha, cozida',null,'Nozes e sementes',null,null,null,'g',218.53,2.52,29.57,12.76),
  ('TACO',597,null,'Noz, crua',null,'Nozes e sementes',null,null,null,'g',620.06,13.97,18.36,59.36)
on conflict do nothing;


-- Sem par na TACO (26): ficam SEM nutrientes (o PDF mostra só a porção). Para somar, a clínica cadastra o rótulo.
insert into public.food_catalog (source, taco_number, library_key, name, taco_name, category, emoji, household_default, grams_per_unit, base_unit, kcal_100, protein_100, carb_100, fat_100) values
  ('biblioteca',null,'Pão de hambúrguer','Pão de hambúrguer',null,'pães e cereais','🍔','1 unidade (50 g)',50.0,'g',null,null,null,null),
  ('biblioteca',null,'Tapioca','Tapioca',null,'pães e cereais','🫓','2 col. de sopa de goma (40 g)',20.0,'g',null,null,null,null),
  ('biblioteca',null,'Rap10 / wrap','Rap10 / wrap',null,'pães e cereais','🌯','1 disco (rótulo)',null,'g',null,null,null,null),
  ('biblioteca',null,'Granola','Granola',null,'pães e cereais','🥣','2 col. de sopa (20 g)',10.0,'g',null,null,null,null),
  ('biblioteca',null,'Macarrão cozido','Macarrão cozido',null,'arroz, massas e tubérculos','🍝','1 xícara (150 g)',150.0,'g',null,null,null,null),
  ('biblioteca',null,'Grão-de-bico','Grão-de-bico',null,'leguminosas','🫘','2 col. de sopa (40 g)',20.0,'g',null,null,null,null),
  ('biblioteca',null,'Carne moída magra','Carne moída magra',null,'proteínas','🥩','1 col. cheia (25 g)',25.0,'g',null,null,null,null),
  ('biblioteca',null,'Hambúrguer caseiro','Hambúrguer caseiro',null,'proteínas','🥩','1 unidade (90 g)',90.0,'g',null,null,null,null),
  ('biblioteca',null,'Peixe branco','Peixe branco',null,'proteínas','🐟','1 filé (100 g)',100.0,'g',null,null,null,null),
  ('biblioteca',null,'Atum em água','Atum em água',null,'proteínas','🐟','1 lata drenada (60 g)',60.0,'g',null,null,null,null),
  ('biblioteca',null,'Peito de peru','Peito de peru',null,'proteínas','🦃','2 fatias (30 g)',15.0,'g',null,null,null,null),
  ('biblioteca',null,'Iogurte proteico','Iogurte proteico',null,'laticínios','🥤','1 unidade (rótulo)',null,'g',null,null,null,null),
  ('biblioteca',null,'Requeijão light','Requeijão light',null,'laticínios','🧀','1 col. de sopa (15 g)',15.0,'g',null,null,null,null),
  ('biblioteca',null,'Whey protein','Whey protein',null,'suplementos','💪','1 medidor (rótulo)',null,'g',null,null,null,null),
  ('biblioteca',null,'Creatina','Creatina',null,'suplementos','💪','1 dose (rótulo)',null,'g',null,null,null,null),
  ('biblioteca',null,'Folhas verdes','Folhas verdes',null,'vegetais','🥬','1 prato de sobremesa',null,'g',null,null,null,null),
  ('biblioteca',null,'Pasta de amendoim','Pasta de amendoim',null,'oleaginosas','🥜','1 col. de sopa (15 g)',15.0,'g',null,null,null,null),
  ('biblioteca',null,'Chia','Chia',null,'sementes','🌱','1 col. de sopa (10 g)',10.0,'g',null,null,null,null),
  ('biblioteca',null,'Água','Água',null,'bebidas','💧','1 copo (250 ml)',250.0,'ml',null,null,null,null),
  ('biblioteca',null,'Suco natural','Suco natural',null,'bebidas','🧃','1 copo (200 ml)',200.0,'ml',null,null,null,null),
  ('biblioteca',null,'Barra de proteína','Barra de proteína',null,'suplementos','🍫','1 unidade (rótulo)',null,'g',null,null,null,null),
  ('biblioteca',null,'Sopa caseira','Sopa caseira',null,'preparações','🍲','1 prato fundo (300 ml)',300.0,'ml',null,null,null,null),
  ('biblioteca',null,'Omelete','Omelete',null,'preparações','🍳','2 ovos',null,'g',null,null,null,null),
  ('biblioteca',null,'Salada completa','Salada completa',null,'preparações','🥗','1 prato',null,'g',null,null,null,null),
  ('biblioteca',null,'Sanduíche natural','Sanduíche natural',null,'preparações','🥪','1 unidade',null,'g',null,null,null,null),
  ('biblioteca',null,'Panqueca de aveia','Panqueca de aveia',null,'preparações','🥞','1 unidade',null,'g',null,null,null,null)
on conflict do nothing;

-- ───────────── Modelos de orientação: semeados por clínica (6 do cliente). Clínica nova recebe por trigger.
create or replace function private.seed_meal_guidance_models(p_clinic uuid) returns void language sql security definer set search_path = '' as $f$
  insert into public.meal_guidance_models (clinic_id, name, orientations, is_seed)
  select p_clinic, m->>'nome', m->'orientacoes', true
    from jsonb_array_elements($m$[{"nome": "Geral", "orientacoes": [{"emoji": "💧", "titulo": "Água", "texto": "Beba [X] L por dia, em pequenos goles ao longo do dia."}, {"emoji": "🥄", "titulo": "Medidas caseiras", "texto": "Use sempre os mesmos utensílios. Colher de sopa = 15 ml, xícara = 240 ml."}, {"emoji": "🔁", "titulo": "Trocas", "texto": "Troque só entre as opções da mesma refeição."}, {"emoji": "📞", "titulo": "Quando falar com a equipe", "texto": "Fome persistente, mal-estar ou dificuldade de seguir o plano. Retorno em [data]."}]}, {"nome": "Hipertrofia", "orientacoes": [{"emoji": "🏋️", "titulo": "Pré-treino", "texto": "Faça uma refeição com carboidrato e proteína de 1 a 2 h antes do treino."}, {"emoji": "💪", "titulo": "Pós-treino", "texto": "Proteína distribuída ao longo do dia; o pós-treino é uma das refeições."}, {"emoji": "😴", "titulo": "Sono", "texto": "Durma de 7 a 9 h. Recuperação também é treino."}]}, {"nome": "Emagrecimento", "orientacoes": [{"emoji": "🍽️", "titulo": "Prato", "texto": "Metade do prato com vegetais, um quarto proteína, um quarto carboidrato."}, {"emoji": "🐢", "titulo": "Ritmo", "texto": "Coma devagar e pare quando estiver satisfeito."}, {"emoji": "🛒", "titulo": "Compras", "texto": "Tenha em casa as opções do plano para não depender de improviso."}]}, {"nome": "Gestação", "orientacoes": [{"emoji": "🤢", "titulo": "Enjoo", "texto": "Porções menores, preparações frias ou mornas, pouco cheiro."}, {"emoji": "🧼", "titulo": "Segurança alimentar", "texto": "Leite e queijos pasteurizados, carnes e ovos bem cozidos, vegetais higienizados."}, {"emoji": "☕️", "titulo": "Cafeína", "texto": "Até 200 mg por dia. Evite álcool."}]}, {"nome": "Hipertensão", "orientacoes": [{"emoji": "🧂", "titulo": "Sal", "texto": "Até [X] g de sal por dia. Prefira temperos naturais."}, {"emoji": "🏷️", "titulo": "Rótulos", "texto": "Evite embutidos, caldos prontos e ultraprocessados com muito sódio."}, {"emoji": "🩺", "titulo": "Pressão", "texto": "Meça nos horários combinados e anote."}]}, {"nome": "Diabetes", "orientacoes": [{"emoji": "🍞", "titulo": "Carboidratos", "texto": "Mantenha as quantidades e os horários do plano."}, {"emoji": "🩸", "titulo": "Glicemia", "texto": "Meça nos horários combinados e anote."}, {"emoji": "🍬", "titulo": "Hipoglicemia", "texto": "Se sentir tremor, suor frio ou tontura, siga a orientação da equipe."}]}]$m$::jsonb) m
  on conflict (clinic_id, lower(btrim(name))) do nothing
$f$;
revoke all on function private.seed_meal_guidance_models(uuid) from public, anon, authenticated;

create or replace function private.tg_clinics_seed_meal_guidance() returns trigger language plpgsql security definer set search_path = '' as $f$
begin perform private.seed_meal_guidance_models(new.id); return new; end $f$;
revoke all on function private.tg_clinics_seed_meal_guidance() from public, anon, authenticated;
drop trigger if exists clinics_seed_meal_guidance on public.clinics;
create trigger clinics_seed_meal_guidance after insert on public.clinics for each row execute function private.tg_clinics_seed_meal_guidance();

select private.seed_meal_guidance_models(c.id) from public.clinics c;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261216120000','20261216120000_c3181_plano_compartilhavel.sql','C3181: base de alimentos (TACO 4ª ed. + rótulo por clínica), rascunho do plano compartilhável por paciente e modelos de orientação por clínica; RLS da equipe clínica.','C3181');
