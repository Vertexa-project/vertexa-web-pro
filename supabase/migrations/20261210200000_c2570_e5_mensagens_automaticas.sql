-- =====================================================================================
-- Quadro #2570 · Entrega 5 — Mensagens automáticas da consulta + mensagens rápidas (no lugar da Doctoralia).  NÃO APLICADA: arquivo para revisão/aplicação posterior.
--
-- Mensagens: confirmação ao marcar · pedido de confirmação de presença · lembrete · aviso de remarcação · aviso de cancelamento.
-- Canais: notificação no app do paciente + e-mail. WhatsApp fica para a Versão 2; SMS não. E-mail reaproveita a comunicação integrada (E8 do #2114:
-- communication_log + clinic_comm_settings + função comm-email) e CONTINUA SIMULADO até haver RESEND_API_KEY + remetente + a clínica ligar o envio.
--
-- EVOLUÍDO (nada duplicado):
--   ag_reminders (E7)        vira a fila de TODAS as mensagens: ganha `kind` e `ref_starts_at` (o horário a que a mensagem se refere). A chave de idempotência passa a
--                            ser (consulta, tipo, horário): o mesmo tipo não sai duas vezes para o mesmo horário; remarcar cancela o que estava agendado para o horário
--                            antigo e agenda de novo. A rotina agendada existente (pg_cron 'c2055-ag-reminders', a cada 10 min → private.ag_dispatch) é a MESMA.
--   lembrete                 continua sendo ag_settings.reminder_enabled / reminder_hours (a fonte única do lembrete); a tela nova edita esses mesmos campos.
--   notifications            ganha `link` (o aviso do app leva para a consulta). A caixa do app é a mesma.
--   communication_log        aceita source 'auto' e 'quick', guarda o tipo (msg_kind) e aceita consulta SEM paciente (patient_id deixa de ser obrigatório).
--
-- NOVO: ag_msg_config (texto/canais/antecedência por clínica e tipo; só RPC) · ag_quick_templates (mensagens rápidas; só RPC) · RPCs ag_msg_get/save/history,
--       ag_quick_list/save/send · gatilho trg_appointments_zz_msg (confirmação, remarcação, cancelamento) · gatilho em ag_public_requests (e-mail do solicitante).
--
-- Regras:
--   • TUDO NASCE DESLIGADO: sem linha de configuração, nada é enfileirado nem enviado. Mensagem só nasce de evento POSTERIOR a ligar (não é retroativa); o
--     lembrete e o pedido de confirmação são agendados para as consultas futuras quando a clínica liga (e recalculados ao mudar a antecedência).
--   • Só admin/dono e gestor editam (private.pb_can_edit); Recepção e profissional da consulta veem; Financeiro/Estoque e outras clínicas não acessam.
--   • Consulta da página pública sem paciente ligado: só e-mail (o do solicitante, em ag_public_requests). Paciente sem app: só e-mail. Sem e-mail ou sem aceite: só app.
--   • FUSO: não há coluna de fuso em clinic_units. Usa-se appointments.timezone (padrão America/Sao_Paulo; a clínica de Manaus precisa gravar America/Manaus na
--     consulta). Fuso inválido cai em Brasília.
--   • E-mail: com o envio desligado na clínica (clinic_comm_settings.email_enabled = false, o padrão) o banco grava o e-mail como 'simulated' com o texto; ligado, grava
--     'pending' e a função comm-email (ação 'drain', chave de serviço) envia ou simula. O agendamento dessa função NÃO é criado aqui (precisa de chave do Resend).
--   • Mensagem rápida: modelos de texto da clínica; quem envia escolhe o modelo (o texto é montado no servidor, nunca vem do navegador). Recepção pode enviar.
--
-- Reversão (somente objetos novos): drop trigger trg_appointments_zz_msg on appointments; drop trigger trg_ag_public_requests_msg on ag_public_requests;
--   drop function public.ag_msg_get(uuid), ag_msg_save(uuid, jsonb), ag_msg_history(uuid), ag_quick_list(uuid), ag_quick_save(uuid, uuid, text, text, boolean), ag_quick_send(uuid, uuid, text[]),
--   public.comm_auto_pending(int); drop das funções private.ag_msg_*; drop table ag_msg_config, ag_quick_templates; alter table ag_reminders drop column kind, ref_starts_at
--   (e recriar a unique (appointment_id)); alter table notifications drop column link; alter table communication_log drop column msg_kind.
--   private.ag_dispatch e private.ag_sync_reminder voltam copiando a versão de 20261204170000_c2055_e7_autoagenda.sql.
-- =====================================================================================

