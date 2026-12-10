-- =====================================================================================
-- VERTEXA — Quadro #2570, Entrega 7: documentos ao paciente (modelos da clínica, declaração de comparecimento, dados do cabeçalho).
--
-- O que a Dra. pediu: largar a Doctoralia e emitir pela Vertexa os documentos que o paciente pede (declaração de comparecimento e afins),
-- com texto de modelo que se preenche sozinho (paciente, profissional, data e hora da consulta, local), revisão antes de emitir, histórico
-- imutável e PDF com a marca da clínica.
--
-- O que muda (tudo aditivo; reaproveita o fluxo de emissão da E9: sessão + doc_insert, documento imutável, log, RLS):
--  * clinical_documents / clinical_document_sessions: o tipo 'declaracao' e o provedor 'vertexa' passam a existir. 'vertexa' = documento emitido
--    pela própria clínica, sem provedor de prescrição: não é "demonstração" (is_demo = false), então o PDF não sai com a faixa de demonstração.
--    Receita, atestado, exames e relatório seguem exatamente como estavam (provedor da clínica).
--  * patient_doc_templates: modelos de documento ao paciente, no mesmo padrão dos modelos de exame (Vertexa só leitura, da clínica, pessoal;
--    arquivar e restaurar; nunca apagar). Campos entre chaves duplas ({{paciente_nome}}) são validados no banco.
--    Semente Vertexa: «Declaração de comparecimento».
--  * professional_doc_profile: endereço e telefone da profissional para o cabeçalho; o registro (CRM etc.) continua em professionals.registry_number
--    e também pode ser ajustado por pdoc_profile_save. Quem grava: a própria profissional ou o administrador da clínica.
--  * patient_document_issues: o que o documento emitido tinha no cabeçalho e no evento (endereço, telefone, local, início e fim da consulta,
--    modelo usado). Imutável como o documento.
--  * RPCs: pdoc_template_list/save/duplicate/archive, pdoc_context (campos para preencher), pdoc_issue (emite), pdoc_header (cabeçalho do PDF),
--    pdoc_profile_get/save. Recepção, Financeiro e Estoque não leem modelo nem emitem (a Recepção continua só reenviando, como na E9).
--
-- Rollback: drop function public.pdoc_*(…), private.pdoc_*(…); drop table public.patient_document_issues, public.professional_doc_profile,
--   public.patient_doc_templates; (os tipos novos nas restrições só podem sair se não houver documento 'declaracao'/'vertexa').
-- =====================================================================================

-- ------------------------------------------------------------------ tipo 'declaracao' e provedor 'vertexa'
do $$
declare r record;
begin
  for r in select c.conrelid::regclass::text as t, c.conname
             from pg_constraint c
            where c.contype = 'c' and c.conrelid in ('public.clinical_documents'::regclass, 'public.clinical_document_sessions'::regclass)
              and (pg_get_constraintdef(c.oid) like '%''memed''%' or pg_get_constraintdef(c.oid) like '%''relatorio''%')
  loop
    execute format('alter table %s drop constraint %I', r.t, r.conname);
  end loop;
  alter table public.clinical_documents add constraint clinical_documents_provider_chk check (provider in ('demo','memed','nexodata','vertexa'));
  alter table public.clinical_documents add constraint clinical_documents_doc_type_chk check (doc_type in ('receita','atestado','exames','relatorio','declaracao'));
  alter table public.clinical_document_sessions add constraint clinical_document_sessions_provider_chk check (provider in ('demo','memed','nexodata','vertexa'));
  alter table public.clinical_document_sessions add constraint clinical_document_sessions_doc_type_chk check (doc_type in ('receita','atestado','exames','relatorio','declaracao'));
end $$;

