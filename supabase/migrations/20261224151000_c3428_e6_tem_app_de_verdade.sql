-- Quadro #3428 (entrega 6, achado da conferência): "tem app" passa a ser ter conta de verdade (profiles.auth_user_id), não só cadastro.
-- Antes, paciente cadastrado pela agenda ou importado aparecia com "Aviso no app enviado" sem ter como ver.
-- Quatro funções iguais às que estão no ar, mudando só essa condição; donos e permissões seguem os mesmos (create or replace).
-- Reversão: recriar com pt.profile_id: private.ag_msg_recipient (20261210200000), public.comm_send (20261223003000), public.patient_comm_contact (20261201200000), private.med_dispatch (20261204150000).

CREATE OR REPLACE FUNCTION private.ag_msg_recipient(a appointments)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb; rq public.ag_public_requests;
begin
  if a.patient_id is not null then
    select jsonb_build_object('known', true, 'patient_id', pt.id, 'name', pr.full_name, 'email', nullif(lower(btrim(coalesce(pr.email, ''))), ''), 'accepts_email', pt.accepts_email, 'has_app', pr.auth_user_id is not null)
      into v from public.patients pt left join public.profiles pr on pr.id = pt.profile_id where pt.id = a.patient_id;
    if v is not null and v ->> 'email' is null then
      select * into rq from public.ag_public_requests where appointment_id = a.id;
      if rq.id is not null then v := v || jsonb_build_object('email', nullif(lower(btrim(rq.email)), ''), 'accepts_email', true); end if;
    end if;
    return coalesce(v, jsonb_build_object('known', false));
  end if;
  select * into rq from public.ag_public_requests where appointment_id = a.id;
  if rq.id is null then return jsonb_build_object('known', false); end if;
  return jsonb_build_object('known', true, 'patient_id', null, 'name', rq.name, 'email', nullif(lower(btrim(rq.email)), ''), 'accepts_email', true, 'has_app', false);
end $function$;

