-- =====================================================================================
-- Quadro #2570 · Entrega 2 — Agenda completa (no lugar da Doctoralia).  NÃO APLICADA: arquivo para revisão/aplicação posterior.
--
-- O que muda (aditivo; a agenda existente `appointments` e a autoagenda da E7 continuam sendo A agenda):
--   1) LOCAIS: o local de atendimento é a unidade da clínica (public.clinic_units), sem tabela nova. A unidade ganha endereço, "é teleconsulta",
--      "aparece para o paciente marcar pelo app" e orientações ao paciente próprias. A consulta já tem unit_id (E7); a disponibilidade por local já
--      existe em ag_availability.unit_id. Só locais liberados para marcação online entram nos horários que o paciente vê.
--   2) SITUAÇÃO DA CONSULTA (coluna nova `situation`): agendada · confirmada · em_consulta · realizada · faltou · cancelada_profissional · cancelada_paciente.
--      A coluna antiga `status` (confirmado | pendente | desmarcado) CONTINUA e é mantida em par pelo banco (gatilho trg_appointments_00_situation),
--      para quem a lê hoje não quebrar (RPCs my_agenda_*, secretary_queue, A1 pré-consulta, lembretes c2055-ag-reminders, EXCLUDE de conflito, financeiro,
--      app do paciente): agendada→pendente · cancelada_*→desmarcado · demais→confirmado. Escrever só o status antigo também continua valendo
--      (confirmado→confirmada, pendente→agendada, desmarcado→cancelada_paciente/profissional conforme quem cancelou). Quem/quando: situation_by/at
--      e o histórico ag_situation_log (gatilho, então vale para qualquer caminho: painel, app do paciente, RPC).
--   3) LISTA DE ESPERA: ag_waitlist (paciente + serviço + local + preferência de dias/período + observação). Ao cancelar ou marcar falta, ag_set_situation
--      devolve quem está na lista para aquele serviço/local; ag_waitlist_schedule marca a partir da lista. Só por RPC.
--   4) ORIENTAÇÕES AO PACIENTE: texto por clínica (ag_settings.patient_notice) ou por local (clinic_units.patient_notice, vale o do local). Com texto
--      cadastrado, my_agenda_book só reserva com p_accept_notice = true (erro NOTICE_REQUIRED) e grava o aceite na consulta (notice_accepted_at/text).
--
-- Acesso (padrão c2055): Admin/Gestor/Recepção operam a agenda (private.ag_can_manage); o profissional clínico opera a lista de espera e a situação das
-- consultas que são dele ou de pacientes vinculados; Financeiro e Estoque não acessam; paciente nunca vê lista de espera nem dado de outro paciente.
--
-- Reversão: drop trigger trg_appointments_00_situation / trg_appointments_zz_situation_log em appointments; drop function public.ag_set_situation,
-- ag_appointment_history, ag_waitlist_*, ag_list_locations, ag_save_location, ag_set_notice e private.ag_can_waitlist/ag_can_touch/ag_waitlist_match/
-- ag_status_of/ag_sit_of/tg_appointments_*situation*; drop table ag_waitlist, ag_situation_log; drop das colunas novas em appointments, clinic_units e
-- ag_settings. (As funções my_agenda_* e ag_free_unit voltam copiando a versão de 20261204170000_c2055_e7_autoagenda.sql.)
-- =====================================================================================

-- ───────────────────────── 1) Locais = unidades da clínica
alter table public.clinic_units add column if not exists address text;
alter table public.clinic_units add column if not exists is_telemedicine boolean not null default false;
alter table public.clinic_units add column if not exists online_booking boolean not null default true;
alter table public.clinic_units add column if not exists patient_notice text;
alter table public.ag_settings add column if not exists patient_notice text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'clinic_units_address_len') then
    alter table public.clinic_units add constraint clinic_units_address_len check (address is null or char_length(address) <= 200);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'clinic_units_notice_len') then
    alter table public.clinic_units add constraint clinic_units_notice_len check (patient_notice is null or char_length(patient_notice) <= 1500);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ag_settings_notice_len') then
    alter table public.ag_settings add constraint ag_settings_notice_len check (patient_notice is null or char_length(patient_notice) <= 1500);
  end if;
end $$;

-- o retorno de ag_cfg é uma linha de ag_settings: ganhou a coluna nova
create or replace function private.ag_cfg(p_clinic uuid) returns public.ag_settings
language sql stable security definer set search_path = '' as $$
  select p_clinic, coalesce(s.self_booking_enabled, false), coalesce(s.confirm_mode, 'recepcao'), coalesce(s.min_notice_hours, 12), coalesce(s.max_window_days, 60),
         coalesce(s.cancel_notice_hours, 24), coalesce(s.reminder_enabled, false), coalesce(s.reminder_hours, 24), coalesce(s.slot_step_min, 30), s.updated_at, s.updated_by_profile_id,
         s.patient_notice
    from (select 1) x left join public.ag_settings s on s.clinic_id = p_clinic
$$;

-- ───────────────────────── 2) Situação da consulta
alter table public.appointments add column if not exists situation text;
alter table public.appointments add column if not exists situation_at timestamptz;
alter table public.appointments add column if not exists situation_by uuid references public.profiles(id) on delete set null;
alter table public.appointments add column if not exists notice_accepted_at timestamptz;
alter table public.appointments add column if not exists notice_accepted_text text;

