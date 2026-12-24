-- Quadro #3428 · Entrega 9 · C19: lista de acompanhamento de pacientes. NÃO APLICADA. Aplicar depois de 20261224190000.
-- Situação calculada na leitura (sem tabela de status), com o dia de Brasília. Uma situação por paciente, nesta ordem:
--   encerrado > sem_resposta > inativo (180 dias) > retorno_vencido > sem_exame (30 dias) > exame_pendente
--   > retorno_a_vencer (7 dias) > em_dia > sem_consulta (nunca veio e não tem pendência)
-- Data de retorno: a do último atendimento finalizado (enquanto não houver visita depois dele); sem ela, o lembrete de
-- retorno aberto. Com consulta ou retorno marcado no futuro não há retorno a vencer nem vencido.
-- Não envia nem agenda nada. private.followup_next e private.followup_unanswered nascem vazias (a régua é a 20261224210000).
-- Acesso: admin e gestor veem todos; Recepção vê todos sem dado clínico; profissional vê quem atende; Financeiro e
-- Estoque não veem.
-- Reversão: drop function public.followup_list(uuid,jsonb,int,int), public.followup_detail(uuid), public.followup_action(uuid,text,text),
--   private.followup_calc(uuid,date,uuid), private.followup_next(uuid,date), private.followup_unanswered(uuid), private.followup_consent(uuid),
--   private.followup_scope(uuid), private.followup_can_see(uuid); drop table public.patient_followup_state;
--   recriar public.my_data_export de 20261224120000; delete from public.schema_migration_log where version = '20261224200000';

