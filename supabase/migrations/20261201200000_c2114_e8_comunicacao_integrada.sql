-- =====================================================================================
-- Quadro #2114 · Entrega 8 — Comunicação integrada: lembretes pelo app e por e-mail, numa caixa só.  NÃO APLICADA: arquivo para revisão/aplicação posterior.
--
-- REAPROVEITADO (nada duplicado): chat_channels/chat_messages (Mensagens do app, intocadas), notifications (o "app" do lembrete é uma notificação do paciente,
-- como o treino/documento enviados), patient_reminders (A2) e care_milestones (E7) intocadas (o marco/lembrete só entra como referência `ref_id`),
-- helpers private.secretary_clinical / secretary_can_see_patient (E6), private.can_access_patient_internal.
--
-- NOVO (RLS por clínica; escrita só por RPC SECURITY DEFINER, search_path = ''):
--   patients.accepts_email           — "aceita e-mail" (opt-out). Padrão SIM; só vale se o paciente tem e-mail (profiles.email).
--   clinic_comm_settings             — por clínica: envio ligado?, nome e endereço do remetente, responder para, modelo do lembrete. SEM segredo (a chave do Resend é secret da Edge Function).
--   communication_log                — um envio por canal (app | email), com status pending/sent/simulated/failed e o conteúdo enviado. Recepção só lê o que é administrativo.
--   RPCs: comm_settings_get/save, comm_send (app na hora; e-mail vira 'pending'), comm_email_claim (função de e-mail, JWT do usuário),
--         comm_email_finish (SÓ service_role), comm_timeline (caixa única do paciente), patient_comm_contact, set_patient_accepts_email.
--
-- Regras:
--   • E-mail só sai se o paciente tem e-mail E aceita e-mail; senão a RPC devolve 'blocked' (no_email | opt_out) e NADA é gravado para esse canal.
--   • App só se o paciente tem conta no app (patients.profile_id); senão 'blocked' (no_app).
--   • Recepção (sem acesso clínico) manda lembrete ADMINISTRATIVO: o servidor ignora o texto enviado e usa o modelo da clínica ({nome},{data},{clinica}).
--   • E-mail simulado: a Edge Function grava status 'simulated' com o conteúdo, sem chamar a rede (sem RESEND_API_KEY, sem remetente ou envio desligado na clínica).
--
-- Reversão (somente objetos novos):
--   drop function public.comm_settings_get(uuid), public.comm_settings_save(uuid,boolean,text,text,text,text), public.comm_send(uuid,text[],text,text,text,uuid,date),
--     public.comm_email_claim(uuid), public.comm_email_finish(uuid,text,text,text), public.comm_timeline(uuid,int), public.patient_comm_contact(uuid),
--     public.set_patient_accepts_email(uuid,boolean), private.comm_render(text,text,date,text), private.comm_default_template();
--   drop table public.communication_log, public.clinic_comm_settings;  alter table public.patients drop column accepts_email;
-- =====================================================================================

-- ───────────────────────── 1) Cadastro: aceita e-mail (padrão sim)
alter table public.patients add column if not exists accepts_email boolean not null default true;

-- ───────────────────────── 2) Tabelas
create table if not exists public.clinic_comm_settings (
  clinic_id uuid primary key references public.clinics(id) on delete cascade,
  email_enabled boolean not null default false,
  from_name text check (from_name is null or char_length(btrim(from_name)) between 1 and 80),
  from_address text check (from_address is null or (char_length(from_address) <= 160 and from_address ~ '^[^@[:space:]<>,;]+@[^@[:space:]<>,;]+\.[^@[:space:]<>,;]+$')),
  reply_to text check (reply_to is null or (char_length(reply_to) <= 160 and reply_to ~ '^[^@[:space:]<>,;]+@[^@[:space:]<>,;]+\.[^@[:space:]<>,;]+$')),
  reminder_template text check (reminder_template is null or char_length(btrim(reminder_template)) between 1 and 500),
  updated_by_profile_id uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.communication_log (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  channel text not null check (channel in ('app','email')),
  source text not null check (source in ('manual','care','secretary','reminder')),
  ref_id uuid,
  subject text not null check (char_length(btrim(subject)) between 1 and 160),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  to_email text,
  status text not null check (status in ('pending','sent','simulated','failed')),
  error text check (error is null or char_length(error) <= 300),
  provider_id text,
  administrative boolean not null default false,
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz
);
create index if not exists communication_log_patient_idx on public.communication_log (patient_id, created_at desc);
create index if not exists communication_log_clinic_idx on public.communication_log (clinic_id, created_at desc);

-- ───────────────────────── 3) RLS (leitura direta só com acesso clínico; recepção lê pela RPC; escrita só pelas RPCs)
alter table public.clinic_comm_settings enable row level security;
alter table public.communication_log enable row level security;
revoke all on public.clinic_comm_settings, public.communication_log from anon, authenticated;
grant select on public.clinic_comm_settings, public.communication_log to authenticated;

