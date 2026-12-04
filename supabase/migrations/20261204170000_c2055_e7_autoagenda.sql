-- =====================================================================================
-- Quadro #2055 · Entrega 7 — Agenda com autoagendamento pelo paciente.  NÃO APLICADA: arquivo para revisão/aplicação posterior.
--
-- Especificação V2 (21/P1/AGE): "Disponibilidade por serviço, unidade, profissional, duração e bloqueios; paciente escolhe horário ou fala com secretária.
-- Booking com start/end, timezone, status, resource_id. Reserva atômica com restrição de conflito; token de link limitado. Lembretes configuráveis e
-- confirmação de presença. Aceite: duas reservas simultâneas, uma confirma; cancelamento libera horário e cancela avisos." · (15/P1) "Confirmar
-- disponibilidade no servidor antes de reservar." · Recepção acessa a agenda, não a ficha clínica (E9).
--
-- FORA DESTA ENTREGA: Google Agenda, Doctoralia, WhatsApp e e-mail reais. Lembrete só in-app (notifications + communication_log).
--
-- Modelo (aditivo; a agenda existente `appointments` continua sendo A agenda):
--   ag_settings              por clínica: liga/desliga o autoagendamento (NASCE DESLIGADO), regra de confirmação, antecedência mínima, janela máxima,
--                            prazo para cancelar/remarcar, lembrete (liga/antecedência) e passo dos horários
--   ag_services              duração (min) e "reservável online" de cada serviço do cadastro fin_services (reaproveita serviço e preço)
--   ag_service_professionals quem atende cada serviço
--   ag_availability          faixas por profissional (dia da semana, início, fim, unidade opcional)
--   ag_blocks                bloqueios (férias, folga, intervalo, feriado da clínica: profissional nulo)
--   ag_requests              pedidos "falar com a secretária" (dia/período/observação) → fila da Recepção
--   ag_reminders             lembrete in-app por consulta (agendado/enviado/falhou/cancelado)
--   appointments (+colunas)  origin (painel|paciente|pedido), service_id, unit_id, timezone, patient_confirmed_at, canceled_at/by.
--                            resource_id da especificação = professional_id. Status segue 'confirmado' | 'pendente' ("a confirmar") | 'desmarcado'.
--   EXCLUDE (gist) em appointments: mesma profissional + faixa de tempo que se sobrepõe, só para origin paciente/pedido e status ativo. Reserva
--   do paciente também passa por advisory lock por profissional + conferência no servidor (disponibilidade − bloqueios − consultas da agenda).
--   Compromissos criados no painel (origin 'painel') continuam livres de restrição (a equipe pode encaixar): não bloqueia nada que já existe.
--
-- Acesso: Admin/dono, Gestor e Recepção configuram e operam a agenda (ag_can_manage); o profissional configura a PRÓPRIA disponibilidade;
-- Financeiro e Estoque não acessam; paciente só reserva para si e só vê horários livres, nunca nome de outro paciente; clínica suspensa não reserva.
-- Gatilhos existentes (A1 pré-consulta) seguem em appointments; os novos nunca derrubam o salvamento da agenda.
--
-- Reversão: drop trigger trg_appointments_ag_* em appointments; drop das funções public.ag_*/my_agenda_* e private.ag_*; drop constraint appointments_ag_no_overlap;
-- drop das colunas novas de appointments; drop table ag_reminders, ag_requests, ag_blocks, ag_availability, ag_service_professionals, ag_services, ag_settings.
-- =====================================================================================

create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;
set local search_path = public, extensions;

-- ───────────────────────── 1) Tabelas
create table if not exists public.ag_settings (
  clinic_id uuid primary key references public.clinics(id) on delete cascade,
  self_booking_enabled boolean not null default false,
  confirm_mode text not null default 'recepcao' check (confirm_mode in ('auto','recepcao')),
  min_notice_hours integer not null default 12 check (min_notice_hours between 0 and 720),
  max_window_days integer not null default 60 check (max_window_days between 1 and 365),
  cancel_notice_hours integer not null default 24 check (cancel_notice_hours between 0 and 720),
  reminder_enabled boolean not null default false,
  reminder_hours integer not null default 24 check (reminder_hours between 1 and 168),
  slot_step_min integer not null default 30 check (slot_step_min between 5 and 120),
  updated_at timestamptz not null default now(),
  updated_by_profile_id uuid references public.profiles(id) on delete set null
);

