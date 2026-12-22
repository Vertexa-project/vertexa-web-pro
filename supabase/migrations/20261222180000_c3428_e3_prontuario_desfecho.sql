-- =====================================================================================
-- Quadro #3428 · Entrega 3 — opção por clínica, fechamento estruturado da consulta (C05), desfecho da consulta (C06) e
-- hipótese fora de documento do paciente. NÃO APLICADA: arquivo para revisão/aplicação posterior.
--
-- NOVO: clinic_features (genérica; chave desta entrega 'structured_closing', nasce desligada: nenhuma linha é criada),
--   clinical_encounter_items (diagnóstico | hipótese | conduta), colunas em clinical_encounters (appointment_id,
--   return_in_days, return_on, no_exams) e em care_milestones (encounter_id).
--   RPCs: clinic_feature_set, clinical_closing_save, clinical_link_appointment, agenda_pending_outcomes.
--   Alterados (create or replace): clinical_finalize (exige retorno e exames só com a opção ligada) e
--   guide_patient_facts (o texto do prontuário que vai ao guia do paciente sai sem hipóteses, em todas as clínicas).
-- Nenhuma consulta, atendimento ou marco existente é alterado.
--
-- Reversão: supabase/tests/c3428_e3_rollback.sql (provada em scripts/c3428-e3-sql-proof.sh).
-- =====================================================================================

-- ───────────────────────── 1) Opção por clínica
create table if not exists public.clinic_features (
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  feature_key text not null check (feature_key ~ '^[a-z][a-z0-9_]{2,59}$'),
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by_profile_id uuid references public.profiles(id) on delete set null,
  primary key (clinic_id, feature_key)
);
alter table public.clinic_features enable row level security;
revoke all on public.clinic_features from public, anon, authenticated;
grant select on public.clinic_features to authenticated;
drop policy if exists clinic_features_select on public.clinic_features;
create policy clinic_features_select on public.clinic_features for select to authenticated using (private.is_clinic_staff(clinic_id));

create or replace function private.clinic_feature_on(p_clinic uuid, p_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select f.enabled from public.clinic_features f where f.clinic_id = p_clinic and f.feature_key = p_key), false)
$$;
revoke all on function private.clinic_feature_on(uuid, text) from public, anon, authenticated;

create or replace function public.clinic_feature_set(p_clinic uuid, p_key text, p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.current_profile_id() is null or not coalesce(private.is_clinic_admin(p_clinic), false) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  insert into public.clinic_features (clinic_id, feature_key, enabled, updated_at, updated_by_profile_id)
  values (p_clinic, p_key, coalesce(p_enabled, false), now(), private.current_profile_id())
  on conflict (clinic_id, feature_key) do update
     set enabled = excluded.enabled, updated_at = now(), updated_by_profile_id = excluded.updated_by_profile_id;
end $$;

-- ───────────────────────── 2) Fechamento da consulta
alter table public.clinical_encounters
  add column if not exists appointment_id uuid references public.appointments(id) on delete set null,
  add column if not exists return_in_days int check (return_in_days in (30, 60, 90)),
  add column if not exists return_on date,
  add column if not exists no_exams boolean not null default false;
create index if not exists clinical_encounters_appointment_idx on public.clinical_encounters (appointment_id) where appointment_id is not null;

