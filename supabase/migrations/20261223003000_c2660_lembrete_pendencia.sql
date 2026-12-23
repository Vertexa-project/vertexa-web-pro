-- Quadro #2660 (achado D274): o lembrete de exames pendentes enviado pela recepção dizia "seu compromisso, em breve".
-- Só muda o texto padrão quando a clínica não tem modelo próprio. Volta: definição anterior de public.comm_send.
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

  select pt.clinic_id, pt.profile_id, pr.full_name, nullif(btrim(coalesce(pr.email, '')), ''), pt.accepts_email, c.name, s.reminder_template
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
