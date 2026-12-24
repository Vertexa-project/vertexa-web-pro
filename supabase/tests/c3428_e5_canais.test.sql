-- Quadro #3428 E5: prova das regras do banco (C10 quem fala, C11 canais) num Postgres DESCARTÁVEL, com o mínimo das
-- tabelas e funções que as duas migrações usam. Rodar: scripts/c3428-e5-sql-proof.sh. Nunca rodar no banco do projeto.
\set ON_ERROR_STOP on
create schema private;
create role anon; create role authenticated; create role service_role;
create table public.profiles (id uuid primary key, auth_user_id uuid, full_name text, email text);
create table public.clinics (id uuid primary key, name text);
create table public.patients (id uuid primary key, clinic_id uuid, profile_id uuid, accepts_email boolean default true);
create table public.clinic_comm_settings (clinic_id uuid primary key, email_enabled boolean not null default false);
create table public.communication_log (id uuid primary key default gen_random_uuid(), clinic_id uuid, patient_id uuid,
  channel text not null constraint communication_log_channel_check check (channel in ('app','email')), source text, ref_id uuid, subject text, body text,
  to_email text, status text, error text, administrative boolean, created_by_profile_id uuid, created_at timestamptz default now(), finished_at timestamptz);
create table public.clinical_encounters (id uuid primary key, clinic_id uuid, patient_id uuid, status text, is_demo boolean default false);
create table public.clinical_agreement_sends (id uuid primary key default gen_random_uuid(), encounter_id uuid, clinic_id uuid, patient_id uuid, notification_id uuid, text text);
create table public.clinical_transcript_segments (id uuid primary key default gen_random_uuid(), encounter_id uuid, chunk_id uuid, speaker text, text text);
create table public.wa_leads (id uuid primary key default gen_random_uuid(), clinic_id uuid, wa_id text, phone_key text, display_name text, stage text, patient_id uuid, last_inbound_at timestamptz, unique (clinic_id, phone_key));
create table public.wa_outbox (id uuid primary key default gen_random_uuid(), clinic_id uuid, request_id uuid, status text, error text);
create table public.wa_connections (clinic_id uuid primary key, status text);
create table public.patient_import_origin (patient_id uuid primary key, phone_key text);
create table public.appointments (id uuid primary key, patient_id uuid, clinic_id uuid);
create table public.ag_public_requests (appointment_id uuid, phone text, created_at timestamptz default now());
create table public.features (k text primary key);
create function private.current_profile_id() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000000aa'::uuid $$;
create function private.secretary_can_see_patient(uuid) returns boolean language sql as $$ select current_setting('t.access', true) is distinct from 'no' $$;
create function private.clinical_can_access_patient(uuid) returns boolean language sql as $$ select current_setting('t.access', true) is distinct from 'no' $$;
create function private.clinic_feature_on(uuid, p_key text) returns boolean language sql as $$ select exists (select 1 from public.features where k = p_key) $$;
create function private.wa_can_attend(uuid) returns boolean language sql as $$ select true $$;
create function private.wa_clinic_entitlement(uuid) returns text language sql as $$ select 'grant'::text $$;
create function private.wa_assert(uuid, boolean) returns void language sql as $$ select $$;
create function private.wa_window_open(p timestamptz) returns boolean language sql as $$ select p > now() - interval '24 hours' $$;
create function private.wa_phone_key(p text) returns text language sql as $$ select regexp_replace(coalesce(p,''), '\D', '', 'g') $$;
create function public.clinical_send_agreements(p_encounter uuid, p_text text) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid(); e public.clinical_encounters;
begin select * into e from public.clinical_encounters where id = p_encounter;
  insert into public.clinical_agreement_sends (encounter_id, clinic_id, patient_id, notification_id, text) values (e.id, e.clinic_id, e.patient_id, v, p_text); return v; end $$;

\i supabase/migrations/20261224100000_c3428_e5_quem_fala.sql
\i supabase/migrations/20261224100100_c3428_e5_canais_combinados.sql

