-- =====================================================================================
-- Quadro #2570 · Entrega 3 — Página pública de agendamento para paciente novo.  NÃO APLICADA: arquivo para revisão/aplicação posterior.
--
-- Pedido: "Ela quer usar só o Vertexa: página pública de agendamento para paciente novo (link para Instagram, Google e site), com local, serviço e horários livres."
--
-- O que muda (aditivo e idempotente; a autoagenda da E7 e a agenda da E2 seguem como estão):
--   1) ag_settings ganha public_booking_enabled (NASCE DESLIGADO) e public_slug (único, sem diferenciar maiúscula). O link é /agendar/<slug>.
--   2) appointments.origin aceita 'pagina_publica' (constraint, gatilho de origem e EXCLUDE de conflito atualizados).
--   3) ag_public_requests: o solicitante da página (nome, celular, e-mail, nascimento) ligado à consulta; quando já existe paciente da clínica com o mesmo
--      e-mail ou celular, a consulta nasce ligada a ele (sem devolver nada dele ao anônimo); senão fica sem paciente para a Recepção cadastrar.
--      NÃO cria conta de login. Chave de idempotência por clique (clinic_id + idem_key).
--   4) RPCs para o papel anon (a ÚNICA porta do anônimo; nenhuma tabela é lida direto):
--        pb_get(slug)                      clínica (nome), locais ativos com marcação online, serviços online, orientações e regras. Slug errado ou página desligada = "indisponível".
--        pb_slots(slug, serviço, local, de, até)   só horários livres (mesma regra da autoagenda: grade, antecedência, janela, bloqueios, consultas existentes), até 14 dias.
--        pb_book(slug, serviço, local, horário, nome, celular, e-mail, nascimento, aceite, chave, honeypot)   revalida o horário no servidor com trava por profissional,
--                                          limita abuso (por e-mail/celular na última hora, consultas futuras abertas, e total da clínica na hora), é idempotente.
--   5) RPCs do painel (só equipe): ag_public_page_get / ag_public_page_set (liga/desliga e slug: só admin e gestor), ag_public_request_get / ag_public_request_set (Recepção vê os
--      dados do solicitante e marca "cadastrado", ligando o paciente).
--
-- Fora desta entrega: captcha/limite por IP (o banco não recebe o IP com segurança pelo PostgREST), e-mail/WhatsApp de confirmação ao solicitante, conta de login.
--
-- Reversão: drop function public.pb_get/pb_slots/pb_book, public.ag_public_page_get/ag_public_page_set/ag_public_request_get/ag_public_request_set, private.pb_*;
-- drop table ag_public_requests; alter table ag_settings drop column public_booking_enabled, public_slug; voltar origin_check/EXCLUDE/ag_cfg para as versões da E7/E2.
-- =====================================================================================

-- ───────────────────────── 1) Configuração por clínica
alter table public.ag_settings add column if not exists public_booking_enabled boolean not null default false;
alter table public.ag_settings add column if not exists public_slug text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ag_settings_public_slug_fmt') then
    alter table public.ag_settings add constraint ag_settings_public_slug_fmt check (public_slug is null or public_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(public_slug) between 3 and 60);
  end if;
end $$;
create unique index if not exists ag_settings_public_slug_uq on public.ag_settings (lower(public_slug)) where public_slug is not null;

-- o retorno de ag_cfg é uma linha de ag_settings: ganhou as colunas novas
create or replace function private.ag_cfg(p_clinic uuid) returns public.ag_settings
language sql stable security definer set search_path = '' as $$
  select p_clinic, coalesce(s.self_booking_enabled, false), coalesce(s.confirm_mode, 'recepcao'), coalesce(s.min_notice_hours, 12), coalesce(s.max_window_days, 60),
         coalesce(s.cancel_notice_hours, 24), coalesce(s.reminder_enabled, false), coalesce(s.reminder_hours, 24), coalesce(s.slot_step_min, 30), s.updated_at, s.updated_by_profile_id,
         s.patient_notice, coalesce(s.public_booking_enabled, false), s.public_slug
    from (select 1) x left join public.ag_settings s on s.clinic_id = p_clinic
