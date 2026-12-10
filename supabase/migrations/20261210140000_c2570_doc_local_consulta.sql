-- Quadro #2570 (D192): o documento ao paciente usa o local da consulta (nome e endereço do local da agenda) e a lista de consultas
-- para escolher não traz consulta cancelada; a busca de paciente da lista de espera não traz paciente removido (conta excluída). Só troca pdoc_context e ag_waitlist_patients; nada muda nas tabelas. Volta: reaplicar a função de 20261210110000.

create or replace function private.pdoc_unit_place(p_unit uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when coalesce(btrim(u.address), '') <> '' then u.name || ' — ' || btrim(u.address) else u.name end
    from public.clinic_units u where u.id = p_unit
$$;
revoke all on function private.pdoc_unit_place(uuid) from public, anon, authenticated;

create or replace function public.pdoc_context(p_patient uuid, p_agenda_appointment uuid default null, p_encounter uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid := private.patient_clinic(p_patient); v_pro uuid; v_pat jsonb; v_prof jsonb; v_cname text; v_addr text; v_event jsonb := null; v_recent jsonb; a record; e record; v_place text;
begin
  if v_clinic is null or private.doc_kind(v_clinic) <> 'clinical' or not private.doc_can_content(v_clinic, p_patient) then raise exception 'forbidden' using errcode = '42501'; end if;
  v_pro := coalesce(private.doc_emitter(v_clinic), private.tpl_my_prof(v_clinic));
  select jsonb_build_object('id', pt.id, 'name', pf.full_name, 'birth_date', pt.birth_date) into v_pat
    from public.patients pt join public.profiles pf on pf.id = pt.profile_id where pt.id = p_patient;
  select c.name into v_cname from public.clinics c where c.id = v_clinic;
  if v_pro is not null then
    select jsonb_build_object('id', pr.id, 'name', pf.full_name, 'registry_number', pr.registry_number, 'specialty', pr.specialty, 'address', d.address, 'phone', d.phone) into v_prof
      from public.professionals pr join public.profiles pf on pf.id = pr.profile_id left join public.professional_doc_profile d on d.professional_id = pr.id where pr.id = v_pro;
    v_addr := v_prof ->> 'address';
  end if;
  if p_agenda_appointment is not null then
    select x.id, x.starts_at, x.ends_at, x.title, private.pdoc_unit_place(x.unit_id) as place into a from public.appointments x where x.id = p_agenda_appointment and x.clinic_id = v_clinic and x.patient_id = p_patient;
    if a.id is null then raise exception 'APPOINTMENT_INVALID' using errcode = '22023'; end if;
    v_event := jsonb_build_object('source', 'agenda', 'agenda_appointment_id', a.id, 'start', a.starts_at, 'end', a.ends_at, 'title', a.title, 'place', a.place);
  elsif p_encounter is not null then
    select x.id, x.started_at, x.ended_at into e from public.clinical_encounters x where x.id = p_encounter and x.clinic_id = v_clinic and x.patient_id = p_patient;
    if e.id is null then raise exception 'ENCOUNTER_INVALID' using errcode = '22023'; end if;
    v_event := jsonb_build_object('source', 'encounter', 'encounter_id', e.id, 'start', e.started_at, 'end', e.ended_at);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'start', r.starts_at, 'end', r.ends_at, 'place', private.pdoc_unit_place(r.unit_id)) order by r.starts_at desc), '[]'::jsonb) into v_recent
    from (select x.id, x.title, x.starts_at, x.ends_at, x.unit_id from public.appointments x where x.clinic_id = v_clinic and x.patient_id = p_patient and x.starts_at <= now() + interval '1 day'
             and coalesce(x.situation, '') not in ('cancelada_profissional', 'cancelada_paciente')
           order by x.starts_at desc limit 15) r;
  return jsonb_build_object('patient', v_pat, 'professional', v_prof, 'clinic_name', v_cname, 'default_place', case when coalesce(v_addr, '') <> '' then v_cname || ' — ' || v_addr else v_cname end,
    'event', v_event, 'recent_appointments', v_recent, 'can_emit', private.doc_emitter(v_clinic) is not null);
end $$;

create or replace function public.ag_waitlist_patients(p_clinic uuid, p_q text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := btrim(coalesce(p_q, ''));
begin
  if not private.ag_can_waitlist(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.full_name) order by x.full_name)
    from (select pt.id, coalesce(pp.full_name, 'Paciente') as full_name
            from public.patients pt left join public.profiles pp on pp.id = pt.profile_id
           where pt.clinic_id = p_clinic and coalesce(pp.status, 'active') <> 'inactive' and (v_q = '' or coalesce(pp.full_name, '') ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%')
             and ((select private.ag_can_manage(p_clinic)) or private.is_common_professional_of_patient(pt.id))
           order by coalesce(pp.full_name, '') limit 20) x), '[]'::jsonb);
end $$;
