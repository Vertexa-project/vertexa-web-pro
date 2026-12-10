-- =====================================================================================
-- Quadro #2570 · Ajustes da revisão D196 sobre a E3 (página pública), a E4 (teleconsulta) e a E6 (relatórios).  NÃO APLICADA: arquivo para revisão/aplicação posterior.
-- As migrações 150000, 160000 e 170000 já estão em produção e NÃO são editadas: esta só recria funções (create or replace), é idempotente e não toca em dados.
--
--   1) Nome de quem pediu pela página pública (ag_public_requests.name) quando a consulta ainda não tem paciente ligado:
--        ag_report_list (lista do relatório, planilha, CSV e PDF) e ag_agenda_list (Agenda e cartão da Recepção/Gestor) deixam de mostrar "Paciente"/vazio.
--        Paciente ligado continua mandando; sem solicitante e sem paciente segue "Paciente" (relatório) ou nulo (Agenda).
--   2) Descartar o pedido (ag_public_request_set 'descartado') cancela a consulta pelo caminho existente (ag_set_situation → 'cancelada_profissional',
--        com histórico e carimbo de quem/quando) na MESMA transação; o horário volta a ficar livre na página e sai de "ainda vão acontecer".
--        Só cancela consulta ainda 'agendada' ou 'confirmada'; consulta em andamento, realizada, faltou ou já cancelada só tem o pedido marcado.
--   3) pb_get só lista local (ativo, com marcação online) que tenha ao menos um serviço online com profissional clínico ativo e, para esse local, uma faixa
--        ativa em ag_availability. Regra real de ag_free_unit: faixa com unit_id do local vale para ele; faixa SEM unit_id vale só para o local principal ativo.
--
-- Reversão: recriar as três funções com as definições das migrações 20261204170000 (ag_agenda_list), 20261210150000 (pb_get, ag_public_request_set) e 20261210170000 (ag_report_list).
-- =====================================================================================

-- ───────────────────────── 1) Nome do solicitante onde hoje aparece "Paciente"/vazio
create or replace function public.ag_report_list(p_clinic uuid, p_from date, p_to date, p_unit uuid default null, p_professional uuid default null, p_limit int default 20000) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_vals boolean; v_lim int := least(greatest(coalesce(p_limit, 20000), 1), 20000); r jsonb; v_n int;
begin
  if not private.ag_report_can_view(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then raise exception 'INVALID_RANGE' using errcode = '22023'; end if;
  v_vals := private.ag_report_can_values(p_clinic);
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'starts_at', x.starts_at, 'patient_name', x.patient_name, 'unit_name', x.unit_name, 'service_name', x.service_name,
           'situation', x.situation, 'value_cents', case when v_vals then x.price_cents end) order by x.starts_at, x.id), '[]'::jsonb), count(*)
    into r, v_n
    from (select b.id, b.starts_at, coalesce(pp.full_name, rq.name, 'Paciente') as patient_name, coalesce(b.unit_name, 'Sem local') as unit_name, coalesce(b.service_name, 'Sem serviço') as service_name,
                 b.situation, b.price_cents
            from private.ag_report_rows(p_clinic, p_from, p_to, p_unit, p_professional) b
            left join public.patients pt on pt.id = b.patient_id left join public.profiles pp on pp.id = pt.profile_id
            left join public.ag_public_requests rq on rq.appointment_id = b.id and rq.clinic_id = p_clinic
           order by b.starts_at, b.id limit v_lim + 1) x;
  return jsonb_build_object('can_values', v_vals, 'truncated', v_n > v_lim,
    'rows', case when v_n > v_lim then (select coalesce(jsonb_agg(e), '[]'::jsonb) from (select e from jsonb_array_elements(r) with ordinality t(e, i) where i <= v_lim order by i) z) else r end);
end $$;

create or replace function public.ag_agenda_list(p_clinic uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.ag_can_manage(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(a) || jsonb_build_object('patient_name', coalesce(pp.full_name, rq.name), 'professional_name', pf.full_name) order by a.starts_at)
    from public.appointments a
    left join public.patients pt on pt.id = a.patient_id left join public.profiles pp on pp.id = pt.profile_id
    left join public.ag_public_requests rq on rq.appointment_id = a.id and a.patient_id is null
    left join public.professionals pr on pr.id = a.professional_id left join public.profiles pf on pf.id = pr.profile_id
   where a.clinic_id = p_clinic and a.starts_at >= p_from and a.starts_at < p_to), '[]'::jsonb);
end $$;