drop policy if exists clinic_comm_settings_select on public.clinic_comm_settings;
create policy clinic_comm_settings_select on public.clinic_comm_settings for select to authenticated using ( private.is_clinic_admin(clinic_id) );
drop policy if exists communication_log_select on public.communication_log;
create policy communication_log_select on public.communication_log for select to authenticated using ( private.can_access_patient_internal(patient_id) );

-- ───────────────────────── 4) Helpers
create or replace function private.comm_default_template()
returns text language sql immutable set search_path = '' as $$
  select 'Olá, {nome}! Passando para lembrar do seu compromisso com a {clinica}, em {data}. Qualquer dúvida, fale com a gente pelo app.'
$$;

create or replace function private.comm_render(p_template text, p_name text, p_date date, p_clinic text)
returns text language sql immutable set search_path = '' as $$
  select replace(replace(replace(coalesce(nullif(btrim(p_template), ''), private.comm_default_template()),
           '{nome}', coalesce(nullif(split_part(btrim(coalesce(p_name, '')), ' ', 1), ''), 'paciente')),
           '{data}', coalesce(to_char(p_date, 'DD/MM/YYYY'), 'breve')),
           '{clinica}', coalesce(nullif(btrim(p_clinic), ''), 'clínica'))
$$;
revoke all on function private.comm_default_template(), private.comm_render(text, text, date, text) from public, anon;
grant execute on function private.comm_default_template(), private.comm_render(text, text, date, text) to authenticated;