-- migra o que já existe sem perder dado: confirmado→confirmada, pendente→agendada, desmarcado→cancelada (por quem cancelou)
update public.appointments
   set situation = case status when 'pendente' then 'agendada'
                               when 'desmarcado' then case when canceled_by = 'paciente' then 'cancelada_paciente' else 'cancelada_profissional' end
                               else 'confirmada' end
 where situation is null;
alter table public.appointments alter column situation set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'appointments_situation_check') then
    alter table public.appointments add constraint appointments_situation_check
      check (situation in ('agendada','confirmada','em_consulta','realizada','faltou','cancelada_profissional','cancelada_paciente'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'appointments_notice_text_len') then
    alter table public.appointments add constraint appointments_notice_text_len check (notice_accepted_text is null or char_length(notice_accepted_text) <= 1500);
  end if;
end $$;
create index if not exists appointments_clinic_unit_starts_idx on public.appointments (clinic_id, unit_id, starts_at);
create index if not exists appointments_clinic_situation_idx on public.appointments (clinic_id, situation, starts_at);

create or replace function private.ag_status_of(p_sit text) returns text
language sql immutable set search_path = '' as $$
  select case p_sit when 'agendada' then 'pendente' when 'cancelada_profissional' then 'desmarcado' when 'cancelada_paciente' then 'desmarcado' else 'confirmado' end
$$;
create or replace function private.ag_sit_of(p_status text, p_prev text, p_by text) returns text
language sql immutable set search_path = '' as $$
  select case p_status
    when 'pendente' then 'agendada'
    when 'desmarcado' then case when p_by = 'paciente' then 'cancelada_paciente' else 'cancelada_profissional' end
    else case when p_prev in ('confirmada','em_consulta','realizada','faltou') then p_prev else 'confirmada' end end
$$;

-- BEFORE (roda antes do gatilho da E7, por isso o "00" no nome): mantém situação e status em par, valida o local e carimba quem/quando.
create or replace function private.tg_appointments_00_situation() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_ws boolean := coalesce(current_setting('vertexa.ag_write', true), '') = '1'; v_by text; v_changed boolean;
begin
  if new.unit_id is not null and (tg_op = 'INSERT' or new.unit_id is distinct from old.unit_id)
     and not exists (select 1 from public.clinic_units u where u.id = new.unit_id and u.clinic_id = new.clinic_id) then
    raise exception 'INVALID_UNIT' using errcode = '22023';
  end if;
  v_by := coalesce(new.canceled_by, case when v_ws then 'paciente' else 'equipe' end);
  if tg_op = 'INSERT' then
    if new.situation is null then new.situation := private.ag_sit_of(new.status, null, v_by);
    else new.status := private.ag_status_of(new.situation); end if;
    v_changed := true;
    if not v_ws then new.notice_accepted_at := null; new.notice_accepted_text := null; end if;   -- aceite só vem da reserva do paciente
  else
    if new.situation is null then new.situation := old.situation; end if;
    if new.situation is distinct from old.situation then new.status := private.ag_status_of(new.situation);
    elsif new.status is distinct from old.status then new.situation := private.ag_sit_of(new.status, old.situation, v_by); end if;
    -- o paciente confirmou a presença: a consulta "agendada" vira "confirmada"
    if new.patient_confirmed_at is not null and old.patient_confirmed_at is null and new.situation = 'agendada' then
      new.situation := 'confirmada'; new.status := 'confirmado';
    end if;
    v_changed := new.situation is distinct from old.situation;
    if not v_changed then new.situation_at := old.situation_at; new.situation_by := old.situation_by; end if;
  end if;
  if v_changed then
    new.situation_at := now();
    new.situation_by := private.current_profile_id();
    if new.situation = 'cancelada_paciente' then new.canceled_by := 'paciente';
    elsif new.situation = 'cancelada_profissional' then new.canceled_by := 'equipe'; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_appointments_00_situation on public.appointments;
create trigger trg_appointments_00_situation before insert or update on public.appointments for each row execute function private.tg_appointments_00_situation();

create table if not exists public.ag_situation_log (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  from_situation text,
  to_situation text not null,
  by_profile_id uuid references public.profiles(id) on delete set null,
  note text check (note is null or char_length(note) <= 300),
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists ag_situation_log_appt_idx on public.ag_situation_log (appointment_id, created_at);

-- AFTER: histórico de quem mudou a situação e quando (nunca derruba o salvamento da agenda)
create or replace function private.tg_appointments_zz_situation_log() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.situation is distinct from old.situation then
    begin
      insert into public.ag_situation_log (appointment_id, clinic_id, from_situation, to_situation, by_profile_id, note)
      values (new.id, new.clinic_id, case when tg_op = 'UPDATE' then old.situation end, new.situation, private.current_profile_id(), nullif(left(current_setting('vertexa.situation_note', true), 300), ''));
    exception when others then
      raise warning 'ag histórico de situação ignorado: %', sqlerrm;
    end;
  end if;
  return new;
end $$;
drop trigger if exists trg_appointments_zz_situation_log on public.appointments;
create trigger trg_appointments_zz_situation_log after insert or update on public.appointments for each row execute function private.tg_appointments_zz_situation_log();

-- o painel pode trocar o local da consulta (o gatilho confere que o local é da mesma clínica)
grant update (unit_id) on public.appointments to authenticated;

-- ───────────────────────── 3) Lista de espera
create table if not exists public.ag_waitlist (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  service_id uuid references public.fin_services(id) on delete set null,
  unit_id uuid references public.clinic_units(id) on delete set null,
  preferred_days smallint[] not null default '{}',
  preferred_period text not null default 'qualquer' check (preferred_period in ('manha','tarde','noite','qualquer')),
  note text check (note is null or char_length(note) <= 500),
  status text not null default 'aguardando' check (status in ('aguardando','marcado')),
  appointment_id uuid references public.appointments(id) on delete set null,
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ag_waitlist_clinic_idx on public.ag_waitlist (clinic_id, status, created_at);
create index if not exists ag_waitlist_match_idx on public.ag_waitlist (clinic_id, service_id, unit_id) where status = 'aguardando';
create index if not exists ag_waitlist_patient_idx on public.ag_waitlist (patient_id);
-- o mesmo paciente não entra duas vezes na espera pelo mesmo serviço e local
create unique index if not exists ag_waitlist_one_waiting_uq on public.ag_waitlist
  (patient_id, coalesce(service_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(unit_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'aguardando';

do $$ declare t text; begin
  foreach t in array array['ag_waitlist','ag_situation_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ───────────────────────── 4) Acesso e apoio
create or replace function private.ag_can_waitlist(p_clinic uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_clinic is not null and private.clinic_is_operational(p_clinic)
     and (private.ag_can_manage(p_clinic)
          or exists (select 1 from public.professionals pr where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and private.ag_is_clinical(pr.id)))
$$;

-- quem mexe numa consulta: opera a agenda, é admin, atende o paciente vinculado ou é o profissional da consulta
create or replace function private.ag_can_touch(p_clinic uuid, p_patient uuid, p_pro uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.clinic_is_operational(p_clinic)
     and (private.ag_can_manage(p_clinic)
          or (p_patient is not null and private.is_common_professional_of_patient(p_patient))
          or (p_pro is not null and private.owns_professional(p_pro)))
$$;

create or replace function private.ag_period_of(p_ts timestamptz) returns text
language sql immutable set search_path = '' as $$
  select case when extract(hour from (p_ts at time zone 'America/Sao_Paulo')) < 12 then 'manha' when extract(hour from (p_ts at time zone 'America/Sao_Paulo')) < 18 then 'tarde' else 'noite' end
$$;

-- (a conferência de quem opera a agenda roda UMA vez por chamada — subconsulta —, não uma por linha: com milhares de linhas a lista passava de 2 s)
-- quem espera por serviço e local (quando o horário é conhecido, quem combina com dia e período vem primeiro)
create or replace function private.ag_waitlist_match(p_clinic uuid, p_service uuid, p_unit uuid, p_at timestamptz, p_limit int default 20) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(y.j order by y.fits desc, y.created_at), '[]'::jsonb)
    from (select x.j, x.fits, x.created_at
            from (select w.created_at,
                         (p_at is not null
                          and (cardinality(w.preferred_days) = 0 or extract(isodow from (p_at at time zone 'America/Sao_Paulo'))::int = any (w.preferred_days))
                          and (w.preferred_period = 'qualquer' or w.preferred_period = private.ag_period_of(p_at))) as fits,
                         jsonb_build_object('id', w.id, 'patient_id', w.patient_id, 'patient_name', coalesce(pp.full_name, 'Paciente'), 'service_id', w.service_id, 'service_name', fs.name,
                           'unit_id', w.unit_id, 'unit_name', un.name, 'preferred_days', w.preferred_days, 'preferred_period', w.preferred_period, 'note', w.note,
                           'status', w.status, 'appointment_id', w.appointment_id, 'created_at', w.created_at,
                           'duration_min', (select a.duration_min from public.ag_services a where a.service_id = w.service_id)) as j
                    from public.ag_waitlist w
                    join public.patients pt on pt.id = w.patient_id left join public.profiles pp on pp.id = pt.profile_id
                    left join public.fin_services fs on fs.id = w.service_id left join public.clinic_units un on un.id = w.unit_id
                   where w.clinic_id = p_clinic and w.status = 'aguardando'
                     and (p_service is null or w.service_id is null or w.service_id = p_service)
                     and (p_unit is null or w.unit_id is null or w.unit_id = p_unit)
                     and ((select private.ag_can_manage(p_clinic)) or private.is_common_professional_of_patient(w.patient_id))) x
           order by x.fits desc, x.created_at limit greatest(1, least(coalesce(p_limit, 20), 100))) y
$$;

-- ───────────────────────── 5) Funções da E7 que ganham local, orientações e situação (cópia da E7 com o ajuste mínimo)
create or replace function private.ag_free_unit(p_clinic uuid, p_pro uuid, p_start timestamptz, p_dur int, p_ignore uuid, p_rules boolean, p_unit uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.ag_settings; v_ls timestamp; v_le timestamp; v_unit uuid; v_end timestamptz;
begin
  if p_start is null or p_dur is null or p_dur <= 0 or p_start <= now() then return null; end if;
  v_end := p_start + make_interval(mins => p_dur);
  c := private.ag_cfg(p_clinic);
  if p_rules and (p_start < now() + make_interval(hours => c.min_notice_hours) or private.brt_date(p_start) > private.brt_date(now()) + c.max_window_days) then return null; end if;
  v_ls := p_start at time zone 'America/Sao_Paulo'; v_le := v_ls + make_interval(mins => p_dur);
  if v_le::date <> v_ls::date then return null; end if;
  select x.u into v_unit
    from (select coalesce(b.unit_id, (select un.id from public.clinic_units un where un.clinic_id = p_clinic and un.is_primary and un.is_active)) as u, b.start_time
            from public.ag_availability b
           where b.clinic_id = p_clinic and b.professional_id = p_pro and b.is_active and b.weekday = extract(isodow from v_ls)::int
             and b.start_time <= v_ls::time and b.end_time >= v_le::time
             and (not p_rules or ((extract(epoch from (v_ls::time - b.start_time)) / 60)::int % c.slot_step_min) = 0)   -- paciente só reserva horário da grade
             and (b.unit_id is null or exists (select 1 from public.clinic_units un where un.id = b.unit_id and un.is_active))) x
   where x.u is not null and (p_unit is null or x.u = p_unit)
     and (not p_rules or exists (select 1 from public.clinic_units un2 where un2.id = x.u and un2.online_booking))
   order by x.start_time limit 1;
  if v_unit is null then return null; end if;
  if exists (select 1 from public.ag_blocks k where k.clinic_id = p_clinic and (k.professional_id = p_pro or k.professional_id is null) and k.starts_at < v_end and k.ends_at > p_start) then return null; end if;
  if exists (select 1 from public.appointments a where a.professional_id = p_pro and a.status <> 'desmarcado' and a.type <> 'previsao_retorno'
                and (p_ignore is null or a.id <> p_ignore)
                and a.starts_at < v_end and coalesce(a.ends_at, a.starts_at + interval '30 minutes') > p_start) then return null; end if;
  return v_unit;
end $$;

create or replace function public.my_agenda_options() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_patient uuid; v_clinic uuid; c public.ag_settings;
begin
  select pt.id, pt.clinic_id into v_patient, v_clinic from public.patients pt where pt.profile_id = private.current_profile_id() limit 1;
  if v_patient is null then return jsonb_build_object('enabled', false, 'services', '[]'::jsonb, 'units', '[]'::jsonb, 'rules', '{}'::jsonb); end if;
  c := private.ag_cfg(v_clinic);
  if not private.clinic_is_operational(v_clinic) then
    return jsonb_build_object('enabled', false, 'suspended', true, 'services', '[]'::jsonb, 'units', '[]'::jsonb, 'rules', '{}'::jsonb);
  end if;
  return jsonb_build_object('enabled', c.self_booking_enabled, 'confirm_mode', c.confirm_mode,
    'rules', jsonb_build_object('min_notice_hours', c.min_notice_hours, 'max_window_days', c.max_window_days, 'cancel_notice_hours', c.cancel_notice_hours),
    'notice', c.patient_notice,
    'units', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name, 'address', u.address, 'is_telemedicine', u.is_telemedicine, 'notice', coalesce(u.patient_notice, c.patient_notice)) order by u.is_primary desc, u.name) from public.clinic_units u where u.clinic_id = v_clinic and u.is_active and u.online_booking), '[]'::jsonb),
    'services', case when not c.self_booking_enabled then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'duration_min', a.duration_min,
        'professionals', coalesce((select jsonb_agg(jsonb_build_object('id', pr.id, 'name', coalesce(pf.full_name, 'Profissional')) order by pf.full_name)
            from public.ag_service_professionals sp join public.professionals pr on pr.id = sp.professional_id and coalesce(pr.status, 'active') = 'active'
            left join public.profiles pf on pf.id = pr.profile_id where sp.service_id = s.id and private.ag_is_clinical(pr.id)), '[]'::jsonb)) order by s.name)
      from public.fin_services s join public.ag_services a on a.service_id = s.id
     where s.clinic_id = v_clinic and s.is_active and a.online_enabled
       and exists (select 1 from public.ag_service_professionals sp where sp.service_id = s.id and private.ag_is_clinical(sp.professional_id))), '[]'::jsonb) end);
