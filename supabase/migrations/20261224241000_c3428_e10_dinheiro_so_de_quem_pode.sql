-- =====================================================================================
-- Quadro #3428 · Entrega 10 · C23. Parte 2 de 2: fecha o vazamento do financeiro entre profissionais.
-- Antes: quem atende um paciente em comum lia, direto na tabela, o valor e o pagamento da consulta do OUTRO profissional
-- (e o mesmo valor no texto das mensagens de cobrança).
-- O que muda:
--   * appointments.price_cents, payment_method e payment_status deixam de ser lidas pela tabela (leitura só por ag_appointment_money
--     e pelas funções da equipe). As demais colunas e o acesso da ficha do paciente continuam iguais.
--   * quem não vê o valor também não o altera nem passa para si a consulta que tem valor.
--   * mensagens com valor ou link de pagamento de consulta de outro profissional aparecem sem o texto.
-- ATENÇÃO: aplicar só DEPOIS de publicar o painel que lista as colunas (o painel antigo usa select * e passa a falhar na agenda).
-- Coluna nova em appointments precisa de: grant select (coluna) on public.appointments to authenticated.
-- Não liga nem envia nada. Depende de 20261224240000, 20261201200000, 20261210200000 e 20261224200000.
-- Reversão: grant select on public.appointments to authenticated; drop trigger trg_appointments_money on public.appointments; drop function private.tg_appointments_money();
--   drop policy communication_log_money on public.communication_log; recriar private.ag_msg_body como "select p_body" (as três funções de leitura seguem chamando-a).
-- =====================================================================================

-- ───────────────────────── 1) Leitura por coluna
do $$
declare v_cols text;
begin
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols from pg_catalog.pg_attribute a
   where a.attrelid = 'public.appointments'::regclass and a.attnum > 0 and not a.attisdropped
     and a.attname not in ('price_cents', 'payment_method', 'payment_status');
  execute 'revoke select on public.appointments from public, anon, authenticated';
  execute 'grant select (' || v_cols || ') on public.appointments to authenticated';
end $$;

-- ───────────────────────── 2) Escrita
-- invoker de propósito: só barra a escrita direta do navegador; as funções do servidor (remarcação pelo paciente etc.) passam.
create or replace function private.tg_appointments_money() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' or private.ag_money_visible(old.clinic_id, old.professional_id, old.patient_id) then return new; end if;
  if new.price_cents is distinct from old.price_cents or new.payment_method is distinct from old.payment_method or new.payment_status is distinct from old.payment_status
     or (new.professional_id is distinct from old.professional_id and (old.price_cents is not null or old.payment_method is not null or old.payment_status is not null)) then
    raise exception 'MONEY_LOCKED' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.tg_appointments_money() from public, anon, authenticated;
drop trigger if exists trg_appointments_money on public.appointments;
create trigger trg_appointments_money before update on public.appointments for each row execute function private.tg_appointments_money();

-- ───────────────────────── 3) Texto das mensagens
create or replace function private.ag_msg_body(p_ref uuid, p_body text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when p_body is null or (position('R$' in p_body) = 0 and position('/consulta/' in p_body) = 0) then p_body
    when exists (select 1 from public.appointments a where a.id = p_ref and not private.ag_money_visible(a.clinic_id, a.professional_id, a.patient_id))
      then 'Mensagem com o valor da consulta de outro profissional.'
    else p_body end
$$;
revoke all on function private.ag_msg_body(uuid, text) from public, anon;
grant execute on function private.ag_msg_body(uuid, text) to authenticated;

drop policy if exists communication_log_money on public.communication_log;
create policy communication_log_money on public.communication_log as restrictive for select to authenticated
  using (private.ag_msg_body(ref_id, coalesce(subject, '') || ' ' || body) is not distinct from coalesce(subject, '') || ' ' || body);

-- As três funções que devolvem o texto: troca só o trecho do corpo, sem recopiar as funções. Falha se o trecho não existir.
do $$
declare r record; d text;
begin
  for r in select * from (values
      ('public.ag_msg_history(uuid)', $q$'body', l.body,$q$, $q$'body', private.ag_msg_body(l.ref_id, l.body),$q$),
      ('public.comm_timeline(uuid,integer)', $q$then l.body else null end$q$, $q$then private.ag_msg_body(l.ref_id, l.body) else null end$q$),
      ('public.followup_detail(uuid)', $q$then l.body end) as j$q$, $q$then private.ag_msg_body(l.ref_id, l.body) end) as j$q$)
    ) as t(fn, old_text, new_text)
  loop
    d := pg_catalog.pg_get_functiondef(r.fn::regprocedure);
    if position(r.new_text in d) > 0 then continue; end if;
    if position(r.old_text in d) = 0 then raise exception 'trecho do texto da mensagem não encontrado em %', r.fn; end if;
    execute replace(d, r.old_text, r.new_text);
  end loop;
end $$;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261224241000', '20261224241000_c3428_e10_dinheiro_so_de_quem_pode.sql',
  'Quadro #3428 E10 C23: valor e pagamento da consulta de outro profissional deixam de ser lidos ou alterados direto no banco e nas mensagens.', 'C3428-E10')
on conflict (version) do nothing;