create table if not exists public.patient_followup_state (
  patient_id uuid primary key references public.patients(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  paused_at timestamptz,
  paused_reason text check (paused_reason is null or paused_reason in ('manual', 'dificuldade')),
  closed_at timestamptz,
  closed_reason text check (closed_reason is null or char_length(closed_reason) <= 200),
  updated_by_profile_id uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.patient_followup_state enable row level security;
revoke all on public.patient_followup_state from public, anon, authenticated;

create index if not exists appointments_clinic_patient_starts_idx on public.appointments (clinic_id, patient_id, starts_at) where patient_id is not null;
create index if not exists clinical_encounters_clinic_final_idx on public.clinical_encounters (clinic_id, patient_id, finalized_at desc) where status = 'finalizado';
create index if not exists communication_log_clinic_patient_idx on public.communication_log (clinic_id, patient_id, created_at desc) where patient_id is not null;

create or replace function private.followup_scope(p_clinic uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_roles text[];
begin
  if private.current_profile_id() is null then return null; end if;
  if private.is_clinic_admin(p_clinic) then return 'all'; end if;
  if not coalesce(private.is_clinic_staff(p_clinic), false) then return null; end if;
  select coalesce(array_agg(r.role), '{}') into v_roles
    from public.clinic_staff_roles r join public.professionals pr on pr.id = r.professional_id
   where r.clinic_id = p_clinic and pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active';
  if 'gestor' = any (v_roles) then return 'all'; end if;
  if private.secretary_clinical(p_clinic) then return 'own'; end if;
  if 'recepcao' = any (v_roles) then return 'reception'; end if;
  return null;
end $$;

create or replace function private.followup_can_see(p_patient uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select case private.followup_scope(pt.clinic_id)
                            when 'all' then true when 'reception' then true
                            when 'own' then private.is_common_professional_of_patient(pt.id) else false end
                     from public.patients pt where pt.id = p_patient), false)
$$;

-- preenchidas pela régua (20261224210000)
create or replace function private.followup_next(p_clinic uuid, p_today date)
returns table (patient_id uuid, step_key text, due_on date) language sql stable security definer set search_path = '' as $$
  select null::uuid, null::text, null::date where false
$$;
create or replace function private.followup_unanswered(p_clinic uuid)
returns table (patient_id uuid, cycle_on date) language sql stable security definer set search_path = '' as $$
  select null::uuid, null::date where false
$$;

create or replace function private.followup_consent(p_clinic uuid)
returns table (patient_id uuid, granted boolean) language sql stable security definer set search_path = '' as $$
  select null::uuid, null::boolean where false
$$;

-- Uma consulta só por clínica (sem consulta por paciente). p_patient limita a um paciente.
create or replace function private.followup_calc(p_clinic uuid, p_today date, p_patient uuid default null)
returns table (patient_id uuid, full_name text, situation text, last_visit_on date, return_on date, next_appt_at timestamptz,
  exam_total int, exam_received int, exam_pending int, exam_ordered_on date, paused_reason text, closed boolean,
  has_app boolean, has_email boolean, imported_no_login boolean, sent_count int, last_sent_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with pts as (
    select pt.id, coalesce(nullif(btrim(pr.full_name), ''), 'Sem nome') as name, pr.auth_user_id is not null as has_app,
           nullif(btrim(coalesce(pr.email, '')), '') is not null and pt.accepts_email as has_email
      from public.patients pt left join public.profiles pr on pr.id = pt.profile_id
     where pt.clinic_id = p_clinic and coalesce(pr.status, 'active') <> 'inactive' and (p_patient is null or pt.id = p_patient)
  ), ap as (
    select a.patient_id,
           max(a.starts_at) filter (where a.starts_at <= now() and a.situation not in ('faltou', 'cancelada_profissional', 'cancelada_paciente')) as last_at,
           min(a.starts_at) filter (where a.starts_at > now() and a.situation in ('agendada', 'confirmada', 'em_consulta')) as next_at
      from public.appointments a
     where a.clinic_id = p_clinic and a.patient_id is not null and a.type in ('consulta', 'retorno') and (p_patient is null or a.patient_id = p_patient)
     group by a.patient_id
  ), enc as (
    select distinct on (e.patient_id) e.patient_id, private.brt_date(e.finalized_at) as done_on, e.return_on
      from public.clinical_encounters e
     where e.clinic_id = p_clinic and e.status = 'finalizado' and e.finalized_at is not null and not coalesce(e.is_demo, false)
       and (p_patient is null or e.patient_id = p_patient)
     order by e.patient_id, e.finalized_at desc
  ), rem as (
    select r.patient_id, min(r.due_on) as due_on from public.patient_reminders r
     where r.clinic_id = p_clinic and r.kind = 'return' and r.done_at is null and (p_patient is null or r.patient_id = p_patient)
     group by r.patient_id
  ), ex as (
    select o.patient_id, count(*) filter (where i.status <> 'dismissed')::int as total, count(*) filter (where i.status = 'received')::int as received,
           count(*) filter (where i.status = 'pending')::int as pending, min(private.brt_date(o.created_at)) as ordered_on
      from public.exam_orders o join public.exam_order_items i on i.order_id = o.id
     where o.clinic_id = p_clinic and (p_patient is null or o.patient_id = p_patient)
       and exists (select 1 from public.exam_order_items x where x.order_id = o.id and x.status = 'pending')
     group by o.patient_id
  ), msg as (
    select l.patient_id, count(distinct (date_trunc('minute', l.created_at), l.subject))::int as n, max(l.created_at) as last_at
      from public.communication_log l
     where l.clinic_id = p_clinic and l.patient_id is not null and l.status <> 'failed' and (p_patient is null or l.patient_id = p_patient)
     group by l.patient_id
  ), base as (
    select p.id, p.name, p.has_app, p.has_email,
           greatest(private.brt_date(ap.last_at), enc.done_on) as last_visit,
           ap.next_at,
           coalesce(case when enc.return_on is not null and coalesce(private.brt_date(ap.last_at), enc.done_on) <= enc.done_on then enc.return_on end, rem.due_on) as ret,
           coalesce(ex.total, 0) as total, coalesce(ex.received, 0) as received, coalesce(ex.pending, 0) as pending, ex.ordered_on,
           s.paused_reason, s.paused_at, s.closed_at is not null as closed,
           coalesce(msg.n, 0) as n, msg.last_at
      from pts p
      left join ap on ap.patient_id = p.id
      left join enc on enc.patient_id = p.id
      left join rem on rem.patient_id = p.id
      left join ex on ex.patient_id = p.id
      left join msg on msg.patient_id = p.id
      left join public.patient_followup_state s on s.patient_id = p.id
  )
  select b.id, b.name,
         case when b.closed then 'encerrado'
              when b.next_at is null and u.patient_id is not null and u.cycle_on = b.ret then 'sem_resposta'
              when b.next_at is null and b.last_visit < p_today - 180 then 'inativo'
              when b.next_at is null and b.ret < p_today then 'retorno_vencido'
              when b.pending > 0 and b.received = 0 and b.ordered_on <= p_today - 30 then 'sem_exame'
              when b.pending > 0 and b.received > 0 then 'exame_pendente'
              when b.next_at is null and b.ret <= p_today + 7 then 'retorno_a_vencer'
              when b.last_visit is null and b.next_at is null and b.ret is null and b.pending = 0 then 'sem_consulta'
              else 'em_dia' end,
         b.last_visit, b.ret, b.next_at, b.total, b.received, b.pending, b.ordered_on,
         case when b.paused_at is not null then coalesce(b.paused_reason, 'manual') end, b.closed, b.has_app, b.has_email,
         private.doctoralia_automation_blocked(b.id), b.n, b.last_at
    from base b
    left join private.followup_unanswered(p_clinic) u on u.patient_id = b.id
$$;

create or replace function public.followup_list(p_clinic uuid, p_filters jsonb default '{}', p_limit int default 30, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_scope text := private.followup_scope(p_clinic); v_today date := private.brt_date(now());
  f jsonb := coalesce(p_filters, '{}'::jsonb); v_lim int := least(greatest(coalesce(p_limit, 30), 1), 100); v_off int := greatest(coalesce(p_offset, 0), 0);
  v_email_on boolean; v_on boolean; v_out jsonb;
begin
  if v_scope is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select coalesce((select s.email_enabled from public.clinic_comm_settings s where s.clinic_id = p_clinic), false) into v_email_on;
  v_on := private.clinic_feature_on(p_clinic, 'followup_rules');
  with mine as (
    select l.patient_id from public.professional_patient_links l join public.professionals pr on pr.id = l.professional_id
     where v_scope = 'own' and pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active'
       and coalesce(l.status, 'active') = 'active' and coalesce(l.is_external, false) = false
  ), nx as (
    select n.patient_id, n.step_key, n.due_on from private.followup_next(p_clinic, v_today) n where v_on
  ), rows as (
    select c.*, case when c.has_app then 'app' when v_email_on and c.has_email then 'email' else 'sem_canal' end as channel,
           nx.step_key as next_step, nx.due_on as next_on, cs.granted as consent,
           array_position(array['sem_resposta','retorno_vencido','sem_exame','exame_pendente','retorno_a_vencer','inativo','em_dia','sem_consulta','encerrado'], c.situation) as ord
      from private.followup_calc(p_clinic, v_today) c
      left join nx on nx.patient_id = c.patient_id
      left join private.followup_consent(p_clinic) cs on cs.patient_id = c.patient_id
     where v_scope <> 'own' or c.patient_id in (select m.patient_id from mine m)
  ), filtered as (
    select * from rows r
     where (coalesce(f ->> 'situation', '') = '' or r.situation = f ->> 'situation')
       and (coalesce(f ->> 'search', '') = '' or position(lower(btrim(f ->> 'search')) in lower(r.full_name)) > 0)
       and (coalesce(f ->> 'channel', '') = '' or r.channel = f ->> 'channel')
       and (coalesce(f ->> 'next_step', '') = '' or coalesce(r.next_step, 'nenhum') = f ->> 'next_step')
       and case coalesce(f ->> 'sent', '') when 'nenhuma' then r.sent_count = 0 when '1a2' then r.sent_count between 1 and 2 when '3mais' then r.sent_count >= 3 else true end
       and case coalesce(f ->> 'last_visit', '') when 'ate30' then r.last_visit_on >= v_today - 30 when '31a90' then r.last_visit_on between v_today - 90 and v_today - 31
             when '91a180' then r.last_visit_on between v_today - 180 and v_today - 91 when 'mais180' then r.last_visit_on < v_today - 180
             when 'nunca' then r.last_visit_on is null else true end
  ), page as (
    select * from filtered order by ord, coalesce(return_on, last_visit_on), full_name, patient_id limit v_lim offset v_off
  )
  select jsonb_build_object(
    'today', v_today, 'scope', v_scope, 'clinical', v_scope <> 'reception', 'can_configure', v_scope = 'all', 'rules_on', v_on,
    'total', (select count(*) from filtered),
    'counts', coalesce((select jsonb_object_agg(situation, n) from (select situation, count(*) as n from rows group by situation) x), '{}'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('patient_id', p.patient_id, 'name', p.full_name, 'situation', p.situation,
        'last_visit_on', p.last_visit_on, 'return_on', p.return_on, 'next_appt_at', p.next_appt_at,
        'exam_total', p.exam_total, 'exam_received', p.exam_received, 'paused', p.paused_reason is not null,
        'paused_reason', case when v_scope = 'reception' then null else p.paused_reason end,
        'channel', p.channel, 'consent', p.consent, 'imported_no_login', p.imported_no_login, 'next_step', p.next_step, 'next_on', p.next_on,
        'sent_count', p.sent_count, 'last_sent_at', p.last_sent_at) order by p.ord, coalesce(p.return_on, p.last_visit_on), p.full_name, p.patient_id)
        from page p), '[]'::jsonb))
    into v_out;
  return v_out;
end $$;

create or replace function public.followup_detail(p_patient uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_clinic uuid; v_scope text; v_today date := private.brt_date(now()); v_row jsonb; v_hist jsonb; v_email_on boolean;
begin
  if not private.followup_can_see(p_patient) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select clinic_id into v_clinic from public.patients where id = p_patient;
  v_scope := private.followup_scope(v_clinic);
  select coalesce((select s.email_enabled from public.clinic_comm_settings s where s.clinic_id = v_clinic), false) into v_email_on;
  select to_jsonb(c) || jsonb_build_object('channel', case when c.has_app then 'app' when v_email_on and c.has_email then 'email' else 'sem_canal' end,
           'paused_reason', case when v_scope = 'reception' and c.paused_reason is not null then 'manual' else c.paused_reason end)
    into v_row from private.followup_calc(v_clinic, v_today, p_patient) c;
  -- Recepção lê só o texto do que é administrativo.
  select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) into v_hist from (
    select l.created_at as at, jsonb_build_object('id', l.id, 'at', l.created_at, 'channel', l.channel, 'status', l.status, 'source', l.source,
             'subject', case when v_scope <> 'reception' or l.administrative then l.subject else 'Mensagem da equipe' end,
             'body', case when v_scope <> 'reception' or l.administrative then l.body end) as j
      from public.communication_log l where l.patient_id = p_patient order by l.created_at desc limit 50) x;
  return jsonb_build_object('patient', v_row, 'history', v_hist, 'clinical', v_scope <> 'reception', 'today', v_today);
end $$;

create or replace function public.followup_action(p_patient uuid, p_action text, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 200), ''); s public.patient_followup_state;
begin
  if not private.followup_can_see(p_patient) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_action is null or p_action not in ('pause', 'resume', 'close', 'reopen') then raise exception 'INVALID_ACTION' using errcode = '22023'; end if;
  select clinic_id into v_clinic from public.patients where id = p_patient;
  insert into public.patient_followup_state (patient_id, clinic_id) values (p_patient, v_clinic) on conflict (patient_id) do nothing;
  select * into s from public.patient_followup_state where patient_id = p_patient for update;
  if p_action = 'resume' and s.paused_reason = 'dificuldade' and private.followup_scope(v_clinic) = 'reception' then
    raise exception 'CLINICAL_REQUIRED' using errcode = '42501';
  end if;
  update public.patient_followup_state set
    paused_at = case p_action when 'pause' then coalesce(paused_at, now()) when 'resume' then null else paused_at end,
    paused_reason = case p_action when 'pause' then coalesce(paused_reason, 'manual') when 'resume' then null else paused_reason end,
    closed_at = case p_action when 'close' then now() when 'reopen' then null else closed_at end,
    closed_reason = case p_action when 'close' then v_reason when 'reopen' then null else closed_reason end,
    updated_by_profile_id = private.current_profile_id(), updated_at = now()
   where patient_id = p_patient;
end $$;

revoke all on function private.followup_scope(uuid), private.followup_can_see(uuid), private.followup_next(uuid, date), private.followup_unanswered(uuid),
  private.followup_consent(uuid), private.followup_calc(uuid, date, uuid) from public, anon, authenticated;
revoke all on function public.followup_list(uuid, jsonb, int, int), public.followup_detail(uuid), public.followup_action(uuid, text, text) from public, anon;
grant execute on function public.followup_list(uuid, jsonb, int, int), public.followup_detail(uuid), public.followup_action(uuid, text, text) to authenticated;

-- LGPD: parte da versão de 20261224120000.
create or replace function public.my_data_export()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_pat uuid; v_out jsonb; t text;
  tabs text[] := array['weight_logs','meal_logs','activity_events','activity_sessions','sleep_logs','supplements','supplement_intakes',
    'body_assessments','nutrition_plans','workout_plans','workout_session_logs','rest_days','progress_photos','patient_achievements',
    'notifications','weekly_team_notes','media_consents','patient_documents','patient_followup_state'];
  rows jsonb;
begin
  select p.id into v_pat from public.patients p where p.profile_id = private.current_profile_id() limit 1;
  if v_pat is null then raise exception 'not a patient' using errcode = '42501'; end if;
  select jsonb_build_object(
      'exportado_em', now(),
      'perfil', (select to_jsonb(x) from (select pr.full_name, pr.email, pr.created_at from public.profiles pr where pr.id = private.current_profile_id()) x),
      'cadastro', (select to_jsonb(x) from (select birth_date, sex, height_cm, goal, start_date, start_weight, current_weight, target_weight, phone, cpf, postal_code, address from public.patients where id = v_pat) x))
    into v_out;
  foreach t in array tabs loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where x.patient_id = $1', t) into rows using v_pat;
    v_out := v_out || jsonb_build_object(t, rows);
  end loop;
  return v_out;
end $$;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261224200000', '20261224200000_c3428_e9_acompanhamento.sql', 'Quadro #3428 E9 C19: lista de acompanhamento com situacao calculada, pausa e encerramento. Nao envia nada.', 'C3428-E9')
on conflict (version) do nothing;