end $$;

drop function if exists public.my_agenda_book(uuid, uuid, timestamptz, uuid, text);
create or replace function public.my_agenda_book(p_service uuid, p_professional uuid, p_starts_at timestamptz, p_unit uuid default null, p_note text default null, p_accept_notice boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_patient uuid; v_clinic uuid; c public.ag_settings; s record; v_dur int; v_pro uuid; v_unit uuid; v_id uuid; v_cands uuid[]; v_status text; v_notice text;
begin
  select m.o_patient, m.o_clinic into v_patient, v_clinic from private.ag_me_write() m;
  c := private.ag_cfg(v_clinic);
  if not c.self_booking_enabled then raise exception 'SELF_BOOKING_OFF' using errcode = '42501'; end if;
  select fs.name, fs.category, a.duration_min into s from public.fin_services fs join public.ag_services a on a.service_id = fs.id
   where fs.id = p_service and fs.clinic_id = v_clinic and fs.is_active and a.online_enabled;
  if s.name is null then raise exception 'SERVICE_UNAVAILABLE' using errcode = '22023'; end if;
  v_dur := s.duration_min;
  if (select count(*) from public.appointments a where a.patient_id = v_patient and a.origin = 'paciente' and a.status <> 'desmarcado' and a.starts_at > now()) >= 5 then
    raise exception 'TOO_MANY_BOOKINGS' using errcode = '22023';
  end if;
  select coalesce(array_agg(sp.professional_id), '{}'::uuid[]) into v_cands from public.ag_service_professionals sp
   where sp.service_id = p_service and (p_professional is null or sp.professional_id = p_professional) and private.ag_pro_clinic(sp.professional_id) = v_clinic and private.ag_is_clinical(sp.professional_id);
  select k.o_pro, k.o_unit into v_pro, v_unit from private.ag_pick(v_clinic, v_cands, p_starts_at, v_dur, p_unit, true, null) k;
  if v_pro is null then raise exception 'SLOT_UNAVAILABLE' using errcode = '22023'; end if;
  -- orientações ao paciente: a do local vale; sem a do local, vale a da clínica. Com texto cadastrado, só reserva quem aceitou.
  select coalesce(un.patient_notice, c.patient_notice) into v_notice from (select 1) x left join public.clinic_units un on un.id = v_unit;
  if v_notice is not null and not coalesce(p_accept_notice, false) then raise exception 'NOTICE_REQUIRED' using errcode = '22023'; end if;
  v_status := case when c.confirm_mode = 'auto' then 'confirmado' else 'pendente' end;
  perform set_config('vertexa.ag_write', '1', true);
  begin
    insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, notes, type, status, origin, service_id, unit_id, notice_accepted_at, notice_accepted_text)
    values (v_clinic, v_patient, v_pro, s.name, p_starts_at, p_starts_at + make_interval(mins => v_dur), private.ag_clean(p_note, 300), private.ag_type_of(s.category), v_status, 'paciente', p_service, v_unit,
            case when v_notice is not null then now() end, v_notice)
    returning id into v_id;
  exception when exclusion_violation then
    perform set_config('vertexa.ag_write', '', true);
    raise exception 'SLOT_UNAVAILABLE' using errcode = '22023';
  end;
  perform set_config('vertexa.ag_write', '', true);
  perform private.ag_dispatch(v_clinic, v_id);
  return jsonb_build_object('id', v_id, 'starts_at', p_starts_at, 'ends_at', p_starts_at + make_interval(mins => v_dur), 'status', v_status, 'professional_id', v_pro, 'service_name', s.name, 'notice_accepted', v_notice is not null);
