-- Quadro #2660, rodada curta da D279: Agenda e Hoje lentas quando o banco fica ocupado (secretary_queue e my_streak_summary cancelados por tempo).
-- 1) adherence_snapshots era lida inteira a cada paciente da lista; 2) fin_my_access repetia a mesma checagem de vínculo 62 vezes.
create index if not exists adherence_snapshots_patient_calc_idx on public.adherence_snapshots (patient_id, calculated_at desc);
create index if not exists activity_events_patient_created_idx on public.activity_events (patient_id, created_at desc);
create index if not exists workouts_workout_plan_idx on public.workouts (workout_plan_id);

create or replace function public.fin_my_access(p_clinic uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare v_areas text[] := array['units','staff','services','packages','payment','tax','pro_finance','settings','audit','stock_items',
                                'sales','sales_price','sale_cancel','cash','cash_all','cash_approve','receivables','receivables_fix','compliance','stock_move',
                                'appt','patient_pkg','package_deliver','share_rules','share_lines','share_recalc',
                                'close_prepare','close_decide','close_pay','dash','inv_manage'];
        a text; v_can jsonb := '{}'::jsonb; v_roles jsonb; v_pro boolean; v_kind text; v_emit uuid; v_own boolean;
        v_me uuid; v_admin boolean; v_mine text[];
begin
  if p_clinic is null or not private.is_clinic_member(p_clinic) then
    return jsonb_build_object('is_admin', false, 'roles', '[]'::jsonb, 'can', '{}'::jsonb);
  end if;
  v_me := private.current_profile_id();
  v_admin := private.is_clinic_admin(p_clinic);
  -- Papéis ativos da pessoa nesta clínica, lidos uma vez só (mesma regra de private.fin_can sem unidade).
  select coalesce(array_agg(r.role::text), '{}'::text[]),
         coalesce(jsonb_agg(jsonb_build_object('role', r.role, 'all_units', r.all_units, 'unit_ids', to_jsonb(r.unit_ids))), '[]'::jsonb)
    into v_mine, v_roles
    from public.clinic_staff_roles r
    join public.professionals pr on pr.id = r.professional_id
   where r.clinic_id = p_clinic and pr.clinic_id = p_clinic and pr.profile_id = v_me and coalesce(pr.status, 'active') = 'active';
  foreach a in array v_areas loop
    v_can := v_can || jsonb_build_object(
      a || '_read', v_admin or coalesce(v_mine && private.fin_area_roles(a, false), false),
      a || '_write', v_admin or coalesce(v_mine && private.fin_area_roles(a, true), false));
  end loop;
  select exists (select 1 from public.professionals pr where pr.clinic_id = p_clinic and pr.profile_id = v_me and coalesce(pr.status, 'active') = 'active') into v_pro;
  v_own := private.appt_is_pro(p_clinic);
  -- Profissional (sem papel financeiro) vê só a PRÓPRIA produção: vendas em que é vendedor e atendimentos em que participa.
  v_can := v_can || jsonb_build_object('own_sales_read', v_pro, 'own_appt', v_own, 'own_share', v_own);
  -- E9: documentos clínicos (a autoridade real continua nas RPCs doc_*).
  v_kind := private.doc_kind(p_clinic); v_emit := private.doc_emitter(p_clinic);
  v_can := v_can || jsonb_build_object('doc_list', v_kind in ('clinical','front'), 'doc_content', v_kind = 'clinical', 'doc_resend', v_kind in ('clinical','front'),
    'doc_emit', v_emit is not null and private.doc_provider_ready(private.doc_provider(p_clinic)), 'doc_registry_missing', v_kind = 'clinical' and v_pro and v_emit is null);
  return jsonb_build_object('is_admin', v_admin, 'roles', v_roles, 'can', v_can);
end $function$;

CREATE OR REPLACE FUNCTION public.patients_list_raw()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with cl as materialized (
    -- regra comercial uma vez por clínica, não por paciente
    select c.id from public.clinics c where private.billing_clinical_product_permitted(c.id)
  ), vis as (
    select p.id, p.goal, p.current_weight, p.start_date, p.birth_date, p.profile_id
      from public.patients p
     where p.clinic_id in (select cl.id from cl)
       and (p.profile_id = (select private.current_profile_id()) or private.can_access_patient(p.id))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', v.id, 'goal', v.goal, 'current_weight', v.current_weight, 'start_date', v.start_date, 'birth_date', v.birth_date,
    'profile', (select jsonb_build_object('full_name', pr.full_name, 'email', pr.email, 'avatar_url', pr.avatar_url,
                                          'avatar_path', pr.avatar_path, 'status', pr.status)
                  from public.profiles pr where pr.id = v.profile_id),
    'adherence_snapshots', coalesce((select jsonb_agg(jsonb_build_object('score', s.score, 'level', s.level, 'status', s.status,
                                       'weekly_completion_rate', s.weekly_completion_rate, 'calculated_at', s.calculated_at))
                  from (select * from public.adherence_snapshots a where a.patient_id = v.id order by a.calculated_at desc limit 1) s), '[]'::jsonb),
    'professional_patient_links', coalesce((select jsonb_agg(jsonb_build_object('status', l.status,
                  'professionals', (select jsonb_build_object('id', pf.id, 'type', pf.type,
                                      'profile', (select jsonb_build_object('full_name', pp.full_name) from public.profiles pp where pp.id = pf.profile_id))
                                      from public.professionals pf where pf.id = l.professional_id)))
                  from public.professional_patient_links l where l.patient_id = v.id), '[]'::jsonb),
    'activity_events', coalesce((select jsonb_agg(jsonb_build_object('type', e.type, 'created_at', e.created_at))
                  from ((select y.created_at, y.type from public.activity_events y where y.patient_id = v.id order by y.created_at desc limit 1)
                        union all
                        (select x.created_at, x.type from public.activity_events x where x.patient_id = v.id and x.type = 'workout_checked' order by x.created_at desc limit 1)) e), '[]'::jsonb),
    'weight_logs', coalesce((select jsonb_agg(jsonb_build_object('measured_at', w.measured_at))
                  from (select measured_at from public.weight_logs w2 where w2.patient_id = v.id order by measured_at desc limit 1) w), '[]'::jsonb),
    'progress_photos', coalesce((select jsonb_agg(jsonb_build_object('taken_at', f.taken_at))
                  from (select taken_at from public.progress_photos f2 where f2.patient_id = v.id order by taken_at desc limit 1) f), '[]'::jsonb)
  ) order by v.start_date desc), '[]'::jsonb)
  from vis v
