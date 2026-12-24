-- Quadro #3428 (entrega 6, C18): mensagens da agenda. NÃO APLICADA. Aplicar depois de 20261224110000 e 20261224120000 e antes das telas.
-- Novo: link da consulta sem login (/consulta/<código>) para confirmar, remarcar e ver o Pix; cobrança por Pix com a chave da própria clínica (sem baixa
-- automática: a equipe marca como pago na agenda); pedido de avaliação 2 horas depois da consulta realizada; variáveis {nome}, {link} e {valor}.
-- Tudo nasce desligado. Os textos padrão do lembrete e do pedido de confirmação passam a levar o {link}; texto já editado pela clínica não muda.
-- Remarcar pelo link segue as regras do app (agendamento online ligado, serviço liberado, horário livre). Prazo: o de cancelamento da clínica, mas quem recebe
-- o lembrete tem ao menos 6 horas para remarcar. Fora disso vira pedido em Agenda > Pedidos de agendamento.
-- Reversão: drop das funções pc_*, ag_msg_settings_save e private.ag_link*, ag_money, ag_charge_block, pc_*; recriar ag_msg_default, ag_msg_vars_allowed, ag_msg_vars,
--   ag_msg_sync, ag_dispatch, ag_msg_get e ag_msg_save de 20261210200000 e tg_appointments_zz_msg de 20261219120000; apagar as linhas dos tipos novos e voltar os
--   três checks; drop table ag_appointment_links, ag_msg_settings.

-- 1) Tabelas (só RPC lê e escreve)
create table if not exists public.ag_msg_settings (
  clinic_id uuid primary key references public.clinics(id) on delete cascade,
  review_url text check (review_url is null or (char_length(review_url) <= 500 and review_url ~ '^https://[^[:space:]]+$')),
  pix_key text check (pix_key is null or char_length(pix_key) between 5 and 140),
  pix_holder text check (pix_holder is null or char_length(pix_holder) <= 120),
  updated_by_profile_id uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create table if not exists public.ag_appointment_links (
  appointment_id uuid primary key references public.appointments(id) on delete cascade,
  token text not null unique default (replace(gen_random_uuid()::text, '-', '')),
  reschedules integer not null default 0,
  created_at timestamptz not null default now()
);
alter table public.ag_msg_settings enable row level security;
alter table public.ag_appointment_links enable row level security;
revoke all on public.ag_msg_settings, public.ag_appointment_links from anon, authenticated;

-- 2) Tipos novos
do $$ declare q record; begin
  for q in select conrelid::regclass as t, conname from pg_constraint where contype = 'c' and conrelid in ('public.ag_msg_config'::regclass, 'public.ag_reminders'::regclass, 'public.communication_log'::regclass)
              and pg_get_constraintdef(oid) like '%pedido_confirmacao%' loop
    execute format('alter table %s drop constraint %I', q.t, q.conname);
  end loop;
end $$;
alter table public.ag_msg_config drop constraint if exists ag_msg_config_kind_check;
alter table public.ag_msg_config add constraint ag_msg_config_kind_check check (kind in ('confirmacao','pedido_confirmacao','lembrete','remarcacao','cancelamento','cobranca','avaliacao'));
alter table public.ag_reminders drop constraint if exists ag_reminders_kind_check;
alter table public.ag_reminders add constraint ag_reminders_kind_check check (kind in ('confirmacao','pedido_confirmacao','lembrete','remarcacao','cancelamento','cobranca','avaliacao'));
alter table public.communication_log drop constraint if exists communication_log_msg_kind_check;
alter table public.communication_log add constraint communication_log_msg_kind_check check (msg_kind is null or msg_kind in ('confirmacao','pedido_confirmacao','lembrete','remarcacao','cancelamento','cobranca','avaliacao','rapida'));

-- 3) Apoio
create or replace function private.ag_link_url(p_appt uuid) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare t text;
begin
  insert into public.ag_appointment_links (appointment_id) values (p_appt) on conflict (appointment_id) do nothing;
  select l.token into t from public.ag_appointment_links l where l.appointment_id = p_appt;
  return 'https://app.vertexa.app.br/consulta/' || t;
end $$;

create or replace function private.ag_money(p_cents integer) returns text
language sql immutable set search_path = '' as $$
  select case when p_cents is null then '' else 'R$ ' || translate(to_char(p_cents / 100.0, 'FM999,999,990.00'), ',.', '.,') end
