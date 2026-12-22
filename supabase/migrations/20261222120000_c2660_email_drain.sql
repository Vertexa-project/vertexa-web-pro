-- Quadro #2660 (E6): rotina que entrega os e-mails automáticos pendentes. Aditiva.
-- Só chama a função quando existe e-mail pendente. Clínica com o envio desligado não gera pendente (ag_msg_deliver grava 'simulated').
-- Desfazer: select cron.unschedule('c2660-comm-drain'); drop function private.invoke_comm_drain(); delete from public.schema_migration_log where version = '20261222120000';
create or replace function private.invoke_comm_drain() returns bigint language plpgsql security definer set search_path = '' as $$
declare v_url text; v_key text; v_request_id bigint;
begin
  if not exists (select 1 from public.communication_log l where l.channel = 'email' and l.status = 'pending' and l.source in ('auto','reminder','quick') and l.to_email is not null) then return null; end if;
  select ds.decrypted_secret into v_url from vault.decrypted_secrets ds where ds.name = 'vertexa_project_url' limit 1;
  select ds.decrypted_secret into v_key from vault.decrypted_secrets ds where ds.name = 'vertexa_asaas_processor_cron_key' limit 1;
  v_url := btrim(coalesce(v_url, '')); v_key := btrim(coalesce(v_key, ''));
  if v_url = '' or v_key = '' then raise exception 'invoke_comm_drain: vault names missing' using errcode = 'P0001', hint = 'VAULT_NOT_PROVISIONED'; end if;
  select net.http_post(url := v_url || '/functions/v1/vertexa-comm-drain', headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', v_key),
                       body := '{}'::jsonb, timeout_milliseconds := 120000) into v_request_id;
  return v_request_id;
end $$;
revoke all on function private.invoke_comm_drain() from public, anon, authenticated, service_role;
grant execute on function private.invoke_comm_drain() to postgres;

create index if not exists communication_log_email_pending_idx on public.communication_log (created_at) where channel = 'email' and status = 'pending';

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('c2660-comm-drain', '* * * * *', $job$select private.invoke_comm_drain();$job$);
  end if;
end $cron$;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261222120000', '20261222120000_c2660_email_drain.sql', 'Quadro #2660: rotina por minuto que entrega e-mails automáticos pendentes (vertexa-comm-drain). Aditiva.', 'C2660')
on conflict (version) do nothing;
