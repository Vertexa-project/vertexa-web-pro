-- =====================================================================================
-- Quadro #3428 · E8 C15 — Plano de consulta e retorno: o relatório de retorno vira o plano, com versões aprovadas.
-- NÃO APLICADA. Aplicar ANTES de publicar o front desta entrega. O front antigo continua funcionando com ela.
--
-- Muda:
--   return_reports: + version (versões aprovadas por paciente; as já emitidas são numeradas pela data) e approved_by_name.
--   Marcos aceitam uma data escolhida ("on"), além de "daqui a X semanas".
--   return_report_get devolve também o conteúdo e os marcos da última versão aprovada (o plano seguinte parte deles).
--   return_report_check (nova): o banco confere o conteúdo salvo antes de o PDF subir.
--   return_report_issue: confere hipótese oculta, numera a versão, guarda quem aprovou, cancela os marcos futuros ainda
--     planejados das versões anteriores (o aviso fecha pelo gatilho existente; o marco do fechamento da consulta fica) e
--     não cria outra versão igual à aprovada no mesmo dia.
--   Nada é enviado por e-mail ou mensagem além do que send_document_to_patient já faz conforme as opções da clínica.
-- Dados antigos: nenhum conteúdo é alterado; relatórios emitidos continuam abrindo pelo PDF em Documentos.
--
-- Reversão: rodar de novo "return_report_get" e "private.return_report_clean_milestones" de
--   20261209180000_c2660_e5_relatorio_retorno.sql e "return_report_issue" de 20261222184100_c3428_d269_retorno_fechamento.sql; depois
--   drop function public.return_report_check(uuid), private.care_plan_same_as_issued(public.return_reports),
--     private.care_plan_hidden_hit(uuid, jsonb), private.care_plan_norm(text);
--   drop index public.return_reports_version_uq; alter table public.return_reports drop column version, drop column approved_by_name;
--   delete from public.schema_migration_log where version = '20261224180000';
-- =====================================================================================

alter table public.return_reports
  add column if not exists version int,
  add column if not exists approved_by_name text;

update public.return_reports r set version = n.v, approved_by_name = coalesce(r.approved_by_name, (select p.full_name from public.profiles p where p.id = r.issued_by_profile_id))
  from (select id, row_number() over (partition by patient_id order by issued_at, created_at) as v from public.return_reports where status = 'issued') n
 where r.id = n.id and r.version is null;
create unique index if not exists return_reports_version_uq on public.return_reports (patient_id, version) where status = 'issued';

-- ───────────────────────── Hipótese oculta (mesma regra de src/lib/domain/carePlan/rules.ts)
create or replace function private.care_plan_norm(p_text text)
returns text language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(translate(lower(coalesce(p_text, '')), 'áàâãäåéèêëíìîïóòôõöúùûüçñ', 'aaaaaaeeeeiiiiooooouuuucn'), '[^a-z0-9]+', ' ', 'g'))
$$;
revoke all on function private.care_plan_norm(text) from public, anon, authenticated;