-- ───────────────────────── 2) Descartar o pedido cancela a consulta e libera o horário
create or replace function public.ag_public_request_set(p_appointment uuid, p_status text, p_patient uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.ag_public_requests; v_sit text; v_canceled boolean := false;
begin
  select * into r from public.ag_public_requests where appointment_id = p_appointment for update;
  if r.id is null then raise exception 'REQUEST_NOT_FOUND' using errcode = 'P0002'; end if;
  if not private.ag_can_manage(r.clinic_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_status is null or p_status not in ('novo','cadastrado','descartado') then raise exception 'INVALID_REQUEST' using errcode = '22023'; end if;
  if p_patient is not null and not exists (select 1 from public.patients pt where pt.id = p_patient and pt.clinic_id = r.clinic_id) then raise exception 'INVALID_REQUEST' using errcode = '22023'; end if;
  update public.ag_public_requests set status = p_status, patient_id = coalesce(p_patient, patient_id), handled_by_profile_id = private.current_profile_id(), handled_at = now() where id = r.id;
  if p_patient is not null then update public.appointments set patient_id = p_patient where id = p_appointment and patient_id is null; end if;
  if p_status = 'descartado' then
    -- mesma transação: se o cancelamento falhar, o pedido também volta ao que era
    select a.situation into v_sit from public.appointments a where a.id = p_appointment;
    if v_sit in ('agendada','confirmada') then
      perform public.ag_set_situation(p_appointment, 'cancelada_profissional', 'Pedido da página pública descartado');
      v_canceled := true;
    end if;
  end if;
  return jsonb_build_object('status', p_status, 'patient_id', coalesce(p_patient, r.patient_id), 'appointment_canceled', v_canceled);
end $$;

-- ───────────────────────── 3) pb_get: só locais com serviço online e disponibilidade configurada
create or replace function public.pb_get(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_clinic uuid := private.pb_clinic(p_slug); c public.ag_settings;
begin
  if v_clinic is null then return jsonb_build_object('available', false); end if;
  c := private.ag_cfg(v_clinic);
  return jsonb_build_object('available', true,
    'clinic', (select jsonb_build_object('name', cl.name) from public.clinics cl where cl.id = v_clinic),
    'notice', c.patient_notice,
    'rules', jsonb_build_object('min_notice_hours', c.min_notice_hours, 'max_window_days', c.max_window_days),
    'units', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name, 'address', u.address, 'is_telemedicine', u.is_telemedicine, 'notice', coalesce(u.patient_notice, c.patient_notice))
                                         order by u.is_primary desc, u.name)
                         from public.clinic_units u
                        where u.clinic_id = v_clinic and u.is_active and u.online_booking
                          and exists (select 1
                                        from public.ag_availability b
                                        join public.ag_service_professionals sp on sp.professional_id = b.professional_id
                                        join public.ag_services a on a.service_id = sp.service_id and a.online_enabled
                                        join public.fin_services s on s.id = sp.service_id and s.clinic_id = v_clinic and s.is_active
                                       where b.clinic_id = v_clinic and b.is_active
                                         and (b.unit_id = u.id or (b.unit_id is null and u.is_primary))      -- faixa sem local vale só para o principal (regra de ag_free_unit)
                                         and private.ag_pro_clinic(sp.professional_id) = v_clinic and private.ag_is_clinical(sp.professional_id))), '[]'::jsonb),
    'services', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'duration_min', a.duration_min) order by s.name)
                            from public.fin_services s join public.ag_services a on a.service_id = s.id
                           where s.clinic_id = v_clinic and s.is_active and a.online_enabled
                             and exists (select 1 from public.ag_service_professionals sp where sp.service_id = s.id and private.ag_is_clinical(sp.professional_id))), '[]'::jsonb));
end $$;

-- ───────────────────────── 4) Permissões (as mesmas das migrações anteriores)
revoke all on function public.ag_report_list(uuid, date, date, uuid, uuid, int), public.ag_agenda_list(uuid, timestamptz, timestamptz), public.ag_public_request_set(uuid, text, uuid), public.pb_get(text) from public, anon, authenticated;
grant execute on function public.ag_report_list(uuid, date, date, uuid, uuid, int), public.ag_agenda_list(uuid, timestamptz, timestamptz), public.ag_public_request_set(uuid, text, uuid) to authenticated;
grant execute on function public.pb_get(text) to anon, authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261210180000', '20261210180000_c2570_d196_ajustes.sql',
  'Quadro #2570 D196: nome de quem pediu pela pagina publica no relatorio (ag_report_list) e na Agenda (ag_agenda_list); descartar o pedido cancela a consulta (cancelada_profissional, com historico) e libera o horario; '
  'pb_get so lista local com servico online e disponibilidade. Apenas create or replace de funcoes; idempotente.',
  'C2570-D196')
on conflict (version) do nothing;