-- ───────────────────────── 5) Configuração da clínica
create or replace function public.comm_settings_get(p_clinic uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.clinic_comm_settings; v_name text;
begin
  if private.current_profile_id() is null then raise exception 'comm_settings_get: not authenticated' using errcode = '42501'; end if;
  if not private.is_clinic_staff(p_clinic) then raise exception 'forbidden: clinic member required' using errcode = '42501'; end if;
  select c.name into v_name from public.clinics c where c.id = p_clinic;
  select * into s from public.clinic_comm_settings where clinic_id = p_clinic;
  return jsonb_build_object('clinic_name', v_name, 'email_enabled', coalesce(s.email_enabled, false), 'from_name', s.from_name,
    'from_address', s.from_address, 'reply_to', s.reply_to, 'template', coalesce(s.reminder_template, private.comm_default_template()),
    'custom_template', s.reminder_template is not null, 'clinical', private.secretary_clinical(p_clinic));
end $$;

create or replace function public.comm_settings_save(p_clinic uuid, p_enabled boolean, p_from_name text, p_from_address text, p_reply_to text, p_template text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_tpl text := nullif(btrim(coalesce(p_template, '')), '');
begin
  if private.current_profile_id() is null then raise exception 'comm_settings_save: not authenticated' using errcode = '42501'; end if;
  if not private.is_clinic_admin(p_clinic) then raise exception 'forbidden: clinic admin required' using errcode = '42501'; end if;
  if v_tpl is not null and char_length(v_tpl) > 500 then raise exception 'comm_settings_save: template too long' using errcode = '22023'; end if;
  begin
    insert into public.clinic_comm_settings (clinic_id, email_enabled, from_name, from_address, reply_to, reminder_template, updated_by_profile_id, updated_at)
    values (p_clinic, coalesce(p_enabled, false), nullif(btrim(coalesce(p_from_name, '')), ''), nullif(lower(btrim(coalesce(p_from_address, ''))), ''),
            nullif(lower(btrim(coalesce(p_reply_to, ''))), ''), v_tpl, private.current_profile_id(), now())
    on conflict (clinic_id) do update set email_enabled = excluded.email_enabled, from_name = excluded.from_name, from_address = excluded.from_address,
      reply_to = excluded.reply_to, reminder_template = excluded.reminder_template, updated_by_profile_id = excluded.updated_by_profile_id, updated_at = now();
  exception when check_violation then raise exception 'comm_settings_save: invalid value' using errcode = '22023';
  end;
end $$;

-- ───────────────────────── 6) Contato do paciente (e-mail / aceita e-mail / app)
create or replace function public.patient_comm_contact(p_patient uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if private.current_profile_id() is null then raise exception 'patient_comm_contact: not authenticated' using errcode = '42501'; end if;
  if not private.secretary_can_see_patient(p_patient) then raise exception 'forbidden: no access to patient' using errcode = '42501'; end if;
  select jsonb_build_object('email', nullif(btrim(coalesce(pr.email, '')), ''), 'accepts_email', pt.accepts_email, 'has_app', pt.profile_id is not null,
           'can_email', nullif(btrim(coalesce(pr.email, '')), '') is not null and pt.accepts_email)
    into v from public.patients pt left join public.profiles pr on pr.id = pt.profile_id where pt.id = p_patient;
  return v;
end $$;

create or replace function public.set_patient_accepts_email(p_patient uuid, p_value boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.current_profile_id() is null then raise exception 'set_patient_accepts_email: not authenticated' using errcode = '42501'; end if;
  if p_value is null then raise exception 'set_patient_accepts_email: value required' using errcode = '22023'; end if;
  if not private.secretary_can_see_patient(p_patient) then raise exception 'forbidden: no access to patient' using errcode = '42501'; end if;
  update public.patients set accepts_email = p_value where id = p_patient;
end $$;

-- ───────────────────────── 7) Enviar lembrete/mensagem: app na hora; e-mail vira 'pending' (a Edge Function envia ou simula)
create or replace function public.comm_send(p_patient uuid, p_channels text[], p_body text, p_subject text, p_source text, p_ref uuid default null, p_date date default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_clinic uuid; v_pat_profile uuid; v_name text; v_email text; v_accepts boolean; v_clinic_name text; v_tpl text; v_me uuid := private.current_profile_id();
  v_clinical boolean; v_body text; v_subject text; v_app jsonb := null; v_email_r jsonb := null; v_id uuid;
  v_want_app boolean; v_want_email boolean;
begin
  if v_me is null then raise exception 'comm_send: not authenticated' using errcode = '42501'; end if;
  if not private.secretary_can_see_patient(p_patient) then raise exception 'forbidden: no access to patient' using errcode = '42501'; end if;
  if p_source is null or p_source not in ('manual','care','secretary','reminder') then raise exception 'comm_send: invalid source' using errcode = '22023'; end if;
  if p_channels is null or cardinality(p_channels) = 0 or exists (select 1 from unnest(p_channels) c where c is null or c not in ('app','email')) then
    raise exception 'comm_send: invalid channels' using errcode = '22023';
  end if;
  v_want_app := 'app' = any(p_channels); v_want_email := 'email' = any(p_channels);

  select pt.clinic_id, pt.profile_id, pr.full_name, nullif(btrim(coalesce(pr.email, '')), ''), pt.accepts_email, c.name, s.reminder_template
    into v_clinic, v_pat_profile, v_name, v_email, v_accepts, v_clinic_name, v_tpl
    from public.patients pt left join public.profiles pr on pr.id = pt.profile_id join public.clinics c on c.id = pt.clinic_id
    left join public.clinic_comm_settings s on s.clinic_id = pt.clinic_id
   where pt.id = p_patient;
  v_clinical := private.secretary_clinical(v_clinic);

  -- Recepção: texto administrativo vem do modelo da clínica, nunca do que o navegador mandou.
  if v_clinical then
    v_body := nullif(btrim(coalesce(p_body, '')), '');
    v_subject := coalesce(nullif(btrim(coalesce(p_subject, '')), ''), 'Lembrete da ' || coalesce(v_clinic_name, 'clínica'));
  else
    v_body := private.comm_render(v_tpl, v_name, p_date, v_clinic_name);
    v_subject := 'Lembrete da ' || coalesce(v_clinic_name, 'clínica');
  end if;
  if v_body is null then raise exception 'comm_send: body required' using errcode = '22023'; end if;
  if char_length(v_body) > 2000 or char_length(v_subject) > 160 then raise exception 'comm_send: text too long' using errcode = '22023'; end if;

  if v_want_app then
    if v_pat_profile is null then
      v_app := jsonb_build_object('status', 'blocked', 'reason', 'no_app');
    else
      insert into public.notifications (patient_id, type, title, body) values (p_patient, 'reminder', left(v_subject, 120), left(v_body, 1000));
      insert into public.communication_log (clinic_id, patient_id, channel, source, ref_id, subject, body, status, administrative, created_by_profile_id, finished_at)
      values (v_clinic, p_patient, 'app', p_source, p_ref, v_subject, v_body, 'sent', not v_clinical, v_me, now()) returning id into v_id;
      v_app := jsonb_build_object('status', 'sent', 'log_id', v_id);
    end if;
  end if;

  if v_want_email then
    if v_email is null then
      v_email_r := jsonb_build_object('status', 'blocked', 'reason', 'no_email');
    elsif not v_accepts then
      v_email_r := jsonb_build_object('status', 'blocked', 'reason', 'opt_out');
    else
      insert into public.communication_log (clinic_id, patient_id, channel, source, ref_id, subject, body, to_email, status, administrative, created_by_profile_id)
      values (v_clinic, p_patient, 'email', p_source, p_ref, v_subject, v_body, lower(v_email), 'pending', not v_clinical, v_me) returning id into v_id;
      v_email_r := jsonb_build_object('status', 'pending', 'log_id', v_id);
    end if;
  end if;
  return jsonb_build_object('app', v_app, 'email', v_email_r);
end $$;

-- ───────────────────────── 8) Edge Function de e-mail
-- claim: roda com o JWT de quem mandou (só o autor, só 'pending'/'failed'); devolve o que a função precisa para enviar ou simular.
create or replace function public.comm_email_claim(p_log uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.communication_log; s public.clinic_comm_settings; v_name text;
begin
  if private.current_profile_id() is null then raise exception 'comm_email_claim: not authenticated' using errcode = '42501'; end if;
  select * into l from public.communication_log where id = p_log and channel = 'email';
  if l.id is null then raise exception 'comm_email_claim: not found' using errcode = 'P0002'; end if;
  if not private.secretary_can_see_patient(l.patient_id) or l.created_by_profile_id is distinct from private.current_profile_id() then
    raise exception 'forbidden: only the sender can send this e-mail' using errcode = '42501';
  end if;
  if l.status not in ('pending','failed') then raise exception 'comm_email_claim: already finished' using errcode = '55000'; end if;
  -- opt-out ou e-mail removido depois do pedido: não sai.
  if not exists (select 1 from public.patients pt join public.profiles pr on pr.id = pt.profile_id
                  where pt.id = l.patient_id and pt.accepts_email and lower(btrim(coalesce(pr.email, ''))) = lower(l.to_email)) then
    raise exception 'comm_email_claim: patient no longer accepts e-mail' using errcode = '22023';
  end if;
  select * into s from public.clinic_comm_settings where clinic_id = l.clinic_id;
  select name into v_name from public.clinics where id = l.clinic_id;
  return jsonb_build_object('id', l.id, 'to', l.to_email, 'subject', l.subject, 'body', l.body, 'clinic_name', v_name,
    'email_enabled', coalesce(s.email_enabled, false), 'from_name', s.from_name, 'from_address', s.from_address, 'reply_to', s.reply_to);
end $$;

-- finish: SÓ service_role (a função de e-mail). Não sobrescreve um envio já concluído.
create or replace function public.comm_email_finish(p_log uuid, p_status text, p_provider_id text, p_error text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if p_status not in ('sent','simulated','failed') then raise exception 'comm_email_finish: invalid status' using errcode = '22023'; end if;
  update public.communication_log set status = p_status, provider_id = left(p_provider_id, 120), error = case when p_status = 'failed' then left(coalesce(p_error, 'falha'), 300) else null end,
         finished_at = now()
   where id = p_log and channel = 'email' and status in ('pending','failed');
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- ───────────────────────── 9) Caixa única do paciente (app + lembretes + e-mails)
create or replace function public.comm_timeline(p_patient uuid, p_limit int default 100)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_lim int := least(greatest(coalesce(p_limit, 100), 1), 300); v_items jsonb; v_chat boolean;
begin
  if private.current_profile_id() is null then raise exception 'comm_timeline: not authenticated' using errcode = '42501'; end if;
  if not private.secretary_can_see_patient(p_patient) then raise exception 'forbidden: no access to patient' using errcode = '42501'; end if;
  v_chat := private.can_access_patient_internal(p_patient);
  select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) into v_items from (
    select u.at, u.j from (
      -- lembretes (app/e-mail). Recepção vê o conteúdo só do que é administrativo.
      select l.created_at as at, jsonb_build_object('id', l.id, 'at', l.created_at, 'kind', 'reminder', 'channel', l.channel, 'direction', 'out', 'status', l.status,
               'subject', l.subject, 'body', case when v_chat or l.administrative then l.body else null end, 'error', l.error, 'to_email', case when v_chat then l.to_email else null end,
               'by', (select p.full_name from public.profiles p where p.id = l.created_by_profile_id), 'source', l.source) as j
        from public.communication_log l where l.patient_id = p_patient
      union all
      -- mensagens do app (chat): só quem tem acesso clínico ao paciente
      select m.created_at, jsonb_build_object('id', m.id, 'at', m.created_at, 'kind', 'message', 'channel', 'app', 'direction', case when m.sender_role::text = 'patient' then 'in' else 'out' end,
               'status', case when m.sender_role::text = 'patient' then 'received' else 'sent' end, 'subject', null, 'body', m.body, 'error', null, 'to_email', null,
               'by', (select p.full_name from public.profiles p where p.id = m.sender_profile_id), 'source', 'chat')
        from public.chat_messages m join public.chat_channels ch on ch.id = m.channel_id
       where v_chat and ch.patient_id = p_patient
    ) u order by u.at desc limit v_lim
  ) x;
  return v_items;
end $$;

-- ───────────────────────── 10) Permissões
revoke all on function public.comm_settings_get(uuid), public.comm_settings_save(uuid, boolean, text, text, text, text), public.comm_send(uuid, text[], text, text, text, uuid, date),
  public.comm_email_claim(uuid), public.comm_timeline(uuid, int), public.patient_comm_contact(uuid), public.set_patient_accepts_email(uuid, boolean) from public, anon;
grant execute on function public.comm_settings_get(uuid), public.comm_settings_save(uuid, boolean, text, text, text, text), public.comm_send(uuid, text[], text, text, text, uuid, date),
  public.comm_email_claim(uuid), public.comm_timeline(uuid, int), public.patient_comm_contact(uuid), public.set_patient_accepts_email(uuid, boolean) to authenticated;
revoke all on function public.comm_email_finish(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.comm_email_finish(uuid, text, text, text) to service_role;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261201200000', '20261201200000_c2114_e8_comunicacao_integrada.sql',
  'Quadro #2114 E8: patients.accepts_email (padrao sim), clinic_comm_settings (remetente/modelo por clinica, sem segredo), communication_log (app/e-mail: pending/sent/simulated/failed), '
  'comm_send (app na hora, e-mail pendente; bloqueia sem e-mail/opt-out; recepcao so com modelo administrativo), comm_email_claim/comm_email_finish (Edge Function), comm_timeline (caixa unica). '
  'RLS por clinica; RPCs SECURITY DEFINER search_path vazio com checagem de membro.',
  'C2114-E8')
on conflict (version) do nothing;
