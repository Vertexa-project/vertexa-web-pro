-- =====================================================================================
-- Quadro #2577 — Coexistência do WhatsApp (mesmo número no app do celular e na Cloud API).
--
-- O QUE FAZ: a Meta manda ao webhook o campo smb_message_echoes com o que a clínica escreve pelo APP DO CELULAR.
--   wa_ingest_echo grava isso como mensagem de SAÍDA na conversa do telefone do cliente, status 'sent', marcada source = 'celular'.
-- REGRAS: dedupe por wamid (wa_inbound_events + índice único de wa_messages); NÃO soma não lidas; NÃO mexe na janela de 24 h
--   (last_inbound_at só muda com mensagem da pessoa); sem lead para o telefone cria o lead em 'novo' com 0 não lidas; lead perdido não reabre.
-- NÃO IMPORTA histórico nem contatos (history / smb_app_state_sync são ignorados no webhook).
-- Só service_role executa wa_ingest_echo. Idempotente. Reversão: drop function public.wa_ingest_echo; alter table public.wa_messages drop column source
--   (e recriar wa_get_messages / wa_server_media_stored / wa_media_ref da migration 20261210120000).
-- =====================================================================================

alter table public.wa_messages add column if not exists source text not null default 'vertexa';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'wa_messages_source_check') then
    alter table public.wa_messages add constraint wa_messages_source_check check (source in ('vertexa', 'celular'));
  end if;
end $$;

-- Eco do celular da clínica.
create or replace function public.wa_ingest_echo(
  p_phone_number_id text, p_wamid text, p_to text, p_type text,
  p_body text, p_media_id text, p_mime text, p_filename text, p_ts timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_clinic uuid; v_wa text := regexp_replace(coalesce(p_to, ''), '\D', '', 'g'); v_lead_id uuid;
  v_ts timestamptz := coalesce(p_ts, now()); v_created boolean; v_prev text; v_msg uuid; v_ev int;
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
  -- Lead pelo telefone-chave (mesma chave do inbound). Existente: só avança a última mensagem/prévia; não lidas e etapa ficam como estão.
  insert into public.wa_leads as l (clinic_id, wa_id, phone_key, last_message_at, last_message_preview, unread_count)
  values (v_clinic, v_wa, private.wa_phone_key(v_wa), v_ts, v_prev, 0)
  on conflict (clinic_id, phone_key) do update
     set last_message_at = greatest(coalesce(l.last_message_at, excluded.last_message_at), excluded.last_message_at),
         last_message_preview = case when l.last_message_at is null or excluded.last_message_at >= l.last_message_at then excluded.last_message_preview else l.last_message_preview end,
         updated_at = now()
  returning l.id, (l.xmax = 0) into v_lead_id, v_created;
  if v_created then
    insert into public.wa_lead_events (clinic_id, lead_id, kind) values (v_clinic, v_lead_id, 'created');
  end if;

  insert into public.wa_messages (clinic_id, lead_id, direction, wamid, msg_type, body, media_id, media_mime, media_name, media_state, status, status_rank, source, occurred_at)
  values (v_clinic, v_lead_id, 'out', p_wamid, coalesce(p_type, 'text'), p_body, nullif(p_media_id, ''), p_mime, p_filename,
          case when nullif(p_media_id, '') is not null then 'pending' else 'none' end, 'sent', 2, 'celular', v_ts)
  on conflict (clinic_id, wamid) where wamid is not null do nothing
  returning id into v_msg;
  if v_msg is null then return jsonb_build_object('duplicate', true, 'clinic_id', v_clinic); end if;
  -- recibo que chegou antes do eco (entregue/lida) já vale
  perform private.wa_reconcile_status(v_clinic, p_wamid);
  return jsonb_build_object('inserted', true, 'clinic_id', v_clinic, 'lead_id', v_lead_id, 'message_id', v_msg, 'lead_created', v_created,
                            'media_pending', nullif(p_media_id, '') is not null);
end $$;
revoke all on function public.wa_ingest_echo(text, text, text, text, text, text, text, text, timestamptz) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.wa_ingest_echo(text, text, text, text, text, text, text, text, timestamptz) to service_role;
  end if;
end $$;

-- Mídia do eco também é baixada/guardada (antes só mensagem recebida).
create or replace function public.wa_server_media_stored(p_message uuid, p_path text, p_ok boolean)
returns void language sql security definer set search_path = '' as $$
  update public.wa_messages set media_path = case when p_ok then p_path else media_path end, media_state = case when p_ok then 'stored' else 'failed' end
   where id = p_message and media_id is not null
$$;

-- A conversa passa a trazer a origem (retorno muda: recria a função e refaz os grants).
drop function if exists public.wa_get_messages(uuid, timestamptz, int);
create function public.wa_get_messages(p_lead uuid, p_before timestamptz default null, p_limit int default 50)
returns table (id uuid, direction text, msg_type text, body text, media_state text, media_mime text, media_name text, template_name text,
               status text, error text, sent_by_name text, occurred_at timestamptz, source text)
language plpgsql stable security definer set search_path = '' as $$
declare v_clinic uuid;
begin
  select clinic_id into v_clinic from public.wa_leads where wa_leads.id = p_lead;
  if v_clinic is null then raise exception 'WA_LEAD_NOT_FOUND' using errcode = 'P0002', hint = 'WA_LEAD_NOT_FOUND'; end if;
  perform private.wa_assert(v_clinic, false);
  return query
    select m.id, m.direction, m.msg_type, m.body, m.media_state, m.media_mime, m.media_name, m.template_name, m.status, m.error,
           spf.full_name, m.occurred_at, m.source
      from public.wa_messages m
      left join public.professionals sp on sp.id = m.sent_by left join public.profiles spf on spf.id = sp.profile_id
     where m.lead_id = p_lead and (p_before is null or m.occurred_at < p_before)
     order by m.occurred_at desc, m.created_at desc
     limit greatest(1, least(coalesce(p_limit, 50), 200));
end $$;
revoke all on function public.wa_get_messages(uuid, timestamptz, int) from public, anon;
grant execute on function public.wa_get_messages(uuid, timestamptz, int) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261215120000', '20261215120000_c2577_coexistencia.sql',
        'Quadro #2577: coexistência do WhatsApp. wa_ingest_echo grava como saída (source celular) o que a clínica escreve pelo app do celular; sem não lidas, sem notificação, sem histórico.',
        'c2577')
on conflict (version) do nothing;
