-- =====================================================================================
-- VERTEXA — Quadro #2660, Entrega 3: pedido de exames a partir de modelos, com a justificativa de cada paciente escrita pela IA.
--
-- O que a Dra. pediu: ter os modelos de exame salvos (MAPA, ECG, DEXA…), e a justificativa de cada um mudar conforme o paciente, sem
-- precisar escrever no ChatGPT e colar no CFM. O pedido sai como documento da Vertexa (PDF e texto para copiar); assinatura digital e envio
-- pelo provedor (Memed/CFM) NÃO fazem parte desta entrega.
--
-- O que muda (tudo aditivo):
--  * exam_request_templates: catálogo de modelos de pedido (título, o que solicita, o que avalia, justificativa base, CIDs, orientações).
--    Três origens, no mesmo padrão dos modelos de prontuário (E5 #2055): modelo Vertexa (clinic_id nulo, só leitura, a clínica copia e
--    adapta), modelo da clínica (admin/Gestor) e modelo pessoal (só o profissional dono). Arquivar e restaurar; nunca apagar.
--    A semente traz os 8 arquivos da Dra. (a ultrassonografia vira 4 modelos, um por exame), sem nome de paciente nem registro.
--  * clinical_document_exam_blocks: o pedido emitido guarda, por exame, o texto final (justificativa, CID, orientações) para o PDF e para
--    copiar. Imutável como o documento clínico.
--  * exam_request_issue(...): UMA transação cria o documento clínico (doc_type 'exames'), os blocos e o pedido em exam_orders/items
--    (a fila de exames pendentes da Secretária continua funcionando). Só quem tem acesso clínico e registro emite; repetir o mesmo
--    p_request_id devolve o mesmo documento (clique duplo / rede ruim).
--  * exam_orders.document_id: liga o pedido da fila ao documento emitido.
--  Recepção, Financeiro e Estoque não leem modelo nem emitem; RLS fechada; funções security definer com search_path vazio.
--
-- Rollback: drop function public.exam_request_issue(uuid,uuid,jsonb,date,uuid), public.doc_exam_blocks(uuid), public.exam_template_*(…);
--   alter table public.exam_orders drop column document_id; drop table public.clinical_document_exam_blocks, public.exam_request_templates;
--   drop function private.examtpl_normalize_cids(jsonb), private.examtpl_normalize_list(jsonb,int,int), private.examreq_normalize_blocks(jsonb), private.examreq_content(jsonb).
-- =====================================================================================