-- ───────────────────────── 1) Evolução de tabelas existentes
alter table public.notifications add column if not exists link text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'notifications_link_check') then
    alter table public.notifications add constraint notifications_link_check check (link is null or (char_length(link) <= 200 and link like '/%'));
  end if;
end $$;

alter table public.patients add column if not exists accepts_email boolean not null default true;   -- já criado pela E8 do #2114; idempotente

alter table public.communication_log add column if not exists msg_kind text;
alter table public.communication_log alter column patient_id drop not null;
do $$ declare r record; begin
  for r in select conname from pg_constraint where conrelid = 'public.communication_log'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) like '%source%' and pg_get_constraintdef(oid) not like '%''auto''%' loop
    execute format('alter table public.communication_log drop constraint %I', r.conname);
  end loop;
  if not exists (select 1 from pg_constraint where conname = 'communication_log_source_v2') then
    alter table public.communication_log add constraint communication_log_source_v2 check (source in ('manual','care','secretary','reminder','auto','quick'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'communication_log_msg_kind_check') then
    alter table public.communication_log add constraint communication_log_msg_kind_check
      check (msg_kind is null or msg_kind in ('confirmacao','pedido_confirmacao','lembrete','remarcacao','cancelamento','rapida'));
  end if;
end $$;
create index if not exists communication_log_ref_idx on public.communication_log (ref_id, created_at desc) where ref_id is not null;
create index if not exists communication_log_pending_auto_idx on public.communication_log (created_at) where status = 'pending' and source in ('auto','reminder','quick');

alter table public.communication_log enable row level security;
revoke all on public.communication_log from anon;
grant select on public.communication_log to authenticated;
-- a equipe que opera a agenda lê as mensagens administrativas da agenda da própria clínica (inclusive de consulta sem paciente)
drop policy if exists communication_log_select_agenda on public.communication_log;
create policy communication_log_select_agenda on public.communication_log for select to authenticated
  using ( administrative and source in ('auto','reminder','quick') and private.ag_can_manage(clinic_id) );

-- ag_reminders: fila de todas as mensagens
alter table public.ag_reminders add column if not exists kind text not null default 'lembrete';
alter table public.ag_reminders add column if not exists ref_starts_at timestamptz;
alter table public.ag_reminders alter column patient_id drop not null;
update public.ag_reminders r set ref_starts_at = (select a.starts_at from public.appointments a where a.id = r.appointment_id) where r.ref_starts_at is null;
update public.ag_reminders set ref_starts_at = coalesce(due_at, now()) where ref_starts_at is null;
alter table public.ag_reminders alter column ref_starts_at set not null;
do $$ declare r record; begin
  for r in select conname from pg_constraint where conrelid = 'public.ag_reminders'::regclass and contype = 'u'
              and conkey = array[(select attnum from pg_attribute where attrelid = 'public.ag_reminders'::regclass and attname = 'appointment_id')] loop
    execute format('alter table public.ag_reminders drop constraint %I', r.conname);
  end loop;
  if not exists (select 1 from pg_constraint where conname = 'ag_reminders_kind_check') then
    alter table public.ag_reminders add constraint ag_reminders_kind_check check (kind in ('confirmacao','pedido_confirmacao','lembrete','remarcacao','cancelamento'));
  end if;
end $$;
create unique index if not exists ag_reminders_appt_kind_ref_uq on public.ag_reminders (appointment_id, kind, ref_starts_at);

-- ───────────────────────── 2) Tabelas novas (só RPC lê/escreve)
create table if not exists public.ag_msg_config (
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  kind text not null check (kind in ('confirmacao','pedido_confirmacao','lembrete','remarcacao','cancelamento')),
  enabled boolean not null default false,
  lead_hours integer check (lead_hours is null or lead_hours between 1 and 168),
  subject text check (subject is null or char_length(btrim(subject)) between 1 and 120),
  body text check (body is null or char_length(btrim(body)) between 1 and 1000),
  send_app boolean not null default true,
  send_email boolean not null default true,
  updated_by_profile_id uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (clinic_id, kind)
);
create table if not exists public.ag_quick_templates (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 60),
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ag_quick_templates_clinic_idx on public.ag_quick_templates (clinic_id, active, created_at);
do $$ declare t text; begin
  foreach t in array array['ag_msg_config','ag_quick_templates'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ───────────────────────── 3) Padrões, variáveis e montagem do texto
