-- =====================================================================================
-- Quadro #2660 · Entrega 5 — Relatório de retorno / plano para o paciente (molde: Plano Clínico Guiado) com cronograma
-- "daqui a X semanas" que vira lembrete da equipe e do paciente.  NÃO APLICADA: arquivo para revisão/aplicação posterior.
--
-- REAPROVEITADO (nada duplicado): care_schedules/care_milestones (E7 do #2114: a equipe vê no Hoje), patient_reminders (A2: o
-- paciente vê no app), patient_documents + send_document_to_patient (P6: o PDF vai ao app por patient_deliveries), helpers private.*.
--
-- NOVO:
--   return_reports               — rascunho e relatório emitido (conteúdo editável em jsonb + marcos "daqui a X semanas").
--                                  Leitura/escrita só por equipe com acesso clínico ao paciente (Recepção e Financeiro NÃO leem).
--   care_milestones.report_id/report_idx e patient_reminders.care_milestone_id — ligam o marco ao relatório e o aviso do paciente ao marco.
--   RPCs: return_report_get / return_report_save / return_report_discard / return_report_issue.
--   upsert_patient_reminder (create or replace, mesma assinatura): o lembrete manual não adota aviso ligado a marco.
--   Gatilho private.care_milestone_sync_reminder: marco feito/pulado/cancelado fecha o aviso do paciente; remarcar move a data do aviso.
--
-- Regras:
--   • Marco = tipo (contact|consult|exams|assessment) + semanas (1..52) a partir do dia da emissão. O nome do marco vem de um catálogo
--     fixo do servidor (sem texto livre): a Recepção só enxerga "nome do marco + data", nunca conteúdo clínico.
--   • Emitir (return_report_issue) é UMA transação: entrega o PDF ao paciente (send_document_to_patient, kind 'relatorio'), cria os marcos
--     no cronograma do paciente (cria um cronograma vazio se não houver; não gera D0/D15/…) e um aviso por marco no app do paciente.
--     Repetir a emissão do mesmo relatório não duplica nada.
--   • O paciente só recebe o que foi emitido: não lê return_reports (só o PDF entregue e os avisos criados na emissão).
--   • Avisos ligados a marco ficam fora dos índices "um retorno aberto" e "um exame com o mesmo nome" (podem coexistir vários).
--
-- Reversão (só objetos novos): drop trigger care_milestones_sync_reminder on public.care_milestones;
--   drop function public.return_report_get(uuid), public.return_report_save(uuid,uuid,jsonb,jsonb), public.return_report_discard(uuid),
--     public.return_report_issue(uuid,uuid), private.care_milestone_sync_reminder(), private.return_report_marco_title(text);
--   delete from public.patient_reminders where care_milestone_id is not null;
--   delete from public.care_milestones where report_id is not null;
--   alter table public.care_milestones drop column report_id, drop column report_idx;
--   reaplicar upsert_patient_reminder da migration 20261122100000; alter table public.patient_reminders drop column care_milestone_id;  (e recriar patient_reminders_one_open_return sem o filtro novo)
--   drop table public.return_reports;
-- =====================================================================================

-- ───────────────────────── 1) Relatório de retorno
create table if not exists public.return_reports (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  encounter_id uuid references public.clinical_encounters(id) on delete set null,
  status text not null default 'draft' check (status in ('draft','issued')),
  content jsonb not null default '{}'::jsonb,
  milestones jsonb not null default '[]'::jsonb,
  document_id uuid references public.patient_documents(id) on delete set null,
  issued_on date,
  issued_at timestamptz,
  issued_by_profile_id uuid references public.profiles(id) on delete set null,
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint return_reports_content_size check (octet_length(content::text) <= 120000),
  constraint return_reports_issued_has_date check (status <> 'issued' or (issued_on is not null and issued_at is not null))
);
create unique index if not exists return_reports_one_draft on public.return_reports (patient_id) where status = 'draft';
create index if not exists return_reports_patient_idx on public.return_reports (patient_id, created_at desc);
create unique index if not exists return_reports_document_uq on public.return_reports (document_id) where document_id is not null;

alter table public.return_reports enable row level security;
revoke all on public.return_reports from anon, authenticated;
grant select on public.return_reports to authenticated;
drop policy if exists return_reports_select on public.return_reports;
create policy return_reports_select on public.return_reports for select to authenticated
  using ( private.can_prescribe_for_patient(patient_id) );

-- ───────────────────────── 2) Ligações marco ↔ relatório ↔ aviso do paciente
alter table public.care_milestones
  add column if not exists report_id uuid references public.return_reports(id) on delete set null,
  add column if not exists report_idx int;
