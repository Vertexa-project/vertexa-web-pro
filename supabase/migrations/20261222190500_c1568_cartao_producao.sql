-- Quadro #1568: assinatura por cartão em Production para clínica liberada (canary).
-- Antes: a Edge Function pedia a operação HOSTED_CARD_CHECKOUT_CREATE, que o banco não conhecia; todo cartão real voltaria "production_locked".
-- Não libera clínica nenhuma: a lista do canary continua como está e o padrão do RPC não muda (cartão só entra se for pedido).
-- Reversão: recriar as duas funções das versões anteriores (20260921120000), a constraint sem HOSTED_CARD_CHECKOUT_CREATE
--   e: delete from public.schema_migration_log where version = '20261222190500';

alter table private.billing_provider_write_canary_clinics drop constraint billing_provider_write_canary_ops_check;
alter table private.billing_provider_write_canary_clinics add constraint billing_provider_write_canary_ops_check
  check (allowed_operations <@ array['ENSURE_CUSTOMER_FROM_IDENTITY','PIX_AUTOMATIC_CREATE','HOSTED_CARD_CHECKOUT_CREATE']::text[]);

CREATE OR REPLACE FUNCTION private.billing_production_write_allowed(p_clinic_id uuid, p_operation_type text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_mode text;
  v_ops text[];
begin
  if btrim(coalesce(p_operation_type, '')) not in (
    'ENSURE_CUSTOMER_FROM_IDENTITY',
    'PIX_AUTOMATIC_CREATE',
    'HOSTED_CARD_CHECKOUT_CREATE'
  ) then
    return false;
  end if;
  select write_mode into v_mode from private.billing_provider_write_config where id;
  v_mode := coalesce(v_mode, 'locked');
  if v_mode = 'locked' then
    return false;
  end if;
  if v_mode = 'open' then
    return true;
  end if;
  if p_clinic_id is null then
    return false;
  end if;
  select allowed_operations into v_ops
    from private.billing_provider_write_canary_clinics
   where clinic_id = p_clinic_id;
  if v_ops is null then
    return false;
  end if;
  return p_operation_type = any (v_ops);
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_platform_provider_write_canary(p_clinic_id uuid, p_allowed_operations text[] DEFAULT ARRAY['ENSURE_CUSTOMER_FROM_IDENTITY'::text, 'PIX_AUTOMATIC_CREATE'::text])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := private.current_profile_id();
  v_ops text[] := coalesce(p_allowed_operations, array[]::text[]);
begin
  if v_me is null or not private.is_platform_admin() then
    raise exception 'BILLING_NOT_PLATFORM_ADMIN'
      using errcode = '42501', hint = 'BILLING_NOT_PLATFORM_ADMIN';
  end if;
  if p_clinic_id is null then
    raise exception 'BILLING_CLINIC_REQUIRED'
      using errcode = '22023', hint = 'BILLING_CLINIC_REQUIRED';
  end if;
  if exists (
    select 1 from unnest(v_ops) op
     where op not in ('ENSURE_CUSTOMER_FROM_IDENTITY', 'PIX_AUTOMATIC_CREATE', 'HOSTED_CARD_CHECKOUT_CREATE')
  ) then
    raise exception 'BILLING_INVALID_CANARY_OPERATION'
      using errcode = '22023', hint = 'BILLING_INVALID_CANARY_OPERATION';
  end if;
  insert into private.billing_provider_write_canary_clinics (clinic_id, allowed_operations, created_by)
  values (p_clinic_id, v_ops, v_me)
  on conflict (clinic_id) do update
    set allowed_operations = excluded.allowed_operations;
  insert into private.billing_commercial_governance_events (actor_id, actor_authority, action, payload)
  values (
    v_me, 'platform_admin', 'provider_write_canary_set',
    jsonb_build_object('clinic_id', p_clinic_id, 'operations', v_ops)
  );
  return jsonb_build_object('clinic_id', p_clinic_id, 'allowed_operations', v_ops);
end;
$function$;

insert into public.schema_migration_log (version, filename, description, session)
select '20261222190500', '20261222190500_c1568_cartao_producao.sql', 'Quadro #1568: canary de Production aceita a assinatura por cartão.', 'C1568'
 where not exists (select 1 from public.schema_migration_log where version = '20261222190500');
