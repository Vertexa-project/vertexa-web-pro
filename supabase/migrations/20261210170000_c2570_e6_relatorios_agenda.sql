-- Quadro #2570 · Entrega 6 — Relatórios da agenda (consultas, faltas, cancelamentos e ganhos estimados por período e local).
-- Aditiva e idempotente (create or replace; nenhuma tabela ou coluna muda). NÃO aplicada em produção: só provada em Postgres local (scripts/c2570-e6-sql-proof.sh).
-- Volta: drop function public.ag_report_access(uuid), public.ag_report_summary(uuid, date, date, uuid, uuid), public.ag_report_list(uuid, date, date, uuid, uuid, int); drop function private.ag_report_*.
--
-- Acesso (padrão do Financeiro + Agenda):
--   ver o relatório  = Admin/dono, Gestor, Financeiro (área 'dash' do Financeiro) e Recepção (ag_can_manage);
--   ver VALORES      = Admin/dono, Gestor e Financeiro. A Recepção vê só as contagens: o servidor devolve os valores como null (nunca só esconde na tela).
--   Profissional clínico (sem papel extra) e paciente: recusados (42501).
-- Definições:
--   Ganhos estimados = soma do preço do serviço das consultas REALIZADAS (preço do local, se houver; senão o preço padrão do serviço; sem serviço = 0).
--   Previsto         = mesma soma das consultas agendadas/confirmadas que ainda vão acontecer (começam de agora em diante).
--   Taxa de falta    = faltas ÷ (realizadas + faltas). Taxa de cancelamento = canceladas (profissional + paciente) ÷ total de consultas do período.
--   Dia = dia de Brasília (America/Sao_Paulo); o período é fechado: do início de «de» ao fim de «até».
-- Uma só leitura de appointments por chamada (CTE materializada), sem N+1; usa o índice (clinic_id, starts_at).

