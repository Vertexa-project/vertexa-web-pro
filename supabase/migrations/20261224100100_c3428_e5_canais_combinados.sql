-- Quadro #3428 · Entrega 5 (C11): combinados pelo canal certo. NÃO APLICADA: arquivo para revisão/aplicação posterior.
-- REAPROVEITA: clinical_send_agreements (notificação do app + clinical_agreement_sends), communication_log (um registro por
-- canal, ref_id = envio), comm-email, whatsapp-admin (fila wa_outbox, request_id = envio), wa_leads e clinic_comm_settings.
-- NÃO liga e-mail de ninguém: com o envio desligado na clínica, nenhuma linha de e-mail é criada.
-- Fora do app só vão aviso e link (texto fixo montado aqui, nunca o texto dos combinados).
-- Reversão:
--   drop function if exists public.comm_channel_facts(uuid), public.clinical_send_agreements_channels(uuid, text),
--     public.clinical_agreement_whatsapp_lead(uuid), public.clinical_agreement_whatsapp_result(uuid, text), private.agreement_notice_email(uuid);
--   delete from public.communication_log where channel = 'whatsapp';
--   alter table public.communication_log drop constraint communication_log_channel_check,
--     add constraint communication_log_channel_check check (channel in ('app','email'));

alter table public.communication_log drop constraint if exists communication_log_channel_check;
alter table public.communication_log add constraint communication_log_channel_check check (channel in ('app', 'email', 'whatsapp'));

