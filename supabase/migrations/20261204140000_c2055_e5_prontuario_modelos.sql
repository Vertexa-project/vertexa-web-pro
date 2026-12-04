-- =====================================================================================
-- VERTEXA — Quadro #2055, Entrega 5: Prontuário com modelos (PRT-01 anamnese configurável, PRT-02 retorno).
--
-- Regra da especificação (PRT-01): "Modelos institucionais e pessoais por especialidade, com campos estruturados e texto
-- livre. Criar, duplicar, editar, versionar e definir padrão. A clínica pode disponibilizar modelos sem impedir
-- personalização autorizada."  (PRT-02): "Abrir retorno com histórico ... selecionar dados a copiar. Identificar conteúdo
-- anterior, data ... Não copiar exame físico antigo como se fosse atual."  (ORG-02): "Proprietário/gestor: indicadores e
-- administração, sem acesso clínico automático ... Recepção: agenda e cadastro mínimo. Financeiro: ... sem notas clínicas."
--
-- O que muda (aditivo; nenhuma consulta existente é reescrita):
--  * clinical_templates ganha: escopo (institucional da clínica | pessoal do profissional), especialidade (disciplina),
--    tipo (consulta inicial | retorno), descrição, arquivamento e dono. O modelo padrão de 13/11 vira o institucional
--    "semente" (clinic_id nulo = Padrão Vertexa, só leitura; a clínica duplica e adapta) + um modelo de Retorno semente.
--  * clinical_template_versions: cada edição guarda uma versão imutável. O atendimento já guarda o template_snapshot
--    (conteúdo inteiro) e agora também template_version/kind: editar o modelo NUNCA muda um prontuário já feito.
--  * campos: texto, número com unidade, escolha, sim/não; cada campo tem natureza (relato | achado | hipotese | plano) e
--    "reaproveitar" (só campos de relato podem ser reaproveitados: achados, hipótese e plano NUNCA voltam do retorno).
--  * RPCs: clinical_template_list/save/duplicate/archive/delete/set_default/versions e clinical_start_options;
--    clinical_start_encounter ganha tipo, "começar vazio" e "reaproveitar da última consulta".
--  * quem cria/edita o INSTITUCIONAL: admin da clínica e Gestor (configuração, sem dado de paciente); o PESSOAL: só o
--    próprio profissional clínico e só ele vê. Recepção, Financeiro e Estoque não acessam modelo nem prontuário; o Gestor
--    não recebe prontuário (private.clinical_can_access_patient passa a recusar papéis administrativos que não são admin).
--
-- Rollback: drop function public.clinical_template_*(…), public.clinical_start_options(uuid); drop table
--   public.clinical_template_versions; alter table public.clinical_encounters drop column kind, template_version,
--   reused_from_encounter_id, started_blank; (restaurar clinical_start_encounter/ clinical_save_field/ clinical_list_encounters
--   e private.clinical_can_access_patient de 20261113120000).
-- =====================================================================================

-- ------------------------------------------------------------------ colunas novas
alter table public.clinical_templates
  add column if not exists scope text not null default 'institutional',
  add column if not exists owner_professional_id uuid references public.professionals(id) on delete cascade,
  add column if not exists discipline text,
  add column if not exists kind text not null default 'inicial',
  add column if not exists description text,
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid references public.professionals(id) on delete set null,
  add column if not exists created_by uuid references public.professionals(id) on delete set null,
  add column if not exists updated_by uuid references public.professionals(id) on delete set null;

alter table public.clinical_templates drop constraint if exists clinical_templates_scope_chk;
alter table public.clinical_templates add constraint clinical_templates_scope_chk check (
  (scope = 'institutional' and owner_professional_id is null)
  or (scope = 'personal' and owner_professional_id is not null and clinic_id is not null));
alter table public.clinical_templates drop constraint if exists clinical_templates_kind_chk;
alter table public.clinical_templates add constraint clinical_templates_kind_chk check (kind in ('inicial', 'retorno'));

-- um padrão por (dono, especialidade, tipo); antes era um por clínica
drop index if exists public.clinical_templates_one_default_per_clinic;
create unique index if not exists clinical_templates_one_default_per_slot
  on public.clinical_templates (coalesce(clinic_id, '00000000-0000-0000-0000-000000000000'::uuid), scope,
                                coalesce(owner_professional_id, '00000000-0000-0000-0000-000000000000'::uuid),
                                coalesce(discipline, ''), kind)
  where is_default and archived_at is null;
create index if not exists clinical_templates_clinic_idx on public.clinical_templates (clinic_id, scope, kind) where archived_at is null;

alter table public.clinical_encounters
  add column if not exists kind text not null default 'inicial',
  add column if not exists template_version int,
  add column if not exists reused_from_encounter_id uuid references public.clinical_encounters(id) on delete set null,
  add column if not exists started_blank boolean not null default false;
alter table public.clinical_encounters drop constraint if exists clinical_encounters_kind_chk;
alter table public.clinical_encounters add constraint clinical_encounters_kind_chk check (kind in ('inicial', 'retorno'));
update public.clinical_encounters set template_version = nullif(template_snapshot ->> 'version', '')::int where template_version is null;
create index if not exists clinical_encounters_template_idx on public.clinical_encounters (template_id) where template_id is not null;

alter table public.clinical_record_versions drop constraint if exists clinical_record_versions_action_check;
alter table public.clinical_record_versions add constraint clinical_record_versions_action_check
  check (action in ('ai', 'manual', 'unlock', 'finalize', 'addendum', 'consent', 'status', 'carry'));

create table if not exists public.clinical_template_versions (
  template_id uuid not null references public.clinical_templates(id) on delete cascade,
  version int not null,
  name text not null,
  description text,
  discipline text,
  kind text not null,
  sections jsonb not null,
  changed_by uuid references public.professionals(id) on delete set null,
  changed_at timestamptz not null default now(),
  primary key (template_id, version)
);

