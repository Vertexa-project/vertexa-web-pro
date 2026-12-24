-- Quadro #3428 · Entrega 9 · C20: régua automática, gatilhos, consentimento e limite central. NÃO APLICADA. Depois de 20261224200000.
-- Tudo nasce desligado (clinic_features 'followup_rules'). Aplicar não envia, não enfileira e não agenda mensagem a ninguém: a rotina
-- só olha clínica que ligou a régua, e só passos com data a partir do dia em que ligou (nunca o histórico).
-- Envio automático da régua: só com consentimento registrado, das 8h às 20h de Brasília, no máximo 2 por 7 dias corridos por paciente.
-- O limite conta régua, reengajamento, campanhas, medicação, cobrança e avaliação da agenda e as mensagens manuais da ficha.
-- Confirmação, lembrete, remarcação e cancelamento de consulta marcada (e a pré-consulta) não contam nem são barrados.
-- Com a régua desligada os outros remetentes seguem como antes; só a saída pedida pelo paciente vale sempre.
-- Canais: app (paciente com conta); e-mail (clínica ligou e paciente aceita); WhatsApp pronto e desligado (sem modelo aprovado);
-- SMS não disponível. A rotina de medicação passa de 6h30 para 8h10 (janela de envio).
-- Reversão: cron.unschedule('c3428-followup'); reagendar c2055-med-reminders-daily '30 9 * * *'; drop triggers trg_auto_msg_* e
--   trg_followup_features; recriar private.ag_dispatch (20261224130000), private.med_dispatch (20261224151000), private.followup_next,
--   followup_unanswered, followup_consent e public.my_data_export (20261224200000); drop das funções followup_*, auto_msg_*; drop table
--   followup_settings, followup_steps, patient_comm_consents, patient_comm_tokens, followup_sends, followup_alerts, patient_auto_messages;
--   alter table patient_followup_state drop column draft_step, drop column draft_subject, drop column draft_body;
--   alter table exam_order_items drop column analyzed_at; delete from public.schema_migration_log where version = '20261224210000';

alter table public.patient_followup_state
  add column if not exists draft_step text,
  add column if not exists draft_subject text check (draft_subject is null or char_length(draft_subject) <= 120),
  add column if not exists draft_body text check (draft_body is null or char_length(draft_body) <= 500);
alter table public.exam_order_items add column if not exists analyzed_at timestamptz;