end $$;

create or replace function public.my_agenda_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_patient uuid; v_clinic uuid; c public.ag_settings;
begin
  select m.o_patient, m.o_clinic into v_patient, v_clinic from private.ag_me() m;
  c := private.ag_cfg(v_clinic);
  return jsonb_build_object(
    'self_booking_enabled', c.self_booking_enabled and private.clinic_is_operational(v_clinic),
    'cancel_notice_hours', c.cancel_notice_hours,
    'appointments', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'starts_at', a.starts_at, 'ends_at', a.ends_at, 'status', a.status, 'situation', a.situation, 'title', a.title, 'type', a.type, 'origin', a.origin,
        'service_id', a.service_id, 'professional_id', a.professional_id,
        'professional_name', pf.full_name, 'unit_name', un.name, 'unit_address', un.address, 'is_telemedicine', coalesce(un.is_telemedicine, false), 'patient_confirmed_at', a.patient_confirmed_at, 'canceled_by', a.canceled_by,
        'can_cancel', a.status <> 'desmarcado' and private.clinic_is_operational(v_clinic) and a.type in ('consulta','retorno') and a.starts_at >= now() + make_interval(hours => c.cancel_notice_hours),
        'can_reschedule', a.status <> 'desmarcado' and c.self_booking_enabled and private.clinic_is_operational(v_clinic) and a.type in ('consulta','retorno') and a.starts_at >= now() + make_interval(hours => c.cancel_notice_hours)
                          and exists (select 1 from public.ag_services sv where sv.service_id = a.service_id and sv.online_enabled),
        'can_confirm', a.status <> 'desmarcado' and private.clinic_is_operational(v_clinic) and a.type in ('consulta','retorno') and a.starts_at > now() and a.patient_confirmed_at is null) order by a.starts_at)
      from public.appointments a left join public.professionals pr on pr.id = a.professional_id left join public.profiles pf on pf.id = pr.profile_id left join public.clinic_units un on un.id = a.unit_id
     where a.patient_id = v_patient and a.type in ('consulta','retorno') and a.starts_at >= now() - interval '30 days'), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'status', r.status, 'preferred_days', r.preferred_days, 'preferred_period', r.preferred_period, 'note', r.note,
        'service_name', fs.name, 'refusal_reason', r.refusal_reason, 'created_at', r.created_at) order by r.created_at desc)
      from public.ag_requests r left join public.fin_services fs on fs.id = r.service_id where r.patient_id = v_patient and (r.status = 'aberto' or r.handled_at > now() - interval '30 days' or r.created_at > now() - interval '30 days')), '[]'::jsonb));