CREATE OR REPLACE FUNCTION public.patient_comm_contact(p_patient uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb;
begin
  if private.current_profile_id() is null then raise exception 'patient_comm_contact: not authenticated' using errcode = '42501'; end if;
  if not private.secretary_can_see_patient(p_patient) then raise exception 'forbidden: no access to patient' using errcode = '42501'; end if;
  select jsonb_build_object('email', nullif(btrim(coalesce(pr.email, '')), ''), 'accepts_email', pt.accepts_email, 'has_app', pr.auth_user_id is not null,
           'can_email', nullif(btrim(coalesce(pr.email, '')), '') is not null and pt.accepts_email)
    into v from public.patients pt left join public.profiles pr on pr.id = pt.profile_id where pt.id = p_patient;
  return v;
end $function$;

CREATE OR REPLACE FUNCTION public.comm_send(p_patient uuid, p_channels text[], p_body text, p_subject text, p_source text, p_ref uuid DEFAULT NULL::uuid, p_date date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_clinic uuid; v_pat_profile uuid; v_name text; v_email text; v_accepts boolean; v_clinic_name text; v_tpl text; v_me uuid := private.current_profile_id();
  v_clinical boolean; v_body text; v_subject text; v_app jsonb := null; v_email_r jsonb := null; v_id uuid;
  v_want_app boolean; v_want_email boolean;
begin
  if v_me is null then raise exception 'comm_send: not authenticated' using errcode = '42501'; end if;
  if not private.secretary_can_see_patient(p_patient) then raise exception 'forbidden: no access to patient' using errcode = '42501'; end if;
  if p_source is null or p_source not in ('manual','care','secretary','reminder') then raise exception 'comm_send: invalid source' using errcode = '22023'; end if;
  if p_channels is null or cardinality(p_channels) = 0 or exists (select 1 from unnest(p_channels) c where c is null or c not in ('app','email')) then
    raise exception 'comm_send: invalid channels' using errcode = '22023';
  end if;
  v_want_app := 'app' = any(p_channels); v_want_email := 'email' = any(p_channels);

  select pt.clinic_id, case when pr.auth_user_id is not null then pt.profile_id end, pr.full_name, nullif(btrim(coalesce(pr.email, '')), ''), pt.accepts_email, c.name, s.reminder_template
    into v_clinic, v_pat_profile, v_name, v_email, v_accepts, v_clinic_name, v_tpl
    from public.patients pt left join public.profiles pr on pr.id = pt.profile_id join public.clinics c on c.id = pt.clinic_id
    left join public.clinic_comm_settings s on s.clinic_id = pt.clinic_id
   where pt.id = p_patient;
  v_clinical := private.secretary_clinical(v_clinic);

  -- Recepção: texto administrativo vem do modelo da clínica, nunca do que o navegador mandou.
  if v_clinical then
    v_body := nullif(btrim(coalesce(p_body, '')), '');
    v_subject := coalesce(nullif(btrim(coalesce(p_subject, '')), ''), 'Lembrete da ' || coalesce(v_clinic_name, 'clínica'));
  else
    -- Fila de exames pendentes (origem 'secretary'): não há compromisso marcado, então o texto fala em pendência, sem dado de saúde.
    if p_source = 'secretary' and nullif(btrim(coalesce(v_tpl, '')), '') is null then
      v_tpl := 'Olá, {nome}! Passando para lembrar que há uma pendência sua com a {clinica}. Qualquer dúvida, fale com a gente pelo app.';
    end if;
    v_body := private.comm_render(v_tpl, v_name, p_date, v_clinic_name);
    v_subject := 'Lembrete da ' || coalesce(v_clinic_name, 'clínica');
  end if;
  if v_body is null then raise exception 'comm_send: body required' using errcode = '22023'; end if;
  if char_length(v_body) > 2000 or char_length(v_subject) > 160 then raise exception 'comm_send: text too long' using errcode = '22023'; end if;

  if v_want_app then
    if v_pat_profile is null then
      v_app := jsonb_build_object('status', 'blocked', 'reason', 'no_app');
    else
      insert into public.notifications (patient_id, type, title, body) values (p_patient, 'reminder', left(v_subject, 120), left(v_body, 1000));
      insert into public.communication_log (clinic_id, patient_id, channel, source, ref_id, subject, body, status, administrative, created_by_profile_id, finished_at)
      values (v_clinic, p_patient, 'app', p_source, p_ref, v_subject, v_body, 'sent', not v_clinical, v_me, now()) returning id into v_id;
      v_app := jsonb_build_object('status', 'sent', 'log_id', v_id);
    end if;
  end if;

  if v_want_email then
    if v_email is null then
      v_email_r := jsonb_build_object('status', 'blocked', 'reason', 'no_email');
    elsif not v_accepts then
      v_email_r := jsonb_build_object('status', 'blocked', 'reason', 'opt_out');
    else
      insert into public.communication_log (clinic_id, patient_id, channel, source, ref_id, subject, body, to_email, status, administrative, created_by_profile_id)
      values (v_clinic, p_patient, 'email', p_source, p_ref, v_subject, v_body, lower(v_email), 'pending', not v_clinical, v_me) returning id into v_id;
      v_email_r := jsonb_build_object('status', 'pending', 'log_id', v_id);
    end if;
  end if;
  return jsonb_build_object('app', v_app, 'email', v_email_r);
end $function$;

CREATE OR REPLACE FUNCTION private.med_dispatch(p_clinic uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record; v_today date := private.brt_date(now()); v_sent int := 0; v_failed int := 0; v_expired int := 0; v_msg text; v_title text; v_err text; v_clinic_name text;
begin
  for r in
    select m.id as rid, m.clinic_id, m.patient_id, m.attempts, a.scheduled_on, a.id as app_id, i.name as item_name, case when pr.auth_user_id is not null then pt.profile_id end as profile_id, pr.full_name
      from public.med_reminders m
      join public.med_applications a on a.id = m.application_id
      join public.med_items i on i.id = a.item_id
      join public.patients pt on pt.id = m.patient_id
      left join public.profiles pr on pr.id = pt.profile_id
     where m.audience = 'patient' and m.status in ('scheduled','failed') and m.due_on <= v_today and m.attempts < 3
       and (p_clinic is null or m.clinic_id = p_clinic)
       and coalesce((select s.patient_reminder_enabled from public.clinic_med_settings s where s.clinic_id = m.clinic_id), false)
     order by m.due_on, m.id for update of m skip locked
  loop
    if r.scheduled_on < v_today - 3 or not exists (select 1 from public.med_applications x where x.id = r.app_id and x.status = 'planned') then
      update public.med_reminders set status = 'cancelled', cancel_reason = 'Expirado', updated_at = now() where id = r.rid; v_expired := v_expired + 1; continue;
    end if;
    select name into v_clinic_name from public.clinics where id = r.clinic_id;
    v_title := 'Lembrete de aplicação';
    v_msg := format('Olá, %s! A aplicação de %s está prevista para %s. Se já aplicou, avise pelo app em Meus medicamentos.',
      coalesce(nullif(split_part(btrim(coalesce(r.full_name, '')), ' ', 1), ''), 'paciente'), r.item_name,
      case when r.scheduled_on = v_today then 'hoje' else 'o dia ' || to_char(r.scheduled_on, 'DD/MM') end);
    begin
      if r.profile_id is null then raise exception 'Paciente sem conta no app'; end if;
      insert into public.notifications (patient_id, type, title, body) values (r.patient_id, 'reminder', v_title, left(v_msg, 1000));
      insert into public.communication_log (clinic_id, patient_id, channel, source, ref_id, subject, body, status, administrative, finished_at)
      values (r.clinic_id, r.patient_id, 'app', 'reminder', r.app_id, v_title, v_msg, 'sent', false, now());
      update public.med_reminders set status = 'sent', attempts = attempts + 1, sent_at = now(), last_error = null, updated_at = now() where id = r.rid;
      v_sent := v_sent + 1;
    exception when others then
      get stacked diagnostics v_err = message_text;
      update public.med_reminders set status = 'failed', attempts = attempts + 1, last_error = left(v_err, 300), updated_at = now() where id = r.rid;
      begin
        insert into public.communication_log (clinic_id, patient_id, channel, source, ref_id, subject, body, status, error, administrative, finished_at)
        values (r.clinic_id, r.patient_id, 'app', 'reminder', r.app_id, v_title, v_msg, 'failed', left(v_err, 300), false, now());
      exception when others then null; end;
      v_failed := v_failed + 1;
    end;
  end loop;
  return jsonb_build_object('sent', v_sent, 'failed', v_failed, 'expired', v_expired);
end $function$;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261224151000', '20261224151000_c3428_e6_tem_app_de_verdade.sql', 'Quadro #3428 E6: aviso no app so para paciente com conta.', 'C3428-E6')
on conflict (version) do nothing;