$$;

-- ───────────────────────── 2) Origem 'pagina_publica' nas consultas
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'appointments_origin_check' and pg_get_constraintdef(oid) like '%pagina_publica%') then
    alter table public.appointments drop constraint if exists appointments_origin_check;
    alter table public.appointments add constraint appointments_origin_check check (origin in ('painel','paciente','pedido','pagina_publica'));
  end if;
  -- conflito: a consulta da página também não coexiste com outra do mesmo profissional e faixa (a trava por profissional já vale; isto é a rede de segurança)
  if not exists (select 1 from pg_constraint where conname = 'appointments_ag_no_overlap' and pg_get_constraintdef(oid) like '%pagina_publica%') then
    alter table public.appointments drop constraint if exists appointments_ag_no_overlap;
    alter table public.appointments add constraint appointments_ag_no_overlap
      exclude using gist (professional_id with =, tstzrange(starts_at, ends_at, '[)') with &&)
      where (origin in ('paciente','pedido','pagina_publica') and status <> 'desmarcado' and ends_at is not null and professional_id is not null);
  end if;
end $$;

-- gatilho de origem (E7) com a origem nova: só vale quando vem de uma RPC da agenda
create or replace function private.tg_appointments_ag_before() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.origin in ('paciente','pedido','pagina_publica') and coalesce(current_setting('vertexa.ag_write', true), '') <> '1' then new.origin := 'painel'; end if;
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

-- ───────────────────────── 3) Solicitantes da página pública
create table if not exists public.ag_public_requests (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  appointment_id uuid not null unique references public.appointments(id) on delete cascade,
  patient_id uuid references public.patients(id) on delete set null,            -- preenchido quando já existia paciente com o mesmo e-mail/celular, ou quando a Recepção cadastra
  linked_existing boolean not null default false,
  name text not null check (char_length(name) between 3 and 120),
  phone text not null check (char_length(phone) between 10 and 20),
  phone_key text not null,
  email text not null check (char_length(email) between 5 and 120),
  email_key text not null,
  birth_date date not null,
  idem_key text not null check (char_length(idem_key) between 8 and 64),
  status text not null default 'novo' check (status in ('novo','cadastrado','descartado')),
  handled_by_profile_id uuid references public.profiles(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists ag_public_requests_idem_uq on public.ag_public_requests (clinic_id, idem_key);
create index if not exists ag_public_requests_email_idx on public.ag_public_requests (clinic_id, email_key, created_at desc);
create index if not exists ag_public_requests_phone_idx on public.ag_public_requests (clinic_id, phone_key, created_at desc);
create index if not exists ag_public_requests_clinic_idx on public.ag_public_requests (clinic_id, created_at desc);
-- procura de paciente existente por e-mail (a mesma expressão da importação de pacientes)
create index if not exists profiles_email_lower_idx on public.profiles (lower(btrim(email))) where email is not null;

alter table public.ag_public_requests enable row level security;
revoke all on public.ag_public_requests from anon, authenticated;

-- ───────────────────────── 4) Apoio (privado)
create or replace function private.pb_slugify(p text) returns text
language sql immutable set search_path = '' as $$
  select left(nullif(btrim(regexp_replace(lower(translate(coalesce(p, ''), 'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ', 'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn')), '[^a-z0-9]+', '-', 'g'), '-'), ''), 50)
$$;

-- horário de pessoas: dígitos sem o 55; 10 ou 11 dígitos, senão nulo
create or replace function private.pb_phone_key(p text) returns text
language sql immutable set search_path = '' as $$
  select case when d is null then null
              when length(d) in (12, 13) and left(d, 2) = '55' then substr(d, 3)
              when length(d) in (10, 11) then d
              else null end
    from (select nullif(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '') as d) x
$$;

-- clínica da página pública: só com a página ligada e a clínica em operação
create or replace function private.pb_clinic(p_slug text) returns uuid
language sql stable security definer set search_path = '' as $$
  select s.clinic_id from public.ag_settings s
   where lower(s.public_slug) = lower(btrim(coalesce(p_slug, ''))) and s.public_booking_enabled and private.clinic_is_operational(s.clinic_id)
$$;

create or replace function private.pb_can_edit(p_clinic uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_clinic is not null and private.clinic_is_operational(p_clinic) and (private.is_clinic_admin(p_clinic) or private.fin_has_role(p_clinic, array['gestor']))
$$;

-- o que a página devolve da consulta criada (só o que o próprio solicitante informou ou escolheu)
create or replace function private.pb_result(p_appt uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'starts_at', a.starts_at, 'ends_at', a.ends_at, 'service_name', fs.name, 'unit_name', un.name, 'unit_address', un.address,
           'is_telemedicine', coalesce(un.is_telemedicine, false), 'notice_accepted', a.notice_accepted_at is not null, 'situation', a.situation)
    from public.appointments a left join public.fin_services fs on fs.id = a.service_id left join public.clinic_units un on un.id = a.unit_id where a.id = p_appt
$$;

-- ───────────────────────── 5) RPCs do anônimo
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
                         from public.clinic_units u where u.clinic_id = v_clinic and u.is_active and u.online_booking), '[]'::jsonb),
    'services', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'duration_min', a.duration_min) order by s.name)
                            from public.fin_services s join public.ag_services a on a.service_id = s.id
                           where s.clinic_id = v_clinic and s.is_active and a.online_enabled
                             and exists (select 1 from public.ag_service_professionals sp where sp.service_id = s.id and private.ag_is_clinical(sp.professional_id))), '[]'::jsonb));
