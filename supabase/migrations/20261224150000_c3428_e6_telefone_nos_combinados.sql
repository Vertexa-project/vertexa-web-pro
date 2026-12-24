-- Quadro #3428 (entrega 6): os combinados da consulta (entrega 5) passam a usar o telefone da ficha antes dos outros.
-- Resto das duas funções igual a 20261224100100. Depende da coluna patients.phone_key (20261224120000).
-- Reversão: recriar public.comm_channel_facts e public.clinical_agreement_whatsapp_lead de 20261224100100.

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
           'has_phone', pt.phone_key is not null
                        or exists (select 1 from public.wa_leads l where l.clinic_id = pt.clinic_id and l.patient_id = pt.id)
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
             (select pt.phone_key from public.patients pt where pt.id = d.patient_id),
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

insert into public.schema_migration_log (version, filename, description, session)
values ('20261224150000', '20261224150000_c3428_e6_telefone_nos_combinados.sql', 'Quadro #3428 E6: telefone da ficha nos combinados da consulta.', 'C3428-E6')
on conflict (version) do nothing;
