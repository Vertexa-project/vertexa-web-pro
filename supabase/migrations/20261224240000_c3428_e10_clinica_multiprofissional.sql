-- =====================================================================================
-- Quadro #3428 · Entrega 10 · C23 (clínica multiprofissional). Parte 1 de 2: só ACRESCENTA.
-- O que muda:
--   1) Salas por local (public.clinic_rooms): só o administrador cria, renomeia e desativa. Compromisso ganha appointments.room_id (opcional);
--      a sala precisa ser da clínica e do local; aviso de sala ocupada (não impede salvar).
--   2) public.ag_appointment_money: valor e pagamento das consultas, só para quem pode ver (dono/administrador, gestor, financeiro, recepção e o próprio profissional).
--   3) public.fin_month_summary: resumo do mês por profissional com o MESMO modelo do painel financeiro (private.dash_*), sem paciente.
--      Profissional sem papel financeiro recebe só a própria linha.
-- Não liga nem envia nada. Depende de 20261116100000 (painel), 20261204170000 (agenda) e 20261224120000.
-- Ordem: aplicar ESTA antes de publicar o painel; a 20261224241000 só DEPOIS de o painel novo estar no ar.
-- Reversão: drop function public.fin_month_summary(uuid, text), private.fin_month_pros(uuid, date, date, text, uuid[], boolean, uuid[]), private.fin_range_min(tstzmultirange),
--   public.ag_appointment_money(uuid, timestamptz, timestamptz), public.ag_room_busy(uuid, uuid, timestamptz[], timestamptz[], uuid), public.ag_list_rooms(uuid),
--   public.ag_save_room(uuid, uuid, uuid, text, boolean); drop trigger trg_appointments_room on public.appointments; drop function private.tg_appointments_room();
--   alter table public.appointments drop column room_id; drop table public.clinic_rooms;
--   (private.ag_money_visible é usada pela 20261224241000: reverter aquela antes).
-- =====================================================================================

-- ───────────────────────── 1) Salas
create table if not exists public.clinic_rooms (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  unit_id uuid not null references public.clinic_units(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  is_active boolean not null default true,
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists clinic_rooms_name_uq on public.clinic_rooms (unit_id, lower(btrim(name)));
create index if not exists clinic_rooms_clinic_idx on public.clinic_rooms (clinic_id);
alter table public.clinic_rooms enable row level security;
revoke all on public.clinic_rooms from public, anon, authenticated;   -- leitura e escrita só pelas funções abaixo

alter table public.appointments add column if not exists room_id uuid references public.clinic_rooms(id) on delete set null;
grant update (room_id) on public.appointments to authenticated;
create index if not exists appointments_room_idx on public.appointments (room_id, starts_at) where room_id is not null;

create or replace function private.tg_appointments_room() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.clinic_rooms;
begin
  if new.room_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.room_id is not distinct from old.room_id and new.unit_id is not distinct from old.unit_id and new.clinic_id = old.clinic_id then return new; end if;
  select * into r from public.clinic_rooms where id = new.room_id;
  if r.id is null or r.clinic_id <> new.clinic_id then raise exception 'INVALID_ROOM' using errcode = '22023'; end if;
  if (tg_op = 'INSERT' or new.room_id is distinct from old.room_id) and not r.is_active then raise exception 'INVALID_ROOM' using errcode = '22023'; end if;
  if new.unit_id is null then
    new.unit_id := r.unit_id;
  elsif new.unit_id <> r.unit_id then
    -- mudou só o local (remarcação): a sala antiga sai; escolher sala de outro local é erro
    if tg_op = 'UPDATE' and new.room_id is not distinct from old.room_id then new.room_id := null; else raise exception 'INVALID_ROOM' using errcode = '22023'; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_appointments_room on public.appointments;
create trigger trg_appointments_room before insert or update of room_id, unit_id, clinic_id on public.appointments
  for each row execute function private.tg_appointments_room();

create or replace function public.ag_list_rooms(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.ag_can_schedule(p_clinic) or private.is_clinic_admin(p_clinic)) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'unit_id', r.unit_id, 'name', r.name, 'is_active', r.is_active) order by lower(r.name), r.id)
                     from public.clinic_rooms r where r.clinic_id = p_clinic), '[]'::jsonb);
end $$;

