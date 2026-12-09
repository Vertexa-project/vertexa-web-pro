-- Quadro #2660 E5, rodada curta da D169: na fila 'Retornos a marcar' do Hoje, o aviso de um marco do relatório de retorno
-- mostra o nome do marco ('Consulta de retorno', 'Reavaliar exames') e leva o id do marco para 'Marcar feito'; no dia do marco
-- ele sai daqui, porque já aparece em 'Cronograma' (sem linha repetida). Só leitura; a função é a mesma da E7 do #2114 com esse ajuste.
-- Reversão: reaplicar a função de 20261201190000_c2114_e7_cronograma_individual.sql.

create or replace function public.secretary_queue(p_clinic uuid, p_return_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_today date := private.brt_date(now()); v_days int := least(greatest(coalesce(p_return_days, 30), 7), 365);
        v_exams jsonb; v_returns jsonb; v_tasks jsonb; v_care jsonb;
begin
  if private.current_profile_id() is null then raise exception 'secretary_queue: not authenticated' using errcode = '42501'; end if;
  if not private.is_clinic_staff(p_clinic) then raise exception 'forbidden: clinic member required' using errcode = '42501'; end if;

  -- Exames: pedidos com item pendente (+ lembretes de exame abertos, que são "0 de 1").
  select coalesce(jsonb_agg(e.j order by (e.due is null), e.due, e.pname), '[]'::jsonb) into v_exams from (
    select o.due_on as due, pr.full_name as pname,
           jsonb_build_object('key', 'order:' || o.id, 'source', 'order', 'order_id', o.id, 'patient_id', o.patient_id, 'patient_name', pr.full_name,
             'title', o.title, 'due_on', o.due_on, 'total', s.total, 'delivered', s.delivered, 'pending', s.pending_items) as j
      from public.exam_orders o
      join public.patients pt on pt.id = o.patient_id join public.profiles pr on pr.id = pt.profile_id
      join lateral (select count(*) filter (where i.status <> 'dismissed') as total, count(*) filter (where i.status = 'received') as delivered,
                           count(*) filter (where i.status = 'pending') as npend,
                           coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name) order by i.position, i.created_at) filter (where i.status = 'pending'), '[]'::jsonb) as pending_items
                      from public.exam_order_items i where i.order_id = o.id) s on s.npend > 0
     where o.clinic_id = p_clinic and private.secretary_can_see_patient(o.patient_id)
    union all
    select r.due_on, pr.full_name,
           jsonb_build_object('key', 'reminder:' || r.id, 'source', 'reminder', 'reminder_id', r.id, 'patient_id', r.patient_id, 'patient_name', pr.full_name,
             'title', null, 'due_on', r.due_on, 'total', 1, 'delivered', 0, 'pending', jsonb_build_array(jsonb_build_object('id', r.id, 'name', r.title)))
      from public.patient_reminders r
      join public.patients pt on pt.id = r.patient_id join public.profiles pr on pr.id = pt.profile_id
     where r.clinic_id = p_clinic and r.kind = 'exam' and r.done_at is null and private.secretary_can_see_patient(r.patient_id)
     limit 200) e;

  -- Retornos: lembrete de retorno aberto na janela de aviso + paciente sem próxima consulta além do intervalo (sem consulta futura).
  select coalesce(jsonb_agg(x.j order by x.due, x.pname), '[]'::jsonb) into v_returns from (
    select r.due_on as due, pr.full_name as pname,
           jsonb_build_object('key', 'reminder:' || r.id, 'source', 'reminder', 'reminder_id', r.id, 'patient_id', r.patient_id,
             'patient_name', pr.full_name, 'due_on', r.due_on, 'last_visit_on', null,
             'title', case when r.care_milestone_id is not null then r.title end, 'milestone_id', r.care_milestone_id) as j
      from public.patient_reminders r
      join public.patients pt on pt.id = r.patient_id join public.profiles pr on pr.id = pt.profile_id
     where r.clinic_id = p_clinic and r.kind = 'return' and r.done_at is null
       and r.due_on <= v_today + r.pro_notify_days_before
       -- Marco do relatório de retorno: no dia (ou atrasado) ele já aparece em 'Cronograma'; aqui só o aviso antes do dia.
       and (r.care_milestone_id is null or r.due_on > v_today)
       and not exists (select 1 from public.appointments a where a.patient_id = r.patient_id and a.status <> 'desmarcado' and a.starts_at >= now())
       and not private.care_blocks_returns(r.patient_id)
       and private.secretary_can_see_patient(r.patient_id)
    union all
    select private.brt_date(l.last_at) + v_days, pr.full_name,
           jsonb_build_object('key', 'gap:' || l.patient_id, 'source', 'gap', 'reminder_id', null, 'patient_id', l.patient_id,
             'patient_name', pr.full_name, 'due_on', private.brt_date(l.last_at) + v_days, 'last_visit_on', private.brt_date(l.last_at))
      from (select a.patient_id, max(a.starts_at) as last_at
              from public.appointments a
             where a.clinic_id = p_clinic and a.patient_id is not null and a.status <> 'desmarcado'
             group by a.patient_id
            having max(a.starts_at) < now() and max(a.starts_at) >= now() - interval '365 days'
               and private.brt_date(max(a.starts_at)) + v_days <= v_today) l
      join public.patients pt on pt.id = l.patient_id join public.profiles pr on pr.id = pt.profile_id
     where not exists (select 1 from public.patient_reminders r where r.patient_id = l.patient_id and r.kind = 'return'
                          and (r.done_at is null or r.done_at >= now() - make_interval(days => v_days)))
       and not private.care_blocks_returns(l.patient_id)
       and private.secretary_can_see_patient(l.patient_id)
     limit 200) x;

  -- Tarefas abertas.
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'due_on', t.due_on, 'patient_id', t.patient_id,
           'patient_name', pr.full_name, 'created_at', t.created_at) order by (t.due_on is null), t.due_on, t.created_at), '[]'::jsonb) into v_tasks
    from (select * from public.secretary_tasks st where st.clinic_id = p_clinic and st.done_at is null
             and (st.patient_id is null or private.secretary_can_see_patient(st.patient_id))
           order by (st.due_on is null), st.due_on, st.created_at limit 200) t
    left join public.patients pt on pt.id = t.patient_id left join public.profiles pr on pr.id = pt.profile_id;

  -- Cronograma (E7): marcos planejados de cronograma ativo, do dia e atrasados. Só nome do paciente, título do marco, tipo, prazo e contagem do pedido.
  select coalesce(jsonb_agg(c.j order by c.due, c.pname), '[]'::jsonb) into v_care from (
    select m.due_on as due, pr.full_name as pname,
           jsonb_build_object('id', m.id, 'patient_id', m.patient_id, 'patient_name', pr.full_name, 'title', m.title, 'kind', m.kind,
             'day_offset', m.day_offset, 'due_on', m.due_on, 'exam_order_id', m.exam_order_id,
             'exam_total', x.total, 'exam_delivered', x.delivered) as j
      from public.care_milestones m
      join public.care_schedules s on s.id = m.schedule_id and s.status = 'active'
      join public.patients pt on pt.id = m.patient_id join public.profiles pr on pr.id = pt.profile_id
      left join lateral (select count(*) filter (where i.status <> 'dismissed') as total, count(*) filter (where i.status = 'received') as delivered
                           from public.exam_order_items i where i.order_id = m.exam_order_id) x on true
     where m.clinic_id = p_clinic and m.status = 'planned' and m.due_on <= v_today and private.secretary_can_see_patient(m.patient_id)
     limit 200) c;

  return jsonb_build_object('clinical', private.secretary_clinical(p_clinic), 'today', v_today, 'return_days', v_days,
                            'exams', v_exams, 'returns', v_returns, 'tasks', v_tasks, 'care', v_care);
end $$;

