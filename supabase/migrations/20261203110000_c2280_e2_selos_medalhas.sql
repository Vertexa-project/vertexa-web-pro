-- =====================================================================================
-- Quadro #2280 · Entrega 2 — Selos (Passaporte) e Medalhas, concedidos pelo SERVIDOR.
--
-- Fonte das regras: catalogo.json + PDF "Vertexa · Medalhas e Selos" do cliente (23 selos, 24 medalhas em 4 níveis).
--
-- Tabela public.expedition_achievements (o paciente só LÊ as próprias; toda escrita é de private.expedition_award):
--   (patient_id, kind selo|medalha, key = id do catálogo, nivel, conquistado_em, visto_em) + bonus_meters (só medalha).
--   Único por paciente+key+nivel: confirmar de novo nunca duplica. Selo tem nivel 0; medalha 1..4 (Trilha/Altitude/Cume/Lendário).
--   (A tabela antiga public.achievements/patient_achievements é de outro sistema e não é tocada.)
--
-- BÔNUS DE ALTITUDE DAS MEDALHAS (PDF): Trilha +100 m · Altitude +300 m · Cume +600 m · Lendário +1.000 m.
--   O teto de 100 m POR DIA (expedition_days.meters <= 100) continua valendo e NÃO é tocado: o bônus fica em
--   expedition_achievements.bonus_meters (uma vez por medalha, quando é conquistada) e é somado só na altitude TOTAL do paciente:
--     altitude total = 100 m por dia cumprido (private.expedition_altitude_days) + soma dos bônus das medalhas.
--   O bônus NÃO conta nos metros de uma expedição (meta de cada subida segue 100 m × dias) e NÃO vale para "Mil Metros"
--   (regra do cliente: 10 dias cumpridos). Níveis/acampamentos e o selo Everest leem a altitude total.
--   private.expedition_altitude passa a devolver a altitude total; os campos do hub/dia seguem os mesmos nomes.
--
-- O QUE O SERVIDOR CONCEDE (14 medalhas, 22 selos) e o que fica SEM concessão (dado inexistente) — ver private.achievement_catalog():
--   sem concessão: passos-10k, semana-10k, milhao-de-passos, maratona (sem Apple Saúde/Health Connect), corpo-livre (sem registro de
--   mobilidade), agua-em-dia (sem meta de água), coracao-em-dia (sem duração de atividade no app), lider-de-cordada,
--   segurou-a-corda, guia (cordada/convite: Entrega 3) e o selo exp-cume-coletivo (só cordada).
--
-- Reversão: drop das funções public.my_achievements/mark_achievements_seen, private.expedition_award/metrics/achievement_*,
--   recriar claim_expedition_day e private.expedition_altitude da 20261203100000, drop da tabela expedition_achievements.
-- =====================================================================================

-- ───────────────────────── Catálogo (mesmos ids do catalogo.json do cliente)
create or replace function private.achievement_catalog()
returns table (kind text, key text, nivel int, bonus int, awardable boolean)
language sql immutable set search_path = '' as $$
  select * from (values
    ('medalha','escalada-5',1,100,true), ('medalha','escalada-10',2,300,true), ('medalha','escalada-25',3,600,true), ('medalha','escalada-50',4,1000,true),
    ('medalha','sequencia-7',1,100,true), ('medalha','sequencia-30',2,300,true), ('medalha','sequencia-100',3,600,true),
    ('medalha','altitude-1000',1,100,true),
    ('medalha','passos-10k',1,100,false), ('medalha','semana-10k',2,300,false), ('medalha','milhao-de-passos',3,600,false), ('medalha','maratona',2,300,false),
    ('medalha','treino-50',2,300,true), ('medalha','treino-100',3,600,true), ('medalha','madrugador',2,300,true), ('medalha','corpo-livre',2,300,false),
    ('medalha','prato-em-dia',2,300,true), ('medalha','agua-em-dia',1,100,false), ('medalha','retorno-em-dia',2,300,true), ('medalha','coracao-em-dia',3,600,false),
    ('medalha','lider-de-cordada',2,300,false), ('medalha','segurou-a-corda',1,100,false), ('medalha','guia',3,600,false), ('medalha','recomeco-de-verdade',3,600,true),
    ('selo','exp-ano-novo',0,0,true), ('selo','exp-verao',0,0,true), ('selo','exp-carnaval',0,0,true), ('selo','exp-pascoa',0,0,true), ('selo','exp-maes',0,0,true),
    ('selo','exp-junina',0,0,true), ('selo','exp-inverno',0,0,true), ('selo','exp-pais',0,0,true), ('selo','exp-primavera',0,0,true), ('selo','exp-outubro-rosa',0,0,true),
    ('selo','exp-novembro-azul',0,0,true), ('selo','exp-natal',0,0,true), ('selo','exp-primeira-trilha',0,0,true), ('selo','exp-habito-21',0,0,true),
    ('selo','exp-expedicao-30',0,0,true), ('selo','exp-recomeco',0,0,true), ('selo','exp-cume-coletivo',0,0,false),
    ('selo','marco-primeira-escalada',0,0,true), ('selo','marco-quatro-estacoes',0,0,true), ('selo','marco-cem-medalhas',0,0,true),
    ('selo','marco-everest',0,0,true), ('selo','marco-um-ano-de-vertexa',0,0,true), ('selo','marco-um-ano-sem-falhar',0,0,true)
  ) c(kind, key, nivel, bonus, awardable)