-- O que há para falar com o paciente. Sem telefone nem e-mail na resposta: só sim ou não.
create or replace function public.comm_channel_facts(p_patient uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if private.current_profile_id() is null or not coalesce(private.secretary_can_see_patient(p_patient), false) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  select jsonb_build_object(
           'clinic_id', pt.clinic_id, 'clinic_name', c.name,
           'has_app', coalesce(pr.auth_user_id is not null, false),
           'has_email', nullif(btrim(coalesce(pr.email, '')), '') is not null,
           'accepts_email', pt.accepts_email,
           'email_enabled', coalesce(s.email_enabled, false),
           'has_phone', exists (select 1 from public.wa_leads l where l.clinic_id = pt.clinic_id and l.patient_id = pt.id)
                        or exists (select 1 from public.patient_import_origin o where o.patient_id = pt.id and length(o.phone_key) in (10, 11))
                        or exists (select 1 from public.ag_public_requests q join public.appointments a on a.id = q.appointment_id
                                    where a.patient_id = pt.id and a.clinic_id = pt.clinic_id and length(private.wa_phone_key(q.phone)) in (10, 11)),
           'whatsapp_connected', exists (select 1 from public.wa_connections w where w.clinic_id = pt.clinic_id and w.status = 'connected'),
           'whatsapp_allowed', coalesce(private.wa_can_attend(pt.clinic_id), false) and private.wa_clinic_entitlement(pt.clinic_id) is not null)
    into v
    from public.patients pt
    join public.clinics c on c.id = pt.clinic_id
    left join public.profiles pr on pr.id = pt.profile_id
    left join public.clinic_comm_settings s on s.clinic_id = pt.clinic_id
   where pt.id = p_patient;
  return v;
end $$;
revoke all on function public.comm_channel_facts(uuid) from public, anon;
grant execute on function public.comm_channel_facts(uuid) to authenticated;

-- E-mail de aviso de um envio: só com envio ligado, endereço e aceite; um por envio. Devolve o registro pendente ou null.
create or replace function private.agreement_notice_email(p_send uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare d public.clinical_agreement_sends; v_email text; v_clinic text; v_name text; v_id uuid;
begin
  select * into d from public.clinical_agreement_sends where id = p_send;
  select lower(nullif(btrim(coalesce(pr.email, '')), '')) into v_email
    from public.patients pt join public.profiles pr on pr.id = pt.profile_id
    join public.clinic_comm_settings s on s.clinic_id = pt.clinic_id and s.email_enabled
   where pt.id = d.patient_id and pt.accepts_email;
  if v_email is null then return null; end if;
  select id into v_id from public.communication_log where ref_id = p_send and channel = 'email';
  if v_id is not null then return v_id; end if;
  select name into v_clinic from public.clinics where id = d.clinic_id;
  v_name := left(coalesce(nullif(btrim(regexp_replace(v_clinic, '\s+', ' ', 'g')), ''), 'sua clínica'), 80);
  insert into public.communication_log (clinic_id, patient_id, channel, source, ref_id, subject, body, to_email, status, administrative, created_by_profile_id)
  values (d.clinic_id, d.patient_id, 'email', 'care', p_send, left('Aviso da ' || v_name, 160),
          'Olá! Há uma novidade da ' || v_name || ' para você no app: https://paciente.vertexa.app.br', v_email, 'pending', true, private.current_profile_id())
  returning id into v_id;
  return v_id;
end $$;
revoke all on function private.agreement_notice_email(uuid) from public, anon, authenticated;

-- Envia: guarda no app (sempre) e diz qual é o próximo canal quando o paciente não usa o app.
create or replace function public.clinical_send_agreements_channels(p_encounter uuid, p_text text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.clinical_agreement_sends; v_notif uuid; f jsonb; v_next text; v_log uuid;
begin
  v_notif := public.clinical_send_agreements(p_encounter, p_text);   -- confere acesso, atendimento finalizado e texto
  select * into d from public.clinical_agreement_sends where notification_id = v_notif;
  if not private.clinic_feature_on(d.clinic_id, 'agreements_channels') then raise exception 'FEATURE_OFF' using errcode = '22023'; end if;
  f := public.comm_channel_facts(d.patient_id);
  insert into public.communication_log (clinic_id, patient_id, channel, source, ref_id, subject, body, status, administrative, created_by_profile_id, finished_at)
  values (d.clinic_id, d.patient_id, 'app', 'care', d.id, 'Combinados da sua consulta', left(btrim(p_text), 2000), 'sent', false, private.current_profile_id(), now());
  if (f ->> 'has_app')::boolean then
    v_next := 'app';
  elsif exists (select 1 from public.clinical_encounters x where x.id = d.encounter_id and x.is_demo) then
    v_next := null;   -- atendimento de demonstração não manda nada para fora
  elsif (f ->> 'whatsapp_connected')::boolean and (f ->> 'whatsapp_allowed')::boolean and (f ->> 'has_phone')::boolean then
    v_next := 'whatsapp';
  else
    v_log := private.agreement_notice_email(d.id);
    if v_log is not null then v_next := 'email'; end if;
  end if;
  return jsonb_build_object('send_id', d.id, 'clinic_id', d.clinic_id, 'clinic_name', f ->> 'clinic_name', 'next', v_next, 'email_log_id', v_log);
end $$;
revoke all on function public.clinical_send_agreements_channels(uuid, text) from public, anon;
grant execute on function public.clinical_send_agreements_channels(uuid, text) to authenticated;

-- Conversa de WhatsApp do paciente daquele envio (cria a partir do telefone do cadastro). O telefone não vem do navegador.
create or replace function public.clinical_agreement_whatsapp_lead(p_send uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.clinical_agreement_sends; l public.wa_leads; v_key text; v_name text;
begin
  select * into d from public.clinical_agreement_sends where id = p_send;
  if not found or not private.clinical_can_access_patient(d.patient_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  perform private.wa_assert(d.clinic_id, false);
  select * into l from public.wa_leads where clinic_id = d.clinic_id and patient_id = d.patient_id order by last_inbound_at desc nulls last limit 1;
  if not found then
    select coalesce(
             (select o.phone_key from public.patient_import_origin o where o.patient_id = d.patient_id and length(o.phone_key) in (10, 11)),
             (select private.wa_phone_key(q.phone) from public.ag_public_requests q join public.appointments a on a.id = q.appointment_id
               where a.patient_id = d.patient_id and a.clinic_id = d.clinic_id and length(private.wa_phone_key(q.phone)) in (10, 11)
               order by q.created_at desc limit 1))
      into v_key;
    if v_key is null then raise exception 'WA_NO_PHONE' using errcode = 'P0002', hint = 'WA_NO_PHONE'; end if;
    -- Telefone que já é de outra conversa (ex.: responsável): usa a conversa sem trocar o paciente ligado a ela.
    select * into l from public.wa_leads where clinic_id = d.clinic_id and phone_key = v_key;
    if not found then
      select pr.full_name into v_name from public.patients pt left join public.profiles pr on pr.id = pt.profile_id where pt.id = d.patient_id;
      insert into public.wa_leads (clinic_id, wa_id, phone_key, display_name, stage, patient_id)
      values (d.clinic_id, '55' || v_key, v_key, v_name, 'virou_paciente', d.patient_id)
      returning * into l;
    end if;
  end if;
  return jsonb_build_object('lead_id', l.id, 'window_open', coalesce(private.wa_window_open(l.last_inbound_at), false));
end $$;
revoke all on function public.clinical_agreement_whatsapp_lead(uuid) from public, anon;
grant execute on function public.clinical_agreement_whatsapp_lead(uuid) to authenticated;

-- Resultado do WhatsApp lido da própria fila (request_id = envio), nunca do que o navegador diz. Falhou de vez: tenta o e-mail.
create or replace function public.clinical_agreement_whatsapp_result(p_send uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.clinical_agreement_sends; o public.wa_outbox; v_status text; v_error text; v_log uuid; v_clinic text;
begin
  select * into d from public.clinical_agreement_sends where id = p_send;
  if not found or not private.clinical_can_access_patient(d.patient_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select * into o from public.wa_outbox where clinic_id = d.clinic_id and request_id = d.id;
  if o.status = 'sent' then
    v_status := 'sent';
  else
    v_status := 'failed';
    -- sem resposta certa da Meta: não repete em outro canal
    v_error := case when o.status in ('uncertain', 'sending', 'pending') then 'Sem confirmação do WhatsApp: confira no celular da clínica.'
                    else left(coalesce(o.error, nullif(btrim(p_reason), ''), 'O WhatsApp não aceitou o envio.'), 300) end;
    if o.id is null or o.status = 'failed' then v_log := private.agreement_notice_email(d.id); end if;
  end if;
  select name into v_clinic from public.clinics where id = d.clinic_id;
  if not exists (select 1 from public.communication_log where ref_id = d.id and channel = 'whatsapp') then
    insert into public.communication_log (clinic_id, patient_id, channel, source, ref_id, subject, body, status, error, administrative, created_by_profile_id, finished_at)
    values (d.clinic_id, d.patient_id, 'whatsapp', 'care', d.id, left('Aviso da ' || v_clinic, 160),
            'Aviso com o link do app, sem dado clínico.', v_status, v_error, true, private.current_profile_id(), now());
  end if;
  return jsonb_build_object('status', v_status, 'error', v_error, 'email_log_id', v_log);
end $$;
revoke all on function public.clinical_agreement_whatsapp_result(uuid, text) from public, anon;
grant execute on function public.clinical_agreement_whatsapp_result(uuid, text) to authenticated;