create table if not exists public.clinical_encounter_items (
  id uuid primary key default gen_random_uuid(),
  encounter_id uuid not null references public.clinical_encounters(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete restrict,
  kind text not null check (kind in ('diagnostico', 'hipotese', 'conduta')),
  position int not null,
  text text not null check (char_length(btrim(text)) between 1 and 500),
  cid text check (cid is null or char_length(cid) <= 12),
  patient_visible boolean not null default false,
  created_at timestamptz not null default now(),
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  unique (encounter_id, kind, position)
);
-- mesma regra de leitura do prontuário; escrita só pela RPC
alter table public.clinical_encounter_items enable row level security;
revoke all on public.clinical_encounter_items from public, anon, authenticated;
grant select on public.clinical_encounter_items to authenticated;
drop policy if exists clinical_encounter_items_select on public.clinical_encounter_items;
create policy clinical_encounter_items_select on public.clinical_encounter_items for select to authenticated
  using (private.clinical_can_access_encounter(encounter_id));

create or replace function private.clinical_items_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  select status into v_status from public.clinical_encounters where id = case when tg_op = 'DELETE' then old.encounter_id else new.encounter_id end;
  if v_status = 'finalizado' then raise exception 'ENCOUNTER_FINALIZED' using errcode = '22023'; end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke all on function private.clinical_items_guard() from public, anon, authenticated;
drop trigger if exists clinical_items_guard on public.clinical_encounter_items;
create trigger clinical_items_guard before insert or update or delete on public.clinical_encounter_items
  for each row execute function private.clinical_items_guard();

-- p_data: {diagnoses:[{text,cid}], hypotheses:[{text,cid,visible}], conducts:[{text}], no_exams, return_in_days, return_on}
create or replace function public.clinical_closing_save(p_encounter uuid, p_data jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.clinical_encounters; v_days int; v_on date; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
        v_kind text; v_key text; v_item jsonb; v_pos int; v_text text; v_cid text;
begin
  select * into e from public.clinical_encounters where id = p_encounter for update;
  if not found or not private.clinical_can_access_patient(e.patient_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if not private.clinic_feature_on(e.clinic_id, 'structured_closing') then raise exception 'FEATURE_OFF' using errcode = '22023'; end if;
  if e.status in ('finalizado', 'cancelado') then raise exception 'ENCOUNTER_NOT_EDITABLE' using errcode = '22023'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception 'INVALID_CLOSING' using errcode = '22023'; end if;
  begin
    v_days := nullif(p_data ->> 'return_in_days', '')::int;
    v_on := nullif(p_data ->> 'return_on', '')::date;
  exception when others then raise exception 'INVALID_RETURN' using errcode = '22023';
  end;
  if (v_days is not null and (v_days not in (30, 60, 90) or v_on is not null))
     or (v_on is not null and (v_on < v_today or v_on > v_today + 365)) then
    raise exception 'INVALID_RETURN' using errcode = '22023';
  end if;

  delete from public.clinical_encounter_items where encounter_id = e.id;
  foreach v_kind in array array['diagnostico', 'hipotese', 'conduta'] loop
    v_key := case v_kind when 'diagnostico' then 'diagnoses' when 'hipotese' then 'hypotheses' else 'conducts' end;
    if jsonb_typeof(coalesce(p_data -> v_key, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_data -> v_key, '[]'::jsonb)) > 30 then
      raise exception 'INVALID_CLOSING' using errcode = '22023';
    end if;
    v_pos := 0;
    for v_item in select value from jsonb_array_elements(coalesce(p_data -> v_key, '[]'::jsonb)) loop
      v_text := btrim(coalesce(v_item ->> 'text', ''));
      v_cid := case when v_kind = 'conduta' then null else nullif(upper(btrim(coalesce(v_item ->> 'cid', ''))), '') end;
      if v_text = '' then continue; end if;
      if char_length(v_text) > 500 or char_length(coalesce(v_cid, '')) > 12 then raise exception 'INVALID_CLOSING' using errcode = '22023'; end if;
      v_pos := v_pos + 1;
      insert into public.clinical_encounter_items (encounter_id, clinic_id, kind, position, text, cid, patient_visible, created_by_profile_id)
      values (e.id, e.clinic_id, v_kind, v_pos, v_text, v_cid,
              v_kind = 'hipotese' and coalesce(v_item -> 'visible', 'false'::jsonb) = 'true'::jsonb, private.current_profile_id());
    end loop;
  end loop;
  update public.clinical_encounters
     set return_in_days = v_days, return_on = v_on, no_exams = coalesce(p_data -> 'no_exams', 'false'::jsonb) = 'true'::jsonb
   where id = e.id;
end $$;

-- marco de retorno gerado pelo fechamento (um por atendimento); interno, sem aviso ao paciente
alter table public.care_milestones
  add column if not exists encounter_id uuid references public.clinical_encounters(id) on delete set null;
create unique index if not exists care_milestones_encounter_uq on public.care_milestones (encounter_id) where encounter_id is not null;

create or replace function public.clinical_finalize(p_encounter uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.clinical_encounters; r public.clinical_records; v_prof uuid; v_on boolean; v_has_exams boolean := false;
        v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_due date; v_sched uuid; v_start date; v_pos int;
begin
  select * into e from public.clinical_encounters where id = p_encounter for update;
  if not found or not private.clinical_can_access_patient(e.patient_id) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if e.status <> 'rascunho' then raise exception 'ENCOUNTER_NOT_READY' using errcode = '22023'; end if;
  v_on := private.clinic_feature_on(e.clinic_id, 'structured_closing');
  if v_on then
    v_due := coalesce(e.return_on, v_today + e.return_in_days);
    if v_due is null or v_due < v_today then raise exception 'RETURN_REQUIRED' using errcode = '22023'; end if;
    select exists (select 1 from public.clinical_documents d
                    where d.encounter_id = e.id and d.doc_type = 'exames'
                      and not exists (select 1 from public.clinical_document_marks m where m.document_id = d.id and m.kind = 'invalidated'))
      into v_has_exams;
    if not v_has_exams and not e.no_exams then raise exception 'EXAMS_REQUIRED' using errcode = '22023'; end if;
  end if;
  select * into r from public.clinical_records where encounter_id = p_encounter for update;
  v_prof := private.clinical_current_professional(e.clinic_id);
  update public.clinical_encounters
     set status = 'finalizado', finalized_at = now(), finalized_by = v_prof, final_fields = r.fields,
         ended_at = coalesce(ended_at, now()), audio_delete_after = now() + interval '30 days',
         return_on = case when v_on then v_due else return_on end,
         no_exams = case when v_has_exams then false else no_exams end
   where id = p_encounter;
  insert into public.clinical_record_versions (encounter_id, clinic_id, action, after_value, actor_professional_id)
  values (p_encounter, e.clinic_id, 'finalize', r.fields, v_prof);

  if v_on and not e.is_demo then
    select id, start_date into v_sched, v_start from public.care_schedules where patient_id = e.patient_id and status <> 'discharged';
    if v_sched is null then
      insert into public.care_schedules (clinic_id, patient_id, start_date, created_by_profile_id)
      values (e.clinic_id, e.patient_id, v_today, private.current_profile_id()) returning id, start_date into v_sched, v_start;
    end if;
    select coalesce(max(position), 0) + 1 into v_pos from public.care_milestones where schedule_id = v_sched;
    insert into public.care_milestones (schedule_id, clinic_id, patient_id, position, day_offset, title, kind, due_on, original_due_on, encounter_id)
    values (v_sched, e.clinic_id, e.patient_id, v_pos, least(greatest(v_due - v_start, 0), 365), 'Consulta de retorno', 'consult', v_due, v_due, e.id);
  end if;
end $$;

-- ───────────────────────── 3) Atendimento ↔ consulta da agenda
create or replace function private.clinical_encounter_link_appointment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.appointment_id is null then
    select a.id into new.appointment_id from public.appointments a
     where a.clinic_id = new.clinic_id and a.patient_id = new.patient_id and a.type in ('consulta', 'retorno')
       and a.situation in ('agendada', 'confirmada', 'em_consulta', 'realizada')
       and (a.starts_at at time zone 'America/Sao_Paulo')::date = (new.started_at at time zone 'America/Sao_Paulo')::date
       and not exists (select 1 from public.clinical_encounters x where x.appointment_id = a.id and x.status <> 'cancelado')
     order by (a.professional_id is not distinct from new.professional_id) desc, abs(extract(epoch from (a.starts_at - new.started_at)))
     limit 1;
  end if;
  return new;
end $$;
revoke all on function private.clinical_encounter_link_appointment() from public, anon, authenticated;
drop trigger if exists clinical_encounter_link_appointment on public.clinical_encounters;
create trigger clinical_encounter_link_appointment before insert on public.clinical_encounters
  for each row execute function private.clinical_encounter_link_appointment();

-- prontuário aberto depois, a partir da pendência do Hoje
create or replace function public.clinical_link_appointment(p_encounter uuid, p_appointment uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.clinical_encounters;
begin
  select * into e from public.clinical_encounters where id = p_encounter for update;
  if not found or not private.clinical_can_access_patient(e.patient_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if not exists (select 1 from public.appointments a where a.id = p_appointment and a.clinic_id = e.clinic_id and a.patient_id = e.patient_id) then
    raise exception 'INVALID_APPOINTMENT' using errcode = '22023';
  end if;
  update public.clinical_encounters set appointment_id = p_appointment where id = p_encounter;
end $$;

-- ───────────────────────── 4) Desfecho: consultas passadas do profissional
-- Corte: consultas anteriores a esta data não são cobradas (a base importada e o que veio antes ficam como estão).
create or replace function private.outcome_since() returns date language sql immutable set search_path = '' as $$ select date '2026-12-22' $$;
revoke all on function private.outcome_since() from public, anon, authenticated;

create or replace function public.agenda_pending_outcomes(p_clinic uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_prof uuid := private.clinical_current_professional(p_clinic); v_admin boolean := coalesce(private.is_clinic_admin(p_clinic), false);
        v_from timestamptz := private.outcome_since()::timestamp at time zone 'America/Sao_Paulo';
        v_to timestamptz := (now() at time zone 'America/Sao_Paulo')::date::timestamp at time zone 'America/Sao_Paulo';
        v_out jsonb; v_rec jsonb;
begin
  if v_prof is null or not private.clinical_is_team_of_clinic(p_clinic) or (not v_admin and private.tpl_blocked_role(p_clinic, v_prof)) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if not private.clinic_feature_on(p_clinic, 'structured_closing') then
    return jsonb_build_object('enabled', false, 'outcomes', '[]'::jsonb, 'records', '[]'::jsonb);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'patient_id', x.patient_id, 'patient_name', x.name, 'starts_at', x.starts_at) order by x.starts_at), '[]'::jsonb)
    into v_out
    from (select a.id, a.patient_id, a.starts_at, coalesce(pf.full_name, 'Paciente') as name
            from public.appointments a
            join public.patients pt on pt.id = a.patient_id
            left join public.profiles pf on pf.id = pt.profile_id
           where a.clinic_id = p_clinic and a.situation in ('agendada', 'confirmada', 'em_consulta')
             and a.type in ('consulta', 'retorno') and a.origin <> 'importacao'
             and a.starts_at >= v_from and a.starts_at < v_to
             and (a.professional_id = v_prof or (a.professional_id is null and v_admin))
           order by a.starts_at limit 100) x;

  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'patient_id', x.patient_id, 'patient_name', x.name, 'starts_at', x.starts_at,
                                               'encounter_id', x.encounter_id) order by x.starts_at), '[]'::jsonb)
    into v_rec
    from (select a.id, a.patient_id, a.starts_at, coalesce(pf.full_name, 'Paciente') as name, d.id as encounter_id
            from public.appointments a
            join public.patients pt on pt.id = a.patient_id
            left join public.profiles pf on pf.id = pt.profile_id
            left join lateral (select e.id from public.clinical_encounters e
                                where e.appointment_id = a.id and e.status not in ('finalizado', 'cancelado')
                                order by e.started_at desc limit 1) d on true
           where a.clinic_id = p_clinic and a.situation = 'realizada'
             and a.type in ('consulta', 'retorno') and a.origin <> 'importacao'
             and a.starts_at >= v_from and a.starts_at < v_to
             and (a.professional_id = v_prof or (a.professional_id is null and v_admin))
             and private.clinical_can_access_patient(a.patient_id)
             and not exists (select 1 from public.clinical_encounters e
                              where e.patient_id = a.patient_id and e.status = 'finalizado'
                                and (e.appointment_id = a.id
                                     or (e.appointment_id is null
                                         and (e.started_at at time zone 'America/Sao_Paulo')::date = (a.starts_at at time zone 'America/Sao_Paulo')::date)))
           order by a.starts_at limit 100) x;

  return jsonb_build_object('enabled', true, 'outcomes', v_out, 'records', v_rec);