create unique index if not exists care_milestones_report_idx_uq on public.care_milestones (report_id, report_idx) where report_id is not null;

alter table public.patient_reminders
  add column if not exists care_milestone_id uuid references public.care_milestones(id) on delete cascade;
create unique index if not exists patient_reminders_milestone_uq on public.patient_reminders (care_milestone_id) where care_milestone_id is not null;
-- O aviso ligado a marco não disputa o "um retorno aberto por paciente".
create unique index if not exists patient_reminders_one_open_return_v2 on public.patient_reminders (patient_id)
  where kind = 'return' and done_at is null and care_milestone_id is null;
drop index if exists public.patient_reminders_one_open_return;

-- ───────────────────────── 3) Catálogo de nomes de marco (sem texto livre: a Recepção vê só isto)
create or replace function private.return_report_marco_title(p_kind text)
returns text language sql immutable set search_path = '' as $$
  select case p_kind when 'consult' then 'Consulta de retorno'
                     when 'exams' then 'Reavaliar exames'
                     when 'assessment' then 'Reavaliação de medidas'
                     else 'Conversa de acompanhamento' end
$$;
revoke all on function private.return_report_marco_title(text) from public, anon;
grant execute on function private.return_report_marco_title(text) to authenticated;

-- ───────────────────────── 4) Rascunho: ler, salvar, descartar (acesso clínico)
create or replace function public.return_report_get(p_patient uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.return_reports; v_last date;
begin
  if private.current_profile_id() is null then raise exception 'return_report_get: not authenticated' using errcode = '42501'; end if;
  if not private.can_prescribe_for_patient(p_patient) then raise exception 'forbidden: clinical access required' using errcode = '42501'; end if;
  select max(issued_on) into v_last from public.return_reports where patient_id = p_patient and status = 'issued';
  select * into r from public.return_reports where patient_id = p_patient and status = 'draft';
  -- last_issued_on = início do "período" do próximo relatório; draft = null quando ainda não há rascunho.
  if r.id is null then return jsonb_build_object('draft', null, 'last_issued_on', v_last); end if;
  return jsonb_build_object('last_issued_on', v_last, 'draft', jsonb_build_object('id', r.id, 'encounter_id', r.encounter_id, 'content', r.content,
                            'milestones', r.milestones, 'updated_at', r.updated_at));
end $$;

-- Valida e normaliza a lista de marcos: [{ "kind": "consult", "weeks": 4 }, …], no máximo 8, semanas 1..52.
create or replace function private.return_report_clean_milestones(p_ms jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare v jsonb; out jsonb := '[]'::jsonb; w int; k text;
begin
  if p_ms is null or jsonb_typeof(p_ms) <> 'array' then raise exception 'return_report: milestones must be an array' using errcode = '22023'; end if;
  if jsonb_array_length(p_ms) > 8 then raise exception 'return_report: at most 8 milestones' using errcode = '22023'; end if;
  for v in select value from jsonb_array_elements(p_ms) loop
    k := coalesce(v->>'kind', '');
    if k not in ('contact','consult','exams','assessment') then raise exception 'return_report: invalid milestone kind' using errcode = '22023'; end if;
    begin w := (v->>'weeks')::int; exception when others then raise exception 'return_report: invalid weeks' using errcode = '22023'; end;
    if w is null or w not between 1 and 52 then raise exception 'return_report: weeks must be 1..52' using errcode = '22023'; end if;
    out := out || jsonb_build_array(jsonb_build_object('kind', k, 'weeks', w));
  end loop;
  return out;
end $$;
revoke all on function private.return_report_clean_milestones(jsonb) from public, anon;
grant execute on function private.return_report_clean_milestones(jsonb) to authenticated;

create or replace function public.return_report_save(p_patient uuid, p_encounter uuid, p_content jsonb, p_milestones jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_ms jsonb;
begin
  if private.current_profile_id() is null then raise exception 'return_report_save: not authenticated' using errcode = '42501'; end if;
  if not private.can_prescribe_for_patient(p_patient) then raise exception 'forbidden: clinical access required' using errcode = '42501'; end if;
  if p_content is null or jsonb_typeof(p_content) <> 'object' then raise exception 'return_report_save: content must be an object' using errcode = '22023'; end if;
  if octet_length(p_content::text) > 120000 then raise exception 'return_report_save: content too large' using errcode = '22023'; end if;
  if p_encounter is not null and not exists (select 1 from public.clinical_encounters e where e.id = p_encounter and e.patient_id = p_patient) then
    raise exception 'return_report_save: encounter does not belong to the patient' using errcode = '22023';
  end if;
  v_ms := private.return_report_clean_milestones(p_milestones);
  select id into v_id from public.return_reports where patient_id = p_patient and status = 'draft' for update;
  if v_id is null then
    insert into public.return_reports (clinic_id, patient_id, encounter_id, content, milestones, created_by_profile_id)
    values (private.patient_clinic(p_patient), p_patient, p_encounter, p_content, v_ms, private.current_profile_id())
    returning id into v_id;
  else
    update public.return_reports set content = p_content, milestones = v_ms, encounter_id = coalesce(p_encounter, encounter_id), updated_at = now()
     where id = v_id;
  end if;
  return v_id;
end $$;

create or replace function public.return_report_discard(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_patient uuid;
begin
  select patient_id into v_patient from public.return_reports where id = p_id and status = 'draft';
  if v_patient is null then return; end if;
  if not private.can_prescribe_for_patient(v_patient) then raise exception 'forbidden: clinical access required' using errcode = '42501'; end if;
  delete from public.return_reports where id = p_id and status = 'draft';
end $$;

-- ───────────────────────── 5) Emitir: entrega o PDF, cria marcos e avisos, tudo na mesma transação
create or replace function public.return_report_issue(p_id uuid, p_document_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.return_reports; d public.patient_documents; v_today date := private.brt_date(now()); v_sched uuid; v_pos int;
        v_delivery uuid; v_m jsonb; v_i int := 0; v_due date; v_title text; v_ms_id uuid; v_ids uuid[] := '{}'; v_clinic uuid;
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
  select * into d from public.patient_documents where id = p_document_id;
  if d.id is null or d.patient_id <> r.patient_id or d.uploaded_by_role <> 'professional' then
    raise exception 'return_report_issue: invalid document' using errcode = '22023';
  end if;
  v_clinic := r.clinic_id;

  v_delivery := public.send_document_to_patient(d.id, 'relatorio', 'Relatório de retorno · ' || to_char(v_today, 'DD/MM/YYYY'), true);

  if jsonb_array_length(r.milestones) > 0 then
    select id into v_sched from public.care_schedules where patient_id = r.patient_id and status <> 'discharged';
    if v_sched is null then
      insert into public.care_schedules (clinic_id, patient_id, start_date, created_by_profile_id)
      values (v_clinic, r.patient_id, v_today, private.current_profile_id()) returning id into v_sched;
    end if;
    select coalesce(max(position), 0) into v_pos from public.care_milestones where schedule_id = v_sched;
    for v_m in select value from jsonb_array_elements(r.milestones) loop
      v_i := v_i + 1; v_pos := v_pos + 1;
      v_due := v_today + ((v_m->>'weeks')::int * 7);
      v_title := private.return_report_marco_title(v_m->>'kind');
      insert into public.care_milestones (schedule_id, clinic_id, patient_id, position, day_offset, title, kind, due_on, original_due_on, report_id, report_idx)
      values (v_sched, v_clinic, r.patient_id, v_pos, (v_m->>'weeks')::int * 7, v_title, v_m->>'kind', v_due, v_due, r.id, v_i)
      returning id into v_ms_id;
      insert into public.patient_reminders (patient_id, clinic_id, kind, title, due_on, notify_patient, notify_days_before, pro_notify_days_before,
                                            message_template, created_by_profile_id, updated_by_profile_id, care_milestone_id)
      values (r.patient_id, v_clinic, 'return', v_title, v_due, true, 3, 3,
              'Olá, {nome}! Combinado no seu relatório de retorno: {exame} {quando}, em {data}. Se precisar remarcar, fale com a sua equipe pelo app.',
              private.current_profile_id(), private.current_profile_id(), v_ms_id);
      v_ids := v_ids || v_ms_id;
    end loop;
  end if;

  update public.return_reports set status = 'issued', document_id = d.id, issued_on = v_today, issued_at = now(),
         issued_by_profile_id = private.current_profile_id(), updated_at = now() where id = r.id;
  return jsonb_build_object('report_id', r.id, 'already', false, 'delivery_id', v_delivery, 'milestones', coalesce(array_length(v_ids, 1), 0));
end $$;

-- ───────────────────────── 6) Marco ↔ aviso do paciente: feito/pulado/cancelado fecha o aviso; reabrir reabre; remarcar move a data
create or replace function private.care_milestone_sync_reminder()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status or new.due_on is distinct from old.due_on then
    update public.patient_reminders
       set done_at = case when new.status = 'planned' then null else coalesce(done_at, now()) end,
           due_on = new.due_on, updated_at = now()
     where care_milestone_id = new.id;
  end if;
  return null;
end $$;
revoke all on function private.care_milestone_sync_reminder() from public, anon, authenticated;
drop trigger if exists care_milestones_sync_reminder on public.care_milestones;
create trigger care_milestones_sync_reminder after update of status, due_on on public.care_milestones
  for each row execute function private.care_milestone_sync_reminder();

-- ───────────────────────── 7) O lembrete manual de retorno/exame (A2) não pode "adotar" um aviso ligado a marco
-- (mesma função da P6; só ganha o filtro care_milestone_id is null nas duas buscas por "o lembrete aberto").
create or replace function public.upsert_patient_reminder(
  p_patient_id uuid, p_kind text, p_title text, p_due_on date,
  p_notify_days int default 7, p_pro_notify_days int default 7, p_message text default null,
  p_notify_patient boolean default true, p_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_title text := nullif(btrim(coalesce(p_title,'')), ''); v_msg text := nullif(btrim(coalesce(p_message,'')), '');
        v_today date := private.brt_date(now()); v_old date;
begin
  if private.current_profile_id() is null then raise exception 'upsert_patient_reminder: not authenticated' using errcode = '42501'; end if;
  if not private.can_prescribe_for_patient(p_patient_id) then raise exception 'forbidden: clinical access required' using errcode = '42501'; end if;
  if p_kind not in ('exam','return') then raise exception 'upsert_patient_reminder: invalid kind' using errcode = '22023'; end if;
  if p_due_on is null or p_due_on < v_today - 365 or p_due_on > v_today + 3650 then
    raise exception 'upsert_patient_reminder: invalid date' using errcode = '22023';
  end if;
  if p_kind = 'exam' and v_title is null then raise exception 'upsert_patient_reminder: exam name required' using errcode = '22023'; end if;
  if p_kind = 'return' then v_title := null; end if;
  if p_notify_days not between 0 and 90 or p_pro_notify_days not between 0 and 90 then
    raise exception 'upsert_patient_reminder: invalid notice window' using errcode = '22023';
  end if;
  if p_id is not null then
    select id, due_on into v_id, v_old from public.patient_reminders where id = p_id and patient_id = p_patient_id;
    if v_id is null then raise exception 'upsert_patient_reminder: reminder not found' using errcode = 'P0002'; end if;
  elsif p_kind = 'return' then
    select id, due_on into v_id, v_old from public.patient_reminders where patient_id = p_patient_id and kind = 'return' and done_at is null and care_milestone_id is null;
  else
    select id, due_on into v_id, v_old from public.patient_reminders
     where patient_id = p_patient_id and kind = 'exam' and done_at is null and care_milestone_id is null and lower(btrim(title)) = lower(v_title);
  end if;
  if v_id is null then
    insert into public.patient_reminders (patient_id, clinic_id, kind, title, due_on, notify_patient, notify_days_before,
           pro_notify_days_before, message_template, created_by_profile_id, updated_by_profile_id)
    values (p_patient_id, private.patient_clinic(p_patient_id), p_kind, v_title, p_due_on, p_notify_patient, p_notify_days,
            p_pro_notify_days, v_msg, private.current_profile_id(), private.current_profile_id())
    returning id into v_id;
  else
    update public.patient_reminders set kind = p_kind, title = v_title, due_on = p_due_on, notify_patient = p_notify_patient,
           notify_days_before = p_notify_days, pro_notify_days_before = p_pro_notify_days, message_template = v_msg,
           done_at = case when v_old is distinct from p_due_on then null else done_at end,
           updated_by_profile_id = private.current_profile_id(), updated_at = now()
     where id = v_id;
  end if;
  return v_id;
end $$;

revoke all on function public.return_report_get(uuid), public.return_report_save(uuid, uuid, jsonb, jsonb),
  public.return_report_discard(uuid), public.return_report_issue(uuid, uuid) from public, anon;
grant execute on function public.return_report_get(uuid), public.return_report_save(uuid, uuid, jsonb, jsonb),
  public.return_report_discard(uuid), public.return_report_issue(uuid, uuid) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
select '20261209180000', '20261209180000_c2660_e5_relatorio_retorno.sql',
       'Quadro #2660 E5: relatório de retorno (rascunho/emitido), marcos "daqui a X semanas" no cronograma da equipe e aviso ao paciente por marco, entrega do PDF ao app na mesma transação.',
       'C2660-E5'
 where not exists (select 1 from public.schema_migration_log l where l.version = '20261209180000');
