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

