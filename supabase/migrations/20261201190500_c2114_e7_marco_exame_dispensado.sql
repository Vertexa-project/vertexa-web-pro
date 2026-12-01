-- Cartão 2114 · Entrega 7, rodada 2: marco de exames com pedido todo dispensado (0 de 0) volta a poder gerar pedido.
create or replace function public.care_milestone_exam_order(p_id uuid, p_items text[] default null, p_order uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_m public.care_milestones; v_sst text; v_order uuid; v_items text[]; v_pending int;
begin
  if private.current_profile_id() is null then raise exception 'care_milestone_exam_order: not authenticated' using errcode = '42501'; end if;
  select * into v_m from public.care_milestones where id = p_id;
  if v_m.id is null then raise exception 'care_milestone_exam_order: not found' using errcode = 'P0002'; end if;
  if not private.can_prescribe_for_patient(v_m.patient_id) then raise exception 'forbidden: clinical access required' using errcode = '42501'; end if;
  select status into v_sst from public.care_schedules where id = v_m.schedule_id;
  if v_m.kind <> 'exams' or v_m.status <> 'planned' or v_sst <> 'active' then raise exception 'care_milestone_exam_order: milestone not editable' using errcode = '22023'; end if;
  -- Pedido ligado ainda tem exame (pendente ou recebido): devolve o mesmo. Se todos foram dispensados (0 de 0), solta e gera outro.
  if v_m.exam_order_id is not null then
    if exists (select 1 from public.exam_order_items where order_id = v_m.exam_order_id and status <> 'dismissed') then return v_m.exam_order_id; end if;
    update public.care_milestones set exam_order_id = null, updated_at = now() where id = p_id;
  end if;
  if p_order is not null then
    select id into v_order from public.exam_orders where id = p_order and patient_id = v_m.patient_id;
    if v_order is null then raise exception 'care_milestone_exam_order: order not found for patient' using errcode = '22023'; end if;
    if exists (select 1 from public.care_milestones x where x.exam_order_id = v_order and x.id <> p_id and x.status <> 'cancelled') then
      raise exception 'care_milestone_exam_order: order already linked' using errcode = '22023';
    end if;
  else
    v_items := coalesce(p_items, v_m.exam_names);
    if coalesce(array_length(v_items, 1), 0) = 0 then raise exception 'care_milestone_exam_order: items required' using errcode = '22023'; end if;
    v_order := public.create_exam_order(v_m.patient_id, left(v_m.title, 80), v_m.due_on, v_items);
  end if;
  update public.care_milestones set exam_order_id = v_order, updated_at = now() where id = p_id;
  select count(*) into v_pending from public.exam_order_items where order_id = v_order and status = 'pending';
  if v_pending = 0 then
    update public.care_milestones set status = 'done', done_at = now(), auto_done = true, updated_at = now() where id = p_id;
  end if;
  return v_order;
end $$;