end $$;

create or replace function public.ag_get_settings(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.ag_settings;
begin
  if not (private.ag_can_manage(p_clinic) or private.is_clinic_staff(p_clinic)) then raise exception 'forbidden' using errcode = '42501'; end if;
  c := private.ag_cfg(p_clinic);
  return jsonb_build_object('self_booking_enabled', c.self_booking_enabled, 'confirm_mode', c.confirm_mode, 'min_notice_hours', c.min_notice_hours, 'max_window_days', c.max_window_days,
    'cancel_notice_hours', c.cancel_notice_hours, 'reminder_enabled', c.reminder_enabled, 'reminder_hours', c.reminder_hours, 'slot_step_min', c.slot_step_min, 'patient_notice', c.patient_notice);
end $$;

-- ───────────────────────── 6) Painel: locais
create or replace function public.ag_list_locations(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.ag_can_manage(p_clinic) or private.is_clinic_staff(p_clinic)) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name, 'address', u.address, 'is_telemedicine', u.is_telemedicine, 'online_booking', u.online_booking,
      'patient_notice', u.patient_notice, 'is_primary', u.is_primary, 'is_active', u.is_active) order by u.is_primary desc, u.is_active desc, u.name)
    from public.clinic_units u where u.clinic_id = p_clinic), '[]'::jsonb);