$function$;

create or replace function public.my_streak_summary()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare v_pat uuid; v_cur int; v_best int; v_prot jsonb; v_ful jsonb; v_from date := private.brt_date(now()) - 13;
begin
  select pt.id into v_pat from public.patients pt where pt.profile_id = private.current_profile_id() limit 1;
  if v_pat is null then return null; end if;
  -- A caminhada da sequência é a parte cara: uma vez só (eram três).
  with w as materialized (select * from private.streak_walk(v_pat)),
  f as (select w.d, w.n > coalesce(lag(w.n) over (order by w.d desc), 0) as ok from w)
  select (select coalesce(max(w.n), 0)::int from w),
         (select coalesce(jsonb_agg(w.protected_day order by w.protected_day), '[]'::jsonb) from w where w.protected_day is not null and w.protected_day >= v_from),
         (select coalesce(jsonb_agg(f.d order by f.d), '[]'::jsonb) from f where f.ok and f.d >= v_from)
    into v_cur, v_prot, v_ful;
  select greatest(v_cur, coalesce(max(s.streak), 0)) into v_best from public.adherence_snapshots s where s.patient_id = v_pat;
  return jsonb_build_object('streak', v_cur, 'best', v_best, 'protected', v_prot, 'fulfilled', v_ful);
end $function$;

