-- =====================================================================================
-- Quadro #2280 · Entrega 1 — Expedições: base de dados + expedição individual (solo) + altitude.
--
-- Tabelas (RLS ligada, paciente só LÊ o que é da clínica dele / dele; toda escrita é por RPC SECURITY DEFINER, search_path fixo):
--   communities                  uma por clínica (kind='clinic'); base para a comunidade entre clínicas (cartão 2285: kind='network').
--   clinic_expedition_settings   Expedições ligadas ou não por clínica (desligado por padrão; só a Clínica Teste Hefesto vem ligada).
--   expeditions                  catálogo: clinic_id NULL = vale para todas as clínicas; clinic_id preenchido = só dessa clínica.
--   expedition_participants      paciente numa expedição (início, modo, status ativa/concluida/abandonada).
--   expedition_days              dia cumprido por participante (único por dia; +100 m, teto 100 m/dia).
--   community_profiles           apelido/avatar de comunidade, SEPARADO de qualquer dado de saúde.
--
-- DIA CUMPRIDO = a regra que o app já usa para a sequência (private.streak_walk, 20261101090000_wp_streak_planned_a):
--   pelo menos METADE das atividades previstas do dia (refeições do plano atual + suplementos + treinos do dia da semana);
--   sem nada previsto, vale qualquer registro de adesão; dia de descanso e dia perdoado NÃO são dia cumprido.
--   O servidor reaproveita o mesmo caminho que my_streak_summary usa para o campo `fulfilled` (20261101100000_wp_streak_summary_days).
--   Peso nunca vale metro; hidratação não entra na regra (igual à sequência); treino a mais não vale mais.
-- ALTITUDE = 100 m por DIA CUMPRIDO do paciente (dias distintos, em qualquer expedição) — teto de 100 m/dia por paciente.
--   Duas expedições no mesmo dia somam o dia nas duas (progresso de cada uma), mas a altitude do paciente sobe 100 m uma vez só.
-- NÍVEIS: Base 0 · Acampamento 1 300 · 2 1.000 · 3 2.000 · 4 4.000 · 5 6.000 · Cume 8.848 m.
--
-- Janela de datas (opcional): expedição de temporada tem window_start/window_end; todos sobem no mesmo calendário
-- (dia = hoje − window_start + 1); entra quem chega com a janela aberta. Sem janela, o dia 1 é o dia da entrada.
-- Reversão: drop das 4 funções public.*expedition*, das private.expedition_*, e das 6 tabelas (nessa ordem inversa).
-- =====================================================================================

