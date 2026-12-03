-- =====================================================================================
-- Quadro #2280 · Entrega 5 (última) — Painel do profissional: ligar Expedições na clínica, criar e editar a expedição da clínica,
-- acompanhar a participação e a meta coletiva do Cume Coletivo. A expedição criada aparece no app dos pacientes da clínica
-- (my_expeditions_hub já lê expeditions com clinic_id = clínica do paciente: esta entrega NÃO reescreve o hub).
--
-- FONTE: PDF "Vertexa · Expedições":
--   · "Expedição da clínica. Criada pelo profissional, com data, regras e o selo do cume." e Tipos: "Da clínica · O profissional · 21 a 30 dias, com data"
--     → datas de início e fim obrigatórias; duração = fim − início + 1, entre 21 e 30 dias (private.expedition_clinic_min/max_days, troca fácil).
--   · "Profissional: cria a expedição e acompanha cada dia"; "Só se cumpriu o dia. Peso e foto ficam com a equipe"; "Sem ranking da clínica inteira";
--     "Apelido e avatar por padrão. Ser paciente da clínica já é dado de saúde" → o ACOMPANHAMENTO É AGREGADO (contagens), sem lista de nomes:
--     o PDF não manda listar pacientes e a regra de privacidade dele manda o contrário.
--   · "Cume coletivo · A clínica · O mês · Todos numa meta só. Funciona mesmo com poucos pacientes" e selo "Conclua a expedição Cume Coletivo até o cume".
--
-- DECISÕES (troca fácil, tudo em funções private.expedition_* / private.collective_*):
--   1. Quem pode: ligar/desligar = ADMIN da clínica. Criar, editar, arquivar, ver lista e acompanhamento = a MESMA regra da moderação do mural
--      (private.mural_staff: admin, profissional clínico ou gestor; Recepção, Financeiro e Estoque recusados). Sempre só a PRÓPRIA clínica.
--   2. Expedição da clínica = expeditions (clinic_id = clínica, kind 'clinica', slug com sufixo aleatório, imutável). Meta em metros = dias × 100
--      (private.expedition_day_meters), calculada no servidor: o front nunca manda meta. Sort 5 (aparece antes do catálogo).
--   3. O QUE CONTA COMO DIA CUMPRIDO: o motor do dia só conhece UMA regra (metade do previsto, a da sequência: private.streak_walk). Não criei regra nova
--      (duplicaria a lógica e quebraria a sequência do app). A regra é a mesma em toda expedição e o painel a mostra no formulário, sem escolha.
--   4. Com participantes (qualquer status) só título, descrição e capa mudam; datas e modo ficam travados (mudar a janela mudaria meta e dia 1 de quem já subiu).
--      Início só pode ser hoje ou depois (ao criar ou ao mudar o início). Modo: solo, cordada ou ambos.
--   5. ARQUIVAR nunca apaga: is_active = false some do Explorar e ninguém novo entra; quem já subiu continua subindo e o histórico fica.
--      Não existe RPC de apagar. Restaurar volta ao Explorar.
--   6. RENOVAR A JANELA da temporada do catálogo: o modelo NÃO permite sem duplicar lógica (o catálogo é global; copiar por clínica exigiria reescrever
--      hub, selos e RLS). O painel faz "Usar como base": abre o formulário com título, texto, capa e modo da temporada e datas novas, e cria a
--      expedição da clínica (kind 'clinica'). Ela não concede o selo da temporada (o selo é do catálogo).
--   7. CAPA: URL https ou a arte do app (/expeditions/<nome>.webp), ou imagem enviada ao bucket público 'expedition-covers' (2 MB, jpeg/png/webp),
--      com pasta = id da clínica e policy só para a equipe daquela clínica. O servidor só aceita https sem espaço (nada de javascript:/data:),
--      e URL do nosso bucket só se a pasta for a da própria clínica.
--   8. CUME COLETIVO: soma, no MÊS corrente (BRT), os metros de todos os pacientes DA CLÍNICA na expedição Cume Coletivo (meta 8.848 m do catálogo).
--      Quando a soma CRUZA a meta, o selo exp-cume-coletivo vai para cada paciente que contribuiu naquele mês (gatilho em expedition_days, com trava
--      por clínica; quem contribui depois do cruzamento não recebe). Só agregado sai: metros, nº de contribuintes e se bateu. O catálogo de selos
--      não muda (awardable continua false: o caminho individual nunca concede).
--   9. Toda ação do painel entra em expedition_admin_log (quem, quando, o quê), lida só pela equipe da clínica.
--
-- RPCs (todas SECURITY DEFINER, search_path fixo, só authenticated):
--   clinic_expeditions_overview(clinic) · set_clinic_expeditions(clinic, enabled) · create_clinic_expedition(...) · update_clinic_expedition(...)
--   archive_clinic_expedition(clinic, expedition, archived) · clinic_expedition_stats(clinic) · clinic_collective_goal(clinic) · my_collective_goal() (paciente)
-- Reversão: drop das 8 RPCs public.*, das private.expedition_clinic_* / expedition_staff / expedition_cover_ok / expedition_slug / expedition_log /
--   collective_*, do gatilho collective_on_day, da tabela expedition_admin_log, do índice e das policies/bucket expedition-covers.
-- =====================================================================================