end $$;

create or replace function public.ag_save_location(p_clinic uuid, p_id uuid, p_name text, p_address text, p_telemedicine boolean, p_online boolean, p_notice text, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.clinic_units; v_name text := btrim(coalesce(p_name, '')); v_before jsonb; v_active boolean := coalesce(p_active, true);
begin
  if not private.ag_can_manage(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_name = '' or char_length(v_name) > 80 then raise exception 'NAME_REQUIRED' using errcode = '22023'; end if;
  if char_length(coalesce(p_address, '')) > 200 or char_length(coalesce(p_notice, '')) > 1500 then raise exception 'INVALID_LOCATION' using errcode = '22023'; end if;
  if p_id is null then
    insert into public.clinic_units (clinic_id, name, is_active, is_primary, address, is_telemedicine, online_booking, patient_notice, created_by)
    values (p_clinic, v_name, true, false, private.ag_clean(p_address, 200), coalesce(p_telemedicine, false), coalesce(p_online, true), private.ag_clean(p_notice, 1500), private.current_profile_id())
    returning * into u;
    perform private.fin_log(p_clinic, u.id, 'unit', u.id, 'create', null, to_jsonb(u), null);
    return u.id;
  end if;
  select * into u from public.clinic_units where id = p_id and clinic_id = p_clinic for update;
  if u.id is null then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  if u.is_primary and not v_active then raise exception 'PRIMARY_UNIT_CANNOT_BE_DEACTIVATED' using errcode = '22023'; end if;
  v_before := to_jsonb(u);
  update public.clinic_units set name = v_name, address = private.ag_clean(p_address, 200), is_telemedicine = coalesce(p_telemedicine, false), online_booking = coalesce(p_online, true),
         patient_notice = private.ag_clean(p_notice, 1500), is_active = v_active, updated_at = now()
   where id = u.id returning * into u;
  perform private.fin_log(p_clinic, u.id, 'unit', u.id, case when v_before ->> 'is_active' = 'true' and not v_active then 'deactivate' else 'update' end, v_before, to_jsonb(u), null);
  return u.id;
end $$;

create or replace function public.ag_set_notice(p_clinic uuid, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.ag_can_manage(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(coalesce(p_text, '')) > 1500 then raise exception 'INVALID_NOTICE' using errcode = '22023'; end if;
  insert into public.ag_settings (clinic_id, patient_notice, updated_by_profile_id) values (p_clinic, private.ag_clean(p_text, 1500), private.current_profile_id())
  on conflict (clinic_id) do update set patient_notice = excluded.patient_notice, updated_at = now(), updated_by_profile_id = excluded.updated_by_profile_id;
end $$;

-- ───────────────────────── 7) Painel: situação da consulta
create or replace function public.ag_set_situation(p_id uuid, p_situation text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.appointments; v_note text := private.ag_clean(p_note, 300); v_wl jsonb := '[]'::jsonb; v_freed boolean;
begin
  if p_situation is null or p_situation not in ('agendada','confirmada','em_consulta','realizada','faltou','cancelada_profissional','cancelada_paciente') then
    raise exception 'INVALID_SITUATION' using errcode = '22023';
  end if;
  select * into a from public.appointments where id = p_id for update;
  if a.id is null then raise exception 'APPOINTMENT_NOT_FOUND' using errcode = 'P0002'; end if;
  if not private.ag_can_touch(a.clinic_id, a.patient_id, a.professional_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_situation = 'faltou' and a.starts_at > now() then raise exception 'TOO_EARLY' using errcode = '22023'; end if;
  if a.situation = p_situation then
    return jsonb_build_object('id', a.id, 'situation', a.situation, 'changed', false, 'freed', false, 'waitlist', '[]'::jsonb);
  end if;
  perform set_config('vertexa.situation_note', coalesce(v_note, ''), true);
  begin
    update public.appointments set situation = p_situation where id = p_id;
  exception when exclusion_violation then
    perform set_config('vertexa.situation_note', '', true);
    raise exception 'SLOT_UNAVAILABLE' using errcode = '22023';
  end;
  perform set_config('vertexa.situation_note', '', true);
  v_freed := p_situation in ('cancelada_profissional','cancelada_paciente','faltou');
  if v_freed and private.ag_can_waitlist(a.clinic_id) then
    v_wl := private.ag_waitlist_match(a.clinic_id, a.service_id, a.unit_id, a.starts_at, 20);
  end if;
  return jsonb_build_object('id', a.id, 'situation', p_situation, 'changed', true, 'freed', v_freed, 'waitlist', v_wl);
end $$;

create or replace function public.ag_appointment_history(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a public.appointments;
begin
  select * into a from public.appointments where id = p_id;
  if a.id is null or not private.ag_can_touch(a.clinic_id, a.patient_id, a.professional_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('from', l.from_situation, 'to', l.to_situation, 'by_name', pf.full_name, 'at', l.created_at, 'note', l.note) order by l.created_at, l.id)
    from public.ag_situation_log l left join public.profiles pf on pf.id = l.by_profile_id where l.appointment_id = p_id), '[]'::jsonb);
end $$;

-- ───────────────────────── 8) Painel: lista de espera
create or replace function public.ag_waitlist_patients(p_clinic uuid, p_q text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := btrim(coalesce(p_q, ''));
begin
  if not private.ag_can_waitlist(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.full_name) order by x.full_name)
    from (select pt.id, coalesce(pp.full_name, 'Paciente') as full_name
            from public.patients pt left join public.profiles pp on pp.id = pt.profile_id
           where pt.clinic_id = p_clinic and (v_q = '' or coalesce(pp.full_name, '') ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%')
             and ((select private.ag_can_manage(p_clinic)) or private.is_common_professional_of_patient(pt.id))
           order by coalesce(pp.full_name, '') limit 20) x), '[]'::jsonb);
end $$;

create or replace function public.ag_waitlist_list(p_clinic uuid, p_status text default 'aguardando') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.ag_can_waitlist(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'patient_id', w.patient_id, 'patient_name', coalesce(pp.full_name, 'Paciente'), 'service_id', w.service_id, 'service_name', fs.name,
      'unit_id', w.unit_id, 'unit_name', un.name, 'preferred_days', w.preferred_days, 'preferred_period', w.preferred_period, 'note', w.note, 'status', w.status,
      'appointment_id', w.appointment_id, 'created_at', w.created_at, 'duration_min', (select a.duration_min from public.ag_services a where a.service_id = w.service_id)) order by w.created_at)
    from public.ag_waitlist w join public.patients pt on pt.id = w.patient_id left join public.profiles pp on pp.id = pt.profile_id
    left join public.fin_services fs on fs.id = w.service_id left join public.clinic_units un on un.id = w.unit_id
   where w.clinic_id = p_clinic and (p_status is null or p_status = 'todos' or w.status = p_status)
     and ((select private.ag_can_manage(p_clinic)) or private.is_common_professional_of_patient(w.patient_id))), '[]'::jsonb);