-- ------------------------------------------------------------------ quem é quem (SECURITY DEFINER, search_path vazio)
-- papéis só administrativos: nunca acessam prontuário; Recepção, Financeiro e Estoque também não veem modelos
create or replace function private.tpl_blocked_role(p_clinic uuid, p_prof uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.clinic_staff_roles r
                  where r.professional_id = p_prof and r.clinic_id = p_clinic and r.role in ('recepcao', 'financeiro', 'estoquista', 'gestor'))
$$;

create or replace function private.tpl_no_desk_role(p_clinic uuid, p_prof uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.clinic_staff_roles r
                  where r.professional_id = p_prof and r.clinic_id = p_clinic and r.role in ('recepcao', 'financeiro', 'estoquista'))
$$;

-- profissional clínico do usuário na clínica (admin sempre; Recepção/Financeiro/Estoque/Gestor puros não)
create or replace function private.tpl_my_prof(p_clinic uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select pr.id from public.professionals pr
   where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active'
     and private.clinic_is_operational(p_clinic)
     and (pr.clinic_role = 'admin' or not private.tpl_blocked_role(p_clinic, pr.id))
   order by pr.id limit 1
$$;

create or replace function private.tpl_my_clinic() returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select pr.clinic_id from public.professionals pr where pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active' order by pr.id limit 1),
    (select c.id from public.clinics c where c.owner_profile_id = private.current_profile_id() order by c.id limit 1))
$$;

