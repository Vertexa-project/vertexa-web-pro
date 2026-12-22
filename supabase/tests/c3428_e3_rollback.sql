-- Reversão da 20261222180000_c3428_e3_prontuario_desfecho.sql. Apaga o que foi preenchido no fechamento (faça dump antes).
-- Marcos de retorno já criados ficam no cronograma do paciente.
create or replace function public.clinical_finalize(p_encounter uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.clinical_encounters; r public.clinical_records; v_prof uuid;
begin
  select * into e from public.clinical_encounters where id = p_encounter for update;
  if not found or not private.clinical_can_access_patient(e.patient_id) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if e.status <> 'rascunho' then raise exception 'ENCOUNTER_NOT_READY' using errcode = '22023'; end if;
  select * into r from public.clinical_records where encounter_id = p_encounter for update;
  v_prof := private.clinical_current_professional(e.clinic_id);
  update public.clinical_encounters
     set status = 'finalizado', finalized_at = now(), finalized_by = v_prof, final_fields = r.fields,
         ended_at = coalesce(ended_at, now()), audio_delete_after = now() + interval '30 days'
   where id = p_encounter;
  insert into public.clinical_record_versions (encounter_id, clinic_id, action, after_value, actor_professional_id)
  values (p_encounter, e.clinic_id, 'finalize', r.fields, v_prof);
end $$;

create or replace function public.guide_patient_facts(p_patient uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_clinic uuid; v_pt public.patients%rowtype; v_name text; v_email text; v_phone text; v_cpf text;
  v_peso jsonb; v_ret jsonb; v_contact text; v_texto jsonb; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not private.guide_can_use(p_patient) then raise exception 'forbidden' using errcode = '42501', hint = 'GUIDE_FORBIDDEN'; end if;
  v_clinic := private.patient_clinic(p_patient);
  select * into v_pt from public.patients where id = p_patient;
  select pr.full_name, pr.email into v_name, v_email from public.profiles pr where pr.id = v_pt.profile_id;
  select o.phone, o.cpf_key into v_phone, v_cpf from public.patient_import_origin o where o.patient_id = p_patient;

  -- peso de referência: pesagem mais recente válida (20 a 400 kg), do app ou da avaliação clínica
  select jsonb_build_object('kg', w.kg, 'data', w.d::text) into v_peso
    from (select weight_kg as kg, (measured_at at time zone 'America/Sao_Paulo')::date as d, measured_at as t from public.weight_logs where patient_id = p_patient
          union all
          select weight, assessed_at, assessed_at::timestamptz from public.body_assessments where patient_id = p_patient) w
   where w.kg between 20 and 400 order by w.t desc limit 1;

  -- próximo retorno: o mais próximo entre a agenda (consulta futura não desmarcada) e o cronograma (marco planejado de consulta/avaliação)
  select jsonb_build_object('data', r.d::text, 'titulo', r.t, 'origem', r.o) into v_ret
    from (select (a.starts_at at time zone 'America/Sao_Paulo')::date as d, a.title as t, 'agenda' as o, a.starts_at as s
            from public.appointments a
           where a.patient_id = p_patient and a.starts_at > now() and a.status <> 'desmarcado' and a.canceled_at is null
          union all
          select m.due_on, m.title, 'cronograma', m.due_on::timestamptz
            from public.care_milestones m
           where m.patient_id = p_patient and m.status = 'planned' and m.kind in ('consult', 'assessment') and m.due_on >= v_today) r
   order by r.s limit 1;

  select display_phone into v_contact from public.wa_connections where clinic_id = v_clinic and status = 'connected';

  select coalesce(jsonb_agg(jsonb_build_object('data', e.d, 'tipo', 'Consulta', 'texto', e.t) order by e.d desc), '[]'::jsonb) into v_texto
    from (select to_char(coalesce(ce.finalized_at, ce.started_at) at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as d, private.guide_flat(ce.final_fields) as t
            from public.clinical_encounters ce
           where ce.patient_id = p_patient and ce.status = 'finalizado'
           order by coalesce(ce.finalized_at, ce.started_at) desc limit 3) e
   where coalesce(e.t, '') <> '';
  if coalesce(btrim(v_pt.goal), '') <> '' then
    v_texto := v_texto || jsonb_build_array(jsonb_build_object('data', v_today::text, 'tipo', 'Objetivo', 'texto', v_pt.goal));
  end if;

  return jsonb_build_object(
    'clinic_id', v_clinic,
    'paciente', jsonb_build_object(
      'idade', case when v_pt.birth_date is not null and v_pt.birth_date <= v_today then extract(year from age(v_today, v_pt.birth_date))::int else null end,
      'sexo', case when lower(coalesce(v_pt.sex, '')) in ('f', 'fem', 'feminino', 'female', 'mulher') then 'f'
                   when lower(coalesce(v_pt.sex, '')) in ('m', 'masc', 'masculino', 'male', 'homem') then 'm' else null end),
    'identidade', jsonb_build_object('nome', v_name, 'email', v_email, 'telefone', v_phone, 'nascimento', v_pt.birth_date::text, 'documento', v_cpf, 'endereco', null),
    'peso', v_peso,
    'medicamentos', private.guide_meds(p_patient),
    'retorno', v_ret,
    'contato', jsonb_build_object('telefone', v_contact),
    'texto_clinico', v_texto);
end $$;

drop trigger if exists clinical_encounter_link_appointment on public.clinical_encounters;
drop function if exists public.agenda_pending_outcomes(uuid), public.clinical_link_appointment(uuid, uuid), public.clinical_closing_save(uuid, jsonb),
  public.clinic_feature_set(uuid, text, boolean);
drop table if exists public.clinical_encounter_items, public.clinic_features;
drop function if exists private.clinical_items_guard(), private.clinical_encounter_link_appointment(), private.outcome_since(),
  private.clinic_feature_on(uuid, text), private.clinical_patient_fields(jsonb, jsonb);
alter table public.care_milestones drop column if exists encounter_id;
alter table public.clinical_encounters drop column if exists appointment_id, drop column if exists return_in_days,
  drop column if exists return_on, drop column if exists no_exams;
delete from public.schema_migration_log where version = '20261222180000';
