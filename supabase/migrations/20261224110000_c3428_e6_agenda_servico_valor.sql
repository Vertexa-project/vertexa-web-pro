-- Quadro #3428 (entrega 6, C17): serviço, valor, pagamento e repetição no compromisso criado pelo painel.
-- Só colunas novas (nulas) e duas funções refeitas com o mesmo acesso de antes.
-- Reversão: recriar ag_list_services (20261204170000) e ag_report_rows (20261210180000 ou 170000); drop das colunas.
alter table public.appointments add column if not exists price_cents integer;
alter table public.appointments add column if not exists payment_method text;
alter table public.appointments add column if not exists payment_status text;
alter table public.appointments add column if not exists series_id uuid;
alter table public.appointments drop constraint if exists appointments_price_check;
alter table public.appointments add constraint appointments_price_check check (price_cents is null or price_cents between 0 and 100000000);
alter table public.appointments drop constraint if exists appointments_payment_method_check;
alter table public.appointments add constraint appointments_payment_method_check check (payment_method is null or payment_method in ('pix','cartao','dinheiro','transferencia','convenio','outro'));
alter table public.appointments drop constraint if exists appointments_payment_status_check;
alter table public.appointments add constraint appointments_payment_status_check check (payment_status is null or payment_status in ('pendente','pago','isento'));
create index if not exists appointments_series_idx on public.appointments (series_id) where series_id is not null;
grant update (service_id, price_cents, payment_method, payment_status) on public.appointments to authenticated;
comment on column public.appointments.payment_status is 'Quadro #3428 C17: controle da agenda; não lança nem baixa nada no Financeiro.';

-- serviço de outra clínica não entra no compromisso
create or replace function private.tg_appointments_service_clinic() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.service_id is not null and not exists (select 1 from public.fin_services s where s.id = new.service_id and s.clinic_id = new.clinic_id) then
    raise exception 'SERVICE_NOT_FOUND' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function private.tg_appointments_service_clinic() from public, anon, authenticated;
drop trigger if exists trg_appointments_service_clinic on public.appointments;
create trigger trg_appointments_service_clinic before insert or update of service_id on public.appointments for each row execute function private.tg_appointments_service_clinic();

create or replace function public.ag_list_services(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.ag_can_manage(p_clinic) or private.is_clinic_staff(p_clinic)) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'category', s.category, 'duration_min', a.duration_min, 'online_enabled', coalesce(a.online_enabled, false),
      'default_price_cents', s.default_price_cents,
      'unit_prices', coalesce((select jsonb_object_agg(up.unit_id, up.price_cents) from public.fin_service_unit_prices up where up.service_id = s.id), '{}'::jsonb),
      'professional_ids', coalesce((select jsonb_agg(sp.professional_id) from public.ag_service_professionals sp where sp.service_id = s.id), '[]'::jsonb)) order by s.name)
    from public.fin_services s left join public.ag_services a on a.service_id = s.id where s.clinic_id = p_clinic and s.is_active), '[]'::jsonb);
end $$;

-- receita estimada: o valor combinado no compromisso vale antes do preço do serviço
create or replace function private.ag_report_rows(p_clinic uuid, p_from date, p_to date, p_unit uuid, p_pro uuid)
returns table (id uuid, starts_at timestamptz, day date, patient_id uuid, unit_id uuid, unit_name text, service_id uuid, service_name text, situation text, price_cents bigint, upcoming boolean)
language sql stable security definer set search_path = '' as $$
  select a.id, a.starts_at, (a.starts_at at time zone 'America/Sao_Paulo')::date, a.patient_id, a.unit_id, u.name, a.service_id, fs.name, a.situation,
         coalesce(a.price_cents, up.price_cents, fs.default_price_cents, 0)::bigint, a.starts_at >= now()
    from public.appointments a
    left join public.clinic_units u on u.id = a.unit_id and u.clinic_id = a.clinic_id
    left join public.fin_services fs on fs.id = a.service_id and fs.clinic_id = a.clinic_id
    left join public.fin_service_unit_prices up on up.service_id = a.service_id and up.unit_id = a.unit_id
   where a.clinic_id = p_clinic
     and a.starts_at >= (p_from::timestamp at time zone 'America/Sao_Paulo')
     and a.starts_at <  ((p_to + 1)::timestamp at time zone 'America/Sao_Paulo')
     and (p_unit is null or a.unit_id = p_unit)
     and (p_pro is null or a.professional_id = p_pro)
$$;