-- true quando algum texto do conteúdo cita uma hipótese não marcada como visível ao paciente
create or replace function private.care_plan_hidden_hit(p_patient uuid, p_content jsonb)
returns boolean language sql stable security definer set search_path = '' as $$
  with marked as (
    -- a marca mais nova de cada texto vale
    select distinct on (private.care_plan_norm(i.text)) i.text, i.patient_visible
      from public.clinical_encounter_items i
      join public.clinical_encounters e on e.id = i.encounter_id
     where e.patient_id = p_patient and i.kind = 'hipotese'
     order by private.care_plan_norm(i.text), i.created_at desc
  ), hidden as (
    select text from marked where not patient_visible
    union all
    select case when jsonb_typeof(f.value) = 'string' then f.value #>> '{}' else f.value ->> 'value' end
      from public.clinical_encounters e
      cross join lateral jsonb_each(case when jsonb_typeof(e.final_fields) = 'object' then e.final_fields else '{}'::jsonb end) f
     where e.patient_id = p_patient and f.key ~* 'hipotes|^avaliacao\.|\.impressao_clinica$'
  ), phrases as (
    select distinct regexp_replace(private.care_plan_norm(part), '^hipotese (diagnostica )?', '') as p
      from hidden h cross join lateral regexp_split_to_table(coalesce(h.text, ''), E'[\\n;]|\\.\\s') part
  )
  select exists (
    select 1
      from jsonb_path_query(coalesce(p_content, '{}'::jsonb), 'strict $.**') v
      join phrases on length(phrases.p) >= 3
     where jsonb_typeof(v) = 'string' and position(' ' || phrases.p || ' ' in ' ' || private.care_plan_norm(v #>> '{}') || ' ') > 0
  )
$$;
revoke all on function private.care_plan_hidden_hit(uuid, jsonb) from public, anon, authenticated;

-- o mesmo plano (o que vai no PDF e os marcos) já aprovado hoje
create or replace function private.care_plan_same_as_issued(r public.return_reports)
returns boolean language sql stable security definer set search_path = '' as $$
  select r.content ? 'printed' and exists (
    select 1 from public.return_reports o
     where o.patient_id = r.patient_id and o.status = 'issued' and o.issued_on = private.brt_date(now())
       and o.version = (select max(version) from public.return_reports where patient_id = r.patient_id and status = 'issued')
       and o.content -> 'printed' = r.content -> 'printed' and o.milestones = r.milestones)
$$;
revoke all on function private.care_plan_same_as_issued(public.return_reports) from public, anon, authenticated;

-- ───────────────────────── Marcos com data escolhida
create or replace function private.return_report_clean_milestones(p_ms jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare v jsonb; out jsonb := '[]'::jsonb; w int; k text; d date;
begin
  if p_ms is null or jsonb_typeof(p_ms) <> 'array' then raise exception 'return_report: milestones must be an array' using errcode = '22023'; end if;
  if jsonb_array_length(p_ms) > 8 then raise exception 'return_report: at most 8 milestones' using errcode = '22023'; end if;
  for v in select value from jsonb_array_elements(p_ms) loop
    k := coalesce(v->>'kind', '');
    if k not in ('contact','consult','exams','assessment') then raise exception 'return_report: invalid milestone kind' using errcode = '22023'; end if;
    begin w := (v->>'weeks')::int; exception when others then raise exception 'return_report: invalid weeks' using errcode = '22023'; end;
    if w is null or w not between 1 and 52 then raise exception 'return_report: weeks must be 1..52' using errcode = '22023'; end if;
    d := null;
    if v ? 'on' then
      begin d := (v->>'on')::date; exception when others then raise exception 'return_report: invalid milestone date' using errcode = '22023'; end;
    end if;
    out := out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('kind', k, 'weeks', w, 'on', to_char(d, 'YYYY-MM-DD'))));
  end loop;
  return out;
end $$;

create or replace function public.return_report_get(p_patient uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.return_reports; l public.return_reports; v_base jsonb;
begin
  if private.current_profile_id() is null then raise exception 'return_report_get: not authenticated' using errcode = '42501'; end if;
  if not private.can_prescribe_for_patient(p_patient) then raise exception 'forbidden: clinical access required' using errcode = '42501'; end if;
  select * into l from public.return_reports where patient_id = p_patient and status = 'issued' order by version desc nulls last, issued_at desc limit 1;
  select * into r from public.return_reports where patient_id = p_patient and status = 'draft';
  v_base := jsonb_build_object('last_issued_on', l.issued_on, 'last_content', l.content, 'last_milestones', l.milestones);
  if r.id is null then return v_base || jsonb_build_object('draft', null); end if;
  return v_base || jsonb_build_object('draft', jsonb_build_object('id', r.id, 'encounter_id', r.encounter_id, 'content', r.content,
                                     'milestones', r.milestones, 'updated_at', r.updated_at));
end $$;

-- ───────────────────────── Conferência antes de o PDF subir
create or replace function public.return_report_check(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.return_reports;
begin
  if private.current_profile_id() is null then raise exception 'return_report_check: not authenticated' using errcode = '42501'; end if;
  select * into r from public.return_reports where id = p_id for update;
  if r.id is null then raise exception 'return_report_check: report not found' using errcode = 'P0002'; end if;
  if not private.can_prescribe_for_patient(r.patient_id) then raise exception 'forbidden: clinical access required' using errcode = '42501'; end if;
  if r.status = 'issued' then return jsonb_build_object('already', true); end if;
  if private.care_plan_hidden_hit(r.patient_id, r.content) then raise exception 'return_report: hidden hypothesis in content' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(r.milestones) m where (m->>'on')::date < private.brt_date(now())) then
    raise exception 'return_report: past milestone' using errcode = '22023';
  end if;
  if private.care_plan_same_as_issued(r) then
    delete from public.return_reports where id = r.id;
    return jsonb_build_object('already', true);
  end if;
  return jsonb_build_object('already', false);
end $$;

-- ───────────────────────── Aprovar (parte da função de 20261222184100)
create or replace function public.return_report_issue(p_id uuid, p_document_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.return_reports; d public.patient_documents; v_today date := private.brt_date(now()); v_sched uuid; v_pos int;
        v_delivery uuid; v_m jsonb; v_i int := 0; v_due date; v_title text; v_ms_id uuid; v_ids uuid[] := '{}'; v_clinic uuid;
        v_close public.care_milestones; v_close_used boolean := false; v_version int; v_name text;
begin
  if private.current_profile_id() is null then raise exception 'return_report_issue: not authenticated' using errcode = '42501'; end if;
  select * into r from public.return_reports where id = p_id for update;
  if r.id is null then raise exception 'return_report_issue: report not found' using errcode = 'P0002'; end if;
  if not private.can_prescribe_for_patient(r.patient_id) then raise exception 'forbidden: clinical access required' using errcode = '42501'; end if;
  -- Repetir a emissão do mesmo relatório não duplica nada.
  if r.status = 'issued' then
    if r.document_id is distinct from p_document_id then raise exception 'return_report_issue: report already issued' using errcode = '22023'; end if;
    return jsonb_build_object('report_id', r.id, 'already', true, 'milestones', (select count(*) from public.care_milestones where report_id = r.id));
  end if;
  -- duas aprovações do mesmo paciente ao mesmo tempo entram em fila
  perform pg_advisory_xact_lock(hashtextextended(r.patient_id::text, 3428));
  if private.care_plan_hidden_hit(r.patient_id, r.content) then raise exception 'return_report: hidden hypothesis in content' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(r.milestones) m where (m->>'on')::date < v_today) then
    raise exception 'return_report: past milestone' using errcode = '22023';
  end if;
  if private.care_plan_same_as_issued(r) then
    delete from public.return_reports where id = r.id;
    return jsonb_build_object('report_id', r.id, 'already', true, 'milestones', 0);
  end if;
  select * into d from public.patient_documents where id = p_document_id;
  if d.id is null or d.patient_id <> r.patient_id or d.uploaded_by_role <> 'professional' then
    raise exception 'return_report_issue: invalid document' using errcode = '22023';
  end if;
  v_clinic := r.clinic_id;

  v_delivery := public.send_document_to_patient(d.id, 'relatorio', 'Plano de consulta e retorno · ' || to_char(v_today, 'DD/MM/YYYY'), true);

  -- as datas desta versão substituem as ainda futuras das anteriores (as vencidas ficam para a equipe); o gatilho fecha os avisos delas
  update public.care_milestones set status = 'cancelled', updated_at = now()
   where patient_id = r.patient_id and status = 'planned' and due_on >= v_today and report_id is not null and report_id <> r.id and encounter_id is null;

  -- retorno marcado no fechamento deste atendimento (clinical_finalize): é o mesmo retorno do relatório
  if r.encounter_id is not null then
    select * into v_close from public.care_milestones
     where encounter_id = r.encounter_id and patient_id = r.patient_id and status = 'planned' and due_on >= v_today
     for update;
  end if;

  if jsonb_array_length(r.milestones) > 0 then
    select id into v_sched from public.care_schedules where patient_id = r.patient_id and status <> 'discharged';
    if v_sched is null then
      insert into public.care_schedules (clinic_id, patient_id, start_date, created_by_profile_id)
      values (v_clinic, r.patient_id, v_today, private.current_profile_id()) returning id into v_sched;
    end if;
    select coalesce(max(position), 0) into v_pos from public.care_milestones where schedule_id = v_sched;
    for v_m in select value from jsonb_array_elements(r.milestones) loop
      v_i := v_i + 1;
      if v_m->>'kind' = 'consult' and v_close.id is not null and not v_close_used then
        v_close_used := true;
        -- já ligado a um relatório emitido antes: o aviso do paciente existe, não cria outro
        if v_close.report_id is not null then continue; end if;
        update public.care_milestones set report_id = r.id, report_idx = v_i where id = v_close.id;
        insert into public.patient_reminders (patient_id, clinic_id, kind, title, due_on, notify_patient, notify_days_before, pro_notify_days_before,
                                              message_template, created_by_profile_id, updated_by_profile_id, care_milestone_id)
        values (r.patient_id, v_clinic, 'return', v_close.title, v_close.due_on, true, 3, 3,
                'Olá, {nome}! Combinado no seu plano de retorno: {exame} {quando}, em {data}. Se precisar remarcar, fale com a sua equipe pelo app.',
                private.current_profile_id(), private.current_profile_id(), v_close.id)
        on conflict (care_milestone_id) where care_milestone_id is not null do nothing;
        v_ids := v_ids || v_close.id;
        continue;
      end if;
      v_pos := v_pos + 1;
      v_due := coalesce((v_m->>'on')::date, v_today + ((v_m->>'weeks')::int * 7));
      v_title := private.return_report_marco_title(v_m->>'kind');
      insert into public.care_milestones (schedule_id, clinic_id, patient_id, position, day_offset, title, kind, due_on, original_due_on, report_id, report_idx)
      values (v_sched, v_clinic, r.patient_id, v_pos, least(365, v_due - v_today), v_title, v_m->>'kind', v_due, v_due, r.id, v_i)
      returning id into v_ms_id;
      insert into public.patient_reminders (patient_id, clinic_id, kind, title, due_on, notify_patient, notify_days_before, pro_notify_days_before,
                                            message_template, created_by_profile_id, updated_by_profile_id, care_milestone_id)
      values (r.patient_id, v_clinic, 'return', v_title, v_due, true, 3, 3,
              'Olá, {nome}! Combinado no seu plano de retorno: {exame} {quando}, em {data}. Se precisar remarcar, fale com a sua equipe pelo app.',
              private.current_profile_id(), private.current_profile_id(), v_ms_id);
      v_ids := v_ids || v_ms_id;
    end loop;
  end if;

  select coalesce(max(version), 0) + 1 into v_version from public.return_reports where patient_id = r.patient_id and status = 'issued';
  select full_name into v_name from public.profiles where id = private.current_profile_id();
  update public.return_reports set status = 'issued', document_id = d.id, issued_on = v_today, issued_at = now(),
         issued_by_profile_id = private.current_profile_id(), version = v_version, approved_by_name = v_name, updated_at = now() where id = r.id;
  return jsonb_build_object('report_id', r.id, 'version', v_version, 'already', false, 'delivery_id', v_delivery, 'milestones', coalesce(array_length(v_ids, 1), 0));
end $$;

revoke all on function public.return_report_get(uuid), public.return_report_check(uuid), public.return_report_issue(uuid, uuid) from public, anon;
grant execute on function public.return_report_get(uuid), public.return_report_check(uuid), public.return_report_issue(uuid, uuid) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
select '20261224180000', '20261224180000_c3428_e8_plano_integrado.sql', 'Quadro #3428 C15: plano de consulta e retorno com versões aprovadas, conferência de hipótese oculta e marcos com data.', 'C3428'
 where not exists (select 1 from public.schema_migration_log where version = '20261224180000');