create table if not exists public.ag_services (
  service_id uuid primary key references public.fin_services(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  duration_min integer not null check (duration_min between 5 and 480),
  online_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
create index if not exists ag_services_clinic_idx on public.ag_services (clinic_id);

create table if not exists public.ag_service_professionals (
  service_id uuid not null references public.fin_services(id) on delete cascade,
  professional_id uuid not null references public.professionals(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  primary key (service_id, professional_id)
);
create index if not exists ag_service_professionals_pro_idx on public.ag_service_professionals (professional_id);

create table if not exists public.ag_availability (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  professional_id uuid not null references public.professionals(id) on delete cascade,
  unit_id uuid references public.clinic_units(id) on delete set null,
  weekday smallint not null check (weekday between 1 and 7),          -- 1 = segunda … 7 = domingo (ISO)
  start_time time not null,
  end_time time not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  check (end_time > start_time)
);
create index if not exists ag_availability_pro_idx on public.ag_availability (professional_id, weekday);

create table if not exists public.ag_blocks (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  professional_id uuid references public.professionals(id) on delete cascade,   -- nulo = a clínica toda (feriado)
  kind text not null default 'outro' check (kind in ('ferias','folga','intervalo','feriado','outro')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  note text check (note is null or char_length(note) <= 200),
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists ag_blocks_clinic_idx on public.ag_blocks (clinic_id, starts_at);
create index if not exists ag_blocks_pro_idx on public.ag_blocks (professional_id, starts_at);

alter table public.appointments add column if not exists origin text not null default 'painel';
alter table public.appointments add column if not exists service_id uuid references public.fin_services(id) on delete set null;
alter table public.appointments add column if not exists unit_id uuid references public.clinic_units(id) on delete set null;
alter table public.appointments add column if not exists timezone text not null default 'America/Sao_Paulo';
alter table public.appointments add column if not exists patient_confirmed_at timestamptz;
alter table public.appointments add column if not exists canceled_at timestamptz;
alter table public.appointments add column if not exists canceled_by text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'appointments_origin_check') then
    alter table public.appointments add constraint appointments_origin_check check (origin in ('painel','paciente','pedido'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'appointments_canceled_by_check') then
    alter table public.appointments add constraint appointments_canceled_by_check check (canceled_by is null or canceled_by in ('paciente','equipe'));
  end if;
  -- restrição de conflito: duas reservas do paciente/pedido no mesmo profissional e faixa não coexistem (compromissos do painel ficam de fora)
  if not exists (select 1 from pg_constraint where conname = 'appointments_ag_no_overlap') then
    alter table public.appointments add constraint appointments_ag_no_overlap
      exclude using gist (professional_id with =, tstzrange(starts_at, ends_at, '[)') with &&)
      where (origin in ('paciente','pedido') and status <> 'desmarcado' and ends_at is not null and professional_id is not null);
  end if;
end $$;
create index if not exists appointments_pro_starts_idx on public.appointments (professional_id, starts_at) where professional_id is not null;

create table if not exists public.ag_requests (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  service_id uuid references public.fin_services(id) on delete set null,
  professional_id uuid references public.professionals(id) on delete set null,
  preferred_days smallint[] not null default '{}',
  preferred_period text not null default 'qualquer' check (preferred_period in ('manha','tarde','noite','qualquer')),
  note text check (note is null or char_length(note) <= 500),
  reason text not null default 'preferencia' check (reason in ('preferencia','sem_horario','desligado')),
  status text not null default 'aberto' check (status in ('aberto','marcado','recusado','cancelado')),
  appointment_id uuid references public.appointments(id) on delete set null,
  refusal_reason text,
  handled_by_profile_id uuid references public.profiles(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now(),
  constraint ag_requests_refusal_has_reason check (status <> 'recusado' or char_length(btrim(coalesce(refusal_reason, ''))) >= 3)
);
create index if not exists ag_requests_clinic_idx on public.ag_requests (clinic_id, status, created_at);
create index if not exists ag_requests_patient_idx on public.ag_requests (patient_id, created_at desc);

create table if not exists public.ag_reminders (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references public.appointments(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  due_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled','sent','failed','cancelled')),
  attempts integer not null default 0,
  last_error text,
  cancel_reason text,
  sent_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists ag_reminders_due_idx on public.ag_reminders (due_at) where status in ('scheduled','failed');

-- Só RPC security definer escreve; ninguém lê direto (o paciente nunca enxerga tabela da agenda de outros).
do $$ declare t text; begin
  foreach t in array array['ag_settings','ag_services','ag_service_professionals','ag_availability','ag_blocks','ag_requests','ag_reminders'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ───────────────────────── 2) Acesso
create or replace function private.ag_can_manage(p_clinic uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_clinic is not null and private.clinic_is_operational(p_clinic)
     and (private.is_clinic_admin(p_clinic) or private.fin_has_role(p_clinic, array['gestor','recepcao']))
$$;

-- profissional CLÍNICO (Recepção/Financeiro/Estoque também são linhas em professionals e não atendem)
create or replace function private.ag_is_clinical(p_pro uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.professionals pr
                  where pr.id = p_pro and coalesce(pr.status, 'active') = 'active'
                    and not exists (select 1 from public.clinic_staff_roles r where r.professional_id = pr.id and r.role in ('recepcao','financeiro','estoquista')))
$$;

create or replace function private.ag_pro_clinic(p_pro uuid) returns uuid
language sql stable security definer set search_path = '' as $$ select clinic_id from public.professionals where id = p_pro $$;

create or replace function private.ag_can_config(p_pro uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_clinic uuid := private.ag_pro_clinic(p_pro);
begin
  if v_clinic is null or not private.clinic_is_operational(v_clinic) then return false; end if;
  return private.ag_can_manage(v_clinic) or private.owns_professional(p_pro);
end $$;

create or replace function private.ag_cfg(p_clinic uuid) returns public.ag_settings
language sql stable security definer set search_path = '' as $$
  select p_clinic, coalesce(s.self_booking_enabled, false), coalesce(s.confirm_mode, 'recepcao'), coalesce(s.min_notice_hours, 12), coalesce(s.max_window_days, 60),
         coalesce(s.cancel_notice_hours, 24), coalesce(s.reminder_enabled, false), coalesce(s.reminder_hours, 24), coalesce(s.slot_step_min, 30), s.updated_at, s.updated_by_profile_id
    from (select 1) x left join public.ag_settings s on s.clinic_id = p_clinic
$$;

create or replace function private.ag_clean(p text, p_max int) returns text
language sql immutable set search_path = '' as $$ select nullif(left(btrim(coalesce(p, '')), p_max), '') $$;

-- ───────────────────────── 3) Gatilhos em appointments (nunca derrubam a agenda)
-- BEFORE: origem só vale quando vem de uma RPC da agenda (o painel não "finge" ser o paciente); cancelamento e remarcação deixam rastro e limpam a confirmação.
create or replace function private.tg_appointments_ag_before() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.origin in ('paciente','pedido') and coalesce(current_setting('vertexa.ag_write', true), '') <> '1' then new.origin := 'painel'; end if;
    if new.status = 'desmarcado' and new.canceled_at is null then new.canceled_at := now(); new.canceled_by := coalesce(new.canceled_by, 'equipe'); end if;
    return new;
  end if;
  if new.origin is distinct from old.origin and coalesce(current_setting('vertexa.ag_write', true), '') <> '1' then new.origin := old.origin; end if;
  if new.status = 'desmarcado' and old.status <> 'desmarcado' then
    new.canceled_at := coalesce(new.canceled_at, now());
    new.canceled_by := coalesce(new.canceled_by, case when coalesce(current_setting('vertexa.ag_write', true), '') = '1' then 'paciente' else 'equipe' end);
  elsif new.status <> 'desmarcado' and old.status = 'desmarcado' then
    new.canceled_at := null; new.canceled_by := null; new.patient_confirmed_at := null;
  end if;
  if new.starts_at is distinct from old.starts_at or new.professional_id is distinct from old.professional_id then new.patient_confirmed_at := null; end if;
  return new;
end $$;
drop trigger if exists trg_appointments_ag_before on public.appointments;
create trigger trg_appointments_ag_before before insert or update on public.appointments for each row execute function private.tg_appointments_ag_before();

-- AFTER: lembrete in-app da consulta (agenda o aviso; desmarcar, remarcar ou passar do horário cancela/recalcula)
create or replace function private.ag_sync_reminder(p_appt public.appointments) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.ag_settings := private.ag_cfg(p_appt.clinic_id); v_due timestamptz;
begin
  if p_appt.patient_id is null or p_appt.status = 'desmarcado' or p_appt.type not in ('consulta','retorno') or p_appt.starts_at <= now() or not c.reminder_enabled then
    update public.ag_reminders set status = 'cancelled', cancel_reason = case when p_appt.status = 'desmarcado' then 'Consulta desmarcada' when not c.reminder_enabled then 'Lembrete desligado' else 'Consulta fora da agenda de avisos' end, updated_at = now()
     where appointment_id = p_appt.id and status in ('scheduled','failed');
    return;
  end if;
  v_due := p_appt.starts_at - make_interval(hours => c.reminder_hours);
  insert into public.ag_reminders (appointment_id, clinic_id, patient_id, due_at)
  values (p_appt.id, p_appt.clinic_id, p_appt.patient_id, v_due)
  on conflict (appointment_id) do update
    set due_at = excluded.due_at, patient_id = excluded.patient_id, updated_at = now(),
        status = case when public.ag_reminders.due_at is distinct from excluded.due_at or public.ag_reminders.status = 'cancelled' then 'scheduled' else public.ag_reminders.status end,
        attempts = case when public.ag_reminders.due_at is distinct from excluded.due_at or public.ag_reminders.status = 'cancelled' then 0 else public.ag_reminders.attempts end,
        cancel_reason = null, last_error = null,
        sent_at = case when public.ag_reminders.due_at is distinct from excluded.due_at or public.ag_reminders.status = 'cancelled' then null else public.ag_reminders.sent_at end;
end $$;

create or replace function private.tg_appointments_ag_after() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform private.ag_sync_reminder(new);
  exception when others then
    raise warning 'ag lembrete trigger ignorado: %', sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists trg_appointments_ag_after on public.appointments;
create trigger trg_appointments_ag_after after insert or update on public.appointments for each row execute function private.tg_appointments_ag_after();

-- RLS aditiva: Gestor e Recepção operam a agenda da clínica (o admin já operava). Financeiro e Estoque continuam fora. Sem exclusão física para quem só é Recepção.
drop policy if exists appointments_select_ag on public.appointments;
create policy appointments_select_ag on public.appointments for select to authenticated using ( private.ag_can_manage(clinic_id) );
drop policy if exists appointments_insert_ag on public.appointments;
create policy appointments_insert_ag on public.appointments for insert to authenticated with check ( private.ag_can_manage(clinic_id) );
drop policy if exists appointments_update_ag on public.appointments;
create policy appointments_update_ag on public.appointments for update to authenticated using ( private.ag_can_manage(clinic_id) ) with check ( private.ag_can_manage(clinic_id) );

-- ───────────────────────── 4) Horários livres: UMA regra para listar e para reservar
-- Devolve a unidade do horário (ou nulo = indisponível). Conferência: dentro de uma faixa do profissional, fora de bloqueio, sem consulta da agenda por cima,
-- no futuro e (para o paciente) respeitando antecedência mínima e janela máxima. VOLÁTIL de propósito: depois do advisory lock precisa enxergar o que a outra sessão gravou.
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
   order by x.start_time limit 1;
  if v_unit is null then return null; end if;
  if exists (select 1 from public.ag_blocks k where k.clinic_id = p_clinic and (k.professional_id = p_pro or k.professional_id is null) and k.starts_at < v_end and k.ends_at > p_start) then return null; end if;
  if exists (select 1 from public.appointments a where a.professional_id = p_pro and a.status <> 'desmarcado' and a.type <> 'previsao_retorno'
                and (p_ignore is null or a.id <> p_ignore)
                and a.starts_at < v_end and coalesce(a.ends_at, a.starts_at + interval '30 minutes') > p_start) then return null; end if;
  return v_unit;
end $$;

create or replace function private.ag_slots(p_clinic uuid, p_service uuid, p_pro uuid, p_unit uuid, p_from date, p_to date)
returns table (s_pro uuid, s_unit uuid, s_start timestamptz, s_end timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_dur int; c public.ag_settings;
begin
  select a.duration_min into v_dur from public.ag_services a join public.fin_services s on s.id = a.service_id
   where a.service_id = p_service and s.clinic_id = p_clinic and s.is_active and a.online_enabled;
  if v_dur is null or p_from is null or p_to is null or p_to < p_from or p_to - p_from > 31 then return; end if;
  c := private.ag_cfg(p_clinic);
  return query
  select distinct sp.professional_id, f.u, f.s, f.s + make_interval(mins => v_dur)
    from public.ag_service_professionals sp
    join public.professionals pr on pr.id = sp.professional_id and pr.clinic_id = p_clinic and coalesce(pr.status, 'active') = 'active'
    join public.ag_availability b on b.professional_id = sp.professional_id and b.is_active
    cross join generate_series(0, p_to - p_from) k
    cross join lateral generate_series((p_from + k) + b.start_time, (p_from + k) + b.end_time - make_interval(mins => v_dur), make_interval(mins => c.slot_step_min)) g
    cross join lateral (select (g at time zone 'America/Sao_Paulo') as s, private.ag_free_unit(p_clinic, sp.professional_id, (g at time zone 'America/Sao_Paulo'), v_dur, null, true, p_unit) as u) f
   where sp.service_id = p_service and (p_pro is null or sp.professional_id = p_pro)
     and b.weekday = extract(isodow from (p_from + k))::int and f.u is not null
     and private.ag_is_clinical(sp.professional_id);
end $$;

-- Escolhe o profissional livre (candidatos em ordem de id, sempre a mesma ordem = sem deadlock) segurando o lock dele até o fim da transação.
create or replace function private.ag_pick(p_clinic uuid, p_cands uuid[], p_start timestamptz, p_dur int, p_unit uuid, p_rules boolean, p_ignore uuid, out o_pro uuid, out o_unit uuid)
language plpgsql security definer set search_path = '' as $$
declare k uuid; u uuid;
begin
  foreach k in array (select coalesce(array_agg(x order by x), '{}'::uuid[]) from unnest(p_cands) x) loop
    perform pg_advisory_xact_lock(hashtextextended('ag:' || k::text, 0));
    u := private.ag_free_unit(p_clinic, k, p_start, p_dur, p_ignore, p_rules, p_unit);
    if u is not null then o_pro := k; o_unit := u; return; end if;
  end loop;
end $$;

create or replace function private.ag_notify(p_patient uuid, p_title text, p_body text) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (patient_id, type, title, body) values (p_patient, 'system', left(p_title, 120), left(p_body, 1000))
$$;

create or replace function private.ag_when(p_ts timestamptz) returns text
language sql immutable set search_path = '' as $$
  select to_char(p_ts at time zone 'America/Sao_Paulo', 'DD/MM') || ' às ' || to_char(p_ts at time zone 'America/Sao_Paulo', 'HH24:MI')
$$;

create or replace function private.ag_type_of(p_category text) returns text
language sql immutable set search_path = '' as $$ select case when p_category = 'consulta' then 'consulta' else 'outros' end $$;

-- ───────────────────────── 5) Painel: configuração
create or replace function public.ag_my_access(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_pro uuid;
begin
  select pr.id into v_pro from public.professionals pr where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active' limit 1;
  return jsonb_build_object('can_manage', private.ag_can_manage(p_clinic), 'is_admin', private.is_clinic_admin(p_clinic),
    'professional_id', v_pro, 'can_config_own', v_pro is not null and private.ag_is_clinical(v_pro) and private.clinic_is_operational(p_clinic));
end $$;

create or replace function public.ag_get_settings(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.ag_settings;
begin
  if not (private.ag_can_manage(p_clinic) or private.is_clinic_staff(p_clinic)) then raise exception 'forbidden' using errcode = '42501'; end if;
  c := private.ag_cfg(p_clinic);
  return jsonb_build_object('self_booking_enabled', c.self_booking_enabled, 'confirm_mode', c.confirm_mode, 'min_notice_hours', c.min_notice_hours, 'max_window_days', c.max_window_days,
    'cancel_notice_hours', c.cancel_notice_hours, 'reminder_enabled', c.reminder_enabled, 'reminder_hours', c.reminder_hours, 'slot_step_min', c.slot_step_min);
end $$;

create or replace function public.ag_set_settings(p_clinic uuid, p_enabled boolean, p_confirm_mode text, p_min_notice_hours int, p_max_window_days int, p_cancel_notice_hours int,
  p_reminder_enabled boolean, p_reminder_hours int, p_slot_step_min int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.ag_can_manage(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_confirm_mode not in ('auto','recepcao') or p_min_notice_hours not between 0 and 720 or p_max_window_days not between 1 and 365 or p_cancel_notice_hours not between 0 and 720
     or p_reminder_hours not between 1 and 168 or p_slot_step_min not between 5 and 120 then
    raise exception 'INVALID_SETTINGS' using errcode = '22023';
  end if;
  insert into public.ag_settings (clinic_id, self_booking_enabled, confirm_mode, min_notice_hours, max_window_days, cancel_notice_hours, reminder_enabled, reminder_hours, slot_step_min, updated_by_profile_id)
  values (p_clinic, coalesce(p_enabled, false), p_confirm_mode, p_min_notice_hours, p_max_window_days, p_cancel_notice_hours, coalesce(p_reminder_enabled, false), p_reminder_hours, p_slot_step_min, private.current_profile_id())
  on conflict (clinic_id) do update set self_booking_enabled = excluded.self_booking_enabled, confirm_mode = excluded.confirm_mode, min_notice_hours = excluded.min_notice_hours,
    max_window_days = excluded.max_window_days, cancel_notice_hours = excluded.cancel_notice_hours, reminder_enabled = excluded.reminder_enabled, reminder_hours = excluded.reminder_hours,
    slot_step_min = excluded.slot_step_min, updated_at = now(), updated_by_profile_id = excluded.updated_by_profile_id;
  -- lembrete desligado cancela os já agendados; ligado/alterado recalcula os das consultas futuras
  perform private.ag_sync_reminder(a) from public.appointments a where a.clinic_id = p_clinic and a.starts_at > now() and a.patient_id is not null;
end $$;

create or replace function public.ag_list_services(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.ag_can_manage(p_clinic) or private.is_clinic_staff(p_clinic)) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'category', s.category, 'duration_min', a.duration_min, 'online_enabled', coalesce(a.online_enabled, false),
      'professional_ids', coalesce((select jsonb_agg(sp.professional_id) from public.ag_service_professionals sp where sp.service_id = s.id), '[]'::jsonb)) order by s.name)
    from public.fin_services s left join public.ag_services a on a.service_id = s.id where s.clinic_id = p_clinic and s.is_active), '[]'::jsonb);
end $$;

create or replace function public.ag_save_service(p_service uuid, p_duration_min int, p_online boolean, p_professionals uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; p uuid;
begin
  select clinic_id into v_clinic from public.fin_services where id = p_service and is_active;
  if v_clinic is null then raise exception 'SERVICE_NOT_FOUND' using errcode = 'P0002'; end if;
  if not private.ag_can_manage(v_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_duration_min is null or p_duration_min not between 5 and 480 then raise exception 'INVALID_DURATION' using errcode = '22023'; end if;
  foreach p in array coalesce(p_professionals, '{}'::uuid[]) loop
    if private.ag_pro_clinic(p) is distinct from v_clinic or not private.ag_is_clinical(p) then raise exception 'INVALID_PROFESSIONAL' using errcode = '22023'; end if;
  end loop;
  if coalesce(p_online, false) and cardinality(coalesce(p_professionals, '{}'::uuid[])) = 0 then raise exception 'PROFESSIONAL_REQUIRED' using errcode = '22023'; end if;
  insert into public.ag_services (service_id, clinic_id, duration_min, online_enabled) values (p_service, v_clinic, p_duration_min, coalesce(p_online, false))
  on conflict (service_id) do update set duration_min = excluded.duration_min, online_enabled = excluded.online_enabled, updated_at = now();
  delete from public.ag_service_professionals where service_id = p_service;
  insert into public.ag_service_professionals (service_id, professional_id, clinic_id) select p_service, x, v_clinic from unnest(coalesce(p_professionals, '{}'::uuid[])) x group by x;
end $$;

create or replace function public.ag_list_professionals(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.ag_can_manage(p_clinic) or private.is_clinic_staff(p_clinic)) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', pr.id, 'name', coalesce(pf.full_name, 'Profissional'), 'is_self', pr.profile_id = private.current_profile_id(),
            'can_config', private.ag_can_config(pr.id)) order by pf.full_name)
    from public.professionals pr left join public.profiles pf on pf.id = pr.profile_id
   where pr.clinic_id = p_clinic and private.ag_is_clinical(pr.id)
     and (private.ag_can_manage(p_clinic) or pr.profile_id = private.current_profile_id())), '[]'::jsonb);
end $$;

-- ───────────────────────── 6) Painel: disponibilidade e bloqueios
create or replace function public.ag_get_availability(p_professional uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.ag_can_config(p_professional) then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'bands', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'unit_id', b.unit_id, 'weekday', b.weekday, 'start_time', to_char(b.start_time, 'HH24:MI'), 'end_time', to_char(b.end_time, 'HH24:MI'))
                       order by b.weekday, b.start_time) from public.ag_availability b where b.professional_id = p_professional and b.is_active), '[]'::jsonb),
    'blocks', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'kind', k.kind, 'starts_at', k.starts_at, 'ends_at', k.ends_at, 'note', k.note, 'clinic_wide', k.professional_id is null) order by k.starts_at)
                        from public.ag_blocks k where (k.professional_id = p_professional or (k.professional_id is null and k.clinic_id = private.ag_pro_clinic(p_professional))) and k.ends_at > now() - interval '7 days'), '[]'::jsonb));