CREATE OR REPLACE FUNCTION public.secretary_queue(p_clinic uuid, p_return_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_today date := private.brt_date(now()); v_days int := least(greatest(coalesce(p_return_days, 30), 7), 365);
        v_exams jsonb; v_returns jsonb; v_tasks jsonb; v_care jsonb; v_open boolean;
begin
  if private.current_profile_id() is null then raise exception 'secretary_queue: not authenticated' using errcode = '42501'; end if;
  if not private.is_clinic_staff(p_clinic) then raise exception 'forbidden: clinic member required' using errcode = '42501'; end if;
  -- Regra da clínica lida uma vez só (private.secretary_can_see_patient relia tudo a cada paciente: 1 s com 431 pacientes).
  v_open := not private.secretary_clinical(p_clinic);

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
     where o.clinic_id = p_clinic and (case when pt.clinic_id = p_clinic then v_open or private.can_access_patient_internal(pt.id) else private.secretary_can_see_patient(pt.id) end)
    union all
    select r.due_on, pr.full_name,
           jsonb_build_object('key', 'reminder:' || r.id, 'source', 'reminder', 'reminder_id', r.id, 'patient_id', r.patient_id, 'patient_name', pr.full_name,
             'title', null, 'due_on', r.due_on, 'total', 1, 'delivered', 0, 'pending', jsonb_build_array(jsonb_build_object('id', r.id, 'name', r.title)))
      from public.patient_reminders r
      join public.patients pt on pt.id = r.patient_id join public.profiles pr on pr.id = pt.profile_id
     where r.clinic_id = p_clinic and r.kind = 'exam' and r.done_at is null and (case when pt.clinic_id = p_clinic then v_open or private.can_access_patient_internal(pt.id) else private.secretary_can_see_patient(pt.id) end)
     limit 200) e;

  -- Retornos: lembrete de retorno aberto na janela de aviso + paciente sem próxima consulta além do intervalo (sem consulta futura).
  select coalesce(jsonb_agg(x.j order by x.due, x.pname), '[]'::jsonb) into v_returns from (
    select r.due_on as due, pr.full_name as pname,
           jsonb_build_object('key', 'reminder:' || r.id, 'source', 'reminder', 'reminder_id', r.id, 'patient_id', r.patient_id,
             'patient_name', pr.full_name, 'due_on', r.due_on, 'last_visit_on', null,
             'title', case when r.care_milestone_id is not null then r.title end, 'milestone_id', r.care_milestone_id, 'milestone_kind', cm.kind) as j
      from public.patient_reminders r
      left join public.care_milestones cm on cm.id = r.care_milestone_id
      join public.patients pt on pt.id = r.patient_id join public.profiles pr on pr.id = pt.profile_id
     where r.clinic_id = p_clinic and r.kind = 'return' and r.done_at is null
       and r.due_on <= v_today + r.pro_notify_days_before
       -- Marco do relatório de retorno: no dia (ou atrasado) ele já aparece em 'Cronograma'; aqui só o aviso antes do dia.
       and (r.care_milestone_id is null or r.due_on > v_today)
       and not exists (select 1 from public.appointments a where a.patient_id = r.patient_id and a.status <> 'desmarcado' and a.starts_at >= now())
       and not private.care_blocks_returns(r.patient_id)
       and (case when pt.clinic_id = p_clinic then v_open or private.can_access_patient_internal(pt.id) else private.secretary_can_see_patient(pt.id) end)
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
       and (case when pt.clinic_id = p_clinic then v_open or private.can_access_patient_internal(pt.id) else private.secretary_can_see_patient(pt.id) end)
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
     where m.clinic_id = p_clinic and m.status = 'planned' and m.due_on <= v_today and (case when pt.clinic_id = p_clinic then v_open or private.can_access_patient_internal(pt.id) else private.secretary_can_see_patient(pt.id) end)
     limit 200) c;

  return jsonb_build_object('clinical', not v_open, 'today', v_today, 'return_days', v_days,
                            'exams', v_exams, 'returns', v_returns, 'tasks', v_tasks, 'care', v_care);
end $function$;