-- ───────────────────────── Constantes e regras (um lugar só)
create or replace function private.expedition_clinic_min_days() returns int language sql immutable set search_path = '' as $$ select 21 $$;
create or replace function private.expedition_clinic_max_days() returns int language sql immutable set search_path = '' as $$ select 30 $$;
create or replace function private.expedition_title_max() returns int language sql immutable set search_path = '' as $$ select 60 $$;
create or replace function private.expedition_description_max() returns int language sql immutable set search_path = '' as $$ select 500 $$;

-- Equipe que gerencia Expedições = a mesma regra da moderação (admin, clínico, gestor; Recepção/Financeiro/Estoque não).
create or replace function private.expedition_staff(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.mural_staff(p_clinic)
$$;

-- Capa: nada, arte do app, ou https sem espaço. URL do nosso bucket só da pasta da própria clínica.
create or replace function private.expedition_cover_ok(p_clinic uuid, p_url text) returns boolean language sql immutable set search_path = '' as $$
  select p_url is null or (
    char_length(p_url) <= 500 and (
      p_url ~ '^/expeditions/[a-z0-9-]+\.(webp|png|jpg|jpeg)$'
      or (p_url ~ '^https://[^[:space:]<>"'']+$'
          and (p_url not like '%/storage/v1/object/public/expedition-covers/%'
               or p_url like '%/storage/v1/object/public/expedition-covers/' || p_clinic::text || '/%'))))
$$;

create or replace function private.expedition_slug(p_title text) returns text language sql volatile set search_path = '' as $$
  select left(coalesce(nullif(btrim(regexp_replace(lower(translate(p_title, 'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ', 'aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn')), '[^a-z0-9]+', '-', 'g'), '-'), ''), 'expedicao'), 40)
         || '-' || substr(md5(gen_random_uuid()::text), 1, 6)
$$;

-- ───────────────────────── Registro do painel
create table if not exists public.expedition_admin_log (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  expedition_id uuid references public.expeditions(id) on delete set null,
  action text not null check (action in ('ligou','desligou','criou','editou','arquivou','restaurou')),
  by_profile uuid,
  created_at timestamptz not null default now()
);
create index if not exists expedition_admin_log_clinic_idx on public.expedition_admin_log (clinic_id, created_at desc);
alter table public.expedition_admin_log enable row level security;
revoke all on public.expedition_admin_log from anon, authenticated;
grant select on public.expedition_admin_log to authenticated;
drop policy if exists expedition_admin_log_select on public.expedition_admin_log;
create policy expedition_admin_log_select on public.expedition_admin_log for select to authenticated using (private.expedition_staff(clinic_id));

create or replace function private.expedition_log(p_clinic uuid, p_expedition uuid, p_action text) returns void language sql volatile security definer set search_path = '' as $$
  insert into public.expedition_admin_log (clinic_id, expedition_id, action, by_profile) values (p_clinic, p_expedition, p_action, private.current_profile_id())
$$;

create index if not exists expedition_participants_expedition_idx on public.expedition_participants (expedition_id, patient_id);

-- ───────────────────────── Validação da expedição da clínica (criar e editar)
create or replace function private.clinic_expedition_check(p_clinic uuid, p_title text, p_description text, p_cover text, p_start date, p_end date, p_mode text, p_check_start boolean)
returns void language plpgsql stable set search_path = '' as $$
declare v_days int; v_today date := private.brt_date(now());
begin
  if p_title is null or char_length(btrim(p_title)) < 3 or char_length(btrim(p_title)) > private.expedition_title_max() then
    raise exception 'title must have 3 to % characters', private.expedition_title_max() using errcode = '22023', hint = 'TITLE_INVALID'; end if;
  if p_description is not null and char_length(btrim(p_description)) > private.expedition_description_max() then
    raise exception 'description is too long' using errcode = '22023', hint = 'DESCRIPTION_TOO_LONG'; end if;
  if not private.expedition_cover_ok(p_clinic, nullif(btrim(coalesce(p_cover, '')), '')) then
    raise exception 'cover must be an https image link or an image from this clinic' using errcode = '22023', hint = 'COVER_INVALID'; end if;
  if p_mode is null or p_mode not in ('solo', 'cordada', 'ambos') then
    raise exception 'mode must be solo, cordada or ambos' using errcode = '22023', hint = 'MODE_INVALID'; end if;
  if p_start is null or p_end is null then raise exception 'start and end dates are required' using errcode = '22023', hint = 'DATES_REQUIRED'; end if;
  if p_end < p_start then raise exception 'end is before start' using errcode = '22023', hint = 'DATES_ORDER'; end if;
  v_days := p_end - p_start + 1;
  if v_days < private.expedition_clinic_min_days() or v_days > private.expedition_clinic_max_days() then
    raise exception 'duration must be % to % days', private.expedition_clinic_min_days(), private.expedition_clinic_max_days() using errcode = '22023', hint = 'DURATION_INVALID'; end if;
  if p_check_start and p_start < v_today then raise exception 'start cannot be in the past' using errcode = '22023', hint = 'START_IN_PAST'; end if;
end $$;

-- ───────────────────────── Liga e desliga (só admin)
create or replace function public.set_clinic_expeditions(p_clinic uuid, p_enabled boolean) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_enabled boolean; v_at timestamptz;
begin
  if not private.is_clinic_admin(p_clinic) then raise exception 'only the clinic admin turns Expeditions on or off' using errcode = '42501', hint = 'NOT_ADMIN'; end if;
  if p_enabled is null then raise exception 'enabled is required' using errcode = '22023', hint = 'ENABLED_REQUIRED'; end if;
  insert into public.clinic_expedition_settings (clinic_id, enabled, enabled_at) values (p_clinic, p_enabled, case when p_enabled then now() end)
    on conflict (clinic_id) do update set enabled = excluded.enabled,
      enabled_at = case when excluded.enabled then coalesce(public.clinic_expedition_settings.enabled_at, now()) else public.clinic_expedition_settings.enabled_at end,
      updated_at = now()
    returning enabled, enabled_at into v_enabled, v_at;
  if p_enabled then perform private.ensure_clinic_community(p_clinic); end if;
  perform private.expedition_log(p_clinic, null, case when p_enabled then 'ligou' else 'desligou' end);
  return jsonb_build_object('enabled', v_enabled, 'enabled_at', v_at);
end $$;

-- ───────────────────────── Criar, editar e arquivar
create or replace function public.create_clinic_expedition(p_clinic uuid, p_title text, p_description text, p_cover_url text, p_start date, p_end date, p_mode text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid; v_slug text; v_days int; v_cover text := nullif(btrim(coalesce(p_cover_url, '')), '');
begin
  if not private.expedition_staff(p_clinic) then raise exception 'not allowed to manage expeditions' using errcode = '42501', hint = 'NOT_STAFF'; end if;
  perform private.clinic_expedition_check(p_clinic, p_title, p_description, v_cover, p_start, p_end, p_mode, true);
  v_days := p_end - p_start + 1; v_slug := private.expedition_slug(p_title);
  insert into public.expeditions (clinic_id, slug, title, kind, duration_days, window_start, window_end, mode, goal_meters, season_label, description, cover_url, sort_order)
  values (p_clinic, v_slug, btrim(p_title), 'clinica', v_days, p_start, p_end, p_mode, v_days * private.expedition_day_meters(),
          to_char(p_start, 'DD/MM') || ' a ' || to_char(p_end, 'DD/MM') || ' · ' || v_days || ' dias', nullif(btrim(coalesce(p_description, '')), ''), v_cover, 5)
  returning id into v_id;
  perform private.expedition_log(p_clinic, v_id, 'criou');
  return jsonb_build_object('id', v_id, 'slug', v_slug, 'duration_days', v_days, 'goal_meters', v_days * private.expedition_day_meters());
end $$;

create or replace function public.update_clinic_expedition(p_clinic uuid, p_expedition uuid, p_title text, p_description text, p_cover_url text, p_start date, p_end date, p_mode text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.expeditions%rowtype; v_has boolean; v_days int; v_cover text := nullif(btrim(coalesce(p_cover_url, '')), '');
begin
  if not private.expedition_staff(p_clinic) then raise exception 'not allowed to manage expeditions' using errcode = '42501', hint = 'NOT_STAFF'; end if;
  select * into e from public.expeditions x where x.id = p_expedition and x.clinic_id = p_clinic for update;
  if not found then raise exception 'expedition not found' using errcode = 'P0002', hint = 'NOT_FOUND'; end if;
  perform private.clinic_expedition_check(p_clinic, p_title, p_description, v_cover, p_start, p_end, p_mode, p_start is distinct from e.window_start);
  v_has := exists (select 1 from public.expedition_participants p where p.expedition_id = e.id);
  if v_has and (p_start is distinct from e.window_start or p_end is distinct from e.window_end or p_mode is distinct from e.mode) then
    raise exception 'dates and mode are locked once someone has joined' using errcode = '22023', hint = 'HAS_PARTICIPANTS'; end if;
  v_days := p_end - p_start + 1;
  update public.expeditions set title = btrim(p_title), description = nullif(btrim(coalesce(p_description, '')), ''), cover_url = v_cover,
      window_start = p_start, window_end = p_end, mode = p_mode, duration_days = v_days, goal_meters = v_days * private.expedition_day_meters(),
      season_label = to_char(p_start, 'DD/MM') || ' a ' || to_char(p_end, 'DD/MM') || ' · ' || v_days || ' dias'
   where id = e.id;
  perform private.expedition_log(p_clinic, e.id, 'editou');
  return jsonb_build_object('id', e.id, 'slug', e.slug, 'duration_days', v_days, 'goal_meters', v_days * private.expedition_day_meters());
end $$;

create or replace function public.archive_clinic_expedition(p_clinic uuid, p_expedition uuid, p_archived boolean default true) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.expeditions%rowtype;
begin
  if not private.expedition_staff(p_clinic) then raise exception 'not allowed to manage expeditions' using errcode = '42501', hint = 'NOT_STAFF'; end if;
  if p_archived is null then raise exception 'archived is required' using errcode = '22023', hint = 'ARCHIVED_REQUIRED'; end if;
  select * into e from public.expeditions x where x.id = p_expedition and x.clinic_id = p_clinic for update;
  if not found then raise exception 'expedition not found' using errcode = 'P0002', hint = 'NOT_FOUND'; end if;
  update public.expeditions set is_active = not p_archived where id = e.id;
  perform private.expedition_log(p_clinic, e.id, case when p_archived then 'arquivou' else 'restaurou' end);
  return jsonb_build_object('id', e.id, 'archived', p_archived);
end $$;

-- ───────────────────────── Lista: liga + expedições da clínica + catálogo
create or replace function public.clinic_expeditions_overview(p_clinic uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_today date := private.brt_date(now()); v_enabled boolean; v_at timestamptz; v_own jsonb; v_cat jsonb;
begin
  if not private.expedition_staff(p_clinic) then raise exception 'not allowed to manage expeditions' using errcode = '42501', hint = 'NOT_STAFF'; end if;
  select coalesce(s.enabled, false), s.enabled_at into v_enabled, v_at from (select 1) o left join public.clinic_expedition_settings s on s.clinic_id = p_clinic;
  with pc as (
    select p.expedition_id, count(distinct p.patient_id)::int as enrolled, count(*) filter (where p.status = 'ativa')::int as active
      from public.expedition_participants p join public.patients pt on pt.id = p.patient_id where pt.clinic_id = p_clinic group by p.expedition_id
  ), x as (
    select e.*, coalesce(pc.enrolled, 0) as enrolled, coalesce(pc.active, 0) as active_n,
           case when not e.is_active then 'arquivada' when e.window_start is null then 'aberta' when v_today < e.window_start then 'em_breve'
                when v_today > e.window_end then 'encerrada' else 'aberta' end as st
      from public.expeditions e left join pc on pc.expedition_id = e.id where e.clinic_id = p_clinic or (e.clinic_id is null and e.is_active)
  )
  select coalesce(jsonb_agg(item order by ord) filter (where own), '[]'::jsonb), coalesce(jsonb_agg(item order by ord) filter (where not own), '[]'::jsonb) into v_own, v_cat
  from (select x.clinic_id is not null as own,
               case when x.clinic_id is not null then (case when x.is_active then 0 else 1 end)::text || lpad((99999 - (x.window_start - date '2000-01-01'))::text, 6, '0') else lpad(x.sort_order::text, 6, '0') end as ord,
               jsonb_build_object('id', x.id, 'slug', x.slug, 'title', x.title, 'kind', x.kind, 'mode', x.mode, 'description', x.description, 'cover_url', x.cover_url,
                 'window_start', x.window_start, 'window_end', x.window_end, 'duration_days', x.duration_days, 'goal_meters', x.goal_meters, 'season_label', x.season_label,
                 'is_active', x.is_active, 'status', x.st, 'enrolled', x.enrolled, 'active', x.active_n, 'locked', x.enrolled > 0 or exists (select 1 from public.expedition_participants q where q.expedition_id = x.id)) as item
          from x) y;
  return jsonb_build_object('enabled', v_enabled, 'enabled_at', v_at, 'is_admin', private.is_clinic_admin(p_clinic), 'day_rule', 'plano',
                            'day_meters', private.expedition_day_meters(), 'min_days', private.expedition_clinic_min_days(), 'max_days', private.expedition_clinic_max_days(),
                            'clinic', v_own, 'catalog', v_cat);
end $$;

-- ───────────────────────── Acompanhamento agregado (sem nome de paciente)
create or replace function private.collective_progress(p_clinic uuid, p_ref date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_goal int; v_start date := date_trunc('month', p_ref)::date; v_m int; v_n int;
begin
  select e.goal_meters into v_goal from public.expeditions e where e.slug = 'cume-coletivo' and e.clinic_id is null;
  v_goal := coalesce(v_goal, 8848);
  select coalesce(sum(d.meters), 0)::int, count(distinct d.patient_id)::int into v_m, v_n
    from public.expedition_days d
    join public.expedition_participants p on p.id = d.participant_id
    join public.expeditions e on e.id = p.expedition_id and e.slug = 'cume-coletivo' and e.clinic_id is null
    join public.patients pt on pt.id = d.patient_id and pt.clinic_id = p_clinic
   where d.day >= v_start and d.day < (v_start + interval '1 month')::date and d.meters > 0;
  return jsonb_build_object('goal', v_goal, 'meters', v_m, 'contributors', v_n, 'reached', v_m >= v_goal, 'remaining', greatest(v_goal - v_m, 0),
                            'month_start', v_start, 'month_end', (v_start + interval '1 month')::date - 1);
end $$;

create or replace function public.clinic_expedition_stats(p_clinic uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_today date := private.brt_date(now()); v_items jsonb; v_tot jsonb;
begin
  if not private.expedition_staff(p_clinic) then raise exception 'not allowed to follow expeditions' using errcode = '42501', hint = 'NOT_STAFF'; end if;
  with part as (
    select p.id, p.expedition_id, p.patient_id, p.status,
           (p.status = 'ativa' and private.expedition_anchor(e.window_start, p.started_on) + e.duration_days - 1 >= v_today) as live
      from public.expedition_participants p join public.patients pt on pt.id = p.patient_id and pt.clinic_id = p_clinic join public.expeditions e on e.id = p.expedition_id
  ), pc as (
    select expedition_id, count(distinct patient_id)::int as enrolled, count(*) filter (where live)::int as active, count(distinct patient_id) filter (where status = 'concluida')::int as completed
      from part group by expedition_id
  ), pd as (
    select pa.expedition_id, (count(*) filter (where d.day >= v_today - 6))::int as d7, count(*)::int as d30
      from part pa join public.expedition_days d on d.participant_id = pa.id where d.day between v_today - 29 and v_today group by pa.expedition_id
  ), cd as (
    select c.expedition_id, count(*)::int as total, (count(*) filter (where c.status = 'ativa'))::int as active
      from public.cordadas c where c.clinic_id = p_clinic and c.status <> 'desfeita' group by c.expedition_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('expedition_id', e.id, 'title', e.title, 'kind', e.kind, 'from_clinic', e.clinic_id is not null, 'is_active', e.is_active,
           'window_start', e.window_start, 'window_end', e.window_end, 'mode', e.mode,
           'enrolled', coalesce(pc.enrolled, 0), 'active', coalesce(pc.active, 0), 'completed', coalesce(pc.completed, 0),
           'cordadas', coalesce(cd.total, 0), 'cordadas_active', coalesce(cd.active, 0), 'days_7', coalesce(pd.d7, 0), 'days_30', coalesce(pd.d30, 0))
         order by (e.clinic_id is null), e.is_active desc, e.window_start desc nulls last, e.title), '[]'::jsonb) into v_items
    from public.expeditions e left join pc on pc.expedition_id = e.id left join pd on pd.expedition_id = e.id left join cd on cd.expedition_id = e.id
   where e.clinic_id = p_clinic or (e.clinic_id is null and pc.expedition_id is not null);

  -- totais: um dia de um paciente conta UMA vez, mesmo em duas expedições
  with part as (
    select p.id, p.patient_id, p.status,
           (p.status = 'ativa' and private.expedition_anchor(e.window_start, p.started_on) + e.duration_days - 1 >= v_today) as live
      from public.expedition_participants p join public.patients pt on pt.id = p.patient_id and pt.clinic_id = p_clinic join public.expeditions e on e.id = p.expedition_id
  ), dd as (
    select distinct d.patient_id, d.day from part pa join public.expedition_days d on d.participant_id = pa.id where d.day between v_today - 29 and v_today
  )
  select jsonb_build_object('patients', (select count(distinct patient_id) from part)::int, 'active_patients', (select count(distinct patient_id) from part where live)::int,
                            'days_7', (select count(*) from dd where day >= v_today - 6)::int, 'days_30', (select count(*) from dd)::int,
                            'cordadas_active', (select count(*) from public.cordadas c where c.clinic_id = p_clinic and c.status = 'ativa')::int)
    into v_tot;
  return jsonb_build_object('today', v_today, 'totals', v_tot, 'items', v_items, 'collective', private.collective_progress(p_clinic, v_today));
end $$;

-- ───────────────────────── Meta coletiva: equipe (agregado) e paciente (só da própria clínica ligada)
create or replace function public.clinic_collective_goal(p_clinic uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.expedition_staff(p_clinic) then raise exception 'not allowed to follow expeditions' using errcode = '42501', hint = 'NOT_STAFF'; end if;
  return private.collective_progress(p_clinic, private.brt_date(now()));
end $$;

create or replace function public.my_collective_goal() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; v_today date := private.brt_date(now()); v_mine int;
begin
  select pt.id, pt.clinic_id into v_pat, v_clinic from public.patients pt where pt.profile_id = private.current_profile_id() limit 1;
  if v_pat is null then return null; end if;
  if not private.expedition_enabled(v_clinic) then return jsonb_build_object('enabled', false); end if;
  select coalesce(sum(d.meters), 0)::int into v_mine from public.expedition_days d
    join public.expedition_participants p on p.id = d.participant_id join public.expeditions e on e.id = p.expedition_id and e.slug = 'cume-coletivo' and e.clinic_id is null
   where d.patient_id = v_pat and d.day >= date_trunc('month', v_today)::date and d.day < (date_trunc('month', v_today) + interval '1 month')::date;
  return jsonb_build_object('enabled', true, 'my_meters', v_mine) || private.collective_progress(v_clinic, v_today);
end $$;

-- Selo Cume Coletivo: quando a soma do mês CRUZA a meta, quem contribuiu naquele mês recebe. Trava por clínica (duas subidas ao mesmo tempo não perdem o cruzamento).
create or replace function private.collective_on_day() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; v_prog jsonb; v_start date := date_trunc('month', new.day)::date;
begin
  if new.meters <= 0 then return new; end if;
  select pt.clinic_id into v_clinic
    from public.expedition_participants p join public.expeditions e on e.id = p.expedition_id and e.slug = 'cume-coletivo' and e.clinic_id is null
    join public.patients pt on pt.id = p.patient_id where p.id = new.participant_id;
  if v_clinic is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('collective:' || v_clinic::text, 0));
  v_prog := private.collective_progress(v_clinic, new.day);
  if (v_prog->>'meters')::int >= (v_prog->>'goal')::int and (v_prog->>'meters')::int - new.meters < (v_prog->>'goal')::int then
    insert into public.expedition_achievements (patient_id, kind, key, nivel)
    select distinct d.patient_id, 'selo', 'exp-cume-coletivo', 0
      from public.expedition_days d
      join public.expedition_participants p on p.id = d.participant_id
      join public.expeditions e on e.id = p.expedition_id and e.slug = 'cume-coletivo' and e.clinic_id is null
      join public.patients pt on pt.id = d.patient_id and pt.clinic_id = v_clinic
     where d.day >= v_start and d.day < (v_start + interval '1 month')::date and d.meters > 0
    on conflict (patient_id, key, nivel) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists expedition_days_collective on public.expedition_days;
create trigger expedition_days_collective after insert on public.expedition_days for each row execute function private.collective_on_day();

-- ───────────────────────── Capa enviada: bucket público (a capa é arte, sem dado de saúde); só a equipe DA clínica grava na pasta dela
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('expedition-covers', 'expedition-covers', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists storage_expedition_covers_select on storage.objects;
drop policy if exists storage_expedition_covers_insert on storage.objects;
drop policy if exists storage_expedition_covers_update on storage.objects;
drop policy if exists storage_expedition_covers_delete on storage.objects;
create policy storage_expedition_covers_select on storage.objects for select to authenticated
  using (bucket_id = 'expedition-covers' and private.expedition_staff(private.storage_object_clinic(name)));
create policy storage_expedition_covers_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'expedition-covers' and private.expedition_staff(private.storage_object_clinic(name)));
create policy storage_expedition_covers_update on storage.objects for update to authenticated
  using (bucket_id = 'expedition-covers' and private.expedition_staff(private.storage_object_clinic(name)))
  with check (bucket_id = 'expedition-covers' and private.expedition_staff(private.storage_object_clinic(name)));
create policy storage_expedition_covers_delete on storage.objects for delete to authenticated
  using (bucket_id = 'expedition-covers' and private.expedition_staff(private.storage_object_clinic(name)));

-- ───────────────────────── Grants
revoke all on function private.expedition_clinic_min_days(), private.expedition_clinic_max_days(), private.expedition_title_max(), private.expedition_description_max(),
  private.expedition_staff(uuid), private.expedition_cover_ok(uuid, text), private.expedition_slug(text), private.expedition_log(uuid, uuid, text),
  private.clinic_expedition_check(uuid, text, text, text, date, date, text, boolean), private.collective_progress(uuid, date), private.collective_on_day() from public, anon, authenticated;
grant execute on function private.expedition_staff(uuid) to authenticated;     -- as policies (tabela de registro e bucket) chamam como a própria equipe (só sim/não)
revoke all on function public.set_clinic_expeditions(uuid, boolean), public.create_clinic_expedition(uuid, text, text, text, date, date, text),
  public.update_clinic_expedition(uuid, uuid, text, text, text, date, date, text), public.archive_clinic_expedition(uuid, uuid, boolean),
  public.clinic_expeditions_overview(uuid), public.clinic_expedition_stats(uuid), public.clinic_collective_goal(uuid), public.my_collective_goal() from public, anon;
grant execute on function public.set_clinic_expeditions(uuid, boolean), public.create_clinic_expedition(uuid, text, text, text, date, date, text),
  public.update_clinic_expedition(uuid, uuid, text, text, text, date, date, text), public.archive_clinic_expedition(uuid, uuid, boolean),
  public.clinic_expeditions_overview(uuid), public.clinic_expedition_stats(uuid), public.clinic_collective_goal(uuid), public.my_collective_goal() to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261203150000','20261203150000_c2280_e5_painel.sql','C2280-E5: painel do profissional — ligar Expedições, criar/editar/arquivar expedição da clínica (capa no Storage ou URL), acompanhamento agregado e meta coletiva do Cume Coletivo com selo.','C2280-E5');