$$;

create or replace function private.achievement_known(p_kind text, p_key text, p_nivel int) returns boolean
language sql immutable set search_path = '' as $$
  select exists (select 1 from private.achievement_catalog() c where c.kind = p_kind and c.key = p_key and c.nivel = p_nivel)
$$;

-- ───────────────────────── Tabela
create table if not exists public.expedition_achievements (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete cascade,
  kind text not null check (kind in ('selo','medalha')),
  key text not null,
  nivel smallint not null default 0 check (nivel between 0 and 4),
  bonus_meters int not null default 0 check (bonus_meters between 0 and 1000),
  conquistado_em timestamptz not null default now(),
  visto_em timestamptz,
  constraint expedition_achievements_unique unique (patient_id, key, nivel),
  constraint expedition_achievements_shape check ((kind = 'selo' and nivel = 0 and bonus_meters = 0) or (kind = 'medalha' and nivel between 1 and 4)),
  constraint expedition_achievements_known check (private.achievement_known(kind, key, nivel::int))
);
create index if not exists expedition_achievements_patient_idx on public.expedition_achievements (patient_id, conquistado_em);

alter table public.expedition_achievements enable row level security;
revoke all on public.expedition_achievements from anon, authenticated;
grant select on public.expedition_achievements to authenticated;
drop policy if exists expedition_achievements_select on public.expedition_achievements;
create policy expedition_achievements_select on public.expedition_achievements for select to authenticated
  using (patient_id = (select private.current_patient_id()));

-- ───────────────────────── Altitude: dias (teto 100 m/dia) + bônus das medalhas (separado)
create or replace function private.expedition_altitude_days(p_patient uuid) returns int language sql stable security definer set search_path = '' as $$
  select coalesce(sum(m), 0)::int from (select max(d.meters) as m from public.expedition_days d where d.patient_id = p_patient group by d.day) x
$$;
create or replace function private.expedition_altitude_bonus(p_patient uuid) returns int language sql stable security definer set search_path = '' as $$
  select coalesce(sum(a.bonus_meters), 0)::int from public.expedition_achievements a where a.patient_id = p_patient and a.kind = 'medalha'
$$;
create or replace function private.expedition_altitude(p_patient uuid) returns int language sql stable security definer set search_path = '' as $$
  select private.expedition_altitude_days(p_patient) + private.expedition_altitude_bonus(p_patient)
$$;