end $$;

-- Substitui TODAS as faixas do profissional (a tela manda o conjunto completo). Faixas do mesmo dia e unidade não podem se sobrepor.
create or replace function public.ag_save_bands(p_professional uuid, p_bands jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid := private.ag_pro_clinic(p_professional); b jsonb; v_n int := 0; v_wd int; v_s time; v_e time; v_u uuid;
begin
  if not private.ag_can_config(p_professional) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not private.ag_is_clinical(p_professional) then raise exception 'INVALID_PROFESSIONAL' using errcode = '22023'; end if;
  if p_bands is null or jsonb_typeof(p_bands) <> 'array' or jsonb_array_length(p_bands) > 60 then raise exception 'INVALID_BANDS' using errcode = '22023'; end if;
  create temp table if not exists ag_tmp_bands (wd int, s time, e time, u uuid) on commit drop;
  delete from ag_tmp_bands;
  for b in select value from jsonb_array_elements(p_bands) loop
    begin
      v_wd := (b ->> 'weekday')::int; v_s := (b ->> 'start_time')::time; v_e := (b ->> 'end_time')::time; v_u := nullif(b ->> 'unit_id', '')::uuid;
    exception when others then raise exception 'INVALID_BANDS' using errcode = '22023'; end;
    if v_wd not between 1 and 7 or v_s is null or v_e is null or v_e <= v_s then raise exception 'INVALID_BANDS' using errcode = '22023'; end if;
    if v_u is not null and not exists (select 1 from public.clinic_units un where un.id = v_u and un.clinic_id = v_clinic and un.is_active) then raise exception 'INVALID_UNIT' using errcode = '22023'; end if;
    insert into ag_tmp_bands values (v_wd, v_s, v_e, v_u);
  end loop;
  if exists (select 1 from ag_tmp_bands x join ag_tmp_bands y on x.wd = y.wd and coalesce(x.u, '00000000-0000-0000-0000-000000000000') = coalesce(y.u, '00000000-0000-0000-0000-000000000000')
                and (x.s, x.e) <> (y.s, y.e) and x.s < y.e and y.s < x.e) then raise exception 'BANDS_OVERLAP' using errcode = '22023'; end if;
  delete from public.ag_availability where professional_id = p_professional;
  insert into public.ag_availability (clinic_id, professional_id, unit_id, weekday, start_time, end_time) select distinct v_clinic, p_professional, u, wd, s, e from ag_tmp_bands;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Bloqueio (férias, folga, intervalo). professional nulo = feriado da clínica (só quem opera a agenda). Devolve quantas consultas já marcadas caem dentro (não cancela nenhuma).
create or replace function public.ag_add_block(p_clinic uuid, p_professional uuid, p_starts_at timestamptz, p_ends_at timestamptz, p_kind text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_conf int;
begin
  if p_professional is null then
    if not private.ag_can_manage(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  else
    if private.ag_pro_clinic(p_professional) is distinct from p_clinic or not private.ag_can_config(p_professional) then raise exception 'forbidden' using errcode = '42501'; end if;
  end if;
  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at or p_ends_at - p_starts_at > interval '400 days' or p_kind not in ('ferias','folga','intervalo','feriado','outro') then
    raise exception 'INVALID_BLOCK' using errcode = '22023';
  end if;
  insert into public.ag_blocks (clinic_id, professional_id, kind, starts_at, ends_at, note, created_by_profile_id)
  values (p_clinic, p_professional, p_kind, p_starts_at, p_ends_at, private.ag_clean(p_note, 200), private.current_profile_id()) returning id into v_id;
  select count(*) into v_conf from public.appointments a where a.clinic_id = p_clinic and (p_professional is null or a.professional_id = p_professional) and a.status <> 'desmarcado'
     and a.starts_at < p_ends_at and coalesce(a.ends_at, a.starts_at + interval '30 minutes') > p_starts_at;
  return jsonb_build_object('id', v_id, 'conflicts', v_conf);
end $$;

create or replace function public.ag_remove_block(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare k public.ag_blocks;
begin
  select * into k from public.ag_blocks where id = p_id;
  if k.id is null then raise exception 'BLOCK_NOT_FOUND' using errcode = 'P0002'; end if;
  if k.professional_id is null then
    if not private.ag_can_manage(k.clinic_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  elsif not private.ag_can_config(k.professional_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.ag_blocks where id = p_id;
end $$;

-- Agenda da equipe com nomes (Recepção/Gestor não leem pacientes direto): só compromissos, sem ficha clínica.
create or replace function public.ag_agenda_list(p_clinic uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.ag_can_manage(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(a) || jsonb_build_object('patient_name', pp.full_name, 'professional_name', pf.full_name) order by a.starts_at)
    from public.appointments a
    left join public.patients pt on pt.id = a.patient_id left join public.profiles pp on pp.id = pt.profile_id
    left join public.professionals pr on pr.id = a.professional_id left join public.profiles pf on pf.id = pr.profile_id
   where a.clinic_id = p_clinic and a.starts_at >= p_from and a.starts_at < p_to), '[]'::jsonb);
end $$;

-- ───────────────────────── 7) Paciente: opções, horários, reserva
create or replace function private.ag_me(out o_patient uuid, out o_clinic uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  select pt.id, pt.clinic_id into o_patient, o_clinic from public.patients pt where pt.profile_id = private.current_profile_id() limit 1;
  if o_patient is null then raise exception 'forbidden: patient only' using errcode = '42501'; end if;
end $$;

create or replace function private.ag_me_write(out o_patient uuid, out o_clinic uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  select m.o_patient, m.o_clinic into o_patient, o_clinic from private.ag_me() m;
  if not private.clinic_is_operational(o_clinic) then raise exception 'CLINIC_SUSPENDED' using errcode = '42501'; end if;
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
    'units', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name) order by u.is_primary desc, u.name) from public.clinic_units u where u.clinic_id = v_clinic and u.is_active), '[]'::jsonb),
    'services', case when not c.self_booking_enabled then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'duration_min', a.duration_min,
        'professionals', coalesce((select jsonb_agg(jsonb_build_object('id', pr.id, 'name', coalesce(pf.full_name, 'Profissional')) order by pf.full_name)
            from public.ag_service_professionals sp join public.professionals pr on pr.id = sp.professional_id and coalesce(pr.status, 'active') = 'active'
            left join public.profiles pf on pf.id = pr.profile_id where sp.service_id = s.id and private.ag_is_clinical(pr.id)), '[]'::jsonb)) order by s.name)
      from public.fin_services s join public.ag_services a on a.service_id = s.id
     where s.clinic_id = v_clinic and s.is_active and a.online_enabled
       and exists (select 1 from public.ag_service_professionals sp where sp.service_id = s.id and private.ag_is_clinical(sp.professional_id))), '[]'::jsonb) end);