create or replace function private.ag_msg_default(p_kind text) returns jsonb
language sql immutable set search_path = '' as $$
  select case p_kind
    when 'confirmacao' then jsonb_build_object('subject', 'Consulta marcada', 'lead', null,
      'body', 'Olá, {paciente}! Sua consulta com {profissional} foi marcada para {data} às {hora}. Local: {local}. {link_teleconsulta}')
    when 'pedido_confirmacao' then jsonb_build_object('subject', 'Confirme sua presença', 'lead', 48,
      'body', 'Olá, {paciente}! Sua consulta é em {data} às {hora}. Abra Minhas consultas no app e toque em "Confirmar presença".')
    when 'lembrete' then jsonb_build_object('subject', 'Lembrete de consulta', 'lead', 24,
      'body', 'Olá, {paciente}! Sua consulta é em {data} às {hora}. Confirme sua presença em Minhas consultas.')
    when 'remarcacao' then jsonb_build_object('subject', 'Consulta remarcada', 'lead', null,
      'body', 'Olá, {paciente}! Sua consulta foi remarcada para {data} às {hora}, com {profissional}. Local: {local}. {link_teleconsulta}')
    when 'cancelamento' then jsonb_build_object('subject', 'Consulta cancelada', 'lead', null,
      'body', 'Olá, {paciente}! Sua consulta de {data} às {hora} foi cancelada. Para marcar outro horário, fale com a clínica ou use o app.')
  end
$$;

