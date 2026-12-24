-- Quadro #3428 · Entrega 10 · C22: consultas e estatísticas. NÃO APLICADA. Depois de 20261224220000.
-- O que muda:
--   1. Relatório da agenda sem o limite de 366 dias (datas nulas = todas), só com consultas e retornos (bloqueios, previsões
--      e "outros" saem) e com os indicadores: primeiras e retornos, pacientes, taxa de retorno, mediana até voltar,
--      frequência, dia da semana, retornos sem cobrança, receita estimada, mensagens e retornos recuperados.
--   2. A lista para download ganha profissional, pagamento e origem (pagamento e valor só para quem vê valores).
--   3. E-mail mensal com o link do relatório: opção de cada administrador, DESLIGADA; só para o e-mail dele; sem número
--      nem dado de paciente. Aplicar não envia nada: a rotina só olha quem ligou.
-- Definições: consulta = consulta ou retorno que já passou, sem falta nem cancelamento (inclui as sem desfecho).
--   Retorno = marcada como retorno ou com serviço de retorno; as demais contam como primeira.
--   Taxa de retorno = pacientes com 2 ou mais consultas ÷ pacientes atendidos no período.
-- Reversão: cron.unschedule('c3428-report-mail'); drop function public.ag_report_mail_save(uuid,boolean), public.ag_report_tools(uuid),
--   private.ag_report_mail_run(date), private.ag_report_is_admin(uuid,uuid); drop table public.ag_report_mails, public.ag_report_mail_prefs;
--   drop function private.ag_report_rows(uuid,date,date,uuid,uuid) e recriar as de 20261224110000 (rows), 20261210170000 (summary)
--   e 20261210180000 (list); delete from public.schema_migration_log where version = '20261224230000';

create index if not exists appointments_clinic_starts_report_idx on public.appointments (clinic_id, starts_at);
create index if not exists appointments_patient_created_idx on public.appointments (patient_id, created_at) where patient_id is not null;
create index if not exists communication_log_clinic_sent_idx on public.communication_log (clinic_id, created_at) where patient_id is not null and status = 'sent';
create index if not exists followup_sends_clinic_sent_idx on public.followup_sends (clinic_id, sent_at);

drop function if exists private.ag_report_rows(uuid, date, date, uuid, uuid);
create function private.ag_report_rows(p_clinic uuid, p_from date, p_to date, p_unit uuid, p_pro uuid)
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
     and (p_unit is null or a.unit_id = p_unit)
     and (p_pro is null or a.professional_id = p_pro)
$$;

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
        select unit_id as id, coalesce(max(unit_name), 'Sem local') as name, count(*) as total,
               count(*) filter (where situation = 'realizada') as realizada, count(*) filter (where situation = 'faltou') as faltou,
               count(*) filter (where situation = 'cancelada_profissional') as cancelada_profissional, count(*) filter (where situation = 'cancelada_paciente') as cancelada_paciente,
               case when v_vals then sum(price_cents) filter (where situation = 'realizada') end as earned_cents,
               case when v_vals then sum(price_cents) filter (where situation in ('agendada','confirmada') and upcoming) end as forecast_cents
          from b group by unit_id) x), '[]'::jsonb),
    'by_service', coalesce((select jsonb_agg(x order by x.total desc, x.name, x.id::text) from (
        select service_id as id, coalesce(max(service_name), 'Sem serviço') as name, count(*) as total,
               count(*) filter (where situation = 'realizada') as realizada, count(*) filter (where situation = 'faltou') as faltou,
               count(*) filter (where situation in ('cancelada_profissional','cancelada_paciente')) as canceladas,
               case when v_vals then sum(price_cents) filter (where situation = 'realizada') end as earned_cents
          from b group by service_id) x), '[]'::jsonb),
    'by_day', coalesce((select jsonb_agg(x order by x.day) from (
        select day, count(*) as total, count(*) filter (where situation = 'realizada') as realizada, count(*) filter (where situation = 'faltou') as faltou,
               count(*) filter (where situation in ('cancelada_profissional','cancelada_paciente')) as canceladas,
               case when v_vals then sum(price_cents) filter (where situation = 'realizada') end as earned_cents
          from b group by day) x), '[]'::jsonb)
  ) into r from tot;
  return r;