insert into public.features values ('agreements_channels'), ('interpreted_transcription');
insert into public.clinics values ('00000000-0000-0000-0000-000000000001', 'Clínica Teste');
insert into public.profiles values ('00000000-0000-0000-0000-000000000002', null, 'Paciente Teste', 'p@teste.dev');
insert into public.patients values ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', true);
insert into public.clinic_comm_settings values ('00000000-0000-0000-0000-000000000001', false);
insert into public.clinical_encounters values ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', 'finalizado', false);

create function pg_temp.send() returns jsonb language sql as $$ select public.clinical_send_agreements_channels('00000000-0000-0000-0000-000000000004', 'Tomar metformina 500 mg') $$;
create function pg_temp.check_(ok boolean, label text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'FALHOU: %', label; end if; raise notice 'ok: %', label; end $$;

do $$
declare r jsonb; w jsonb;
begin
  -- 1) e-mail desligado na clínica, sem telefone, sem app: nada sai e nenhuma linha de e-mail
  r := pg_temp.send();
  perform pg_temp.check_(r ->> 'next' is null and r ->> 'email_log_id' is null, 'envio desligado: sem canal');
  perform pg_temp.check_(not exists (select 1 from public.communication_log where channel = 'email'), 'envio desligado: nenhum e-mail criado');
  perform pg_temp.check_(not (select email_enabled from public.clinic_comm_settings), 'nada ligou o envio');
  -- 2) WhatsApp conectado com telefone: próximo é whatsapp; lead criado do cadastro
  insert into public.wa_connections values ('00000000-0000-0000-0000-000000000001', 'connected');
  insert into public.patient_import_origin values ('00000000-0000-0000-0000-000000000003', '17999990000');
  r := pg_temp.send();
  perform pg_temp.check_(r ->> 'next' = 'whatsapp', 'sem app e conectado: whatsapp');
  w := public.clinical_agreement_whatsapp_lead((r ->> 'send_id')::uuid);
  perform pg_temp.check_((select wa_id from public.wa_leads where id = (w ->> 'lead_id')::uuid) = '5517999990000', 'lead com o telefone do cadastro');
  -- 3) WhatsApp sem fila (falhou antes) e e-mail desligado: registra a falha, sem e-mail
  w := public.clinical_agreement_whatsapp_result((r ->> 'send_id')::uuid, 'modelo não aprovado');
  perform pg_temp.check_(w ->> 'status' = 'failed' and w ->> 'email_log_id' is null, 'whatsapp falhou e e-mail desligado');
  -- 4) e-mail ligado: fila diz enviado -> whatsapp enviado, sem e-mail
  update public.clinic_comm_settings set email_enabled = true;
  r := pg_temp.send();
  insert into public.wa_outbox (clinic_id, request_id, status) values ('00000000-0000-0000-0000-000000000001', (r ->> 'send_id')::uuid, 'sent');
  w := public.clinical_agreement_whatsapp_result((r ->> 'send_id')::uuid, 'o navegador diz que falhou');
  perform pg_temp.check_(w ->> 'status' = 'sent' and w ->> 'email_log_id' is null, 'resultado vem da fila, não do navegador');
  -- 5) incerto: não repete em outro canal
  r := pg_temp.send();
  insert into public.wa_outbox (clinic_id, request_id, status) values ('00000000-0000-0000-0000-000000000001', (r ->> 'send_id')::uuid, 'uncertain');
  w := public.clinical_agreement_whatsapp_result((r ->> 'send_id')::uuid);
  perform pg_temp.check_(w ->> 'email_log_id' is null, 'incerto não vira e-mail');
  -- 6) falha definitiva com e-mail ligado: um e-mail, sem dado clínico
  r := pg_temp.send();
  w := public.clinical_agreement_whatsapp_result((r ->> 'send_id')::uuid, 'recusado');
  perform pg_temp.check_(w ->> 'email_log_id' is not null, 'falhou e e-mail ligado: e-mail de aviso');
  perform public.clinical_agreement_whatsapp_result((r ->> 'send_id')::uuid, 'de novo');
  perform pg_temp.check_((select count(*) from public.communication_log where ref_id = (r ->> 'send_id')::uuid and channel = 'email') = 1, 'um e-mail por envio');
  perform pg_temp.check_(not exists (select 1 from public.communication_log where channel <> 'app' and (body ilike '%metformina%' or subject ilike '%metformina%')), 'nada clínico fora do app');
  -- 7) paciente com app: fica no app
  update public.profiles set auth_user_id = gen_random_uuid();
  r := pg_temp.send();
  perform pg_temp.check_(r ->> 'next' = 'app' and r ->> 'email_log_id' is null, 'com app: só app');
  -- 8) demonstração não manda nada para fora
  update public.profiles set auth_user_id = null; update public.clinical_encounters set is_demo = true;
  r := pg_temp.send();
  perform pg_temp.check_(r ->> 'next' is null, 'demonstração não sai');