-- admin da clínica OU Gestor ativo: cria/edita o modelo INSTITUCIONAL (configuração, sem dado de paciente)
create or replace function private.tpl_is_manager(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_clinic is not null and private.clinic_is_operational(p_clinic) and (
    private.is_clinic_admin(p_clinic)
    or exists (select 1 from public.professionals pr join public.clinic_staff_roles r on r.professional_id = pr.id and r.clinic_id = p_clinic and r.role = 'gestor'
                where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active'))
$$;

-- lê o institucional da clínica: gestor, admin e equipe clínica (nunca Recepção/Financeiro/Estoque)
create or replace function private.tpl_reads_institutional(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_clinic is not null and private.clinic_is_operational(p_clinic) and (
    private.is_clinic_admin(p_clinic)
    or exists (select 1 from public.professionals pr
                where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active'
                  and (pr.clinic_role = 'admin' or not private.tpl_no_desk_role(p_clinic, pr.id))))
$$;

create or replace function private.tpl_reads_platform() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.professionals pr
                  where pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active'
                    and private.clinic_is_operational(pr.clinic_id)
                    and (pr.clinic_role = 'admin' or not private.tpl_no_desk_role(pr.clinic_id, pr.id)))
      or exists (select 1 from public.clinics c where c.owner_profile_id = private.current_profile_id() and private.clinic_is_operational(c.id))
$$;

create or replace function private.tpl_can_read(p_clinic uuid, p_scope text, p_owner uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when p_clinic is null then private.tpl_reads_platform()
    when p_scope = 'institutional' then private.tpl_reads_institutional(p_clinic)
    else p_owner is not null and p_owner = private.tpl_my_prof(p_clinic)
  end
$$;

-- escreve (editar/arquivar/apagar/padrão): institucional = admin/Gestor da clínica; pessoal = o dono; Padrão Vertexa nunca
create or replace function private.tpl_can_write(p_clinic uuid, p_scope text, p_owner uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when p_clinic is null then false
    when p_scope = 'institutional' then private.tpl_is_manager(p_clinic)
    else p_owner is not null and p_owner = private.tpl_my_prof(p_clinic)
  end
$$;

create or replace function private.tpl_can_read_id(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.clinical_templates t where t.id = p_id and private.tpl_can_read(t.clinic_id, t.scope, t.owner_professional_id))
$$;

-- natureza padrão por seção (modelos antigos não têm "nature"): exame físico/exames = achado; avaliação = hipótese; conduta/combinados/retorno = plano
create or replace function private.tpl_default_nature(p_section text) returns text language sql immutable set search_path = '' as $$
  select case
    when p_section in ('exame_fisico', 'exames_trazidos', 'exames') then 'achado'
    when p_section in ('avaliacao') then 'hipotese'
    when p_section in ('conduta', 'combinados', 'retorno') then 'plano'
    else 'relato' end
$$;

-- valida e normaliza as seções de um modelo de usuário (nunca confia no que o navegador manda)
create or replace function private.tpl_normalize_sections(p_sections jsonb) returns jsonb language plpgsql stable set search_path = '' as $$
declare s jsonb; f jsonb; sids text[] := '{}'; fids text[]; v_out jsonb := '[]'::jsonb; v_fields jsonb; v_type text; v_nat text; v_unit text; v_opts jsonb; v_reuse boolean; o jsonb; v_seen text[];
begin
  if p_sections is null or jsonb_typeof(p_sections) <> 'array' or jsonb_array_length(p_sections) not between 1 and 30 or length(p_sections::text) > 80000 then
    raise exception 'INVALID_SECTIONS' using errcode = '22023', hint = 'SECTIONS_COUNT';
  end if;
  for s in select value from jsonb_array_elements(p_sections) loop
    if jsonb_typeof(s) <> 'object' or coalesce(s ->> 'id', '') !~ '^[a-z][a-z0-9_]{0,39}$' then raise exception 'INVALID_SECTIONS' using errcode = '22023', hint = 'SECTION_ID'; end if;
    if (s ->> 'id') = any (sids) then raise exception 'INVALID_SECTIONS' using errcode = '22023', hint = 'SECTION_DUP'; end if;
    sids := sids || (s ->> 'id');
    if length(btrim(coalesce(s ->> 'title', ''))) not between 1 and 80 then raise exception 'INVALID_SECTIONS' using errcode = '22023', hint = 'SECTION_TITLE'; end if;
    if coalesce(s -> 'system', 'false'::jsonb) <> 'false'::jsonb then raise exception 'INVALID_SECTIONS' using errcode = '22023', hint = 'SECTION_SYSTEM'; end if;
    if jsonb_typeof(s -> 'fields') <> 'array' or jsonb_array_length(s -> 'fields') not between 1 and 40 then raise exception 'INVALID_SECTIONS' using errcode = '22023', hint = 'FIELDS_COUNT'; end if;
    fids := '{}'; v_fields := '[]'::jsonb;
    for f in select value from jsonb_array_elements(s -> 'fields') loop
      if jsonb_typeof(f) <> 'object' or coalesce(f ->> 'id', '') !~ '^[a-z][a-z0-9_]{0,39}$' then raise exception 'INVALID_SECTIONS' using errcode = '22023', hint = 'FIELD_ID'; end if;
      if (f ->> 'id') = any (fids) then raise exception 'INVALID_SECTIONS' using errcode = '22023', hint = 'FIELD_DUP'; end if;
      fids := fids || (f ->> 'id');
      if length(btrim(coalesce(f ->> 'label', ''))) not between 1 and 120 then raise exception 'INVALID_SECTIONS' using errcode = '22023', hint = 'FIELD_LABEL'; end if;
      v_type := coalesce(f ->> 'type', 'text');
      if v_type not in ('text', 'number', 'choice', 'yesno') then raise exception 'INVALID_SECTIONS' using errcode = '22023', hint = 'FIELD_TYPE'; end if;
      v_nat := coalesce(f ->> 'nature', private.tpl_default_nature(s ->> 'id'));
      if v_nat not in ('relato', 'achado', 'hipotese', 'plano') then raise exception 'INVALID_SECTIONS' using errcode = '22023', hint = 'FIELD_NATURE'; end if;
      if f ? 'reuse' and jsonb_typeof(f -> 'reuse') <> 'boolean' then raise exception 'INVALID_SECTIONS' using errcode = '22023', hint = 'REUSE_TYPE'; end if;
      v_reuse := coalesce((f -> 'reuse') = 'true'::jsonb, false);
      -- só relato volta no retorno: achado, hipótese e plano (conduta) nunca
      if v_reuse and v_nat <> 'relato' then raise exception 'INVALID_SECTIONS' using errcode = '22023', hint = 'REUSE_ONLY_RELATO'; end if;
      v_unit := nullif(btrim(coalesce(f ->> 'unit', '')), '');
      if v_unit is not null and (v_type <> 'number' or length(v_unit) > 12) then raise exception 'INVALID_SECTIONS' using errcode = '22023', hint = 'FIELD_UNIT'; end if;
      v_opts := null;
      if v_type = 'choice' then
        if jsonb_typeof(f -> 'options') <> 'array' or jsonb_array_length(f -> 'options') not between 2 and 12 then raise exception 'INVALID_SECTIONS' using errcode = '22023', hint = 'FIELD_OPTIONS'; end if;
        v_seen := '{}';
        for o in select value from jsonb_array_elements(f -> 'options') loop
          if jsonb_typeof(o) <> 'string' or length(btrim(o #>> '{}')) not between 1 and 60 or (btrim(o #>> '{}')) = any (v_seen) then raise exception 'INVALID_SECTIONS' using errcode = '22023', hint = 'FIELD_OPTIONS'; end if;
          v_seen := v_seen || btrim(o #>> '{}');
        end loop;
        v_opts := to_jsonb(v_seen);
      elsif f ? 'options' and f -> 'options' not in ('null'::jsonb, '[]'::jsonb) then
        raise exception 'INVALID_SECTIONS' using errcode = '22023', hint = 'FIELD_OPTIONS';
      end if;
      v_fields := v_fields || jsonb_build_array(
        jsonb_build_object('id', f ->> 'id', 'label', btrim(f ->> 'label'), 'type', v_type, 'nature', v_nat, 'reuse', v_reuse)
        || case when v_unit is not null then jsonb_build_object('unit', v_unit) else '{}'::jsonb end
        || case when v_opts is not null then jsonb_build_object('options', v_opts) else '{}'::jsonb end);
    end loop;
    v_out := v_out || jsonb_build_array(jsonb_build_object('id', s ->> 'id', 'title', btrim(s ->> 'title'), 'fields', v_fields));
  end loop;
  return v_out;
end $$;

-- ------------------------------------------------------------------ acesso ao prontuário: papéis administrativos ficam de fora
-- (antes: admin OU vínculo ativo não externo). Recepção, Financeiro, Estoque e Gestor não recebem prontuário, nem com vínculo;
-- o admin da clínica segue com o acesso que já tinha (clinic_role = 'admin').
create or replace function private.clinical_can_access_patient(p_patient uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_patient is not null and exists (
    select 1
      from public.patients pt
      join public.professionals pr on pr.clinic_id = pt.clinic_id
     where pt.id = p_patient
       and pr.profile_id = private.current_profile_id()
       and coalesce(pr.status, 'active') = 'active'
       and private.clinic_is_operational(pt.clinic_id)
       and (
         pr.clinic_role = 'admin'
         or (
           not private.tpl_blocked_role(pt.clinic_id, pr.id)
           and exists (
             select 1 from public.professional_patient_links l
              where l.patient_id = pt.id
                and l.professional_id = pr.id
                and coalesce(l.status, 'active') = 'active'
                and coalesce(l.is_external, false) = false))
       )
  )
$$;

-- ------------------------------------------------------------------ RLS / grants das tabelas
alter table public.clinical_template_versions enable row level security;
revoke all on public.clinical_template_versions from public, anon, authenticated;
grant select on public.clinical_template_versions to authenticated;
drop policy if exists clinical_template_versions_select on public.clinical_template_versions;
create policy clinical_template_versions_select on public.clinical_template_versions for select to authenticated
  using (private.tpl_can_read_id(template_id));

drop policy if exists clinical_templates_select on public.clinical_templates;
create policy clinical_templates_select on public.clinical_templates for select to authenticated
  using (private.tpl_can_read(clinic_id, scope, owner_professional_id));

-- modelo já usado num atendimento nunca é apagado (arquiva-se)
create or replace function private.clinical_template_delete_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.clinical_encounters e where e.template_id = old.id) then
    raise exception 'TEMPLATE_IN_USE' using errcode = '22023', hint = 'USE_ARCHIVE';
  end if;
  return old;
end $$;
drop trigger if exists clinical_template_delete_guard on public.clinical_templates;
create trigger clinical_template_delete_guard before delete on public.clinical_templates for each row execute function private.clinical_template_delete_guard();

-- ------------------------------------------------------------------ RPCs de modelo
create or replace function public.clinical_template_list(p_include_archived boolean default false)
returns table (id uuid, origin text, scope text, name text, description text, discipline text, kind text, version int, is_default boolean,
               archived_at timestamptz, owner_name text, used_count bigint, updated_at timestamptz, can_edit boolean, sections jsonb)
language sql stable security definer set search_path = '' as $$
  select t.id,
         case when t.clinic_id is null then 'plataforma' when t.scope = 'institutional' then 'clinica' else 'pessoal' end,
         t.scope, t.name, t.description, t.discipline, t.kind, t.version, t.is_default, t.archived_at,
         (select pf.full_name from public.professionals pr join public.profiles pf on pf.id = pr.profile_id where pr.id = t.owner_professional_id),
         (select count(*) from public.clinical_encounters e where e.template_id = t.id and e.clinic_id = private.tpl_my_clinic()),
         t.updated_at,
         private.tpl_can_write(t.clinic_id, t.scope, t.owner_professional_id),
         t.sections
    from public.clinical_templates t
   where (t.clinic_id is null or t.clinic_id = private.tpl_my_clinic())
     and private.tpl_can_read(t.clinic_id, t.scope, t.owner_professional_id)
     and (p_include_archived or t.archived_at is null)
   order by case when t.scope = 'personal' then 0 when t.clinic_id is not null then 1 else 2 end, t.kind, t.name, t.id
$$;

create or replace function public.clinical_template_save(p_id uuid, p_scope text, p_name text, p_description text, p_discipline text, p_kind text, p_sections jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; v_prof uuid; t public.clinical_templates; v_sections jsonb; v_name text := btrim(coalesce(p_name, '')); v_desc text := nullif(btrim(coalesce(p_description, '')), '');
        v_disc text := nullif(btrim(coalesce(p_discipline, '')), ''); v_id uuid; v_ver int;
begin
  if length(v_name) not between 1 and 80 then raise exception 'INVALID_NAME' using errcode = '22023'; end if;
  if v_desc is not null and length(v_desc) > 300 then raise exception 'INVALID_DESCRIPTION' using errcode = '22023'; end if;
  if p_kind is null or p_kind not in ('inicial', 'retorno') then raise exception 'INVALID_KIND' using errcode = '22023'; end if;
  if v_disc is not null and not exists (select 1 from public.disciplines d where d.code = v_disc) then raise exception 'INVALID_DISCIPLINE' using errcode = '22023'; end if;
  v_sections := private.tpl_normalize_sections(p_sections);

  if p_id is null then
    v_clinic := private.tpl_my_clinic();
    if v_clinic is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
    if p_scope = 'institutional' then
      if not private.tpl_is_manager(v_clinic) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
      v_prof := private.tpl_my_prof(v_clinic);
      insert into public.clinical_templates (clinic_id, scope, name, description, discipline, kind, version, is_default, sections, created_by, updated_by)
      values (v_clinic, 'institutional', v_name, v_desc, v_disc, p_kind, 1, false, v_sections, v_prof, v_prof) returning id into v_id;
    elsif p_scope = 'personal' then
      v_prof := private.tpl_my_prof(v_clinic);
      if v_prof is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
      insert into public.clinical_templates (clinic_id, scope, owner_professional_id, name, description, discipline, kind, version, is_default, sections, created_by, updated_by)
      values (v_clinic, 'personal', v_prof, v_name, v_desc, v_disc, p_kind, 1, false, v_sections, v_prof, v_prof) returning id into v_id;
    else
      raise exception 'INVALID_SCOPE' using errcode = '22023';
    end if;
    insert into public.clinical_template_versions (template_id, version, name, description, discipline, kind, sections, changed_by)
    values (v_id, 1, v_name, v_desc, v_disc, p_kind, v_sections, v_prof);
    return v_id;
  end if;

  select * into t from public.clinical_templates x where x.id = p_id for update;
  if not found or not private.tpl_can_read(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  if t.clinic_id is null then raise exception 'PLATFORM_READONLY' using errcode = '42501'; end if;
  if not private.tpl_can_write(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if t.archived_at is not null then raise exception 'TEMPLATE_ARCHIVED' using errcode = '22023'; end if;
  if (t.name, t.description, t.discipline, t.kind, t.sections) is not distinct from (v_name, v_desc, v_disc, p_kind, v_sections) then return t.id; end if;
  v_prof := private.tpl_my_prof(t.clinic_id);
  v_ver := t.version + 1;
  update public.clinical_templates
     set name = v_name, description = v_desc, discipline = v_disc, kind = p_kind, sections = v_sections, version = v_ver, updated_by = v_prof, updated_at = now(),
         is_default = case when t.discipline is distinct from v_disc or t.kind is distinct from p_kind then false else t.is_default end
   where id = t.id;
  insert into public.clinical_template_versions (template_id, version, name, description, discipline, kind, sections, changed_by)
  values (t.id, v_ver, v_name, v_desc, v_disc, p_kind, v_sections, v_prof);
  return t.id;
end $$;

create or replace function public.clinical_template_duplicate(p_id uuid, p_scope text default 'personal', p_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid := private.tpl_my_clinic(); t public.clinical_templates; v_prof uuid; v_sections jsonb; v_name text; v_id uuid;
begin
  if v_clinic is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select * into t from public.clinical_templates x where x.id = p_id;
  if not found or not private.tpl_can_read(t.clinic_id, t.scope, t.owner_professional_id) or (t.clinic_id is not null and t.clinic_id <> v_clinic) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  v_prof := private.tpl_my_prof(v_clinic);
  if p_scope = 'institutional' then
    if not private.tpl_is_manager(v_clinic) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  elsif p_scope = 'personal' then
    if v_prof is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  else
    raise exception 'INVALID_SCOPE' using errcode = '22023';
  end if;
  -- seção de sistema (Profissional) é do modelo Vertexa e não é copiada; campos sem natureza ganham a natural da seção
  v_sections := private.tpl_normalize_sections((select jsonb_agg(s order by o) from jsonb_array_elements(t.sections) with ordinality x(s, o)
                                                 where coalesce(s -> 'system', 'false'::jsonb) = 'false'::jsonb));
  v_name := left(coalesce(nullif(btrim(coalesce(p_name, '')), ''), 'Cópia de ' || t.name), 80);
  if p_scope = 'institutional' then
    insert into public.clinical_templates (clinic_id, scope, name, description, discipline, kind, version, is_default, sections, created_by, updated_by)
    values (v_clinic, 'institutional', v_name, t.description, t.discipline, t.kind, 1, false, v_sections, v_prof, v_prof) returning id into v_id;
  else
    insert into public.clinical_templates (clinic_id, scope, owner_professional_id, name, description, discipline, kind, version, is_default, sections, created_by, updated_by)
    values (v_clinic, 'personal', v_prof, v_name, t.description, t.discipline, t.kind, 1, false, v_sections, v_prof, v_prof) returning id into v_id;
  end if;
  insert into public.clinical_template_versions (template_id, version, name, description, discipline, kind, sections, changed_by)
  values (v_id, 1, v_name, t.description, t.discipline, t.kind, v_sections, v_prof);
  return v_id;
end $$;

create or replace function public.clinical_template_archive(p_id uuid, p_archived boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.clinical_templates;
begin
  select * into t from public.clinical_templates x where x.id = p_id for update;
  if not found or not private.tpl_can_read(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  if t.clinic_id is null then raise exception 'PLATFORM_READONLY' using errcode = '42501'; end if;
  if not private.tpl_can_write(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  update public.clinical_templates
     set archived_at = case when coalesce(p_archived, true) then coalesce(archived_at, now()) else null end,
         archived_by = case when coalesce(p_archived, true) then private.tpl_my_prof(t.clinic_id) else null end,
         is_default = case when coalesce(p_archived, true) then false else is_default end,
         updated_at = now()
   where id = t.id;
end $$;

-- só apaga o que nunca foi usado; usado → TEMPLATE_IN_USE (arquive)
create or replace function public.clinical_template_delete(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.clinical_templates;
begin
  select * into t from public.clinical_templates x where x.id = p_id for update;
  if not found or not private.tpl_can_read(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  if t.clinic_id is null then raise exception 'PLATFORM_READONLY' using errcode = '42501'; end if;
  if not private.tpl_can_write(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if exists (select 1 from public.clinical_encounters e where e.template_id = t.id) then raise exception 'TEMPLATE_IN_USE' using errcode = '22023', hint = 'USE_ARCHIVE'; end if;
  delete from public.clinical_templates where id = t.id;
end $$;

create or replace function public.clinical_template_set_default(p_id uuid, p_default boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.clinical_templates;
begin
  select * into t from public.clinical_templates x where x.id = p_id for update;
  if not found or not private.tpl_can_read(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  if t.clinic_id is null then raise exception 'PLATFORM_READONLY' using errcode = '42501'; end if;
  if not private.tpl_can_write(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if t.archived_at is not null then raise exception 'TEMPLATE_ARCHIVED' using errcode = '22023'; end if;
  if coalesce(p_default, true) then
    update public.clinical_templates o set is_default = false, updated_at = now()
     where o.is_default and o.id <> t.id and o.clinic_id = t.clinic_id and o.scope = t.scope and o.owner_professional_id is not distinct from t.owner_professional_id
       and coalesce(o.discipline, '') = coalesce(t.discipline, '') and o.kind = t.kind;
  end if;
  update public.clinical_templates set is_default = coalesce(p_default, true), updated_at = now() where id = t.id;
end $$;

create or replace function public.clinical_template_versions(p_id uuid)
returns table (version int, name text, changed_at timestamptz, changed_by_name text, sections jsonb)
language sql stable security definer set search_path = '' as $$
  select v.version, v.name, v.changed_at,
         (select pf.full_name from public.professionals pr join public.profiles pf on pf.id = pr.profile_id where pr.id = v.changed_by), v.sections
    from public.clinical_template_versions v
   where v.template_id = p_id and private.tpl_can_read_id(p_id)
   order by v.version desc
$$;

-- ------------------------------------------------------------------ abrir atendimento com modelo
-- padrão por especialidade e tipo: pessoal do profissional > da clínica > Padrão Vertexa; dentro de cada um, a especialidade dele antes da geral
create or replace function private.tpl_pick_default(p_clinic uuid, p_prof uuid, p_kind text) returns uuid language sql stable security definer set search_path = '' as $$
  select t.id from public.clinical_templates t
   where t.archived_at is null and t.kind = p_kind and t.is_default
     and (t.clinic_id is null or (t.clinic_id = p_clinic and (t.scope = 'institutional' or (t.scope = 'personal' and t.owner_professional_id = p_prof))))
     and (t.discipline is null or exists (select 1 from public.professional_disciplines d where d.professional_id = p_prof and d.discipline = t.discipline))
   order by case when t.scope = 'personal' then 0 when t.clinic_id is not null then 1 else 2 end,
            case when t.discipline is null then 1 else 0 end, t.id
   limit 1
$$;

-- campos reaproveitáveis do retorno: só relato marcado no modelo NOVO e que também era relato no modelo da consulta anterior.
-- Nunca achado, hipótese ou plano/conduta. Guarda de onde veio e a data (mantém a origem se já era trazido antes).
create or replace function private.tpl_carry_fields(p_snapshot jsonb, p_prev public.clinical_encounters) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(q.k, q.entry), '{}'::jsonb) from (
    select (s ->> 'id') || '.' || (f ->> 'id') as k,
           jsonb_build_object('value', btrim(pf ->> 'value'), 'sources', '[]'::jsonb, 'locked', false, 'by', 'carried', 'updated_at', now(),
             'carried_from', coalesce(pf -> 'carried_from', jsonb_build_object('encounter_id', p_prev.id, 'date', p_prev.finalized_at))) as entry
      from jsonb_array_elements(p_snapshot -> 'sections') s
      cross join lateral jsonb_array_elements(s -> 'fields') f
      cross join lateral (select p_prev.final_fields -> ((s ->> 'id') || '.' || (f ->> 'id')) as pf) x
     where coalesce(s -> 'system', 'false'::jsonb) = 'false'::jsonb
       and (f -> 'reuse') = 'true'::jsonb
       and coalesce(f ->> 'nature', private.tpl_default_nature(s ->> 'id')) = 'relato'
       and btrim(coalesce(pf ->> 'value', '')) <> ''
       and exists (select 1 from jsonb_array_elements(p_prev.template_snapshot -> 'sections') ps
                     cross join lateral jsonb_array_elements(ps -> 'fields') pff
                    where (ps ->> 'id') = (s ->> 'id') and (pff ->> 'id') = (f ->> 'id')
                      and coalesce(pff ->> 'nature', private.tpl_default_nature(ps ->> 'id')) = 'relato')
  ) q
$$;

drop function if exists public.clinical_start_encounter(uuid, uuid);
create or replace function public.clinical_start_encounter(p_patient uuid, p_template uuid default null, p_kind text default null, p_blank boolean default false, p_reuse boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; v_prof uuid; v_tpl public.clinical_templates; v_id uuid; v_kind text; v_prev public.clinical_encounters; v_snap jsonb; v_carried jsonb := '{}'::jsonb;
begin
  if not private.clinical_can_access_patient(p_patient) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  select clinic_id into v_clinic from public.patients where id = p_patient;
  v_prof := private.clinical_current_professional(v_clinic);
  if v_prof is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_kind is not null and p_kind not in ('inicial', 'retorno') then raise exception 'INVALID_KIND' using errcode = '22023'; end if;

  select * into v_prev from public.clinical_encounters e
   where e.patient_id = p_patient and e.status = 'finalizado' and not e.is_demo order by e.finalized_at desc limit 1;
  v_kind := coalesce(p_kind, case when v_prev.id is not null then 'retorno' else 'inicial' end);
  if coalesce(p_reuse, false) and (v_kind <> 'retorno' or coalesce(p_blank, false)) then raise exception 'REUSE_ONLY_RETURN' using errcode = '22023', hint = 'REUSE_ONLY_RETURN'; end if;

  if coalesce(p_blank, false) then
    v_snap := jsonb_build_object('name', 'Em branco (texto livre)', 'version', 1, 'scope', 'blank', 'kind', v_kind,
      'sections', jsonb_build_array(jsonb_build_object('id', 'livre', 'title', 'Anotações da consulta',
        'fields', jsonb_build_array(jsonb_build_object('id', 'texto', 'label', 'Texto livre', 'type', 'text', 'nature', 'relato', 'reuse', false)))));
  else
    if p_template is not null then
      select * into v_tpl from public.clinical_templates t
       where t.id = p_template and t.archived_at is null and (t.clinic_id is null or t.clinic_id = v_clinic)
         and private.tpl_can_read(t.clinic_id, t.scope, t.owner_professional_id);
    else
      select * into v_tpl from public.clinical_templates t where t.id = private.tpl_pick_default(v_clinic, v_prof, v_kind);
      if v_tpl.id is null then
        select * into v_tpl from public.clinical_templates t where t.clinic_id is null and t.is_default and t.archived_at is null order by t.kind = v_kind desc, t.created_at desc limit 1;
      end if;
    end if;
    if v_tpl.id is null then raise exception 'TEMPLATE_NOT_FOUND' using errcode = 'P0002'; end if;
    v_snap := jsonb_build_object('name', v_tpl.name, 'version', v_tpl.version, 'sections', v_tpl.sections,
                                 'scope', case when v_tpl.clinic_id is null then 'platform' else v_tpl.scope end, 'kind', v_kind);
  end if;

  insert into public.clinical_encounters (clinic_id, patient_id, professional_id, template_id, template_snapshot, kind, template_version, started_blank,
                                          reused_from_encounter_id)
  values (v_clinic, p_patient, v_prof, v_tpl.id, v_snap, v_kind, (v_snap ->> 'version')::int, coalesce(p_blank, false),
          case when coalesce(p_reuse, false) and v_prev.id is not null then v_prev.id end)
  returning id into v_id;

  if coalesce(p_reuse, false) and v_prev.id is not null then
    v_carried := private.tpl_carry_fields(v_snap, v_prev);
  end if;
  insert into public.clinical_records (encounter_id, clinic_id, fields) values (v_id, v_clinic, v_carried);
  if v_carried <> '{}'::jsonb then
    insert into public.clinical_record_versions (encounter_id, clinic_id, action, after_value, actor_professional_id)
    values (v_id, v_clinic, 'carry', jsonb_build_object('from_encounter', v_prev.id, 'keys', (select jsonb_agg(k order by k) from jsonb_object_keys(v_carried) k)), v_prof);
  end if;
  return v_id;
end $$;

-- opções da tela "Iniciar atendimento": tipo sugerido, última consulta, padrão por tipo e modelos disponíveis
create or replace function public.clinical_start_options(p_patient uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_clinic uuid; v_prof uuid; v_prev public.clinical_encounters; v_out jsonb;
begin
  if not private.clinical_can_access_patient(p_patient) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select clinic_id into v_clinic from public.patients where id = p_patient;
  v_prof := private.clinical_current_professional(v_clinic);
  if v_prof is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select * into v_prev from public.clinical_encounters e where e.patient_id = p_patient and e.status = 'finalizado' and not e.is_demo order by e.finalized_at desc limit 1;
  v_out := jsonb_build_object(
    'suggested_kind', case when v_prev.id is not null then 'retorno' else 'inicial' end,
    'last', case when v_prev.id is not null then jsonb_build_object('id', v_prev.id, 'finalized_at', v_prev.finalized_at,
              'professional_name', (select pf.full_name from public.professionals pr join public.profiles pf on pf.id = pr.profile_id where pr.id = v_prev.professional_id)) end,
    'disciplines', coalesce((select jsonb_agg(d.discipline order by d.discipline) from public.professional_disciplines d where d.professional_id = v_prof), '[]'::jsonb),
    'defaults', jsonb_build_object('inicial', private.tpl_pick_default(v_clinic, v_prof, 'inicial'), 'retorno', private.tpl_pick_default(v_clinic, v_prof, 'retorno')),
    'templates', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'description', t.description,
               'origin', case when t.clinic_id is null then 'plataforma' when t.scope = 'institutional' then 'clinica' else 'pessoal' end,
               'discipline', t.discipline, 'kind', t.kind, 'version', t.version, 'is_default', t.is_default,
               'reusable_labels', (select coalesce(jsonb_agg(f ->> 'label'), '[]'::jsonb)
                                     from jsonb_array_elements(t.sections) s cross join lateral jsonb_array_elements(s -> 'fields') f
                                    where coalesce(s -> 'system', 'false'::jsonb) = 'false'::jsonb and (f -> 'reuse') = 'true'::jsonb
                                      and coalesce(f ->> 'nature', private.tpl_default_nature(s ->> 'id')) = 'relato'))
               order by case when t.scope = 'personal' then 0 when t.clinic_id is not null then 1 else 2 end, t.name, t.id)
        from public.clinical_templates t
       where t.archived_at is null and (t.clinic_id is null or t.clinic_id = v_clinic) and private.tpl_can_read(t.clinic_id, t.scope, t.owner_professional_id)), '[]'::jsonb));
  return v_out;
end $$;

-- ------------------------------------------------------------------ gravar campo: respeita o tipo (número, escolha, sim/não)
create or replace function public.clinical_save_field(p_encounter uuid, p_key text, p_value text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.clinical_encounters; r public.clinical_records; v_before jsonb; v_new jsonb; v_prof uuid; v_field jsonb; v_val text := coalesce(p_value, '');
begin
  select * into e from public.clinical_encounters where id = p_encounter for update;
  if not found or not private.clinical_can_access_patient(e.patient_id) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if e.status in ('finalizado','cancelado') then raise exception 'ENCOUNTER_NOT_EDITABLE' using errcode = '22023'; end if;
  if not private.clinical_template_has_key(e.template_snapshot, p_key) then
    raise exception 'INVALID_FIELD' using errcode = '22023';
  end if;
  if length(v_val) > 8000 then raise exception 'VALUE_TOO_LONG' using errcode = '22023'; end if;
  select f into v_field from jsonb_array_elements(e.template_snapshot -> 'sections') s cross join lateral jsonb_array_elements(s -> 'fields') f
   where coalesce((s ->> 'system')::boolean, false) = false and (s ->> 'id') || '.' || (f ->> 'id') = p_key limit 1;
  if btrim(v_val) <> '' then
    case coalesce(v_field ->> 'type', 'text')
      when 'number' then
        if btrim(v_val) !~ '^-?[0-9]{1,12}([.,][0-9]{1,6})?$' then raise exception 'INVALID_VALUE' using errcode = '22023', hint = 'NUMBER'; end if;
        v_val := btrim(v_val);
      when 'yesno' then
        if btrim(v_val) not in ('Sim', 'Não') then raise exception 'INVALID_VALUE' using errcode = '22023', hint = 'YESNO'; end if;
        v_val := btrim(v_val);
      when 'choice' then
        if not jsonb_exists(coalesce(v_field -> 'options', '[]'::jsonb), btrim(v_val)) then raise exception 'INVALID_VALUE' using errcode = '22023', hint = 'CHOICE'; end if;
        v_val := btrim(v_val);
      else null;
    end case;
  end if;
  select * into r from public.clinical_records where encounter_id = p_encounter for update;
  v_prof := private.clinical_current_professional(e.clinic_id);
  v_before := r.fields -> p_key;
  v_new := jsonb_build_object(
    'value', v_val,
    'sources', coalesce(v_before -> 'sources', '[]'::jsonb),
    'locked', true, 'by', 'manual', 'updated_at', now());
  update public.clinical_records
     set fields = jsonb_set(fields, array[p_key], v_new, true), version = version + 1, updated_at = now()
   where encounter_id = p_encounter;
  insert into public.clinical_record_versions (encounter_id, clinic_id, action, field_key, before_value, after_value, actor_professional_id)
  values (p_encounter, e.clinic_id, 'manual', p_key, v_before, v_new, v_prof);
  return v_new;
end $$;

-- lista de atendimentos do paciente com o modelo e o tipo
drop function if exists public.clinical_list_encounters(uuid);
create or replace function public.clinical_list_encounters(p_patient uuid)
returns table (id uuid, status text, started_at timestamptz, ended_at timestamptz, finalized_at timestamptz,
               professional_name text, is_demo boolean, agreements_sent_at timestamptz, kind text, template_name text, template_version int, reused boolean)
language sql stable security definer set search_path = '' as $$
  select e.id, e.status, e.started_at, e.ended_at, e.finalized_at,
         (select pf.full_name from public.professionals pr join public.profiles pf on pf.id = pr.profile_id
           where pr.id = e.professional_id) as professional_name,
         e.is_demo, e.agreements_sent_at, e.kind, e.template_snapshot ->> 'name', e.template_version, e.reused_from_encounter_id is not null
    from public.clinical_encounters e
   where e.patient_id = p_patient and private.clinical_can_access_patient(p_patient)
   order by e.started_at desc
$$;

-- ------------------------------------------------------------------ sementes: o modelo padrão de 13/11 vira o institucional "Padrão Vertexa"
-- v1 (antigo, não padrão) é arquivado (continua ligado aos atendimentos que o usaram); v2 segue padrão da consulta inicial.
update public.clinical_templates set archived_at = coalesce(archived_at, now()), is_default = false where clinic_id is null and version = 1 and name = 'Consulta de emagrecimento (padrão)';
update public.clinical_templates set kind = 'inicial', scope = 'institutional',
       description = 'Modelo padrão da Vertexa para a primeira consulta: história, antecedentes, exame físico, hipóteses e conduta.'
 where clinic_id is null and version = 2 and name = 'Prontuário padrão Vertexa (v2)';

create or replace function pg_temp.tpl_seed_field(p_section text, f jsonb) returns jsonb language sql as $$
  select f || jsonb_build_object('nature', private.tpl_default_nature(p_section), 'reuse', p_section in ('antecedentes_pessoais', 'medicacoes', 'suplementos', 'antecedentes_familiares'))
          || case (p_section || '.' || (f ->> 'id'))
               when 'exame_fisico.peso' then '{"type":"number","unit":"kg"}'::jsonb
               when 'exame_fisico.altura' then '{"type":"number","unit":"cm"}'::jsonb
               when 'exame_fisico.circunferencia_abdominal' then '{"type":"number","unit":"cm"}'::jsonb
               when 'exame_fisico.frequencia_cardiaca' then '{"type":"number","unit":"bpm"}'::jsonb
               when 'identificacao.tipo_atendimento' then '{"type":"choice","options":["Presencial","Online"]}'::jsonb
               else '{"type":"text"}'::jsonb end
$$;

insert into public.clinical_templates (clinic_id, scope, name, description, kind, version, is_default, sections)
select null, 'institutional', 'Retorno padrão Vertexa',
       'Modelo padrão da Vertexa para o retorno. Traz da última consulta só o histórico e as medicações em uso; exame físico, hipóteses e conduta ficam em branco.',
       'retorno', 1, true,
       (select jsonb_agg((s - 'fields') || jsonb_build_object('fields', (select jsonb_agg(pg_temp.tpl_seed_field(s ->> 'id', f) order by fo) from jsonb_array_elements(s -> 'fields') with ordinality ff(f, fo))) order by so)
          from jsonb_array_elements(v2.sections) with ordinality ss(s, so))
  from public.clinical_templates v2
 where v2.clinic_id is null and v2.version = 2 and v2.name = 'Prontuário padrão Vertexa (v2)'
   and not exists (select 1 from public.clinical_templates x where x.clinic_id is null and x.kind = 'retorno');

insert into public.clinical_template_versions (template_id, version, name, description, discipline, kind, sections)
select t.id, t.version, t.name, t.description, t.discipline, t.kind, t.sections from public.clinical_templates t
 where not exists (select 1 from public.clinical_template_versions v where v.template_id = t.id and v.version = t.version);

-- ------------------------------------------------------------------ grants
do $$
declare f text;
begin
  foreach f in array array[
    'clinical_template_list(boolean)', 'clinical_template_save(uuid,text,text,text,text,text,jsonb)', 'clinical_template_duplicate(uuid,text,text)',
    'clinical_template_archive(uuid,boolean)', 'clinical_template_delete(uuid)', 'clinical_template_set_default(uuid,boolean)', 'clinical_template_versions(uuid)',
    'clinical_start_encounter(uuid,uuid,text,boolean,boolean)', 'clinical_start_options(uuid)', 'clinical_save_field(uuid,text,text)', 'clinical_list_encounters(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array[
    'private.tpl_blocked_role(uuid,uuid)', 'private.tpl_no_desk_role(uuid,uuid)', 'private.tpl_my_prof(uuid)', 'private.tpl_my_clinic()', 'private.tpl_is_manager(uuid)',
    'private.tpl_reads_institutional(uuid)', 'private.tpl_reads_platform()', 'private.tpl_can_read(uuid,text,uuid)', 'private.tpl_can_write(uuid,text,uuid)',
    'private.tpl_can_read_id(uuid)', 'private.tpl_default_nature(text)', 'private.tpl_normalize_sections(jsonb)', 'private.tpl_pick_default(uuid,uuid,text)',
    'private.clinical_can_access_patient(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  -- só a RPC chama: ninguém executa isto direto
  execute 'revoke all on function private.tpl_carry_fields(jsonb, public.clinical_encounters) from public, anon, authenticated';
  execute 'revoke all on function private.clinical_template_delete_guard() from public, anon, authenticated';
end $$;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261204140000', '20261204140000_c2055_e5_prontuario_modelos.sql',
        'Quadro #2055 E5: modelos de prontuário (institucional/pessoal, por especialidade e tipo, campos estruturados, versões, padrão, arquivar), retorno com reaproveitamento seguro e prontuário fechado a papéis administrativos.',
        'C2055-E5');