end $$;

create or replace function public.ag_waitlist_match(p_clinic uuid, p_service uuid default null, p_unit uuid default null, p_at timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.ag_can_waitlist(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  return private.ag_waitlist_match(p_clinic, p_service, p_unit, p_at, 20);
end $$;

create or replace function public.ag_waitlist_save(p_clinic uuid, p_id uuid, p_patient uuid, p_service uuid, p_unit uuid, p_days int[], p_period text, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_days smallint[]; w public.ag_waitlist; v_id uuid;
begin
  if not private.ag_can_waitlist(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_period is null or p_period not in ('manha','tarde','noite','qualquer') then raise exception 'INVALID_WAITLIST' using errcode = '22023'; end if;
  select coalesce(array_agg(distinct d::smallint order by d::smallint), '{}'::smallint[]) into v_days from unnest(coalesce(p_days, '{}'::int[])) d;
  if exists (select 1 from unnest(v_days) d where d not between 1 and 7) then raise exception 'INVALID_WAITLIST' using errcode = '22023'; end if;
  if p_service is not null and not exists (select 1 from public.fin_services s where s.id = p_service and s.clinic_id = p_clinic and s.is_active) then raise exception 'INVALID_WAITLIST' using errcode = '22023'; end if;
  if p_unit is not null and not exists (select 1 from public.clinic_units u where u.id = p_unit and u.clinic_id = p_clinic and u.is_active) then raise exception 'INVALID_WAITLIST' using errcode = '22023'; end if;
  if p_id is null then
    if p_patient is null or not exists (select 1 from public.patients pt where pt.id = p_patient and pt.clinic_id = p_clinic) then raise exception 'INVALID_WAITLIST' using errcode = '22023'; end if;
    if not (private.ag_can_manage(p_clinic) or private.is_common_professional_of_patient(p_patient)) then raise exception 'forbidden' using errcode = '42501'; end if;
    insert into public.ag_waitlist (clinic_id, patient_id, service_id, unit_id, preferred_days, preferred_period, note, created_by_profile_id)
    values (p_clinic, p_patient, p_service, p_unit, v_days, p_period, private.ag_clean(p_note, 500), private.current_profile_id()) returning id into v_id;
    return v_id;
  end if;
  select * into w from public.ag_waitlist where id = p_id and clinic_id = p_clinic for update;
  if w.id is null then raise exception 'WAITLIST_NOT_FOUND' using errcode = 'P0002'; end if;
  if not ((select private.ag_can_manage(p_clinic)) or private.is_common_professional_of_patient(w.patient_id)) then raise exception 'forbidden' using errcode = '42501'; end if;
  if w.status <> 'aguardando' then raise exception 'WAITLIST_CLOSED' using errcode = '22023'; end if;
  update public.ag_waitlist set service_id = p_service, unit_id = p_unit, preferred_days = v_days, preferred_period = p_period, note = private.ag_clean(p_note, 500), updated_at = now() where id = p_id;
  return p_id;
end $$;

create or replace function public.ag_waitlist_delete(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare w public.ag_waitlist;
begin
  select * into w from public.ag_waitlist where id = p_id for update;
  if w.id is null then raise exception 'WAITLIST_NOT_FOUND' using errcode = 'P0002'; end if;
  if not private.ag_can_waitlist(w.clinic_id) or not (private.ag_can_manage(w.clinic_id) or private.is_common_professional_of_patient(w.patient_id)) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.ag_waitlist where id = p_id;
end $$;

-- Marca a consulta a partir da lista: confere o conflito do profissional (com trava), cria a consulta "agendada" e fecha o item da lista.
create or replace function public.ag_waitlist_schedule(p_id uuid, p_professional uuid, p_starts_at timestamptz, p_ends_at timestamptz default null, p_notes text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare w public.ag_waitlist; s record; v_end timestamptz; v_id uuid;
begin
  select * into w from public.ag_waitlist where id = p_id for update;
  if w.id is null then raise exception 'WAITLIST_NOT_FOUND' using errcode = 'P0002'; end if;
  if not private.ag_can_waitlist(w.clinic_id) or not (private.ag_can_manage(w.clinic_id) or private.is_common_professional_of_patient(w.patient_id)) then raise exception 'forbidden' using errcode = '42501'; end if;
  if w.status <> 'aguardando' then raise exception 'WAITLIST_CLOSED' using errcode = '22023'; end if;
  if p_starts_at is null or p_starts_at <= now() or p_professional is null or private.ag_pro_clinic(p_professional) is distinct from w.clinic_id or not private.ag_is_clinical(p_professional) then
    raise exception 'INVALID_APPOINTMENT' using errcode = '22023';
  end if;
  if not (private.ag_can_manage(w.clinic_id) or private.owns_professional(p_professional)) then raise exception 'forbidden' using errcode = '42501'; end if;
  select fs.name, fs.category, a.duration_min into s from (select 1) x left join public.fin_services fs on fs.id = w.service_id and fs.clinic_id = w.clinic_id left join public.ag_services a on a.service_id = w.service_id;
  v_end := coalesce(p_ends_at, p_starts_at + make_interval(mins => coalesce(s.duration_min, 30)));
  if v_end <= p_starts_at or v_end - p_starts_at > interval '8 hours' then raise exception 'INVALID_APPOINTMENT' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ag:' || p_professional::text, 0));
  if exists (select 1 from public.appointments a where a.professional_id = p_professional and a.status <> 'desmarcado' and a.type <> 'previsao_retorno' and a.starts_at < v_end and coalesce(a.ends_at, a.starts_at + interval '30 minutes') > p_starts_at) then
    raise exception 'SLOT_UNAVAILABLE' using errcode = '22023';
  end if;
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, notes, type, situation, origin, service_id, unit_id)
  values (w.clinic_id, w.patient_id, p_professional, coalesce(s.name, 'Consulta'), p_starts_at, v_end, private.ag_clean(p_notes, 300), private.ag_type_of(coalesce(s.category, 'consulta')), 'agendada', 'painel', w.service_id, w.unit_id)
  returning id into v_id;
  update public.ag_waitlist set status = 'marcado', appointment_id = v_id, updated_at = now() where id = w.id;
  return v_id;
end $$;

-- ───────────────────────── 9) Permissões de execução
revoke all on function
  private.ag_status_of(text), private.ag_sit_of(text, text, text), private.tg_appointments_00_situation(), private.tg_appointments_zz_situation_log(),
  private.ag_can_waitlist(uuid), private.ag_can_touch(uuid, uuid, uuid), private.ag_period_of(timestamptz), private.ag_waitlist_match(uuid, uuid, uuid, timestamptz, int)
  from public, anon, authenticated;

revoke all on function
  public.my_agenda_book(uuid, uuid, timestamptz, uuid, text, boolean),
  public.ag_list_locations(uuid), public.ag_save_location(uuid, uuid, text, text, boolean, boolean, text, boolean), public.ag_set_notice(uuid, text),
  public.ag_set_situation(uuid, text, text), public.ag_appointment_history(uuid),
  public.ag_waitlist_patients(uuid, text), public.ag_waitlist_list(uuid, text), public.ag_waitlist_match(uuid, uuid, uuid, timestamptz),
  public.ag_waitlist_save(uuid, uuid, uuid, uuid, uuid, int[], text, text), public.ag_waitlist_delete(uuid), public.ag_waitlist_schedule(uuid, uuid, timestamptz, timestamptz, text)
  from public, anon;
grant execute on function
  public.my_agenda_book(uuid, uuid, timestamptz, uuid, text, boolean),
  public.ag_list_locations(uuid), public.ag_save_location(uuid, uuid, text, text, boolean, boolean, text, boolean), public.ag_set_notice(uuid, text),
  public.ag_set_situation(uuid, text, text), public.ag_appointment_history(uuid),
  public.ag_waitlist_patients(uuid, text), public.ag_waitlist_list(uuid, text), public.ag_waitlist_match(uuid, uuid, uuid, timestamptz),
  public.ag_waitlist_save(uuid, uuid, uuid, uuid, uuid, int[], text, text), public.ag_waitlist_delete(uuid), public.ag_waitlist_schedule(uuid, uuid, timestamptz, timestamptz, text)
  to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261210100000', '20261210100000_c2570_e2_agenda.sql',
  'Quadro #2570 E2: agenda completa. Locais = unidades com endereco/teleconsulta/marcacao online/orientacoes; situacao da consulta (7 valores) em par com o status antigo, com historico de quem e quando; '
  'lista de espera por servico e local; orientacoes ao paciente com aceite registrado na reserva do app. Aditiva e idempotente; so RPC escreve.',
  'C2570-E2')
on conflict (version) do nothing;
