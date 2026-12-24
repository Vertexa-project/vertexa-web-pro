-- Quadro #3428 · Entrega 10 (D322): nas tabelas por local, serviço e dia, "consultas" segue a mesma definição do cartão
-- (já passou, sem falta nem cancelamento) e "a_vir" traz as marcadas que ainda vão acontecer. "total" continua sendo todos
-- os agendamentos: consultas + a_vir + faltas + canceladas. Só acrescenta campos; não mexe em dado.
-- Reversão: recriar public.ag_report_summary de 20261224230000.

create or replace function public.ag_report_summary(p_clinic uuid, p_from date, p_to date, p_unit uuid default null, p_professional uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_vals boolean; r jsonb; v_lo timestamptz; v_hi timestamptz;
begin
  if not private.ag_report_can_view(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  -- as duas datas, ou nenhuma (todas)
  if (p_from is null) <> (p_to is null) or p_to < p_from then raise exception 'INVALID_RANGE' using errcode = '22023'; end if;
  v_vals := private.ag_report_can_values(p_clinic);
  v_lo := coalesce(p_from, date '1900-01-01')::timestamp at time zone 'America/Sao_Paulo';
  v_hi := (coalesce(p_to, date '2999-12-30') + 1)::timestamp at time zone 'America/Sao_Paulo';
  with b as materialized (select * from private.ag_report_rows(p_clinic, p_from, p_to, p_unit, p_professional)),
  att as materialized (
    select * from b where situation = 'realizada' or (situation in ('agendada', 'confirmada', 'em_consulta') and not upcoming)
  ),
  tot as (
    select count(*) as total,
           count(*) filter (where situation = 'realizada') as realizada,
           count(*) filter (where situation = 'faltou') as faltou,
           count(*) filter (where situation = 'cancelada_profissional') as cancel_pro,
           count(*) filter (where situation = 'cancelada_paciente') as cancel_pac,
           count(*) filter (where situation in ('agendada','confirmada') and upcoming) as a_vir,
           count(*) filter (where situation in ('agendada','confirmada') and not upcoming) as sem_desfecho,
           count(*) filter (where situation = 'em_consulta') as em_consulta,
           sum(price_cents) filter (where situation = 'realizada') as earned,
           sum(price_cents) filter (where situation in ('agendada','confirmada') and upcoming) as forecast,
           count(*) filter (where situation = 'realizada' and service_id is null and price_cents is null) as sem_servico,
           min(day) as first_day, max(day) as last_day
      from b),
  at_tot as (
    select count(*) as consultas, count(*) filter (where not is_return) as primeiras, count(*) filter (where is_return) as retornos,
           count(*) filter (where patient_id is null) as sem_paciente,
           sum(price_cents) as revenue, count(*) filter (where price_cents is null) as sem_valor,
           count(price_cents) as com_valor, count(*) filter (where price_cents = 0) as sem_cobranca
      from att),
  per as (select patient_id, count(*) as n from att where patient_id is not null group by patient_id),
  freq as (
    select count(*) as pacientes, count(*) filter (where n = 1) as f1, count(*) filter (where n = 2) as f2,
           count(*) filter (where n >= 3) as f3, count(*) filter (where n >= 2) as voltaram
      from per),
  gaps as (
    select day - lag(day) over (partition by patient_id order by starts_at, id) as d from att where patient_id is not null),
  med as (select percentile_cont(0.5) within group (order by d) as median from gaps where d > 0),
  -- mensagens ao paciente que saíram no período (clínica toda: mensagem não tem local nem profissional)
  msg as (
    select count(*) as sent from public.communication_log l
     where l.clinic_id = p_clinic and l.patient_id is not null and l.status = 'sent' and l.created_at >= v_lo and l.created_at < v_hi),
  ret as materialized (
    select s.patient_id, s.cycle_on, s.step_key, s.sent_at, s.answered_at from public.followup_sends s
     where s.clinic_id = p_clinic and s.sent_at >= v_lo and s.sent_at < v_hi),
  rec as (
    select count(*) as sends, count(distinct (x.patient_id, x.cycle_on)) as cycles,
           count(distinct (x.patient_id, x.cycle_on)) filter (where exists (
             select 1 from public.appointments a
              where a.patient_id = x.patient_id and a.clinic_id = p_clinic and a.type in ('consulta', 'retorno') and a.origin <> 'importacao'
                and a.situation not in ('faltou', 'cancelada_profissional', 'cancelada_paciente')
                and a.created_at > x.sent_at and a.created_at <= x.sent_at + interval '30 days')) as recovered
      from ret x where x.step_key in ('r0', 'r15', 'r30', 'r180'))
  select jsonb_build_object(
    'can_values', v_vals, 'from', coalesce(p_from, tot.first_day), 'to', coalesce(p_to, tot.last_day),
    'totals', jsonb_build_object('total', tot.total, 'realizada', tot.realizada, 'faltou', tot.faltou, 'cancelada_profissional', tot.cancel_pro, 'cancelada_paciente', tot.cancel_pac,
                 'a_vir', tot.a_vir, 'sem_desfecho', tot.sem_desfecho, 'em_consulta', tot.em_consulta, 'realizada_sem_servico', tot.sem_servico,
                 'no_show_rate', case when tot.realizada + tot.faltou > 0 then round(tot.faltou * 100.0 / (tot.realizada + tot.faltou), 1) end,
                 'cancel_rate', case when tot.total > 0 then round((tot.cancel_pro + tot.cancel_pac) * 100.0 / tot.total, 1) end,
                 'earned_cents', case when v_vals then tot.earned end, 'forecast_cents', case when v_vals then tot.forecast end),
    'indicators', (select jsonb_build_object(
        'consultas', t.consultas, 'primeiras', t.primeiras, 'retornos', t.retornos, 'sem_paciente', t.sem_paciente,
        'pacientes', f.pacientes, 'voltaram', f.voltaram, 'freq_1', f.f1, 'freq_2', f.f2, 'freq_3', f.f3,
        'return_rate', case when f.pacientes > 0 then round(f.voltaram * 100.0 / f.pacientes, 1) end,
        'median_days', (select m.median from med m),
        'revenue_cents', case when v_vals then t.revenue end,
        'revenue_no_value', case when v_vals then t.sem_valor end,
        'free_count', case when v_vals and t.com_valor > 0 then t.sem_cobranca end)
      from at_tot t, freq f),
    'messages', (select jsonb_build_object('sent', m.sent,
        'answered', case when (select count(*) from ret) > 0 then (select count(*) from ret where answered_at is not null) end,
        'return_cycles', r.cycles, 'recovered', case when r.sends > 0 then r.recovered end) from msg m, rec r),
    'by_weekday', coalesce((select jsonb_agg(x order by x.dow) from (select extract(dow from day)::int as dow, count(*) as total from att group by 1) x), '[]'::jsonb),
    'by_unit', coalesce((select jsonb_agg(x order by x.total desc, x.name, x.id::text) from (
        select unit_id as id, coalesce(max(unit_name), 'Sem local') as name, count(*) as total, count(*) filter (where situation = 'realizada' or (situation in ('agendada','confirmada','em_consulta') and not upcoming)) as consultas, count(*) filter (where situation in ('agendada','confirmada') and upcoming) as a_vir,
               count(*) filter (where situation = 'realizada') as realizada, count(*) filter (where situation = 'faltou') as faltou,
               count(*) filter (where situation = 'cancelada_profissional') as cancelada_profissional, count(*) filter (where situation = 'cancelada_paciente') as cancelada_paciente,
               case when v_vals then sum(price_cents) filter (where situation = 'realizada') end as earned_cents,
               case when v_vals then sum(price_cents) filter (where situation in ('agendada','confirmada') and upcoming) end as forecast_cents
          from b group by unit_id) x), '[]'::jsonb),
    'by_service', coalesce((select jsonb_agg(x order by x.total desc, x.name, x.id::text) from (
        select service_id as id, coalesce(max(service_name), 'Sem serviço') as name, count(*) as total, count(*) filter (where situation = 'realizada' or (situation in ('agendada','confirmada','em_consulta') and not upcoming)) as consultas, count(*) filter (where situation in ('agendada','confirmada') and upcoming) as a_vir,
               count(*) filter (where situation = 'realizada') as realizada, count(*) filter (where situation = 'faltou') as faltou,
               count(*) filter (where situation in ('cancelada_profissional','cancelada_paciente')) as canceladas,
               case when v_vals then sum(price_cents) filter (where situation = 'realizada') end as earned_cents
          from b group by service_id) x), '[]'::jsonb),
    'by_day', coalesce((select jsonb_agg(x order by x.day) from (
        select day, count(*) as total, count(*) filter (where situation = 'realizada' or (situation in ('agendada','confirmada','em_consulta') and not upcoming)) as consultas, count(*) filter (where situation in ('agendada','confirmada') and upcoming) as a_vir, count(*) filter (where situation = 'realizada') as realizada, count(*) filter (where situation = 'faltou') as faltou,
               count(*) filter (where situation in ('cancelada_profissional','cancelada_paciente')) as canceladas,
               case when v_vals then sum(price_cents) filter (where situation = 'realizada') end as earned_cents
          from b group by day) x), '[]'::jsonb)
  ) into r from tot;
  return r;
end $$;

revoke all on function public.ag_report_summary(uuid, date, date, uuid, uuid) from public, anon;
grant execute on function public.ag_report_summary(uuid, date, date, uuid, uuid) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261224310000', '20261224310000_c3428_e10_consultas_nas_tabelas.sql', 'Quadro #3428 E10: tabelas do relatorio com a mesma contagem de consultas do cartao.', 'C3428-E10')
on conflict (version) do nothing;
