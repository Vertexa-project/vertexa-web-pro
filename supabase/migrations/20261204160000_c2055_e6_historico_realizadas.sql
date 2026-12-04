-- Quadro #2055 · D155: o histórico das aplicações sempre traz as realizadas primeiro (antes eram cortadas pelo limite de 60 quando havia muitas reagendadas/canceladas).
create or replace function public.med_overview(p_patient uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_today date := private.brt_date(now()); v_items jsonb; v_stmts jsonb; v_next jsonb; v_hist jsonb; v_tasks jsonb; v_audit jsonb; v_dels jsonb;
begin
  perform private.med_require_read(p_patient);
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'name', i.name, 'kind', i.kind, 'status', i.status, 'suspended_reason', i.suspended_reason, 'suspended_at', i.suspended_at,
      'suspended_by', (select full_name from public.profiles where id = i.suspended_by_profile_id),
      'current', (select private.med_version_json(v) from public.med_prescription_versions v where v.id = i.current_version_id),
      'versions', coalesce((select jsonb_agg(private.med_version_json(v) order by v.version desc) from public.med_prescription_versions v where v.item_id = i.id), '[]'::jsonb),
      'schedule', (select jsonb_build_object('id', s.id, 'interval_kind', s.interval_kind, 'interval_n', s.interval_n, 'anchor_on', s.anchor_on, 'place', s.place,
                     'patient_notice_days', s.patient_notice_days, 'pro_notice_days', s.pro_notice_days) from public.med_schedules s where s.item_id = i.id and s.status = 'active')
    ) order by (i.status = 'active') desc, i.name), '[]'::jsonb) into v_items
    from public.med_items i where i.patient_id = p_patient;
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'kind', s.kind, 'dose', s.dose, 'unit', s.unit, 'route', s.route, 'frequency', s.frequency,
      'valid_from', s.valid_from, 'valid_to', s.valid_to, 'source', s.source, 'note', s.note, 'created_at', s.created_at, 'item_id', i.id, 'item_status', i.status,
      'reported_by', (select full_name from public.profiles where id = s.reported_by_profile_id)) order by s.created_at), '[]'::jsonb) into v_stmts
    from public.med_statements s left join public.med_items i on i.patient_id = s.patient_id and i.kind = s.kind and i.name_key = s.name_key
   where s.patient_id = p_patient and s.status = 'pending';
  with apps as (
    select a.scheduled_on, a.created_at, a.status, a.done_on,
           jsonb_build_object('id', a.id, 'item_id', a.item_id, 'item_name', i.name, 'scheduled_on', a.scheduled_on, 'place', a.place,
             'status', a.status, 'state', case when a.status = 'planned' and a.scheduled_on < v_today then 'late' else a.status end,
             'days_late', case when a.status = 'planned' and a.scheduled_on < v_today then v_today - a.scheduled_on else 0 end,
             'done_on', a.done_on, 'dose', a.dose, 'unit', a.unit, 'performed_by', a.performed_by_name, 'note', a.done_note, 'cancel_reason', a.cancel_reason,
             'moved_to', (select jsonb_build_object('id', n.id, 'scheduled_on', n.scheduled_on) from public.med_applications n where n.id = a.rescheduled_to_id),
             'report', case when a.report_status = 'none' then null else jsonb_build_object('status', a.report_status, 'on', a.report_on, 'at', a.report_at, 'note', a.report_note) end,
             'exams', ex.exams, 'pending_exams', ex.pending,
             'stock', case when a.stock_item_id is null then null else jsonb_build_object('lot', a.stock_lot_code, 'expiry', a.stock_lot_expiry, 'qty', a.stock_qty) end,
             'reminder_patient', (select jsonb_build_object('status', r.status, 'due_on', r.due_on, 'error', r.last_error, 'attempts', r.attempts) from public.med_reminders r where r.application_id = a.id and r.audience = 'patient'),
             'reminder_pro', (select jsonb_build_object('status', r.status, 'due_on', r.due_on) from public.med_reminders r where r.application_id = a.id and r.audience = 'professional')) as j
      from public.med_applications a join public.med_items i on i.id = a.item_id
      cross join lateral (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'status', x.status) order by x.name), '[]'::jsonb) as exams,
                                 count(*) filter (where x.status = 'pending')::int as pending
                            from public.med_application_exams e join public.exam_order_items x on x.id = e.exam_item_id where e.application_id = a.id) ex
     where a.patient_id = p_patient)
  select
    coalesce((select jsonb_agg(x.j order by x.scheduled_on) from (select * from apps where status = 'planned' order by scheduled_on limit 40) x), '[]'::jsonb),
    coalesce((select jsonb_agg(x.j order by (x.status = 'done') desc, coalesce(x.done_on, x.scheduled_on) desc, x.created_at desc) from (select * from apps where status <> 'planned' order by (status = 'done') desc, coalesce(done_on, scheduled_on) desc, created_at desc limit 60) x), '[]'::jsonb)
    into v_next, v_hist;
  select coalesce(jsonb_agg(jsonb_build_object('reminder_id', t.reminder_id, 'application_id', t.application_id, 'item_name', t.item_name, 'scheduled_on', t.scheduled_on, 'due_on', t.due_on, 'pending_exams', t.pending_exams)), '[]'::jsonb)
    into v_tasks from public.med_review_tasks(300) t where t.patient_id = p_patient;
  select coalesce(jsonb_agg(jsonb_build_object('at', z.created_at, 'action', z.action, 'actor', z.actor_name, 'detail', z.detail) order by z.created_at desc), '[]'::jsonb) into v_audit
    from (select * from public.med_audit where patient_id = p_patient order by created_at desc limit 60) z;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'item_id', x.item_id, 'delivered_on', x.delivered_on, 'quantity', x.quantity, 'note', x.note,
           'stock', x.stock_item_id is not null, 'by', (select full_name from public.profiles where id = x.created_by_profile_id), 'at', x.created_at)
           order by x.delivered_on desc, x.created_at desc), '[]'::jsonb) into v_dels
    from (select * from public.med_deliveries where patient_id = p_patient order by delivered_on desc, created_at desc limit 200) x;
  return jsonb_build_object('today', v_today, 'items', v_items, 'statements', v_stmts, 'next', v_next, 'history', v_hist, 'tasks', v_tasks, 'audit', v_audit, 'deliveries', v_dels,
    'patient_reminder_enabled', coalesce((select s.patient_reminder_enabled from public.clinic_med_settings s where s.clinic_id = private.patient_clinic(p_patient)), false),
    'can_prescribe_medication', coalesce(private.can_write_discipline(p_patient, array['medico']), false),
    'can_prescribe_supplement', coalesce(private.can_write_discipline(p_patient, array['nutricionista']), false),
    'can_apply', coalesce(private.can_write_discipline(p_patient, array['medico','nutricionista']), false));
end $$;