-- configuração efetiva (padrão quando não há linha): enabled/lead do lembrete vêm de ag_settings (fonte única)
create or replace function private.ag_msg_cfg(p_clinic uuid, p_kind text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d jsonb := private.ag_msg_default(p_kind); m public.ag_msg_config; c public.ag_settings;
begin
  select * into m from public.ag_msg_config where clinic_id = p_clinic and kind = p_kind;
  if p_kind = 'lembrete' then
    c := private.ag_cfg(p_clinic);
    return jsonb_build_object('kind', p_kind, 'enabled', c.reminder_enabled, 'lead_hours', c.reminder_hours,
      'subject', coalesce(m.subject, d ->> 'subject'), 'body', coalesce(m.body, d ->> 'body'),
      'send_app', coalesce(m.send_app, true), 'send_email', coalesce(m.send_email, true), 'custom', m.clinic_id is not null and (m.subject is not null or m.body is not null));
  end if;
  return jsonb_build_object('kind', p_kind, 'enabled', coalesce(m.enabled, false), 'lead_hours', coalesce(m.lead_hours, (d ->> 'lead')::int),
    'subject', coalesce(m.subject, d ->> 'subject'), 'body', coalesce(m.body, d ->> 'body'),
    'send_app', coalesce(m.send_app, true), 'send_email', coalesce(m.send_email, true), 'custom', m.clinic_id is not null and (m.subject is not null or m.body is not null));
end $$;

create or replace function private.ag_msg_vars_allowed() returns text[]
language sql immutable set search_path = '' as $$ select array['paciente','data','hora','local','profissional','link_teleconsulta','clinica'] $$;

-- só as variáveis conhecidas valem ({qualquer_outra} é recusada ao salvar)
create or replace function private.ag_msg_check_text(p_text text) returns void
language plpgsql immutable set search_path = '' as $$
declare m text[];
begin
  for m in select regexp_matches(coalesce(p_text, ''), '\{([^{}]*)\}', 'g') loop
    if not (m[1] = any (private.ag_msg_vars_allowed())) then raise exception 'INVALID_VARIABLE' using errcode = '22023', detail = m[1]; end if;
  end loop;
end $$;

create or replace function private.ag_msg_render(p_text text, p_vars jsonb) returns text
language plpgsql immutable set search_path = '' as $$
declare r text := coalesce(p_text, ''); k text;
begin
  for k in select jsonb_object_keys(p_vars) loop r := replace(r, '{' || k || '}', coalesce(p_vars ->> k, '')); end loop;
  return btrim(regexp_replace(r, '[ \t]+', ' ', 'g'));
end $$;

-- variáveis da consulta, no fuso da consulta (appointments.timezone; inválido → Brasília)
create or replace function private.ag_msg_vars(a public.appointments, p_name text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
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
  return jsonb_build_object('paciente', coalesce(nullif(split_part(btrim(coalesce(p_name, '')), ' ', 1), ''), 'paciente'), 'data', v_date, 'hora', v_time,
    'local', coalesce(v_unit, ''), 'profissional', coalesce(v_pro, 'a clínica'), 'link_teleconsulta', coalesce(v_room, ''), 'clinica', coalesce(v_clinic, ''));
end $$;

-- quem recebe: paciente ligado (app + e-mail do perfil) ou, sem paciente, o solicitante da página pública (só e-mail)
create or replace function private.ag_msg_recipient(a public.appointments) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; rq public.ag_public_requests;
begin
  if a.patient_id is not null then
    select jsonb_build_object('known', true, 'patient_id', pt.id, 'name', pr.full_name, 'email', nullif(lower(btrim(coalesce(pr.email, ''))), ''), 'accepts_email', pt.accepts_email, 'has_app', pt.profile_id is not null)
      into v from public.patients pt left join public.profiles pr on pr.id = pt.profile_id where pt.id = a.patient_id;
    if v is not null and v ->> 'email' is null then
      select * into rq from public.ag_public_requests where appointment_id = a.id;
      if rq.id is not null then v := v || jsonb_build_object('email', nullif(lower(btrim(rq.email)), ''), 'accepts_email', true); end if;
    end if;
    return coalesce(v, jsonb_build_object('known', false));
  end if;
  select * into rq from public.ag_public_requests where appointment_id = a.id;
  if rq.id is null then return jsonb_build_object('known', false); end if;
  return jsonb_build_object('known', true, 'patient_id', null, 'name', rq.name, 'email', nullif(lower(btrim(rq.email)), ''), 'accepts_email', true, 'has_app', false);
end $$;

-- entrega: app (notificação + registro) e e-mail (registro simulado ou pendente). Devolve o que aconteceu em cada canal.
create or replace function private.ag_msg_deliver(a public.appointments, p_kind text, p_subject text, p_body text, p_app boolean, p_email boolean, p_by uuid, p_link text, p_rcpt jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_src text := case p_kind when 'rapida' then 'quick' when 'lembrete' then 'reminder' else 'auto' end; v_pid uuid := nullif(p_rcpt ->> 'patient_id', '')::uuid;
  v_email text := p_rcpt ->> 'email'; v_app jsonb; v_mail jsonb; v_enabled boolean; v_sub text := left(btrim(p_subject), 160); v_body text := left(btrim(p_body), 2000);
begin
  if p_app then
    if coalesce((p_rcpt ->> 'has_app')::boolean, false) and v_pid is not null then
      insert into public.notifications (patient_id, type, title, body, link) values (v_pid, case p_kind when 'rapida' then 'professional' else 'reminder' end, left(v_sub, 120), left(v_body, 1000), p_link);
      insert into public.communication_log (clinic_id, patient_id, channel, source, ref_id, msg_kind, subject, body, status, administrative, created_by_profile_id, finished_at)
      values (a.clinic_id, v_pid, 'app', v_src, a.id, p_kind, v_sub, v_body, 'sent', true, p_by, now());
      v_app := jsonb_build_object('status', 'sent');
    else v_app := jsonb_build_object('status', 'blocked', 'reason', 'no_app'); end if;
  end if;
  if p_email then
    if v_email is null then v_mail := jsonb_build_object('status', 'blocked', 'reason', 'no_email');
    elsif not coalesce((p_rcpt ->> 'accepts_email')::boolean, true) then v_mail := jsonb_build_object('status', 'blocked', 'reason', 'opt_out');
    else
      select coalesce(s.email_enabled, false) into v_enabled from (select 1) x left join public.clinic_comm_settings s on s.clinic_id = a.clinic_id;
      insert into public.communication_log (clinic_id, patient_id, channel, source, ref_id, msg_kind, subject, body, to_email, status, administrative, created_by_profile_id, finished_at)
      values (a.clinic_id, v_pid, 'email', v_src, a.id, p_kind, v_sub, v_body, v_email, case when v_enabled then 'pending' else 'simulated' end, true, p_by, case when v_enabled then null else now() end);
      v_mail := jsonb_build_object('status', case when v_enabled then 'pending' else 'simulated' end);
    end if;
  end if;
  return jsonb_build_object('app', v_app, 'email', v_mail);
end $$;

-- ───────────────────────── 4) Agendamento (lembrete e pedido de confirmação) e eventos (confirmação, remarcação, cancelamento)
-- p_fresh = true (gatilho): nunca cria mensagem agendada cujo horário já passou (consulta marcada em cima da hora não recebe lembrete junto com a confirmação).
-- p_fresh = false (ao ligar/alterar a configuração): consultas futuras ganham o aviso mesmo que o horário ideal já tenha passado, desde que falte mais de 30 min.
create or replace function private.ag_msg_sync(a public.appointments, p_fresh boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; c jsonb; v_due timestamptz; v_ok boolean; v_why text; v_rcpt boolean;
begin
  update public.ag_reminders set status = 'cancelled', cancel_reason = 'Consulta remarcada', updated_at = now()
   where appointment_id = a.id and kind in ('lembrete','pedido_confirmacao') and ref_starts_at is distinct from a.starts_at and status in ('scheduled','failed');
  v_rcpt := a.patient_id is not null or exists (select 1 from public.ag_public_requests r where r.appointment_id = a.id);
  foreach k in array array['lembrete','pedido_confirmacao'] loop
    c := private.ag_msg_cfg(a.clinic_id, k);
    v_why := case when a.situation in ('cancelada_profissional','cancelada_paciente') then 'Consulta desmarcada'
                  when not (c ->> 'enabled')::boolean then 'Mensagem desligada'
                  when a.type not in ('consulta','retorno') or a.starts_at <= now() then 'Consulta fora da agenda de avisos'
                  when k = 'lembrete' and a.situation not in ('agendada','confirmada') then 'Consulta fora da agenda de avisos'
                  when k = 'pedido_confirmacao' and (a.situation <> 'agendada' or a.patient_confirmed_at is not null) then 'Presença já confirmada'
                  when not v_rcpt then 'Sem destinatário' end;
    v_ok := v_why is null;
    if not v_ok then
      update public.ag_reminders set status = 'cancelled', cancel_reason = v_why, updated_at = now() where appointment_id = a.id and kind = k and status in ('scheduled','failed');
      continue;
    end if;
    v_due := a.starts_at - make_interval(hours => (c ->> 'lead_hours')::int);
    if v_due <= now() and (p_fresh or a.starts_at <= now() + interval '30 minutes') then continue; end if;
    insert into public.ag_reminders (appointment_id, clinic_id, patient_id, kind, ref_starts_at, due_at)
    values (a.id, a.clinic_id, a.patient_id, k, a.starts_at, v_due)
    on conflict (appointment_id, kind, ref_starts_at) do update
      set due_at = excluded.due_at, patient_id = excluded.patient_id, updated_at = now(),
          status = case when public.ag_reminders.status = 'cancelled' then 'scheduled' else public.ag_reminders.status end,
          attempts = case when public.ag_reminders.status = 'cancelled' then 0 else public.ag_reminders.attempts end,
          cancel_reason = case when public.ag_reminders.status = 'cancelled' then null else public.ag_reminders.cancel_reason end;
  end loop;
end $$;

-- o gatilho da E7 continua chamando ag_sync_reminder: agora ele agenda os dois tipos (modo gatilho)
create or replace function private.ag_sync_reminder(p_appt public.appointments) returns void
language plpgsql security definer set search_path = '' as $$
begin perform private.ag_msg_sync(p_appt, true); end $$;

create or replace function private.ag_msg_enqueue(a public.appointments, p_kind text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not (private.ag_msg_cfg(a.clinic_id, p_kind) ->> 'enabled')::boolean then return false; end if;
  insert into public.ag_reminders (appointment_id, clinic_id, patient_id, kind, ref_starts_at, due_at) values (a.id, a.clinic_id, a.patient_id, p_kind, a.starts_at, now())
  on conflict (appointment_id, kind, ref_starts_at) do nothing;
  get diagnostics n = row_count;
  return n = 1;
end $$;

create or replace function private.tg_appointments_zz_msg() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_q boolean := false; v_canc text[] := array['cancelada_profissional','cancelada_paciente']; v_act text[] := array['agendada','confirmada'];
begin
  begin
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
drop trigger if exists trg_appointments_zz_msg on public.appointments;
create trigger trg_appointments_zz_msg after insert or update on public.appointments for each row execute function private.tg_appointments_zz_msg();

-- consulta da página pública: o solicitante (e-mail) só existe depois da consulta; agenda e entrega o que estava esperando por ele
create or replace function private.tg_ag_public_requests_msg() returns trigger
language plpgsql security definer set search_path = '' as $$
declare a public.appointments;
begin
  begin
    select * into a from public.appointments where id = new.appointment_id;
    if a.id is not null then perform private.ag_msg_sync(a, true); perform private.ag_dispatch(a.clinic_id, a.id); end if;
  exception when others then
    raise warning 'ag mensagens do solicitante ignoradas: %', sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists trg_ag_public_requests_msg on public.ag_public_requests;
create trigger trg_ag_public_requests_msg after insert on public.ag_public_requests for each row execute function private.tg_ag_public_requests_msg();

-- ───────────────────────── 5) Rotina agendada (a mesma do lembrete da E7): envia o que venceu, para todos os tipos
create or replace function private.ag_dispatch(p_clinic uuid, p_appt uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; a public.appointments; c jsonb; rc jsonb; v_vars jsonb; v_sub text; v_body text; v_res jsonb; v_err text; v_why text;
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
    v_why := case when a.id is null then 'Consulta removida'
                  when not (c ->> 'enabled')::boolean then 'Mensagem desligada'
                  when a.starts_at is distinct from r.ref_starts_at then 'Consulta remarcada'
                  when r.kind = 'cancelamento' and not (a.situation = any (v_canc)) then 'Consulta retomada'
                  when r.kind <> 'cancelamento' and a.situation = any (v_canc) then 'Consulta desmarcada'
                  when r.kind in ('lembrete','pedido_confirmacao') and a.starts_at <= now() then 'Expirado'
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

-- ───────────────────────── 6) Configuração por clínica (Agenda › Mensagens automáticas)
create or replace function public.ag_msg_get(p_clinic uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k text; v_items jsonb := '[]'::jsonb; c jsonb; d jsonb; v_email boolean;
begin
  if not (private.ag_can_manage(p_clinic) or private.pb_can_edit(p_clinic)) then raise exception 'forbidden' using errcode = '42501'; end if;
  foreach k in array array['confirmacao','pedido_confirmacao','lembrete','remarcacao','cancelamento'] loop
    c := private.ag_msg_cfg(p_clinic, k); d := private.ag_msg_default(k);
    v_items := v_items || jsonb_build_array(c || jsonb_build_object('default_subject', d ->> 'subject', 'default_body', d ->> 'body', 'lead_editable', d -> 'lead' <> 'null'::jsonb));
  end loop;
  select coalesce(s.email_enabled, false) into v_email from (select 1) x left join public.clinic_comm_settings s on s.clinic_id = p_clinic;
  return jsonb_build_object('can_edit', private.pb_can_edit(p_clinic), 'items', v_items, 'variables', to_jsonb(private.ag_msg_vars_allowed()), 'email_enabled', v_email);
end $$;

-- p_items: [{kind, enabled, lead_hours, subject, body, send_app, send_email}] (admin/dono e gestor)
create or replace function public.ag_msg_save(p_clinic uuid, p_items jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare it jsonb; k text; v_en boolean; v_lead int; v_sub text; v_body text; v_app boolean; v_mail boolean; d jsonb;
begin
  if not private.pb_can_edit(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'INVALID_MESSAGES' using errcode = '22023'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    k := it ->> 'kind';
    if k is null or k not in ('confirmacao','pedido_confirmacao','lembrete','remarcacao','cancelamento') then raise exception 'INVALID_MESSAGES' using errcode = '22023'; end if;
    d := private.ag_msg_default(k);
    v_en := coalesce((it ->> 'enabled')::boolean, false);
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

-- histórico da consulta: o que foi enviado (tipo, canal, quando, simulado/enviado) e o que está agendado
create or replace function public.ag_msg_history(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a public.appointments;
begin
  select * into a from public.appointments where id = p_id;
  if a.id is null or not private.ag_can_touch(a.clinic_id, a.patient_id, a.professional_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x.j order by x.at desc) from (
      select l.created_at as at, jsonb_build_object('kind', coalesce(l.msg_kind, 'lembrete'), 'channel', l.channel, 'status', l.status, 'at', l.created_at, 'subject', l.subject, 'body', l.body,
             'to_email', l.to_email, 'by_name', (select p.full_name from public.profiles p where p.id = l.created_by_profile_id)) as j
        from public.communication_log l where l.ref_id = p_id and l.source in ('auto','reminder','quick')
      union all
      select m.due_at, jsonb_build_object('kind', m.kind, 'channel', null, 'status', case m.status when 'scheduled' then 'scheduled' else 'not_sent' end, 'at', m.due_at, 'subject', null, 'body', null,
             'to_email', null, 'by_name', null, 'error', m.last_error)
        from public.ag_reminders m where m.appointment_id = p_id and (m.status = 'scheduled' or (m.status = 'failed' and m.attempts >= 3))
    ) x), '[]'::jsonb);
end $$;

-- ───────────────────────── 7) Mensagens rápidas
create or replace function private.ag_quick_seed(p_clinic uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.ag_quick_templates where clinic_id = p_clinic) then return; end if;
  insert into public.ag_quick_templates (clinic_id, title, body) values
    (p_clinic, 'Chegar com antecedência', 'Olá, {paciente}! Sua consulta é em {data} às {hora}. Pedimos que chegue com 10 minutos de antecedência.'),
    (p_clinic, 'Atraso do profissional', 'Olá, {paciente}! {profissional} terá um pequeno atraso na consulta de {data} às {hora}. Pedimos desculpas e agradecemos a compreensão.'),
    (p_clinic, 'Reagendar a consulta', 'Olá, {paciente}! Precisamos reagendar sua consulta de {data} às {hora}. Responda por aqui ou fale com a clínica para escolher um novo horário.'),
    (p_clinic, 'Trazer exames e documentos', 'Olá, {paciente}! Para sua consulta de {data} às {hora}, traga seus exames recentes e documentos pessoais.'),
    (p_clinic, 'Endereço e como chegar', 'Olá, {paciente}! Sua consulta é em {data} às {hora}. Local: {local}. {link_teleconsulta}');
end $$;

create or replace function public.ag_quick_list(p_clinic uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not (private.ag_can_waitlist(p_clinic) or private.pb_can_edit(p_clinic)) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform private.ag_quick_seed(p_clinic);
  return jsonb_build_object('can_edit', private.pb_can_edit(p_clinic), 'variables', to_jsonb(private.ag_msg_vars_allowed()),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'body', t.body, 'active', t.active) order by t.created_at, t.id)
                         from public.ag_quick_templates t where t.clinic_id = p_clinic and (t.active or private.pb_can_edit(p_clinic))), '[]'::jsonb));
end $$;

create or replace function public.ag_quick_save(p_clinic uuid, p_id uuid, p_title text, p_body text, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_t text := nullif(btrim(coalesce(p_title, '')), ''); v_b text := nullif(btrim(coalesce(p_body, '')), ''); v_id uuid;
begin
  if not private.pb_can_edit(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_t is null or v_b is null then raise exception 'INVALID_TEMPLATE' using errcode = '22023'; end if;
  if char_length(v_t) > 60 or char_length(v_b) > 1000 then raise exception 'TEXT_TOO_LONG' using errcode = '22023'; end if;
  perform private.ag_msg_check_text(v_b);
  if p_id is null then
    insert into public.ag_quick_templates (clinic_id, title, body, active) values (p_clinic, v_t, v_b, coalesce(p_active, true)) returning id into v_id;
  else
    update public.ag_quick_templates set title = v_t, body = v_b, active = coalesce(p_active, true), updated_at = now() where id = p_id and clinic_id = p_clinic returning id into v_id;
    if v_id is null then raise exception 'TEMPLATE_NOT_FOUND' using errcode = 'P0002'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.ag_quick_send(p_appointment uuid, p_template uuid, p_channels text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.appointments; t public.ag_quick_templates; rc jsonb; v_vars jsonb; v_app boolean; v_mail boolean;
begin
  select * into a from public.appointments where id = p_appointment;
  if a.id is null or not private.ag_can_touch(a.clinic_id, a.patient_id, a.professional_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_channels is null or cardinality(p_channels) = 0 or exists (select 1 from unnest(p_channels) x where x is null or x not in ('app','email')) then raise exception 'INVALID_CHANNELS' using errcode = '22023'; end if;
  select * into t from public.ag_quick_templates where id = p_template and clinic_id = a.clinic_id and active;
  if t.id is null then raise exception 'TEMPLATE_NOT_FOUND' using errcode = 'P0002'; end if;
  rc := private.ag_msg_recipient(a);
  if not coalesce((rc ->> 'known')::boolean, false) then raise exception 'NO_RECIPIENT' using errcode = '22023'; end if;
  v_vars := private.ag_msg_vars(a, rc ->> 'name');
  v_app := 'app' = any (p_channels); v_mail := 'email' = any (p_channels);
  return private.ag_msg_deliver(a, 'rapida', t.title, private.ag_msg_render(t.body, v_vars), v_app, v_mail, private.current_profile_id(), '/consultas?consulta=' || a.id::text, rc);
end $$;

-- ───────────────────────── 8) Função de e-mail: envio dos e-mails automáticos pendentes (SÓ service_role)
create or replace function public.comm_auto_pending(p_limit int default 20) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  return coalesce((select jsonb_agg(z.j) from (
    select jsonb_build_object('id', l.id, 'to', l.to_email, 'subject', l.subject, 'body', l.body, 'clinic_name', c.name, 'email_enabled', coalesce(s.email_enabled, false),
             'from_name', s.from_name, 'from_address', s.from_address, 'reply_to', s.reply_to) as j
      from public.communication_log l join public.clinics c on c.id = l.clinic_id left join public.clinic_comm_settings s on s.clinic_id = l.clinic_id
     where l.channel = 'email' and l.status = 'pending' and l.source in ('auto','reminder','quick') and l.to_email is not null
     order by l.created_at, l.id limit least(greatest(coalesce(p_limit, 20), 1), 100)) z), '[]'::jsonb);
end $$;

-- ───────────────────────── 9) Permissões de execução
revoke all on function
  private.ag_msg_default(text), private.ag_msg_cfg(uuid, text), private.ag_msg_vars_allowed(), private.ag_msg_check_text(text), private.ag_msg_render(text, jsonb),
  private.ag_msg_vars(public.appointments, text), private.ag_msg_recipient(public.appointments), private.ag_msg_deliver(public.appointments, text, text, text, boolean, boolean, uuid, text, jsonb),
  private.ag_msg_sync(public.appointments, boolean), private.ag_sync_reminder(public.appointments), private.ag_msg_enqueue(public.appointments, text),
  private.tg_appointments_zz_msg(), private.tg_ag_public_requests_msg(), private.ag_dispatch(uuid, uuid), private.ag_quick_seed(uuid)
  from public, anon, authenticated;
revoke all on function public.ag_msg_get(uuid), public.ag_msg_save(uuid, jsonb), public.ag_msg_history(uuid), public.ag_quick_list(uuid),
  public.ag_quick_save(uuid, uuid, text, text, boolean), public.ag_quick_send(uuid, uuid, text[]), public.comm_auto_pending(int) from public, anon, authenticated;
grant execute on function public.ag_msg_get(uuid), public.ag_msg_save(uuid, jsonb), public.ag_msg_history(uuid), public.ag_quick_list(uuid),
  public.ag_quick_save(uuid, uuid, text, text, boolean), public.ag_quick_send(uuid, uuid, text[]) to authenticated;
grant execute on function public.comm_auto_pending(int) to service_role;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261210200000', '20261210200000_c2570_e5_mensagens_automaticas.sql',
  'Quadro #2570 E5: mensagens automaticas da consulta (confirmacao, pedido de confirmacao, lembrete, remarcacao, cancelamento) e mensagens rapidas. Evolui ag_reminders (kind, ref_starts_at, chave consulta+tipo+horario), '
  'notifications.link, communication_log (source auto/quick, msg_kind, paciente opcional). Tudo desligado por padrao; app + e-mail (simulado ate haver Resend); consulta sem paciente so e-mail; '
  'config por clinica so admin/gestor; historico por consulta; gatilho em appointments e rotina c2055-ag-reminders existente.',
  'C2570-E5')
on conflict (version) do nothing;