end $$;

-- opção desligada e sem acesso: recusados
do $$ begin
  delete from public.features;
  begin perform pg_temp.send(); raise exception 'FALHOU: opção desligada enviou'; exception when others then if sqlerrm <> 'FEATURE_OFF' then raise; end if; end;
  insert into public.features values ('interpreted_transcription');
  perform set_config('t.access', 'no', true);
  begin perform public.comm_channel_facts('00000000-0000-0000-0000-000000000003'); raise exception 'FALHOU: leu canais sem acesso'; exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
end $$;

-- quem fala: a mesma voz no mesmo pedaço, nunca a de outro pedaço
do $$
declare enc uuid := '00000000-0000-0000-0000-000000000004'; c1 uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); s uuid;
begin
  update public.clinical_encounters set status = 'rascunho';
  insert into public.clinical_transcript_segments (encounter_id, chunk_id, voice, text) values (enc, c1, 'A', '1'), (enc, c1, 'A', '2'), (enc, c1, 'B', '3'), (enc, c2, 'A', '4');
  select id into s from public.clinical_transcript_segments where text = '1';
  perform pg_temp.check_(public.clinical_set_speaker(enc, s, 'Paciente') = 2, 'mesma voz do pedaço');
  perform pg_temp.check_((select count(*) from public.clinical_transcript_segments where speaker is not null) = 2, 'outras vozes e pedaços continuam sem falante');
  perform pg_temp.check_(public.clinical_set_speaker(enc, s, null, true) = 1, 'só este trecho volta a não identificado');
  begin perform public.clinical_set_speaker(enc, s, 'Médico'); raise exception 'FALHOU: papel livre'; exception when others then if sqlerrm <> 'INVALID_VALUE' then raise; end if; end;
  update public.clinical_encounters set status = 'finalizado';
  begin perform public.clinical_set_speaker(enc, s, 'Paciente'); raise exception 'FALHOU: mudou finalizado'; exception when others then if sqlerrm <> 'ENCOUNTER_NOT_EDITABLE' then raise; end if; end;
end $$;
-- entrega 6: o telefone da ficha vale antes do que veio da importação
alter table public.patients add column phone_key text;
create table if not exists public.schema_migration_log (version text primary key, filename text, description text, session text);
\i supabase/migrations/20261224150000_c3428_e6_telefone_nos_combinados.sql
do $$
declare r jsonb; w jsonb; f jsonb;
begin
  perform set_config('t.access', '', true);
  insert into public.features values ('agreements_channels') on conflict do nothing;
  update public.clinical_encounters set status = 'finalizado', is_demo = false;
  delete from public.wa_leads; delete from public.patient_import_origin;
  f := public.comm_channel_facts('00000000-0000-0000-0000-000000000003');
  perform pg_temp.check_(not (f ->> 'has_phone')::boolean, 'sem telefone em lugar nenhum');
  insert into public.patient_import_origin values ('00000000-0000-0000-0000-000000000003', '17999990000');
  update public.patients set phone_key = '92988887777';
  f := public.comm_channel_facts('00000000-0000-0000-0000-000000000003');
  perform pg_temp.check_((f ->> 'has_phone')::boolean, 'telefone da ficha conta');
  r := pg_temp.send();
  w := public.clinical_agreement_whatsapp_lead((r ->> 'send_id')::uuid);
  perform pg_temp.check_((select wa_id from public.wa_leads where id = (w ->> 'lead_id')::uuid) = '5592988887777', 'conversa com o telefone da ficha');
end $$;
select 'PROVA OK' as resultado;
