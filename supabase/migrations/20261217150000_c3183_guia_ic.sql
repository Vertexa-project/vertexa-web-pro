-- Quadro #3183 (fase 2 da VertexAI): Guia educativo de insuficiência cardíaca "Coração em Equilíbrio" gerado pela VertexAI na ficha do paciente.
-- NÃO APLICADA: arquivo para revisão e aplicação posterior (nada é aplicado no banco real por este commit).
-- GERADO por scripts/c3183/build-migration.mjs (cabeça + biblioteca semente a partir de supabase/functions/_shared/guiaIc/biblioteca-ic.json). Não edite o trecho do seed à mão.
--
-- Objetos novos (nada existente é alterado):
--   public.guide_library_models        biblioteca aprovada POR CLÍNICA (textos do guia + ilustrações por id). Semeada só para a clínica da Dra. Juliana (bb9c8385...)
--                                      e para a Clínica Teste Hefesto (0772a4aa...). Outras clínicas não veem o modelo (RLS por clínica; o botão some).
--   public.patient_guide_docs          documentos gerados por paciente, VERSIONADOS (rascunho -> aprovado). Guardam quem gerou, quando, modo (demo/openai), modelo de IA,
--                                      versão do prompt e da biblioteca, quem aprovou e quando, e a última exportação.
--   public.patient_guide_doc_events    trilha imutável: gerado, editado, aprovado, nova_versao, exportado (quem e quando).
--   RPCs (security definer, search_path = ''): guide_patient_facts (fatos do prontuário; só equipe clínica com acesso ao paciente), guide_doc_save,
--     guide_doc_approve (bloqueia medicamento diferente da prescrição, campo com valor não conferido e seção fora da biblioteca), guide_doc_new_version,
--     guide_doc_mark_exported (só documento aprovado), guide_doc_list; guide_doc_create só para a Edge Function (service_role).
--   private.guide_meds: medicamentos e doses SOMENTE das prescrições vigentes (med_items.current_version_id, E6 do #2055); relato do paciente não entra.
-- Acesso: lê e grava quem tem acesso clínico ao paciente (private.clinical_can_access_patient) e é equipe clínica da clínica; Recepção, Financeiro e Estoque ficam de fora.
--
-- ROLLBACK (comentado):
--   drop function if exists public.guide_patient_facts(uuid), public.guide_doc_create(uuid, uuid, text, jsonb, text, text, text, text), public.guide_doc_save(uuid, jsonb),
--     public.guide_doc_approve(uuid), public.guide_doc_new_version(uuid), public.guide_doc_mark_exported(uuid, text), public.guide_doc_list(uuid);
--   drop table if exists public.patient_guide_doc_events, public.patient_guide_docs, public.guide_library_models;
--   drop function if exists private.guide_can_use(uuid), private.guide_meds(uuid), private.guide_meds_norm(jsonb), private.guide_flat(jsonb), private.guide_doc_valid(jsonb),
--     private.guide_doc_library_error(uuid, text, text, jsonb), private.guide_library_valid(jsonb), private.tg_guide_events_immutable();
--   delete from public.schema_migration_log where version = '20261217150000';

-- ───────────── Quem pode: equipe clínica da clínica do paciente COM acesso clínico ao paciente
create or replace function private.guide_can_use(p_patient uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_patient is not null
     and private.clinical_can_access_patient(p_patient)
     and private.library_clinical_staff(private.patient_clinic(p_patient))
$$;
revoke all on function private.guide_can_use(uuid) from public, anon;
grant execute on function private.guide_can_use(uuid) to authenticated;

-- ───────────── Biblioteca por clínica
create or replace function private.guide_library_valid(p jsonb) returns boolean language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(p) is distinct from 'object' then return false; end if;
  if jsonb_typeof(p->'modelo') is distinct from 'object' or jsonb_typeof(p->'modelo'->'id') is distinct from 'string' then return false; end if;
  if jsonb_typeof(p->'ilustracoes') is distinct from 'object' then return false; end if;
  if jsonb_typeof(p->'secoes') is distinct from 'array' or jsonb_array_length(p->'secoes') = 0 then return false; end if;
  if exists (select 1 from jsonb_array_elements(p->'secoes') s
              where jsonb_typeof(s) is distinct from 'object' or jsonb_typeof(s->'id') is distinct from 'string' or jsonb_typeof(s->'dados') is distinct from 'object'
                 or jsonb_typeof(s->'ilustracoes_permitidas') is distinct from 'array') then return false; end if;
  return true;
end $$;
revoke all on function private.guide_library_valid(jsonb) from public, anon;
grant execute on function private.guide_library_valid(jsonb) to authenticated;

create table if not exists public.guide_library_models (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  model_key text not null check (model_key ~ '^[a-z0-9_]{3,60}$'),
  condition_key text not null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  version text not null check (char_length(btrim(version)) between 1 and 80),
  content jsonb not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (clinic_id, model_key, version),
  constraint guide_library_content_chk check (private.guide_library_valid(content))
);
comment on table public.guide_library_models is 'Quadro #3183: biblioteca aprovada do guia educativo por clínica (conteúdo autoral). A VertexAI só escolhe seções e ilustrações daqui, por id. Só migrations gravam; a equipe clínica da própria clínica lê.';
create index if not exists guide_library_models_clinic_idx on public.guide_library_models (clinic_id) where active;

alter table public.guide_library_models enable row level security;
revoke all on public.guide_library_models from anon, authenticated;
grant select on public.guide_library_models to authenticated;
drop policy if exists guide_library_models_select on public.guide_library_models;
create policy guide_library_models_select on public.guide_library_models for select to authenticated using (private.library_clinical_staff(clinic_id));

-- ───────────── Documentos gerados (versionados)
create or replace function private.guide_doc_valid(p jsonb) returns boolean language plpgsql immutable set search_path = '' as $$
declare k text;
begin
  if jsonb_typeof(p) is distinct from 'object' or (p->>'versao') is distinct from '1' then return false; end if;
  if jsonb_typeof(p->'secoes') is distinct from 'array' or jsonb_array_length(p->'secoes') = 0 or jsonb_array_length(p->'secoes') > 60 then return false; end if;
  if jsonb_typeof(p->'medicamentos_lista') is distinct from 'array' or jsonb_array_length(p->'medicamentos_lista') > 80 then return false; end if;
  if jsonb_typeof(p->'pendencias') is distinct from 'array' or jsonb_array_length(p->'pendencias') > 80 then return false; end if;
  if jsonb_typeof(p->'meu_plano_individual') is distinct from 'object' then return false; end if;
  foreach k in array array['causa','peso_referencia_kg','limite_alerta_peso','limite_liquidos_ml','sal','atividade','medicamentos','vacinas','retorno','contato_equipe'] loop
    if jsonb_typeof(p->'meu_plano_individual'->k) is distinct from 'object'
       or jsonb_typeof(p->'meu_plano_individual'->k->'valor') is distinct from 'string'
       or char_length(p->'meu_plano_individual'->k->>'valor') > 1500
       or jsonb_typeof(p->'meu_plano_individual'->k->'confirmar') is distinct from 'boolean' then return false; end if;
  end loop;
  if exists (select 1 from jsonb_array_elements(p->'secoes') s
              where jsonb_typeof(s) is distinct from 'object' or jsonb_typeof(s->'id_biblioteca') is distinct from 'string' or jsonb_typeof(s->'incluir') is distinct from 'boolean') then return false; end if;
  return true;
end $$;
revoke all on function private.guide_doc_valid(jsonb) from public, anon;
grant execute on function private.guide_doc_valid(jsonb) to authenticated;

create table if not exists public.patient_guide_docs (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  model_key text not null,
  version integer not null check (version >= 1),
  status text not null default 'rascunho' check (status in ('rascunho', 'aprovado', 'substituido')),
  content jsonb not null,
  mode text not null check (mode in ('demo', 'openai')),
  ai_model text,
  prompt_version text not null,
  library_version text not null,
  generated_by uuid references public.profiles(id) on delete set null,
  generated_at timestamptz not null default now(),
  edited_by uuid references public.profiles(id) on delete set null,
  edited_at timestamptz,
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  exported_at timestamptz,
  export_channel text check (export_channel is null or export_channel in ('download', 'share', 'whatsapp')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (patient_id, model_key, version),
  constraint patient_guide_docs_content_chk check (private.guide_doc_valid(content)),
  constraint patient_guide_docs_approved_chk check (status <> 'aprovado' or (approved_by is not null and approved_at is not null))
);
comment on table public.patient_guide_docs is 'Quadro #3183: guia educativo gerado pela VertexAI por paciente, versionado. Nada vai ao paciente sem status aprovado (quem e quando ficam aqui). Escrita só pelas RPCs guide_doc_*.';
create index if not exists patient_guide_docs_patient_idx on public.patient_guide_docs (patient_id, model_key, version desc);
create index if not exists patient_guide_docs_clinic_idx on public.patient_guide_docs (clinic_id, generated_at desc);

alter table public.patient_guide_docs enable row level security;
revoke all on public.patient_guide_docs from anon, authenticated;
grant select on public.patient_guide_docs to authenticated;
drop policy if exists patient_guide_docs_select on public.patient_guide_docs;
create policy patient_guide_docs_select on public.patient_guide_docs for select to authenticated using (private.guide_can_use(patient_id));

create table if not exists public.patient_guide_doc_events (
  id bigint generated always as identity primary key,
  doc_id uuid not null references public.patient_guide_docs(id) on delete cascade,
  clinic_id uuid not null,
  patient_id uuid not null,
  kind text not null check (kind in ('gerado', 'editado', 'aprovado', 'nova_versao', 'exportado')),
  actor_profile_id uuid references public.profiles(id) on delete set null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists patient_guide_doc_events_doc_idx on public.patient_guide_doc_events (doc_id, created_at);
create or replace function private.tg_guide_events_immutable() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'patient_guide_doc_events é imutável' using errcode = '42501'; end $$;
revoke all on function private.tg_guide_events_immutable() from public, anon, authenticated;
drop trigger if exists guide_events_no_update on public.patient_guide_doc_events;
create trigger guide_events_no_update before update on public.patient_guide_doc_events for each row execute function private.tg_guide_events_immutable();
alter table public.patient_guide_doc_events enable row level security;
revoke all on public.patient_guide_doc_events from anon, authenticated;
grant select on public.patient_guide_doc_events to authenticated;
drop policy if exists patient_guide_doc_events_select on public.patient_guide_doc_events;
create policy patient_guide_doc_events_select on public.patient_guide_doc_events for select to authenticated using (private.guide_can_use(patient_id));

-- ───────────── Medicamentos: SÓ da prescrição vigente (ordem do profissional). Relato do paciente não entra. Dose e unidade nunca são inferidas.
create or replace function private.guide_meds(p_patient uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'nome', i.name,
           'dose', case when v.dose is null then null else replace(trim_scale(v.dose)::text, '.', ',') || coalesce(' ' || v.unit, '') end,
           'via', v.route,
           'frequencia', v.frequency) order by i.name_key), '[]'::jsonb)
    from public.med_items i
    join public.med_prescription_versions v on v.id = i.current_version_id
   where i.patient_id = p_patient and i.kind = 'medication' and i.status = 'active'
     and (v.valid_from is null or v.valid_from <= (now() at time zone 'America/Sao_Paulo')::date)
     and (v.valid_to is null or v.valid_to >= (now() at time zone 'America/Sao_Paulo')::date)
$$;
revoke all on function private.guide_meds(uuid) from public, anon, authenticated;

-- lista de medicamentos normalizada (ordem e caixa não importam) para comparar o documento com a prescrição
create or replace function private.guide_meds_norm(p jsonb) returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(k order by k), '{}'::text[])
    from (select lower(btrim(regexp_replace(concat_ws('|', e->>'nome', coalesce(e->>'dose', ''), coalesce(e->>'via', ''), coalesce(e->>'frequencia', '')), '\s+', ' ', 'g'))) as k
            from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) e) x
