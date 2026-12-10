-- =====================================================================================
-- Quadro #2577 — WhatsApp (API oficial da Meta) como caixa de entrada + CRM do primeiro atendimento.
--
-- O QUE É: pessoas que chamam no WhatsApp da clínica ANTES de virar paciente entram numa caixa dentro do Vertexa,
--   viram um lead com etapa (Novo, Em atendimento, Agendou, Virou paciente, Perdido com motivo) e a equipe responde.
-- PLANO: só no plano MÁXIMO da plataforma. O plano mais alto é o de maior sort_order ativo em private.billing_plans (hoje
--   'apex'); a clínica "sabe" o plano pelo contrato ativo em private.billing_commercial_contracts. Fora do plano, a tela
--   mostra aviso de upgrade e o servidor não devolve nenhum dado. A liberação manual (clínica de teste, cortesia) é
--   private.wa_crm_grants, escrita só pelo admin da plataforma (platform_set_whatsapp_crm_grant).
-- QUEM ATENDE: admin da clínica e papéis Gestor e Recepção (clinic_staff_roles). Financeiro/Estoque não veem.
-- SEGREDOS: App Secret, token e Verify Token ficam em private.wa_secrets (RLS ligada, sem nenhum grant para o navegador).
--   A tela só recebe os 4 últimos caracteres (wa_connections.*_last4). Gravação por RPC só do admin da clínica.
-- ESCRITAS: o navegador NÃO escreve nas tabelas wa_*; tudo por RPC SECURITY DEFINER (search_path vazio). O webhook e o
--   envio usam service_role (funções wa_ingest_inbound, wa_apply_status, wa_outbox_*), sem EXECUTE para anon/authenticated.
-- NÃO MEXE em appointments nem em documentos. Idempotente. Reversão: drop das funções wa_*/private.wa_*, das tabelas
--   wa_* e private.wa_*, e do bucket wa-media (nessa ordem inversa).
-- =====================================================================================

-- ───────────────────────── Plano máximo + liberação manual
create table if not exists private.wa_crm_grants (
  clinic_id uuid primary key references public.clinics(id) on delete cascade,
  reason text not null check (btrim(reason) <> ''),
  granted_by uuid,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz
);
alter table private.wa_crm_grants enable row level security;
revoke all on table private.wa_crm_grants from public, anon, authenticated, service_role;