-- ───────────────────────── Métricas que as regras leem (um lugar só: award e my_achievements)
create or replace function private.expedition_metrics(p_patient uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := private.brt_date(now()); v_np uuid; v_meals int := 0; v_prato int := 0; v_treinos int := 0; v_cedo int := 0; v_ret int := 0;
  v_done int; v_streak int; v_start date; v_recomeco boolean := false; v_seasons int; v_medalhas int; v_start_date date;
begin
  select count(*)::int into v_done from public.expedition_participants p where p.patient_id = p_patient and p.status = 'concluida';
  v_streak := coalesce((select max(w.n) from private.streak_walk(p_patient) w), 0);

  -- Prato em Dia: dias com 80% ou mais das refeições do plano atual registradas
  select np.id into v_np from public.nutrition_plans np where np.patient_id = p_patient order by np.created_at desc limit 1;
  select count(*)::int into v_meals from public.meals m where m.nutrition_plan_id = v_np;
  if v_meals > 0 then
    select count(*)::int into v_prato from (
      select ml.consumed_on from public.meal_logs ml join public.meals m on m.id = ml.meal_id and m.nutrition_plan_id = v_np
       where ml.patient_id = p_patient group by ml.consumed_on having count(distinct ml.meal_id) * 5 >= v_meals * 4) x;
  end if;

  -- Treinos concluídos (action = completed; o app grava started+completed, conta só o concluído; 1 por dia e treino) e antes das 7h (BRT)
  select count(*)::int, (count(*) filter (where s.h < 7))::int into v_treinos, v_cedo from (
    select min(extract(hour from e.created_at at time zone 'America/Sao_Paulo')) as h
      from public.activity_events e
     where e.patient_id = p_patient and e.type = 'workout_checked' and e.payload->>'action' = 'completed'
     group by private.brt_date(e.created_at), coalesce(e.payload->>'workoutId', e.id::text)) s;

  -- Retorno em dia: consulta do cronograma feita até o prazo
  select count(*)::int into v_ret from public.care_milestones cm
   where cm.patient_id = p_patient and cm.kind = 'consult' and cm.status = 'done' and cm.done_at is not null and private.brt_date(cm.done_at) <= cm.due_on;

  -- Recomeço de verdade: sequência atual >= 21 dias que começou depois de 14 dias sem nenhum registro de adesão (e com atividade antes)
  if v_streak >= 21 then
    select min(w.d) into v_start from private.streak_walk(p_patient) w;
    v_recomeco := v_start is not null
      and not exists (select 1 from public.activity_events e where e.patient_id = p_patient and e.type in (select t.type from public.activity_event_types t where t.counts_as_adherence)
                       and private.brt_date(e.created_at) >= v_start - 14 and private.brt_date(e.created_at) < v_start)
      and exists (select 1 from public.activity_events e where e.patient_id = p_patient and e.type in (select t.type from public.activity_event_types t where t.counts_as_adherence)
                       and private.brt_date(e.created_at) < v_start - 14);
  end if;

  -- Quatro Estações: uma expedição concluída em cada estação (hemisfério sul: verão 21/12, outono 21/3, inverno 21/6, primavera 23/9)
  select count(distinct s)::int into v_seasons from (
    select case when md >= 1221 or md < 321 then 'verao' when md < 621 then 'outono' when md < 923 then 'inverno' else 'primavera' end as s
      from (select extract(month from private.brt_date(p.finished_at))::int * 100 + extract(day from private.brt_date(p.finished_at))::int as md
              from public.expedition_participants p where p.patient_id = p_patient and p.status = 'concluida' and p.finished_at is not null) x) y;

  select count(*)::int into v_medalhas from public.expedition_achievements a where a.patient_id = p_patient and a.kind = 'medalha';
  select pt.start_date into v_start_date from public.patients pt where pt.id = p_patient;

  return jsonb_build_object('today', v_today, 'concluidas', v_done, 'streak', v_streak,
    'altitude_days', private.expedition_altitude_days(p_patient), 'altitude_bonus', private.expedition_altitude_bonus(p_patient),
    'treinos', v_treinos, 'treinos_cedo', v_cedo, 'prato_dias', v_prato, 'retornos', v_ret, 'recomeco', v_recomeco,
    'estacoes', v_seasons, 'medalhas', v_medalhas, 'start_date', v_start_date);
end $$;

-- ───────────────────────── Concessão (idempotente; só chamada por claim_expedition_day)
-- Devolve {items:[...selos depois medalhas...], bonus_meters}. Medalhas primeiro (o bônus entra na altitude total), depois selos.
create or replace function private.expedition_award(p_patient uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare m jsonb := private.expedition_metrics(p_patient); v_med jsonb; v_selo jsonb; v_bonus int := 0; v_alt int;
begin
  perform pg_advisory_xact_lock(hashtextextended('expedition_award:' || p_patient::text, 0));

  with cand(key, ok) as (values
    ('escalada-5',   (m->>'concluidas')::int >= 5),   ('escalada-10',  (m->>'concluidas')::int >= 10),
    ('escalada-25',  (m->>'concluidas')::int >= 25),  ('escalada-50',  (m->>'concluidas')::int >= 50),
    ('sequencia-7',  (m->>'streak')::int >= 7),       ('sequencia-30', (m->>'streak')::int >= 30), ('sequencia-100', (m->>'streak')::int >= 100),
    ('altitude-1000', (m->>'altitude_days')::int >= 1000),
    ('treino-50',    (m->>'treinos')::int >= 50),     ('treino-100',   (m->>'treinos')::int >= 100),
    ('madrugador',   (m->>'treinos_cedo')::int >= 20),
    ('prato-em-dia', (m->>'prato_dias')::int >= 30),
    ('retorno-em-dia', (m->>'retornos')::int >= 3),
    ('recomeco-de-verdade', (m->>'recomeco')::boolean)
  ), ins as (
    insert into public.expedition_achievements (patient_id, kind, key, nivel, bonus_meters)
    select p_patient, 'medalha', k.key, k.nivel, k.bonus from cand c join private.achievement_catalog() k on k.kind = 'medalha' and k.key = c.key and k.awardable
     where c.ok
    on conflict (patient_id, key, nivel) do nothing
    returning key, nivel, bonus_meters, conquistado_em
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind','medalha','key',key,'nivel',nivel,'bonus_meters',bonus_meters,'conquistado_em',conquistado_em) order by nivel desc, key), '[]'::jsonb),
         coalesce(sum(bonus_meters), 0)::int
    into v_med, v_bonus from ins;

  v_alt := private.expedition_altitude(p_patient);
  m := private.expedition_metrics(p_patient);           -- recontagem: medalhas novas contam no marco "100 Medalhas"

  with exp_done as (
    select e.slug, min(p.finished_at) as at from public.expedition_participants p join public.expeditions e on e.id = p.expedition_id
     where p.patient_id = p_patient and p.status = 'concluida' and e.clinic_id is null group by e.slug
  ), cand(key, at, ok) as (
    select 'exp-' || slug, coalesce(at, now()), true from exp_done
    union all select 'marco-primeira-escalada', coalesce((select min(finished_at) from public.expedition_participants where patient_id = p_patient and status = 'concluida'), now()), (m->>'concluidas')::int >= 1
    union all select 'marco-quatro-estacoes', now(), (m->>'estacoes')::int >= 4
    union all select 'marco-cem-medalhas', now(), (m->>'medalhas')::int >= 100
    union all select 'marco-everest', now(), v_alt >= 8848
    union all select 'marco-um-ano-de-vertexa', now(), (m->>'start_date') is not null and ((m->>'start_date')::date + interval '1 year')::date <= (m->>'today')::date
    union all select 'marco-um-ano-sem-falhar', now(), (m->>'streak')::int >= 365
  ), ins as (
    insert into public.expedition_achievements (patient_id, kind, key, nivel, conquistado_em)
    select p_patient, 'selo', c.key, 0, c.at from cand c join private.achievement_catalog() k on k.kind = 'selo' and k.key = c.key and k.awardable
     where c.ok
    on conflict (patient_id, key, nivel) do nothing
    returning key, nivel, conquistado_em
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind','selo','key',key,'nivel',0,'bonus_meters',0,'conquistado_em',conquistado_em) order by key), '[]'::jsonb)
    into v_selo from ins;

  return jsonb_build_object('items', v_selo || v_med, 'selos', v_selo, 'medalhas', v_med, 'bonus_meters', v_bonus);
end $$;

-- ───────────────────────── claim_expedition_day: igual à Entrega 1 + concessão e eventos na ordem dia → cume → selo → medalha
create or replace function public.claim_expedition_day(p_expedition uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pat uuid; v_clinic uuid; v_today date := private.brt_date(now()); p public.expedition_participants%rowtype; e public.expeditions%rowtype;
  v_alt_from int; v_alt_to int; v_days_from int; v_days_to int; v_m_from int; v_m_to int; v_gain int := 0; v_new boolean := false; v_id uuid; v_done boolean := false;
  v_aw jsonb := jsonb_build_object('items','[]'::jsonb,'selos','[]'::jsonb,'medalhas','[]'::jsonb,'bonus_meters',0); v_events jsonb := '[]'::jsonb; v_n int; it jsonb;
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
  v_days_from := private.expedition_altitude_days(v_pat);
  select coalesce(sum(d.meters), 0)::int into v_m_from from public.expedition_days d where d.participant_id = p.id;

  if private.expedition_day_fulfilled(v_pat, v_today) then
    insert into public.expedition_days (participant_id, patient_id, day, meters) values (p.id, v_pat, v_today, private.expedition_day_meters())
      on conflict (participant_id, day) do nothing returning id into v_id;
    v_new := v_id is not null;
  end if;

  v_days_to := private.expedition_altitude_days(v_pat);
  select coalesce(sum(d.meters), 0)::int into v_m_to from public.expedition_days d where d.participant_id = p.id;
  v_gain := v_days_to - v_days_from;
  if v_m_to >= e.goal_meters and p.status = 'ativa' then
    update public.expedition_participants set status = 'concluida', finished_at = now() where id = p.id; v_done := true;
  end if;

  -- concessão (idempotente): selos e medalhas novos; o bônus das medalhas entra na altitude total, nunca em expedition_days
  v_aw := private.expedition_award(v_pat);
  v_alt_to := private.expedition_altitude(v_pat);

  -- eventos na ordem do cliente: dia → cume → selo → medalha
  if v_new then
    select count(*)::int into v_n from public.expedition_days d where d.participant_id = p.id;
    v_events := v_events || jsonb_build_array(jsonb_build_object('tipo','dia','dia',v_n,'de',v_m_from,'para',v_m_to));
  end if;
  if v_done then
    v_events := v_events || jsonb_build_array(jsonb_build_object('tipo','cume','titulo',e.title,'slug',e.slug,'metros',v_m_to,'capa',e.cover_url));
  end if;
  for it in select * from jsonb_array_elements(v_aw->'selos') loop
    v_events := v_events || jsonb_build_array(jsonb_build_object('tipo','selo','id',it->>'key','data',private.brt_date((it->>'conquistado_em')::timestamptz)));
  end loop;
  for it in select * from jsonb_array_elements(v_aw->'medalhas') loop
    v_events := v_events || jsonb_build_array(jsonb_build_object('tipo','medalha','id',it->>'key','nivel',(it->>'nivel')::int,'bonus_meters',(it->>'bonus_meters')::int));
  end loop;

  return jsonb_build_object(
    'fulfilled', private.expedition_day_fulfilled(v_pat, v_today),
    'claimed', exists (select 1 from public.expedition_days d where d.participant_id = p.id and d.day = v_today),
    'new', v_new, 'gained', v_gain, 'bonus_gained', (v_aw->>'bonus_meters')::int,
    'altitude_from', v_alt_from, 'altitude_to', v_alt_to,
    'expedition_meters_from', v_m_from, 'expedition_meters_to', v_m_to, 'goal_meters', e.goal_meters,
    'level_from', private.expedition_level_info(v_alt_from), 'level_to', private.expedition_level_info(v_alt_to),
    'level_up', (private.expedition_level_info(v_alt_to)->>'index')::int > (private.expedition_level_info(v_alt_from)->>'index')::int,
    'expedition_completed', v_done,
    'achievements', v_aw->'items', 'events', v_events);
end $$;

-- ───────────────────────── RPC: minhas conquistas (leitura) e marcar como vistas
create or replace function public.my_achievements() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; m jsonb; v_items jsonb; v_cat jsonb; v_today date := private.brt_date(now()); v_prog jsonb;
begin
  select pt.id, pt.clinic_id into v_pat, v_clinic from public.patients pt where pt.profile_id = private.current_profile_id() limit 1;
  if v_pat is null then return null; end if;
  if not private.expedition_enabled(v_clinic) then return jsonb_build_object('enabled', false, 'items', '[]'::jsonb); end if;   -- clínica sem Expedições: nada a mostrar
  m := private.expedition_metrics(v_pat);

  select coalesce(jsonb_agg(jsonb_build_object('kind',a.kind,'key',a.key,'nivel',a.nivel,'bonus_meters',a.bonus_meters,'conquistado_em',a.conquistado_em,'visto_em',a.visto_em)
                           order by a.conquistado_em, a.key), '[]'::jsonb)
    into v_items from public.expedition_achievements a where a.patient_id = v_pat;
  select coalesce(jsonb_agg(jsonb_build_object('kind',c.kind,'key',c.key,'nivel',c.nivel,'bonus_meters',c.bonus,'awardable',c.awardable) order by c.kind desc, c.key), '[]'::jsonb)
    into v_cat from private.achievement_catalog() c;

  v_prog := jsonb_build_object(
    'escalada-5',  jsonb_build_array(least((m->>'concluidas')::int, 5),  5),  'escalada-10', jsonb_build_array(least((m->>'concluidas')::int, 10), 10),
    'escalada-25', jsonb_build_array(least((m->>'concluidas')::int, 25), 25), 'escalada-50', jsonb_build_array(least((m->>'concluidas')::int, 50), 50),
    'sequencia-7', jsonb_build_array(least((m->>'streak')::int, 7), 7), 'sequencia-30', jsonb_build_array(least((m->>'streak')::int, 30), 30),
    'sequencia-100', jsonb_build_array(least((m->>'streak')::int, 100), 100),
    'altitude-1000', jsonb_build_array(least((m->>'altitude_days')::int, 1000), 1000),
    'treino-50', jsonb_build_array(least((m->>'treinos')::int, 50), 50), 'treino-100', jsonb_build_array(least((m->>'treinos')::int, 100), 100),
    'madrugador', jsonb_build_array(least((m->>'treinos_cedo')::int, 20), 20), 'prato-em-dia', jsonb_build_array(least((m->>'prato_dias')::int, 30), 30),
    'retorno-em-dia', jsonb_build_array(least((m->>'retornos')::int, 3), 3));

  return jsonb_build_object('enabled', true, 'items', v_items, 'catalog', v_cat, 'progress', v_prog, 'today', v_today,
    'medal_animated_today', exists (select 1 from public.expedition_achievements a where a.patient_id = v_pat and a.kind = 'medalha' and a.visto_em is not null and private.brt_date(a.visto_em) = v_today),
    'altitude', jsonb_build_object('days', (m->>'altitude_days')::int, 'bonus', (m->>'altitude_bonus')::int, 'total', (m->>'altitude_days')::int + (m->>'altitude_bonus')::int));
end $$;

create or replace function public.mark_achievements_seen(p_keys text[]) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_marked text[];
begin
  select pt.id into v_pat from public.patients pt where pt.profile_id = private.current_profile_id() limit 1;
  if v_pat is null then raise exception 'only patients mark achievements' using errcode = '42501', hint = 'NOT_PATIENT'; end if;
  if p_keys is null or cardinality(p_keys) = 0 then return jsonb_build_object('marked', '[]'::jsonb); end if;
  if cardinality(p_keys) > 50 then raise exception 'too many keys' using errcode = '22023', hint = 'TOO_MANY'; end if;
  with u as (update public.expedition_achievements a set visto_em = now() where a.patient_id = v_pat and a.key = any (p_keys) and a.visto_em is null returning a.key)
  select coalesce(array_agg(key), '{}') into v_marked from u;
  return jsonb_build_object('marked', to_jsonb(v_marked));
end $$;

-- ───────────────────────── Grants: só authenticated; anon sem execução; nada privado exposto
revoke all on function private.achievement_catalog(), private.achievement_known(text, text, int), private.expedition_altitude_days(uuid), private.expedition_altitude_bonus(uuid),
  private.expedition_altitude(uuid), private.expedition_metrics(uuid), private.expedition_award(uuid) from public, anon, authenticated;
revoke all on function public.claim_expedition_day(uuid), public.my_achievements(), public.mark_achievements_seen(text[]) from public, anon;
grant execute on function public.claim_expedition_day(uuid), public.my_achievements(), public.mark_achievements_seen(text[]) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261203110000','20261203110000_c2280_e2_selos_medalhas.sql','C2280-E2: selos e medalhas concedidos pelo servidor (14 medalhas, 22 selos), bônus de altitude fora do teto diário, my_achievements e mark_achievements_seen.','C2280-E2');