$$;
revoke all on function private.guide_meds_norm(jsonb) from public, anon, authenticated;

-- texto livre do prontuário: "campo: valor" de cada campo preenchido
create or replace function private.guide_flat(p jsonb) returns text language sql immutable set search_path = '' as $$
  select left(coalesce(string_agg(
           regexp_replace(split_part(e.key, '.', 2), '^$', e.key) || ': ' ||
           btrim(case when jsonb_typeof(e.value) = 'string' then e.value #>> '{}' when jsonb_typeof(e.value) = 'object' then coalesce(e.value->>'value', '') else '' end),
           E'\n'), ''), 8000)
    from jsonb_each(case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end) e
   where btrim(case when jsonb_typeof(e.value) = 'string' then e.value #>> '{}' when jsonb_typeof(e.value) = 'object' then coalesce(e.value->>'value', '') else '' end) <> ''
$$;
revoke all on function private.guide_flat(jsonb) from public, anon, authenticated;

-- ───────────── Fatos do prontuário para a geração e para "Atualizar da prescrição" (uma leitura só)
create or replace function public.guide_patient_facts(p_patient uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_clinic uuid; v_pt public.patients%rowtype; v_name text; v_email text; v_phone text; v_cpf text;
  v_peso jsonb; v_ret jsonb; v_contact text; v_texto jsonb; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not private.guide_can_use(p_patient) then raise exception 'forbidden' using errcode = '42501', hint = 'GUIDE_FORBIDDEN'; end if;
  v_clinic := private.patient_clinic(p_patient);
  select * into v_pt from public.patients where id = p_patient;
  select pr.full_name, pr.email into v_name, v_email from public.profiles pr where pr.id = v_pt.profile_id;
  select o.phone, o.cpf_key into v_phone, v_cpf from public.patient_import_origin o where o.patient_id = p_patient;

  -- peso de referência: pesagem mais recente válida (20 a 400 kg), do app ou da avaliação clínica
  select jsonb_build_object('kg', w.kg, 'data', w.d::text) into v_peso
    from (select weight_kg as kg, (measured_at at time zone 'America/Sao_Paulo')::date as d, measured_at as t from public.weight_logs where patient_id = p_patient
          union all
          select weight, assessed_at, assessed_at::timestamptz from public.body_assessments where patient_id = p_patient) w
   where w.kg between 20 and 400 order by w.t desc limit 1;

  -- próximo retorno: o mais próximo entre a agenda (consulta futura não desmarcada) e o cronograma (marco planejado de consulta/avaliação)
  select jsonb_build_object('data', r.d::text, 'titulo', r.t, 'origem', r.o) into v_ret
    from (select (a.starts_at at time zone 'America/Sao_Paulo')::date as d, a.title as t, 'agenda' as o, a.starts_at as s
            from public.appointments a
           where a.patient_id = p_patient and a.starts_at > now() and a.status <> 'desmarcado' and a.canceled_at is null
          union all
          select m.due_on, m.title, 'cronograma', m.due_on::timestamptz
            from public.care_milestones m
           where m.patient_id = p_patient and m.status = 'planned' and m.kind in ('consult', 'assessment') and m.due_on >= v_today) r
   order by r.s limit 1;

  select display_phone into v_contact from public.wa_connections where clinic_id = v_clinic and status = 'connected';

  select coalesce(jsonb_agg(jsonb_build_object('data', e.d, 'tipo', 'Consulta', 'texto', e.t) order by e.d desc), '[]'::jsonb) into v_texto
    from (select to_char(coalesce(ce.finalized_at, ce.started_at) at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as d, private.guide_flat(ce.final_fields) as t
            from public.clinical_encounters ce
           where ce.patient_id = p_patient and ce.status = 'finalizado'
           order by coalesce(ce.finalized_at, ce.started_at) desc limit 3) e
   where coalesce(e.t, '') <> '';
  if coalesce(btrim(v_pt.goal), '') <> '' then
    v_texto := v_texto || jsonb_build_array(jsonb_build_object('data', v_today::text, 'tipo', 'Objetivo', 'texto', v_pt.goal));
  end if;

  return jsonb_build_object(
    'clinic_id', v_clinic,
    'paciente', jsonb_build_object(
      'idade', case when v_pt.birth_date is not null and v_pt.birth_date <= v_today then extract(year from age(v_today, v_pt.birth_date))::int else null end,
      'sexo', case when lower(coalesce(v_pt.sex, '')) in ('f', 'fem', 'feminino', 'female', 'mulher') then 'f'
                   when lower(coalesce(v_pt.sex, '')) in ('m', 'masc', 'masculino', 'male', 'homem') then 'm' else null end),
    'identidade', jsonb_build_object('nome', v_name, 'email', v_email, 'telefone', v_phone, 'nascimento', v_pt.birth_date::text, 'documento', v_cpf, 'endereco', null),
    'peso', v_peso,
    'medicamentos', private.guide_meds(p_patient),
    'retorno', v_ret,
    'contato', jsonb_build_object('telefone', v_contact),
    'texto_clinico', v_texto);
end $$;
revoke all on function public.guide_patient_facts(uuid) from public, anon;
grant execute on function public.guide_patient_facts(uuid) to authenticated;

-- ───────────── Conferência do documento contra a biblioteca da clínica (null = ok)
create or replace function private.guide_doc_library_error(p_clinic uuid, p_model_key text, p_library_version text, p_content jsonb) returns text language plpgsql stable security definer set search_path = '' as $$
declare v_lib jsonb;
begin
  select content into v_lib from public.guide_library_models where clinic_id = p_clinic and model_key = p_model_key and version = p_library_version;
  if v_lib is null then return 'Biblioteca do modelo não encontrada para esta clínica'; end if;
  if exists (select 1 from jsonb_array_elements(p_content->'secoes') s
              where not exists (select 1 from jsonb_array_elements(v_lib->'secoes') ls
                                 where ls->>'id' = s->>'id_biblioteca'
                                   and (s->>'ilustracao_id' is null or (ls->'ilustracoes_permitidas') ? (s->>'ilustracao_id')))) then
    return 'Seção ou ilustração fora da biblioteca aprovada';
  end if;
  if exists (select 1 from jsonb_array_elements(p_content->'secoes') s where coalesce(btrim(s->>'texto_adaptado'), '') <> '') then
    return 'Texto fora da biblioteca aprovada';
  end if;
  if exists (select 1 from jsonb_array_elements(v_lib->'secoes') ls
              where coalesce((ls->>'obrigatoria')::boolean, false)
                and not exists (select 1 from jsonb_array_elements(p_content->'secoes') s where s->>'id_biblioteca' = ls->>'id' and (s->>'incluir')::boolean)) then
    return 'Seção obrigatória fora do documento';
  end if;
  if (select count(*) from jsonb_array_elements(p_content->'secoes') s) <> (select count(distinct s->>'id_biblioteca') from jsonb_array_elements(p_content->'secoes') s) then
    return 'Seção repetida';
  end if;
  return null;
end $$;
revoke all on function private.guide_doc_library_error(uuid, text, text, jsonb) from public, anon, authenticated;

-- ───────────── Criar (só a Edge Function, com service_role, depois de conferir o acesso do usuário)
create or replace function public.guide_doc_create(p_patient uuid, p_actor uuid, p_model_key text, p_content jsonb, p_mode text, p_ai_model text, p_prompt_version text, p_library_version text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; v_next int; v_id uuid; v_err text;
begin
  v_clinic := private.patient_clinic(p_patient);
  if v_clinic is null or not (
       exists (select 1 from public.professionals pr where pr.profile_id = p_actor and pr.clinic_id = v_clinic and coalesce(pr.status, 'active') = 'active')
       or exists (select 1 from public.clinics c where c.id = v_clinic and c.owner_profile_id = p_actor)) then
    raise exception 'forbidden' using errcode = '42501', hint = 'GUIDE_FORBIDDEN';
  end if;
  if not private.guide_doc_valid(p_content) then raise exception 'invalid content' using errcode = '22023', hint = 'GUIDE_INVALID'; end if;
  v_err := private.guide_doc_library_error(v_clinic, p_model_key, p_library_version, p_content);
  if v_err is not null then raise exception '%', v_err using errcode = '22023', hint = 'GUIDE_LIBRARY'; end if;
  select coalesce(max(version), 0) + 1 into v_next from public.patient_guide_docs where patient_id = p_patient and model_key = p_model_key;
  update public.patient_guide_docs set status = 'substituido', updated_at = now() where patient_id = p_patient and model_key = p_model_key and status = 'rascunho';
  insert into public.patient_guide_docs (clinic_id, patient_id, model_key, version, content, mode, ai_model, prompt_version, library_version, generated_by)
  values (v_clinic, p_patient, p_model_key, v_next, p_content, p_mode, p_ai_model, p_prompt_version, p_library_version, p_actor) returning id into v_id;
  insert into public.patient_guide_doc_events (doc_id, clinic_id, patient_id, kind, actor_profile_id, detail)
  values (v_id, v_clinic, p_patient, 'gerado', p_actor, jsonb_build_object('versao', v_next, 'modo', p_mode, 'modelo_ia', p_ai_model, 'prompt', p_prompt_version, 'biblioteca', p_library_version));
  return jsonb_build_object('id', v_id, 'version', v_next);
end $$;
revoke all on function public.guide_doc_create(uuid, uuid, text, jsonb, text, text, text, text) from public, anon, authenticated;

-- ───────────── Salvar rascunho (um documento aprovado não se edita: gera nova versão)
create or replace function public.guide_doc_save(p_id uuid, p_content jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.patient_guide_docs%rowtype; v_me uuid := private.current_profile_id(); v_err text; v_first boolean;
begin
  select * into d from public.patient_guide_docs where id = p_id for update;
  if not found or not private.guide_can_use(d.patient_id) then raise exception 'forbidden' using errcode = '42501', hint = 'GUIDE_FORBIDDEN'; end if;
  if d.status <> 'rascunho' then raise exception 'document is not a draft' using errcode = '55000', hint = 'GUIDE_LOCKED'; end if;
  if not private.guide_doc_valid(p_content) then raise exception 'invalid content' using errcode = '22023', hint = 'GUIDE_INVALID'; end if;
  v_err := private.guide_doc_library_error(d.clinic_id, d.model_key, d.library_version, p_content);
  if v_err is not null then raise exception '%', v_err using errcode = '22023', hint = 'GUIDE_LIBRARY'; end if;
  v_first := d.edited_at is null;
  update public.patient_guide_docs set content = p_content, edited_by = v_me, edited_at = now(), updated_at = now() where id = p_id;
  if v_first then
    insert into public.patient_guide_doc_events (doc_id, clinic_id, patient_id, kind, actor_profile_id) values (p_id, d.clinic_id, d.patient_id, 'editado', v_me);
  end if;
  return jsonb_build_object('id', p_id, 'updated_at', now());
end $$;
revoke all on function public.guide_doc_save(uuid, jsonb) from public, anon;
grant execute on function public.guide_doc_save(uuid, jsonb) to authenticated;

-- ───────────── Aprovar: só depois disso o PDF sai. Bloqueia medicamento diferente da prescrição e campo com valor ainda não conferido.
create or replace function public.guide_doc_approve(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.patient_guide_docs%rowtype; v_me uuid := private.current_profile_id(); v_err text; k text;
begin
  select * into d from public.patient_guide_docs where id = p_id for update;
  if not found or not private.guide_can_use(d.patient_id) then raise exception 'forbidden' using errcode = '42501', hint = 'GUIDE_FORBIDDEN'; end if;
  if d.status <> 'rascunho' then raise exception 'document is not a draft' using errcode = '55000', hint = 'GUIDE_LOCKED'; end if;
  v_err := private.guide_doc_library_error(d.clinic_id, d.model_key, d.library_version, d.content);
  if v_err is not null then raise exception '%', v_err using errcode = '22023', hint = 'GUIDE_LIBRARY'; end if;
  if private.guide_meds_norm(d.content->'medicamentos_lista') is distinct from private.guide_meds_norm(private.guide_meds(d.patient_id)) then
    raise exception 'medications differ from the prescription' using errcode = '22023', hint = 'GUIDE_MEDS_DIFFER';
  end if;
  foreach k in array array['causa','peso_referencia_kg','limite_alerta_peso','limite_liquidos_ml','sal','atividade','medicamentos','vacinas','retorno','contato_equipe'] loop
    if btrim(d.content->'meu_plano_individual'->k->>'valor') <> '' and (d.content->'meu_plano_individual'->k->>'confirmar')::boolean then
      raise exception 'field % not confirmed', k using errcode = '22023', hint = 'GUIDE_UNCONFIRMED';
    end if;
  end loop;
  update public.patient_guide_docs set status = 'aprovado', approved_by = v_me, approved_at = now(), updated_at = now() where id = p_id;
  insert into public.patient_guide_doc_events (doc_id, clinic_id, patient_id, kind, actor_profile_id, detail) values (p_id, d.clinic_id, d.patient_id, 'aprovado', v_me, jsonb_build_object('versao', d.version));
  return jsonb_build_object('id', p_id, 'approved_at', now());
end $$;
revoke all on function public.guide_doc_approve(uuid) from public, anon;
grant execute on function public.guide_doc_approve(uuid) to authenticated;

-- ───────────── Nova versão a partir de um aprovado (o aprovado continua no histórico)
create or replace function public.guide_doc_new_version(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.patient_guide_docs%rowtype; v_me uuid := private.current_profile_id(); v_open uuid; v_next int; v_id uuid;
begin
  select * into d from public.patient_guide_docs where id = p_id;
  if not found or not private.guide_can_use(d.patient_id) then raise exception 'forbidden' using errcode = '42501', hint = 'GUIDE_FORBIDDEN'; end if;
  if d.status <> 'aprovado' then raise exception 'only an approved document starts a new version' using errcode = '55000', hint = 'GUIDE_NOT_APPROVED'; end if;
  select id into v_open from public.patient_guide_docs where patient_id = d.patient_id and model_key = d.model_key and status = 'rascunho' order by version desc limit 1;
  if v_open is not null then return jsonb_build_object('id', v_open, 'reused', true); end if;
  select max(version) + 1 into v_next from public.patient_guide_docs where patient_id = d.patient_id and model_key = d.model_key;
  insert into public.patient_guide_docs (clinic_id, patient_id, model_key, version, content, mode, ai_model, prompt_version, library_version, generated_by)
  values (d.clinic_id, d.patient_id, d.model_key, v_next, d.content, d.mode, d.ai_model, d.prompt_version, d.library_version, d.generated_by) returning id into v_id;
  insert into public.patient_guide_doc_events (doc_id, clinic_id, patient_id, kind, actor_profile_id, detail) values (v_id, d.clinic_id, d.patient_id, 'nova_versao', v_me, jsonb_build_object('de_versao', d.version, 'versao', v_next));
  return jsonb_build_object('id', v_id, 'version', v_next);
end $$;
revoke all on function public.guide_doc_new_version(uuid) from public, anon;
grant execute on function public.guide_doc_new_version(uuid) to authenticated;

-- ───────────── Registrar a exportação (baixar, compartilhar, WhatsApp): só de documento aprovado. Não entrega nada ao app do paciente.
create or replace function public.guide_doc_mark_exported(p_id uuid, p_channel text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.patient_guide_docs%rowtype; v_me uuid := private.current_profile_id();
begin
  if p_channel not in ('download', 'share', 'whatsapp') then raise exception 'invalid channel' using errcode = '22023'; end if;
  select * into d from public.patient_guide_docs where id = p_id for update;
  if not found or not private.guide_can_use(d.patient_id) then raise exception 'forbidden' using errcode = '42501', hint = 'GUIDE_FORBIDDEN'; end if;
  if d.status <> 'aprovado' then raise exception 'document is not approved' using errcode = '55000', hint = 'GUIDE_NOT_APPROVED'; end if;
  update public.patient_guide_docs set exported_at = now(), export_channel = p_channel, updated_at = now() where id = p_id;
  insert into public.patient_guide_doc_events (doc_id, clinic_id, patient_id, kind, actor_profile_id, detail) values (p_id, d.clinic_id, d.patient_id, 'exportado', v_me, jsonb_build_object('canal', p_channel));
  return jsonb_build_object('id', p_id, 'exported_at', now());
end $$;
revoke all on function public.guide_doc_mark_exported(uuid, text) from public, anon;
grant execute on function public.guide_doc_mark_exported(uuid, text) to authenticated;

-- ───────────── Histórico do paciente (versões, quem gerou e quem aprovou)
create or replace function public.guide_doc_list(p_patient uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.guide_can_use(p_patient) then raise exception 'forbidden' using errcode = '42501', hint = 'GUIDE_FORBIDDEN'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', d.id, 'model_key', d.model_key, 'version', d.version, 'status', d.status, 'mode', d.mode, 'ai_model', d.ai_model,
             'prompt_version', d.prompt_version, 'library_version', d.library_version,
             'generated_at', d.generated_at, 'generated_by_name', g.full_name, 'approved_at', d.approved_at, 'approved_by_name', a.full_name,
             'exported_at', d.exported_at, 'export_channel', d.export_channel, 'updated_at', d.updated_at) order by d.model_key, d.version desc)
      from public.patient_guide_docs d
      left join public.profiles g on g.id = d.generated_by
      left join public.profiles a on a.id = d.approved_by
     where d.patient_id = p_patient), '[]'::jsonb);
end $$;
revoke all on function public.guide_doc_list(uuid) from public, anon;
grant execute on function public.guide_doc_list(uuid) to authenticated;

do $g$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.guide_doc_create(uuid, uuid, text, jsonb, text, text, text, text) to service_role;
  end if;
end $g$;

-- ───────────── Biblioteca semente: só a clínica da Dra. Juliana e a Clínica Teste Hefesto (QA). Outras clínicas não recebem o modelo.
insert into public.guide_library_models (clinic_id, model_key, condition_key, name, version, content)
select c.id, 'ic_coracao_em_equilibrio', 'insuficiencia_cardiaca', 'Guia de insuficiência cardíaca', 'ic-coracao-em-equilibrio-v1', $seed${"versao":"ic-coracao-em-equilibrio-v1","modelo":{"id":"ic_coracao_em_equilibrio","condicao":"insuficiencia_cardiaca","nome":"Guia de insuficiência cardíaca","titulo":"Coração em Equilíbrio","subtitulo":"Guia prático para quem vive com insuficiência cardíaca","fonte":"Coração em Equilíbrio, Dra. Juliana Santiago (conteúdo autoral, novembro de 2026)"},"ilustracoes":{"ic_capa_coracao":{"arquivo":"ic_capa_coracao.jpg","descricao":"Coração em aquarela"},"ic_coracao_normal_vs_ic":{"arquivo":"ic_coracao_normal_vs_ic.jpg","descricao":"Coração normal e coração com IC"},"ic_ecocardiograma":{"arquivo":"ic_ecocardiograma.jpg","descricao":"Médica mostrando o ecocardiograma à paciente"},"ic_causas_mapa":{"arquivo":"ic_causas_mapa.jpg","descricao":"Mapa das causas da IC"},"ic_causa_infarto":{"arquivo":"ic_causa_infarto.jpg","descricao":"Infarto e circulação do coração"},"ic_causa_pressao":{"arquivo":"ic_causa_pressao.jpg","descricao":"Pressão alta"},"ic_causa_valvulas":{"arquivo":"ic_causa_valvulas.jpg","descricao":"Válvulas do coração"},"ic_causa_musculo":{"arquivo":"ic_causa_musculo.jpg","descricao":"Músculo do coração e genética"},"ic_causa_inflamacoes":{"arquivo":"ic_causa_inflamacoes.jpg","descricao":"Inflamações e infecções"},"ic_causa_arritmias":{"arquivo":"ic_causa_arritmias.jpg","descricao":"Arritmias"},"ic_medicamentos_consulta":{"arquivo":"ic_medicamentos_consulta.jpg","descricao":"Conversa sobre medicamentos na consulta"},"ic_peso_balanca":{"arquivo":"ic_peso_balanca.jpg","descricao":"Pesagem diária na balança"},"ic_alimentos_frescos":{"arquivo":"ic_alimentos_frescos.jpg","descricao":"Alimentos frescos"},"ic_alimentos_industrializados":{"arquivo":"ic_alimentos_industrializados.jpg","descricao":"Alimentos industrializados"},"ic_exercicio":{"arquivo":"ic_exercicio.jpg","descricao":"Caminhada"},"ic_qr_instagram":{"arquivo":"ic_qr_instagram.png","descricao":"QR code do Instagram da Dra. Juliana"}},"secoes":[{"id":"capa","titulo":"Capa","obrigatoria":true,"ilustracoes_permitidas":["ic_capa_coracao"],"ilustracao_padrao":"ic_capa_coracao","dados":{"titulo":"Coração em Equilíbrio","subtitulo":"Guia prático para quem vive com insuficiência cardíaca"}},{"id":"o_que_e_ic","titulo":"O que é insuficiência cardíaca?","obrigatoria":false,"ilustracoes_permitidas":["ic_coracao_normal_vs_ic"],"ilustracao_padrao":"ic_coracao_normal_vs_ic","dados":{"titulo":"O que é insuficiência cardíaca?","intro":"O coração é uma bomba que trabalha em duas etapas.","etapas":[{"n":1,"titulo":"Contrair","texto":"O coração aperta e empurra o sangue para o corpo"},{"n":2,"titulo":"Relaxar","texto":"O coração abre e se enche de sangue de novo"}],"legendas":["Coração normal","Coração com IC"],"destaque":"**Quando algo falha nessas etapas, o sangue circula com menos eficiência.**","texto":"Isso é a insuficiência cardíaca, ou IC: o coração tem dificuldade para bombear o sangue ou para relaxar e se encher adequadamente. Isso pode causar:","sintomas":[{"icone":"user","texto":"Cansaço"},{"icone":"wind","texto":"Falta de ar"},{"icone":"droplet","texto":"Inchaço, líquido no corpo"}]}},{"id":"formas_de_ic","titulo":"Existem diferentes formas de IC","obrigatoria":false,"ilustracoes_permitidas":["ic_ecocardiograma"],"ilustracao_padrao":"ic_ecocardiograma","dados":{"titulo":"Existem diferentes formas de IC","cartoes":[{"icone":"heart","titulo":"Contrai com menos força","texto":"Algumas pessoas têm redução da força de contração: o coração tem menos força para empurrar o sangue."},{"icone":"heart-pulse","titulo":"Relaxa com dificuldade","texto":"Em outras, a força está preservada, mas o coração fica rígido e se enche menos."}],"texto":"O ecocardiograma ajuda a avaliar o funcionamento do coração: é um exame que mostra como ele se move, como uma ultrassonografia.","destaque":"**Insuficiência cardíaca não significa que o coração parou.** Significa que ele precisa de tratamento e acompanhamento."}},{"id":"causas","titulo":"Por que a IC acontece?","obrigatoria":false,"ilustracoes_permitidas":["ic_causas_mapa"],"ilustracao_padrao":"ic_causas_mapa","dados":{"titulo":"Por que a IC acontece?","itens":[{"ilustracao":"ic_causa_infarto","texto":"Infarto e problemas na circulação do coração"},{"ilustracao":"ic_causa_pressao","texto":"Pressão alta ao longo do tempo"},{"ilustracao":"ic_causa_valvulas","texto":"Doenças das válvulas"},{"ilustracao":"ic_causa_musculo","texto":"Alterações do músculo do coração, inclusive hereditárias"},{"ilustracao":"ic_causa_inflamacoes","texto":"Inflamações do coração e algumas infecções, como a doença de Chagas"},{"ilustracao":"ic_causa_arritmias","texto":"Certas arritmias e efeitos de álcool, drogas ou alguns tratamentos"}],"texto":"Nem todas as pessoas têm a mesma causa. Investigar o motivo ajuda a escolher o tratamento.","campo":{"rotulo":"A causa da minha IC é:","campo_plano":"causa"}}},{"id":"por_que_tratar","titulo":"Por que tratar mesmo quando estou bem?","obrigatoria":false,"ilustracoes_permitidas":[],"ilustracao_padrao":null,"dados":{"titulo":"Por que tratar mesmo quando estou bem?","texto":"A IC costuma exigir cuidado contínuo. O tratamento pode melhorar os sintomas e a capacidade de realizar atividades, além de reduzir internações e outros riscos, conforme o tipo de doença e o tratamento indicado.","beneficios":[{"icone":"wind","texto":"Respirar melhor"},{"icone":"footprints","texto":"Realizar atividades"},{"icone":"shield-check","texto":"Evitar descompensações"}],"texto2":"Os medicamentos têm funções diferentes: alguns ajudam a retirar líquido; outros protegem o coração ao longo do tempo. Nem todo benefício é percebido na hora.","destaque":{"titulo":"Sentir-se melhor é motivo para manter o cuidado.","texto":"Mesmo que um novo exame mostre melhora do coração, não suspenda o tratamento por conta própria."}}},{"id":"medicamentos","titulo":"Como usar os medicamentos com segurança","obrigatoria":false,"ilustracoes_permitidas":["ic_medicamentos_consulta"],"ilustracao_padrao":"ic_medicamentos_consulta","dados":{"titulo":"Como usar os medicamentos com segurança","itens":["Siga nomes, doses e horários da receita. Use alarmes ou um organizador e mantenha uma lista atualizada.","Relate tontura, efeitos adversos, esquecimento ou dificuldade para conseguir os remédios.","Alguns medicamentos da IC também tratam pressão ou diabetes e podem proteger o coração mesmo sem essas condições.","Não tome anti-inflamatórios, como ibuprofeno e diclofenaco, por conta própria: podem reter líquido e prejudicar os rins."],"destaque":"**Diurético ajuda a eliminar o excesso de líquido. Não aumente a dose sozinho.** Se recebeu um plano escrito de ajuste, siga exatamente os critérios combinados.","rodape":"Nenhuma dose é indicada nesta cartilha; a sua receita é a referência."}},{"id":"peso_inchaco","titulo":"Peso e inchaço: observe as mudanças","obrigatoria":false,"ilustracoes_permitidas":["ic_peso_balanca"],"ilustracao_padrao":"ic_peso_balanca","dados":{"titulo":"Peso e inchaço: observe as mudanças","intro":"Aumento rápido do peso pode indicar acúmulo de líquido, mesmo antes de o inchaço ficar evidente.","passos":["Pese-se todos os dias, de preferência pela manhã.","Depois de urinar e antes do café da manhã.","Na mesma balança e com roupas semelhantes.","Anote o resultado."],"observe":{"icones":["footprints","wind","bed"],"texto":"Observe sapatos mais apertados, aumento das pernas ou da barriga, falta de ar e necessidade de mais travesseiros para dormir."},"alerta":{"icone":"triangle-alert","texto":"Ganho rápido de **cerca de 2 kg em 3 dias** merece contato com a equipe, salvo outro limite combinado. Não espere esse valor se houver piora dos sintomas."},"rodape":"Não mude o diurético por conta própria. Comunique também perda de peso sem intenção."}},{"id":"agua","titulo":"Água: qual é a quantidade certa para mim?","obrigatoria":false,"ilustracoes_permitidas":[],"ilustracao_padrao":null,"dados":{"titulo":"Água: qual é a quantidade certa para mim?","intro":"A quantidade de líquidos precisa ser individualizada. **Nem toda pessoa com IC precisa restringir a água.** Em alguns casos, a equipe orienta um limite por congestão, alterações do sódio ou outras condições.","campo":{"rotulo":"Minha orientação de líquidos:","campo_plano":"limite_liquidos_ml"},"painel":{"antes":"Quando há inchaço (edema) ou congestão, a equipe pode orientar restrição, geralmente em torno de","destaque":"1000–1200 ml","depois":"por dia, ou conforme a restrição prescrita para você."},"subtitulo":"Tudo que é líquido conta, não só a água","texto":"Se houver limite prescrito, conte também café, chá, leite, sucos, sopas, gelatina e gelo, conforme a orientação recebida.","liquidos":[{"icone":"soup","texto":"Sopa"},{"icone":"citrus","texto":"Suco"},{"icone":"coffee","texto":"Café"},{"icone":"cup-soda","texto":"Chá"},{"icone":"milk","texto":"Leite"},{"icone":"glass-water","texto":"Vitaminas"},{"icone":"cake-slice","texto":"Gelatina"},{"icone":"snowflake","texto":"Gelo"}],"nota":"Use copos com volume conhecido e distribua a quantidade ao longo do dia."}},{"id":"sinais_aumentam","titulo":"Fique de olho: sinais que aumentam","obrigatoria":false,"ilustracoes_permitidas":[],"ilustracao_padrao":null,"dados":{"titulo":"Fique de olho: sinais que aumentam","sinais":[{"icone":"wind","texto":"Piora da falta de ar"},{"icone":"scale","texto":"Ganho rápido de peso"},{"icone":"footprints","texto":"Inchaço nos pés, pernas ou barriga"},{"icone":"bed","texto":"Mais travesseiros para dormir"}],"aviso":"**Se aumentarem: avise a equipe médica; a restrição de líquidos pode precisar ser ajustada**","notas":[{"tipo":"neutra","icone":"scale","texto":"**Pese-se todos os dias em jejum:** ajuda a ajustar o plano. Pese-se depois de urinar, sempre na mesma balança."},{"tipo":"atencao","icone":"thermometer","texto":"**Calor intenso, febre, vômitos, diarreia ou dificuldade para beber** exigem orientação: o plano pode precisar de ajuste."},{"tipo":"suave","icone":"glass-water","texto":"**Não beba em excesso para “limpar os rins”** nem reduza drasticamente por conta própria."}]}},{"id":"alimentacao_sal","titulo":"Alimentação: menos excesso de sal, mais qualidade","obrigatoria":false,"ilustracoes_permitidas":["ic_alimentos_frescos"],"ilustracao_padrao":"ic_alimentos_frescos","dados":{"titulo":"Alimentação: menos excesso de sal, mais qualidade","prefira":{"titulo":"Prefira","texto":"Comida preparada com alimentos frescos: verduras, legumes, frutas, feijão, cereais e fontes de proteína adequadas ao seu plano."},"reduza":{"titulo":"Reduza","ilustracao":"ic_alimentos_industrializados","texto":"Embutidos, caldos em cubo, temperos prontos, macarrão instantâneo, salgadinhos e molhos industrializados."},"texto":"Use alho, cebola, ervas e limão. Compare o sódio nos rótulos para a mesma quantidade de produto. Sal rosa e marinho também contêm sódio.","texto2":"A orientação sobre sal é individualizada. Não é preciso eliminar toda a comida saborosa nem fazer restrição extrema: comer pouco ou perder músculos também prejudica a saúde.","destaque":"Sal light e suplementos de potássio só com orientação, especialmente com doença renal ou medicamentos que aumentem o potássio."}},{"id":"exercicio","titulo":"Posso fazer exercício?","obrigatoria":false,"ilustracoes_permitidas":["ic_exercicio"],"ilustracao_padrao":"ic_exercicio","dados":{"titulo":"Posso fazer exercício?","intro":"Sim, quando a IC está estável e a atividade foi orientada. O movimento pode melhorar o condicionamento, os sintomas e a qualidade de vida.","itens":["Comece com períodos curtos e aumente conforme sua capacidade e o plano da equipe.","Caminhadas e fortalecimento podem fazer parte do programa.","Pergunte sobre reabilitação cardiovascular: exercícios com acompanhamento.","Faça pausas e evite prender a respiração no esforço."],"texto":"Com piora da falta de ar, inchaço crescente ou ganho rápido de líquido, adie o exercício e fale com a equipe.","destaque":"Pare e procure atendimento se houver dor no peito, desmaio ou falta de ar importante.","campo":{"rotulo":"Minha atividade e duração combinadas:","campo_plano":"atividade"}}},{"id":"cuidar_do_coracao","titulo":"Cuide do coração como um todo","obrigatoria":false,"ilustracoes_permitidas":[],"ilustracao_padrao":null,"dados":{"titulo":"Cuide do coração como um todo","itens":[{"icone":"heart-pulse","titulo":"Pressão, diabetes e colesterol","texto":"Siga suas metas individuais. Na IC, números e medicamentos são interpretados junto dos sintomas."},{"icone":"cigarette-off","titulo":"Tabaco e vape","texto":"Procure apoio para parar e evite a fumaça de outras pessoas."},{"icone":"wine-off","titulo":"Álcool","texto":"Pode agravar a doença e deve ser evitado, especialmente quando relacionado à causa da IC."},{"icone":"moon","titulo":"Sono","texto":"Relate ronco forte, pausas respiratórias e sonolência."},{"icone":"scale","titulo":"Peso e alimentação","texto":"Preserve os músculos. Não confunda emagrecimento com perda de líquido nem faça dietas radicais."},{"icone":"smile","titulo":"Saúde emocional","texto":"Peça ajuda para ansiedade, tristeza ou dificuldade com a rotina. Familiares podem apoiar o cuidado."}]}},{"id":"vacinas","titulo":"Vacinar também é cuidar do coração","obrigatoria":false,"ilustracoes_permitidas":[],"ilustracao_padrao":null,"dados":{"titulo":"Vacinar também é cuidar do coração","intro":"Infecções podem descompensar a IC. A vacinação ajuda a reduzir formas graves e faz parte do acompanhamento.","essenciais_titulo":"Essenciais na insuficiência cardíaca","essenciais":[{"icone":"wind","titulo":"Gripe (influenza)","texto":"Uma dose a cada temporada. A equipe pode orientar formulação específica conforme a idade."},{"icone":"wind","titulo":"Pneumococo","texto":"Protege contra doenças como pneumonia e doença invasiva. Escolha e próxima dose dependem das vacinas já recebidas."},{"icone":"syringe","titulo":"Covid-19","texto":"Reforços conforme idade, risco e histórico. Em geral, a partir de 60 anos: semestral; adultos com comorbidades: anual, se nenhuma outra condição mudar o esquema."},{"icone":"wind","titulo":"VSR","texto":"Pode causar infecção respiratória grave. Converse sobre indicação conforme idade, risco e produto disponível."}],"conforme_titulo":"Conforme idade e orientação","conforme":[{"titulo":"Herpes-zóster","texto":"Previne o cobreiro. Rotina a partir de 50 anos; antes, conforme indicação específica. Duas doses da vacina recombinante."},{"titulo":"dT/dTpa (tétano, difteria e coqueluche)","texto":"Reforço a cada 10 anos; confira a caderneta."},{"titulo":"Hepatite B","texto":"Se não foi vacinada, completar o esquema de 3 doses."},{"titulo":"Febre amarela","texto":"Conforme a região onde mora ou viaja e orientação da equipe."}],"calendario":{"titulo":"Calendário completo","texto":"Confira as demais vacinas indicadas para sua idade e saúde."},"campo":{"rotulo":"Minha próxima vacina e data:","campo_plano":"vacinas"},"rodape":"Traga sua caderneta ou o registro do Meu SUS Digital. Indicação clínica e acesso pelo SUS podem diferir. Na imunossupressão, o calendário deve ser adaptado."}},{"id":"sinais_de_alerta","titulo":"Quando pedir ajuda?","obrigatoria":true,"ilustracoes_permitidas":[],"ilustracao_padrao":null,"dados":{"titulo":"Quando pedir ajuda?","faixas":[{"tipo":"normal","icone":"circle-check","titulo":"ESTOU COMO DE COSTUME","texto":"Respiração habitual, peso sem aumento rápido e inchaço sem piora. Continue o plano de cuidado.","itens":[],"rodape":null},{"tipo":"mesmo_dia","icone":"phone","titulo":"FALE COM A EQUIPE NO MESMO DIA","texto":null,"itens":["Aumento rápido do peso, como cerca de 2 kg em 3 dias, ou o limite combinado.","Mais inchaço nas pernas ou na barriga.","Mais falta de ar nas atividades, mais travesseiros ou acordar com falta de ar.","Tontura persistente, redução importante da urina ou dificuldade para tomar remédios."],"rodape":"Se não conseguir contato ou estiver piorando, procure atendimento."},{"tipo":"emergencia","icone":"siren","titulo":"EMERGÊNCIA: LIGUE SAMU 192","texto":null,"itens":["Falta de ar intensa em repouso ou piora súbita importante; dor forte no peito.","Desmaio, confusão importante ou lábios arroxeados.","Fraqueza súbita de um lado do corpo ou dificuldade para falar."],"rodape":"**Não espere a próxima consulta nem tente resolver apenas com doses extras.**"}]}},{"id":"um_minuto_de_cuidado","titulo":"Um minuto de cuidado todos os dias","obrigatoria":false,"ilustracoes_permitidas":[],"ilustracao_padrao":null,"dados":{"titulo":"Um minuto de cuidado todos os dias","checklist":["Pesei-me e anotei o resultado","Observei respiração, inchaço e como dormi","Tomei os remédios conforme a receita","Segui a orientação de alimentação e líquidos","Fiz a atividade combinada, se estou estável","Sei quando e por qual contato pedir ajuda"],"diario":{"titulo":"Diário de 7 dias","colunas":["Data","Peso (kg)","Falta de ar/inchaço","Observações"],"linhas":7}}},{"id":"meu_plano_individual","titulo":"Meu plano individual","obrigatoria":true,"ilustracoes_permitidas":[],"ilustracao_padrao":null,"dados":{"titulo":"Meu plano individual","subtitulo":"Para a equipe preencher com o paciente.","campos":[{"rotulo":"Minha causa de IC","campo_plano":"causa"},{"rotulo":"Meu peso de referência, sem excesso de líquido (kg)","campo_plano":"peso_referencia_kg"},{"rotulo":"Meu limite de alerta para ganho de peso","campo_plano":"limite_alerta_peso"},{"rotulo":"Minha orientação de líquidos","campo_plano":"limite_liquidos_ml"},{"rotulo":"Minha orientação de sal e alimentação","campo_plano":"sal"},{"rotulo":"Minha atividade física combinada","campo_plano":"atividade"},{"rotulo":"Meus medicamentos, doses e horários","campo_plano":"medicamentos"},{"rotulo":"Minha próxima vacina","campo_plano":"vacinas"},{"rotulo":"Meu próximo retorno","campo_plano":"retorno"},{"rotulo":"Contato da equipe e horário de atendimento","campo_plano":"contato_equipe"}],"rodape":"A receita permanece como referência para os medicamentos. Nada é preenchido por conta própria."}},{"id":"informacao_acompanhamento","titulo":"Informação e acompanhamento","obrigatoria":true,"ilustracoes_permitidas":["ic_qr_instagram"],"ilustracao_padrao":"ic_qr_instagram","dados":{"titulo":"Informação e acompanhamento","faixa":"Cuidar do coração acontece todos os dias.","legenda_qr":"Acompanhe mais orientações de saúde.","instagram":"@drajuliana.santiago · instagram.com/drajuliana.santiago","assinatura":["Instituto Juliana Santiago · Dra. Juliana Santiago","Dra. Juliana Marialva Santiago · CRM-SP 272.043 · CRM-AM 10.664 · RQE 6.211"],"site":"www.medjulianasantiago.com.br","especialidades":"Cardiologia · Clínica Médica · Medicina do Esporte","atualizado":"Conteúdo atualizado em novembro de 2026.","referencias":"Referências: SBC, Diretriz Brasileira de Insuficiência Cardíaca 2026 (doi.org/10.36660/abc.20260830); ESC/HFA, Heart Failure Matters (heartfailurematters.org), incluindo ganho rápido de peso e medicamentos; AHA, Lifestyle Changes for Heart Failure; SBIm, Calendários de vacinação 2026/2027; Ministério da Saúde, Calendário de vacinação e SAMU 192."}}]}$seed$::jsonb
  from public.clinics c
 where c.id in ('bb9c8385-e259-4a5d-b853-47ea9baab2c5', '0772a4aa-bf03-482b-8512-ea6557f06a04')
on conflict (clinic_id, model_key, version) do nothing;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261217150000', '20261217150000_c3183_guia_ic.sql', 'C3183: guia educativo de IC (Coração em Equilíbrio) gerado pela VertexAI: biblioteca por clínica, documentos versionados com aprovação, trilha de geração e RPCs com acesso clínico.', 'C3183')
on conflict do nothing;
