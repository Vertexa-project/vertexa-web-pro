-- Quadro #1568: cartão de crédito recorrente (checkout hospedado do Asaas).
-- No cartão o Asaas manda PAYMENT_CONFIRMED (aprovado) na hora e PAYMENT_RECEIVED só cerca de 30 dias
-- depois (repasse). O painel mostrava o pagamento confirmado como "pendente" (e "vencido" depois da
-- data) até o repasse, então a clínica que acabou de pagar no cartão via "em confirmação" por um mês.
-- Pagamento confirmado é pagamento aprovado: passa a aparecer como pago/recebido no resumo, na lista
-- de pagamentos e nas cobranças. Mesma assinatura das funções; nenhuma tabela é alterada.

create or replace function private.billing_hub_charge_state_from_payment(
  p_financial_state text,
  p_due_date date,
  p_today date
)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_financial_state in ('received', 'confirmed') then 'PAID'
    when p_financial_state = 'overdue' then 'OVERDUE'
    when p_financial_state in ('pending', 'authorized')
         and p_due_date is not null
         and p_today is not null
         and p_due_date < p_today then 'OVERDUE'
    when p_financial_state in ('pending', 'authorized') then 'PENDING'
    when p_financial_state in (
      'refund_in_progress', 'refunded', 'partially_refunded'
    ) then 'PAID'
    else 'PENDING'
  end;
$$;

create or replace function private.billing_hub_payment_display_state(
  p_financial_state text,
  p_due_date date,
  p_today date
)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_financial_state in ('received', 'confirmed') then 'received'
    when p_financial_state = 'overdue' then 'overdue'
    when p_financial_state in ('pending', 'authorized')
         and p_due_date is not null
         and p_today is not null
         and p_due_date < p_today then 'overdue'
    when p_financial_state in (
      'refund_in_progress', 'refunded', 'partially_refunded'
    ) then 'received'
    else 'pending'
  end;
$$;

revoke all on function private.billing_hub_charge_state_from_payment(text, date, date)
  from public, anon, authenticated, service_role;
revoke all on function private.billing_hub_payment_display_state(text, date, date)
  from public, anon, authenticated, service_role;

insert into public.schema_migration_log (version, filename, description, session)
values (
  '20261203190000',
  '20261203190000_billing_card_confirmed_counts_as_paid.sql',
  'Quadro #1568: pagamento de cartão confirmado (PAYMENT_CONFIRMED) aparece como pago no painel de faturamento.',
  'Quadro-1568'
)
on conflict (version) do nothing;
