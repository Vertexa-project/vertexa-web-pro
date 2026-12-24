-- Quadro #3428 · Entrega 10 (D328): consulta sem profissional ou sem local entrava no total, mas não tinha opção no filtro,
-- e a soma das opções não batia. O id de zeros quer dizer "sem". Só leitura; não mexe em dado.
-- Reversão: recriar private.ag_report_rows de 20261224230000 e public.ag_report_professionals de 20261224320000.

create or replace function private.ag_report_rows(p_clinic uuid, p_from date, p_to date, p_unit uuid, p_pro uuid)
returns table (id uuid, starts_at timestamptz, day date, patient_id uuid, unit_id uuid, unit_name text, service_id uuid, service_name text, situation text,
  price_cents bigint, upcoming boolean, professional_id uuid, is_return boolean, payment_method text, payment_status text, origin text)
language sql stable security definer set search_path = '' as $$
  select a.id, a.starts_at, (a.starts_at at time zone 'America/Sao_Paulo')::date, a.patient_id, a.unit_id, u.name, a.service_id, fs.name, a.situation,
         coalesce(a.price_cents, up.price_cents, fs.default_price_cents)::bigint, a.starts_at >= now(), a.professional_id,
         a.type = 'retorno' or coalesce(fs.name, '') ilike '%retorno%', a.payment_method, a.payment_status, a.origin
    from public.appointments a
    left join public.clinic_units u on u.id = a.unit_id and u.clinic_id = a.clinic_id
    left join public.fin_services fs on fs.id = a.service_id and fs.clinic_id = a.clinic_id
    left join public.fin_service_unit_prices up on up.service_id = a.service_id and up.unit_id = a.unit_id
   where a.clinic_id = p_clinic
     and a.type in ('consulta', 'retorno')
     and a.starts_at >= (coalesce(p_from, date '1900-01-01')::timestamp at time zone 'America/Sao_Paulo')
     and a.starts_at <  ((coalesce(p_to, date '2999-12-30') + 1)::timestamp at time zone 'America/Sao_Paulo')
     and (p_unit is null or a.unit_id = p_unit or (p_unit = '00000000-0000-0000-0000-000000000000' and a.unit_id is null))
     and (p_pro is null or a.professional_id = p_pro or (p_pro = '00000000-0000-0000-0000-000000000000' and a.professional_id is null))
$$;

create or replace function public.ag_report_professionals(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.ag_report_can_view(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'active', x.active) order by x.active desc, x.id = '00000000-0000-0000-0000-000000000000', x.name)
      from (select pr.id, coalesce(pf.full_name, 'Profissional') as name, private.ag_is_clinical(pr.id) as active
              from public.professionals pr left join public.profiles pf on pf.id = pr.profile_id
             where pr.clinic_id = p_clinic
            union all select '00000000-0000-0000-0000-000000000000'::uuid, 'Sem profissional', false) x
     where x.active or exists (select 1 from public.appointments a where (a.professional_id = x.id or (x.id = '00000000-0000-0000-0000-000000000000' and a.professional_id is null)) and a.clinic_id = p_clinic and a.type in ('consulta', 'retorno'))), '[]'::jsonb);
end $$;

revoke all on function private.ag_report_rows(uuid, date, date, uuid, uuid) from public, anon, authenticated;
revoke all on function public.ag_report_professionals(uuid) from public, anon;
grant execute on function public.ag_report_professionals(uuid) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261224330000', '20261224330000_c3428_e10_filtro_sem_profissional.sql', 'Quadro #3428 E10: filtro dos relatorios com Sem profissional e Sem local; so leitura.', 'C3428-E10')
on conflict (version) do nothing;