end $$;

create or replace function public.pb_slots(p_slug text, p_service uuid, p_unit uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_clinic uuid := private.pb_clinic(p_slug);
begin
  if v_clinic is null or p_service is null or p_unit is null then return '[]'::jsonb; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 14 then raise exception 'INVALID_RANGE' using errcode = '22023'; end if;
  if not exists (select 1 from public.clinic_units u where u.id = p_unit and u.clinic_id = v_clinic and u.is_active and u.online_booking) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('starts_at', x.s_start, 'ends_at', x.s_end, 'unit_id', x.s_unit) order by x.s_start)
                     from (select distinct on (s.s_start) s.* from private.ag_slots(v_clinic, p_service, null, p_unit, p_from, p_to) s order by s.s_start, s.s_pro) x), '[]'::jsonb);
end $$;

create or replace function public.pb_book(p_slug text, p_service uuid, p_unit uuid, p_starts_at timestamptz, p_name text, p_phone text, p_email text, p_birth date,
  p_accept_notice boolean, p_idem_key text, p_website text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_clinic uuid := private.pb_clinic(p_slug); c public.ag_settings; s record; v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_pkey text := private.pb_phone_key(p_phone); v_email text := lower(btrim(coalesce(p_email, ''))); v_key text := btrim(coalesce(p_idem_key, ''));
  v_old uuid; v_cands uuid[]; v_pro uuid; v_unit uuid; v_notice text; v_id uuid; v_pat uuid; v_linked boolean := false; v_n int; v_e uuid[]; v_p uuid[]; v_dur int;
begin
  -- honeypot: o campo escondido só é preenchido por robô; responde "ok" sem gravar nada
  if btrim(coalesce(p_website, '')) <> '' then return jsonb_build_object('id', gen_random_uuid(), 'starts_at', p_starts_at, 'service_name', null, 'unit_name', null, 'honeypot', true); end if;
  if v_clinic is null then raise exception 'PAGE_OFF' using errcode = '42501'; end if;
  if char_length(v_name) < 3 or char_length(v_name) > 120 or v_name !~ '\S+\s+\S+' then raise exception 'INVALID_NAME' using errcode = '22023'; end if;
  if v_pkey is null then raise exception 'INVALID_PHONE' using errcode = '22023'; end if;
  if char_length(v_email) > 120 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' then raise exception 'INVALID_EMAIL' using errcode = '22023'; end if;
  if p_birth is null or p_birth < date '1900-01-01' or p_birth > private.brt_date(now()) then raise exception 'INVALID_BIRTH' using errcode = '22023'; end if;
  if char_length(v_key) < 8 or char_length(v_key) > 64 then raise exception 'INVALID_KEY' using errcode = '22023'; end if;
  if p_service is null or p_unit is null or p_starts_at is null then raise exception 'INVALID_REQUEST' using errcode = '22023'; end if;
  c := private.ag_cfg(v_clinic);

  -- idempotência: o mesmo clique (mesma chave) devolve a mesma consulta, sem criar outra
  perform pg_advisory_xact_lock(hashtextextended('pb:' || v_clinic::text || ':' || v_key, 0));
  select r.appointment_id into v_old from public.ag_public_requests r where r.clinic_id = v_clinic and r.idem_key = v_key;
  if v_old is not null then return private.pb_result(v_old) || jsonb_build_object('replay', true); end if;

  -- limite contra abuso (a trava por e-mail e por celular evita que dois cliques rápidos com chaves diferentes passem juntos)
  perform pg_advisory_xact_lock(hashtextextended('pbk:' || v_clinic::text || ':' || v_email, 0));
  perform pg_advisory_xact_lock(hashtextextended('pbk:' || v_clinic::text || ':' || v_pkey, 0));
  select count(*) into v_n from public.ag_public_requests r where r.clinic_id = v_clinic and r.created_at > now() - interval '1 hour' and (r.email_key = v_email or r.phone_key = v_pkey);
  if v_n >= 3 then raise exception 'RATE_LIMITED' using errcode = '22023'; end if;
  select count(*) into v_n from public.ag_public_requests r where r.clinic_id = v_clinic and r.created_at > now() - interval '1 hour';
  if v_n >= 40 then raise exception 'RATE_LIMITED' using errcode = '22023'; end if;
  select count(*) into v_n from public.ag_public_requests r join public.appointments a on a.id = r.appointment_id
   where r.clinic_id = v_clinic and (r.email_key = v_email or r.phone_key = v_pkey) and a.starts_at > now() and a.status <> 'desmarcado';
  if v_n >= 2 then raise exception 'TOO_MANY_BOOKINGS' using errcode = '22023'; end if;

  select fs.name, fs.category, a.duration_min into s from public.fin_services fs join public.ag_services a on a.service_id = fs.id
   where fs.id = p_service and fs.clinic_id = v_clinic and fs.is_active and a.online_enabled;
  if s.name is null then raise exception 'SERVICE_UNAVAILABLE' using errcode = '22023'; end if;
  v_dur := s.duration_min;
  if not exists (select 1 from public.clinic_units u where u.id = p_unit and u.clinic_id = v_clinic and u.is_active and u.online_booking) then raise exception 'UNIT_UNAVAILABLE' using errcode = '22023'; end if;

  -- horário livre revalidado no servidor, com trava por profissional (a mesma da autoagenda)
  select coalesce(array_agg(sp.professional_id), '{}'::uuid[]) into v_cands from public.ag_service_professionals sp
   where sp.service_id = p_service and private.ag_pro_clinic(sp.professional_id) = v_clinic and private.ag_is_clinical(sp.professional_id);
  select k.o_pro, k.o_unit into v_pro, v_unit from private.ag_pick(v_clinic, v_cands, p_starts_at, v_dur, p_unit, true, null) k;
  if v_pro is null then raise exception 'SLOT_UNAVAILABLE' using errcode = '22023'; end if;

  select coalesce(un.patient_notice, c.patient_notice) into v_notice from (select 1) x left join public.clinic_units un on un.id = v_unit;
  if v_notice is not null and not coalesce(p_accept_notice, false) then raise exception 'NOTICE_REQUIRED' using errcode = '22023'; end if;

  -- paciente já cadastrado na clínica (mesmo e-mail ou celular): liga sem devolver nada dele. Se for ambíguo, não liga e a Recepção decide.
  select coalesce(array_agg(distinct pt.id), '{}'::uuid[]) into v_e from public.patients pt join public.profiles pr on pr.id = pt.profile_id
   where pt.clinic_id = v_clinic and pr.email is not null and lower(btrim(pr.email)) = v_email and coalesce(pr.status, '') <> 'inactive';
  select coalesce(array_agg(distinct o.patient_id), '{}'::uuid[]) into v_p from public.patient_import_origin o join public.patients pt on pt.id = o.patient_id join public.profiles pr on pr.id = pt.profile_id
   where o.clinic_id = v_clinic and o.phone_key = v_pkey and coalesce(pr.status, '') <> 'inactive';
  if cardinality(v_e) = 1 and (cardinality(v_p) = 0 or v_p = v_e) then v_pat := v_e[1];
  elsif cardinality(v_e) = 0 and cardinality(v_p) = 1 then v_pat := v_p[1];
  end if;
  v_linked := v_pat is not null;

  perform set_config('vertexa.ag_write', '1', true);
  begin
    insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, origin, service_id, unit_id, notice_accepted_at, notice_accepted_text)
    values (v_clinic, v_pat, v_pro, left(v_name, 60) || ' · ' || s.name, p_starts_at, p_starts_at + make_interval(mins => v_dur), private.ag_type_of(s.category), 'agendada', 'pagina_publica', p_service, v_unit,
            case when v_notice is not null then now() end, v_notice)
    returning id into v_id;
  exception when exclusion_violation then
    perform set_config('vertexa.ag_write', '', true);
    raise exception 'SLOT_UNAVAILABLE' using errcode = '22023';
  end;
  perform set_config('vertexa.ag_write', '', true);
  insert into public.ag_public_requests (clinic_id, appointment_id, patient_id, linked_existing, name, phone, phone_key, email, email_key, birth_date, idem_key, status)
  values (v_clinic, v_id, v_pat, v_linked, v_name, left(btrim(p_phone), 20), v_pkey, v_email, v_email, p_birth, v_key, case when v_linked then 'cadastrado' else 'novo' end);
  return private.pb_result(v_id);