create or replace function public.ag_save_room(p_clinic uuid, p_id uuid, p_unit uuid, p_name text, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_name text := btrim(coalesce(p_name, '')); v_id uuid := p_id;
begin
  if not private.is_clinic_admin(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(v_name) not between 1 and 60 then raise exception 'ROOM_NAME' using errcode = '22023'; end if;
  begin
    if v_id is null then
      if not exists (select 1 from public.clinic_units u where u.id = p_unit and u.clinic_id = p_clinic) then raise exception 'INVALID_ROOM' using errcode = '22023'; end if;
      insert into public.clinic_rooms (clinic_id, unit_id, name, is_active, created_by_profile_id)
      values (p_clinic, p_unit, v_name, coalesce(p_active, true), private.current_profile_id()) returning id into v_id;
    else
      -- o local da sala não muda: os compromissos já marcados continuam coerentes
      update public.clinic_rooms set name = v_name, is_active = coalesce(p_active, true), updated_at = now() where id = v_id and clinic_id = p_clinic;
      if not found then raise exception 'ROOM_NOT_FOUND' using errcode = 'P0002'; end if;
    end if;
  exception when unique_violation then
    raise exception 'ROOM_DUPLICATE' using errcode = '23505';
  end;
  return v_id;
end $$;

-- Sala ocupada nos horários pedidos (o primeiro e as repetições). Sem nome de paciente.
create or replace function public.ag_room_busy(p_clinic uuid, p_room uuid, p_starts timestamptz[], p_ends timestamptz[], p_exclude uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.ag_can_schedule(p_clinic) or private.is_clinic_admin(p_clinic)) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('starts_at', a.starts_at, 'ends_at', a.ends_at, 'professional_name', pf.full_name) order by a.starts_at, a.id)
      from public.appointments a
      left join public.professionals pr on pr.id = a.professional_id left join public.profiles pf on pf.id = pr.profile_id
     where a.clinic_id = p_clinic and a.room_id = p_room and a.id is distinct from p_exclude
       and coalesce(a.situation, 'agendada') not in ('cancelada_profissional', 'cancelada_paciente')
       and exists (select 1 from unnest(p_starts, p_ends) as s(f, t)
                    where a.starts_at < coalesce(s.t, s.f + interval '60 minutes') and coalesce(a.ends_at, a.starts_at + interval '60 minutes') > s.f
                      and a.starts_at > s.f - interval '1 day')), '[]'::jsonb);
end $$;

-- ───────────────────────── 2) Quem vê o dinheiro de uma consulta
create or replace function private.ag_money_visible(p_clinic uuid, p_pro uuid, p_patient uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_clinic_admin(p_clinic)
      or private.fin_has_role(p_clinic, array['gestor', 'financeiro', 'recepcao'])
      or (p_pro is not null and private.owns_professional(p_pro))
      or (p_pro is null and p_patient is not null and private.is_common_professional_of_patient(p_patient))
$$;

create or replace function public.ag_appointment_money(p_clinic uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_all boolean; v_self uuid[];
begin
  if p_clinic is null or not private.is_clinic_member(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  v_all := private.is_clinic_admin(p_clinic) or private.fin_has_role(p_clinic, array['gestor', 'financeiro', 'recepcao']);
  select coalesce(array_agg(pr.id), '{}') into v_self from public.professionals pr where pr.clinic_id = p_clinic and private.owns_professional(pr.id);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'price_cents', a.price_cents, 'payment_method', a.payment_method, 'payment_status', a.payment_status))
      from public.appointments a
     where a.clinic_id = p_clinic and a.starts_at >= p_from and a.starts_at < p_to
       and (v_all or a.professional_id = any (v_self)
            or (a.professional_id is null and a.patient_id is not null and private.is_common_professional_of_patient(a.patient_id)))), '[]'::jsonb);
end $$;

-- ───────────────────────── 3) Resumo do mês por profissional
create or replace function private.fin_range_min(m tstzmultirange) returns numeric
language sql immutable set search_path = '' as $$
  select coalesce(sum(extract(epoch from (upper(r) - lower(r)))), 0) / 60 from unnest(m) r
$$;

