-- Quadro #3428 · D269 — o retorno do relatório é o mesmo do fechamento da consulta.
-- Antes: o marco "Consulta de retorno" do relatório era hoje + semanas×7 (28 dias para um fechamento de 30) e criava um SEGUNDO marco.
-- Agora, se o atendimento do relatório tem marco planejado do fechamento, a primeira "Consulta de retorno" usa esse marco e a data dele
-- e só ganha o aviso do paciente. Sem fechamento, nada muda. Aplicar ANTES de publicar o front desta correção.
-- Reversão: rodar de novo o "create or replace function public.return_report_issue" de 20261209180000_c2660_e5_relatorio_retorno.sql
--   e: delete from public.schema_migration_log where version = '20261222184100';

create or replace function public.return_report_issue(p_id uuid, p_document_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.return_reports; d public.patient_documents; v_today date := private.brt_date(now()); v_sched uuid; v_pos int;
        v_delivery uuid; v_m jsonb; v_i int := 0; v_due date; v_title text; v_ms_id uuid; v_ids uuid[] := '{}'; v_clinic uuid;
        v_close public.care_milestones; v_close_used boolean := false;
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
                'Olá, {nome}! Combinado no seu relatório de retorno: {exame} {quando}, em {data}. Se precisar remarcar, fale com a sua equipe pelo app.',
                private.current_profile_id(), private.current_profile_id(), v_close.id)
        on conflict (care_milestone_id) where care_milestone_id is not null do nothing;
        v_ids := v_ids || v_close.id;
        continue;
      end if;
      v_pos := v_pos + 1;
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

insert into public.schema_migration_log (version, filename, description, session)
select '20261222184100', '20261222184100_c3428_d269_retorno_fechamento.sql', 'Quadro #3428 D269: relatório de retorno reaproveita o marco de retorno do fechamento.', 'C3428'
 where not exists (select 1 from public.schema_migration_log where version = '20261222184100');