end $$;

-- Horários livres: só horários. Nunca devolve consulta nem nome de paciente. Cada horário traz um profissional livre (com "qualquer um" cada hora aparece uma vez).
create or replace function public.my_agenda_slots(p_service uuid, p_professional uuid, p_from date, p_to date, p_unit uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_patient uuid; v_clinic uuid;
begin
  select m.o_patient, m.o_clinic into v_patient, v_clinic from private.ag_me() m;
  if not private.clinic_is_operational(v_clinic) or not (private.ag_cfg(v_clinic)).self_booking_enabled then return '[]'::jsonb; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 31 then raise exception 'INVALID_RANGE' using errcode = '22023'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('starts_at', x.s_start, 'ends_at', x.s_end, 'professional_id', x.s_pro, 'professional_name', coalesce(pf.full_name, 'Profissional'), 'unit_id', x.s_unit) order by x.s_start)
      from (select distinct on (s.s_start) s.* from private.ag_slots(v_clinic, p_service, p_professional, p_unit, p_from, p_to) s order by s.s_start, s.s_pro) x
      join public.professionals pr on pr.id = x.s_pro left join public.profiles pf on pf.id = pr.profile_id), '[]'::jsonb);
end $$;

create or replace function public.my_agenda_book(p_service uuid, p_professional uuid, p_starts_at timestamptz, p_unit uuid default null, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_patient uuid; v_clinic uuid; c public.ag_settings; s record; v_dur int; v_pro uuid; v_unit uuid; v_id uuid; v_cands uuid[]; v_status text;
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
  v_status := case when c.confirm_mode = 'auto' then 'confirmado' else 'pendente' end;
  perform set_config('vertexa.ag_write', '1', true);
  begin
    insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, notes, type, status, origin, service_id, unit_id)
    values (v_clinic, v_patient, v_pro, s.name, p_starts_at, p_starts_at + make_interval(mins => v_dur), private.ag_clean(p_note, 300), private.ag_type_of(s.category), v_status, 'paciente', p_service, v_unit)
    returning id into v_id;
  exception when exclusion_violation then
    perform set_config('vertexa.ag_write', '', true);
    raise exception 'SLOT_UNAVAILABLE' using errcode = '22023';
  end;
  perform set_config('vertexa.ag_write', '', true);
  perform private.ag_dispatch(v_clinic, v_id);
  return jsonb_build_object('id', v_id, 'starts_at', p_starts_at, 'ends_at', p_starts_at + make_interval(mins => v_dur), 'status', v_status, 'professional_id', v_pro, 'service_name', s.name);