-- ───────────────────────── Tabelas
create table if not exists public.communities (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'clinic' check (kind in ('clinic','network')),
  clinic_id uuid references public.clinics(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  constraint communities_clinic_requires_clinic check (kind <> 'clinic' or clinic_id is not null)
);
create unique index if not exists communities_one_per_clinic on public.communities (clinic_id) where kind = 'clinic';

create table if not exists public.clinic_expedition_settings (
  clinic_id uuid primary key references public.clinics(id) on delete cascade,
  enabled boolean not null default false,
  enabled_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.expeditions (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid references public.clinics(id) on delete cascade,      -- NULL = catálogo para todas as clínicas
  slug text not null check (slug ~ '^[a-z0-9-]+$'),
  title text not null,
  kind text not null check (kind in ('temporada','sempre','clinica','coletiva')),
  duration_days int not null check (duration_days between 1 and 366),
  window_start date,
  window_end date,
  mode text not null default 'ambos' check (mode in ('solo','cordada','ambos')),
  goal_meters int not null check (goal_meters > 0),
  season_label text,
  description text,
  cover_url text,
  sort_order int not null default 100,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint expeditions_window_pair check ((window_start is null) = (window_end is null)),
  constraint expeditions_window_order check (window_end is null or window_end >= window_start)
);
create unique index if not exists expeditions_slug_catalog on public.expeditions (slug) where clinic_id is null;
create unique index if not exists expeditions_slug_clinic on public.expeditions (clinic_id, slug) where clinic_id is not null;

create table if not exists public.expedition_participants (
  id uuid primary key default gen_random_uuid(),
  expedition_id uuid not null references public.expeditions(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  mode text not null default 'solo' check (mode in ('solo','cordada')),
  started_on date not null,
  status text not null default 'ativa' check (status in ('ativa','concluida','abandonada')),
  finished_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists expedition_participants_one_active on public.expedition_participants (expedition_id, patient_id) where status = 'ativa';
create index if not exists expedition_participants_patient_idx on public.expedition_participants (patient_id, status);

create table if not exists public.expedition_days (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.expedition_participants(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  day date not null,
  meters int not null check (meters between 0 and 100),               -- teto de 100 m por dia, também no banco
  created_at timestamptz not null default now(),
  unique (participant_id, day)
);
create index if not exists expedition_days_patient_idx on public.expedition_days (patient_id, day);

create table if not exists public.community_profiles (
  patient_id uuid primary key references public.patients(id) on delete cascade,
  community_id uuid references public.communities(id) on delete set null,
  nickname text check (nickname is null or char_length(btrim(nickname)) between 2 and 24),
  avatar_key text,
  accepts_invites boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ───────────────────────── Helpers privados (nunca expostos)
create or replace function private.expedition_day_meters() returns int language sql immutable set search_path = '' as $$ select 100 $$;

create or replace function private.expedition_patient_clinic() returns uuid language sql stable security definer set search_path = '' as $$
  select pt.clinic_id from public.patients pt where pt.profile_id = private.current_profile_id() limit 1
$$;

create or replace function private.expedition_enabled(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select s.enabled from public.clinic_expedition_settings s where s.clinic_id = p_clinic), false)
$$;

create or replace function private.expedition_level_info(p_alt int) returns jsonb language sql immutable set search_path = '' as $$
  with lv(idx, name, floor_m) as (values (0,'Base',0),(1,'Acampamento 1',300),(2,'Acampamento 2',1000),(3,'Acampamento 3',2000),
                                         (4,'Acampamento 4',4000),(5,'Acampamento 5',6000),(6,'Cume',8848)),
  cur as (select * from lv where floor_m <= greatest(coalesce(p_alt,0),0) order by floor_m desc limit 1),
  nxt as (select * from lv where floor_m > greatest(coalesce(p_alt,0),0) order by floor_m limit 1)
  select jsonb_build_object('index', cur.idx, 'name', cur.name, 'floor', cur.floor_m,
                            'next_name', nxt.name, 'next_floor', nxt.floor_m,
                            'remaining', nxt.floor_m - greatest(coalesce(p_alt,0),0))
  from cur left join nxt on true
$$;

-- Altitude = 100 m por dia distinto cumprido (máximo daquele dia entre as expedições), nunca a soma por expedição.
create or replace function private.expedition_altitude(p_patient uuid) returns int language sql stable security definer set search_path = '' as $$
  select coalesce(sum(m), 0)::int from (select max(d.meters) as m from public.expedition_days d where d.patient_id = p_patient group by d.day) x
$$;

-- Dia cumprido pela regra da sequência do app (ver cabeçalho): mesma conta do campo `fulfilled` de my_streak_summary.
create or replace function private.expedition_day_fulfilled(p_patient uuid, p_day date) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select f.ok from (
    select w.d, w.n > coalesce(lag(w.n) over (order by w.d desc), 0) as ok from private.streak_walk(p_patient) w
  ) f where f.d = p_day), false)
$$;

create or replace function private.ensure_clinic_community(p_clinic uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select c.id into v from public.communities c where c.kind = 'clinic' and c.clinic_id = p_clinic;
  if v is null then
    insert into public.communities (kind, clinic_id, name) select 'clinic', cl.id, cl.name from public.clinics cl where cl.id = p_clinic
      on conflict do nothing;
    select c.id into v from public.communities c where c.kind = 'clinic' and c.clinic_id = p_clinic;
  end if;
  return v;
end $$;

-- Dia 1 do calendário da expedição: janela da temporada, ou o dia da entrada.
create or replace function private.expedition_anchor(p_window_start date, p_started_on date) returns date language sql immutable set search_path = '' as $$
  select coalesce(p_window_start, p_started_on)
$$;

-- Encerra (concluida/abandonada) as subidas cujo calendário já acabou. Escreve só nas linhas do próprio paciente.
create or replace function private.expedition_settle(p_patient uuid) returns void language sql volatile security definer set search_path = '' as $$
  update public.expedition_participants p set
    status = case when coalesce((select sum(d.meters) from public.expedition_days d where d.participant_id = p.id), 0) >= e.goal_meters then 'concluida' else 'abandonada' end,
    finished_at = now()
  from public.expeditions e
  where e.id = p.expedition_id and p.patient_id = p_patient and p.status = 'ativa'
    and private.expedition_anchor(e.window_start, p.started_on) + e.duration_days - 1 < private.brt_date(now())
$$;

revoke all on function private.expedition_day_meters(), private.expedition_patient_clinic(), private.expedition_enabled(uuid), private.expedition_level_info(int),
  private.expedition_altitude(uuid), private.expedition_day_fulfilled(uuid, date), private.ensure_clinic_community(uuid),
  private.expedition_anchor(date, date), private.expedition_settle(uuid) from public, anon, authenticated;
-- As policies abaixo chamam estes dois como o próprio paciente (só devolvem a clínica dele e um sim/não de "ligada"):
grant execute on function private.expedition_patient_clinic(), private.expedition_enabled(uuid) to authenticated;

-- ───────────────────────── RLS: leitura só do que é do paciente; nenhuma escrita direta
alter table public.communities enable row level security;
alter table public.clinic_expedition_settings enable row level security;
alter table public.expeditions enable row level security;
alter table public.expedition_participants enable row level security;
alter table public.expedition_days enable row level security;
alter table public.community_profiles enable row level security;
revoke all on public.communities, public.clinic_expedition_settings, public.expeditions, public.expedition_participants,
  public.expedition_days, public.community_profiles from anon, authenticated;
grant select on public.communities, public.clinic_expedition_settings, public.expeditions, public.expedition_participants,
  public.expedition_days, public.community_profiles to authenticated;

drop policy if exists communities_select on public.communities;
create policy communities_select on public.communities for select to authenticated
  using (kind = 'clinic' and clinic_id = (select private.expedition_patient_clinic()));
drop policy if exists clinic_expedition_settings_select on public.clinic_expedition_settings;
create policy clinic_expedition_settings_select on public.clinic_expedition_settings for select to authenticated
  using (clinic_id = (select private.expedition_patient_clinic()));
drop policy if exists expeditions_select on public.expeditions;
create policy expeditions_select on public.expeditions for select to authenticated
  using (is_active and (clinic_id is null or clinic_id = (select private.expedition_patient_clinic())) and private.expedition_enabled((select private.expedition_patient_clinic())));
drop policy if exists expedition_participants_select on public.expedition_participants;
create policy expedition_participants_select on public.expedition_participants for select to authenticated
  using (patient_id = (select private.current_patient_id()));
drop policy if exists expedition_days_select on public.expedition_days;
create policy expedition_days_select on public.expedition_days for select to authenticated
  using (patient_id = (select private.current_patient_id()));
drop policy if exists community_profiles_select on public.community_profiles;
create policy community_profiles_select on public.community_profiles for select to authenticated
  using (patient_id = (select private.current_patient_id()));

-- ───────────────────────── RPC: hub (altitude, nível, subidas ativas, catálogo da clínica)
create or replace function public.my_expeditions_hub()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; v_today date := private.brt_date(now()); v_alt int; v_active jsonb; v_cat jsonb;
begin
  select pt.id, pt.clinic_id into v_pat, v_clinic from public.patients pt where pt.profile_id = private.current_profile_id() limit 1;
  if v_pat is null then return null; end if;
  if not private.expedition_enabled(v_clinic) then return jsonb_build_object('enabled', false); end if;
  perform private.expedition_settle(v_pat);
  v_alt := private.expedition_altitude(v_pat);

  select coalesce(jsonb_agg(a order by a_start desc), '[]'::jsonb) into v_active from (
    select p.started_on as a_start, jsonb_build_object(
      'participant_id', p.id, 'expedition_id', e.id, 'slug', e.slug, 'title', e.title, 'cover_url', e.cover_url, 'mode', p.mode,
      'day_index', greatest(1, least(e.duration_days, v_today - private.expedition_anchor(e.window_start, p.started_on) + 1)),
      'total_days', e.duration_days,
      'days_done', (select count(*) from public.expedition_days d where d.participant_id = p.id),
      'meters', coalesce((select sum(d.meters) from public.expedition_days d where d.participant_id = p.id), 0),
      'goal_meters', e.goal_meters,
      'today_claimed', exists (select 1 from public.expedition_days d where d.participant_id = p.id and d.day = v_today)
    ) as a
    from public.expedition_participants p join public.expeditions e on e.id = p.expedition_id
    where p.patient_id = v_pat and p.status = 'ativa'
  ) s;

  select coalesce(jsonb_agg(c order by c_sort, c_title), '[]'::jsonb) into v_cat from (
    select e.sort_order as c_sort, e.title as c_title, jsonb_build_object(
      'id', e.id, 'slug', e.slug, 'title', e.title, 'kind', e.kind, 'duration_days', e.duration_days, 'goal_meters', e.goal_meters,
      'mode', e.mode, 'window_start', e.window_start, 'window_end', e.window_end, 'season_label', e.season_label,
      'description', e.description, 'cover_url', e.cover_url, 'from_clinic', e.clinic_id is not null,
      'status', case when e.window_start is null then 'aberta' when v_today < e.window_start then 'em_breve' when v_today > e.window_end then 'encerrada' else 'aberta' end,
      'joined', exists (select 1 from public.expedition_participants p where p.expedition_id = e.id and p.patient_id = v_pat and p.status = 'ativa'),
      'climbing', (select count(*) from public.expedition_participants p where p.expedition_id = e.id and p.status = 'ativa')
    ) as c
    from public.expeditions e
    where e.is_active and (e.clinic_id is null or e.clinic_id = v_clinic)
      and (e.window_end is null or e.window_end >= v_today)
  ) s;

  return jsonb_build_object('enabled', true, 'altitude', v_alt, 'level', private.expedition_level_info(v_alt), 'active', v_active, 'catalog', v_cat);
end $$;

-- ───────────────────────── RPC: entrar numa expedição (nesta entrega só 'solo')
create or replace function public.join_expedition(p_expedition uuid, p_mode text default 'solo')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; v_today date := private.brt_date(now()); e public.expeditions%rowtype; v_id uuid;
begin
  select pt.id, pt.clinic_id into v_pat, v_clinic from public.patients pt where pt.profile_id = private.current_profile_id() limit 1;
  if v_pat is null then raise exception 'only patients join expeditions' using errcode = '42501', hint = 'NOT_PATIENT'; end if;
  if not private.expedition_enabled(v_clinic) then raise exception 'expeditions are not enabled for this clinic' using errcode = '42501', hint = 'EXPEDITIONS_OFF'; end if;
  if coalesce(p_mode, '') <> 'solo' then raise exception 'only solo mode is available in this release' using errcode = '22023', hint = 'MODE_NOT_AVAILABLE'; end if;
  select * into e from public.expeditions x where x.id = p_expedition and x.is_active;
  if not found then raise exception 'expedition not found' using errcode = 'P0002', hint = 'NOT_FOUND'; end if;
  if e.clinic_id is not null and e.clinic_id <> v_clinic then raise exception 'expedition belongs to another clinic' using errcode = '42501', hint = 'OTHER_CLINIC'; end if;
  if e.mode = 'cordada' then raise exception 'this expedition is cordada only' using errcode = '22023', hint = 'MODE_NOT_ALLOWED'; end if;
  if e.window_start is not null and (v_today < e.window_start or v_today > e.window_end) then raise exception 'expedition window is closed' using errcode = '22023', hint = 'NOT_OPEN'; end if;

  perform pg_advisory_xact_lock(hashtextextended('expedition_join:' || v_pat::text, 0));
  perform private.expedition_settle(v_pat);
  if exists (select 1 from public.expedition_participants p where p.expedition_id = e.id and p.patient_id = v_pat and p.status = 'ativa') then
    raise exception 'already climbing this expedition' using errcode = '23505', hint = 'ALREADY_JOINED';
  end if;
  perform private.ensure_clinic_community(v_clinic);
  insert into public.expedition_participants (expedition_id, patient_id, mode, started_on) values (e.id, v_pat, 'solo', v_today) returning id into v_id;
  return jsonb_build_object('participant_id', v_id, 'expedition_id', e.id, 'mode', 'solo', 'started_on', v_today, 'total_days', e.duration_days, 'goal_meters', e.goal_meters);
end $$;

-- ───────────────────────── RPC: o dia (tarefas do plano de hoje + se já cumpriu)
create or replace function public.expedition_today(p_expedition uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_pat uuid; v_clinic uuid; v_today date := private.brt_date(now()); v_dow int := extract(dow from private.brt_date(now()))::int;
  p public.expedition_participants%rowtype; e public.expeditions%rowtype;
  v_tasks jsonb; v_planned int; v_done int; v_wk_done int; v_np uuid; v_wp uuid; v_alt int; v_meters int; v_fulfilled boolean; v_claimed boolean;
begin
  select pt.id, pt.clinic_id into v_pat, v_clinic from public.patients pt where pt.profile_id = private.current_profile_id() limit 1;
  if v_pat is null then return null; end if;
  if not private.expedition_enabled(v_clinic) then raise exception 'expeditions are not enabled for this clinic' using errcode = '42501', hint = 'EXPEDITIONS_OFF'; end if;
  select * into p from public.expedition_participants x where x.expedition_id = p_expedition and x.patient_id = v_pat and x.status = 'ativa';
  if not found then raise exception 'not climbing this expedition' using errcode = 'P0002', hint = 'NOT_PARTICIPATING'; end if;
  select * into e from public.expeditions x where x.id = p_expedition;

  select id into v_np from public.nutrition_plans where patient_id = v_pat order by created_at desc limit 1;
  select id into v_wp from public.workout_plans where patient_id = v_pat order by created_at desc limit 1;
  select count(*)::int into v_wk_done from public.activity_events ev where ev.patient_id = v_pat and ev.type = 'workout_checked' and private.brt_date(ev.created_at) = v_today;

  with wk as (
    select w.id, w.name, w.estimated_minutes, row_number() over (order by w.letter, w.name) as rn
    from public.workouts w where w.workout_plan_id = v_wp and w.day_index = v_dow
  ), tasks as (
    select 1 as g, rn::int as o, jsonb_build_object('kind','workout','id',id,'title',name,'detail', case when estimated_minutes is not null then 'do seu plano · cerca de ' || estimated_minutes || ' min' else 'do seu plano' end,
           'done', rn <= v_wk_done) as t from wk
    union all
    select 2, coalesce(m.order_index, 0), jsonb_build_object('kind','meal','id',m.id,'title',m.name,'detail', coalesce(m.time, ''),
           'done', exists (select 1 from public.meal_logs ml where ml.patient_id = v_pat and ml.meal_id = m.id and ml.consumed_on = v_today))
      from public.meals m where m.nutrition_plan_id = v_np
    union all
    select 3, s.order_index, jsonb_build_object('kind','supplement','id',s.id,'title',s.name,'detail', coalesce(s.dose, ''),
           'done', exists (select 1 from public.supplement_intakes si where si.patient_id = v_pat and si.supplement_id = s.id and si.taken_on = v_today))
      from public.supplements s where s.patient_id = v_pat and private.brt_date(s.created_at) <= v_today
  )
  select coalesce(jsonb_agg(t order by g, o), '[]'::jsonb), count(*)::int, (count(*) filter (where (t->>'done')::boolean))::int
    into v_tasks, v_planned, v_done from tasks;

  v_fulfilled := private.expedition_day_fulfilled(v_pat, v_today);
  v_claimed := exists (select 1 from public.expedition_days d where d.participant_id = p.id and d.day = v_today);
  v_alt := private.expedition_altitude(v_pat);
  select coalesce(sum(d.meters), 0)::int into v_meters from public.expedition_days d where d.participant_id = p.id;

  return jsonb_build_object(
    'expedition_id', e.id, 'title', e.title, 'slug', e.slug, 'cover_url', e.cover_url, 'participant_id', p.id,
    'date', v_today,
    'day_index', greatest(1, least(e.duration_days, v_today - private.expedition_anchor(e.window_start, p.started_on) + 1)),
    'total_days', e.duration_days, 'goal_meters', e.goal_meters, 'meters', v_meters,
    'day_meters', private.expedition_day_meters(),
    'tasks', v_tasks, 'planned', v_planned, 'done_count', v_done,
    'fallback_rule', v_planned = 0,                       -- nada previsto: vale qualquer registro de adesão (regra da sequência)
    'fulfilled', v_fulfilled, 'claimed', v_claimed,
    'altitude', v_alt, 'level', private.expedition_level_info(v_alt));
end $$;

-- ───────────────────────── RPC: confirmar o dia cumprido (idempotente; o servidor decide, nunca o front)
create or replace function public.claim_expedition_day(p_expedition uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pat uuid; v_clinic uuid; v_today date := private.brt_date(now()); p public.expedition_participants%rowtype; e public.expeditions%rowtype;
  v_alt_from int; v_alt_to int; v_m_from int; v_m_to int; v_gain int := 0; v_new boolean := false; v_id uuid; v_done boolean := false;
begin
  select pt.id, pt.clinic_id into v_pat, v_clinic from public.patients pt where pt.profile_id = private.current_profile_id() limit 1;
  if v_pat is null then raise exception 'only patients climb expeditions' using errcode = '42501', hint = 'NOT_PATIENT'; end if;
  if not private.expedition_enabled(v_clinic) then raise exception 'expeditions are not enabled for this clinic' using errcode = '42501', hint = 'EXPEDITIONS_OFF'; end if;

  perform pg_advisory_xact_lock(hashtextextended('expedition_claim:' || v_pat::text, 0));
  perform private.expedition_settle(v_pat);
  select * into p from public.expedition_participants x where x.expedition_id = p_expedition and x.patient_id = v_pat and x.status = 'ativa';
  if not found then raise exception 'not climbing this expedition' using errcode = 'P0002', hint = 'NOT_PARTICIPATING'; end if;
  select * into e from public.expeditions x where x.id = p_expedition;
  if e.window_end is not null and v_today > e.window_end then raise exception 'expedition window is closed' using errcode = '22023', hint = 'NOT_OPEN'; end if;

  v_alt_from := private.expedition_altitude(v_pat);
  select coalesce(sum(d.meters), 0)::int into v_m_from from public.expedition_days d where d.participant_id = p.id;

  if private.expedition_day_fulfilled(v_pat, v_today) then
    insert into public.expedition_days (participant_id, patient_id, day, meters) values (p.id, v_pat, v_today, private.expedition_day_meters())
      on conflict (participant_id, day) do nothing returning id into v_id;
    v_new := v_id is not null;
  end if;

  v_alt_to := private.expedition_altitude(v_pat);
  select coalesce(sum(d.meters), 0)::int into v_m_to from public.expedition_days d where d.participant_id = p.id;
  v_gain := v_alt_to - v_alt_from;
  if v_m_to >= e.goal_meters and p.status = 'ativa' then
    update public.expedition_participants set status = 'concluida', finished_at = now() where id = p.id; v_done := true;
  end if;

  return jsonb_build_object(
    'fulfilled', private.expedition_day_fulfilled(v_pat, v_today),
    'claimed', exists (select 1 from public.expedition_days d where d.participant_id = p.id and d.day = v_today),
    'new', v_new, 'gained', v_gain,
    'altitude_from', v_alt_from, 'altitude_to', v_alt_to,
    'expedition_meters_from', v_m_from, 'expedition_meters_to', v_m_to, 'goal_meters', e.goal_meters,
    'level_from', private.expedition_level_info(v_alt_from), 'level_to', private.expedition_level_info(v_alt_to),
    'level_up', (private.expedition_level_info(v_alt_to)->>'index')::int > (private.expedition_level_info(v_alt_from)->>'index')::int,
    'expedition_completed', v_done);
end $$;

revoke all on function public.my_expeditions_hub(), public.join_expedition(uuid, text), public.expedition_today(uuid), public.claim_expedition_day(uuid) from public, anon;
grant execute on function public.my_expeditions_hub(), public.join_expedition(uuid, text), public.expedition_today(uuid), public.claim_expedition_day(uuid) to authenticated;

-- ───────────────────────── Seed: uma comunidade por clínica + catálogo das 17 expedições + liga só a Clínica Teste Hefesto (QA)
insert into public.communities (kind, clinic_id, name) select 'clinic', c.id, c.name from public.clinics c on conflict do nothing;

insert into public.clinic_expedition_settings (clinic_id, enabled, enabled_at)
select c.id, true, now() from public.clinics c where c.id = '0772a4aa-bf03-482b-8512-ea6557f06a04'
on conflict (clinic_id) do update set enabled = true, enabled_at = coalesce(public.clinic_expedition_settings.enabled_at, now()), updated_at = now();

-- Janelas: próxima ocorrência de cada temporada (a Natal atual é a de 2026). Renovar a cada ano pelo painel (Entrega 5).
-- Cume Coletivo e as de cordada (Mães, Pais) só abrem para quem sobe sozinho nas próximas entregas (modo 'cordada').
insert into public.expeditions (clinic_id, slug, title, kind, duration_days, window_start, window_end, mode, goal_meters, season_label, description, cover_url, sort_order) values
 (null,'natal','Expedição Natal','temporada',24,'2026-12-01','2026-12-24','ambos',2400,'1 a 24/12','Suba até o cume do Natal: um dia cumprido por vez, até 24 dias.','/expeditions/natal.webp',10),
 (null,'ano-novo','Expedição Ano Novo','temporada',21,'2027-01-01','2027-01-21','ambos',2100,'jan · 21 dias','Comece o ano subindo: 21 dias para firmar a rotina.','/expeditions/ano-novo.webp',20),
 (null,'verao','Expedição Verão','temporada',30,'2027-01-01','2027-02-28','ambos',3000,'jan e fev · 30 dias','Trinta dias de verão, um metro de cada vez.','/expeditions/verao.webp',30),
 (null,'carnaval','Expedição Carnaval','temporada',15,'2027-02-01','2027-02-28','ambos',1500,'fev · 15 dias','Quinze dias para chegar bem até o Carnaval.','/expeditions/carnaval.webp',40),
 (null,'pascoa','Expedição Páscoa','temporada',21,'2027-03-01','2027-04-30','ambos',2100,'mar e abr · 21 dias','Vinte e um dias de trilha até a Páscoa.','/expeditions/pascoa.webp',50),
 (null,'maes','Expedição Mães','temporada',15,'2027-05-01','2027-05-31','cordada',1500,'mai · 15 dias em cordada','Quinze dias em cordada, em homenagem às mães.','/expeditions/maes.webp',60),
 (null,'junina','Expedição Junina','temporada',21,'2027-06-01','2027-06-30','ambos',2100,'jun · 21 dias','Vinte e um dias de trilha no clima das festas juninas.','/expeditions/junina.webp',70),
 (null,'inverno','Expedição Inverno','temporada',21,'2027-07-01','2027-07-31','ambos',2100,'jul · 21 dias','Subir no frio: 21 dias para manter o ritmo.','/expeditions/inverno.webp',80),
 (null,'pais','Expedição Pais','temporada',15,'2027-08-01','2027-08-31','cordada',1500,'ago · 15 dias em cordada','Quinze dias em cordada, em homenagem aos pais.','/expeditions/pais.webp',90),
 (null,'primavera','Expedição Primavera','temporada',21,'2027-09-01','2027-09-30','ambos',2100,'set · 21 dias','A primavera chegou: 21 dias de subida.','/expeditions/primavera.webp',100),
 (null,'outubro-rosa','Expedição Outubro Rosa','temporada',31,'2027-10-01','2027-10-31','ambos',3100,'out · 31 dias','O mês todo de cuidado, um dia cumprido por vez.','/expeditions/outubro-rosa.webp',110),
 (null,'novembro-azul','Expedição Novembro Azul','temporada',30,'2027-11-01','2027-11-30','ambos',3000,'nov · 30 dias','Trinta dias de cuidado com a saúde.','/expeditions/novembro-azul.webp',120),
 (null,'primeira-trilha','Primeira Trilha','sempre',7,null,null,'solo',700,'7 dias · solo','Sua primeira subida: sete dias para sentir o caminho.','/expeditions/primeira-trilha.webp',200),
 (null,'habito-21','Hábito 21','sempre',21,null,null,'ambos',2100,'21 dias · solo ou cordada','Vinte e um dias para transformar o plano em hábito.','/expeditions/habito-21.webp',210),
 (null,'expedicao-30','Expedição 30','sempre',30,null,null,'ambos',3000,'30 dias · solo ou cordada','Trinta dias de subida firme.','/expeditions/expedicao-30.webp',220),
 (null,'recomeco','Recomeço','sempre',7,null,null,'solo',700,'7 dias · para voltar à trilha','Voltar de uma pausa: sete dias para retomar o ritmo.','/expeditions/recomeco.webp',230),
 (null,'cume-coletivo','Cume Coletivo','coletiva',30,null,null,'cordada',8848,'o mês todo · a clínica inteira','A clínica inteira rumo aos 8.848 m.','/expeditions/cume-coletivo.webp',300)
on conflict do nothing;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261203100000','20261203100000_c2280_e1_expedicoes_base.sql','C2280-E1: Expedições (comunidade por clínica, catálogo, expedição solo, dia cumprido pela regra da sequência, altitude e níveis).','C2280-E1');