-- ------------------------------------------------------------------ catálogo de modelos
create table if not exists public.exam_request_templates (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid references public.clinics(id) on delete cascade,            -- nulo = modelo Vertexa (só leitura)
  scope text not null default 'institutional',
  owner_professional_id uuid references public.professionals(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  requests text not null check (char_length(btrim(requests)) between 1 and 2000),
  evaluates text check (evaluates is null or char_length(evaluates) <= 300),
  base_justification text not null default '' check (char_length(base_justification) <= 2000),
  cids jsonb not null default '[]'::jsonb check (jsonb_typeof(cids) = 'array' and jsonb_array_length(cids) <= 10),
  orientations jsonb not null default '[]'::jsonb check (jsonb_typeof(orientations) = 'array' and jsonb_array_length(orientations) <= 20),
  version int not null default 1,
  archived_at timestamptz,
  archived_by uuid references public.professionals(id) on delete set null,
  created_by uuid references public.professionals(id) on delete set null,
  updated_by uuid references public.professionals(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint exam_request_templates_scope_chk check (
    (scope = 'institutional' and owner_professional_id is null)
    or (scope = 'personal' and owner_professional_id is not null and clinic_id is not null))
);
create unique index if not exists exam_request_templates_title_uq on public.exam_request_templates
  (coalesce(clinic_id, '00000000-0000-0000-0000-000000000000'::uuid), scope,
   coalesce(owner_professional_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(title)))
  where archived_at is null;
create index if not exists exam_request_templates_clinic_idx on public.exam_request_templates (clinic_id, scope) where archived_at is null;

alter table public.exam_orders add column if not exists document_id uuid references public.clinical_documents(id) on delete set null;
create index if not exists exam_orders_document_idx on public.exam_orders (document_id) where document_id is not null;

-- texto final de cada exame do pedido emitido (imutável, como o documento)
create table if not exists public.clinical_document_exam_blocks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.clinical_documents(id) on delete restrict,
  clinic_id uuid not null,
  patient_id uuid not null,
  position int not null check (position between 1 and 15),
  template_id uuid references public.exam_request_templates(id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  requests text not null,
  justification text not null,
  cids jsonb not null default '[]'::jsonb,
  orientations jsonb not null default '[]'::jsonb,
  unique (document_id, position)
);
create index if not exists clinical_document_exam_blocks_patient_idx on public.clinical_document_exam_blocks (patient_id);
drop trigger if exists clinical_document_exam_blocks_immutable on public.clinical_document_exam_blocks;
create trigger clinical_document_exam_blocks_immutable before update or delete on public.clinical_document_exam_blocks for each row execute function private.doc_immutable();
drop trigger if exists clinical_document_exam_blocks_no_truncate on public.clinical_document_exam_blocks;
create trigger clinical_document_exam_blocks_no_truncate before truncate on public.clinical_document_exam_blocks for each statement execute function private.doc_immutable();

-- ------------------------------------------------------------------ validação (nunca confia no que o navegador manda)
-- CIDs: lista de {code, label}; código no formato CID-10 (A00 ou A00.0), nome opcional
create or replace function private.examtpl_normalize_cids(p jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare e jsonb; v_out jsonb := '[]'::jsonb; v_code text; v_label text; v_seen text[] := '{}';
begin
  p := coalesce(p, '[]'::jsonb);
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 10 then raise exception 'INVALID_CIDS' using errcode = '22023', hint = 'CIDS_COUNT'; end if;
  for e in select value from jsonb_array_elements(p) loop
    if jsonb_typeof(e) <> 'object' then raise exception 'INVALID_CIDS' using errcode = '22023', hint = 'CID_FORMAT'; end if;
    v_code := upper(btrim(coalesce(e ->> 'code', '')));
    v_label := btrim(coalesce(e ->> 'label', ''));
    if v_code !~ '^[A-Z][0-9]{2}(\.[0-9A-Z]{1,4})?$' then raise exception 'INVALID_CIDS' using errcode = '22023', hint = 'CID_FORMAT'; end if;
    if char_length(v_label) > 120 then raise exception 'INVALID_CIDS' using errcode = '22023', hint = 'CID_LABEL'; end if;
    if v_code = any (v_seen) then continue; end if;
    v_seen := v_seen || v_code;
    v_out := v_out || jsonb_build_array(jsonb_build_object('code', v_code, 'label', v_label));
  end loop;
  return v_out;
end $$;

-- lista de textos curtos (orientações): tira vazios e repetidos
create or replace function private.examtpl_normalize_list(p jsonb, p_max int, p_len int) returns jsonb language plpgsql immutable set search_path = '' as $$
declare e jsonb; v_out jsonb := '[]'::jsonb; v_t text; v_seen text[] := '{}';
begin
  p := coalesce(p, '[]'::jsonb);
  if jsonb_typeof(p) <> 'array' then raise exception 'INVALID_LIST' using errcode = '22023', hint = 'LIST_TYPE'; end if;
  for e in select value from jsonb_array_elements(p) loop
    if jsonb_typeof(e) <> 'string' then raise exception 'INVALID_LIST' using errcode = '22023', hint = 'LIST_TYPE'; end if;
    v_t := btrim(e #>> '{}');
    if v_t = '' or lower(v_t) = any (v_seen) then continue; end if;
    if char_length(v_t) > p_len then raise exception 'INVALID_LIST' using errcode = '22023', hint = 'LIST_LEN'; end if;
    v_seen := v_seen || lower(v_t);
    v_out := v_out || to_jsonb(v_t);
  end loop;
  if jsonb_array_length(v_out) > p_max then raise exception 'INVALID_LIST' using errcode = '22023', hint = 'LIST_COUNT'; end if;
  return v_out;
end $$;

-- blocos do pedido: 1 a 15 exames, cada um com título, o que solicita, justificativa, CIDs e orientações
create or replace function private.examreq_normalize_blocks(p jsonb) returns jsonb language plpgsql stable set search_path = '' as $$
declare e jsonb; v_out jsonb := '[]'::jsonb; v_title text; v_req text; v_just text; v_seen text[] := '{}'; v_tpl uuid;
begin
  if p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) not between 1 and 15 then raise exception 'INVALID_BLOCKS' using errcode = '22023', hint = 'BLOCKS_COUNT'; end if;
  for e in select value from jsonb_array_elements(p) loop
    if jsonb_typeof(e) <> 'object' then raise exception 'INVALID_BLOCKS' using errcode = '22023', hint = 'BLOCK_TYPE'; end if;
    v_title := btrim(coalesce(e ->> 'title', '')); v_req := btrim(coalesce(e ->> 'requests', '')); v_just := btrim(coalesce(e ->> 'justification', ''));
    if char_length(v_title) not between 1 and 80 then raise exception 'INVALID_BLOCKS' using errcode = '22023', hint = 'BLOCK_TITLE'; end if;
    if char_length(v_req) not between 1 and 2000 then raise exception 'INVALID_BLOCKS' using errcode = '22023', hint = 'BLOCK_REQUESTS'; end if;
    if char_length(v_just) not between 10 and 2000 then raise exception 'INVALID_BLOCKS' using errcode = '22023', hint = 'BLOCK_JUSTIFICATION'; end if;
    if lower(v_title) = any (v_seen) then raise exception 'INVALID_BLOCKS' using errcode = '22023', hint = 'BLOCK_DUP'; end if;
    v_seen := v_seen || lower(v_title);
    v_tpl := case when coalesce(e ->> 'template_id', '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (e ->> 'template_id')::uuid end;
    v_out := v_out || jsonb_build_array(jsonb_build_object('template_id', v_tpl, 'title', v_title, 'requests', v_req, 'justification', v_just,
      'cids', private.examtpl_normalize_cids(e -> 'cids'), 'orientations', private.examtpl_normalize_list(e -> 'orientations', 20, 300)));
  end loop;
  return v_out;
end $$;

-- texto para copiar e colar no CFM/Memed: um bloco por exame (mesma ordem do PDF)
create or replace function private.examreq_content(p_blocks jsonb) returns text language plpgsql immutable set search_path = '' as $$
declare b jsonb; i int := 0; v_out text := ''; v_cid text; v_ori text; o text;
begin
  for b in select value from jsonb_array_elements(p_blocks) loop
    i := i + 1;
    v_out := v_out || case when i > 1 then E'\n\n' else '' end || i || '. ' || (b ->> 'title') || E'\n' || (b ->> 'requests') || E'\n\nJustificativa clínica: ' || (b ->> 'justification');
    select string_agg((c ->> 'code') || case when coalesce(c ->> 'label', '') <> '' then ' — ' || (c ->> 'label') else '' end, '; ' order by n) into v_cid
      from jsonb_array_elements(b -> 'cids') with ordinality x(c, n);
    if v_cid is not null then v_out := v_out || E'\n\nCID-10: ' || v_cid; end if;
    v_ori := null;
    for o in select value #>> '{}' from jsonb_array_elements(b -> 'orientations') loop v_ori := coalesce(v_ori || E'\n', '') || '• ' || o; end loop;
    if v_ori is not null then v_out := v_out || E'\n\nOrientações para realização:\n' || v_ori; end if;
  end loop;
  return v_out;
end $$;

-- ------------------------------------------------------------------ RLS
alter table public.exam_request_templates enable row level security;
alter table public.clinical_document_exam_blocks enable row level security;
revoke all on public.exam_request_templates, public.clinical_document_exam_blocks from public, anon, authenticated;
grant select on public.exam_request_templates, public.clinical_document_exam_blocks to authenticated;
grant select, insert, update, delete on public.exam_request_templates, public.clinical_document_exam_blocks to service_role;

drop policy if exists exam_request_templates_select on public.exam_request_templates;
create policy exam_request_templates_select on public.exam_request_templates for select to authenticated
  using (private.tpl_can_read(clinic_id, scope, owner_professional_id));
drop policy if exists clinical_document_exam_blocks_select on public.clinical_document_exam_blocks;
create policy clinical_document_exam_blocks_select on public.clinical_document_exam_blocks for select to authenticated
  using (private.doc_can_content(clinic_id, patient_id));

-- ------------------------------------------------------------------ RPCs do catálogo
create or replace function public.exam_template_list(p_include_archived boolean default false)
returns table (id uuid, origin text, scope text, title text, requests text, evaluates text, base_justification text, cids jsonb, orientations jsonb,
               version int, archived_at timestamptz, owner_name text, can_edit boolean, used_count bigint, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select t.id, case when t.clinic_id is null then 'plataforma' when t.scope = 'institutional' then 'clinica' else 'pessoal' end, t.scope, t.title, t.requests, t.evaluates,
         t.base_justification, t.cids, t.orientations, t.version, t.archived_at,
         (select pf.full_name from public.professionals pr join public.profiles pf on pf.id = pr.profile_id where pr.id = t.owner_professional_id),
         private.tpl_can_write(t.clinic_id, t.scope, t.owner_professional_id),
         (select count(*) from public.clinical_document_exam_blocks b where b.template_id = t.id), t.updated_at
    from public.exam_request_templates t
   where (p_include_archived or t.archived_at is null)
     and (t.clinic_id is null or t.clinic_id = private.tpl_my_clinic())
     and private.tpl_can_read(t.clinic_id, t.scope, t.owner_professional_id)
   order by case when t.scope = 'personal' then 0 when t.clinic_id is not null then 1 else 2 end, lower(t.title), t.id
$$;

create or replace function public.exam_template_save(p_id uuid, p_scope text, p_title text, p_requests text, p_evaluates text, p_base text, p_cids jsonb, p_orientations jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; v_prof uuid; t public.exam_request_templates; v_id uuid; v_title text := btrim(coalesce(p_title, '')); v_req text := btrim(coalesce(p_requests, ''));
        v_eval text := nullif(btrim(coalesce(p_evaluates, '')), ''); v_base text := btrim(coalesce(p_base, '')); v_cids jsonb; v_ori jsonb;
begin
  if char_length(v_title) not between 1 and 80 then raise exception 'INVALID_TITLE' using errcode = '22023'; end if;
  if char_length(v_req) not between 1 and 2000 then raise exception 'INVALID_REQUESTS' using errcode = '22023'; end if;
  if v_eval is not null and char_length(v_eval) > 300 then raise exception 'INVALID_EVALUATES' using errcode = '22023'; end if;
  if char_length(v_base) > 2000 then raise exception 'INVALID_BASE' using errcode = '22023'; end if;
  v_cids := private.examtpl_normalize_cids(p_cids);
  v_ori := private.examtpl_normalize_list(p_orientations, 20, 300);

  if p_id is null then
    v_clinic := private.tpl_my_clinic();
    if v_clinic is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
    v_prof := private.tpl_my_prof(v_clinic);
    if p_scope = 'institutional' then
      if not private.tpl_is_manager(v_clinic) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
      insert into public.exam_request_templates (clinic_id, scope, title, requests, evaluates, base_justification, cids, orientations, created_by, updated_by)
      values (v_clinic, 'institutional', v_title, v_req, v_eval, v_base, v_cids, v_ori, v_prof, v_prof) returning id into v_id;
    elsif p_scope = 'personal' then
      if v_prof is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
      insert into public.exam_request_templates (clinic_id, scope, owner_professional_id, title, requests, evaluates, base_justification, cids, orientations, created_by, updated_by)
      values (v_clinic, 'personal', v_prof, v_title, v_req, v_eval, v_base, v_cids, v_ori, v_prof, v_prof) returning id into v_id;
    else
      raise exception 'INVALID_SCOPE' using errcode = '22023';
    end if;
    return v_id;
  end if;

  select * into t from public.exam_request_templates x where x.id = p_id for update;
  if not found or not private.tpl_can_read(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  if t.clinic_id is null then raise exception 'PLATFORM_READONLY' using errcode = '42501'; end if;
  if not private.tpl_can_write(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if t.archived_at is not null then raise exception 'TEMPLATE_ARCHIVED' using errcode = '22023'; end if;
  if (t.title, t.requests, t.evaluates, t.base_justification, t.cids, t.orientations) is not distinct from (v_title, v_req, v_eval, v_base, v_cids, v_ori) then return t.id; end if;
  update public.exam_request_templates
     set title = v_title, requests = v_req, evaluates = v_eval, base_justification = v_base, cids = v_cids, orientations = v_ori,
         version = t.version + 1, updated_by = private.tpl_my_prof(t.clinic_id), updated_at = now()
   where id = t.id;
  return t.id;
end $$;

-- copia (do Vertexa, da clínica ou do próprio) para a clínica ou para o profissional
create or replace function public.exam_template_duplicate(p_id uuid, p_scope text default 'personal')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid := private.tpl_my_clinic(); t public.exam_request_templates; v_prof uuid; v_id uuid; v_title text;
begin
  if v_clinic is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select * into t from public.exam_request_templates x where x.id = p_id;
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
    insert into public.exam_request_templates (clinic_id, scope, title, requests, evaluates, base_justification, cids, orientations, created_by, updated_by)
    values (v_clinic, 'institutional', v_title, t.requests, t.evaluates, t.base_justification, t.cids, t.orientations, v_prof, v_prof) returning id into v_id;
  else
    insert into public.exam_request_templates (clinic_id, scope, owner_professional_id, title, requests, evaluates, base_justification, cids, orientations, created_by, updated_by)
    values (v_clinic, 'personal', v_prof, v_title, t.requests, t.evaluates, t.base_justification, t.cids, t.orientations, v_prof, v_prof) returning id into v_id;
  end if;
  return v_id;
end $$;

create or replace function public.exam_template_archive(p_id uuid, p_archived boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.exam_request_templates;
begin
  select * into t from public.exam_request_templates x where x.id = p_id for update;
  if not found or not private.tpl_can_read(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  if t.clinic_id is null then raise exception 'PLATFORM_READONLY' using errcode = '42501'; end if;
  if not private.tpl_can_write(t.clinic_id, t.scope, t.owner_professional_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  update public.exam_request_templates
     set archived_at = case when coalesce(p_archived, true) then coalesce(archived_at, now()) else null end,
         archived_by = case when coalesce(p_archived, true) then private.tpl_my_prof(t.clinic_id) else null end, updated_at = now()
   where id = t.id;
end $$;

-- ------------------------------------------------------------------ emitir o pedido
-- p_blocks: [{template_id, title, requests, justification, cids:[{code,label}], orientations:[texto]}]. p_request_id: chave do clique (repetir = mesmo documento).
create or replace function public.exam_request_issue(p_patient uuid, p_encounter uuid, p_blocks jsonb, p_due_on date default null, p_request_id uuid default gen_random_uuid())
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid := private.patient_clinic(p_patient); v_pro uuid; v_blocks jsonb; v_content text; v_title text; v_items jsonb; s public.clinical_document_sessions; v_doc uuid;
        v_order uuid; v_today date := private.brt_date(now()); b jsonb; i int := 0; v_profile uuid := private.current_profile_id();
begin
  if v_profile is null or v_clinic is null or private.doc_kind(v_clinic) <> 'clinical' then raise exception 'forbidden' using errcode = '42501'; end if;
  v_pro := private.doc_emitter(v_clinic);
  if v_pro is null then raise exception 'REGISTRY_REQUIRED' using errcode = '42501'; end if;
  if not private.doc_can_content(v_clinic, p_patient) or not private.can_prescribe_for_patient(p_patient) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_due_on is not null and (p_due_on < v_today - 365 or p_due_on > v_today + 3650) then raise exception 'INVALID_DATE' using errcode = '22023'; end if;
  if p_encounter is not null and not exists (select 1 from public.clinical_encounters e where e.id = p_encounter and e.clinic_id = v_clinic and e.patient_id = p_patient) then
    raise exception 'ENCOUNTER_INVALID' using errcode = '22023'; end if;

  -- repetição do mesmo clique: devolve o que já foi emitido
  select * into s from public.clinical_document_sessions x where x.id = p_request_id;
  if found then
    if s.opened_by is distinct from v_profile or s.patient_id <> p_patient or s.status <> 'signed' then raise exception 'SESSION_INVALID' using errcode = '22023'; end if;
    return jsonb_build_object('document_id', s.document_id, 'order_id', (select o.id from public.exam_orders o where o.document_id = s.document_id limit 1), 'already', true);
  end if;

  v_blocks := private.examreq_normalize_blocks(p_blocks);
  v_content := private.examreq_content(v_blocks);
  v_title := case when jsonb_array_length(v_blocks) = 1 then v_blocks -> 0 ->> 'title' else 'Pedido de exames (' || jsonb_array_length(v_blocks) || ' exames)' end;
  select jsonb_agg(jsonb_build_object('name', x ->> 'title')) into v_items from jsonb_array_elements(v_blocks) x;

  insert into public.clinical_document_sessions (id, clinic_id, patient_id, professional_id, encounter_id, doc_type, provider, opened_by)
  values (p_request_id, v_clinic, p_patient, v_pro, p_encounter, 'exames', 'demo', v_profile) returning * into s;
  v_doc := private.doc_insert(s, 'exames-' || s.id::text, left(v_title, 160), v_content, v_items, now(), null, null, '{}'::jsonb, v_profile);

  for b in select value from jsonb_array_elements(v_blocks) loop
    i := i + 1;
    insert into public.clinical_document_exam_blocks (document_id, clinic_id, patient_id, position, template_id, title, requests, justification, cids, orientations)
    values (v_doc, v_clinic, p_patient, i, (select t.id from public.exam_request_templates t where t.id = nullif(b ->> 'template_id', '')::uuid), b ->> 'title', b ->> 'requests', b ->> 'justification', b -> 'cids', b -> 'orientations');
  end loop;

  -- a fila de exames pendentes da Secretária
  insert into public.exam_orders (clinic_id, patient_id, title, due_on, created_by_profile_id, document_id)
  values (v_clinic, p_patient, case when jsonb_array_length(v_blocks) = 1 then v_blocks -> 0 ->> 'title' else 'Pedido de exames de ' || to_char(v_today, 'DD/MM/YYYY') end, p_due_on, v_profile, v_doc)
  returning id into v_order;
  i := 0;
  for b in select value from jsonb_array_elements(v_blocks) loop
    i := i + 1;
    insert into public.exam_order_items (order_id, clinic_id, patient_id, name, position) values (v_order, v_clinic, p_patient, b ->> 'title', i);
  end loop;
  return jsonb_build_object('document_id', v_doc, 'order_id', v_order, 'already', false);
end $$;

-- exames do documento emitido (para o PDF e para copiar). Só quem lê o conteúdo clínico.
create or replace function public.doc_exam_blocks(p_doc uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare d public.clinical_documents;
begin
  select * into d from public.clinical_documents where id = p_doc;
  if not found or d.doc_type <> 'exames' or not private.doc_can_content(d.clinic_id, d.patient_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('position', b.position, 'title', b.title, 'requests', b.requests, 'justification', b.justification,
                                                       'cids', b.cids, 'orientations', b.orientations) order by b.position)
                     from public.clinical_document_exam_blocks b where b.document_id = d.id), '[]'::jsonb);
end $$;

-- ------------------------------------------------------------------ modelos Vertexa (semente; sem paciente, sem registro profissional)
do $seed$
declare r record;
begin
  for r in select * from jsonb_to_recordset($j$[
    {"title":"Bioimpedância (composição corporal)",
     "requests":"Bioimpedanciometria elétrica para análise da composição corporal, preferencialmente multifrequencial e segmentar.\nSolicito relatório contendo peso, percentual e massa de gordura corporal, massa livre de gordura, estimativa de massa muscular esquelética e água corporal total, com análise segmentar quando disponível.",
     "evaluates":"Composição corporal: gordura, massa magra e água.",
     "base":"Paciente em acompanhamento para tratamento de redução de gordura corporal. Exame indicado para avaliação inicial e acompanhamento da composição corporal, monitorização da preservação de massa magra durante o emagrecimento e orientação dos ajustes nutricionais e do treinamento físico.",
     "cids":[{"code":"E66.9","label":"Obesidade não especificada"}],
     "ori":["Realizar preferencialmente no mesmo aparelho e em horário semelhante nas avaliações subsequentes.","Aguardar pelo menos 3 horas após a última refeição, conforme protocolo do serviço.","Manter hidratação habitual, evitando desidratação ou ingestão excessiva de líquidos imediatamente antes.","Realizar antes do treino e após recuperação do exercício anterior; evitar treino intenso nas 24–48 horas anteriores, respeitando eventual intervalo maior recomendado pelo serviço.","Esvaziar a bexiga antes da avaliação.","Usar roupas leves e seguir as orientações para contato adequado das mãos e dos pés com os eletrodos.","Não suspender medicamentos por conta própria. Levar resultados anteriores para comparação."]},
    {"title":"DEXA de corpo total",
     "requests":"Absorciometria de dupla energia – DEXA corporal total (avaliação de composição corporal).",
     "evaluates":"Composição corporal e distribuição de gordura; densidade mineral óssea.",
     "base":"Avaliação da composição corporal (percentual de gordura, massa magra e densidade mineral óssea) para acompanhamento clínico e metabólico em paciente em acompanhamento médico por alteração de peso e composição corporal. Indicado para monitorar evolução de massa magra, gordura corporal e risco de sarcopenia, dentro do contexto de medicina do esporte e metabólica.",
     "cids":[{"code":"E66.9","label":"Obesidade não especificada"}],
     "ori":["Comparecer com roupas leves, sem zíperes ou botões metálicos (ou poderá trocar por avental fornecido pelo serviço).","Evitar uso de joias, cintos, relógios ou acessórios metálicos no corpo.","Se fez exame com contraste ou medicina nuclear nos últimos 7 dias, informar ao laboratório (pode interferir no resultado).","Mulheres: informar se está gestante ou com suspeita de gravidez (o exame não é indicado durante a gestação).","Levar exames anteriores (se houver) para comparação."]},
    {"title":"Eletrocardiograma de repouso",
     "requests":"Eletrocardiograma de repouso de 12 derivações com laudo.",
     "evaluates":"Ritmo, condução e alterações elétricas em repouso.",
     "base":"Avaliação pré-participação esportiva. Solicitado para rastreio de alterações de repolarização, intervalo QT, bloqueios de ramo e padrões sugestivos de cardiopatia estrutural silenciosa previamente à liberação para prática de atividade física supervisionada.",
     "cids":[{"code":"Z10.0","label":"Exame de saúde de rotina de adulto"}],
     "ori":[]},
    {"title":"Ecocardiograma transtorácico com Doppler",
     "requests":"Ecocardiograma transtorácico com Doppler pulsado, contínuo, tecidual, M-mode, avaliação de função sistólica e diastólica, medida de cavidades, estudo valvar e análise segmentar.",
     "evaluates":"Estrutura, função cardíaca e válvulas.",
     "base":"Paciente em avaliação pré-participação esportiva, sob acompanhamento em Medicina do Esporte. O exame é necessário para: avaliar função ventricular esquerda e direita; identificar possíveis alterações estruturais (ex.: cardiomiopatias iniciais, hipertrofia ventricular, dilatações cavitárias); avaliar o sistema valvar quanto a estenoses, insuficiências ou alterações congênitas; excluir condições de risco para atividade física intensiva; adequar a carga de treino com segurança.",
     "cids":[{"code":"Z02.5","label":"Exame médico para participação em atividades esportivas"}],
     "ori":[]},
    {"title":"Exames de sangue (check-up completo)",
     "requests":"Hemograma completo; Ferritina; Ferro sérico; Transferrina; Saturação de transferrina; Capacidade total de ligação do ferro (TIBC); Glicemia em jejum; Hemoglobina glicada (HbA1c); Insulina; HOMA-IR (calculado a partir de glicemia e insulina); Triglicerídeos; Colesterol total e frações; Apolipoproteína B (ApoB); Lipoproteína(a) – Lp(a); Ureia; Creatinina; Cistatina C; TFG estimada (CKD-EPI creatinina + cistatina C); Ácido úrico; Urina tipo 1 (EAS); Creatinofosfoquinase total (CK); Sódio; Potássio; TGO (AST); TGP (ALT); Fosfatase alcalina; Gama GT; Bilirrubinas totais e frações; PCR-us; TSH ultrassensível; T4 livre; Testosterona total; Testosterona livre; Estradiol; SHBG; LH; FSH; Prolactina; Dihidrotestosterona; 25-hidroxivitamina D; Cálcio ionizado; Magnésio; Zinco; Vitamina B12; Vitamina B9; TTPA; PSA total e livre; Sorologia HIV 1 e 2; HBsAg; Anti-HBs; Anti-HBc total (IgG e IgM); VDRL; Anti-HCV.",
     "evaluates":"Perfil metabólico, hormonal, renal, hepático e demais parâmetros conforme o pedido.",
     "base":"Avaliação laboratorial para acompanhamento clínico e metabólico, estratificação do risco cardiovascular e orientação da conduta.",
     "cids":[{"code":"Z00.0","label":"Exame médico geral"}],
     "ori":["Jejum de 8 a 12 horas antes da coleta.","Evitar atividade física intensa por 24 a 48 horas antes da coleta.","Evitar consumo de bebidas alcoólicas por 72 horas antes da coleta.","Coleta preferencialmente no período da manhã (entre 7h e 9h), especialmente para exames hormonais."]},
    {"title":"MAPA de 24 horas",
     "requests":"Monitorização Ambulatorial da Pressão Arterial (MAPA) de 24 horas.",
     "evaluates":"Pressão durante as atividades habituais e o sono, incluindo o descenso noturno.",
     "base":"Paciente em acompanhamento médico para controle de peso, redução do risco cardiometabólico e retomada progressiva da atividade física. Solicito avaliação do comportamento pressórico durante as atividades habituais e o sono, identificação de eventuais alterações pressóricas, avaliação do descenso noturno e investigação de hipertensão arterial mascarada, visando à estratificação do risco cardiovascular e à individualização da prescrição de exercícios físicos.",
     "cids":[{"code":"E66.3","label":"Sobrepeso"},{"code":"Z13.6","label":"Rastreamento de transtornos cardiovasculares"}],
     "ori":["Comparecer com roupa confortável e de mangas largas.","Tomar banho antes da instalação do aparelho.","Manter as atividades habituais durante a monitorização, evitando exercícios físicos intensos.","Manter o braço relaxado e imóvel durante as aferições.","Não molhar ou retirar o equipamento.","Registrar os horários das refeições, atividades, uso de medicamentos, eventuais sintomas, horário de dormir e de despertar.","Manter a rotina habitual de sono.","Não suspender medicamentos de uso contínuo sem orientação médica."]},
    {"title":"Ergoespirometria (ou teste ergométrico)",
     "requests":"Exame preferencial: teste cardiopulmonar de exercício (TCPE) – ergoespirometria, com análise de gases expirados, preferencialmente em esteira ergométrica.\nSolicito, se possível, descrição dos seguintes parâmetros: VO2 pico absoluto e relativo; percentual do VO2 previsto; primeiro e segundo limiares ventilatórios (VT1 e VT2); frequência cardíaca e velocidade correspondentes aos limiares ventilatórios; pulso de oxigênio; inclinação VE/VCO2; RER máximo; resposta cronotrópica e recuperação da frequência cardíaca; comportamento pressórico e eletrocardiográfico durante o esforço.\nExame alternativo: na impossibilidade de realização da ergoespirometria, realizar teste ergométrico convencional em esteira, com protocolo individualizado conforme capacidade funcional, avaliação eletrocardiográfica, cronotrópica e pressórica ao esforço e estimativa da capacidade funcional em METs. Realizar apenas um dos exames, priorizando a ergoespirometria.",
     "evaluates":"Capacidade cardiorrespiratória, VO2 pico, limiares ventilatórios e resposta ao esforço.",
     "base":"Paciente em acompanhamento médico para controle de peso, melhora da composição corporal e retomada progressiva da atividade física. Solicito avaliação da capacidade funcional e da aptidão cardiorrespiratória, análise das respostas eletrocardiográfica, cronotrópica, pressórica e ventilatória ao esforço, visando à estratificação cardiovascular e à prescrição individualizada e segura do exercício físico.",
     "cids":[{"code":"E66.3","label":"Sobrepeso"},{"code":"Z13.6","label":"Exame especial de rastreamento de transtornos cardiovasculares"},{"code":"Z71.8","label":"Outros aconselhamentos especificados"}],
     "ori":["Comparecer com roupas confortáveis e tênis adequado para atividade física.","Evitar exercícios intensos nas 24 horas anteriores.","Realizar refeição leve aproximadamente 2 horas antes do exame, evitando jejum prolongado.","Evitar cafeína, energéticos, pré-treinos e outros estimulantes nas 24 horas anteriores.","Manter hidratação habitual.","Não suspender medicamentos de uso contínuo sem orientação médica.","Levar exames cardiovasculares anteriores e relação dos medicamentos e suplementos em uso.","Informar à equipe caso apresente sintomas ou intercorrências clínicas recentes."]},
    {"title":"Ultrassonografia de abdome total",
     "requests":"Ultrassonografia de abdome total. Solicito avaliação de fígado, vesícula biliar, vias biliares, pâncreas, baço e rins, com atenção à presença e graduação de eventual esteatose hepática.",
     "evaluates":"Fígado, órgãos abdominais e rins.",
     "base":"Paciente em acompanhamento cardiometabólico, para avaliação hepática e dos demais órgãos abdominais e investigação de possíveis alterações estruturais associadas.",
     "cids":[{"code":"E66.3","label":"Sobrepeso"}],
     "ori":["Jejum de 6 a 8 horas, conforme protocolo do serviço.","Ingerir aproximadamente 500 a 750 ml de água uma hora antes do exame.","Comparecer com a bexiga cheia."]},
    {"title":"Ultrassonografia de rins e vias urinárias",
     "requests":"Ultrassonografia de rins e vias urinárias. Solicito avaliação da morfologia e dimensões renais, diferenciação corticomedular, pesquisa de litíase, dilatação do sistema coletor e alterações vesicais, incluindo avaliação do resíduo pós-miccional.",
     "evaluates":"Rins, vias urinárias e bexiga.",
     "base":"Paciente em acompanhamento cardiometabólico, para avaliação renal e investigação de possíveis alterações estruturais associadas.",
     "cids":[{"code":"E66.3","label":"Sobrepeso"}],
     "ori":["Jejum de 6 a 8 horas, conforme protocolo do serviço.","Ingerir aproximadamente 500 a 750 ml de água uma hora antes do exame.","Comparecer com a bexiga cheia."]},
    {"title":"Ultrassonografia de tireoide com Doppler colorido",
     "requests":"Ultrassonografia de tireoide com Doppler colorido. Solicito avaliação das dimensões, volume, ecotextura, vascularização e presença de alterações nodulares. Na identificação de nódulos, realizar classificação conforme ACR TI-RADS.",
     "evaluates":"Morfologia da tireoide e alterações nodulares.",
     "base":"Avaliação morfoestrutural tireoidiana no contexto de acompanhamento metabólico, caso haja alteração clínica ou laboratorial que justifique a investigação.",
     "cids":[{"code":"Z13.2","label":"Rastreamento de transtornos nutricionais, metabólicos e endócrinos"}],
     "ori":["Não necessita de jejum ou preparo específico."]},
    {"title":"Doppler de carótidas e vertebrais",
     "requests":"Ultrassonografia com Doppler colorido de artérias carótidas e vertebrais bilateral. Solicito avaliação de: espessura médio-intimal carotídea; presença, localização e características de placas ateromatosas; grau de eventual estenose; velocidades de fluxo arterial; perviedade e direção do fluxo das artérias vertebrais.",
     "evaluates":"Fluxos e alterações vasculares nas artérias do pescoço.",
     "base":"Avaliação vascular e investigação de aterosclerose subclínica, caso indicada após estratificação individual do risco cardiovascular.",
     "cids":[{"code":"Z13.6","label":"Rastreamento de transtornos cardiovasculares"}],
     "ori":["Não necessita de jejum.","Comparecer com roupas que facilitem o acesso à região cervical."]}
  ]$j$::jsonb) as x(title text, requests text, evaluates text, base text, cids jsonb, ori jsonb)
  loop
    insert into public.exam_request_templates (clinic_id, scope, title, requests, evaluates, base_justification, cids, orientations)
    select null, 'institutional', r.title, r.requests, r.evaluates, r.base, r.cids, r.ori
     where not exists (select 1 from public.exam_request_templates t where t.clinic_id is null and lower(btrim(t.title)) = lower(btrim(r.title)) and t.archived_at is null);
  end loop;
end $seed$;

-- ------------------------------------------------------------------ grants
do $$
declare f text;
begin
  foreach f in array array[
    'exam_template_list(boolean)', 'exam_template_save(uuid,text,text,text,text,text,jsonb,jsonb)', 'exam_template_duplicate(uuid,text)',
    'exam_template_archive(uuid,boolean)', 'exam_request_issue(uuid,uuid,jsonb,date,uuid)', 'doc_exam_blocks(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['private.examtpl_normalize_cids(jsonb)', 'private.examtpl_normalize_list(jsonb,int,int)', 'private.examreq_normalize_blocks(jsonb)', 'private.examreq_content(jsonb)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

insert into public.schema_migration_log (version, filename, description, session)
select '20261209160000', '20261209160000_c2660_e3_pedido_exame_modelos.sql',
       'Quadro #2660 E3: modelos de pedido de exame (Vertexa, clínica e pessoal), emissão do pedido como documento clínico com blocos por exame e fila de exames da Secretária.',
       'C2660-E3'
 where not exists (select 1 from public.schema_migration_log l where l.version = '20261209160000');