end $$;

-- ───────────────────────── 8) Paciente: minhas consultas, cancelar, remarcar, confirmar presença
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
        'id', a.id, 'starts_at', a.starts_at, 'ends_at', a.ends_at, 'status', a.status, 'title', a.title, 'type', a.type, 'origin', a.origin,
        'service_id', a.service_id, 'professional_id', a.professional_id,
        'professional_name', pf.full_name, 'unit_name', un.name, 'patient_confirmed_at', a.patient_confirmed_at, 'canceled_by', a.canceled_by,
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

create or replace function public.my_agenda_cancel(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_patient uuid; v_clinic uuid; c public.ag_settings; a public.appointments;
begin
  select m.o_patient, m.o_clinic into v_patient, v_clinic from private.ag_me_write() m;
  c := private.ag_cfg(v_clinic);
  select * into a from public.appointments where id = p_id and patient_id = v_patient and clinic_id = v_clinic for update;
  if a.id is null or a.status = 'desmarcado' or a.type not in ('consulta','retorno') then raise exception 'APPOINTMENT_NOT_FOUND' using errcode = 'P0002'; end if;
  if a.starts_at < now() + make_interval(hours => c.cancel_notice_hours) then raise exception 'TOO_LATE' using errcode = '22023'; end if;
  perform set_config('vertexa.ag_write', '1', true);
  update public.appointments set status = 'desmarcado' where id = p_id;
  perform set_config('vertexa.ag_write', '', true);
  -- o gatilho já cancela o lembrete; reforço explícito para não depender da ordem
  update public.ag_reminders set status = 'cancelled', cancel_reason = 'Consulta desmarcada', updated_at = now() where appointment_id = p_id and status in ('scheduled','failed');
end $$;

create or replace function public.my_agenda_reschedule(p_id uuid, p_starts_at timestamptz, p_professional uuid default null, p_unit uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_patient uuid; v_clinic uuid; c public.ag_settings; a public.appointments; v_dur int; v_cands uuid[]; v_pro uuid; v_unit uuid; v_status text;
begin
  select m.o_patient, m.o_clinic into v_patient, v_clinic from private.ag_me_write() m;
  c := private.ag_cfg(v_clinic);
  if not c.self_booking_enabled then raise exception 'SELF_BOOKING_OFF' using errcode = '42501'; end if;
  select * into a from public.appointments where id = p_id and patient_id = v_patient and clinic_id = v_clinic for update;
  if a.id is null or a.status = 'desmarcado' or a.type not in ('consulta','retorno') then raise exception 'APPOINTMENT_NOT_FOUND' using errcode = 'P0002'; end if;
  if a.starts_at < now() + make_interval(hours => c.cancel_notice_hours) then raise exception 'TOO_LATE' using errcode = '22023'; end if;
  v_dur := greatest(5, coalesce((extract(epoch from (a.ends_at - a.starts_at)) / 60)::int, 30));
  if p_professional is not null and a.service_id is not null then
    select coalesce(array_agg(sp.professional_id), '{}'::uuid[]) into v_cands from public.ag_service_professionals sp
     where sp.service_id = a.service_id and sp.professional_id = p_professional and private.ag_is_clinical(sp.professional_id);
  elsif a.service_id is not null and a.professional_id is null then
    select coalesce(array_agg(sp.professional_id), '{}'::uuid[]) into v_cands from public.ag_service_professionals sp where sp.service_id = a.service_id and private.ag_is_clinical(sp.professional_id);
  else
    v_cands := case when a.professional_id is null then '{}'::uuid[] else array[a.professional_id] end;
  end if;
  select k.o_pro, k.o_unit into v_pro, v_unit from private.ag_pick(v_clinic, v_cands, p_starts_at, v_dur, p_unit, true, a.id) k;
  if v_pro is null then raise exception 'SLOT_UNAVAILABLE' using errcode = '22023'; end if;
  v_status := case when c.confirm_mode = 'auto' then 'confirmado' else 'pendente' end;
  perform set_config('vertexa.ag_write', '1', true);
  begin
    update public.appointments set starts_at = p_starts_at, ends_at = p_starts_at + make_interval(mins => v_dur), professional_id = v_pro, unit_id = v_unit, status = v_status, patient_confirmed_at = null where id = p_id;
  exception when exclusion_violation then
    perform set_config('vertexa.ag_write', '', true);
    raise exception 'SLOT_UNAVAILABLE' using errcode = '22023';
  end;
  perform set_config('vertexa.ag_write', '', true);
  perform private.ag_dispatch(v_clinic, p_id);
  return jsonb_build_object('id', p_id, 'starts_at', p_starts_at, 'status', v_status, 'professional_id', v_pro);
end $$;

create or replace function public.my_agenda_confirm(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_patient uuid; v_clinic uuid;
begin
  select m.o_patient, m.o_clinic into v_patient, v_clinic from private.ag_me_write() m;
  update public.appointments set patient_confirmed_at = now()
   where id = p_id and patient_id = v_patient and clinic_id = v_clinic and status <> 'desmarcado' and type in ('consulta','retorno') and starts_at > now();
  if not found then raise exception 'APPOINTMENT_NOT_FOUND' using errcode = 'P0002'; end if;
end $$;

-- ───────────────────────── 9) "Falar com a secretária"
create or replace function public.my_agenda_request(p_service uuid default null, p_professional uuid default null, p_days int[] default '{}', p_period text default 'qualquer',
  p_note text default null, p_reason text default 'preferencia') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_patient uuid; v_clinic uuid; v_id uuid; v_days smallint[];
begin
  select m.o_patient, m.o_clinic into v_patient, v_clinic from private.ag_me_write() m;
  if p_period not in ('manha','tarde','noite','qualquer') or p_reason not in ('preferencia','sem_horario','desligado') then raise exception 'INVALID_REQUEST' using errcode = '22023'; end if;
  select coalesce(array_agg(distinct d::smallint order by d::smallint), '{}'::smallint[]) into v_days from unnest(coalesce(p_days, '{}'::int[])) d;
  if exists (select 1 from unnest(v_days) d where d not between 1 and 7) then raise exception 'INVALID_REQUEST' using errcode = '22023'; end if;
  if p_service is not null and not exists (select 1 from public.fin_services s where s.id = p_service and s.clinic_id = v_clinic and s.is_active) then raise exception 'INVALID_REQUEST' using errcode = '22023'; end if;
  if p_professional is not null and private.ag_pro_clinic(p_professional) is distinct from v_clinic then raise exception 'INVALID_REQUEST' using errcode = '22023'; end if;
  if (select count(*) from public.ag_requests r where r.patient_id = v_patient and r.status = 'aberto') >= 3 then raise exception 'TOO_MANY_REQUESTS' using errcode = '22023'; end if;
  insert into public.ag_requests (clinic_id, patient_id, service_id, professional_id, preferred_days, preferred_period, note, reason)
  values (v_clinic, v_patient, p_service, p_professional, v_days, p_period, private.ag_clean(p_note, 500), p_reason) returning id into v_id;
  return v_id;
end $$;

create or replace function public.my_agenda_cancel_request(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_patient uuid; v_clinic uuid;
begin
  select m.o_patient, m.o_clinic into v_patient, v_clinic from private.ag_me_write() m;
  update public.ag_requests set status = 'cancelado', handled_at = now() where id = p_id and patient_id = v_patient and status = 'aberto';
  if not found then raise exception 'REQUEST_NOT_FOUND' using errcode = 'P0002'; end if;
end $$;

-- Fila da Recepção: só dado administrativo (nome, contato do cadastro mínimo não é lido aqui), nunca ficha clínica.
create or replace function public.ag_requests_list(p_clinic uuid, p_status text default 'aberto') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.ag_can_manage(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'patient_id', r.patient_id, 'patient_name', coalesce(pp.full_name, 'Paciente'), 'service_id', r.service_id, 'service_name', fs.name,
      'professional_id', r.professional_id, 'professional_name', pf.full_name, 'preferred_days', r.preferred_days, 'preferred_period', r.preferred_period, 'note', r.note, 'reason', r.reason,
      'status', r.status, 'refusal_reason', r.refusal_reason, 'appointment_id', r.appointment_id, 'created_at', r.created_at, 'handled_at', r.handled_at,
      'duration_min', (select a.duration_min from public.ag_services a where a.service_id = r.service_id)) order by r.created_at)
    from public.ag_requests r join public.patients pt on pt.id = r.patient_id left join public.profiles pp on pp.id = pt.profile_id
    left join public.fin_services fs on fs.id = r.service_id left join public.professionals pr on pr.id = r.professional_id left join public.profiles pf on pf.id = pr.profile_id
   where r.clinic_id = p_clinic and (p_status is null or p_status = 'todos' or r.status = p_status)), '[]'::jsonb);