$$;

-- motivo para não cobrar (nulo = pode)
create or replace function private.ag_charge_block(a public.appointments) returns text
language sql stable security definer set search_path = '' as $$
  select case when a.situation not in ('agendada','confirmada') then 'Consulta fora da agenda de avisos'
              when coalesce(a.price_cents, 0) <= 0 then 'Consulta sem valor'
              when a.payment_status is distinct from 'pendente' then 'Sem pagamento pendente'
              when not exists (select 1 from public.ag_msg_settings s where s.clinic_id = a.clinic_id and s.pix_key is not null) then 'Sem chave Pix' end
$$;

create or replace function private.ag_msg_default(p_kind text) returns jsonb
language sql immutable set search_path = '' as $$
  select case p_kind
    when 'confirmacao' then jsonb_build_object('subject', 'Consulta marcada', 'lead', null,
      'body', 'Olá, {paciente}! Sua consulta com {profissional} foi marcada para {data} às {hora}. Local: {local}. {link_teleconsulta}')
    when 'pedido_confirmacao' then jsonb_build_object('subject', 'Confirme sua presença', 'lead', 48,
      'body', 'Olá, {paciente}! Sua consulta é em {data} às {hora}. Confirme ou remarque aqui: {link}')
    when 'lembrete' then jsonb_build_object('subject', 'Lembrete de consulta', 'lead', 24,
      'body', 'Olá, {paciente}! Sua consulta é em {data} às {hora}. Confirme ou remarque aqui: {link}')
    when 'remarcacao' then jsonb_build_object('subject', 'Consulta remarcada', 'lead', null,
      'body', 'Olá, {paciente}! Sua consulta foi remarcada para {data} às {hora}, com {profissional}. Local: {local}. {link_teleconsulta}')
    when 'cancelamento' then jsonb_build_object('subject', 'Consulta cancelada', 'lead', null,
      'body', 'Olá, {paciente}! Sua consulta de {data} às {hora} foi cancelada. Para marcar outro horário, fale com a clínica ou use o app.')
    when 'cobranca' then jsonb_build_object('subject', 'Pagamento da consulta', 'lead', 48,
      'body', 'Olá, {nome}! O valor da sua consulta de {data} às {hora} é {valor}. Para pagar com Pix, abra: {link}')
    when 'avaliacao' then jsonb_build_object('subject', 'Como foi sua consulta?', 'lead', null,
      'body', 'Olá, {nome}! Obrigado por vir à {clinica}. Se puder, conte como foi sua experiência: {link}')
  end
$$;

create or replace function private.ag_msg_vars_allowed() returns text[]
language sql immutable set search_path = '' as $$ select array['nome','paciente','data','hora','local','profissional','link','link_teleconsulta','valor','clinica'] $$;