-- 'plan' = contrato ativo no plano de maior sort_order; 'grant' = liberação manual da plataforma; null = fora.
create or replace function private.wa_clinic_entitlement(p_clinic uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when p_clinic is null then null
    when exists (
      select 1
        from private.billing_commercial_contracts cc
        join private.billing_plan_versions pv on pv.id = cc.plan_version_id
        join private.billing_plans p on p.id = pv.plan_id
       where cc.clinic_id = p_clinic
         and cc.status = 'active'
         and cc.effective_from <= now()
         and (cc.effective_until is null or cc.effective_until > now())
         and p.sort_order = (select max(t.sort_order) from private.billing_plans t where t.status = 'active')
    ) then 'plan'
    when exists (select 1 from private.wa_crm_grants g where g.clinic_id = p_clinic and g.revoked_at is null) then 'grant'
    else null
  end
$$;
revoke all on function private.wa_clinic_entitlement(uuid) from public, anon, authenticated;

create or replace function private.wa_current_plan_code(p_clinic uuid)
returns text language sql stable security definer set search_path = '' as $$
  select p.code
    from private.billing_commercial_contracts cc
    join private.billing_plan_versions pv on pv.id = cc.plan_version_id
    join private.billing_plans p on p.id = pv.plan_id
   where cc.clinic_id = p_clinic and cc.status = 'active'
   limit 1
$$;
revoke all on function private.wa_current_plan_code(uuid) from public, anon, authenticated;

-- Papéis: admin da clínica OU Gestor/Recepção ativos. Financeiro e Estoquista (e profissional clínico sem esses papéis) não.
create or replace function private.wa_can_attend(p_clinic uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_clinic is not null and (
    private.is_clinic_admin(p_clinic)
    or exists (
      select 1
        from public.clinic_staff_roles r
        join public.professionals pr on pr.id = r.professional_id
       where r.clinic_id = p_clinic
         and r.role in ('gestor', 'recepcao')
         and pr.clinic_id = p_clinic
         and pr.profile_id = private.current_profile_id()
         and coalesce(pr.status, 'active') = 'active'
    )
  )
$$;
revoke all on function private.wa_can_attend(uuid) from public, anon, authenticated;

-- Usada pelas policies de leitura (roda como o usuário, por isso o EXECUTE): atende E a clínica está no plano.
create or replace function private.wa_rls_ok(p_clinic uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.wa_can_attend(p_clinic) and private.wa_clinic_entitlement(p_clinic) is not null
$$;
revoke all on function private.wa_rls_ok(uuid) from public, anon;
grant execute on function private.wa_rls_ok(uuid) to authenticated;

-- Esse profissional (professionals.id) pode ser responsável? (mesma regra de papéis, sem depender de quem chama)
create or replace function private.wa_pro_can_attend(p_pro uuid, p_clinic uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.professionals pr
     where pr.id = p_pro and pr.clinic_id = p_clinic and coalesce(pr.status, 'active') = 'active'
       and (
         pr.clinic_role = 'admin'
         or exists (select 1 from public.clinics c where c.id = p_clinic and c.owner_profile_id = pr.profile_id)
         or exists (select 1 from public.clinic_staff_roles r where r.professional_id = pr.id and r.role in ('gestor', 'recepcao'))
       )
  )
$$;
revoke all on function private.wa_pro_can_attend(uuid, uuid) from public, anon, authenticated;

-- Porta única das RPCs: papel + plano (+ admin quando for configuração). Erros com hint estável para a tela.
create or replace function private.wa_assert(p_clinic uuid, p_admin boolean default false)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if private.current_profile_id() is null or p_clinic is null then
    raise exception 'WA_NOT_AUTHENTICATED' using errcode = '42501', hint = 'WA_NOT_AUTHENTICATED';
  end if;
  if not private.wa_can_attend(p_clinic) then
    raise exception 'WA_FORBIDDEN' using errcode = '42501', hint = 'WA_FORBIDDEN';
  end if;
  if p_admin and not private.is_clinic_admin(p_clinic) then
    raise exception 'WA_ADMIN_ONLY' using errcode = '42501', hint = 'WA_ADMIN_ONLY';
  end if;
  if private.wa_clinic_entitlement(p_clinic) is null then
    raise exception 'WA_PLAN_REQUIRED' using errcode = '42501', hint = 'WA_PLAN_REQUIRED';
  end if;
end $$;
revoke all on function private.wa_assert(uuid, boolean) from public, anon, authenticated;

-- Telefone BR → chave só com dígitos, sem 55, com o 9 do celular (DDD + 9 + 8 dígitos). A Meta às vezes manda sem o 9.
create or replace function private.wa_phone_key(p text)
returns text language sql immutable set search_path = '' as $$
  select case
    when d is null then null
    when length(n) = 10 and substr(n, 3, 1) in ('6','7','8','9') then substr(n, 1, 2) || '9' || substr(n, 3)
    else n
  end
  from (select d, case when d is not null and length(d) in (12, 13) and left(d, 2) = '55' then substr(d, 3) else d end as n
          from (select nullif(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '') as d) x) y
$$;

-- ───────────────────────── Conexão da clínica (sem segredo) e segredos (privados)
create table if not exists public.wa_connections (
  clinic_id uuid primary key references public.clinics(id) on delete cascade,
  phone_number_id text,
  waba_id text,
  display_phone text,
  verified_name text,
  quality text,
  status text not null default 'disconnected' check (status in ('disconnected', 'configured', 'connected', 'error')),
  last_error text,
  last_checked_at timestamptz,
  app_secret_last4 text,
  token_last4 text,
  connected_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists wa_connections_phone_number_uq on public.wa_connections (phone_number_id) where phone_number_id is not null;

create table if not exists private.wa_secrets (
  clinic_id uuid primary key references public.clinics(id) on delete cascade,
  verify_token text not null,
  app_secret text,
  access_token text,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create unique index if not exists wa_secrets_verify_token_uq on private.wa_secrets (verify_token);
alter table private.wa_secrets enable row level security;
revoke all on table private.wa_secrets from public, anon, authenticated, service_role;

-- ───────────────────────── Leads, mensagens, notas, eventos
create table if not exists public.wa_leads (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  wa_id text not null,
  phone_key text not null,
  display_name text,
  stage text not null default 'novo' check (stage in ('novo', 'em_atendimento', 'agendou', 'virou_paciente', 'perdido')),
  lost_reason text,
  assigned_professional_id uuid references public.professionals(id) on delete set null,
  patient_id uuid references public.patients(id) on delete set null,
  last_inbound_at timestamptz,
  last_message_at timestamptz,
  last_message_preview text,
  unread_count integer not null default 0 check (unread_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint wa_leads_lost_reason_check check (stage <> 'perdido' or (lost_reason is not null and btrim(lost_reason) <> ''))
);
-- Um lead por TELEFONE do cliente na clínica (a Meta às vezes manda o celular sem o 9; as duas formas são a mesma pessoa).
create unique index if not exists wa_leads_clinic_phone_uq on public.wa_leads (clinic_id, phone_key);
create index if not exists wa_leads_inbox_idx on public.wa_leads (clinic_id, last_message_at desc nulls last);
create index if not exists wa_leads_stage_idx on public.wa_leads (clinic_id, stage, last_message_at desc nulls last);
create index if not exists wa_leads_patient_idx on public.wa_leads (patient_id) where patient_id is not null;
create index if not exists wa_leads_assignee_idx on public.wa_leads (assigned_professional_id) where assigned_professional_id is not null;

create table if not exists public.wa_messages (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  lead_id uuid not null references public.wa_leads(id) on delete cascade,
  direction text not null check (direction in ('in', 'out')),
  wamid text,
  msg_type text not null default 'text',
  body text,
  media_id text,
  media_mime text,
  media_name text,
  media_path text,
  media_state text not null default 'none' check (media_state in ('none', 'pending', 'stored', 'failed')),
  template_name text,
  status text not null default 'received' check (status in ('received', 'queued', 'sending', 'sent', 'delivered', 'read', 'failed', 'uncertain')),
  status_rank smallint not null default 0,
  error text,
  sent_by uuid references public.professionals(id) on delete set null,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index if not exists wa_messages_wamid_uq on public.wa_messages (clinic_id, wamid) where wamid is not null;
create index if not exists wa_messages_lead_idx on public.wa_messages (lead_id, occurred_at desc);

create table if not exists public.wa_notes (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  lead_id uuid not null references public.wa_leads(id) on delete cascade,
  body text not null check (btrim(body) <> '' and length(body) <= 4000),
  author_professional_id uuid references public.professionals(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists wa_notes_lead_idx on public.wa_notes (lead_id, created_at desc);

create table if not exists public.wa_lead_events (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  lead_id uuid not null references public.wa_leads(id) on delete cascade,
  kind text not null check (kind in ('created', 'reopened', 'stage', 'assign', 'patient_link')),
  data jsonb not null default '{}'::jsonb,
  actor_profile_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists wa_lead_events_lead_idx on public.wa_lead_events (lead_id, created_at desc);

-- Dedupe do webhook: o wamid É a chave primária (reentrega da Meta não reprocessa).
create table if not exists public.wa_inbound_events (
  wamid text primary key,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  received_at timestamptz not null default now()
);

-- Recibos por wamid, mesmo quando chegam antes da mensagem (nunca regridem).
create table if not exists public.wa_statuses (
  wamid text primary key,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  status text not null check (status in ('sent', 'delivered', 'read', 'failed')),
  status_rank smallint not null,
  error text,
  occurred_at timestamptz not null default now()
);

-- Fila de saída: request_id idempotente por clínica; ambíguo vira 'uncertain' e NUNCA é reenviado sozinho.
create table if not exists public.wa_outbox (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  lead_id uuid not null references public.wa_leads(id) on delete cascade,
  message_id uuid not null references public.wa_messages(id) on delete cascade,
  request_id uuid not null,
  kind text not null check (kind in ('text', 'template')),
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'uncertain')),
  attempts integer not null default 0,
  wamid text,
  error text,
  created_by uuid references public.professionals(id) on delete set null,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  finished_at timestamptz
);
create unique index if not exists wa_outbox_request_uq on public.wa_outbox (clinic_id, request_id);
create index if not exists wa_outbox_pending_idx on public.wa_outbox (clinic_id, status) where status in ('pending', 'sending');

-- ───────────────────────── RLS: leitura só de quem atende e na clínica no plano; nenhuma escrita direta
do $$ declare t text; begin
  foreach t in array array['wa_connections','wa_leads','wa_messages','wa_notes','wa_lead_events','wa_inbound_events','wa_statuses','wa_outbox'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
  end loop;
  foreach t in array array['wa_connections','wa_leads','wa_messages','wa_notes','wa_lead_events'] loop
    execute format('grant select on table public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.wa_rls_ok(clinic_id))', t || '_select', t);
  end loop;
end $$;
-- wa_connections sem segredo; ainda assim o navegador só lê as colunas públicas (nenhum *_secret existe nela).

-- Bucket privado das mídias recebidas (sem policy: só service_role, link temporário assinado pela função).
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public) values ('wa-media', 'wa-media', false) on conflict (id) do nothing;
  end if;
end $$;

-- ───────────────────────── Liberação manual pela plataforma
create or replace function public.platform_set_whatsapp_crm_grant(p_clinic uuid, p_enabled boolean, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then
    raise exception 'WA_PLATFORM_ONLY' using errcode = '42501', hint = 'WA_PLATFORM_ONLY';
  end if;
  if not exists (select 1 from public.clinics c where c.id = p_clinic) then
    raise exception 'WA_CLINIC_UNKNOWN' using errcode = 'P0002', hint = 'WA_CLINIC_UNKNOWN';
  end if;
  if p_enabled then
    if p_reason is null or btrim(p_reason) = '' then
      raise exception 'WA_REASON_REQUIRED' using errcode = '22023', hint = 'WA_REASON_REQUIRED';
    end if;
    insert into private.wa_crm_grants (clinic_id, reason, granted_by, granted_at, revoked_at)
    values (p_clinic, btrim(p_reason), private.current_profile_id(), now(), null)
    on conflict (clinic_id) do update set reason = excluded.reason, granted_by = excluded.granted_by, granted_at = now(), revoked_at = null;
  else
    update private.wa_crm_grants set revoked_at = now() where clinic_id = p_clinic and revoked_at is null;
  end if;
  return jsonb_build_object('clinic_id', p_clinic, 'entitlement', private.wa_clinic_entitlement(p_clinic));
end $$;
revoke all on function public.platform_set_whatsapp_crm_grant(uuid, boolean, text) from public, anon;
grant execute on function public.platform_set_whatsapp_crm_grant(uuid, boolean, text) to authenticated;

-- Clínica de teste (QA) liberada pelo mesmo mecanismo. No-op se o nome não existir; outras clínicas só pela plataforma.
insert into private.wa_crm_grants (clinic_id, reason)
select c.id, 'Clínica de teste do Vertexa (cartão 2577): liberada para o revisor sem trocar o plano'
  from public.clinics c
 where lower(btrim(c.name)) in ('clínica qa', 'clinica qa', 'clínica teste hefesto', 'clinica teste hefesto')
on conflict (clinic_id) do nothing;

-- ───────────────────────── Acesso e configuração (admin da clínica)
create or replace function public.wa_my_access(p_clinic uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_attend boolean; v_ent text; v_conn public.wa_connections;
begin
  if private.current_profile_id() is null then
    raise exception 'WA_NOT_AUTHENTICATED' using errcode = '42501', hint = 'WA_NOT_AUTHENTICATED';
  end if;
  v_attend := private.wa_can_attend(p_clinic);
  if not v_attend then
    return jsonb_build_object('can_attend', false, 'entitled', false, 'is_admin', false, 'connected', false, 'status', 'disconnected');
  end if;
  v_ent := private.wa_clinic_entitlement(p_clinic);
  select * into v_conn from public.wa_connections where clinic_id = p_clinic;
  return jsonb_build_object(
    'can_attend', true,
    'entitled', v_ent is not null,
    'entitlement', v_ent,
    'plan_code', private.wa_current_plan_code(p_clinic),
    'is_admin', private.is_clinic_admin(p_clinic),
    'connected', coalesce(v_conn.status = 'connected', false),
    'status', coalesce(v_conn.status, 'disconnected')
  );
end $$;
revoke all on function public.wa_my_access(uuid) from public, anon;
grant execute on function public.wa_my_access(uuid) to authenticated;

-- Configuração (admin): gera o Verify Token na primeira vez e devolve só dados não secretos + 4 últimos.
create or replace function public.wa_get_setup(p_clinic uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_token text; v_conn public.wa_connections;
begin
  perform private.wa_assert(p_clinic, true);
  insert into public.wa_connections (clinic_id) values (p_clinic) on conflict (clinic_id) do nothing;
  insert into private.wa_secrets (clinic_id, verify_token, updated_by)
  values (p_clinic, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), private.current_profile_id())
  on conflict (clinic_id) do nothing;
  select verify_token into v_token from private.wa_secrets where clinic_id = p_clinic;
  select * into v_conn from public.wa_connections where clinic_id = p_clinic;
  return jsonb_build_object(
    'verify_token', v_token,
    'phone_number_id', v_conn.phone_number_id, 'waba_id', v_conn.waba_id,
    'display_phone', v_conn.display_phone, 'verified_name', v_conn.verified_name, 'quality', v_conn.quality,
    'status', v_conn.status, 'last_error', v_conn.last_error, 'last_checked_at', v_conn.last_checked_at,
    'app_secret_last4', v_conn.app_secret_last4, 'token_last4', v_conn.token_last4, 'connected_at', v_conn.connected_at
  );
end $$;
revoke all on function public.wa_get_setup(uuid) from public, anon;
grant execute on function public.wa_get_setup(uuid) to authenticated;

-- Grava IDs e segredos (admin). Texto vazio/nulo mantém o valor atual. Troca de número volta a 'configured'.
create or replace function public.wa_save_connection(p_clinic uuid, p_phone_number_id text, p_waba_id text, p_app_secret text, p_access_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_pid text := nullif(regexp_replace(coalesce(p_phone_number_id, ''), '\s', '', 'g'), '');
  v_waba text := nullif(regexp_replace(coalesce(p_waba_id, ''), '\s', '', 'g'), '');
  v_sec text := nullif(btrim(coalesce(p_app_secret, '')), '');
  v_tok text := nullif(btrim(coalesce(p_access_token, '')), '');
  v_old public.wa_connections; v_new_status text; v_has_secret boolean; v_has_token boolean;
begin
  perform private.wa_assert(p_clinic, true);
  if v_pid is not null and v_pid !~ '^[0-9]{5,25}$' then
    raise exception 'WA_BAD_PHONE_NUMBER_ID' using errcode = '22023', hint = 'WA_BAD_PHONE_NUMBER_ID';
  end if;
  if v_waba is not null and v_waba !~ '^[0-9]{5,25}$' then
    raise exception 'WA_BAD_WABA_ID' using errcode = '22023', hint = 'WA_BAD_WABA_ID';
  end if;
  if v_sec is not null and v_sec !~ '^[A-Za-z0-9]{16,64}$' then
    raise exception 'WA_BAD_APP_SECRET' using errcode = '22023', hint = 'WA_BAD_APP_SECRET';
  end if;
  if v_tok is not null and (length(v_tok) < 20 or v_tok ~ '\s') then
    raise exception 'WA_BAD_TOKEN' using errcode = '22023', hint = 'WA_BAD_TOKEN';
  end if;
  perform public.wa_get_setup(p_clinic);
  select * into v_old from public.wa_connections where clinic_id = p_clinic for update;
  if v_pid is not null and v_pid is distinct from v_old.phone_number_id
     and exists (select 1 from public.wa_connections o where o.phone_number_id = v_pid and o.clinic_id <> p_clinic) then
    raise exception 'WA_PHONE_IN_USE' using errcode = '23505', hint = 'WA_PHONE_IN_USE';
  end if;
  update private.wa_secrets
     set app_secret = coalesce(v_sec, app_secret), access_token = coalesce(v_tok, access_token),
         updated_by = private.current_profile_id(), updated_at = now()
   where clinic_id = p_clinic;
  select (app_secret is not null), (access_token is not null) into v_has_secret, v_has_token from private.wa_secrets where clinic_id = p_clinic;
  update public.wa_connections c
     set phone_number_id = coalesce(v_pid, c.phone_number_id),
         waba_id = coalesce(v_waba, c.waba_id),
         app_secret_last4 = case when v_sec is not null then right(v_sec, 4) else c.app_secret_last4 end,
         token_last4 = case when v_tok is not null then right(v_tok, 4) else c.token_last4 end,
         updated_at = now()
   where c.clinic_id = p_clinic
   returning * into v_old;
  v_new_status := case
    when v_old.phone_number_id is not null and v_old.waba_id is not null and v_has_secret and v_has_token then 'configured'
    else 'disconnected' end;
  -- Qualquer mudança de credencial exige conferir de novo na Meta.
  update public.wa_connections set status = v_new_status, last_error = null, connected_at = null, updated_at = now() where clinic_id = p_clinic;
  return public.wa_get_setup(p_clinic);
end $$;
revoke all on function public.wa_save_connection(uuid, text, text, text, text) from public, anon;
grant execute on function public.wa_save_connection(uuid, text, text, text, text) to authenticated;

-- Desconectar: apaga token e App Secret e solta o número (o webhook passa a descartar eventos dele). Mantém o histórico.
create or replace function public.wa_disconnect(p_clinic uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.wa_assert(p_clinic, true);
  update private.wa_secrets set app_secret = null, access_token = null, updated_by = private.current_profile_id(), updated_at = now() where clinic_id = p_clinic;
  update public.wa_connections
     set status = 'disconnected', phone_number_id = null, waba_id = null, display_phone = null, verified_name = null, quality = null,
         app_secret_last4 = null, token_last4 = null, last_error = null, connected_at = null, updated_at = now()
   where clinic_id = p_clinic;
  return public.wa_get_setup(p_clinic);
end $$;
revoke all on function public.wa_disconnect(uuid) from public, anon;
grant execute on function public.wa_disconnect(uuid) to authenticated;

-- Autorização para a Edge Function agir como o usuário (mesma porta das RPCs): devolve a clínica checada.
create or replace function public.wa_check_access(p_clinic uuid, p_admin boolean default false)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.wa_assert(p_clinic, coalesce(p_admin, false));
  return true;
end $$;
revoke all on function public.wa_check_access(uuid, boolean) from public, anon;
grant execute on function public.wa_check_access(uuid, boolean) to authenticated;

-- ───────────────────────── Funções só do servidor (service_role): segredos, webhook, envio
create or replace function public.wa_server_secrets(p_clinic uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('phone_number_id', c.phone_number_id, 'waba_id', c.waba_id, 'app_secret', s.app_secret, 'access_token', s.access_token, 'status', c.status)
    from public.wa_connections c join private.wa_secrets s on s.clinic_id = c.clinic_id
   where c.clinic_id = p_clinic
$$;

-- Webhook GET: este Verify Token é de alguma clínica no plano?
create or replace function public.wa_server_verify_token_ok(p_token text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_token is not null and length(p_token) >= 16 and exists (
    select 1 from private.wa_secrets s where s.verify_token = p_token and private.wa_clinic_entitlement(s.clinic_id) is not null)
$$;

-- Webhook POST: quem é dono deste phone_number_id? (nulo = desconhecido → descartar)
create or replace function public.wa_server_resolve_phone(p_phone_number_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('clinic_id', c.clinic_id, 'app_secret', s.app_secret, 'entitled', private.wa_clinic_entitlement(c.clinic_id) is not null)
    from public.wa_connections c join private.wa_secrets s on s.clinic_id = c.clinic_id
   where c.phone_number_id = p_phone_number_id and c.status in ('configured', 'connected', 'error')
$$;

-- Existe alguma conexão com App Secret? (sem nenhuma, o canal inteiro está fechado: 503)
create or replace function public.wa_server_any_secret()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.wa_secrets where app_secret is not null)
$$;

create or replace function public.wa_server_apply_check(p_clinic uuid, p_ok boolean, p_display_phone text, p_verified_name text, p_quality text, p_error text)
returns void language sql security definer set search_path = '' as $$
  update public.wa_connections
     set status = case when p_ok then 'connected' else 'error' end,
         display_phone = case when p_ok then p_display_phone else display_phone end,
         verified_name = case when p_ok then p_verified_name else verified_name end,
         quality = case when p_ok then p_quality else quality end,
         last_error = case when p_ok then null else left(p_error, 500) end,
         last_checked_at = now(),
         connected_at = case when p_ok then coalesce(connected_at, now()) else null end,
         updated_at = now()
   where clinic_id = p_clinic and status <> 'disconnected'
$$;

-- Ordem dos recibos. failed só vale se a mensagem ainda não foi entregue/lida.
create or replace function private.wa_status_rank(p_status text)
returns smallint language sql immutable set search_path = '' as $$
  select case p_status when 'received' then 0 when 'queued' then 0 when 'sending' then 1 when 'uncertain' then 1 when 'sent' then 2
                       when 'failed' then 2 when 'delivered' then 3 when 'read' then 4 else 0 end::smallint
$$;

-- Aplica o recibo guardado a uma mensagem (monótono).
create or replace function private.wa_reconcile_status(p_clinic uuid, p_wamid text)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.wa_statuses;
begin
  select * into s from public.wa_statuses where wamid = p_wamid and clinic_id = p_clinic;
  if not found then return; end if;
  update public.wa_messages m
     set status = s.status, status_rank = s.status_rank, error = case when s.status = 'failed' then s.error else null end
   where m.clinic_id = p_clinic and m.wamid = p_wamid and m.direction = 'out'
     and ((s.status = 'failed' and m.status_rank < 3 and m.status <> 'failed')
       or (s.status <> 'failed' and s.status_rank > m.status_rank));
end $$;
revoke all on function private.wa_status_rank(text) from public, anon, authenticated;
revoke all on function private.wa_reconcile_status(uuid, text) from public, anon, authenticated;

create or replace function public.wa_apply_status(p_phone_number_id text, p_wamid text, p_status text, p_ts timestamptz, p_error text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; v_rank smallint; v_cur public.wa_statuses; v_changed boolean := false;
begin
  if p_status not in ('sent', 'delivered', 'read', 'failed') or coalesce(p_wamid, '') = '' then
    return jsonb_build_object('ignored', 'bad_status');
  end if;
  select clinic_id into v_clinic from public.wa_connections where phone_number_id = p_phone_number_id;
  if v_clinic is null then return jsonb_build_object('ignored', 'unknown_number'); end if;
  v_rank := private.wa_status_rank(p_status);
  select * into v_cur from public.wa_statuses where wamid = p_wamid for update;
  if not found then
    insert into public.wa_statuses (wamid, clinic_id, status, status_rank, error, occurred_at)
    values (p_wamid, v_clinic, p_status, v_rank, left(p_error, 500), coalesce(p_ts, now())) on conflict (wamid) do nothing;
    v_changed := true;
  elsif v_cur.clinic_id = v_clinic
        and ((p_status = 'failed' and v_cur.status_rank < 3 and v_cur.status <> 'failed') or (p_status <> 'failed' and v_rank > v_cur.status_rank)) then
    update public.wa_statuses set status = p_status, status_rank = v_rank, error = case when p_status = 'failed' then left(p_error, 500) else null end,
           occurred_at = coalesce(p_ts, now()) where wamid = p_wamid;
    v_changed := true;
  end if;
  if v_changed then perform private.wa_reconcile_status(v_clinic, p_wamid); end if;
  return jsonb_build_object('clinic_id', v_clinic, 'changed', v_changed);
end $$;

-- Mensagem recebida: dedupe pelo wamid, lead por (clínica, telefone), mensagem, prévia e não lidas, tudo numa transação.
create or replace function public.wa_ingest_inbound(
  p_phone_number_id text, p_wamid text, p_from text, p_profile_name text, p_type text,
  p_body text, p_media_id text, p_mime text, p_filename text, p_ts timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_clinic uuid; v_wa text := regexp_replace(coalesce(p_from, ''), '\D', '', 'g'); v_lead_id uuid;
  v_ts timestamptz := coalesce(p_ts, now()); v_created boolean; v_prev text; v_msg uuid; v_ev int; v_old_stage text;
begin
  if coalesce(p_wamid, '') = '' or v_wa = '' then return jsonb_build_object('ignored', 'bad_event'); end if;
  select c.clinic_id into v_clinic from public.wa_connections c
   where c.phone_number_id = p_phone_number_id and c.status in ('configured', 'connected', 'error');
  if v_clinic is null then return jsonb_build_object('ignored', 'unknown_number'); end if;
  if private.wa_clinic_entitlement(v_clinic) is null then return jsonb_build_object('ignored', 'no_plan'); end if;

  insert into public.wa_inbound_events (wamid, clinic_id) values (p_wamid, v_clinic) on conflict (wamid) do nothing;
  get diagnostics v_ev = row_count;
  if v_ev = 0 then return jsonb_build_object('duplicate', true, 'clinic_id', v_clinic); end if;

  v_prev := left(coalesce(nullif(btrim(p_body), ''), case p_type when 'image' then '📷 Foto' when 'audio' then '🎤 Áudio' when 'document' then '📄 Documento'
                                       when 'video' then '🎞 Vídeo' when 'sticker' then 'Figurinha' else 'Mensagem' end), 120);
  select stage into v_old_stage from public.wa_leads where clinic_id = v_clinic and phone_key = private.wa_phone_key(v_wa);
  insert into public.wa_leads as l (clinic_id, wa_id, phone_key, display_name, last_inbound_at, last_message_at, last_message_preview, unread_count)
  values (v_clinic, v_wa, private.wa_phone_key(v_wa), nullif(btrim(p_profile_name), ''), v_ts, v_ts, v_prev, 1)
  on conflict (clinic_id, phone_key) do update
     set wa_id = excluded.wa_id,
         display_name = coalesce(nullif(btrim(p_profile_name), ''), l.display_name),
         last_inbound_at = greatest(coalesce(l.last_inbound_at, excluded.last_inbound_at), excluded.last_inbound_at),
         last_message_at = greatest(coalesce(l.last_message_at, excluded.last_message_at), excluded.last_message_at),
         last_message_preview = case when l.last_message_at is null or excluded.last_message_at >= l.last_message_at then excluded.last_message_preview else l.last_message_preview end,
         unread_count = l.unread_count + 1,
         stage = case when l.stage = 'perdido' then 'novo' else l.stage end,
         lost_reason = case when l.stage = 'perdido' then null else l.lost_reason end,
         updated_at = now()
  returning l.id, (l.xmax = 0) into v_lead_id, v_created;
  if v_created then
    insert into public.wa_lead_events (clinic_id, lead_id, kind) values (v_clinic, v_lead_id, 'created');
  elsif v_old_stage = 'perdido' then
    insert into public.wa_lead_events (clinic_id, lead_id, kind, data) values (v_clinic, v_lead_id, 'reopened', jsonb_build_object('from', 'perdido'));
  end if;

  insert into public.wa_messages (clinic_id, lead_id, direction, wamid, msg_type, body, media_id, media_mime, media_name, media_state, status, occurred_at)
  values (v_clinic, v_lead_id, 'in', p_wamid, coalesce(p_type, 'text'), p_body, nullif(p_media_id, ''), p_mime, p_filename,
          case when nullif(p_media_id, '') is not null then 'pending' else 'none' end, 'received', v_ts)
  returning id into v_msg;
  return jsonb_build_object('inserted', true, 'clinic_id', v_clinic, 'lead_id', v_lead_id, 'message_id', v_msg, 'lead_created', v_created,
                            'media_pending', nullif(p_media_id, '') is not null);
end $$;

create or replace function public.wa_server_media_stored(p_message uuid, p_path text, p_ok boolean)
returns void language sql security definer set search_path = '' as $$
  update public.wa_messages set media_path = case when p_ok then p_path else media_path end, media_state = case when p_ok then 'stored' else 'failed' end
   where id = p_message and direction = 'in'
$$;

-- ───────────────────────── Envio (fila idempotente)
-- Janela de 24 h do WhatsApp: livre só dentro dela.
create or replace function private.wa_window_open(p_last_inbound timestamptz)
returns boolean language sql stable set search_path = '' as $$
  select p_last_inbound is not null and p_last_inbound > now() - interval '24 hours'
$$;

-- Marca como incerto o que ficou 'sending' por mais de 2 minutos (resposta perdida): nunca reenvia sozinho.
create or replace function private.wa_outbox_sweep(p_clinic uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  with u as (
    update public.wa_outbox set status = 'uncertain', finished_at = now(), error = 'Sem resposta da Meta: confira no celular antes de reenviar.'
     where clinic_id = p_clinic and status = 'sending' and claimed_at < now() - interval '2 minutes' returning message_id)
  update public.wa_messages m set status = 'uncertain', status_rank = 1, error = 'Sem resposta da Meta: confira no celular antes de reenviar.'
    from u where m.id = u.message_id and m.status_rank < 2;
end $$;
revoke all on function private.wa_outbox_sweep(uuid) from public, anon, authenticated;

-- Entra na fila (o navegador chama via Edge Function, que despacha). p_parts: textos já divididos (≤ 4096).
create or replace function public.wa_send_prepare(p_clinic uuid, p_lead uuid, p_request uuid, p_kind text, p_parts text[], p_template jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_lead public.wa_leads; v_pro uuid; v_conn public.wa_connections; v_out jsonb := '[]'::jsonb;
  v_i int; v_part text; v_req uuid; v_msg uuid; v_ob uuid; v_exist public.wa_outbox; v_n int; v_payload jsonb; v_body text; v_tname text;
begin
  perform private.wa_assert(p_clinic, false);
  if p_request is null then raise exception 'WA_REQUEST_REQUIRED' using errcode = '22023', hint = 'WA_REQUEST_REQUIRED'; end if;
  if p_kind not in ('text', 'template') then raise exception 'WA_BAD_KIND' using errcode = '22023', hint = 'WA_BAD_KIND'; end if;
  select * into v_lead from public.wa_leads where id = p_lead and clinic_id = p_clinic for update;
  if not found then raise exception 'WA_LEAD_NOT_FOUND' using errcode = 'P0002', hint = 'WA_LEAD_NOT_FOUND'; end if;
  select * into v_conn from public.wa_connections where clinic_id = p_clinic;
  if v_conn.status is distinct from 'connected' then
    raise exception 'WA_NOT_CONNECTED' using errcode = '55000', hint = 'WA_NOT_CONNECTED';
  end if;
  select id into v_pro from public.professionals where clinic_id = p_clinic and profile_id = private.current_profile_id() and coalesce(status, 'active') = 'active' limit 1;
  perform private.wa_outbox_sweep(p_clinic);

  if p_kind = 'text' then
    if p_parts is null or coalesce(array_length(p_parts, 1), 0) = 0 or array_length(p_parts, 1) > 10 then
      raise exception 'WA_BAD_TEXT' using errcode = '22023', hint = 'WA_BAD_TEXT';
    end if;
    for v_i in 1 .. array_length(p_parts, 1) loop
      if btrim(coalesce(p_parts[v_i], '')) = '' or length(p_parts[v_i]) > 4096 then
        raise exception 'WA_BAD_TEXT' using errcode = '22023', hint = 'WA_BAD_TEXT';
      end if;
    end loop;
    -- Reenvio com o mesmo request_id devolve o que já existe, mesmo se a janela fechou entre as duas chamadas.
    if not exists (select 1 from public.wa_outbox where clinic_id = p_clinic and request_id = p_request)
       and not private.wa_window_open(v_lead.last_inbound_at) then
      raise exception 'WA_WINDOW_CLOSED' using errcode = '55000', hint = 'WA_WINDOW_CLOSED';
    end if;
  else
    if p_template is null or coalesce(p_template->>'name', '') = '' or coalesce(p_template->>'language', '') = '' then
      raise exception 'WA_BAD_TEMPLATE' using errcode = '22023', hint = 'WA_BAD_TEMPLATE';
    end if;
    p_parts := array[coalesce(nullif(btrim(p_template->>'rendered'), ''), '[modelo ' || (p_template->>'name') || ']')];
  end if;

  for v_i in 1 .. array_length(p_parts, 1) loop
    v_part := p_parts[v_i];
    v_req := case when v_i = 1 then p_request else md5(p_request::text || ':' || v_i::text)::uuid end;
    select * into v_exist from public.wa_outbox where clinic_id = p_clinic and request_id = v_req;
    if found then
      v_out := v_out || jsonb_build_object('outbox_id', v_exist.id, 'message_id', v_exist.message_id, 'status', v_exist.status, 'duplicate', true);
      continue;
    end if;
    v_tname := case when p_kind = 'template' then p_template->>'name' else null end;
    insert into public.wa_messages (clinic_id, lead_id, direction, msg_type, body, template_name, status, status_rank, sent_by, occurred_at)
    values (p_clinic, p_lead, 'out', case when p_kind = 'template' then 'template' else 'text' end, v_part, v_tname, 'queued', 0, v_pro, clock_timestamp())
    returning id into v_msg;
    v_payload := case when p_kind = 'template'
      then jsonb_build_object('template', p_template - 'rendered')
      else jsonb_build_object('text', v_part) end;
    insert into public.wa_outbox (clinic_id, lead_id, message_id, request_id, kind, payload, created_by)
    values (p_clinic, p_lead, v_msg, v_req, p_kind, v_payload, v_pro)
    on conflict (clinic_id, request_id) do nothing
    returning id into v_ob;
    if v_ob is null then
      delete from public.wa_messages where id = v_msg;
      select * into v_exist from public.wa_outbox where clinic_id = p_clinic and request_id = v_req;
      v_out := v_out || jsonb_build_object('outbox_id', v_exist.id, 'message_id', v_exist.message_id, 'status', v_exist.status, 'duplicate', true);
    else
      v_out := v_out || jsonb_build_object('outbox_id', v_ob, 'message_id', v_msg, 'status', 'pending', 'duplicate', false);
    end if;
  end loop;

  select count(*) into v_n from jsonb_array_elements(v_out) e where (e->>'duplicate')::boolean = false;
  if v_n > 0 then
    v_body := p_parts[array_length(p_parts, 1)];
    update public.wa_leads
       set last_message_at = clock_timestamp(), last_message_preview = left(v_body, 120), updated_at = now(),
           stage = case when stage = 'novo' then 'em_atendimento' else stage end,
           unread_count = 0
     where id = p_lead;
    if v_lead.stage = 'novo' then
      insert into public.wa_lead_events (clinic_id, lead_id, kind, data, actor_profile_id)
      values (p_clinic, p_lead, 'stage', jsonb_build_object('from', 'novo', 'to', 'em_atendimento', 'auto', true), private.current_profile_id());
    end if;
  end if;
  return v_out;
end $$;
revoke all on function public.wa_send_prepare(uuid, uuid, uuid, text, text[], jsonb) from public, anon;
grant execute on function public.wa_send_prepare(uuid, uuid, uuid, text, text[], jsonb) to authenticated;

-- Pega (uma vez) uma linha pendente para enviar. Quem não consegue 'pending'→'sending' NÃO envia.
create or replace function public.wa_outbox_claim(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.wa_outbox; v_wa text;
begin
  update public.wa_outbox set status = 'sending', attempts = attempts + 1, claimed_at = now()
   where id = p_id and status = 'pending' returning * into o;
  if not found then return null; end if;
  update public.wa_messages set status = 'sending', status_rank = 1 where id = o.message_id and status_rank < 2;
  select wa_id into v_wa from public.wa_leads where id = o.lead_id;
  return jsonb_build_object('id', o.id, 'clinic_id', o.clinic_id, 'kind', o.kind, 'payload', o.payload, 'to', v_wa, 'message_id', o.message_id);
end $$;

create or replace function public.wa_outbox_finish(p_id uuid, p_outcome text, p_wamid text, p_error text)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.wa_outbox;
begin
  if p_outcome not in ('sent', 'failed', 'uncertain') then raise exception 'bad outcome'; end if;
  update public.wa_outbox
     set status = p_outcome, wamid = coalesce(p_wamid, wamid), error = left(p_error, 500), finished_at = now()
   where id = p_id and status = 'sending' returning * into o;
  if not found then return; end if;
  update public.wa_messages
     set wamid = case when p_outcome = 'sent' then p_wamid else wamid end,
         status = p_outcome, status_rank = case p_outcome when 'sent' then 2 when 'uncertain' then 1 else 2 end,
         error = case when p_outcome = 'sent' then null else left(p_error, 500) end
   where id = o.message_id;
  if p_outcome = 'sent' and p_wamid is not null then perform private.wa_reconcile_status(o.clinic_id, p_wamid); end if;
end $$;

-- 'failed' (a Meta recusou de forma definitiva) pode voltar para a fila por ação da pessoa; 'uncertain' nunca.
create or replace function public.wa_outbox_retry(p_clinic uuid, p_message uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare o public.wa_outbox; v_lead public.wa_leads;
begin
  perform private.wa_assert(p_clinic, false);
  select * into o from public.wa_outbox where clinic_id = p_clinic and message_id = p_message for update;
  if not found or o.status <> 'failed' then raise exception 'WA_NOT_RETRYABLE' using errcode = '55000', hint = 'WA_NOT_RETRYABLE'; end if;
  select * into v_lead from public.wa_leads where id = o.lead_id;
  if o.kind = 'text' and not private.wa_window_open(v_lead.last_inbound_at) then
    raise exception 'WA_WINDOW_CLOSED' using errcode = '55000', hint = 'WA_WINDOW_CLOSED';
  end if;
  update public.wa_outbox set status = 'pending', error = null, finished_at = null where id = o.id;
  update public.wa_messages set status = 'queued', status_rank = 0, error = null where id = p_message;
  return o.id;
end $$;
revoke all on function public.wa_outbox_retry(uuid, uuid) from public, anon;
grant execute on function public.wa_outbox_retry(uuid, uuid) to authenticated;

-- Linhas ainda 'pending' desta clínica (para a função terminar um envio interrompido; nunca enviou nada ainda).
create or replace function public.wa_outbox_pending(p_clinic uuid)
returns setof uuid language sql security definer set search_path = '' as $$
  select id from public.wa_outbox where clinic_id = p_clinic and status = 'pending' order by created_at limit 20
$$;

-- Mídia: o dono da mensagem, após checagem de papel e plano (usado pela Edge Function como o usuário).
create or replace function public.wa_media_ref(p_message uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.wa_messages;
begin
  select * into m from public.wa_messages where id = p_message;
  if not found then raise exception 'WA_MESSAGE_NOT_FOUND' using errcode = 'P0002', hint = 'WA_MESSAGE_NOT_FOUND'; end if;
  perform private.wa_assert(m.clinic_id, false);
  return jsonb_build_object('clinic_id', m.clinic_id, 'lead_id', m.lead_id, 'media_id', m.media_id, 'media_mime', m.media_mime,
                            'media_path', m.media_path, 'media_state', m.media_state, 'wamid', m.wamid, 'direction', m.direction);
end $$;
revoke all on function public.wa_media_ref(uuid) from public, anon;
grant execute on function public.wa_media_ref(uuid) to authenticated;

-- ───────────────────────── Caixa e CRM (equipe)
create or replace function public.wa_attendants(p_clinic uuid)
returns table (professional_id uuid, full_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.wa_assert(p_clinic, false);
  return query
    select pr.id, coalesce(pf.full_name, 'Sem nome')
      from public.professionals pr left join public.profiles pf on pf.id = pr.profile_id
     where pr.clinic_id = p_clinic and private.wa_pro_can_attend(pr.id, p_clinic)
     order by 2;
end $$;
revoke all on function public.wa_attendants(uuid) from public, anon;
grant execute on function public.wa_attendants(uuid) to authenticated;

create or replace function public.wa_list_leads(p_clinic uuid, p_search text default null, p_stage text default null, p_assigned text default null,
                                                p_limit int default 50, p_offset int default 0)
returns table (id uuid, wa_id text, display_name text, stage text, lost_reason text, assigned_professional_id uuid, assigned_name text,
               patient_id uuid, patient_name text, last_inbound_at timestamptz, last_message_at timestamptz, last_message_preview text,
               unread_count integer, window_open boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := nullif(btrim(coalesce(p_search, '')), ''); v_digits text; v_me uuid; v_assigned uuid;
begin
  perform private.wa_assert(p_clinic, false);
  v_digits := nullif(regexp_replace(coalesce(v_q, ''), '\D', '', 'g'), '');
  select pr.id into v_me from public.professionals pr where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() limit 1;
  if p_assigned is not null and p_assigned not in ('me', 'none') then v_assigned := p_assigned::uuid; end if;
  return query
    select l.id, l.wa_id, l.display_name, l.stage, l.lost_reason, l.assigned_professional_id, apf.full_name,
           l.patient_id, ppf.full_name, l.last_inbound_at, l.last_message_at, l.last_message_preview, l.unread_count,
           private.wa_window_open(l.last_inbound_at), l.created_at
      from public.wa_leads l
      left join public.professionals ap on ap.id = l.assigned_professional_id
      left join public.profiles apf on apf.id = ap.profile_id
      left join public.patients pt on pt.id = l.patient_id
      left join public.profiles ppf on ppf.id = pt.profile_id
     where l.clinic_id = p_clinic
       and (p_stage is null or l.stage = p_stage)
       and (p_assigned is null or (p_assigned = 'me' and l.assigned_professional_id = v_me)
            or (p_assigned = 'none' and l.assigned_professional_id is null) or l.assigned_professional_id = v_assigned)
       and (v_q is null or l.display_name ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%'
            or (v_digits is not null and length(v_digits) >= 3 and l.wa_id like '%' || v_digits || '%')
            or l.last_message_preview ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%'
            or ppf.full_name ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%')
     order by l.last_message_at desc nulls last, l.created_at desc
     limit greatest(1, least(coalesce(p_limit, 50), 300)) offset greatest(0, coalesce(p_offset, 0));
end $$;
revoke all on function public.wa_list_leads(uuid, text, text, text, int, int) from public, anon;
grant execute on function public.wa_list_leads(uuid, text, text, text, int, int) to authenticated;

create or replace function public.wa_stage_counts(p_clinic uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.wa_assert(p_clinic, false);
  return coalesce((select jsonb_object_agg(stage, n) from (select stage, count(*)::int n from public.wa_leads where clinic_id = p_clinic group by stage) t), '{}'::jsonb);
end $$;
revoke all on function public.wa_stage_counts(uuid) from public, anon;
grant execute on function public.wa_stage_counts(uuid) to authenticated;

create or replace function public.wa_get_messages(p_lead uuid, p_before timestamptz default null, p_limit int default 50)
returns table (id uuid, direction text, msg_type text, body text, media_state text, media_mime text, media_name text, template_name text,
               status text, error text, sent_by_name text, occurred_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_clinic uuid;
begin
  select clinic_id into v_clinic from public.wa_leads where wa_leads.id = p_lead;
  if v_clinic is null then raise exception 'WA_LEAD_NOT_FOUND' using errcode = 'P0002', hint = 'WA_LEAD_NOT_FOUND'; end if;
  perform private.wa_assert(v_clinic, false);
  return query
    select m.id, m.direction, m.msg_type, m.body, m.media_state, m.media_mime, m.media_name, m.template_name, m.status, m.error,
           spf.full_name, m.occurred_at
      from public.wa_messages m
      left join public.professionals sp on sp.id = m.sent_by left join public.profiles spf on spf.id = sp.profile_id
     where m.lead_id = p_lead and (p_before is null or m.occurred_at < p_before)
     order by m.occurred_at desc, m.created_at desc
     limit greatest(1, least(coalesce(p_limit, 50), 200));
end $$;
revoke all on function public.wa_get_messages(uuid, timestamptz, int) from public, anon;
grant execute on function public.wa_get_messages(uuid, timestamptz, int) to authenticated;

create or replace function public.wa_mark_read(p_lead uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid;
begin
  select clinic_id into v_clinic from public.wa_leads where id = p_lead;
  if v_clinic is null then raise exception 'WA_LEAD_NOT_FOUND' using errcode = 'P0002', hint = 'WA_LEAD_NOT_FOUND'; end if;
  perform private.wa_assert(v_clinic, false);
  update public.wa_leads set unread_count = 0 where id = p_lead and unread_count > 0;
end $$;
revoke all on function public.wa_mark_read(uuid) from public, anon;
grant execute on function public.wa_mark_read(uuid) to authenticated;

create or replace function public.wa_assign(p_lead uuid, p_professional uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; v_old uuid; v_stage text;
begin
  select clinic_id, assigned_professional_id, stage into v_clinic, v_old, v_stage from public.wa_leads where id = p_lead for update;
  if v_clinic is null then raise exception 'WA_LEAD_NOT_FOUND' using errcode = 'P0002', hint = 'WA_LEAD_NOT_FOUND'; end if;
  perform private.wa_assert(v_clinic, false);
  if p_professional is not null and not private.wa_pro_can_attend(p_professional, v_clinic) then
    raise exception 'WA_BAD_ASSIGNEE' using errcode = '22023', hint = 'WA_BAD_ASSIGNEE';
  end if;
  update public.wa_leads set assigned_professional_id = p_professional, updated_at = now(),
         stage = case when p_professional is not null and stage = 'novo' then 'em_atendimento' else stage end where id = p_lead;
  insert into public.wa_lead_events (clinic_id, lead_id, kind, data, actor_profile_id)
  values (v_clinic, p_lead, 'assign', jsonb_build_object('from', v_old, 'to', p_professional), private.current_profile_id());
end $$;
revoke all on function public.wa_assign(uuid, uuid) from public, anon;
grant execute on function public.wa_assign(uuid, uuid) to authenticated;

create or replace function public.wa_set_stage(p_lead uuid, p_stage text, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; v_old text; v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select clinic_id, stage into v_clinic, v_old from public.wa_leads where id = p_lead for update;
  if v_clinic is null then raise exception 'WA_LEAD_NOT_FOUND' using errcode = 'P0002', hint = 'WA_LEAD_NOT_FOUND'; end if;
  perform private.wa_assert(v_clinic, false);
  if p_stage not in ('novo', 'em_atendimento', 'agendou', 'virou_paciente', 'perdido') then
    raise exception 'WA_BAD_STAGE' using errcode = '22023', hint = 'WA_BAD_STAGE';
  end if;
  if p_stage = 'perdido' and v_reason is null then
    raise exception 'WA_LOST_REASON_REQUIRED' using errcode = '22023', hint = 'WA_LOST_REASON_REQUIRED';
  end if;
  update public.wa_leads set stage = p_stage, lost_reason = case when p_stage = 'perdido' then left(v_reason, 300) else null end, updated_at = now() where id = p_lead;
  if v_old is distinct from p_stage then
    insert into public.wa_lead_events (clinic_id, lead_id, kind, data, actor_profile_id)
    values (v_clinic, p_lead, 'stage', jsonb_build_object('from', v_old, 'to', p_stage, 'reason', v_reason), private.current_profile_id());
  end if;
end $$;
revoke all on function public.wa_set_stage(uuid, text, text) from public, anon;
grant execute on function public.wa_set_stage(uuid, text, text) to authenticated;

create or replace function public.wa_add_note(p_lead uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; v_pro uuid; v_id uuid;
begin
  select clinic_id into v_clinic from public.wa_leads where id = p_lead;
  if v_clinic is null then raise exception 'WA_LEAD_NOT_FOUND' using errcode = 'P0002', hint = 'WA_LEAD_NOT_FOUND'; end if;
  perform private.wa_assert(v_clinic, false);
  if btrim(coalesce(p_body, '')) = '' or length(p_body) > 4000 then raise exception 'WA_BAD_NOTE' using errcode = '22023', hint = 'WA_BAD_NOTE'; end if;
  select id into v_pro from public.professionals where clinic_id = v_clinic and profile_id = private.current_profile_id() limit 1;
  insert into public.wa_notes (clinic_id, lead_id, body, author_professional_id) values (v_clinic, p_lead, btrim(p_body), v_pro) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.wa_add_note(uuid, text) from public, anon;
grant execute on function public.wa_add_note(uuid, text) to authenticated;

create or replace function public.wa_list_notes(p_lead uuid)
returns table (id uuid, body text, author_name text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_clinic uuid;
begin
  select clinic_id into v_clinic from public.wa_leads where wa_leads.id = p_lead;
  if v_clinic is null then raise exception 'WA_LEAD_NOT_FOUND' using errcode = 'P0002', hint = 'WA_LEAD_NOT_FOUND'; end if;
  perform private.wa_assert(v_clinic, false);
  return query
    select n.id, n.body, pf.full_name, n.created_at
      from public.wa_notes n left join public.professionals pr on pr.id = n.author_professional_id left join public.profiles pf on pf.id = pr.profile_id
     where n.lead_id = p_lead order by n.created_at desc limit 100;
end $$;
revoke all on function public.wa_list_notes(uuid) from public, anon;
grant execute on function public.wa_list_notes(uuid) to authenticated;

-- Pacientes da clínica com o mesmo telefone (cadastro importado), para ligar o lead sem digitar.
create or replace function public.wa_suggest_patients(p_lead uuid)
returns table (patient_id uuid, full_name text)
language plpgsql stable security definer set search_path = '' as $$
declare v_clinic uuid; v_key text; v_key10 text;
begin
  select clinic_id, phone_key into v_clinic, v_key from public.wa_leads where wa_leads.id = p_lead;
  if v_clinic is null then raise exception 'WA_LEAD_NOT_FOUND' using errcode = 'P0002', hint = 'WA_LEAD_NOT_FOUND'; end if;
  perform private.wa_assert(v_clinic, false);
  if v_key is null then return; end if;
  v_key10 := case when length(v_key) = 11 and substr(v_key, 3, 1) = '9' then substr(v_key, 1, 2) || substr(v_key, 4) else v_key end;
  return query
    select o.patient_id, coalesce(pf.full_name, 'Sem nome')
      from public.patient_import_origin o
      join public.patients pt on pt.id = o.patient_id and pt.clinic_id = v_clinic
      left join public.profiles pf on pf.id = pt.profile_id
     where o.clinic_id = v_clinic and o.phone_key in (v_key, v_key10) and coalesce(pf.status, '') <> 'inactive'
     limit 5;
end $$;
revoke all on function public.wa_suggest_patients(uuid) from public, anon;
grant execute on function public.wa_suggest_patients(uuid) to authenticated;

-- Liga (ou solta, com null) o lead a um paciente da MESMA clínica. Ligar marca 'Virou paciente'.
create or replace function public.wa_link_patient(p_lead uuid, p_patient uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; v_old uuid; v_stage text;
begin
  select clinic_id, patient_id, stage into v_clinic, v_old, v_stage from public.wa_leads where id = p_lead for update;
  if v_clinic is null then raise exception 'WA_LEAD_NOT_FOUND' using errcode = 'P0002', hint = 'WA_LEAD_NOT_FOUND'; end if;
  perform private.wa_assert(v_clinic, false);
  if p_patient is not null and not exists (select 1 from public.patients pt where pt.id = p_patient and pt.clinic_id = v_clinic) then
    raise exception 'WA_PATIENT_OTHER_CLINIC' using errcode = '42501', hint = 'WA_PATIENT_OTHER_CLINIC';
  end if;
  update public.wa_leads set patient_id = p_patient, updated_at = now(),
         stage = case when p_patient is not null then 'virou_paciente' else stage end,
         lost_reason = case when p_patient is not null then null else lost_reason end where id = p_lead;
  insert into public.wa_lead_events (clinic_id, lead_id, kind, data, actor_profile_id)
  values (v_clinic, p_lead, 'patient_link', jsonb_build_object('from', v_old, 'to', p_patient), private.current_profile_id());
  if p_patient is not null and v_stage is distinct from 'virou_paciente' then
    insert into public.wa_lead_events (clinic_id, lead_id, kind, data, actor_profile_id)
    values (v_clinic, p_lead, 'stage', jsonb_build_object('from', v_stage, 'to', 'virou_paciente', 'auto', true), private.current_profile_id());
  end if;
end $$;
revoke all on function public.wa_link_patient(uuid, uuid) from public, anon;
grant execute on function public.wa_link_patient(uuid, uuid) to authenticated;

-- Só o servidor (service_role) executa o que toca segredo, webhook e fila; o navegador não.
do $$ declare f text; begin
  foreach f in array array[
    'public.wa_server_secrets(uuid)', 'public.wa_server_verify_token_ok(text)', 'public.wa_server_resolve_phone(text)',
    'public.wa_server_any_secret()', 'public.wa_server_apply_check(uuid, boolean, text, text, text, text)',
    'public.wa_apply_status(text, text, text, timestamptz, text)',
    'public.wa_ingest_inbound(text, text, text, text, text, text, text, text, text, timestamptz)',
    'public.wa_server_media_stored(uuid, text, boolean)', 'public.wa_outbox_claim(uuid)', 'public.wa_outbox_finish(uuid, text, text, text)',
    'public.wa_outbox_pending(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end $$;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261210120000', '20261210120000_c2577_whatsapp_crm.sql',
        'Quadro #2577: WhatsApp (API oficial da Meta) como caixa + CRM do primeiro atendimento, só no plano máximo (ou liberação da plataforma); segredos privados; webhook/outbox idempotentes.',
        'c2577')
on conflict (version) do nothing;