end $$;

-- Lista para download: nome do paciente, data, serviço, local, profissional, valor, pagamento, origem e situação (nada clínico).
create or replace function public.ag_report_list(p_clinic uuid, p_from date, p_to date, p_unit uuid default null, p_professional uuid default null, p_limit int default 20000) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_vals boolean; v_lim int := least(greatest(coalesce(p_limit, 20000), 1), 20000); r jsonb; v_n int;
begin
  if not private.ag_report_can_view(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if (p_from is null) <> (p_to is null) or p_to < p_from then raise exception 'INVALID_RANGE' using errcode = '22023'; end if;
  v_vals := private.ag_report_can_values(p_clinic);
  with x as materialized (
    select b.id, b.starts_at, coalesce(pp.full_name, rq.name, 'Paciente') as patient_name, coalesce(b.unit_name, 'Sem local') as unit_name,
           coalesce(b.service_name, 'Sem serviço') as service_name, coalesce(prp.full_name, 'Sem profissional') as professional_name,
           b.situation, b.upcoming, b.is_return,
           case when v_vals then b.price_cents end as value_cents,
           case when v_vals then b.payment_method end as payment_method,
           case when v_vals then b.payment_status end as payment_status,
           case when b.origin <> 'importacao' then b.origin
                when exists (select 1 from public.doctoralia_import_items di where di.kind = 'appointment' and di.target_id = b.id) then 'doctoralia'
                else 'planilha' end as origin
      from private.ag_report_rows(p_clinic, p_from, p_to, p_unit, p_professional) b
      left join public.patients pt on pt.id = b.patient_id left join public.profiles pp on pp.id = pt.profile_id
      left join public.professionals pr on pr.id = b.professional_id left join public.profiles prp on prp.id = pr.profile_id
      left join lateral (select q.name from public.ag_public_requests q where q.appointment_id = b.id and q.clinic_id = p_clinic limit 1) rq on true
     order by b.starts_at, b.id limit v_lim + 1
  ), cut as (select * from x order by starts_at, id limit v_lim)
  select (select count(*) from x), coalesce(jsonb_agg(to_jsonb(cut) order by cut.starts_at, cut.id), '[]'::jsonb) into v_n, r from cut;
  return jsonb_build_object('can_values', v_vals, 'truncated', v_n > v_lim, 'rows', r);
end $$;

-- ───────────────────────── E-mail mensal ao administrador (desligado)
create table if not exists public.ag_report_mail_prefs (
  professional_id uuid primary key references public.professionals(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
create table if not exists public.ag_report_mails (
  professional_id uuid not null references public.professionals(id) on delete cascade,
  month date not null,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (professional_id, month)
);
alter table public.ag_report_mail_prefs enable row level security;
alter table public.ag_report_mails enable row level security;
revoke all on public.ag_report_mail_prefs, public.ag_report_mails from public, anon, authenticated;

-- o perfil é dono ou admin ativo da clínica (vale também na rotina, sem usuário logado)
create or replace function private.ag_report_is_admin(p_clinic uuid, p_profile uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.clinics c where c.id = p_clinic and c.owner_profile_id = p_profile)
      or exists (select 1 from public.professionals pr where pr.clinic_id = p_clinic and pr.profile_id = p_profile
                   and pr.clinic_role = 'admin' and coalesce(pr.status, 'active') = 'active')
$$;

create or replace function public.ag_report_tools(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := private.current_profile_id(); v_prof uuid;
begin
  if not private.ag_report_can_view(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not private.is_clinic_admin(p_clinic) then return jsonb_build_object('is_admin', false); end if;
  select pr.id into v_prof from public.professionals pr where pr.clinic_id = p_clinic and pr.profile_id = v_me and coalesce(pr.status, 'active') = 'active' limit 1;
  return jsonb_build_object('is_admin', true, 'monthly', jsonb_build_object(
    'available', v_prof is not null,
    'enabled', coalesce((select p.enabled from public.ag_report_mail_prefs p where p.professional_id = v_prof), false),
    'email', (select nullif(btrim(coalesce(pf.email, '')), '') from public.profiles pf where pf.id = v_me),
    'clinic_email_enabled', coalesce((select s.email_enabled from public.clinic_comm_settings s where s.clinic_id = p_clinic), false)));
end $$;

create or replace function public.ag_report_mail_save(p_clinic uuid, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_prof uuid;
begin
  select pr.id into v_prof from public.professionals pr where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active' limit 1;
  if v_prof is null or not private.is_clinic_admin(p_clinic) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  insert into public.ag_report_mail_prefs (professional_id, clinic_id, enabled) values (v_prof, p_clinic, coalesce(p_enabled, false))
  on conflict (professional_id) do update set enabled = excluded.enabled, updated_at = now();
end $$;

create or replace function private.ag_report_mail_run(p_today date default null) returns int
language plpgsql security definer set search_path = '' as $$
declare r record; v_today date := coalesce(p_today, private.brt_date(now())); v_month date; v_n int := 0; v_rows int;
  v_names constant text[] := array['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
begin
  v_month := (date_trunc('month', v_today) - interval '1 month')::date;
  for r in
    select p.professional_id, p.clinic_id, lower(btrim(pf.email)) as email
      from public.ag_report_mail_prefs p
      join public.professionals pr on pr.id = p.professional_id and pr.clinic_id = p.clinic_id and coalesce(pr.status, 'active') = 'active'
      join public.profiles pf on pf.id = pr.profile_id
      join public.clinic_comm_settings s on s.clinic_id = p.clinic_id and s.email_enabled
     where p.enabled and private.clinic_is_operational(p.clinic_id) and nullif(btrim(coalesce(pf.email, '')), '') is not null
       and private.ag_report_is_admin(p.clinic_id, pr.profile_id)
  loop
    begin
      insert into public.ag_report_mails (professional_id, month, clinic_id) values (r.professional_id, v_month, r.clinic_id) on conflict do nothing;
      get diagnostics v_rows = row_count;
      continue when v_rows = 0;
      insert into public.communication_log (clinic_id, patient_id, channel, source, subject, body, to_email, status, administrative)
      values (r.clinic_id, null, 'email', 'auto', 'Relatório de consultas de ' || v_names[extract(month from v_month)::int],
        'Olá! O relatório de consultas de ' || v_names[extract(month from v_month)::int] || ' de ' || extract(year from v_month)::int
          || ' já pode ser visto e baixado no painel:' || E'\n\n' || 'https://app.vertexa.app.br/agenda/relatorios?periodo=mes_anterior'
          || E'\n\nPara parar de receber este aviso, desligue a opção na mesma tela.',
        r.email, 'pending', false);
      v_n := v_n + 1;
    exception when others then
      raise warning 'relatorio mensal: profissional % ignorado: %', r.professional_id, sqlerrm;
    end;
  end loop;
  return v_n;
end $$;

revoke all on function private.ag_report_rows(uuid, date, date, uuid, uuid), private.ag_report_is_admin(uuid, uuid), private.ag_report_mail_run(date) from public, anon, authenticated;
revoke all on function public.ag_report_summary(uuid, date, date, uuid, uuid), public.ag_report_list(uuid, date, date, uuid, uuid, int),
  public.ag_report_tools(uuid), public.ag_report_mail_save(uuid, boolean) from public, anon;
grant execute on function public.ag_report_summary(uuid, date, date, uuid, uuid), public.ag_report_list(uuid, date, date, uuid, uuid, int),
  public.ag_report_tools(uuid), public.ag_report_mail_save(uuid, boolean) to authenticated;

do $cron$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('c3428-report-mail', '0 11 1 * *', 'select private.ag_report_mail_run();');   -- dia 1, 8h de Brasília
  end if;
end $cron$;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261224230000', '20261224230000_c3428_e10_consultas_estatisticas.sql', 'Quadro #3428 E10 C22: indicadores de consultas, sem limite de periodo, e-mail mensal desligado.', 'C3428-E10')
on conflict (version) do nothing;
