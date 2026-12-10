-- =====================================================================================
-- Quadro #2570 · Entrega 4 — Teleconsulta (sala de vídeo na consulta online).  NÃO APLICADA: arquivo para revisão/aplicação posterior.
--
-- Decisão técnica: a sala é do Jitsi Meet público (https://meet.jit.si/<sala>), sem conta paga. O nome da sala é gerado AQUI, no banco, com
-- 'vertexa-' + 64 caracteres hexadecimais aleatórios (2 x gen_random_uuid = 244 bits): impossível de adivinhar. O nome fica numa tabela própria
-- (public.appointment_tele_rooms), fechada para a API (RLS ligada, sem política, sem grant): só as funções abaixo leem e gravam.
--
-- Quando nasce: automaticamente, por gatilho, quando a consulta está num local is_telemedicine (na criação ou ao trocar o local) e não está
-- cancelada; e manualmente (ag_tele_room) em qualquer consulta. Idempotente: uma sala por consulta; gerar de novo devolve a mesma.
--
-- Quem vê/gera (padrão da agenda E2 — private.ag_can_touch): Admin/dono, Gestor e RECEPÇÃO (a recepção precisa copiar o link e mandar ao paciente),
-- o profissional da consulta e o profissional clínico vinculado ao paciente. Financeiro, Estoque, outra clínica e quem não é da equipe: forbidden.
-- Consulta cancelada não gera nem devolve sala (TELE_CANCELED / null).
--
-- Paciente (my_agenda_list): recebe 'tele' só nas PRÓPRIAS consultas que têm sala e não estão canceladas/realizadas/faltou:
--   { state: 'opens_later', opens_at }  antes de 30 min do início;  { state: 'open', opens_at, url }  de 30 min antes até o fim da consulta.
-- Fora da janela o link não sai do servidor.
--
-- Reversão: drop trigger trg_appointments_tele_room em appointments; drop function public.ag_tele_room(uuid), ag_tele_list(uuid, timestamptz, timestamptz),
-- private.tele_room_name(), private.tg_appointments_tele_room(), private.tele_window(timestamptz, timestamptz);
-- drop table public.appointment_tele_rooms; my_agenda_list volta copiando a versão de 20261210100000_c2570_e2_agenda.sql.
-- =====================================================================================

create table if not exists public.appointment_tele_rooms (
  appointment_id uuid primary key references public.appointments(id) on delete cascade,
  clinic_id      uuid not null references public.clinics(id) on delete cascade,
  room           text not null unique,
  origin         text not null default 'auto',
  created_by     uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  constraint appointment_tele_rooms_origin_check check (origin in ('auto', 'manual')),
  constraint appointment_tele_rooms_room_check check (room ~ '^vertexa-[0-9a-f]{64}$')
);
create index if not exists appointment_tele_rooms_clinic_idx on public.appointment_tele_rooms (clinic_id);
alter table public.appointment_tele_rooms enable row level security;
revoke all on public.appointment_tele_rooms from anon, authenticated;

-- nome imprevisível: 2 UUIDs v4 aleatórios sem hífen
create or replace function private.tele_room_name() returns text
language sql volatile set search_path = '' as $$
  select 'vertexa-' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
$$;

-- janela do paciente: de 30 min antes do início até o fim
create or replace function private.tele_window(p_starts timestamptz, p_ends timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select now() >= p_starts - interval '30 minutes' and now() <= p_ends
$$;

-- sala automática: consulta num local de telemedicina
create or replace function private.tg_appointments_tele_room() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.unit_id is not null and new.situation not in ('cancelada_profissional', 'cancelada_paciente')
     and exists (select 1 from public.clinic_units u where u.id = new.unit_id and u.clinic_id = new.clinic_id and u.is_telemedicine) then
    insert into public.appointment_tele_rooms (appointment_id, clinic_id, room, origin) values (new.id, new.clinic_id, private.tele_room_name(), 'auto')
    on conflict (appointment_id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists trg_appointments_tele_room on public.appointments;
create trigger trg_appointments_tele_room after insert or update of unit_id, situation on public.appointments
  for each row execute function private.tg_appointments_tele_room();

-- Consultas futuras (ou em andamento) que já estão num local de telemedicina ganham a sala agora (o gatilho só vale daqui para a frente). Idempotente.
insert into public.appointment_tele_rooms (appointment_id, clinic_id, room, origin)
select a.id, a.clinic_id, private.tele_room_name(), 'auto'
  from public.appointments a join public.clinic_units u on u.id = a.unit_id and u.clinic_id = a.clinic_id and u.is_telemedicine
 where a.ends_at >= now() and a.situation not in ('cancelada_profissional', 'cancelada_paciente')
on conflict (appointment_id) do nothing;

-- Equipe: devolve (e, se p_create, gera) a sala da consulta
create or replace function public.ag_tele_room(p_id uuid, p_create boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.appointments; r public.appointment_tele_rooms; v_name text;
begin
  select * into a from public.appointments where id = p_id;
  if a.id is null or not private.ag_can_touch(a.clinic_id, a.patient_id, a.professional_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if a.situation in ('cancelada_profissional', 'cancelada_paciente') then
    if p_create then raise exception 'TELE_CANCELED' using errcode = '22023'; end if;
    return null;
  end if;
  select * into r from public.appointment_tele_rooms where appointment_id = p_id;
  if r.appointment_id is null then
    if not p_create then return null; end if;
    insert into public.appointment_tele_rooms (appointment_id, clinic_id, room, origin, created_by)
    values (a.id, a.clinic_id, private.tele_room_name(), 'manual', private.current_profile_id())
    on conflict (appointment_id) do nothing;
    select * into r from public.appointment_tele_rooms where appointment_id = p_id;
  end if;
  return jsonb_build_object('appointment_id', a.id, 'room', r.room, 'url', 'https://meet.jit.si/' || r.room, 'origin', r.origin, 'created_at', r.created_at,
    'opens_at', a.starts_at - interval '30 minutes', 'situation', a.situation);
end $$;

-- Equipe: quais consultas do período têm sala (marcação visual na agenda); sem o nome da sala
create or replace function public.ag_tele_list(p_clinic uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_clinic is null or not private.ag_can_waitlist(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > interval '93 days' then raise exception 'INVALID_RANGE' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(t.appointment_id)
                     from public.appointment_tele_rooms t join public.appointments a on a.id = t.appointment_id
                    where t.clinic_id = p_clinic and a.starts_at >= p_from and a.starts_at < p_to
                      and a.situation not in ('cancelada_profissional', 'cancelada_paciente')), '[]'::jsonb);
end $$;

-- Paciente: minhas consultas, agora com o cartão da teleconsulta (link só na janela)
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
        'tele', case when tr.appointment_id is null or a.situation in ('cancelada_profissional', 'cancelada_paciente', 'realizada', 'faltou') or a.ends_at < now() then null
                     when private.tele_window(a.starts_at, a.ends_at) then jsonb_build_object('state', 'open', 'opens_at', a.starts_at - interval '30 minutes', 'url', 'https://meet.jit.si/' || tr.room)
                     else jsonb_build_object('state', 'opens_later', 'opens_at', a.starts_at - interval '30 minutes') end,
        'can_cancel', a.status <> 'desmarcado' and private.clinic_is_operational(v_clinic) and a.type in ('consulta','retorno') and a.starts_at >= now() + make_interval(hours => c.cancel_notice_hours),
        'can_reschedule', a.status <> 'desmarcado' and c.self_booking_enabled and private.clinic_is_operational(v_clinic) and a.type in ('consulta','retorno') and a.starts_at >= now() + make_interval(hours => c.cancel_notice_hours)
                          and exists (select 1 from public.ag_services sv where sv.service_id = a.service_id and sv.online_enabled),
        'can_confirm', a.status <> 'desmarcado' and private.clinic_is_operational(v_clinic) and a.type in ('consulta','retorno') and a.starts_at > now() and a.patient_confirmed_at is null) order by a.starts_at)
      from public.appointments a left join public.professionals pr on pr.id = a.professional_id left join public.profiles pf on pf.id = pr.profile_id left join public.clinic_units un on un.id = a.unit_id
           left join public.appointment_tele_rooms tr on tr.appointment_id = a.id
     where a.patient_id = v_patient and a.type in ('consulta','retorno') and a.starts_at >= now() - interval '30 days'), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'status', r.status, 'preferred_days', r.preferred_days, 'preferred_period', r.preferred_period, 'note', r.note,
        'service_name', fs.name, 'refusal_reason', r.refusal_reason, 'created_at', r.created_at) order by r.created_at desc)
      from public.ag_requests r left join public.fin_services fs on fs.id = r.service_id where r.patient_id = v_patient and (r.status = 'aberto' or r.handled_at > now() - interval '30 days' or r.created_at > now() - interval '30 days')), '[]'::jsonb));
end $$;

-- Permissões de execução
revoke all on function private.tele_room_name(), private.tele_window(timestamptz, timestamptz), private.tg_appointments_tele_room() from public, anon, authenticated;
revoke all on function public.ag_tele_room(uuid, boolean), public.ag_tele_list(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.ag_tele_room(uuid, boolean), public.ag_tele_list(uuid, timestamptz, timestamptz) to authenticated;
-- my_agenda_list já tinha grant (create or replace mantém); reafirma
revoke all on function public.my_agenda_list() from public, anon;
grant execute on function public.my_agenda_list() to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261210160000', '20261210160000_c2570_e4_teleconsulta.sql',
  'Quadro #2570 E4: teleconsulta. Sala Jitsi com nome aleatorio de 64 hex guardada em tabela fechada; nasce sozinha em local de telemedicina e pode ser gerada na mao; equipe (admin, gestor, recepcao, profissional da consulta) ve e copia o link; '
  'paciente recebe o link so das proprias consultas, de 30 min antes ate o fim, nunca cancelada. Aditiva e idempotente.',
  'C2570-E4')
on conflict (version) do nothing;