end $$;

-- ───────────────────────── 6) RPCs do painel
create or replace function public.ag_public_page_get(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.ag_settings; v_name text;
begin
  if not private.ag_can_manage(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  c := private.ag_cfg(p_clinic);
  select cl.name into v_name from public.clinics cl where cl.id = p_clinic;
  return jsonb_build_object('can_edit', private.pb_can_edit(p_clinic), 'enabled', c.public_booking_enabled, 'slug', c.public_slug,
    'suggested_slug', private.pb_slugify(v_name), 'clinic_name', v_name,
    'online_services', (select count(*) from public.ag_services a join public.fin_services s on s.id = a.service_id where a.clinic_id = p_clinic and a.online_enabled and s.is_active),
    'online_locations', (select count(*) from public.clinic_units u where u.clinic_id = p_clinic and u.is_active and u.online_booking));
end $$;

create or replace function public.ag_public_page_set(p_clinic uuid, p_enabled boolean, p_slug text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_slug text := lower(btrim(coalesce(p_slug, ''))); v_base text; v_try text; v_i int := 1; c public.ag_settings;
begin
  if not private.pb_can_edit(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  c := private.ag_cfg(p_clinic);
  if v_slug = '' then v_slug := c.public_slug; end if;
  if v_slug is null or v_slug = '' then
    v_base := coalesce(private.pb_slugify((select cl.name from public.clinics cl where cl.id = p_clinic)), 'clinica');
    if char_length(v_base) < 3 then v_base := 'clinica-' || v_base; end if;
    v_try := v_base;
    while exists (select 1 from public.ag_settings s where lower(s.public_slug) = v_try and s.clinic_id <> p_clinic) loop v_i := v_i + 1; v_try := v_base || '-' || v_i; end loop;
    v_slug := v_try;
  end if;
  if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(v_slug) not between 3 and 60 then raise exception 'INVALID_SLUG' using errcode = '22023'; end if;
  begin
    insert into public.ag_settings (clinic_id, public_booking_enabled, public_slug, updated_by_profile_id) values (p_clinic, coalesce(p_enabled, false), v_slug, private.current_profile_id())
    on conflict (clinic_id) do update set public_booking_enabled = excluded.public_booking_enabled, public_slug = excluded.public_slug, updated_at = now(), updated_by_profile_id = excluded.updated_by_profile_id;
  exception when unique_violation then
    raise exception 'SLUG_TAKEN' using errcode = '22023';
  end;
  return jsonb_build_object('enabled', coalesce(p_enabled, false), 'slug', v_slug);
end $$;

-- dados do solicitante de uma consulta feita pela página (só a equipe que opera a agenda)
create or replace function public.ag_public_request_get(p_appointment uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.ag_public_requests;
begin
  select * into r from public.ag_public_requests where appointment_id = p_appointment;
  if r.id is null then return null; end if;
  if not private.ag_can_manage(r.clinic_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object('id', r.id, 'name', r.name, 'phone', r.phone, 'email', r.email, 'birth_date', r.birth_date, 'status', r.status, 'linked_existing', r.linked_existing,
    'patient_id', r.patient_id, 'patient_name', (select pp.full_name from public.patients pt join public.profiles pp on pp.id = pt.profile_id where pt.id = r.patient_id), 'created_at', r.created_at);
end $$;

create or replace function public.ag_public_request_set(p_appointment uuid, p_status text, p_patient uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.ag_public_requests;
begin
  select * into r from public.ag_public_requests where appointment_id = p_appointment for update;
  if r.id is null then raise exception 'REQUEST_NOT_FOUND' using errcode = 'P0002'; end if;
  if not private.ag_can_manage(r.clinic_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_status is null or p_status not in ('novo','cadastrado','descartado') then raise exception 'INVALID_REQUEST' using errcode = '22023'; end if;
  if p_patient is not null and not exists (select 1 from public.patients pt where pt.id = p_patient and pt.clinic_id = r.clinic_id) then raise exception 'INVALID_REQUEST' using errcode = '22023'; end if;
  update public.ag_public_requests set status = p_status, patient_id = coalesce(p_patient, patient_id), handled_by_profile_id = private.current_profile_id(), handled_at = now() where id = r.id;
  if p_patient is not null then update public.appointments set patient_id = p_patient where id = p_appointment and patient_id is null; end if;
  return jsonb_build_object('status', p_status, 'patient_id', coalesce(p_patient, r.patient_id));
end $$;

-- ───────────────────────── 7) Permissões de execução
revoke all on function private.pb_slugify(text), private.pb_phone_key(text), private.pb_clinic(text), private.pb_can_edit(uuid), private.pb_result(uuid) from public, anon, authenticated;
revoke all on function public.pb_get(text), public.pb_slots(text, uuid, uuid, date, date),
  public.pb_book(text, uuid, uuid, timestamptz, text, text, text, date, boolean, text, text),
  public.ag_public_page_get(uuid), public.ag_public_page_set(uuid, boolean, text), public.ag_public_request_get(uuid), public.ag_public_request_set(uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function public.pb_get(text), public.pb_slots(text, uuid, uuid, date, date),
  public.pb_book(text, uuid, uuid, timestamptz, text, text, text, date, boolean, text, text) to anon, authenticated;
grant execute on function public.ag_public_page_get(uuid), public.ag_public_page_set(uuid, boolean, text), public.ag_public_request_get(uuid), public.ag_public_request_set(uuid, text, uuid) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261210150000', '20261210150000_c2570_e3_pagina_publica.sql',
  'Quadro #2570 E3: pagina publica de agendamento para paciente novo (/agendar/slug). Flag e slug em ag_settings (desligado por padrao), origem pagina_publica, solicitantes em ag_public_requests, '
  'RPCs anon pb_get/pb_slots/pb_book (horario revalidado com trava, limite de abuso, idempotencia, honeypot) e RPCs do painel. Aditiva e idempotente; anon nao le tabela.',
  'C2570-E3')
on conflict (version) do nothing;