-- ------------------------------------------------------------------ modelos de documento ao paciente
create table if not exists public.patient_doc_templates (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid references public.clinics(id) on delete cascade,            -- nulo = modelo Vertexa (só leitura)
  scope text not null default 'institutional',
  owner_professional_id uuid references public.professionals(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  body text not null check (char_length(btrim(body)) between 10 and 8000),
  version int not null default 1,
  archived_at timestamptz,
  archived_by uuid references public.professionals(id) on delete set null,
  created_by uuid references public.professionals(id) on delete set null,
  updated_by uuid references public.professionals(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint patient_doc_templates_scope_chk check (
    (scope = 'institutional' and owner_professional_id is null)
    or (scope = 'personal' and owner_professional_id is not null and clinic_id is not null))
);
create unique index if not exists patient_doc_templates_title_uq on public.patient_doc_templates
  (coalesce(clinic_id, '00000000-0000-0000-0000-000000000000'::uuid), scope,
   coalesce(owner_professional_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(title)))
  where archived_at is null;
create index if not exists patient_doc_templates_clinic_idx on public.patient_doc_templates (clinic_id, scope) where archived_at is null;

-- endereço e telefone da profissional (cabeçalho dos documentos)
create table if not exists public.professional_doc_profile (
  professional_id uuid primary key references public.professionals(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  address text check (address is null or char_length(address) <= 240),
  phone text check (phone is null or char_length(phone) <= 30),
  updated_by uuid,
  updated_at timestamptz not null default now()
);

-- o que o documento emitido mostrava no cabeçalho e no evento (imutável)
create table if not exists public.patient_document_issues (
  document_id uuid primary key references public.clinical_documents(id) on delete restrict,
  clinic_id uuid not null,
  patient_id uuid not null,
  template_id uuid,
  template_title text,
  template_version int,
  professional_address text,
  professional_phone text,
  place text,
  event_start timestamptz,
  event_end timestamptz,
  agenda_appointment_id uuid,
  encounter_id uuid,
  created_at timestamptz not null default now(),
  check (event_end is null or event_start is null or event_end >= event_start)
);
create index if not exists patient_document_issues_patient_idx on public.patient_document_issues (patient_id);
drop trigger if exists patient_document_issues_immutable on public.patient_document_issues;
create trigger patient_document_issues_immutable before update or delete on public.patient_document_issues for each row execute function private.doc_immutable();
drop trigger if exists patient_document_issues_no_truncate on public.patient_document_issues;
create trigger patient_document_issues_no_truncate before truncate on public.patient_document_issues for each statement execute function private.doc_immutable();

-- ------------------------------------------------------------------ RLS
alter table public.patient_doc_templates enable row level security;
alter table public.professional_doc_profile enable row level security;
alter table public.patient_document_issues enable row level security;
revoke all on public.patient_doc_templates, public.professional_doc_profile, public.patient_document_issues from public, anon, authenticated;
grant select on public.patient_doc_templates, public.patient_document_issues to authenticated;
grant select, insert, update, delete on public.patient_doc_templates, public.professional_doc_profile, public.patient_document_issues to service_role;

drop policy if exists patient_doc_templates_select on public.patient_doc_templates;
create policy patient_doc_templates_select on public.patient_doc_templates for select to authenticated
  using (private.tpl_can_read(clinic_id, scope, owner_professional_id));
drop policy if exists patient_document_issues_select on public.patient_document_issues;
create policy patient_document_issues_select on public.patient_document_issues for select to authenticated
  using (private.doc_can_content(clinic_id, patient_id));

-- ------------------------------------------------------------------ validação do texto do modelo
-- campos conhecidos (o que se preenche sozinho); qualquer outro nome entre chaves duplas é recusado
create or replace function private.pdoc_fields() returns text[] language sql immutable set search_path = '' as $$
  select array['paciente_nome','paciente_cpf','paciente_nascimento','paciente_endereco','profissional_nome','profissional_registro',
               'profissional_endereco','profissional_telefone','consulta_data','consulta_inicio','consulta_fim','local','clinica_nome','data_hoje']
$$;

create or replace function private.pdoc_check_body(p_body text) returns text language plpgsql immutable set search_path = '' as $$
declare v_body text := btrim(coalesce(p_body, '')); m text[]; v_rest text;
begin
  if char_length(v_body) not between 10 and 8000 then raise exception 'INVALID_BODY' using errcode = '22023'; end if;
  for m in select x from regexp_matches(v_body, '\{\{\s*([A-Za-z0-9_]+)\s*\}\}', 'g') as x loop
    if not (lower(m[1]) = any (private.pdoc_fields())) then raise exception 'INVALID_FIELD' using errcode = '22023', hint = m[1]; end if;
  end loop;
  v_rest := regexp_replace(v_body, '\{\{\s*[A-Za-z0-9_]+\s*\}\}', '', 'g');
  if v_rest like '%{{%' or v_rest like '%}}%' then raise exception 'INVALID_FIELD' using errcode = '22023', hint = 'chaves'; end if;
  return v_body;
end $$;

-- ------------------------------------------------------------------ RPCs do catálogo (mesmo padrão dos modelos de exame)
create or replace function public.pdoc_template_list(p_include_archived boolean default false)
returns table (id uuid, origin text, scope text, title text, body text, version int, archived_at timestamptz, owner_name text, can_edit boolean, used_count bigint, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select t.id, case when t.clinic_id is null then 'plataforma' when t.scope = 'institutional' then 'clinica' else 'pessoal' end, t.scope, t.title, t.body, t.version, t.archived_at,
         (select pf.full_name from public.professionals pr join public.profiles pf on pf.id = pr.profile_id where pr.id = t.owner_professional_id),
         private.tpl_can_write(t.clinic_id, t.scope, t.owner_professional_id),
         (select count(*) from public.patient_document_issues i where i.template_id = t.id), t.updated_at
    from public.patient_doc_templates t
   where (p_include_archived or t.archived_at is null)
     and (t.clinic_id is null or t.clinic_id = private.tpl_my_clinic())
     and private.tpl_can_read(t.clinic_id, t.scope, t.owner_professional_id)
   order by case when t.scope = 'personal' then 0 when t.clinic_id is not null then 1 else 2 end, lower(t.title), t.id
$$;

create or replace function public.pdoc_template_save(p_id uuid, p_scope text, p_title text, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; v_prof uuid; t public.patient_doc_templates; v_id uuid; v_title text := btrim(coalesce(p_title, '')); v_body text;
begin
  if char_length(v_title) not between 1 and 80 then raise exception 'INVALID_TITLE' using errcode = '22023'; end if;
  v_body := private.pdoc_check_body(p_body);

  if p_id is null then
    v_clinic := private.tpl_my_clinic();
    if v_clinic is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
    v_prof := private.tpl_my_prof(v_clinic);
    if p_scope = 'institutional' then
      if not private.tpl_is_manager(v_clinic) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
      insert into public.patient_doc_templates (clinic_id, scope, title, body, created_by, updated_by) values (v_clinic, 'institutional', v_title, v_body, v_prof, v_prof) returning id into v_id;
    elsif p_scope = 'personal' then
      if v_prof is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
      insert into public.patient_doc_templates (clinic_id, scope, owner_professional_id, title, body, created_by, updated_by) values (v_clinic, 'personal', v_prof, v_title, v_body, v_prof, v_prof) returning id into v_id;
    else
      raise exception 'INVALID_SCOPE' using errcode = '22023';
    end if;
    return v_id;
  end if;

  select * into t from public.patient_doc_templates x where x.id = p_id for update;
  if not found or not private.tpl_can_read(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  if t.clinic_id is null then raise exception 'PLATFORM_READONLY' using errcode = '42501'; end if;
  if not private.tpl_can_write(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if t.archived_at is not null then raise exception 'TEMPLATE_ARCHIVED' using errcode = '22023'; end if;
  if (t.title, t.body) is not distinct from (v_title, v_body) then return t.id; end if;
  update public.patient_doc_templates set title = v_title, body = v_body, version = t.version + 1, updated_by = private.tpl_my_prof(t.clinic_id), updated_at = now() where id = t.id;
  return t.id;
end $$;

create or replace function public.pdoc_template_duplicate(p_id uuid, p_scope text default 'personal')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid := private.tpl_my_clinic(); t public.patient_doc_templates; v_prof uuid; v_id uuid; v_title text;
begin
  if v_clinic is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select * into t from public.patient_doc_templates x where x.id = p_id;
  if not found or not private.tpl_can_read(t.clinic_id, t.scope, t.owner_professional_id) or (t.clinic_id is not null and t.clinic_id <> v_clinic) then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  v_prof := private.tpl_my_prof(v_clinic);
  if p_scope = 'institutional' then
    if not private.tpl_is_manager(v_clinic) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  elsif p_scope = 'personal' then
    if v_prof is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  else
    raise exception 'INVALID_SCOPE' using errcode = '22023';
  end if;
  v_title := left('Cópia de ' || t.title, 80);
  if p_scope = 'institutional' then
    insert into public.patient_doc_templates (clinic_id, scope, title, body, created_by, updated_by) values (v_clinic, 'institutional', v_title, t.body, v_prof, v_prof) returning id into v_id;
  else
    insert into public.patient_doc_templates (clinic_id, scope, owner_professional_id, title, body, created_by, updated_by) values (v_clinic, 'personal', v_prof, v_title, t.body, v_prof, v_prof) returning id into v_id;
  end if;
  return v_id;
end $$;

create or replace function public.pdoc_template_archive(p_id uuid, p_archived boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.patient_doc_templates;
begin
  select * into t from public.patient_doc_templates x where x.id = p_id for update;
  if not found or not private.tpl_can_read(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  if t.clinic_id is null then raise exception 'PLATFORM_READONLY' using errcode = '42501'; end if;
  if not private.tpl_can_write(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  update public.patient_doc_templates
     set archived_at = case when coalesce(p_archived, true) then coalesce(archived_at, now()) else null end,
         archived_by = case when coalesce(p_archived, true) then private.tpl_my_prof(t.clinic_id) else null end, updated_at = now()
   where id = t.id;
end $$;

-- ------------------------------------------------------------------ dados do cabeçalho da profissional
-- p_professional nulo = a própria profissional. Admin da clínica lê/grava a de qualquer profissional da clínica.
create or replace function private.pdoc_profile_target(p_professional uuid) returns public.professionals language plpgsql stable security definer set search_path = '' as $$
declare pr public.professionals;
begin
  if p_professional is null then
    select * into pr from public.professionals x where x.profile_id = private.current_profile_id() and coalesce(x.status, 'active') = 'active' order by x.id limit 1;
  else
    select * into pr from public.professionals x where x.id = p_professional;
  end if;
  if pr.id is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if not (pr.profile_id = private.current_profile_id() or private.is_clinic_admin(pr.clinic_id)) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not private.clinic_is_operational(pr.clinic_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  return pr;
end $$;

create or replace function public.pdoc_profile_get(p_professional uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare pr public.professionals := private.pdoc_profile_target(p_professional);
begin
  return jsonb_build_object('professional_id', pr.id, 'name', (select pf.full_name from public.profiles pf where pf.id = pr.profile_id), 'registry_number', pr.registry_number,
    'specialty', pr.specialty, 'address', (select d.address from public.professional_doc_profile d where d.professional_id = pr.id),
    'phone', (select d.phone from public.professional_doc_profile d where d.professional_id = pr.id));
end $$;

create or replace function public.pdoc_profile_save(p_professional uuid, p_registry text, p_address text, p_phone text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare pr public.professionals := private.pdoc_profile_target(p_professional); v_reg text := nullif(btrim(coalesce(p_registry, '')), ''); v_addr text := nullif(btrim(coalesce(p_address, '')), '');
        v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
begin
  if v_reg is not null and char_length(v_reg) not between 3 and 40 then raise exception 'INVALID_REGISTRY' using errcode = '22023'; end if;
  if char_length(coalesce(v_addr, '')) > 240 then raise exception 'INVALID_ADDRESS' using errcode = '22023'; end if;
  if v_phone is not null and (char_length(v_phone) > 30 or v_phone !~ '^[0-9 ()+.-]{8,30}$') then raise exception 'INVALID_PHONE' using errcode = '22023'; end if;
  -- registro em branco = não mexe (tirar o registro tiraria o direito de emitir sem querer)
  if v_reg is not null and v_reg is distinct from pr.registry_number then
    update public.professionals set registry_number = v_reg where id = pr.id;
    perform private.fin_log(pr.clinic_id, null, 'professional_registry', pr.id, 'update', jsonb_build_object('registry', pr.registry_number), jsonb_build_object('registry', v_reg), null);
  end if;
  insert into public.professional_doc_profile (professional_id, clinic_id, address, phone, updated_by) values (pr.id, pr.clinic_id, v_addr, v_phone, private.current_profile_id())
    on conflict (professional_id) do update set address = excluded.address, phone = excluded.phone, updated_by = excluded.updated_by, updated_at = now();
  return public.pdoc_profile_get(pr.id);
end $$;

-- ------------------------------------------------------------------ campos para preencher o modelo
-- Devolve o que a Vertexa já sabe: paciente, profissional que emite, clínica, local e horário da consulta (da agenda, do atendimento ou nenhum),
-- mais as consultas recentes do paciente para escolher. O CPF do paciente não fica cadastrado: a profissional informa na revisão.
create or replace function public.pdoc_context(p_patient uuid, p_agenda_appointment uuid default null, p_encounter uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid := private.patient_clinic(p_patient); v_pro uuid; v_pat jsonb; v_prof jsonb; v_cname text; v_addr text; v_event jsonb := null; v_recent jsonb; a record; e record;
begin
  if v_clinic is null or private.doc_kind(v_clinic) <> 'clinical' or not private.doc_can_content(v_clinic, p_patient) then raise exception 'forbidden' using errcode = '42501'; end if;
  v_pro := coalesce(private.doc_emitter(v_clinic), private.tpl_my_prof(v_clinic));
  select jsonb_build_object('id', pt.id, 'name', pf.full_name, 'birth_date', pt.birth_date) into v_pat
    from public.patients pt join public.profiles pf on pf.id = pt.profile_id where pt.id = p_patient;
  select c.name into v_cname from public.clinics c where c.id = v_clinic;
  if v_pro is not null then
    select jsonb_build_object('id', pr.id, 'name', pf.full_name, 'registry_number', pr.registry_number, 'specialty', pr.specialty, 'address', d.address, 'phone', d.phone) into v_prof
      from public.professionals pr join public.profiles pf on pf.id = pr.profile_id left join public.professional_doc_profile d on d.professional_id = pr.id where pr.id = v_pro;
    v_addr := v_prof ->> 'address';
  end if;
  if p_agenda_appointment is not null then
    select x.id, x.starts_at, x.ends_at, x.title into a from public.appointments x where x.id = p_agenda_appointment and x.clinic_id = v_clinic and x.patient_id = p_patient;
    if a.id is null then raise exception 'APPOINTMENT_INVALID' using errcode = '22023'; end if;
    v_event := jsonb_build_object('source', 'agenda', 'agenda_appointment_id', a.id, 'start', a.starts_at, 'end', a.ends_at, 'title', a.title);
  elsif p_encounter is not null then
    select x.id, x.started_at, x.ended_at into e from public.clinical_encounters x where x.id = p_encounter and x.clinic_id = v_clinic and x.patient_id = p_patient;
    if e.id is null then raise exception 'ENCOUNTER_INVALID' using errcode = '22023'; end if;
    v_event := jsonb_build_object('source', 'encounter', 'encounter_id', e.id, 'start', e.started_at, 'end', e.ended_at);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'start', r.starts_at, 'end', r.ends_at) order by r.starts_at desc), '[]'::jsonb) into v_recent
    from (select x.id, x.title, x.starts_at, x.ends_at from public.appointments x where x.clinic_id = v_clinic and x.patient_id = p_patient and x.starts_at <= now() + interval '1 day'
           order by x.starts_at desc limit 15) r;
  return jsonb_build_object('patient', v_pat, 'professional', v_prof, 'clinic_name', v_cname, 'default_place', case when coalesce(v_addr, '') <> '' then v_cname || ' — ' || v_addr else v_cname end,
    'event', v_event, 'recent_appointments', v_recent, 'can_emit', private.doc_emitter(v_clinic) is not null);
end $$;

-- ------------------------------------------------------------------ emitir
-- Reaproveita a linha comum de gravação da E9 (private.doc_insert): documento imutável, hash, log e linha do tempo do paciente.
-- p_request_id: chave do clique (repetir = mesmo documento). Não há provedor: provider 'vertexa', sem faixa de demonstração.
create or replace function public.pdoc_issue(p_patient uuid, p_template uuid, p_title text, p_content text, p_event_start timestamptz, p_event_end timestamptz, p_place text,
                                             p_agenda_appointment uuid default null, p_encounter uuid default null, p_patient_extra jsonb default '{}'::jsonb, p_request_id uuid default gen_random_uuid())
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid := private.patient_clinic(p_patient); v_pro uuid; v_profile uuid := private.current_profile_id(); s public.clinical_document_sessions; v_doc uuid;
        v_title text := btrim(coalesce(p_title, '')); v_content text := btrim(coalesce(p_content, '')); v_place text := nullif(btrim(coalesce(p_place, '')), ''); t public.patient_doc_templates;
        v_tpl_title text; v_tpl_version int; v_addr text; v_phone text;
begin
  if v_profile is null or v_clinic is null or private.doc_kind(v_clinic) <> 'clinical' then raise exception 'forbidden' using errcode = '42501'; end if;
  v_pro := private.doc_emitter(v_clinic);
  if v_pro is null then raise exception 'REGISTRY_REQUIRED' using errcode = '42501'; end if;
  if not private.doc_can_content(v_clinic, p_patient) then raise exception 'forbidden' using errcode = '42501'; end if;

  -- repetição do mesmo clique: devolve o que já foi emitido
  select * into s from public.clinical_document_sessions x where x.id = p_request_id;
  if found then
    if s.opened_by is distinct from v_profile or s.patient_id <> p_patient or s.status <> 'signed' then raise exception 'SESSION_INVALID' using errcode = '22023'; end if;
    return jsonb_build_object('document_id', s.document_id, 'already', true);
  end if;

  if char_length(v_title) not between 1 and 160 then raise exception 'TITLE_REQUIRED' using errcode = '22023'; end if;
  if char_length(v_content) < 10 then raise exception 'CONTENT_REQUIRED' using errcode = '22023'; end if;
  if char_length(v_content) > 20000 then raise exception 'CONTENT_TOO_LONG' using errcode = '22023'; end if;
  if v_content ~ '\{\{|\}\}' then raise exception 'FIELDS_PENDING' using errcode = '22023'; end if;
  if char_length(coalesce(v_place, '')) > 200 then raise exception 'PLACE_TOO_LONG' using errcode = '22023'; end if;
  if p_event_end is not null and p_event_start is not null and p_event_end < p_event_start then raise exception 'EVENT_INVALID' using errcode = '22023'; end if;
  if p_encounter is not null and not exists (select 1 from public.clinical_encounters e where e.id = p_encounter and e.clinic_id = v_clinic and e.patient_id = p_patient) then
    raise exception 'ENCOUNTER_INVALID' using errcode = '22023'; end if;
  if p_agenda_appointment is not null and not exists (select 1 from public.appointments a where a.id = p_agenda_appointment and a.clinic_id = v_clinic and a.patient_id = p_patient) then
    raise exception 'APPOINTMENT_INVALID' using errcode = '22023'; end if;
  if p_template is not null then
    select * into t from public.patient_doc_templates x where x.id = p_template;
    if not found or not private.tpl_can_read(t.clinic_id, t.scope, t.owner_professional_id) or (t.clinic_id is not null and t.clinic_id <> v_clinic) then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
    v_tpl_title := t.title; v_tpl_version := t.version;
  end if;

  select d.address, d.phone into v_addr, v_phone from public.professional_doc_profile d where d.professional_id = v_pro;
  insert into public.clinical_document_sessions (id, clinic_id, patient_id, professional_id, encounter_id, doc_type, provider, opened_by)
  values (p_request_id, v_clinic, p_patient, v_pro, p_encounter, 'declaracao', 'vertexa', v_profile) returning * into s;
  v_doc := private.doc_insert(s, 'vertexa-' || s.id::text, left(v_title, 160), v_content, '[]'::jsonb, now(), null, null, coalesce(p_patient_extra, '{}'::jsonb), v_profile);
  insert into public.patient_document_issues (document_id, clinic_id, patient_id, template_id, template_title, template_version, professional_address, professional_phone, place,
                                              event_start, event_end, agenda_appointment_id, encounter_id)
  values (v_doc, v_clinic, p_patient, p_template, v_tpl_title, v_tpl_version, v_addr, v_phone, v_place, p_event_start, p_event_end, p_agenda_appointment, p_encounter);
  return jsonb_build_object('document_id', v_doc, 'already', false);
end $$;

-- cabeçalho do documento emitido (para o PDF). Quem lê conteúdo clínico e a Recepção (que só reenvia).
create or replace function public.pdoc_header(p_doc uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare d public.clinical_documents; i public.patient_document_issues; v_kind text;
begin
  select * into d from public.clinical_documents where id = p_doc;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  v_kind := private.doc_kind(d.clinic_id);
  if v_kind = 'none' or (v_kind = 'clinical' and not private.doc_can_content(d.clinic_id, d.patient_id)) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into i from public.patient_document_issues x where x.document_id = d.id;
  if not found then return null; end if;
  return jsonb_build_object('professional_address', i.professional_address, 'professional_phone', i.professional_phone, 'place', i.place, 'event_start', i.event_start,
                            'event_end', i.event_end, 'template_title', i.template_title);
end $$;

-- ------------------------------------------------------------------ modelo Vertexa (semente; sem paciente nem registro)
insert into public.patient_doc_templates (clinic_id, scope, title, body)
select null, 'institutional', 'Declaração de comparecimento',
       E'Declaro, para os devidos fins, que {{paciente_nome}}, nascido(a) em {{paciente_nascimento}}, CPF {{paciente_cpf}}, esteve em consulta no dia {{consulta_data}}, das {{consulta_inicio}} às {{consulta_fim}}, em {{local}}.\n\nEsta declaração é emitida a pedido do(a) paciente.'
 where not exists (select 1 from public.patient_doc_templates t where t.clinic_id is null and lower(btrim(t.title)) = 'declaração de comparecimento' and t.archived_at is null);

-- ------------------------------------------------------------------ grants
do $$
declare f text;
begin
  foreach f in array array[
    'pdoc_template_list(boolean)', 'pdoc_template_save(uuid,text,text,text)', 'pdoc_template_duplicate(uuid,text)', 'pdoc_template_archive(uuid,boolean)',
    'pdoc_context(uuid,uuid,uuid)', 'pdoc_issue(uuid,uuid,text,text,timestamptz,timestamptz,text,uuid,uuid,jsonb,uuid)', 'pdoc_header(uuid)',
    'pdoc_profile_get(uuid)', 'pdoc_profile_save(uuid,text,text,text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['private.pdoc_fields()', 'private.pdoc_check_body(text)', 'private.pdoc_profile_target(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

insert into public.schema_migration_log (version, filename, description, session)
select '20261210110000', '20261210110000_c2570_e7_documentos.sql',
       'Quadro #2570 E7: documentos ao paciente (modelos da clínica com campos automáticos, declaração de comparecimento, dados do cabeçalho da profissional, emissão imutável).',
       'C2570-E7'
 where not exists (select 1 from public.schema_migration_log l where l.version = '20261210110000');