create or replace function private.ag_report_can_values(p_clinic uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_clinic is not null and private.clinic_is_operational(p_clinic) and private.is_clinic_member(p_clinic)
     and (private.is_clinic_admin(p_clinic) or private.fin_has_role(p_clinic, array['gestor','financeiro']))
$$;

create or replace function private.ag_report_can_view(p_clinic uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.ag_report_can_values(p_clinic) or private.ag_can_manage(p_clinic)
$$;

create or replace function public.ag_report_access(p_clinic uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('can_view', private.ag_report_can_view(p_clinic), 'can_values', private.ag_report_can_values(p_clinic))
$$;

-- Linhas-base do período (usadas pelo resumo e pela lista): uma por consulta, com dia de Brasília, local, serviço e valor.
create or replace function private.ag_report_rows(p_clinic uuid, p_from date, p_to date, p_unit uuid, p_pro uuid)
returns table (id uuid, starts_at timestamptz, day date, patient_id uuid, unit_id uuid, unit_name text, service_id uuid, service_name text, situation text, price_cents bigint, upcoming boolean)
language sql stable security definer set search_path = '' as $$
  select a.id, a.starts_at, (a.starts_at at time zone 'America/Sao_Paulo')::date, a.patient_id, a.unit_id, u.name, a.service_id, fs.name, a.situation,
         coalesce(up.price_cents, fs.default_price_cents, 0)::bigint, a.starts_at >= now()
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

create or replace function public.ag_report_summary(p_clinic uuid, p_from date, p_to date, p_unit uuid default null, p_professional uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_vals boolean; r jsonb;
begin
  if not private.ag_report_can_view(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then raise exception 'INVALID_RANGE' using errcode = '22023'; end if;
  v_vals := private.ag_report_can_values(p_clinic);
  with b as materialized (select * from private.ag_report_rows(p_clinic, p_from, p_to, p_unit, p_professional)),
  tot as (
    select count(*) as total,
           count(*) filter (where situation = 'realizada') as realizada,
           count(*) filter (where situation = 'faltou') as faltou,
           count(*) filter (where situation = 'cancelada_profissional') as cancel_pro,
           count(*) filter (where situation = 'cancelada_paciente') as cancel_pac,
           count(*) filter (where situation in ('agendada','confirmada') and upcoming) as a_vir,
           count(*) filter (where situation in ('agendada','confirmada') and not upcoming) as sem_desfecho,
           count(*) filter (where situation = 'em_consulta') as em_consulta,
           coalesce(sum(price_cents) filter (where situation = 'realizada'), 0) as earned,
           coalesce(sum(price_cents) filter (where situation in ('agendada','confirmada') and upcoming), 0) as forecast,
           count(*) filter (where situation = 'realizada' and service_id is null) as sem_servico
      from b)
  select jsonb_build_object(
    'can_values', v_vals, 'from', p_from, 'to', p_to,
    'totals', (select jsonb_build_object('total', total, 'realizada', realizada, 'faltou', faltou, 'cancelada_profissional', cancel_pro, 'cancelada_paciente', cancel_pac,
                 'a_vir', a_vir, 'sem_desfecho', sem_desfecho, 'em_consulta', em_consulta, 'realizada_sem_servico', sem_servico,
                 'no_show_rate', case when realizada + faltou > 0 then round(faltou * 100.0 / (realizada + faltou), 1) end,
                 'cancel_rate', case when total > 0 then round((cancel_pro + cancel_pac) * 100.0 / total, 1) end,
                 'earned_cents', case when v_vals then earned end, 'forecast_cents', case when v_vals then forecast end) from tot),
    'by_unit', coalesce((select jsonb_agg(x order by x.total desc, x.name, x.id::text) from (
        select unit_id as id, coalesce(max(unit_name), 'Sem local') as name, count(*) as total,
               count(*) filter (where situation = 'realizada') as realizada, count(*) filter (where situation = 'faltou') as faltou,
               count(*) filter (where situation = 'cancelada_profissional') as cancelada_profissional, count(*) filter (where situation = 'cancelada_paciente') as cancelada_paciente,
               case when v_vals then coalesce(sum(price_cents) filter (where situation = 'realizada'), 0) end as earned_cents,
               case when v_vals then coalesce(sum(price_cents) filter (where situation in ('agendada','confirmada') and upcoming), 0) end as forecast_cents
          from b group by unit_id) x), '[]'::jsonb),
    'by_service', coalesce((select jsonb_agg(x order by x.total desc, x.name, x.id::text) from (
        select service_id as id, coalesce(max(service_name), 'Sem serviço') as name, count(*) as total,
               count(*) filter (where situation = 'realizada') as realizada, count(*) filter (where situation = 'faltou') as faltou,
               count(*) filter (where situation in ('cancelada_profissional','cancelada_paciente')) as canceladas,
               case when v_vals then coalesce(sum(price_cents) filter (where situation = 'realizada'), 0) end as earned_cents
          from b group by service_id) x), '[]'::jsonb),
    'by_day', coalesce((select jsonb_agg(x order by x.day) from (
        select day, count(*) as total, count(*) filter (where situation = 'realizada') as realizada, count(*) filter (where situation = 'faltou') as faltou,
               count(*) filter (where situation in ('cancelada_profissional','cancelada_paciente')) as canceladas,
               case when v_vals then coalesce(sum(price_cents) filter (where situation = 'realizada'), 0) end as earned_cents
          from b group by day) x), '[]'::jsonb)
  ) into r;
  return r;
end $$;

-- Lista para a planilha: só nome do paciente, data, local, serviço, situação e valor (nenhum dado clínico). Corta em p_limit (máx. 20000) e avisa.
create or replace function public.ag_report_list(p_clinic uuid, p_from date, p_to date, p_unit uuid default null, p_professional uuid default null, p_limit int default 20000) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_vals boolean; v_lim int := least(greatest(coalesce(p_limit, 20000), 1), 20000); r jsonb; v_n int;
begin
  if not private.ag_report_can_view(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then raise exception 'INVALID_RANGE' using errcode = '22023'; end if;
  v_vals := private.ag_report_can_values(p_clinic);
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'starts_at', x.starts_at, 'patient_name', x.patient_name, 'unit_name', x.unit_name, 'service_name', x.service_name,
           'situation', x.situation, 'value_cents', case when v_vals then x.price_cents end) order by x.starts_at, x.id), '[]'::jsonb), count(*)
    into r, v_n
    from (select b.id, b.starts_at, coalesce(pp.full_name, 'Paciente') as patient_name, coalesce(b.unit_name, 'Sem local') as unit_name, coalesce(b.service_name, 'Sem serviço') as service_name,
                 b.situation, b.price_cents
            from private.ag_report_rows(p_clinic, p_from, p_to, p_unit, p_professional) b
            left join public.patients pt on pt.id = b.patient_id left join public.profiles pp on pp.id = pt.profile_id
           order by b.starts_at, b.id limit v_lim + 1) x;
  return jsonb_build_object('can_values', v_vals, 'truncated', v_n > v_lim,
    'rows', case when v_n > v_lim then (select coalesce(jsonb_agg(e), '[]'::jsonb) from (select e from jsonb_array_elements(r) with ordinality t(e, i) where i <= v_lim order by i) z) else r end);
end $$;

revoke all on function private.ag_report_can_values(uuid), private.ag_report_can_view(uuid), private.ag_report_rows(uuid, date, date, uuid, uuid) from public, anon, authenticated;
revoke all on function public.ag_report_access(uuid), public.ag_report_summary(uuid, date, date, uuid, uuid), public.ag_report_list(uuid, date, date, uuid, uuid, int) from public, anon;
grant execute on function public.ag_report_access(uuid), public.ag_report_summary(uuid, date, date, uuid, uuid), public.ag_report_list(uuid, date, date, uuid, uuid, int) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261210170000', '20261210170000_c2570_e6_relatorios_agenda.sql', 'Quadro #2570 E6: relatórios da agenda por RPC (resumo, lista e acesso); só leitura, sem tabela nova', 'c2570-e6')
on conflict do nothing;