create table if not exists public.followup_settings (
  clinic_id uuid primary key references public.clinics(id) on delete cascade,
  activated_at timestamptz not null default now()
);
create table if not exists public.followup_steps (
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  step_key text not null,
  enabled boolean not null default true,
  days int not null check (days between 0 and 365),
  subject text not null check (char_length(btrim(subject)) between 1 and 120),
  body text not null check (char_length(btrim(body)) between 1 and 500),
  updated_by_profile_id uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (clinic_id, step_key)
);
create table if not exists public.patient_comm_consents (
  id bigint generated always as identity primary key,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  granted boolean not null,
  source text not null check (source in ('equipe', 'app', 'link')),
  text_version text not null default 'v1',
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists patient_comm_consents_idx on public.patient_comm_consents (patient_id, id desc);
create index if not exists patient_comm_consents_clinic_idx on public.patient_comm_consents (clinic_id, patient_id, id desc);
create table if not exists public.patient_comm_tokens (
  patient_id uuid primary key references public.patients(id) on delete cascade,
  token text not null unique default (replace(gen_random_uuid()::text, '-', ''))
);
create table if not exists public.followup_sends (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  step_key text not null,
  cycle_on date not null,
  channel text not null check (channel in ('app', 'email')),
  subject text not null,
  body text not null,
  sent_at timestamptz not null default now(),
  answer text check (answer is null or answer in ('bem', 'mais_ou_menos', 'com_dificuldade')),
  answered_at timestamptz,
  unique (patient_id, step_key, cycle_on)
);
create index if not exists followup_sends_clinic_idx on public.followup_sends (clinic_id, step_key, patient_id);
create table if not exists public.followup_alerts (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  kind text not null check (kind in ('dificuldade', 'exame_nao_chegou', 'sem_resposta', 'dose', 'vri')),
  cycle_on date not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by_profile_id uuid references public.profiles(id) on delete set null,
  unique (patient_id, kind, cycle_on)
);
create index if not exists followup_alerts_open_idx on public.followup_alerts (clinic_id, created_at desc) where resolved_at is null;
create table if not exists public.patient_auto_messages (
  id bigint generated always as identity primary key,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  source text not null,
  sent_at timestamptz not null default now()
);
create index if not exists patient_auto_messages_idx on public.patient_auto_messages (patient_id, sent_at desc);

do $$ declare t text; begin
  foreach t in array array['followup_settings','followup_steps','patient_comm_consents','patient_comm_tokens','followup_sends','followup_alerts','patient_auto_messages'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- ligar a régua marca o dia: nada anterior a ele é enviado
create or replace function private.tg_followup_features() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.feature_key = 'followup_rules' and new.enabled and (tg_op = 'INSERT' or not old.enabled) then
    insert into public.followup_settings (clinic_id, activated_at) values (new.clinic_id, now())
    on conflict (clinic_id) do update set activated_at = now();
  end if;
  return new;
end $$;
drop trigger if exists trg_followup_features on public.clinic_features;
create trigger trg_followup_features after insert or update on public.clinic_features for each row execute function private.tg_followup_features();

create or replace function private.followup_now() returns timestamptz language sql stable set search_path = '' as $$ select now() $$;

-- ───────────────────────── Modelos
-- anchor: visit (última consulta) | exam (pedido de exame) | return (data de retorno; r_7 = dias antes) | workout | dose
create or replace function private.followup_defaults()
returns table (step_key text, label text, anchor text, days int, audience text, prio int, subject text, body text)
language sql immutable set search_path = '' as $$
  values
    ('d1', 'Resumo e plano depois da consulta', 'visit', 1, 'patient', 70, 'Sua consulta', 'Olá, {nome}! O resumo e o plano da sua consulta na {clinica} ficam no app: {link}'),
    ('d7', 'Lembrete dos exames pedidos', 'exam', 7, 'patient', 60, 'Seus exames', 'Olá, {nome}! Passando para lembrar dos exames pedidos em {data} na {clinica}. Veja aqui: {link}'),
    ('d15', 'Como está indo', 'visit', 15, 'patient', 65, 'Como está indo?', 'Olá, {nome}! Como está indo o seu plano? Responda com um toque: {link}'),
    ('d30', 'Exame não entregue', 'exam', 30, 'patient', 40, 'Precisa de ajuda com os exames?', 'Olá, {nome}! Ainda não recebemos seus exames. Precisa de ajuda? Envie por aqui: {link}'),
    ('d45', 'Aviso à equipe: exame não chegou', 'exam', 45, 'staff', 35, 'Exame não chegou', 'Aviso para a equipe.'),
    ('r_7', 'Retorno chegando (dias antes)', 'return', 7, 'patient', 30, 'Seu retorno está chegando', 'Olá, {nome}! Seu retorno na {clinica} está previsto para {data}. Escolha o horário: {link}'),
    ('r0', 'Dia do retorno', 'return', 0, 'patient', 10, 'Dia do seu retorno', 'Olá, {nome}! Hoje é a data prevista do seu retorno na {clinica}. Agende aqui: {link}'),
    ('r15', 'Convite para remarcar', 'return', 15, 'patient', 20, 'Vamos remarcar?', 'Olá, {nome}! Seu retorno na {clinica} ainda não foi marcado. Que tal escolher um horário? {link}'),
    ('r30', 'Última tentativa', 'return', 30, 'patient', 15, 'Quando quiser voltar', 'Olá, {nome}! Quando quiser voltar à {clinica}, é só agendar: {link}'),
    ('r180', 'Reativação (dias sem consulta)', 'visit', 180, 'patient', 80, 'Faz um tempo', 'Olá, {nome}! Faz um tempo que você não vem à {clinica}. Vamos marcar um horário? {link}'),
    ('t_treino', 'Sem registro de treino', 'workout', 10, 'patient', 90, 'Vamos retomar?', 'Olá, {nome}! Faz alguns dias sem registro de treino. Que tal retomar? {link}'),
    ('t_dose', 'Marcação de ontem em aberto', 'dose', 1, 'patient', 50, 'Uma marcação ficou em aberto', 'Olá, {nome}! Ficou uma marcação de ontem em aberto no app. Marque aqui: {link}')
$$;

create or replace function private.followup_step_cfg(p_clinic uuid)
returns table (step_key text, label text, anchor text, days int, audience text, prio int, subject text, body text, enabled boolean)
language sql stable security definer set search_path = '' as $$
  select d.step_key, d.label, d.anchor, coalesce(s.days, d.days), d.audience, d.prio, coalesce(s.subject, d.subject), coalesce(s.body, d.body), coalesce(s.enabled, true)
    from private.followup_defaults() d left join public.followup_steps s on s.clinic_id = p_clinic and s.step_key = d.step_key
$$;

-- só as variáveis {nome}, {data}, {clinica} e {link}; sem endereço escrito à mão e sem termo clínico
create or replace function private.followup_check_text(p_text text) returns void language plpgsql immutable set search_path = '' as $$
declare m text[];
begin
  for m in select regexp_matches(coalesce(p_text, ''), '\{([^{}]*)\}', 'g') loop
    if not (m[1] = any (array['nome', 'data', 'clinica', 'link'])) then raise exception 'INVALID_VARIABLE' using errcode = '22023', detail = m[1]; end if;
  end loop;
  if p_text ~* '(https?:|www\.)' then raise exception 'LINK_NOT_ALLOWED' using errcode = '22023'; end if;
  if p_text ~* '\m(cid|diagn[oó]stic[a-zçãõáéíóú]*|hip[oó]tese|resultado|laudo|dose|dosagem|mg|mcg|ml|medicamento|medica[cç][aã]o|rem[eé]dio|inje[cç][a-zãõ]*|hemograma|glicemia|colesterol|hiv|gravidez|horm[oô]nio)\M' then
    raise exception 'CLINICAL_TERM' using errcode = '22023';
  end if;
end $$;

create or replace function private.followup_render(p_text text, p_name text, p_date date, p_clinic text, p_link text) returns text
language sql immutable set search_path = '' as $$
  select replace(replace(replace(replace(coalesce(p_text, ''), '{nome}', coalesce(nullif(split_part(btrim(coalesce(p_name, '')), ' ', 1), ''), 'paciente')),
           '{data}', coalesce(to_char(p_date, 'DD/MM/YYYY'), 'breve')), '{clinica}', coalesce(nullif(btrim(p_clinic), ''), 'clínica')), '{link}', coalesce(p_link, ''))
$$;

create or replace function private.followup_consent_of(p_patient uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select c.granted from public.patient_comm_consents c where c.patient_id = p_patient order by c.id desc limit 1
$$;
create or replace function private.followup_consent(p_clinic uuid)
returns table (patient_id uuid, granted boolean) language sql stable security definer set search_path = '' as $$
  select distinct on (c.patient_id) c.patient_id, c.granted from public.patient_comm_consents c where c.clinic_id = p_clinic order by c.patient_id, c.id desc
$$;

create or replace function private.followup_unanswered(p_clinic uuid)
returns table (patient_id uuid, cycle_on date) language sql stable security definer set search_path = '' as $$
  select f.patient_id, f.cycle_on from public.followup_sends f where f.clinic_id = p_clinic and f.step_key = 'r30' and f.answered_at is null
$$;

-- ───────────────────────── Passos ainda não enviados cuja condição vale hoje (inclui os futuros, para "próximo passo")
create or replace function private.followup_plan(p_clinic uuid, p_today date, p_patient uuid default null)
returns table (patient_id uuid, step_key text, audience text, prio int, cycle_on date, data_on date, due_on date)
language sql stable security definer set search_path = '' as $$
  with on_ as (
    select private.brt_date(s.activated_at) as since from public.followup_settings s
     where s.clinic_id = p_clinic and private.clinic_feature_on(p_clinic, 'followup_rules')
  ), cfg as materialized (
    select * from private.followup_step_cfg(p_clinic) where enabled
  ), c as materialized (
    select x.* from on_, private.followup_calc(p_clinic, p_today, p_patient) x
     where not x.closed and x.paused_reason is null and not x.imported_no_login
  ), answered as (
    select f.patient_id, max(private.brt_date(f.answered_at)) as on_day from public.followup_sends f
     where f.clinic_id = p_clinic and f.answered_at is not null group by f.patient_id
  ), workout as (
    select w.patient_id, greatest((select max(l.performed_on) from public.workout_session_logs l where l.patient_id = w.patient_id), private.brt_date(max(w.published_at))) as anchor
      from public.workout_plans w join c on c.patient_id = w.patient_id
     where w.published_at is not null and not coalesce(w.is_draft, false)
     group by w.patient_id
  ), dose as (
    select m.patient_id, max(m.scheduled_on) as anchor from public.med_applications m
     where m.clinic_id = p_clinic and m.status = 'planned' and m.place = 'home' and m.report_status = 'none'
       and m.scheduled_on < p_today and m.scheduled_on >= p_today - 7
     group by m.patient_id
  ), cand as (
    select c.patient_id, k.step_key, k.audience, k.prio,
           case k.anchor when 'visit' then c.last_visit_on when 'exam' then c.exam_ordered_on when 'return' then c.return_on
                         when 'workout' then w.anchor else d.anchor end as cycle_on,
           case k.anchor when 'visit' then c.last_visit_on + k.days
                         when 'exam' then c.exam_ordered_on + k.days
                         when 'return' then case when k.step_key = 'r_7' then c.return_on - k.days else c.return_on + k.days end
                         when 'workout' then w.anchor + k.days else d.anchor + k.days end as due_on
      from c cross join cfg k
      left join workout w on w.patient_id = c.patient_id
      left join dose d on d.patient_id = c.patient_id
     where case k.anchor
             when 'exam' then c.exam_pending > 0
             when 'return' then c.next_appt_at is null
             when 'visit' then k.step_key <> 'r180' or c.next_appt_at is null
             else true end
  )
  select x.patient_id, x.step_key, x.audience, x.prio, x.cycle_on,
         case when x.step_key in ('d7', 'd30', 'd45') or x.step_key like 'r%' and x.step_key <> 'r180' then x.cycle_on end, x.due_on
    from cand x cross join on_
    left join answered a on a.patient_id = x.patient_id
   where x.cycle_on is not null and x.due_on >= greatest(on_.since, p_today - 6)
     -- quem respondeu não recebe mais o acompanhamento daquele ciclo
     and not (x.step_key in ('d7', 'd15', 'd30') and a.on_day is not null and a.on_day >= x.cycle_on)
     and not exists (select 1 from public.followup_sends s where s.patient_id = x.patient_id and s.step_key = x.step_key and s.cycle_on = x.cycle_on)
$$;

create or replace function private.followup_next(p_clinic uuid, p_today date)
returns table (patient_id uuid, step_key text, due_on date) language sql stable security definer set search_path = '' as $$
  select distinct on (p.patient_id) p.patient_id, p.step_key, p.due_on
    from private.followup_plan(p_clinic, p_today) p where p.audience = 'patient'
   order by p.patient_id, greatest(p.due_on, p_today), p.prio
$$;

-- ───────────────────────── Limite central, janela e saída
create or replace function private.auto_msg_count(p_patient uuid) returns int language sql volatile security definer set search_path = '' as $$
  select (select count(*) from public.patient_auto_messages m where m.patient_id = p_patient and m.sent_at > private.followup_now() - interval '7 days')::int
       + (select count(distinct (date_trunc('minute', l.created_at), l.subject)) from public.communication_log l
           where l.patient_id = p_patient and l.source in ('manual', 'care', 'secretary', 'quick') and l.created_by_profile_id is not null
             and l.status <> 'failed' and l.created_at > private.followup_now() - interval '7 days')::int
$$;

-- Trava até o fim da transação: dois remetentes ao mesmo tempo não passam juntos (quem não pega a trava tenta na próxima rodada).
create or replace function private.auto_msg_ok(p_patient uuid) returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare v_clinic uuid; v_hour int;
begin
  if private.followup_consent_of(p_patient) is false then return false; end if;
  select clinic_id into v_clinic from public.patients where id = p_patient;
  if not private.clinic_feature_on(v_clinic, 'followup_rules') then return true; end if;
  v_hour := extract(hour from private.followup_now() at time zone 'America/Sao_Paulo');
  if v_hour < 8 or v_hour >= 20 then return false; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('automsg:' || p_patient::text, 0)) then return false; end if;
  return private.auto_msg_count(p_patient) < 2;
end $$;

create or replace function private.auto_msg_log(p_patient uuid, p_source text) returns void language sql volatile security definer set search_path = '' as $$
  insert into public.patient_auto_messages (clinic_id, patient_id, source, sent_at)
  select clinic_id, id, p_source, private.followup_now() from public.patients where id = p_patient
$$;

create or replace function private.auto_msg_take(p_patient uuid, p_source text) returns boolean language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.auto_msg_ok(p_patient) then return false; end if;
  perform private.auto_msg_log(p_patient, p_source);
  return true;
end $$;

-- campanhas e reengajamento: barrado = a linha não entra no livro e o motor segue como se já tivesse enviado nada
create or replace function private.tg_auto_msg_before() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not private.auto_msg_ok(new.patient_id) then return null; end if;
  return new;
end $$;
create or replace function private.tg_auto_msg_after() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.auto_msg_log(new.patient_id, tg_argv[0]);
  return null;
end $$;
drop trigger if exists trg_auto_msg_before on public.campaign_sends;
create trigger trg_auto_msg_before before insert on public.campaign_sends for each row execute function private.tg_auto_msg_before();
drop trigger if exists trg_auto_msg_after on public.campaign_sends;
create trigger trg_auto_msg_after after insert on public.campaign_sends for each row execute function private.tg_auto_msg_after('campanha');
drop trigger if exists trg_auto_msg_before on public.reengagement_sends;
create trigger trg_auto_msg_before before insert on public.reengagement_sends for each row execute function private.tg_auto_msg_before();
drop trigger if exists trg_auto_msg_after on public.reengagement_sends;
create trigger trg_auto_msg_after after insert on public.reengagement_sends for each row execute function private.tg_auto_msg_after('reengajamento');

-- disparo em massa das campanhas (20261025090000 + limite e saída)
create or replace function private.auto_msg_free(p_patient uuid, p_limited boolean) returns boolean language sql stable security definer set search_path = '' as $$
  select private.followup_consent_of(p_patient) is distinct from false and (not p_limited or private.auto_msg_count(p_patient) < 2)
$$;
revoke all on function private.auto_msg_free(uuid, boolean) from public, anon, authenticated;
create or replace function public.preview_broadcast(p_clinic uuid, p_audience text, p_days integer default null)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from private.broadcast_recipients(p_clinic, p_audience, p_days) x
   where private.auto_msg_free(x.patient_id, private.clinic_feature_on(p_clinic, 'followup_rules'))
$$;
create or replace function public.send_broadcast(p_clinic uuid, p_audience text, p_days integer, p_title text, p_body text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_title text := btrim(coalesce(p_title,'')); v_body text := btrim(coalesce(p_body,'')); v_n integer; v_id uuid; v_me uuid := private.current_profile_id();
begin
  if char_length(v_title) not between 1 and 80 then raise exception 'invalid title' using errcode = '22023'; end if;
  if char_length(v_body) not between 1 and 500 then raise exception 'invalid body' using errcode = '22023'; end if;
  -- C3428 E9: o disparo em massa também conta no limite; quem saiu ou já recebeu 2 na semana fica de fora
  if private.clinic_feature_on(p_clinic, 'followup_rules')
     and extract(hour from private.followup_now() at time zone 'America/Sao_Paulo') not between 8 and 19 then
    raise exception 'OUT_OF_WINDOW' using errcode = '22023';
  end if;
  insert into public.notifications (patient_id, type, title, body)
    select x.patient_id, 'professional', private.campaign_render(v_title, x.full_name), private.campaign_render(v_body, x.full_name)
      from private.broadcast_recipients(p_clinic, p_audience, p_days) x where private.auto_msg_take(x.patient_id, 'disparo');
  get diagnostics v_n = row_count;
  insert into public.campaign_broadcasts (clinic_id, sender_profile_id, audience, inactive_days, title, body, recipients)
    values (p_clinic, v_me, p_audience, case when p_audience like '%inactive' then coalesce(p_days,7) end, v_title, v_body, v_n)
    returning id into v_id;
  return jsonb_build_object('broadcast_id', v_id, 'recipients', v_n);
end $$;

-- agenda (20261224130000 + limite)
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
      -- C3428 E9: cobrança e avaliação contam no limite semanal (barrado fica para a próxima rodada)
      if r.kind in ('cobranca','avaliacao') and a.patient_id is not null and not private.auto_msg_take(a.patient_id, 'agenda') then continue; end if;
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

-- medicação (20261224151000 + limite)
CREATE OR REPLACE FUNCTION private.med_dispatch(p_clinic uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record; v_today date := private.brt_date(now()); v_sent int := 0; v_failed int := 0; v_expired int := 0; v_msg text; v_title text; v_err text; v_clinic_name text;
begin
  for r in
    select m.id as rid, m.clinic_id, m.patient_id, m.attempts, a.scheduled_on, a.id as app_id, i.name as item_name, case when pr.auth_user_id is not null then pt.profile_id end as profile_id, pr.full_name
      from public.med_reminders m
      join public.med_applications a on a.id = m.application_id
      join public.med_items i on i.id = a.item_id
      join public.patients pt on pt.id = m.patient_id
      left join public.profiles pr on pr.id = pt.profile_id
     where m.audience = 'patient' and m.status in ('scheduled','failed') and m.due_on <= v_today and m.attempts < 3
       and (p_clinic is null or m.clinic_id = p_clinic)
       and coalesce((select s.patient_reminder_enabled from public.clinic_med_settings s where s.clinic_id = m.clinic_id), false)
     order by m.due_on, m.id for update of m skip locked
  loop
    if r.scheduled_on < v_today - 3 or not exists (select 1 from public.med_applications x where x.id = r.app_id and x.status = 'planned') then
      update public.med_reminders set status = 'cancelled', cancel_reason = 'Expirado', updated_at = now() where id = r.rid; v_expired := v_expired + 1; continue;
    end if;
    select name into v_clinic_name from public.clinics where id = r.clinic_id;
    v_title := 'Lembrete de aplicação';
    v_msg := format('Olá, %s! A aplicação de %s está prevista para %s. Se já aplicou, avise pelo app em Meus medicamentos.',
      coalesce(nullif(split_part(btrim(coalesce(r.full_name, '')), ' ', 1), ''), 'paciente'), r.item_name,
      case when r.scheduled_on = v_today then 'hoje' else 'o dia ' || to_char(r.scheduled_on, 'DD/MM') end);
    begin
      if r.profile_id is null then raise exception 'Paciente sem conta no app'; end if;
      -- C3428 E9: limite semanal, janela e saída do paciente (barrado tenta no dia seguinte; expira em 3 dias)
      if not private.auto_msg_take(r.patient_id, 'medicacao') then continue; end if;
      insert into public.notifications (patient_id, type, title, body) values (r.patient_id, 'reminder', v_title, left(v_msg, 1000));
      insert into public.communication_log (clinic_id, patient_id, channel, source, ref_id, subject, body, status, administrative, finished_at)
      values (r.clinic_id, r.patient_id, 'app', 'reminder', r.app_id, v_title, v_msg, 'sent', false, now());
      update public.med_reminders set status = 'sent', attempts = attempts + 1, sent_at = now(), last_error = null, updated_at = now() where id = r.rid;
      v_sent := v_sent + 1;
    exception when others then
      get stacked diagnostics v_err = message_text;
      update public.med_reminders set status = 'failed', attempts = attempts + 1, last_error = left(v_err, 300), updated_at = now() where id = r.rid;
      begin
        insert into public.communication_log (clinic_id, patient_id, channel, source, ref_id, subject, body, status, error, administrative, finished_at)
        values (r.clinic_id, r.patient_id, 'app', 'reminder', r.app_id, v_title, v_msg, 'failed', left(v_err, 300), false, now());
      exception when others then null; end;
      v_failed := v_failed + 1;
    end;
  end loop;
  return jsonb_build_object('sent', v_sent, 'failed', v_failed, 'expired', v_expired);
end $function$;

-- ───────────────────────── Entrega
create or replace function private.followup_channel(p_patient uuid) returns text language sql stable security definer set search_path = '' as $$
  select case when pr.auth_user_id is not null then 'app'
              when coalesce(s.email_enabled, false) and pt.accepts_email and nullif(btrim(coalesce(pr.email, '')), '') is not null then 'email' end
    from public.patients pt left join public.profiles pr on pr.id = pt.profile_id
    left join public.clinic_comm_settings s on s.clinic_id = pt.clinic_id
   where pt.id = p_patient
$$;

create or replace function private.followup_token(p_patient uuid) returns text language plpgsql volatile security definer set search_path = '' as $$
declare t text;
begin
  insert into public.patient_comm_tokens (patient_id) values (p_patient) on conflict (patient_id) do nothing;
  select token into t from public.patient_comm_tokens where patient_id = p_patient;
  return t;
end $$;

create or replace function private.followup_link(p_patient uuid, p_step text, p_channel text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v_slug text; v_clinic uuid;
begin
  if p_step = 'd15' and p_channel = 'email' then return 'https://app.vertexa.app.br/avisos/' || private.followup_token(p_patient); end if;
  if p_step in ('r_7', 'r0', 'r15', 'r30', 'r180') then
    select clinic_id into v_clinic from public.patients where id = p_patient;
    select s.public_slug into v_slug from public.ag_settings s where s.clinic_id = v_clinic and s.public_booking_enabled;
    if v_slug is not null then return 'https://app.vertexa.app.br/agendar/' || v_slug; end if;
  end if;
  return 'https://paciente.vertexa.app.br';
end $$;

-- Quem chama já conferiu canal, saída, janela e limite.
create or replace function private.followup_deliver(p_patient uuid, p_channel text, p_subject text, p_body text, p_by uuid, p_administrative boolean)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_clinic uuid; v_email text;
begin
  select pt.clinic_id, lower(btrim(pr.email)) into v_clinic, v_email
    from public.patients pt left join public.profiles pr on pr.id = pt.profile_id where pt.id = p_patient;
  if p_channel = 'app' then
    insert into public.notifications (patient_id, type, title, body) values (p_patient, 'reminder', left(p_subject, 120), left(p_body, 1000));
    insert into public.communication_log (clinic_id, patient_id, channel, source, subject, body, status, administrative, created_by_profile_id, finished_at)
    values (v_clinic, p_patient, 'app', 'auto', left(p_subject, 160), left(p_body, 2000), 'sent', p_administrative, p_by, now());
  else
    insert into public.communication_log (clinic_id, patient_id, channel, source, subject, body, to_email, status, administrative, created_by_profile_id)
    values (v_clinic, p_patient, 'email', 'auto', left(p_subject, 160),
            left(p_body, 1700) || E'\n\nPara parar de receber estas mensagens, com um toque: https://app.vertexa.app.br/avisos/' || private.followup_token(p_patient),
            v_email, 'pending', p_administrative, p_by);
  end if;
end $$;

-- Envia o passo do paciente (rascunho editado vale no lugar do modelo). Devolve o canal ou nulo se nada saiu.
create or replace function private.followup_send_step(p_patient uuid, p_step text, p_cycle date, p_data date, p_subject text, p_body text, p_by uuid)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare v_clinic uuid; v_name text; v_cname text; v_channel text; k record; s public.patient_followup_state; v_link text; v_sub text; v_text text; v_id uuid; v_draft boolean;
begin
  select pt.clinic_id, pr.full_name, cl.name into v_clinic, v_name, v_cname
    from public.patients pt join public.clinics cl on cl.id = pt.clinic_id left join public.profiles pr on pr.id = pt.profile_id where pt.id = p_patient;
  v_channel := private.followup_channel(p_patient);
  if v_channel is null then return null; end if;
  select * into k from private.followup_step_cfg(v_clinic) c where c.step_key = p_step;
  select * into s from public.patient_followup_state where patient_id = p_patient;
  v_draft := s.draft_step = p_step and s.draft_body is not null;
  if not private.auto_msg_ok(p_patient) then return null; end if;
  v_link := private.followup_link(p_patient, p_step, v_channel);
  v_sub := private.followup_render(coalesce(p_subject, case when v_draft then s.draft_subject end, k.subject), v_name, p_data, v_cname, v_link);
  v_text := private.followup_render(coalesce(p_body, case when v_draft then s.draft_body end, k.body), v_name, p_data, v_cname, v_link);
  insert into public.followup_sends (clinic_id, patient_id, step_key, cycle_on, channel, subject, body, sent_at)
  values (v_clinic, p_patient, p_step, p_cycle, v_channel, v_sub, v_text, private.followup_now())
  on conflict (patient_id, step_key, cycle_on) do nothing returning id into v_id;
  if v_id is null then return null; end if;
  perform private.followup_deliver(p_patient, v_channel, v_sub, v_text, p_by, not coalesce(v_draft, false) and p_body is null);
  perform private.auto_msg_log(p_patient, 'regua');
  if v_draft then update public.patient_followup_state set draft_step = null, draft_subject = null, draft_body = null where patient_id = p_patient; end if;
  if p_step = 'r30' then
    insert into public.followup_alerts (clinic_id, patient_id, kind, cycle_on) values (v_clinic, p_patient, 'sem_resposta', p_cycle) on conflict do nothing;
  end if;
  return v_channel;
end $$;

create or replace function private.followup_run(p_clinic uuid default null) returns int language plpgsql security definer set search_path = '' as $$
declare cl record; r record; v_now timestamptz := private.followup_now(); v_today date; v_hour int; v_n int := 0;
begin
  v_today := private.brt_date(v_now); v_hour := extract(hour from v_now at time zone 'America/Sao_Paulo');
  for cl in select s.clinic_id, private.brt_date(s.activated_at) as since from public.followup_settings s
             where (p_clinic is null or s.clinic_id = p_clinic) and private.clinic_feature_on(s.clinic_id, 'followup_rules') and private.clinic_is_operational(s.clinic_id)
             order by s.clinic_id
  loop
    begin
      -- avisos à equipe (não são mensagem ao paciente)
      insert into public.followup_alerts (clinic_id, patient_id, kind, cycle_on)
      select cl.clinic_id, p.patient_id, 'exame_nao_chegou', p.cycle_on from private.followup_plan(cl.clinic_id, v_today) p
       where p.step_key = 'd45' and p.due_on <= v_today
      on conflict do nothing;
      insert into public.followup_alerts (clinic_id, patient_id, kind, cycle_on)
      select cl.clinic_id, x.patient_id, 'dose', max(x.scheduled_on)
        from (select m.patient_id, m.scheduled_on, m.status, m.report_status, row_number() over (partition by m.patient_id order by m.scheduled_on desc) as n
                from public.med_applications m where m.clinic_id = cl.clinic_id and m.place = 'home' and m.status in ('planned', 'done') and m.scheduled_on < v_today) x
       where x.n <= 2
       group by x.patient_id
      having count(*) filter (where x.status = 'planned' and x.report_status = 'none') = 2 and min(x.scheduled_on) >= cl.since
      on conflict do nothing;
      insert into public.followup_alerts (clinic_id, patient_id, kind, cycle_on)
      select cl.clinic_id, pt.id, 'vri', date_trunc('week', v_today::timestamp)::date
        from public.patients pt
        join lateral (select a.score from public.adherence_snapshots a where a.patient_id = pt.id and a.calculated_at >= v_now - interval '3 days'
                       order by a.calculated_at desc limit 1) nw on true
        join lateral (select a.score from public.adherence_snapshots a where a.patient_id = pt.id and a.calculated_at between v_now - interval '17 days' and v_now - interval '12 days'
                       order by a.calculated_at desc limit 1) old on true
       where pt.clinic_id = cl.clinic_id and old.score - nw.score >= 20
      on conflict do nothing;

      continue when v_hour < 8 or v_hour >= 20;
      -- no máximo um passo por paciente por rodada e por dia, o mais importante; só com consentimento
      for r in
        select distinct on (p.patient_id) p.* from private.followup_plan(cl.clinic_id, v_today) p
          join private.followup_consent(cl.clinic_id) c on c.patient_id = p.patient_id and c.granted
         where p.audience = 'patient' and p.due_on <= v_today
           and not exists (select 1 from public.followup_sends s where s.patient_id = p.patient_id and private.brt_date(s.sent_at) = v_today)
         order by p.patient_id, p.prio, p.due_on
      loop
        if private.followup_send_step(r.patient_id, r.step_key, r.cycle_on, r.data_on, null, null, null) is not null then v_n := v_n + 1; end if;
      end loop;
    exception when others then
      raise warning 'regua: clinica % ignorada: %', cl.clinic_id, sqlerrm;
    end;
  end loop;
  return v_n;
end $$;

-- ───────────────────────── Equipe
create or replace function public.followup_config_get(p_clinic uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if private.followup_scope(p_clinic) is distinct from 'all' then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return jsonb_build_object(
    'enabled', private.clinic_feature_on(p_clinic, 'followup_rules'),
    'activated_at', (select s.activated_at from public.followup_settings s where s.clinic_id = p_clinic),
    'can_switch', private.is_clinic_admin(p_clinic),
    'email_enabled', coalesce((select s.email_enabled from public.clinic_comm_settings s where s.clinic_id = p_clinic), false),
    'whatsapp_connected', exists (select 1 from public.wa_connections w where w.clinic_id = p_clinic and w.status = 'connected'),
    'consented', (select count(*) from private.followup_consent(p_clinic) c where c.granted),
    'patients', (select count(*) from public.patients p where p.clinic_id = p_clinic),
    'steps', (select jsonb_agg(jsonb_build_object('key', c.step_key, 'label', c.label, 'days', c.days, 'audience', c.audience, 'subject', c.subject, 'body', c.body, 'enabled', c.enabled)
                               order by array_position(array['d1','d7','d15','d30','d45','r_7','r0','r15','r30','r180','t_treino','t_dose'], c.step_key))
                from private.followup_step_cfg(p_clinic) c));
end $$;

create or replace function public.followup_config_save(p_clinic uuid, p_enabled boolean, p_steps jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare it jsonb; d record; v_days int; v_sub text; v_body text;
begin
  if private.followup_scope(p_clinic) is distinct from 'all' then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_steps is not null then
    if jsonb_typeof(p_steps) <> 'array' then raise exception 'INVALID_STEPS' using errcode = '22023'; end if;
    for it in select * from jsonb_array_elements(p_steps) loop
      select * into d from private.followup_defaults() x where x.step_key = it ->> 'key';
      if not found then raise exception 'INVALID_STEPS' using errcode = '22023'; end if;
      v_days := coalesce((it ->> 'days')::int, d.days);
      v_sub := coalesce(nullif(btrim(it ->> 'subject'), ''), d.subject); v_body := coalesce(nullif(btrim(it ->> 'body'), ''), d.body);
      if v_days not between 0 and 365 then raise exception 'INVALID_DAYS' using errcode = '22023'; end if;
      if char_length(v_sub) > 120 or char_length(v_body) > 500 then raise exception 'TEXT_TOO_LONG' using errcode = '22023'; end if;
      perform private.followup_check_text(v_sub); perform private.followup_check_text(v_body);
      insert into public.followup_steps (clinic_id, step_key, enabled, days, subject, body, updated_by_profile_id, updated_at)
      values (p_clinic, d.step_key, coalesce((it ->> 'enabled')::boolean, true), v_days, v_sub, v_body, private.current_profile_id(), now())
      on conflict (clinic_id, step_key) do update set enabled = excluded.enabled, days = excluded.days, subject = excluded.subject, body = excluded.body,
        updated_by_profile_id = excluded.updated_by_profile_id, updated_at = now();
    end loop;
  end if;
  if p_enabled is not null and p_enabled is distinct from private.clinic_feature_on(p_clinic, 'followup_rules') then
    perform public.clinic_feature_set(p_clinic, 'followup_rules', p_enabled);
  end if;
end $$;

create or replace function private.followup_set_consent(p_patient uuid, p_granted boolean, p_source text, p_by uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_granted is null then raise exception 'INVALID_CONSENT' using errcode = '22023'; end if;
  if private.followup_consent_of(p_patient) is not distinct from p_granted then return; end if;
  insert into public.patient_comm_consents (clinic_id, patient_id, granted, source, created_by_profile_id)
  select clinic_id, id, p_granted, p_source, p_by from public.patients where id = p_patient;
end $$;

-- A equipe registra o consentimento; não desfaz a saída que o próprio paciente pediu.
create or replace function public.followup_consent_register(p_patient uuid, p_granted boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.followup_can_see(p_patient) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_granted and exists (select 1 from (select c.granted, c.source from public.patient_comm_consents c where c.patient_id = p_patient order by c.id desc limit 1) x
                            where not x.granted and x.source in ('app', 'link')) then
    raise exception 'PATIENT_OPTED_OUT' using errcode = '22023';
  end if;
  perform private.followup_set_consent(p_patient, p_granted, 'equipe', private.current_profile_id());
end $$;

create or replace function public.followup_rules_detail(p_patient uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_clinic uuid; v_scope text; v_today date := private.brt_date(private.followup_now()); n record; k record; s public.patient_followup_state;
  v_next jsonb; v_name text; v_cname text; v_link text; v_draft boolean; v_channel text;
begin
  if not private.followup_can_see(p_patient) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select pt.clinic_id, pr.full_name, cl.name into v_clinic, v_name, v_cname
    from public.patients pt join public.clinics cl on cl.id = pt.clinic_id left join public.profiles pr on pr.id = pt.profile_id where pt.id = p_patient;
  v_scope := private.followup_scope(v_clinic);
  v_channel := private.followup_channel(p_patient);
  select * into s from public.patient_followup_state where patient_id = p_patient;
  select * into n from private.followup_plan(v_clinic, v_today, p_patient) p where p.audience = 'patient' order by greatest(p.due_on, v_today), p.prio limit 1;
  select * into k from private.followup_step_cfg(v_clinic) c where c.step_key = coalesce(n.step_key, 'r15');
  v_draft := n.step_key is not null and s.draft_step = n.step_key and s.draft_body is not null;
  v_link := private.followup_link(p_patient, k.step_key, coalesce(v_channel, 'app'));
  v_next := jsonb_build_object('step', n.step_key, 'label', case when n.step_key is not null then k.label end, 'due_on', n.due_on, 'edited', coalesce(v_draft, false),
    'subject', private.followup_render(case when v_draft then s.draft_subject else k.subject end, v_name, n.data_on, v_cname, v_link),
    'body', private.followup_render(case when v_draft then s.draft_body else k.body end, v_name, n.data_on, v_cname, v_link));
  return jsonb_build_object(
    'rules_on', private.clinic_feature_on(v_clinic, 'followup_rules'),
    'consent', private.followup_consent_of(p_patient),
    'opted_out_by_patient', coalesce((select not c.granted and c.source in ('app', 'link') from public.patient_comm_consents c where c.patient_id = p_patient order by c.id desc limit 1), false),
    'week_count', private.auto_msg_count(p_patient), 'channel', coalesce(v_channel, 'sem_canal'), 'next', v_next,
    'replies', case when v_scope = 'reception' then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('at', f.answered_at, 'answer', f.answer) order by f.answered_at desc)
                 from public.followup_sends f where f.patient_id = p_patient and f.answered_at is not null), '[]'::jsonb) end,
    'exams_to_analyze', case when v_scope = 'reception' then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'received_at', i.received_at) order by i.received_at)
                 from public.exam_order_items i join public.exam_orders o on o.id = i.order_id
                where o.patient_id = p_patient and i.status = 'received' and i.analyzed_at is null and i.received_at >= now() - interval '30 days'), '[]'::jsonb) end);
end $$;

create or replace function public.followup_save_draft(p_patient uuid, p_step text, p_subject text, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; v_sub text := nullif(btrim(coalesce(p_subject, '')), ''); v_body text := nullif(btrim(coalesce(p_body, '')), '');
begin
  if not private.followup_can_see(p_patient) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select clinic_id into v_clinic from public.patients where id = p_patient;
  if private.followup_scope(v_clinic) = 'reception' then raise exception 'CLINICAL_REQUIRED' using errcode = '42501'; end if;
  if not exists (select 1 from private.followup_defaults() d where d.step_key = p_step and d.audience = 'patient') then raise exception 'INVALID_STEPS' using errcode = '22023'; end if;
  if char_length(v_sub) > 120 or char_length(v_body) > 500 then raise exception 'TEXT_TOO_LONG' using errcode = '22023'; end if;
  perform private.followup_check_text(v_sub); perform private.followup_check_text(v_body);
  insert into public.patient_followup_state (patient_id, clinic_id) values (p_patient, v_clinic) on conflict (patient_id) do nothing;
  update public.patient_followup_state set draft_step = case when v_body is not null then p_step end, draft_subject = v_sub, draft_body = v_body,
    updated_by_profile_id = private.current_profile_id(), updated_at = now() where patient_id = p_patient;
end $$;

-- "Enviar agora": mesma cascata, janela, limite e saída da régua. Envio pedido por uma pessoa não exige consentimento registrado.
-- Recepção não escreve: vai o modelo da clínica.
create or replace function public.followup_send_now(p_patient uuid, p_subject text default null, p_body text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; v_scope text; v_today date := private.brt_date(private.followup_now()); v_hour int; n record; k record; v_channel text; v_name text; v_cname text;
  v_sub text := nullif(btrim(coalesce(p_subject, '')), ''); v_body text := nullif(btrim(coalesce(p_body, '')), ''); v_link text; v_data date;
begin
  if not private.followup_can_see(p_patient) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select pt.clinic_id, pr.full_name, cl.name into v_clinic, v_name, v_cname
    from public.patients pt join public.clinics cl on cl.id = pt.clinic_id left join public.profiles pr on pr.id = pt.profile_id where pt.id = p_patient;
  v_scope := private.followup_scope(v_clinic);
  if v_scope = 'reception' then v_sub := null; v_body := null; end if;
  if char_length(v_sub) > 120 or char_length(v_body) > 500 then raise exception 'TEXT_TOO_LONG' using errcode = '22023'; end if;
  perform private.followup_check_text(v_sub); perform private.followup_check_text(v_body);
  if private.followup_consent_of(p_patient) is false then raise exception 'OPTED_OUT' using errcode = '22023'; end if;
  v_channel := private.followup_channel(p_patient);
  if v_channel is null then raise exception 'NO_CHANNEL' using errcode = '22023'; end if;
  v_hour := extract(hour from private.followup_now() at time zone 'America/Sao_Paulo');
  if v_hour < 8 or v_hour >= 20 then raise exception 'OUT_OF_WINDOW' using errcode = '22023'; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('automsg:' || p_patient::text, 0)) then raise exception 'BUSY' using errcode = '55P03'; end if;
  if private.auto_msg_count(p_patient) >= 2 then raise exception 'WEEKLY_LIMIT' using errcode = '22023'; end if;
  select * into n from private.followup_plan(v_clinic, v_today, p_patient) p where p.audience = 'patient' order by greatest(p.due_on, v_today), p.prio limit 1;
  select * into k from private.followup_step_cfg(v_clinic) c where c.step_key = coalesce(n.step_key, 'r15');
  v_link := private.followup_link(p_patient, k.step_key, v_channel);
  v_data := n.data_on;
  v_sub := private.followup_render(coalesce(v_sub, k.subject), v_name, v_data, v_cname, v_link);
  v_body := private.followup_render(coalesce(v_body, k.body), v_name, v_data, v_cname, v_link);
  -- o passo que venceria em até 3 dias é este envio: não repete depois
  if n.step_key is not null and n.due_on <= v_today + 3 then
    insert into public.followup_sends (clinic_id, patient_id, step_key, cycle_on, channel, subject, body, sent_at)
    values (v_clinic, p_patient, n.step_key, n.cycle_on, v_channel, v_sub, v_body, private.followup_now())
    on conflict (patient_id, step_key, cycle_on) do nothing;
    update public.patient_followup_state set draft_step = null, draft_subject = null, draft_body = null where patient_id = p_patient;
  end if;
  perform private.followup_deliver(p_patient, v_channel, v_sub, v_body, private.current_profile_id(), v_scope = 'reception');
  perform private.auto_msg_log(p_patient, 'enviar_agora');
  return jsonb_build_object('channel', v_channel);
end $$;

create or replace function public.followup_alerts_list(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_scope text := private.followup_scope(p_clinic); v_since timestamptz;
begin
  if v_scope is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if v_scope = 'reception' then return '[]'::jsonb; end if;
  select s.activated_at into v_since from public.followup_settings s where s.clinic_id = p_clinic;
  return coalesce((select jsonb_agg(z.j order by z.at desc) from (
    select x.at, jsonb_build_object('id', x.id, 'kind', x.kind, 'patient_id', x.patient_id, 'patient_name', coalesce(pr.full_name, 'Sem nome'), 'at', x.at, 'item_id', x.item_id) as j
      from (
        select a.id, a.kind, a.patient_id, a.created_at as at, null::uuid as item_id from public.followup_alerts a
         where a.clinic_id = p_clinic and a.resolved_at is null
           and (a.kind <> 'exame_nao_chegou' or exists (select 1 from public.exam_order_items i where i.patient_id = a.patient_id and i.status = 'pending'))
           and (a.kind <> 'sem_resposta' or not exists (select 1 from public.appointments ap where ap.patient_id = a.patient_id and ap.clinic_id = p_clinic and ap.starts_at > now()
                                                          and ap.situation in ('agendada', 'confirmada')))
           and (a.kind <> 'dose' or exists (select 1 from public.med_applications m where m.patient_id = a.patient_id and m.scheduled_on = a.cycle_on and m.status = 'planned' and m.report_status = 'none'))
           and (a.kind <> 'vri' or a.created_at > now() - interval '14 days')
        union all
        -- exame recebido há 3 dias sem análise: tarefa calculada, some quando marcado como analisado
        select i.id, 'exame_sem_analise', i.patient_id, i.received_at, i.id from public.exam_order_items i
         where v_since is not null and private.clinic_feature_on(p_clinic, 'followup_rules')
           and i.clinic_id = p_clinic and i.status = 'received' and i.analyzed_at is null
           and i.received_at <= now() - interval '3 days' and i.received_at >= v_since
      ) x
      join public.patients pt on pt.id = x.patient_id left join public.profiles pr on pr.id = pt.profile_id
     where v_scope = 'all' or private.is_common_professional_of_patient(x.patient_id)
     order by x.at desc limit 100) z), '[]'::jsonb);
end $$;

create or replace function public.followup_alert_resolve(p_alert uuid) returns void language plpgsql security definer set search_path = '' as $$
declare a public.followup_alerts;
begin
  select * into a from public.followup_alerts where id = p_alert;
  if not found or not private.followup_can_see(a.patient_id) or private.followup_scope(a.clinic_id) = 'reception' then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  update public.followup_alerts set resolved_at = coalesce(resolved_at, now()), resolved_by_profile_id = private.current_profile_id() where id = p_alert;
end $$;

create or replace function public.followup_exam_analyzed(p_item uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_patient uuid; v_clinic uuid;
begin
  select patient_id, clinic_id into v_patient, v_clinic from public.exam_order_items where id = p_item;
  if v_patient is null or not private.followup_can_see(v_patient) or private.followup_scope(v_clinic) = 'reception' then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  update public.exam_order_items set analyzed_at = coalesce(analyzed_at, now()) where id = p_item and status = 'received';
end $$;

-- ───────────────────────── Paciente (app) e link sem login
create or replace function private.followup_question(p_patient uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('send_id', f.id, 'clinic_name', c.name, 'at', f.sent_at)
    from public.followup_sends f join public.clinics c on c.id = f.clinic_id
   where f.patient_id = p_patient and f.step_key = 'd15' and f.answered_at is null and f.sent_at > now() - interval '30 days'
     and private.clinic_feature_on(f.clinic_id, 'followup_rules')
   order by f.sent_at desc limit 1
$$;

create or replace function private.followup_apply_reply(p_patient uuid, p_send uuid, p_answer text) returns void
language plpgsql security definer set search_path = '' as $$
declare f public.followup_sends;
begin
  if p_answer is null or p_answer not in ('bem', 'mais_ou_menos', 'com_dificuldade') then raise exception 'INVALID_ANSWER' using errcode = '22023'; end if;
  select * into f from public.followup_sends where id = p_send and patient_id = p_patient and step_key = 'd15' for update;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  if f.answered_at is not null then return; end if;
  update public.followup_sends set answer = p_answer, answered_at = now() where id = f.id;
  if p_answer = 'com_dificuldade' then
    insert into public.patient_followup_state (patient_id, clinic_id, paused_at, paused_reason) values (p_patient, f.clinic_id, now(), 'dificuldade')
    on conflict (patient_id) do update set paused_at = coalesce(public.patient_followup_state.paused_at, now()), paused_reason = 'dificuldade', updated_at = now();
    insert into public.followup_alerts (clinic_id, patient_id, kind, cycle_on) values (f.clinic_id, p_patient, 'dificuldade', private.brt_date(now()))
    on conflict (patient_id, kind, cycle_on) do update set resolved_at = null, resolved_by_profile_id = null, created_at = now();
  end if;
end $$;

create or replace function private.followup_my_patient() returns uuid language sql stable security definer set search_path = '' as $$
  select p.id from public.patients p where p.profile_id = private.current_profile_id()
   order by private.clinic_feature_on(p.clinic_id, 'followup_rules') desc, p.id limit 1
$$;

create or replace function public.followup_me() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := private.followup_my_patient(); v_clinic uuid;
begin
  if v is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select clinic_id into v_clinic from public.patients where id = v;
  return jsonb_build_object('available', private.clinic_feature_on(v_clinic, 'followup_rules'), 'consent', private.followup_consent_of(v),
    'clinic_name', (select name from public.clinics where id = v_clinic), 'question', private.followup_question(v));
end $$;

create or replace function public.followup_reply(p_send uuid, p_answer text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select f.patient_id into v from public.followup_sends f join public.patients p on p.id = f.patient_id where f.id = p_send and p.profile_id = private.current_profile_id();
  if v is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  perform private.followup_apply_reply(v, p_send, p_answer);
end $$;

-- A saída vale para todas as clínicas em que o paciente está; aceitar vale só para a clínica mostrada na tela.
create or replace function public.followup_my_consent(p_granted boolean) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.followup_my_patient(); r record;
begin
  if v is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_granted then perform private.followup_set_consent(v, true, 'app', private.current_profile_id()); return; end if;
  for r in select id from public.patients where profile_id = private.current_profile_id() loop
    perform private.followup_set_consent(r.id, p_granted, 'app', private.current_profile_id());
  end loop;
end $$;

create or replace function private.followup_by_token(p_token text) returns uuid language sql stable security definer set search_path = '' as $$
  select t.patient_id from public.patient_comm_tokens t where t.token = p_token
$$;

create or replace function public.followup_public(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := private.followup_by_token(p_token);
begin
  if v is null then return jsonb_build_object('available', false); end if;
  return jsonb_build_object('available', true, 'clinic_name', (select c.name from public.patients p join public.clinics c on c.id = p.clinic_id where p.id = v),
    'stopped', private.followup_consent_of(v) is false, 'question', private.followup_question(v));
end $$;

create or replace function public.followup_public_stop(p_token text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.followup_by_token(p_token);
begin
  if v is null then raise exception 'LINK_NOT_FOUND' using errcode = 'P0002'; end if;
  perform private.followup_set_consent(v, false, 'link', null);
  update public.communication_log set status = 'failed', error = 'Paciente pediu para parar', finished_at = now()
   where patient_id = v and channel = 'email' and status = 'pending' and source = 'auto';
end $$;

create or replace function public.followup_public_reply(p_token text, p_send uuid, p_answer text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.followup_by_token(p_token);
begin
  if v is null then raise exception 'LINK_NOT_FOUND' using errcode = 'P0002'; end if;
  perform private.followup_apply_reply(v, p_send, p_answer);
end $$;

-- ───────────────────────── Permissões
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'private' and (p.proname like 'followup\_%' or p.proname like 'auto\_msg\_%' or p.proname like 'tg\_auto\_msg\_%' or p.proname = 'tg_followup_features'))
               or (n.nspname = 'public' and p.proname like 'followup\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
grant execute on function public.followup_list(uuid, jsonb, int, int), public.followup_detail(uuid), public.followup_action(uuid, text, text),
  public.followup_config_get(uuid), public.followup_config_save(uuid, boolean, jsonb), public.followup_consent_register(uuid, boolean), public.followup_rules_detail(uuid),
  public.followup_save_draft(uuid, text, text, text), public.followup_send_now(uuid, text, text), public.followup_alerts_list(uuid), public.followup_alert_resolve(uuid),
  public.followup_exam_analyzed(uuid), public.followup_me(), public.followup_reply(uuid, text), public.followup_my_consent(boolean) to authenticated;
grant execute on function public.followup_public(text), public.followup_public_stop(text), public.followup_public_reply(text, uuid, text) to anon, authenticated;

-- LGPD: parte da versão de 20261224200000.
create or replace function public.my_data_export()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_pat uuid; v_out jsonb; t text;
  tabs text[] := array['weight_logs','meal_logs','activity_events','activity_sessions','sleep_logs','supplements','supplement_intakes',
    'body_assessments','nutrition_plans','workout_plans','workout_session_logs','rest_days','progress_photos','patient_achievements',
    'notifications','weekly_team_notes','media_consents','patient_documents','patient_followup_state',
    'patient_comm_consents','followup_sends','followup_alerts','patient_auto_messages'];
  rows jsonb;
begin
  select p.id into v_pat from public.patients p where p.profile_id = private.current_profile_id() limit 1;
  if v_pat is null then raise exception 'not a patient' using errcode = '42501'; end if;
  select jsonb_build_object(
      'exportado_em', now(),
      'perfil', (select to_jsonb(x) from (select pr.full_name, pr.email, pr.created_at from public.profiles pr where pr.id = private.current_profile_id()) x),
      'cadastro', (select to_jsonb(x) from (select birth_date, sex, height_cm, goal, start_date, start_weight, current_weight, target_weight, phone, cpf, postal_code, address from public.patients where id = v_pat) x))
    into v_out;
  foreach t in array tabs loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where x.patient_id = $1', t) into rows using v_pat;
    v_out := v_out || jsonb_build_object(t, rows);
  end loop;
  return v_out;
end $$;

-- Rotina de hora em hora entre 8h15 e 19h15 de Brasília; sem clínica com a régua ligada não faz nada. Medicação: 8h10.
do $cron$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('c3428-followup', '15 11-22 * * *', 'select private.followup_run();');
    if exists (select 1 from cron.job where jobname = 'c2055-med-reminders-daily') then
      perform cron.schedule('c2055-med-reminders-daily', '10 11 * * *', 'select private.med_dispatch_all();');
    end if;
  end if;
end $cron$;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261224210000', '20261224210000_c3428_e9_regua.sql', 'Quadro #3428 E9 C20: regua de acompanhamento desligada por padrao, consentimento, saida por link, limite de 2 por semana e janela 8h-20h.', 'C3428-E9')
on conflict (version) do nothing;