-- p_ids nulo = todos. Receita, material e repasse: as mesmas definições do painel (private.dash_*). Consultas e ocupação: agenda.
create or replace function private.fin_month_pros(p_clinic uuid, p_from date, p_to date, p_period text, p_units uuid[], p_all boolean, p_ids uuid[])
returns table (professional_id uuid, consultas bigint, revenue_cents bigint, material_cents bigint, repasse_cents bigint, repasse_source text, available_min bigint, booked_min bigint)
language sql stable security definer set search_path = '' as $$
  with ap as (
    select a.professional_id as pid, (a.starts_at at time zone 'America/Sao_Paulo')::date as day, a.starts_at,
           greatest(coalesce(a.ends_at, a.starts_at + interval '60 minutes'), a.starts_at) as ends_at, coalesce(a.situation, 'agendada') as sit
      from public.appointments a
     where a.clinic_id = p_clinic and a.professional_id is not null and (p_ids is null or a.professional_id = any (p_ids))
       and a.starts_at >= private.dash_ts(p_from) and a.starts_at < private.dash_ts(p_to + 1) and (p_all or a.unit_id = any (p_units))),
  days as (select d::date as day from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d),
  band as (
    select b.professional_id as pid, d.day,
           range_agg(tstzrange((d.day + b.start_time) at time zone 'America/Sao_Paulo', (d.day + b.end_time) at time zone 'America/Sao_Paulo')) as m
      from public.ag_availability b join days d on extract(isodow from d.day) = b.weekday
     where b.clinic_id = p_clinic and b.is_active and (p_ids is null or b.professional_id = any (p_ids)) and (p_all or b.unit_id is null or b.unit_id = any (p_units))
     group by 1, 2),
  blk as materialized (
    select x.professional_id as pid, tstzrange(x.starts_at, x.ends_at) as r from public.ag_blocks x
     where x.clinic_id = p_clinic and x.starts_at < private.dash_ts(p_to + 1) and x.ends_at > private.dash_ts(p_from)),
  free as (
    select f.pid, f.day, f.m - coalesce((select range_agg(k.r) from blk k
             where (k.pid is null or k.pid = f.pid) and k.r && tstzrange(private.dash_ts(f.day), private.dash_ts(f.day + 1))), '{}'::tstzmultirange) as m
      from band f),
  busy as (select pid, day, range_agg(tstzrange(starts_at, ends_at)) as m from ap where sit not in ('cancelada_profissional', 'cancelada_paciente') group by 1, 2),
  occ as (
    select f.pid, sum(private.fin_range_min(f.m)) as av, sum(private.fin_range_min(f.m * coalesce(b.m, '{}'::tstzmultirange))) as bk
      from free f left join busy b on b.pid = f.pid and b.day = f.day group by 1),
  done as (select pid, count(*) as n from ap where sit = 'realizada' group by 1),
  fin as (
    select p.professional_id as pid, coalesce(sum(coalesce(a.base_value_cents, 0)), 0)::bigint as rev, coalesce(sum(a.material_cost_cents), 0)::bigint as mat
      from private.dash_appts(p_clinic, p_from, p_to, p_units) a
      join public.fin_appointment_participants p on p.appointment_id = a.id and p.role = 'responsavel'
     where p_ids is null or p.professional_id = any (p_ids) group by 1),
  rep as (select d.professional_id as pid, d.amount_cents, d.source from private.dash_repasse(p_clinic, p_period, p_units, p_all) d where p_ids is null or d.professional_id = any (p_ids)),
  ids as (select pid from occ union select pid from done union select pid from fin union select pid from rep union select pid from ap)
  select i.pid, coalesce(done.n, 0)::bigint, coalesce(fin.rev, 0)::bigint, coalesce(fin.mat, 0)::bigint, coalesce(rep.amount_cents, 0)::bigint, rep.source,
         round(coalesce(occ.av, 0))::bigint, round(coalesce(occ.bk, 0))::bigint
    from ids i left join occ on occ.pid = i.pid left join done on done.pid = i.pid left join fin on fin.pid = i.pid left join rep on rep.pid = i.pid
$$;