create or replace function private.ag_msg_vars(a public.appointments, p_name text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_tz text := coalesce(nullif(btrim(a.timezone), ''), 'America/Sao_Paulo'); v_date text; v_time text; v_unit text; v_pro text; v_room text; v_clinic text;
begin
  begin
    v_date := to_char(a.starts_at at time zone v_tz, 'DD/MM/YYYY'); v_time := to_char(a.starts_at at time zone v_tz, 'HH24:MI');
  exception when others then
    v_date := to_char(a.starts_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY'); v_time := to_char(a.starts_at at time zone 'America/Sao_Paulo', 'HH24:MI');
  end;
  select case when u.is_telemedicine or u.address is null then u.name else u.name || ' — ' || u.address end into v_unit from public.clinic_units u where u.id = a.unit_id;
  select pf.full_name into v_pro from public.professionals pr join public.profiles pf on pf.id = pr.profile_id where pr.id = a.professional_id;
  select 'https://meet.jit.si/' || t.room into v_room from public.appointment_tele_rooms t where t.appointment_id = a.id and a.situation not in ('cancelada_profissional','cancelada_paciente');
  select name into v_clinic from public.clinics where id = a.clinic_id;
  return jsonb_build_object('nome', coalesce(nullif(split_part(btrim(coalesce(p_name, '')), ' ', 1), ''), 'paciente'), 'paciente', coalesce(nullif(split_part(btrim(coalesce(p_name, '')), ' ', 1), ''), 'paciente'),
    'link', private.ag_link_url(a.id), 'valor', private.ag_money(a.price_cents), 'data', v_date, 'hora', v_time,
    'local', coalesce(v_unit, ''), 'profissional', coalesce(v_pro, 'a clínica'), 'link_teleconsulta', coalesce(v_room, ''), 'clinica', coalesce(v_clinic, ''));
end $$;

create or replace function private.ag_msg_sync(a public.appointments, p_fresh boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; c jsonb; v_due timestamptz; v_ok boolean; v_why text; v_rcpt boolean;
begin
  update public.ag_reminders set status = 'cancelled', cancel_reason = 'Consulta remarcada', updated_at = now()
   where appointment_id = a.id and kind in ('lembrete','pedido_confirmacao','cobranca') and ref_starts_at is distinct from a.starts_at and status in ('scheduled','failed');
  v_rcpt := a.patient_id is not null or exists (select 1 from public.ag_public_requests r where r.appointment_id = a.id);
  foreach k in array array['lembrete','pedido_confirmacao','cobranca'] loop
    c := private.ag_msg_cfg(a.clinic_id, k);
    v_why := case when a.situation in ('cancelada_profissional','cancelada_paciente') then 'Consulta desmarcada'
                  when not (c ->> 'enabled')::boolean then 'Mensagem desligada'
                  when a.type not in ('consulta','retorno') or a.starts_at <= now() then 'Consulta fora da agenda de avisos'
                  when k = 'lembrete' and a.situation not in ('agendada','confirmada') then 'Consulta fora da agenda de avisos'
                  when k = 'pedido_confirmacao' and (a.situation <> 'agendada' or a.patient_confirmed_at is not null) then 'Presença já confirmada'
                  when k = 'cobranca' then private.ag_charge_block(a)
                  end;
    v_why := coalesce(v_why, case when not v_rcpt then 'Sem destinatário' end);
    v_ok := v_why is null;
    if not v_ok then
      update public.ag_reminders set status = 'cancelled', cancel_reason = v_why, updated_at = now() where appointment_id = a.id and kind = k and status in ('scheduled','failed');
      continue;
    end if;
    v_due := a.starts_at - make_interval(hours => (c ->> 'lead_hours')::int);
    if k = 'cobranca' and v_due <= now() and a.starts_at > now() + interval '30 minutes' then v_due := now();   -- marcada em cima da hora: a cobrança sai logo
    elsif v_due <= now() and (p_fresh or a.starts_at <= now() + interval '30 minutes') then continue; end if;
    insert into public.ag_reminders (appointment_id, clinic_id, patient_id, kind, ref_starts_at, due_at)
    values (a.id, a.clinic_id, a.patient_id, k, a.starts_at, v_due)
    on conflict (appointment_id, kind, ref_starts_at) do update
      set due_at = excluded.due_at, patient_id = excluded.patient_id, updated_at = now(),
          status = case when public.ag_reminders.status = 'cancelled' then 'scheduled' else public.ag_reminders.status end,
          attempts = case when public.ag_reminders.status = 'cancelled' then 0 else public.ag_reminders.attempts end,
          cancel_reason = case when public.ag_reminders.status = 'cancelled' then null else public.ag_reminders.cancel_reason end;
  end loop;
end $$;

create or replace function private.tg_appointments_zz_msg()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_q boolean := false; v_canc text[] := array['cancelada_profissional','cancelada_paciente']; v_act text[] := array['agendada','confirmada'];
begin
  if new.origin = 'importacao' and new.starts_at <= now() then return new; end if;   -- C2570
  begin
    -- avaliação: 2 horas depois do fim, só de consulta realizada (marcar dias depois não dispara)
    if tg_op = 'UPDATE' and new.type in ('consulta','retorno') and new.situation = 'realizada' and old.situation is distinct from 'realizada'
       and coalesce(new.ends_at, new.starts_at + interval '30 minutes') > now() - interval '1 day' and (private.ag_msg_cfg(new.clinic_id, 'avaliacao') ->> 'enabled')::boolean then
      insert into public.ag_reminders (appointment_id, clinic_id, patient_id, kind, ref_starts_at, due_at)
      values (new.id, new.clinic_id, new.patient_id, 'avaliacao', new.starts_at, greatest(now(), coalesce(new.ends_at, new.starts_at + interval '30 minutes') + interval '2 hours'))
      on conflict (appointment_id, kind, ref_starts_at) do nothing;
    end if;
    if new.type in ('consulta','retorno') and new.starts_at > now() then
      if tg_op = 'INSERT' then
        if new.situation = any (v_act) then v_q := private.ag_msg_enqueue(new, 'confirmacao'); end if;
      elsif new.situation = any (v_canc) and not (old.situation = any (v_canc)) then
        v_q := private.ag_msg_enqueue(new, 'cancelamento');
      elsif old.situation = any (v_canc) and new.situation = any (v_act) then
        v_q := private.ag_msg_enqueue(new, 'confirmacao');
      elsif new.starts_at is distinct from old.starts_at and new.situation = any (v_act) and old.starts_at > now() then
        v_q := private.ag_msg_enqueue(new, 'remarcacao');
      end if;
      if v_q then perform private.ag_dispatch(new.clinic_id, new.id); end if;
    end if;
  exception when others then
    raise warning 'ag mensagens automáticas ignoradas: %', sqlerrm;
  end;
  return new;
end $$;

create or replace function private.ag_dispatch(p_clinic uuid, p_appt uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; a public.appointments; c jsonb; rc jsonb; v_vars jsonb; v_sub text; v_body text; v_res jsonb; v_err text; v_why text; v_review text;
  v_sent int := 0; v_failed int := 0; v_expired int := 0; v_canc text[] := array['cancelada_profissional','cancelada_paciente'];
begin
  for r in
    select m.id as rid, m.kind, m.clinic_id, m.appointment_id, m.ref_starts_at, m.due_at
      from public.ag_reminders m
     where m.status in ('scheduled','failed') and m.due_at <= now() and m.attempts < 3 and (p_clinic is null or m.clinic_id = p_clinic) and (p_appt is null or m.appointment_id = p_appt)
     order by m.due_at, m.id for update of m skip locked
  loop
    select * into a from public.appointments where id = r.appointment_id;
    c := private.ag_msg_cfg(r.clinic_id, r.kind);
    select s.review_url into v_review from (select 1) x left join public.ag_msg_settings s on s.clinic_id = r.clinic_id;
    v_why := case when a.id is null then 'Consulta removida'
                  when not (c ->> 'enabled')::boolean then 'Mensagem desligada'
                  when a.starts_at is distinct from r.ref_starts_at then 'Consulta remarcada'
                  when r.kind = 'cancelamento' and not (a.situation = any (v_canc)) then 'Consulta retomada'
                  when r.kind <> 'cancelamento' and a.situation = any (v_canc) then 'Consulta desmarcada'
                  when r.kind in ('lembrete','pedido_confirmacao','cobranca') and a.starts_at <= now() then 'Expirado'
                  when r.kind = 'cobranca' then private.ag_charge_block(a)
                  when r.kind = 'avaliacao' and a.situation <> 'realizada' then 'Consulta não realizada'
                  when r.kind = 'avaliacao' and v_review is null then 'Sem link de avaliação'
                  when r.kind = 'avaliacao' and r.due_at < now() - interval '1 day' then 'Expirado'
                  when r.kind = 'lembrete' and a.situation not in ('agendada','confirmada') then 'Consulta fora da agenda de avisos'
                  when r.kind = 'pedido_confirmacao' and (a.situation <> 'agendada' or a.patient_confirmed_at is not null) then 'Presença já confirmada'
                  when r.kind in ('confirmacao','remarcacao') and a.situation not in ('agendada','confirmada') then 'Consulta fora da agenda de avisos'
                  when r.kind in ('confirmacao','remarcacao','cancelamento') and r.due_at < now() - interval '1 day' then 'Expirado' end;
    if v_why is not null then
      update public.ag_reminders set status = 'cancelled', cancel_reason = v_why, updated_at = now() where id = r.rid;
      v_expired := v_expired + 1; continue;
    end if;
    rc := private.ag_msg_recipient(a);
    if not coalesce((rc ->> 'known')::boolean, false) then continue; end if;   -- solicitante ainda não gravado: tenta na próxima rodada
    v_vars := private.ag_msg_vars(a, rc ->> 'name');
    if r.kind = 'avaliacao' then v_vars := v_vars || jsonb_build_object('link', v_review); end if;
    v_sub := private.ag_msg_render(c ->> 'subject', v_vars);
    v_body := private.ag_msg_render(c ->> 'body', v_vars);
    begin
      v_res := private.ag_msg_deliver(a, r.kind, v_sub, v_body, (c ->> 'send_app')::boolean, (c ->> 'send_email')::boolean, null, '/consultas?consulta=' || a.id::text, rc);
      if v_res -> 'app' ->> 'status' = 'sent' or (v_res -> 'email' ->> 'status') in ('simulated','pending') then
        update public.ag_reminders set status = 'sent', attempts = attempts + 1, sent_at = now(), last_error = null, updated_at = now() where id = r.rid;
        v_sent := v_sent + 1;
      else
        update public.ag_reminders set status = 'failed', attempts = 3, last_error = 'Paciente sem app e sem e-mail para receber', updated_at = now() where id = r.rid;
        v_failed := v_failed + 1;
      end if;
    exception when others then
      get stacked diagnostics v_err = message_text;
      update public.ag_reminders set status = 'failed', attempts = attempts + 1, last_error = left(v_err, 300), updated_at = now() where id = r.rid;
      v_failed := v_failed + 1;
    end;
  end loop;
  return jsonb_build_object('sent', v_sent, 'failed', v_failed, 'expired', v_expired);
end $$;

-- 4) Painel
create or replace function public.ag_msg_get(p_clinic uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k text; v_items jsonb := '[]'::jsonb; c jsonb; d jsonb; v_email boolean;
begin
  if not (private.ag_can_manage(p_clinic) or private.pb_can_edit(p_clinic)) then raise exception 'forbidden' using errcode = '42501'; end if;
  foreach k in array array['confirmacao','pedido_confirmacao','lembrete','remarcacao','cancelamento','cobranca','avaliacao'] loop
    c := private.ag_msg_cfg(p_clinic, k); d := private.ag_msg_default(k);
    v_items := v_items || jsonb_build_array(c || jsonb_build_object('default_subject', d ->> 'subject', 'default_body', d ->> 'body', 'lead_editable', d -> 'lead' <> 'null'::jsonb));
  end loop;
  select coalesce(s.email_enabled, false) into v_email from (select 1) x left join public.clinic_comm_settings s on s.clinic_id = p_clinic;
  return jsonb_build_object('can_edit', private.pb_can_edit(p_clinic), 'items', v_items, 'variables', to_jsonb(private.ag_msg_vars_allowed()), 'email_enabled', v_email,
    'settings', (select jsonb_build_object('review_url', s.review_url, 'pix_key', s.pix_key, 'pix_holder', s.pix_holder) from (select 1) x left join public.ag_msg_settings s on s.clinic_id = p_clinic));
end $$;

create or replace function public.ag_msg_settings_save(p_clinic uuid, p_review_url text, p_pix_key text, p_pix_holder text) returns void
language plpgsql security definer set search_path = '' as $$
declare u text := nullif(btrim(coalesce(p_review_url, '')), ''); k text := nullif(btrim(coalesce(p_pix_key, '')), ''); h text := nullif(btrim(coalesce(p_pix_holder, '')), '');
begin
  if not private.pb_can_edit(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if u is not null and (char_length(u) > 500 or u !~ '^https://[^[:space:]]+$') then raise exception 'INVALID_REVIEW_URL' using errcode = '22023'; end if;
  if (k is not null and char_length(k) not between 5 and 140) or char_length(h) > 120 then raise exception 'INVALID_PIX_KEY' using errcode = '22023'; end if;
  insert into public.ag_msg_settings (clinic_id, review_url, pix_key, pix_holder, updated_by_profile_id) values (p_clinic, u, k, h, private.current_profile_id())
  on conflict (clinic_id) do update set review_url = excluded.review_url, pix_key = excluded.pix_key, pix_holder = excluded.pix_holder, updated_by_profile_id = excluded.updated_by_profile_id, updated_at = now();
end $$;

create or replace function public.ag_msg_save(p_clinic uuid, p_items jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare it jsonb; k text; v_en boolean; v_lead int; v_sub text; v_body text; v_app boolean; v_mail boolean; d jsonb;
begin
  if not private.pb_can_edit(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'INVALID_MESSAGES' using errcode = '22023'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    k := it ->> 'kind';
    if k is null or k not in ('confirmacao','pedido_confirmacao','lembrete','remarcacao','cancelamento','cobranca','avaliacao') then raise exception 'INVALID_MESSAGES' using errcode = '22023'; end if;
    d := private.ag_msg_default(k);
    v_en := coalesce((it ->> 'enabled')::boolean, false);
    if v_en and k = 'avaliacao' and not exists (select 1 from public.ag_msg_settings s where s.clinic_id = p_clinic and s.review_url is not null) then raise exception 'REVIEW_URL_REQUIRED' using errcode = '22023'; end if;
    if v_en and k = 'cobranca' and not exists (select 1 from public.ag_msg_settings s where s.clinic_id = p_clinic and s.pix_key is not null) then raise exception 'PIX_KEY_REQUIRED' using errcode = '22023'; end if;
    v_lead := case when d -> 'lead' <> 'null'::jsonb then coalesce(nullif(it ->> 'lead_hours', '')::int, (d ->> 'lead')::int) end;
    if v_lead is not null and v_lead not between 1 and 168 then raise exception 'INVALID_LEAD' using errcode = '22023'; end if;
    v_sub := nullif(btrim(coalesce(it ->> 'subject', '')), ''); v_body := nullif(btrim(coalesce(it ->> 'body', '')), '');
    if v_sub is not null and char_length(v_sub) > 120 then raise exception 'TEXT_TOO_LONG' using errcode = '22023'; end if;
    if v_body is not null and char_length(v_body) > 1000 then raise exception 'TEXT_TOO_LONG' using errcode = '22023'; end if;
    perform private.ag_msg_check_text(v_sub); perform private.ag_msg_check_text(v_body);
    if v_sub = d ->> 'subject' then v_sub := null; end if;
    if v_body = d ->> 'body' then v_body := null; end if;
    v_app := coalesce((it ->> 'send_app')::boolean, true); v_mail := coalesce((it ->> 'send_email')::boolean, true);
    insert into public.ag_msg_config (clinic_id, kind, enabled, lead_hours, subject, body, send_app, send_email, updated_by_profile_id, updated_at)
    values (p_clinic, k, v_en, v_lead, v_sub, v_body, v_app, v_mail, private.current_profile_id(), now())
    on conflict (clinic_id, kind) do update set enabled = excluded.enabled, lead_hours = excluded.lead_hours, subject = excluded.subject, body = excluded.body,
      send_app = excluded.send_app, send_email = excluded.send_email, updated_by_profile_id = excluded.updated_by_profile_id, updated_at = now();
    if k = 'lembrete' then   -- fonte única do lembrete: os mesmos campos da Agenda online
      insert into public.ag_settings (clinic_id, reminder_enabled, reminder_hours, updated_by_profile_id) values (p_clinic, v_en, v_lead, private.current_profile_id())
      on conflict (clinic_id) do update set reminder_enabled = excluded.reminder_enabled, reminder_hours = excluded.reminder_hours, updated_at = now(), updated_by_profile_id = excluded.updated_by_profile_id;
    end if;
  end loop;
  perform private.ag_msg_sync(a, false) from public.appointments a where a.clinic_id = p_clinic and a.starts_at > now() and a.situation in ('agendada','confirmada');
end $$;

-- 5) Página da consulta, sem login. O código do link é a única credencial: a página mostra só data, hora, profissional, local e valor, sem serviço nem dado de saúde.
create or replace function private.pc_appt(p_token text) returns public.appointments
language sql stable security definer set search_path = '' as $$
  select a.* from public.ag_appointment_links l join public.appointments a on a.id = l.appointment_id
   where l.token = p_token and private.clinic_is_operational(a.clinic_id) and a.type in ('consulta','retorno')
$$;

create or replace function private.pc_can_reschedule(a public.appointments) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare c public.ag_settings := private.ag_cfg(a.clinic_id); v_hours int;
begin
  v_hours := case when c.reminder_enabled then least(c.cancel_notice_hours, greatest(c.reminder_hours - 6, 1)) else c.cancel_notice_hours end;
  return a.situation in ('agendada','confirmada') and c.self_booking_enabled and a.professional_id is not null and a.starts_at >= now() + make_interval(hours => v_hours)
     and exists (select 1 from public.ag_services sv join public.fin_services fs on fs.id = sv.service_id join public.ag_service_professionals sp on sp.service_id = sv.service_id
                  where sv.service_id = a.service_id and sv.online_enabled and fs.is_active and sp.professional_id = a.professional_id)
     and coalesce((select l.reschedules from public.ag_appointment_links l where l.appointment_id = a.id), 0) < 5;
end $$;

create or replace function public.pc_get(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a public.appointments := private.pc_appt(p_token); c public.ag_settings; v_open boolean; v_pay jsonb; v_move boolean;
begin
  if a.id is null then return jsonb_build_object('available', false); end if;
  c := private.ag_cfg(a.clinic_id);
  v_open := a.situation in ('agendada','confirmada') and a.starts_at > now();
  v_move := v_open and private.pc_can_reschedule(a);
  if v_open and private.ag_charge_block(a) is null and (private.ag_msg_cfg(a.clinic_id, 'cobranca') ->> 'enabled')::boolean then
    select jsonb_build_object('amount_cents', a.price_cents, 'pix_key', s.pix_key, 'pix_holder', s.pix_holder) into v_pay from public.ag_msg_settings s where s.clinic_id = a.clinic_id;
  end if;
  return jsonb_build_object('available', true, 'clinic_name', (select cl.name from public.clinics cl where cl.id = a.clinic_id), 'starts_at', a.starts_at,
    'timezone', a.timezone,
    'state', case when a.situation in ('cancelada_profissional','cancelada_paciente') then 'cancelada' when not v_open then 'passada' else 'aberta' end,
    'professional_name', (select pf.full_name from public.professionals pr join public.profiles pf on pf.id = pr.profile_id where pr.id = a.professional_id),
    'unit_name', (select u.name from public.clinic_units u where u.id = a.unit_id), 'unit_address', (select u.address from public.clinic_units u where u.id = a.unit_id and not u.is_telemedicine),
    'video_url', case when v_open then (select 'https://meet.jit.si/' || t.room from public.appointment_tele_rooms t where t.appointment_id = a.id) end,
    'confirmed', a.patient_confirmed_at is not null, 'can_confirm', v_open and a.patient_confirmed_at is null, 'can_reschedule', v_move,
    'can_request', v_open and not v_move and a.patient_id is not null,
    'requested', a.patient_id is not null and exists (select 1 from public.ag_requests r where r.patient_id = a.patient_id and r.status = 'aberto' and r.note like 'Quer remarcar a consulta de %'),
    'max_window_days', c.max_window_days, 'payment', v_pay);
end $$;

create or replace function public.pc_confirm(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.appointments := private.pc_appt(p_token);
begin
  if a.id is null then raise exception 'LINK_NOT_FOUND' using errcode = 'P0002'; end if;
  update public.appointments set patient_confirmed_at = coalesce(patient_confirmed_at, now()) where id = a.id and situation in ('agendada','confirmada') and starts_at > now();
  if not found then raise exception 'APPOINTMENT_CLOSED' using errcode = '22023'; end if;
end $$;

create or replace function public.pc_slots(p_token text, p_from date, p_to date) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.appointments := private.pc_appt(p_token);
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 14 then raise exception 'INVALID_RANGE' using errcode = '22023'; end if;
  if a.id is null or not private.pc_can_reschedule(a) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('starts_at', s.s_start, 'ends_at', s.s_end, 'unit_id', s.s_unit) order by s.s_start)
                     from private.ag_slots(a.clinic_id, a.service_id, a.professional_id, a.unit_id, p_from, p_to) s), '[]'::jsonb);
end $$;

create or replace function public.pc_reschedule(p_token text, p_starts_at timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.appointments := private.pc_appt(p_token); c public.ag_settings; v_dur int; v_pro uuid; v_unit uuid; v_status text;
begin
  if a.id is null then raise exception 'LINK_NOT_FOUND' using errcode = 'P0002'; end if;
  select * into a from public.appointments where id = a.id for update;
  if a.situation not in ('agendada','confirmada') or a.starts_at <= now() then raise exception 'APPOINTMENT_CLOSED' using errcode = '22023'; end if;
  if a.starts_at = p_starts_at then return jsonb_build_object('starts_at', a.starts_at, 'confirmed', a.situation = 'confirmada'); end if;   -- clique repetido
  if not private.pc_can_reschedule(a) then raise exception 'RESCHEDULE_OFF' using errcode = '22023'; end if;
  c := private.ag_cfg(a.clinic_id);
  v_dur := greatest(5, coalesce((extract(epoch from (a.ends_at - a.starts_at)) / 60)::int, 30));
  select k.o_pro, k.o_unit into v_pro, v_unit from private.ag_pick(a.clinic_id, array[a.professional_id], p_starts_at, v_dur, a.unit_id, true, a.id) k;
  if v_pro is null then raise exception 'SLOT_UNAVAILABLE' using errcode = '22023'; end if;
  v_status := case when c.confirm_mode = 'auto' then 'confirmado' else 'pendente' end;
  update public.ag_appointment_links set reschedules = reschedules + 1 where appointment_id = a.id;
  perform set_config('vertexa.ag_write', '1', true);
  begin
    update public.appointments set starts_at = p_starts_at, ends_at = p_starts_at + make_interval(mins => v_dur), unit_id = v_unit, status = v_status, patient_confirmed_at = null where id = a.id;
  exception when exclusion_violation then
    raise exception 'SLOT_UNAVAILABLE' using errcode = '22023';
  end;
  perform set_config('vertexa.ag_write', '', true);
  return jsonb_build_object('starts_at', p_starts_at, 'confirmed', v_status = 'confirmado');
end $$;

-- sem remarcação direta: vira pedido na fila da Recepção
create or replace function public.pc_request_reschedule(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.appointments := private.pc_appt(p_token);
begin
  if a.id is null then raise exception 'LINK_NOT_FOUND' using errcode = 'P0002'; end if;
  perform pg_advisory_xact_lock(hashtextextended('pcr:' || a.id::text, 0));
  if a.patient_id is null or a.situation not in ('agendada','confirmada') or a.starts_at <= now() then raise exception 'APPOINTMENT_CLOSED' using errcode = '22023'; end if;
  if exists (select 1 from public.ag_requests r where r.patient_id = a.patient_id and r.status = 'aberto' and r.note like 'Quer remarcar a consulta de %') then return; end if;
  if (select count(*) from public.ag_requests r where r.patient_id = a.patient_id and r.status = 'aberto') >= 3 then raise exception 'TOO_MANY_REQUESTS' using errcode = '22023'; end if;
  insert into public.ag_requests (clinic_id, patient_id, service_id, professional_id, preferred_days, preferred_period, note, reason)
  values (a.clinic_id, a.patient_id, a.service_id, a.professional_id, '{}'::smallint[], 'qualquer', 'Quer remarcar a consulta de ' || private.ag_when(a.starts_at), 'preferencia');
end $$;

-- 6) Permissões
revoke all on function private.ag_link_url(uuid), private.ag_money(integer), private.ag_charge_block(public.appointments), private.pc_appt(text), private.pc_can_reschedule(public.appointments),
  private.ag_msg_default(text), private.ag_msg_vars_allowed(), private.ag_msg_vars(public.appointments, text), private.ag_msg_sync(public.appointments, boolean),
  private.tg_appointments_zz_msg(), private.ag_dispatch(uuid, uuid) from public, anon, authenticated;
revoke all on function public.ag_msg_get(uuid), public.ag_msg_save(uuid, jsonb), public.ag_msg_settings_save(uuid, text, text, text),
  public.pc_get(text), public.pc_confirm(text), public.pc_slots(text, date, date), public.pc_reschedule(text, timestamptz), public.pc_request_reschedule(text) from public, anon, authenticated;
grant execute on function public.ag_msg_get(uuid), public.ag_msg_save(uuid, jsonb), public.ag_msg_settings_save(uuid, text, text, text) to authenticated;
grant execute on function public.pc_get(text), public.pc_confirm(text), public.pc_slots(text, date, date), public.pc_reschedule(text, timestamptz), public.pc_request_reschedule(text) to anon, authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261224130000', '20261224130000_c3428_e6_mensagens_agenda.sql', 'Quadro #3428 E6 C18: link da consulta sem login, Pix com a chave da clinica, avaliacao 2 h depois e variaveis nome, link e valor.', 'C3428-E6')
on conflict (version) do nothing;
