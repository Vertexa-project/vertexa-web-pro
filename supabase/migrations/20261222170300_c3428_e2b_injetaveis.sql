-- Quadro #3428 · Entrega 2 · C04 — injetável com intervalo: ao confirmar a aplicação, as próximas previstas contam da data realizada.
-- Não mexe em dose, em aplicação já realizada, em aplicação com relato pendente nem em quem atende. Não recalcula em massa:
-- vale a partir da próxima confirmação. Sem nenhuma aplicação realizada, o item sai com missing_last_date (pendência visível).
-- As datas antigas ficam na auditoria (med_audit, ação following_recalculated).
-- Reversão: recriar med_confirm_application (20261204150000) e med_overview; drop function private.med_shift_following(uuid, date);
--   delete from public.schema_migration_log where version = '20261222170300';

create or replace function private.med_shift_following(p_app uuid, p_done_on date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.med_applications; s public.med_schedules; r record; v_ids uuid[]; v_old date[]; v_new date[] := '{}'; d date; k int := 0; i int; n int;
begin
  select * into a from public.med_applications where id = p_app;
  select * into s from public.med_schedules where id = a.schedule_id and status = 'active' for update;
  if s.id is null or s.interval_kind = 'once' or p_done_on = a.scheduled_on then return null; end if;
  -- confirmação atrasada de uma aplicação mais antiga que outra já feita não muda a agenda
  if exists (select 1 from public.med_applications x where x.item_id = a.item_id and x.id <> a.id and x.status = 'done' and x.done_on > p_done_on) then return null; end if;
  select coalesce(array_agg(x.id order by x.scheduled_on), '{}'), coalesce(array_agg(x.scheduled_on order by x.scheduled_on), '{}')
    into v_ids, v_old
    from public.med_applications x
   where x.schedule_id = s.id and x.status = 'planned' and x.scheduled_on > a.scheduled_on and x.report_status <> 'pending';
  n := cardinality(v_ids);
  while cardinality(v_new) < n and k < 4000 loop
    k := k + 1;
    d := case s.interval_kind when 'weekly' then p_done_on + 7 * s.interval_n * k when 'every_n_days' then p_done_on + s.interval_n * k
              else (p_done_on + make_interval(months => s.interval_n * k))::date end;
    -- data já ocupada por outra aplicação que não se move: pula
    if not exists (select 1 from public.med_applications x where x.item_id = a.item_id and x.scheduled_on = d and x.status in ('planned', 'done') and not (x.id = any (v_ids))) then
      v_new := v_new || d;
    end if;
  end loop;
  if n > 0 then
    -- duas passagens (data provisória e definitiva) para não esbarrar no índice único por item e dia
    for i in 1..n loop update public.med_applications set scheduled_on = date '1900-01-01' + i where id = v_ids[i]; end loop;
    for i in 1..n loop
      update public.med_applications set scheduled_on = v_new[i], updated_at = now() where id = v_ids[i];
      update public.med_reminders m set due_on = v_new[i] - coalesce(case when m.audience = 'patient' then s.patient_notice_days else s.pro_notice_days end, 0), updated_at = now()
       where m.application_id = v_ids[i] and m.status in ('scheduled', 'failed');
    end loop;
  end if;
  update public.med_schedules set anchor_on = p_done_on, generated_until = coalesce(v_new[n], p_done_on), updated_at = now() where id = s.id;
  return jsonb_build_object('done_on', p_done_on, 'scheduled_on', a.scheduled_on, 'moved', n, 'old_dates', to_jsonb(v_old), 'new_dates', to_jsonb(v_new));
end $$;
revoke all on function private.med_shift_following(uuid, date) from public, anon, authenticated;

create or replace function public.med_confirm_application(p_app uuid, p_done_on date, p_dose numeric, p_unit text, p_place text, p_performed_by text default null,
                                                          p_note text default null, p_stock jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.med_applications; it public.med_items; v_today date := private.brt_date(now()); v_unit text := private.med_clean(p_unit, 20); v_by text;
        v_mov uuid[] := '{}'; v_shift jsonb; v_item uuid; v_unit_id uuid; v_lot uuid; v_qty numeric; l public.stock_lots; r jsonb;
begin
  select * into a from public.med_applications where id = p_app for update;
  if a.id is null then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  select * into it from public.med_items where id = a.item_id;
  perform private.med_require(a.patient_id, array['medico','nutricionista']);
  if a.status <> 'planned' then raise exception 'NOT_PLANNED' using errcode = '22023'; end if;
  if it.status <> 'active' then raise exception 'ITEM_NOT_ACTIVE' using errcode = '22023'; end if;
  if p_done_on is null or p_done_on > v_today or p_done_on < v_today - 365 then raise exception 'INVALID_DATE' using errcode = '22023'; end if;
  if p_dose is null or p_dose <= 0 or p_dose > 100000 then raise exception 'DOSE_REQUIRED' using errcode = '22023'; end if;
  if v_unit is null then raise exception 'UNIT_REQUIRED' using errcode = '22023'; end if;
  if p_place is null or p_place not in ('clinic','home') then raise exception 'INVALID_PLACE' using errcode = '22023'; end if;
  v_by := coalesce(private.med_clean(p_performed_by, 120), private.med_my_name());
  if v_by is null then raise exception 'PERFORMER_REQUIRED' using errcode = '22023'; end if;

  if p_stock is not null and p_stock <> 'null'::jsonb then
    if p_place <> 'clinic' then raise exception 'STOCK_ONLY_CLINIC' using errcode = '22023'; end if;
    if not coalesce((p_stock ->> 'authorized')::boolean, false) then raise exception 'STOCK_NOT_AUTHORIZED' using errcode = '22023'; end if;
    v_item := nullif(p_stock ->> 'item_id', '')::uuid; v_unit_id := nullif(p_stock ->> 'unit_id', '')::uuid; v_lot := nullif(p_stock ->> 'lot_id', '')::uuid; v_qty := nullif(p_stock ->> 'qty', '')::numeric;
    if v_item is null or v_unit_id is null or v_lot is null or v_qty is null or v_qty <= 0 then raise exception 'STOCK_LOT_REQUIRED' using errcode = '22023'; end if;
    if not exists (select 1 from public.stock_items i where i.id = v_item and i.clinic_id = a.clinic_id and i.is_active) then raise exception 'INVALID_ITEM' using errcode = '22023'; end if;
    if not exists (select 1 from public.clinic_units u where u.id = v_unit_id and u.clinic_id = a.clinic_id and u.is_active) then raise exception 'INVALID_UNITS' using errcode = '22023'; end if;
    select * into l from public.stock_lots x where x.id = v_lot and x.item_id = v_item and x.unit_id = v_unit_id and x.clinic_id = a.clinic_id;
    if l.id is null then raise exception 'INVALID_LOT' using errcode = '22023'; end if;
    if l.expiry_date is not null and l.expiry_date < v_today then raise exception 'LOT_EXPIRED' using errcode = '22023'; end if;
    r := private.stock_exit(a.clinic_id, v_unit_id, v_item, 'appointment', v_qty,
           jsonb_build_object('patient_id', a.patient_id, 'occurred_on', p_done_on, 'lot_id', v_lot,
                              'reason', left('Aplicação de ' || it.name || ' na clínica (lote ' || l.lot_code || ')', 300)));
    v_mov := array(select jsonb_array_elements_text(r -> 'movement_ids')::uuid);
  end if;

  update public.med_applications set status = 'done', done_on = p_done_on, dose = round(p_dose, 3), unit = v_unit, place = p_place, performed_by_name = v_by,
         confirmed_by_profile_id = private.current_profile_id(), confirmed_at = now(), done_note = private.med_clean(p_note, 300),
         report_status = case when report_status = 'pending' then 'validated' else report_status end,
         report_resolved_by_profile_id = case when report_status = 'pending' then private.current_profile_id() else report_resolved_by_profile_id end,
         stock_item_id = v_item, stock_lot_code = l.lot_code, stock_lot_expiry = l.expiry_date, stock_qty = v_qty, stock_movement_ids = v_mov, updated_at = now()
   where id = a.id;
  perform private.med_cancel_reminders(a.id, 'Aplicação realizada');
  perform private.med_log(a.clinic_id, a.patient_id, a.item_id, a.id, 'confirmed',
    jsonb_build_object('scheduled_on', a.scheduled_on, 'done_on', p_done_on, 'dose', round(p_dose, 3), 'unit', v_unit, 'place', p_place, 'performed_by', v_by,
                       'validated_patient_report', a.report_status = 'pending'));
  if cardinality(v_mov) > 0 then
    perform private.med_log(a.clinic_id, a.patient_id, a.item_id, a.id, 'stock_out',
      jsonb_build_object('stock_item_id', v_item, 'lot', l.lot_code, 'lot_expiry', l.expiry_date, 'qty', v_qty, 'movement_ids', to_jsonb(v_mov), 'authorized', true));
  end if;
  -- as próximas previstas passam a contar da data REALIZADA (só este tratamento, só nesta confirmação)
  v_shift := private.med_shift_following(a.id, p_done_on);
  if v_shift is not null then
    perform private.med_log(a.clinic_id, a.patient_id, a.item_id, a.id, 'following_recalculated', v_shift);
  end if;
  -- mantém a agenda cheia (sem cron): gera as próximas quando restam poucas previstas
  if a.schedule_id is not null and (select count(*) from public.med_applications x where x.schedule_id = a.schedule_id and x.status = 'planned') < 12 then
    perform private.med_generate(a.schedule_id);
  end if;
  return jsonb_build_object('application_id', a.id, 'movement_ids', to_jsonb(v_mov));
end $$;

create or replace function public.med_overview(p_patient uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_today date := private.brt_date(now()); v_items jsonb; v_stmts jsonb; v_next jsonb; v_hist jsonb; v_tasks jsonb; v_audit jsonb; v_dels jsonb;
begin
  perform private.med_require_read(p_patient);
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'name', i.name, 'kind', i.kind, 'status', i.status, 'suspended_reason', i.suspended_reason,
      'missing_last_date', i.status = 'active'
        and exists (select 1 from public.med_schedules s where s.item_id = i.id and s.status = 'active' and s.interval_kind <> 'once')
        and not exists (select 1 from public.med_applications x where x.item_id = i.id and x.status = 'done' and x.done_on is not null), 'suspended_at', i.suspended_at,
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

insert into public.schema_migration_log (version, filename, description, session)
select '20261222170300', '20261222170300_c3428_e2b_injetaveis.sql', 'Quadro #3428 E2 C04: próximas aplicações contam da data realizada; pendência sem última data.', 'C3428'
 where not exists (select 1 from public.schema_migration_log where version = '20261222170300');