create or replace function public.fin_month_summary(p_clinic uuid, p_period text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_period text := private.dash_period(p_period); v_from date; v_to date; v_prev text; v_pfrom date; v_pto date;
  v_units uuid[]; v_all boolean; v_clinic_scope boolean; v_self uuid[]; v_clinic jsonb; v_pros jsonb;
begin
  if p_clinic is null or not private.is_clinic_member(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  v_from := (v_period || '-01')::date; v_to := (v_from + interval '1 month - 1 day')::date;
  v_pfrom := (v_from - interval '1 month')::date; v_pto := v_from - 1; v_prev := to_char(v_pfrom, 'YYYY-MM');
  v_clinic_scope := private.fin_can(p_clinic, 'dash', null, false)
    or exists (select 1 from public.clinic_units u where u.clinic_id = p_clinic and private.fin_can(p_clinic, 'dash', u.id, false));
  if v_clinic_scope then
    select * into v_units, v_all from private.dash_scope(p_clinic, null);
  else
    -- profissional: só a própria linha, nunca o total da clínica
    if not private.appt_is_pro(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
    select coalesce(array_agg(pr.id), '{}') into v_self from public.professionals pr where pr.clinic_id = p_clinic and private.owns_professional(pr.id);
    select coalesce(array_agg(u.id), '{}') into v_units from public.clinic_units u where u.clinic_id = p_clinic;
    v_all := true;
  end if;

  with cur as materialized (select * from private.fin_month_pros(p_clinic, v_from, v_to, v_period, v_units, v_all, v_self)),
       prv as materialized (select * from private.fin_month_pros(p_clinic, v_pfrom, v_pto, v_prev, v_units, v_all, v_self)),
       ids as (
         select professional_id as id from cur union select professional_id from prv
         union select pr.id from public.professionals pr where pr.clinic_id = p_clinic and private.ag_is_clinical(pr.id) and (v_self is null or pr.id = any (v_self)))
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', coalesce(pf.full_name, 'Profissional'),
           'current', coalesce(to_jsonb(c) - 'professional_id', '{}'::jsonb), 'previous', coalesce(to_jsonb(p) - 'professional_id', '{}'::jsonb)) order by pf.full_name, i.id), '[]'::jsonb)
    into v_pros
    from ids i left join cur c on c.professional_id = i.id left join prv p on p.professional_id = i.id
    left join public.professionals pr on pr.id = i.id left join public.profiles pf on pf.id = pr.profile_id;

  if v_clinic_scope then
    select jsonb_object_agg(x.k, private.dash_figures(p_clinic, x.period, v_units, v_all)
             || jsonb_build_object('consultas', (select count(*) from public.appointments a where a.clinic_id = p_clinic and a.situation = 'realizada'
                  and a.starts_at >= private.dash_ts(x.f) and a.starts_at < private.dash_ts(x.t + 1) and (v_all or a.unit_id = any (v_units)))))
      into v_clinic
      from (values ('current', v_period, v_from, v_to), ('previous', v_prev, v_pfrom, v_pto)) as x(k, period, f, t);
  end if;

  return jsonb_build_object('period', v_period, 'previous_period', v_prev, 'today', private.fin_today(), 'scope', case when v_clinic_scope then 'clinic' else 'own' end,
    'all_units', v_all, 'clinic', v_clinic, 'professionals', v_pros);
end $$;

revoke all on function private.tg_appointments_room(), private.fin_range_min(tstzmultirange), private.fin_month_pros(uuid, date, date, text, uuid[], boolean, uuid[]) from public, anon, authenticated;
revoke all on function private.ag_money_visible(uuid, uuid, uuid) from public, anon;
grant execute on function private.ag_money_visible(uuid, uuid, uuid) to authenticated;
revoke all on function public.ag_list_rooms(uuid), public.ag_save_room(uuid, uuid, uuid, text, boolean), public.ag_room_busy(uuid, uuid, timestamptz[], timestamptz[], uuid),
  public.ag_appointment_money(uuid, timestamptz, timestamptz), public.fin_month_summary(uuid, text) from public, anon, authenticated;
grant execute on function public.ag_list_rooms(uuid), public.ag_save_room(uuid, uuid, uuid, text, boolean), public.ag_room_busy(uuid, uuid, timestamptz[], timestamptz[], uuid),
  public.ag_appointment_money(uuid, timestamptz, timestamptz), public.fin_month_summary(uuid, text) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261224240000', '20261224240000_c3428_e10_clinica_multiprofissional.sql',
  'Quadro #3428 E10 C23: salas por local e sala no compromisso, valor da consulta por funcao e resumo do mes por profissional. So acrescenta.', 'C3428-E10')
on conflict (version) do nothing;