end $$;

create or replace function public.ag_request_schedule(p_request uuid, p_professional uuid, p_starts_at timestamptz, p_ends_at timestamptz default null, p_service uuid default null, p_notes text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.ag_requests; v_svc uuid; s record; v_end timestamptz; v_id uuid; v_unit uuid;
begin
  select * into r from public.ag_requests where id = p_request for update;
  if r.id is null then raise exception 'REQUEST_NOT_FOUND' using errcode = 'P0002'; end if;
  if not private.ag_can_manage(r.clinic_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if r.status <> 'aberto' then raise exception 'REQUEST_CLOSED' using errcode = '22023'; end if;
  if p_starts_at is null or p_starts_at <= now() or p_professional is null or private.ag_pro_clinic(p_professional) is distinct from r.clinic_id or not private.ag_is_clinical(p_professional) then
    raise exception 'INVALID_APPOINTMENT' using errcode = '22023';
  end if;
  v_svc := coalesce(p_service, r.service_id);
  select fs.name, fs.category, a.duration_min into s from (select 1) x left join public.fin_services fs on fs.id = v_svc and fs.clinic_id = r.clinic_id left join public.ag_services a on a.service_id = v_svc;
  v_end := coalesce(p_ends_at, p_starts_at + make_interval(mins => coalesce(s.duration_min, 30)));
  if v_end <= p_starts_at or v_end - p_starts_at > interval '8 hours' then raise exception 'INVALID_APPOINTMENT' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ag:' || p_professional::text, 0));
  if exists (select 1 from public.appointments a where a.professional_id = p_professional and a.status <> 'desmarcado' and a.type <> 'previsao_retorno' and a.starts_at < v_end and coalesce(a.ends_at, a.starts_at + interval '30 minutes') > p_starts_at) then
    raise exception 'SLOT_UNAVAILABLE' using errcode = '22023';
  end if;
  select un.id into v_unit from public.clinic_units un where un.clinic_id = r.clinic_id and un.is_primary and un.is_active;
  perform set_config('vertexa.ag_write', '1', true);
  begin
    insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, notes, type, status, origin, service_id, unit_id)
    values (r.clinic_id, r.patient_id, p_professional, coalesce(s.name, 'Consulta'), p_starts_at, v_end, private.ag_clean(p_notes, 300), private.ag_type_of(coalesce(s.category, 'consulta')), 'confirmado', 'pedido', v_svc, v_unit)
    returning id into v_id;
  exception when exclusion_violation then
    perform set_config('vertexa.ag_write', '', true);
    raise exception 'SLOT_UNAVAILABLE' using errcode = '22023';
  end;
  perform set_config('vertexa.ag_write', '', true);
  update public.ag_requests set status = 'marcado', appointment_id = v_id, handled_by_profile_id = private.current_profile_id(), handled_at = now() where id = r.id;
  perform private.ag_notify(r.patient_id, 'Consulta marcada', 'A clínica marcou sua consulta para ' || private.ag_when(p_starts_at) || '. Veja em Minhas consultas.');
  perform private.ag_dispatch(r.clinic_id, v_id);
  return v_id;
end $$;

create or replace function public.ag_request_refuse(p_request uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.ag_requests; v_reason text := private.ag_clean(p_reason, 300);
begin
  select * into r from public.ag_requests where id = p_request for update;
  if r.id is null then raise exception 'REQUEST_NOT_FOUND' using errcode = 'P0002'; end if;
  if not private.ag_can_manage(r.clinic_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if r.status <> 'aberto' then raise exception 'REQUEST_CLOSED' using errcode = '22023'; end if;
  if v_reason is null or char_length(v_reason) < 3 then raise exception 'REASON_REQUIRED' using errcode = '22023'; end if;
  update public.ag_requests set status = 'recusado', refusal_reason = v_reason, handled_by_profile_id = private.current_profile_id(), handled_at = now() where id = r.id;
  perform private.ag_notify(r.patient_id, 'Pedido de consulta', 'A clínica não conseguiu atender seu pedido de consulta. Motivo: ' || v_reason);
end $$;

-- ───────────────────────── 10) Lembretes in-app (sem WhatsApp/e-mail real)
create or replace function private.ag_dispatch(p_clinic uuid, p_appt uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_sent int := 0; v_failed int := 0; v_expired int := 0; v_title text; v_msg text; v_err text;
begin
  for r in
    select m.id as rid, m.clinic_id, m.patient_id, m.appointment_id, a.starts_at, a.status as appt_status, pt.profile_id, pf.full_name
      from public.ag_reminders m
      join public.appointments a on a.id = m.appointment_id
      join public.patients pt on pt.id = m.patient_id left join public.profiles pf on pf.id = pt.profile_id
     where m.status in ('scheduled','failed') and m.due_at <= now() and m.attempts < 3 and (p_clinic is null or m.clinic_id = p_clinic) and (p_appt is null or m.appointment_id = p_appt)
       and coalesce((select s.reminder_enabled from public.ag_settings s where s.clinic_id = m.clinic_id), false)
     order by m.due_at, m.id for update of m skip locked
  loop
    if r.appt_status = 'desmarcado' or r.starts_at <= now() then
      update public.ag_reminders set status = 'cancelled', cancel_reason = case when r.appt_status = 'desmarcado' then 'Consulta desmarcada' else 'Expirado' end, updated_at = now() where id = r.rid;
      v_expired := v_expired + 1; continue;
    end if;
    v_title := 'Lembrete de consulta';
    v_msg := format('Olá, %s! Sua consulta é em %s. Confirme sua presença em Minhas consultas.',
      coalesce(nullif(split_part(btrim(coalesce(r.full_name, '')), ' ', 1), ''), 'paciente'), private.ag_when(r.starts_at));
    begin
      if r.profile_id is null then raise exception 'Paciente sem conta no app'; end if;
      insert into public.notifications (patient_id, type, title, body) values (r.patient_id, 'reminder', v_title, left(v_msg, 1000));
      insert into public.communication_log (clinic_id, patient_id, channel, source, ref_id, subject, body, status, administrative, finished_at)
      values (r.clinic_id, r.patient_id, 'app', 'reminder', r.appointment_id, v_title, v_msg, 'sent', false, now());
      update public.ag_reminders set status = 'sent', attempts = attempts + 1, sent_at = now(), last_error = null, updated_at = now() where id = r.rid;
      v_sent := v_sent + 1;
    exception when others then
      get stacked diagnostics v_err = message_text;
      update public.ag_reminders set status = 'failed', attempts = attempts + 1, last_error = left(v_err, 300), updated_at = now() where id = r.rid;
      v_failed := v_failed + 1;
    end;
  end loop;
  return jsonb_build_object('sent', v_sent, 'failed', v_failed, 'expired', v_expired);
end $$;

create or replace function public.ag_dispatch_reminders(p_clinic uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if private.current_profile_id() is not null then
    if p_clinic is null or not private.ag_can_manage(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  elsif coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') <> 'service_role' and session_user not in ('postgres','supabase_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return private.ag_dispatch(p_clinic, null);
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('c2055-ag-reminders', '*/10 * * * *', $cron$select private.ag_dispatch(null, null);$cron$);
  end if;
end $$;

-- ───────────────────────── 11) Permissões de execução
revoke all on function
  private.ag_can_manage(uuid), private.ag_is_clinical(uuid), private.ag_pro_clinic(uuid), private.ag_can_config(uuid), private.ag_cfg(uuid), private.ag_clean(text, int),
  private.tg_appointments_ag_before(), private.ag_sync_reminder(public.appointments), private.tg_appointments_ag_after(),
  private.ag_free_unit(uuid, uuid, timestamptz, int, uuid, boolean, uuid), private.ag_slots(uuid, uuid, uuid, uuid, date, date),
  private.ag_pick(uuid, uuid[], timestamptz, int, uuid, boolean, uuid), private.ag_notify(uuid, text, text), private.ag_when(timestamptz), private.ag_type_of(text),
  private.ag_me(), private.ag_me_write(), private.ag_dispatch(uuid, uuid)
  from public, anon, authenticated;
-- as políticas de appointments chamam ag_can_manage com o papel do chamador
grant execute on function private.ag_can_manage(uuid) to authenticated;

revoke all on function
  public.ag_my_access(uuid), public.ag_get_settings(uuid), public.ag_set_settings(uuid, boolean, text, int, int, int, boolean, int, int), public.ag_list_services(uuid),
  public.ag_save_service(uuid, int, boolean, uuid[]), public.ag_list_professionals(uuid), public.ag_get_availability(uuid), public.ag_save_bands(uuid, jsonb),
  public.ag_add_block(uuid, uuid, timestamptz, timestamptz, text, text), public.ag_remove_block(uuid), public.ag_agenda_list(uuid, timestamptz, timestamptz),
  public.my_agenda_options(), public.my_agenda_slots(uuid, uuid, date, date, uuid), public.my_agenda_book(uuid, uuid, timestamptz, uuid, text), public.my_agenda_list(),
  public.my_agenda_cancel(uuid), public.my_agenda_reschedule(uuid, timestamptz, uuid, uuid), public.my_agenda_confirm(uuid),
  public.my_agenda_request(uuid, uuid, int[], text, text, text), public.my_agenda_cancel_request(uuid),
  public.ag_requests_list(uuid, text), public.ag_request_schedule(uuid, uuid, timestamptz, timestamptz, uuid, text), public.ag_request_refuse(uuid, text), public.ag_dispatch_reminders(uuid)
  from public, anon;
grant execute on function
  public.ag_my_access(uuid), public.ag_get_settings(uuid), public.ag_set_settings(uuid, boolean, text, int, int, int, boolean, int, int), public.ag_list_services(uuid),
  public.ag_save_service(uuid, int, boolean, uuid[]), public.ag_list_professionals(uuid), public.ag_get_availability(uuid), public.ag_save_bands(uuid, jsonb),
  public.ag_add_block(uuid, uuid, timestamptz, timestamptz, text, text), public.ag_remove_block(uuid), public.ag_agenda_list(uuid, timestamptz, timestamptz),
  public.my_agenda_options(), public.my_agenda_slots(uuid, uuid, date, date, uuid), public.my_agenda_book(uuid, uuid, timestamptz, uuid, text), public.my_agenda_list(),
  public.my_agenda_cancel(uuid), public.my_agenda_reschedule(uuid, timestamptz, uuid, uuid), public.my_agenda_confirm(uuid),
  public.my_agenda_request(uuid, uuid, int[], text, text, text), public.my_agenda_cancel_request(uuid),
  public.ag_requests_list(uuid, text), public.ag_request_schedule(uuid, uuid, timestamptz, timestamptz, uuid, text), public.ag_request_refuse(uuid, text), public.ag_dispatch_reminders(uuid)
  to authenticated;
grant execute on function public.ag_dispatch_reminders(uuid) to service_role;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261204170000', '20261204170000_c2055_e7_autoagenda.sql',
  'Quadro #2055 E7: agenda com autoagendamento pelo paciente (disponibilidade por profissional/servico/unidade, bloqueios, horarios livres no servidor, reserva atomica com EXCLUDE e advisory lock, '
  'cancelar/remarcar ate X horas, pedido a secretaria, lembrete in-app e confirmacao de presenca). Desligado por padrao; so objetos novos e colunas novas em appointments.',
  'C2055-E7')
on conflict (version) do nothing;