end $$;

-- ───────────────────────── 5) Hipótese não entra no texto que vai ao paciente (todas as clínicas)
create or replace function private.clinical_patient_fields(p_snapshot jsonb, p_fields jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(f.key, f.value), '{}'::jsonb)
    from jsonb_each(case when jsonb_typeof(p_fields) = 'object' then p_fields else '{}'::jsonb end) f
   where split_part(f.key, '.', 1) <> 'avaliacao'
     and f.key !~* '(hip[oó]tese|impressao_clinica)'
     and not exists (select 1 from jsonb_array_elements(coalesce(p_snapshot -> 'sections', '[]'::jsonb)) s
                       cross join lateral jsonb_array_elements(coalesce(s -> 'fields', '[]'::jsonb)) d
                      where (s ->> 'id') || '.' || (d ->> 'id') = f.key
                        and (d ->> 'nature' = 'hipotese' or coalesce(d ->> 'label', '') ~* 'hip[oó]tese'))
$$;
revoke all on function private.clinical_patient_fields(jsonb, jsonb) from public, anon, authenticated;

-- [guide_patient_facts:inicio] (igual à 20261217150000, só o texto do prontuário muda)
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
    from (select to_char(coalesce(ce.finalized_at, ce.started_at) at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as d, private.guide_flat(private.clinical_patient_fields(ce.template_snapshot, ce.final_fields)) as t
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
revoke all on function public.guide_patient_facts(uuid) from public, anon;
grant execute on function public.guide_patient_facts(uuid) to authenticated;
-- [guide_patient_facts:fim]

-- ───────────────────────── grants
do $$
declare f text;
begin
  foreach f in array array['clinic_feature_set(uuid,text,boolean)', 'clinical_closing_save(uuid,jsonb)', 'clinical_finalize(uuid)',
                           'clinical_link_appointment(uuid,uuid)', 'agenda_pending_outcomes(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

delete from public.schema_migration_log where version = '20261222180000';
insert into public.schema_migration_log (version, filename, description, session)
values ('20261222180000', '20261222180000_c3428_e3_prontuario_desfecho.sql',
        'Quadro #3428 E3: opção por clínica (clinic_features), fechamento estruturado da consulta, desfecho no Hoje e hipótese fora de documento do paciente.',
        'C3428-E3');
