-- =====================================================================================
-- Quadro #2280 · Entrega 3 — Cordada (2 a 4 pacientes da MESMA clínica), convite, aceite e "segurar a corda".
--
-- FONTE DAS REGRAS: PDF "Vertexa · Expedições" e "Vertexa · Medalhas e Selos" (catalogo.json) do cliente.
--   · "Cordada: de 2 a 4 pessoas presas na mesma corda. Uma segura a outra no dia difícil."  → limites em private.cordada_*() (constante fácil de trocar)
--   · "Quem já subiu hoje, quem não subiu, e o botão de segurar a corda." / "2 de 3 já subiram. Quem falhou pode ser segurado."  → my_cordada
--   · "Falha tem perdão. Uma proteção por semana, e a cordada pode segurar."  → hold_rope: 1 proteção por semana POR CORDADA
--   · "Apelido e avatar por padrão. Ser paciente da clínica já é dado de saúde. Sem foto do corpo ou da dieta na cordada."  → só apelido e avatar saem do banco
--   · Medalhas: Líder de Cordada = "Monte uma cordada que chegue inteira ao cume" · Segurou a Corda = "Envie 25 incentivos para sua cordada"
--     · Guia = "Convide 5 pessoas que concluam uma expedição" · selo Cume Coletivo = "Conclua a expedição Cume Coletivo até o cume".
--
-- LEITURA DESTA ENTREGA (decisões; troca fácil, tudo em funções private.cordada_*):
--   1. Quem cria vira líder (fundador); a cordada nasce com 1 pessoa e aceita até 4. "2 a 4" vale para: segurar a corda, medalha de líder e
--      "cordada viva". Convite por código (link/WhatsApp/QR no app) ou pela lista de quem aceita convites (só apelido e avatar).
--   2. Cada membro sobe pelo PRÓPRIO dia cumprido (mesma regra da sequência; metros e altitude são dele). A cordada só mostra quem já cumpriu hoje.
--   3. SEGURAR A CORDA: 1 proteção por semana (segunda a domingo) por cordada. Um membro que JÁ cumpriu o dia segura outro que NÃO cumpriu o mesmo dia
--      (hoje ou ontem). O dia dele vira "protegido": 0 metro, 0 altitude, NÃO quebra a sequência da cordada e conta como dia vencido para chegar ao
--      cume daquela expedição (sem isso ninguém concluiria uma expedição de 100 m × dias depois de ser segurado). Se ele cumprir o dia depois,
--      os 100 m entram e o dia protegido não conta em dobro.
--   4. "Incentivo" (Segurou a Corda, 25): toque "Dar força" num colega de cordada; 1 por colega por dia, sem texto livre (nada de dado pessoal).
--   5. Guia: convidados que ACEITARAM e já concluíram alguma expedição; Líder de Cordada: cordada do fundador com 2+ membros ativos em que todos
--      os membros ativos chegaram ao cume. Cume Coletivo: o selo continua SEM concessão (a meta é 8.848 m coletivos da clínica, impossível para
--      um paciente em 30 dias × 100 m; fica para a meta coletiva da Entrega 5).
--   6. Entrada: mesma clínica + Expedições ligada; expedições 'cordada' só entram em cordada, 'ambos' aceitam as duas formas, 'solo' só solo.
--
-- Tabelas (RLS ligada; paciente só LÊ o que é dele — nada de outro membro sai por SELECT; teammates só pelas RPCs, com apelido/avatar):
--   cordadas, cordada_members, cordada_invites, cordada_protections, cordada_incentives. community_profiles ganha `handle` (id opaco p/ convite).
-- Reversão: drop das RPCs public.*cordada*/hold_rope/my_community_profile/update_community_profile/list_invitable_patients, das private.cordada_*,
--   das 5 tabelas e da coluna handle; recriar hub/join/claim/settle/award/metrics/catalog/my_achievements das migrations E1/E2.
-- =====================================================================================

-- ───────────────────────── Constantes (um lugar só)
create or replace function private.cordada_min_members() returns int language sql immutable set search_path = '' as $$ select 2 $$;
create or replace function private.cordada_max_members() returns int language sql immutable set search_path = '' as $$ select 4 $$;
create or replace function private.cordada_weekly_protections() returns int language sql immutable set search_path = '' as $$ select 1 $$;
create or replace function private.cordada_incentives_for_medal() returns int language sql immutable set search_path = '' as $$ select 25 $$;
create or replace function private.cordada_invites_for_guia() returns int language sql immutable set search_path = '' as $$ select 5 $$;
create or replace function private.community_avatar_ok(p text) returns boolean language sql immutable set search_path = '' as $$
  select p is null or p = any (array['tigre','urso','lobo','aguia','raposa','coruja','leao','capivara'])
$$;

-- ───────────────────────── Perfil de comunidade: id opaco + apelido único por clínica + avatar válido
alter table public.community_profiles add column if not exists handle uuid not null default gen_random_uuid();
create unique index if not exists community_profiles_handle_key on public.community_profiles (handle);
create unique index if not exists community_profiles_nick_per_community on public.community_profiles (community_id, lower(btrim(nickname)))
  where nickname is not null and community_id is not null;
alter table public.community_profiles drop constraint if exists community_profiles_avatar_ok;
alter table public.community_profiles add constraint community_profiles_avatar_ok check (private.community_avatar_ok(avatar_key));
alter table public.community_profiles drop constraint if exists community_profiles_nick_chars;
alter table public.community_profiles add constraint community_profiles_nick_chars check (nickname is null or nickname !~ '[@/<>\\]');

-- ───────────────────────── Tabelas da cordada
create table if not exists public.cordadas (
  id uuid primary key default gen_random_uuid(),
  expedition_id uuid not null references public.expeditions(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  created_by_patient uuid not null references public.patients(id) on delete cascade,     -- fundador (medalha de líder)
  leader_patient_id uuid not null references public.patients(id) on delete cascade,      -- líder de hoje (passa ao mais antigo se o líder sair)
  invite_code text not null check (invite_code ~ '^[A-Z2-9]{8}$'),
  status text not null default 'ativa' check (status in ('ativa','concluida','encerrada','desfeita')),
  started_on date not null,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists cordadas_invite_code_key on public.cordadas (invite_code);
create index if not exists cordadas_expedition_idx on public.cordadas (expedition_id);
create index if not exists cordadas_clinic_idx on public.cordadas (clinic_id);

create table if not exists public.cordada_members (
  id uuid primary key default gen_random_uuid(),
  cordada_id uuid not null references public.cordadas(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  participant_id uuid not null references public.expedition_participants(id) on delete cascade,
  role text not null check (role in ('leader','member')),
  status text not null default 'ativo' check (status in ('ativo','saiu')),
  joined_on date not null,
  left_on date,
  created_at timestamptz not null default now()
);
create unique index if not exists cordada_members_one_active on public.cordada_members (cordada_id, patient_id) where status = 'ativo';
create unique index if not exists cordada_members_participant_key on public.cordada_members (participant_id);
create index if not exists cordada_members_patient_idx on public.cordada_members (patient_id, status);

create table if not exists public.cordada_invites (
  id uuid primary key default gen_random_uuid(),
  cordada_id uuid not null references public.cordadas(id) on delete cascade,
  kind text not null check (kind in ('lista','codigo')),
  invited_by uuid not null references public.patients(id) on delete cascade,
  invitee_patient_id uuid not null references public.patients(id) on delete cascade,
  status text not null default 'pendente' check (status in ('pendente','aceito','recusado','cancelado')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check (invited_by <> invitee_patient_id)
);
create unique index if not exists cordada_invites_one_pending on public.cordada_invites (cordada_id, invitee_patient_id) where status = 'pendente';
create index if not exists cordada_invites_invitee_idx on public.cordada_invites (invitee_patient_id, status);
create index if not exists cordada_invites_inviter_idx on public.cordada_invites (invited_by, status);

create table if not exists public.cordada_protections (
  id uuid primary key default gen_random_uuid(),
  cordada_id uuid not null references public.cordadas(id) on delete cascade,
  participant_id uuid not null references public.expedition_participants(id) on delete cascade,   -- quem foi segurado
  protected_patient uuid not null references public.patients(id) on delete cascade,
  protector_patient uuid not null references public.patients(id) on delete cascade,
  day date not null,
  week_start date not null,
  created_at timestamptz not null default now(),
  unique (cordada_id, participant_id, day),
  check (protected_patient <> protector_patient)
);
create index if not exists cordada_protections_week_idx on public.cordada_protections (cordada_id, week_start);
create index if not exists cordada_protections_participant_idx on public.cordada_protections (participant_id);

create table if not exists public.cordada_incentives (
  id uuid primary key default gen_random_uuid(),
  cordada_id uuid not null references public.cordadas(id) on delete cascade,
  from_patient uuid not null references public.patients(id) on delete cascade,
  to_patient uuid not null references public.patients(id) on delete cascade,
  day date not null,
  created_at timestamptz not null default now(),
  unique (cordada_id, from_patient, to_patient, day),
  check (from_patient <> to_patient)
);
create index if not exists cordada_incentives_from_idx on public.cordada_incentives (from_patient);

-- ───────────────────────── Helpers privados
create or replace function private.cordada_actor() returns table (patient_id uuid, clinic_id uuid) language sql stable security definer set search_path = '' as $$
  select pt.id, pt.clinic_id from public.patients pt where pt.profile_id = private.current_profile_id() limit 1
$$;

-- paciente logado + Expedições ligada na clínica dele (senão erro com hint)
create or replace function private.cordada_guard() returns table (patient_id uuid, clinic_id uuid) language plpgsql stable security definer set search_path = '' as $$
declare v_p uuid; v_c uuid;
begin
  select a.patient_id, a.clinic_id into v_p, v_c from private.cordada_actor() a;
  if v_p is null then raise exception 'only patients use cordadas' using errcode = '42501', hint = 'NOT_PATIENT'; end if;
  if not private.expedition_enabled(v_c) then raise exception 'expeditions are not enabled for this clinic' using errcode = '42501', hint = 'EXPEDITIONS_OFF'; end if;
  return query select v_p, v_c;
end $$;

create or replace function private.cordada_is_member(p_cordada uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cordada_members m where m.cordada_id = p_cordada and m.status = 'ativo' and m.patient_id = private.current_patient_id())
$$;

create or replace function private.cordada_week_start(p_day date) returns date language sql immutable set search_path = '' as $$
  select date_trunc('week', p_day::timestamp)::date
$$;

create or replace function private.cordada_new_code() returns text language plpgsql volatile set search_path = '' as $$
declare v_alpha constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; v_code text; i int;
begin
  loop
    v_code := '';
    for i in 1..8 loop v_code := v_code || substr(v_alpha, 1 + floor(random() * 32)::int, 1); end loop;
    exit when not exists (select 1 from public.cordadas c where c.invite_code = v_code);
  end loop;
  return v_code;
end $$;

-- Apelido e avatar padrão na primeira vez (nunca o nome real): "Alpinista 1234" + tigre
create or replace function private.ensure_community_profile(p_patient uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_clinic uuid; v_comm uuid; i int := 0;
begin
  select pt.clinic_id into v_clinic from public.patients pt where pt.id = p_patient;
  v_comm := private.ensure_clinic_community(v_clinic);
  insert into public.community_profiles (patient_id, community_id, avatar_key) values (p_patient, v_comm, 'tigre') on conflict (patient_id) do nothing;
  update public.community_profiles cp set community_id = v_comm, updated_at = now() where cp.patient_id = p_patient and cp.community_id is distinct from v_comm;
  if (select cp.nickname from public.community_profiles cp where cp.patient_id = p_patient) is null then
    loop
      begin
        update public.community_profiles cp set nickname = 'Alpinista ' || lpad((1000 + floor(random() * 9000))::int::text, 4, '0'), updated_at = now() where cp.patient_id = p_patient;
        exit;
      exception when unique_violation then
        i := i + 1; if i > 30 then raise; end if;
      end;
    end loop;
  end if;
end $$;

-- Estado do membro num dia: subiu | protegido | nao_subiu | null (não fazia parte da cordada naquele dia)
create or replace function private.cordada_member_state(p_member uuid, p_day date) returns text language sql stable security definer set search_path = '' as $$
  select case
    when m.joined_on > p_day or (m.left_on is not null and m.left_on <= p_day) then null
    when exists (select 1 from public.expedition_days d where d.participant_id = m.participant_id and d.day = p_day) then 'subiu'
    when exists (select 1 from public.cordada_protections pr where pr.participant_id = m.participant_id and pr.day = p_day) then 'protegido'
    else 'nao_subiu' end
  from public.cordada_members m where m.id = p_member
$$;

-- Sequência da cordada: dias seguidos em que NINGUÉM ficou sem subir (dia protegido não quebra). O dia de hoje só conta quando já está completo.
create or replace function private.cordada_streak(p_cordada uuid) returns int language sql stable security definer set search_path = '' as $$
  select coalesce(count(*) filter (where y.ok and y.brk = 0), 0)::int from (
    select x.d, x.ok, sum(case when x.ok then 0 else 1 end) over (order by x.d desc) as brk from (
      select g::date as d,
             not exists (select 1 from public.cordada_members m where m.cordada_id = p_cordada and private.cordada_member_state(m.id, g::date) = 'nao_subiu') as ok
        from public.cordadas c, generate_series(c.started_on::timestamp, private.brt_date(now())::timestamp, interval '1 day') g where c.id = p_cordada
    ) x where x.d < private.brt_date(now()) or x.ok
  ) y
$$;

-- Dias protegidos que ainda não viraram dia cumprido do próprio membro (se cumprir depois, vale o dia cumprido, nunca os dois)
create or replace function private.expedition_protected_days(p_participant uuid) returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.cordada_protections pr
   where pr.participant_id = p_participant
     and not exists (select 1 from public.expedition_days d where d.participant_id = pr.participant_id and d.day = pr.day)
$$;
create or replace function private.expedition_effective_meters(p_participant uuid) returns int language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(d.meters) from public.expedition_days d where d.participant_id = p_participant), 0)::int
       + private.expedition_protected_days(p_participant) * private.expedition_day_meters()
$$;

-- Atualiza o estado da cordada; devolve true quando ACABOU de chegar inteira ao cume (concluida)
create or replace function private.cordada_refresh(p_cordada uuid) returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare c public.cordadas%rowtype; v_n int; v_all boolean; v_any boolean;
begin
  select * into c from public.cordadas x where x.id = p_cordada for update;
  if not found or c.status <> 'ativa' then return false; end if;
  select count(*)::int, coalesce(bool_and(p.status = 'concluida'), false), coalesce(bool_or(p.status = 'ativa'), false) into v_n, v_all, v_any
    from public.cordada_members m join public.expedition_participants p on p.id = m.participant_id
   where m.cordada_id = c.id and m.status = 'ativo';
  if v_n = 0 then
    update public.cordadas set status = 'desfeita', finished_at = now() where id = c.id;
    update public.cordada_invites set status = 'cancelado', responded_at = now() where cordada_id = c.id and status = 'pendente';
    return false;
  end if;
  if v_n >= private.cordada_min_members() and v_all then
    update public.cordadas set status = 'concluida', finished_at = now() where id = c.id;
    return true;
  end if;
  if not v_any then
    update public.cordadas set status = 'encerrada', finished_at = now() where id = c.id;
  end if;
  return false;
end $$;

-- Concede para os membros ativos (menos p_except): quem concluiu junto ganha Líder de Cordada (fundador) etc.
create or replace function private.cordada_award_members(p_cordada uuid, p_except uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare r record;
begin
  for r in select m.patient_id from public.cordada_members m where m.cordada_id = p_cordada and m.status = 'ativo' and m.patient_id is distinct from p_except loop
    perform private.expedition_award(r.patient_id);
  end loop;
end $$;

-- Depois que alguém chega ao cume: fecha a cordada (se for o último), concede aos colegas e a quem convidou (Guia)
create or replace function private.cordada_on_complete(p_patient uuid, p_participant uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_cordada uuid; r record;
begin
  select m.cordada_id into v_cordada from public.cordada_members m where m.participant_id = p_participant;
  if v_cordada is not null and private.cordada_refresh(v_cordada) then
    perform private.cordada_award_members(v_cordada, p_patient);
  end if;
  for r in select distinct i.invited_by from public.cordada_invites i where i.invitee_patient_id = p_patient and i.status = 'aceito' and i.invited_by <> p_patient loop
    perform private.expedition_award(r.invited_by);
  end loop;
end $$;

-- Hub: confere as cordadas da paciente (todas as ativas dela)
create or replace function private.cordada_refresh_patient(p_patient uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare r record;
begin
  for r in select m.cordada_id from public.cordada_members m join public.cordadas c on c.id = m.cordada_id where m.patient_id = p_patient and m.status = 'ativo' and c.status = 'ativa' loop
    if private.cordada_refresh(r.cordada_id) then perform private.cordada_award_members(r.cordada_id, null); end if;
  end loop;
end $$;

-- Coloca a paciente na cordada: valida clínica, limite e participação; cria a participação em modo 'cordada'
create or replace function private.cordada_add_member(p_cordada uuid, p_patient uuid, p_role text) returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare c public.cordadas%rowtype; e public.expeditions%rowtype; v_clinic uuid; v_today date := private.brt_date(now()); v_n int; v_part uuid; v_member uuid;
begin
  select * into c from public.cordadas x where x.id = p_cordada;
  if not found then raise exception 'cordada not found' using errcode = 'P0002', hint = 'NOT_FOUND'; end if;
  select pt.clinic_id into v_clinic from public.patients pt where pt.id = p_patient;
  if v_clinic is distinct from c.clinic_id then raise exception 'cordada belongs to another clinic' using errcode = '42501', hint = 'OTHER_CLINIC'; end if;
  if not private.expedition_enabled(v_clinic) then raise exception 'expeditions are not enabled for this clinic' using errcode = '42501', hint = 'EXPEDITIONS_OFF'; end if;
  if c.status <> 'ativa' then raise exception 'cordada is closed' using errcode = '22023', hint = 'CORDADA_CLOSED'; end if;
  select * into e from public.expeditions x where x.id = c.expedition_id and x.is_active;
  if not found then raise exception 'expedition not found' using errcode = 'P0002', hint = 'NOT_FOUND'; end if;
  if e.mode = 'solo' then raise exception 'this expedition is solo only' using errcode = '22023', hint = 'MODE_NOT_ALLOWED'; end if;
  if e.window_start is not null and (v_today < e.window_start or v_today > e.window_end) then raise exception 'expedition window is closed' using errcode = '22023', hint = 'NOT_OPEN'; end if;
  if exists (select 1 from public.cordada_members m where m.cordada_id = c.id and m.patient_id = p_patient and m.status = 'ativo') then
    raise exception 'already in this cordada' using errcode = '23505', hint = 'ALREADY_MEMBER';
  end if;
  select count(*)::int into v_n from public.cordada_members m where m.cordada_id = c.id and m.status = 'ativo';
  if v_n >= private.cordada_max_members() then raise exception 'cordada is full' using errcode = '22023', hint = 'CORDADA_FULL'; end if;
  perform private.expedition_settle(p_patient);
  if exists (select 1 from public.expedition_participants p where p.expedition_id = c.expedition_id and p.patient_id = p_patient and p.status = 'ativa') then
    raise exception 'already climbing this expedition' using errcode = '23505', hint = 'ALREADY_JOINED';
  end if;
  perform private.ensure_community_profile(p_patient);
  insert into public.expedition_participants (expedition_id, patient_id, mode, started_on) values (c.expedition_id, p_patient, 'cordada', v_today) returning id into v_part;
  insert into public.cordada_members (cordada_id, patient_id, participant_id, role, joined_on) values (c.id, p_patient, v_part, p_role, v_today) returning id into v_member;
  return v_member;
end $$;

create or replace function private.cordada_create(p_patient uuid, p_clinic uuid, p_expedition uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid := gen_random_uuid(); v_code text := private.cordada_new_code(); v_member uuid; v_part uuid;
begin
  insert into public.cordadas (id, expedition_id, clinic_id, created_by_patient, leader_patient_id, invite_code, started_on)
    values (v_id, p_expedition, p_clinic, p_patient, p_patient, v_code, private.brt_date(now()));
  v_member := private.cordada_add_member(v_id, p_patient, 'leader');
  select m.participant_id into v_part from public.cordada_members m where m.id = v_member;
  return jsonb_build_object('cordada_id', v_id, 'participant_id', v_part, 'expedition_id', p_expedition, 'mode', 'cordada', 'invite_code', v_code,
    'started_on', private.brt_date(now()));
end $$;

-- ───────────────────────── RLS: só leitura do que é do próprio paciente ou da sua cordada
alter table public.cordadas enable row level security;
alter table public.cordada_members enable row level security;
alter table public.cordada_invites enable row level security;
alter table public.cordada_protections enable row level security;
alter table public.cordada_incentives enable row level security;
revoke all on public.cordadas, public.cordada_members, public.cordada_invites, public.cordada_protections, public.cordada_incentives from anon, authenticated;
grant select on public.cordadas, public.cordada_members, public.cordada_invites, public.cordada_protections, public.cordada_incentives to authenticated;

drop policy if exists cordadas_select on public.cordadas;
create policy cordadas_select on public.cordadas for select to authenticated using (private.cordada_is_member(id));
drop policy if exists cordada_members_select on public.cordada_members;
create policy cordada_members_select on public.cordada_members for select to authenticated using (patient_id = (select private.current_patient_id()));
drop policy if exists cordada_invites_select on public.cordada_invites;
create policy cordada_invites_select on public.cordada_invites for select to authenticated
  using (invitee_patient_id = (select private.current_patient_id()) or invited_by = (select private.current_patient_id()));
drop policy if exists cordada_protections_select on public.cordada_protections;
create policy cordada_protections_select on public.cordada_protections for select to authenticated
  using (protected_patient = (select private.current_patient_id()) or protector_patient = (select private.current_patient_id()));
drop policy if exists cordada_incentives_select on public.cordada_incentives;
create policy cordada_incentives_select on public.cordada_incentives for select to authenticated
  using (from_patient = (select private.current_patient_id()) or to_patient = (select private.current_patient_id()));

-- ───────────────────────── Funções reescritas (E1/E2): settle, catálogo, métricas, concessão, conquistas, entrar, claim, hub
create or replace function private.expedition_settle(p_patient uuid) returns void language sql volatile security definer set search_path = '' as $$
  update public.expedition_participants p set
    status = case when private.expedition_effective_meters(p.id) >= e.goal_meters then 'concluida' else 'abandonada' end,
    finished_at = now()
  from public.expeditions e
  where e.id = p.expedition_id and p.patient_id = p_patient and p.status = 'ativa'
    and private.expedition_anchor(e.window_start, p.started_on) + e.duration_days - 1 < private.brt_date(now())
$$;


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
    ('medalha','lider-de-cordada',2,300,true), ('medalha','segurou-a-corda',1,100,true), ('medalha','guia',3,600,true), ('medalha','recomeco-de-verdade',3,600,true),
    ('selo','exp-ano-novo',0,0,true), ('selo','exp-verao',0,0,true), ('selo','exp-carnaval',0,0,true), ('selo','exp-pascoa',0,0,true), ('selo','exp-maes',0,0,true),
    ('selo','exp-junina',0,0,true), ('selo','exp-inverno',0,0,true), ('selo','exp-pais',0,0,true), ('selo','exp-primavera',0,0,true), ('selo','exp-outubro-rosa',0,0,true),
    ('selo','exp-novembro-azul',0,0,true), ('selo','exp-natal',0,0,true), ('selo','exp-primeira-trilha',0,0,true), ('selo','exp-habito-21',0,0,true),
    ('selo','exp-expedicao-30',0,0,true), ('selo','exp-recomeco',0,0,true), ('selo','exp-cume-coletivo',0,0,false),
    ('selo','marco-primeira-escalada',0,0,true), ('selo','marco-quatro-estacoes',0,0,true), ('selo','marco-cem-medalhas',0,0,true),
    ('selo','marco-everest',0,0,true), ('selo','marco-um-ano-de-vertexa',0,0,true), ('selo','marco-um-ano-sem-falhar',0,0,true)
  ) c(kind, key, nivel, bonus, awardable)
$$;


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
    'estacoes', v_seasons, 'medalhas', v_medalhas, 'start_date', v_start_date,
    -- cordada: Líder = cordada do fundador que chegou inteira (2+ ativos); Segurou a Corda = incentivos enviados; Guia = convidados que aceitaram e já concluíram alguma expedição
    'cordadas_lideradas', (select count(*) from public.cordadas c where c.status = 'concluida' and c.created_by_patient = p_patient
                             and exists (select 1 from public.cordada_members m where m.cordada_id = c.id and m.patient_id = p_patient and m.status = 'ativo')),
    'incentivos', (select count(*) from public.cordada_incentives i where i.from_patient = p_patient),
    'guia_convidados', (select count(distinct i.invitee_patient_id) from public.cordada_invites i where i.invited_by = p_patient and i.status = 'aceito'
                          and exists (select 1 from public.expedition_participants x where x.patient_id = i.invitee_patient_id and x.status = 'concluida')));
end $$;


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
    ('recomeco-de-verdade', (m->>'recomeco')::boolean),
    ('lider-de-cordada', (m->>'cordadas_lideradas')::int >= 1),
    ('segurou-a-corda', (m->>'incentivos')::int >= private.cordada_incentives_for_medal()),
    ('guia', (m->>'guia_convidados')::int >= private.cordada_invites_for_guia())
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
    'retorno-em-dia', jsonb_build_array(least((m->>'retornos')::int, 3), 3),
    'segurou-a-corda', jsonb_build_array(least((m->>'incentivos')::int, private.cordada_incentives_for_medal()), private.cordada_incentives_for_medal()),
    'guia', jsonb_build_array(least((m->>'guia_convidados')::int, private.cordada_invites_for_guia()), private.cordada_invites_for_guia()));

  return jsonb_build_object('enabled', true, 'items', v_items, 'catalog', v_cat, 'progress', v_prog, 'today', v_today,
    'medal_animated_today', exists (select 1 from public.expedition_achievements a where a.patient_id = v_pat and a.kind = 'medalha' and a.visto_em is not null and private.brt_date(a.visto_em) = v_today),
    'altitude', jsonb_build_object('days', (m->>'altitude_days')::int, 'bonus', (m->>'altitude_bonus')::int, 'total', (m->>'altitude_days')::int + (m->>'altitude_bonus')::int));
end $$;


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
  if v_m_to + private.expedition_protected_days(p.id) * private.expedition_day_meters() >= e.goal_meters and p.status = 'ativa' then
    update public.expedition_participants set status = 'concluida', finished_at = now() where id = p.id; v_done := true;
    perform private.cordada_on_complete(v_pat, p.id);      -- fecha a cordada se foi o último e concede aos colegas / a quem convidou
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


create or replace function public.my_expeditions_hub()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; v_today date := private.brt_date(now()); v_alt int; v_active jsonb; v_cat jsonb; v_done_list jsonb;
begin
  select pt.id, pt.clinic_id into v_pat, v_clinic from public.patients pt where pt.profile_id = private.current_profile_id() limit 1;
  if v_pat is null then return null; end if;
  if not private.expedition_enabled(v_clinic) then return jsonb_build_object('enabled', false); end if;
  perform private.expedition_settle(v_pat);
  perform private.cordada_refresh_patient(v_pat);
  v_alt := private.expedition_altitude(v_pat);

  select coalesce(jsonb_agg(a order by a_start desc), '[]'::jsonb) into v_active from (
    select p.started_on as a_start, jsonb_build_object(
      'participant_id', p.id, 'expedition_id', e.id, 'slug', e.slug, 'title', e.title, 'cover_url', e.cover_url, 'mode', p.mode,
      'day_index', greatest(1, least(e.duration_days, v_today - private.expedition_anchor(e.window_start, p.started_on) + 1)),
      'total_days', e.duration_days,
      'days_done', (select count(*) from public.expedition_days d where d.participant_id = p.id),
      'meters', coalesce((select sum(d.meters) from public.expedition_days d where d.participant_id = p.id), 0),
      'goal_meters', e.goal_meters,
      'today_claimed', exists (select 1 from public.expedition_days d where d.participant_id = p.id and d.day = v_today),
      -- cordada: dias protegidos contam para o cume (sem metro); progress_meters = metros + dias protegidos × 100
      'protected_days', private.expedition_protected_days(p.id),
      'progress_meters', private.expedition_effective_meters(p.id),
      'cordada_id', (select m.cordada_id from public.cordada_members m where m.participant_id = p.id and m.status = 'ativo'),
      'cordada_members', (select count(*) from public.cordada_members m2 where m2.status = 'ativo' and m2.cordada_id = (select m.cordada_id from public.cordada_members m where m.participant_id = p.id))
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
      'climbing', (select count(*) from public.expedition_participants p where p.expedition_id = e.id and p.status = 'ativa'),
      'completed_at', (select max(p.finished_at) from public.expedition_participants p where p.expedition_id = e.id and p.patient_id = v_pat and p.status = 'concluida')
    ) as c
    from public.expeditions e
    where e.is_active and (e.clinic_id is null or e.clinic_id = v_clinic)
      and (e.window_end is null or e.window_end >= v_today)
  ) s;

  select coalesce(jsonb_agg(c order by c_fin desc), '[]'::jsonb) into v_done_list from (
    select p.finished_at as c_fin, jsonb_build_object('participant_id', p.id, 'expedition_id', e.id, 'slug', e.slug, 'title', e.title, 'cover_url', e.cover_url,
      'mode', p.mode, 'meters', coalesce((select sum(d.meters) from public.expedition_days d where d.participant_id = p.id), 0), 'goal_meters', e.goal_meters, 'finished_at', p.finished_at) as c
    from public.expedition_participants p join public.expeditions e on e.id = p.expedition_id
    where p.patient_id = v_pat and p.status = 'concluida' order by p.finished_at desc limit 20
  ) s;

  return jsonb_build_object('enabled', true, 'altitude', v_alt, 'level', private.expedition_level_info(v_alt), 'active', v_active, 'completed', v_done_list, 'catalog', v_cat,
    'pending_invites', (select count(*) from public.cordada_invites i join public.cordadas c on c.id = i.cordada_id where i.invitee_patient_id = v_pat and i.status = 'pendente' and c.status = 'ativa'),
    'cordada_limits', jsonb_build_object('min', private.cordada_min_members(), 'max', private.cordada_max_members()));
end $$;


-- entrar numa expedição: 'solo' (como antes) ou 'cordada' (cria a cordada; quem cria vira líder)
create or replace function public.join_expedition(p_expedition uuid, p_mode text default 'solo')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; v_today date := private.brt_date(now()); e public.expeditions%rowtype; v_id uuid;
begin
  select pt.id, pt.clinic_id into v_pat, v_clinic from public.patients pt where pt.profile_id = private.current_profile_id() limit 1;
  if v_pat is null then raise exception 'only patients join expeditions' using errcode = '42501', hint = 'NOT_PATIENT'; end if;
  if not private.expedition_enabled(v_clinic) then raise exception 'expeditions are not enabled for this clinic' using errcode = '42501', hint = 'EXPEDITIONS_OFF'; end if;
  if coalesce(p_mode, '') not in ('solo', 'cordada') then raise exception 'unknown mode' using errcode = '22023', hint = 'MODE_NOT_AVAILABLE'; end if;
  select * into e from public.expeditions x where x.id = p_expedition and x.is_active;
  if not found then raise exception 'expedition not found' using errcode = 'P0002', hint = 'NOT_FOUND'; end if;
  if e.clinic_id is not null and e.clinic_id <> v_clinic then raise exception 'expedition belongs to another clinic' using errcode = '42501', hint = 'OTHER_CLINIC'; end if;
  if p_mode = 'solo' and e.mode = 'cordada' then raise exception 'this expedition is cordada only' using errcode = '22023', hint = 'MODE_NOT_ALLOWED'; end if;
  if p_mode = 'cordada' and e.mode = 'solo' then raise exception 'this expedition is solo only' using errcode = '22023', hint = 'MODE_NOT_ALLOWED'; end if;
  if e.window_start is not null and (v_today < e.window_start or v_today > e.window_end) then raise exception 'expedition window is closed' using errcode = '22023', hint = 'NOT_OPEN'; end if;

  perform pg_advisory_xact_lock(hashtextextended('expedition_join:' || v_pat::text, 0));
  perform private.expedition_settle(v_pat);
  if exists (select 1 from public.expedition_participants p where p.expedition_id = e.id and p.patient_id = v_pat and p.status = 'ativa') then
    raise exception 'already climbing this expedition' using errcode = '23505', hint = 'ALREADY_JOINED';
  end if;
  perform private.ensure_clinic_community(v_clinic);
  if p_mode = 'cordada' then return private.cordada_create(v_pat, v_clinic, e.id); end if;
  insert into public.expedition_participants (expedition_id, patient_id, mode, started_on) values (e.id, v_pat, 'solo', v_today) returning id into v_id;
  return jsonb_build_object('participant_id', v_id, 'expedition_id', e.id, 'mode', 'solo', 'started_on', v_today, 'total_days', e.duration_days, 'goal_meters', e.goal_meters);
end $$;

-- ───────────────────────── RPCs da cordada (todas SECURITY DEFINER, search_path fixo, só authenticated)
create or replace function public.create_cordada(p_expedition uuid) returns jsonb language sql volatile security definer set search_path = '' as $$
  select public.join_expedition(p_expedition, 'cordada')
$$;

-- meu perfil de comunidade (cria o padrão na primeira vez)
create or replace function public.my_community_profile() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; r public.community_profiles%rowtype;
begin
  select g.patient_id, g.clinic_id into v_pat, v_clinic from private.cordada_guard() g;
  perform private.ensure_community_profile(v_pat);
  select * into r from public.community_profiles cp where cp.patient_id = v_pat;
  return jsonb_build_object('nickname', r.nickname, 'avatar_key', r.avatar_key, 'accepts_invites', r.accepts_invites,
    'avatars', to_jsonb(array['tigre','urso','lobo','aguia','raposa','coruja','leao','capivara']));
end $$;

-- null = não muda. Só apelido, avatar e aceitar convites; nunca nome nem dado de saúde.
create or replace function public.update_community_profile(p_nickname text default null, p_avatar_key text default null, p_accepts_invites boolean default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; v_nick text := nullif(btrim(p_nickname), '');
begin
  select g.patient_id, g.clinic_id into v_pat, v_clinic from private.cordada_guard() g;
  perform private.ensure_community_profile(v_pat);
  if p_nickname is not null and (v_nick is null or char_length(v_nick) not between 2 and 24) then raise exception 'nickname must have 2 to 24 characters' using errcode = '22023', hint = 'NICKNAME_INVALID'; end if;
  if v_nick is not null and v_nick ~ '[@/<>\\]' then raise exception 'nickname has invalid characters' using errcode = '22023', hint = 'NICKNAME_INVALID'; end if;
  if p_avatar_key is not null and not private.community_avatar_ok(p_avatar_key) then raise exception 'unknown avatar' using errcode = '22023', hint = 'AVATAR_INVALID'; end if;
  begin
    update public.community_profiles cp set nickname = coalesce(v_nick, cp.nickname), avatar_key = coalesce(p_avatar_key, cp.avatar_key),
      accepts_invites = coalesce(p_accepts_invites, cp.accepts_invites), updated_at = now() where cp.patient_id = v_pat;
  exception when unique_violation then
    raise exception 'nickname already used in this clinic' using errcode = '23505', hint = 'NICKNAME_TAKEN';
  end;
  return public.my_community_profile();
end $$;

-- quem aceita convites na minha clínica: SÓ apelido, avatar e um id opaco. Fora quem já está na cordada, tem convite pendente, recusou ou já sobe a expedição.
create or replace function public.list_invitable_patients(p_cordada uuid, p_search text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; c public.cordadas%rowtype; v_res jsonb; v_s text := nullif(btrim(p_search), '');
begin
  select g.patient_id, g.clinic_id into v_pat, v_clinic from private.cordada_guard() g;
  select * into c from public.cordadas x where x.id = p_cordada;
  if not found or not private.cordada_is_member(c.id) then raise exception 'not in this cordada' using errcode = '42501', hint = 'NOT_MEMBER'; end if;
  if c.leader_patient_id <> v_pat then raise exception 'only the leader invites' using errcode = '42501', hint = 'NOT_LEADER'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('handle', x.handle, 'nickname', x.nickname, 'avatar_key', x.avatar_key) order by lower(x.nickname)), '[]'::jsonb) into v_res from (
    select cp.handle, cp.nickname, cp.avatar_key from public.community_profiles cp join public.patients pt on pt.id = cp.patient_id
     where pt.clinic_id = c.clinic_id and cp.accepts_invites and cp.nickname is not null and cp.patient_id <> v_pat
       and (v_s is null or cp.nickname ilike '%' || replace(replace(v_s, '%', ''), '_', '') || '%')
       and not exists (select 1 from public.cordada_members m where m.cordada_id = c.id and m.patient_id = cp.patient_id and m.status = 'ativo')
       and not exists (select 1 from public.cordada_invites i where i.cordada_id = c.id and i.invitee_patient_id = cp.patient_id and i.status in ('pendente', 'recusado'))
       and not exists (select 1 from public.expedition_participants p where p.expedition_id = c.expedition_id and p.patient_id = cp.patient_id and p.status = 'ativa')
     order by lower(cp.nickname) limit 30) x;
  return v_res;
end $$;

create or replace function public.invite_to_cordada(p_cordada uuid, p_handle uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; c public.cordadas%rowtype; t public.community_profiles%rowtype; v_t_clinic uuid; v_n int; v_pend int; v_inv uuid; v_status text;
begin
  select g.patient_id, g.clinic_id into v_pat, v_clinic from private.cordada_guard() g;
  perform pg_advisory_xact_lock(hashtextextended('cordada:' || p_cordada::text, 0));
  select * into c from public.cordadas x where x.id = p_cordada;
  if not found or not private.cordada_is_member(c.id) then raise exception 'not in this cordada' using errcode = '42501', hint = 'NOT_MEMBER'; end if;
  if c.leader_patient_id <> v_pat then raise exception 'only the leader invites' using errcode = '42501', hint = 'NOT_LEADER'; end if;
  if c.status <> 'ativa' then raise exception 'cordada is closed' using errcode = '22023', hint = 'CORDADA_CLOSED'; end if;
  select * into t from public.community_profiles cp where cp.handle = p_handle;
  if not found then raise exception 'person not found' using errcode = 'P0002', hint = 'NOT_FOUND'; end if;
  select pt.clinic_id into v_t_clinic from public.patients pt where pt.id = t.patient_id;
  if v_t_clinic is distinct from c.clinic_id or not private.expedition_enabled(v_t_clinic) then raise exception 'person not found' using errcode = 'P0002', hint = 'NOT_FOUND'; end if;
  if t.patient_id = v_pat then raise exception 'cannot invite yourself' using errcode = '22023', hint = 'SELF_INVITE'; end if;
  if not t.accepts_invites then raise exception 'person does not accept invites' using errcode = '22023', hint = 'NOT_ACCEPTING'; end if;
  if exists (select 1 from public.cordada_members m where m.cordada_id = c.id and m.patient_id = t.patient_id and m.status = 'ativo') then raise exception 'already in this cordada' using errcode = '23505', hint = 'ALREADY_MEMBER'; end if;
  select i.status into v_status from public.cordada_invites i where i.cordada_id = c.id and i.invitee_patient_id = t.patient_id order by i.created_at desc limit 1;
  if v_status = 'pendente' then raise exception 'invite already sent' using errcode = '23505', hint = 'DUPLICATE_INVITE'; end if;
  if v_status = 'recusado' then raise exception 'invite was declined' using errcode = '22023', hint = 'INVITE_DECLINED'; end if;
  select count(*)::int into v_n from public.cordada_members m where m.cordada_id = c.id and m.status = 'ativo';
  select count(*)::int into v_pend from public.cordada_invites i where i.cordada_id = c.id and i.status = 'pendente';
  if v_n + v_pend >= private.cordada_max_members() then raise exception 'cordada is full' using errcode = '22023', hint = 'CORDADA_FULL'; end if;
  if exists (select 1 from public.expedition_participants p where p.expedition_id = c.expedition_id and p.patient_id = t.patient_id and p.status = 'ativa') then raise exception 'already climbing this expedition' using errcode = '23505', hint = 'ALREADY_JOINED'; end if;
  insert into public.cordada_invites (cordada_id, kind, invited_by, invitee_patient_id) values (c.id, 'lista', v_pat, t.patient_id) returning id into v_inv;
  return jsonb_build_object('invite_id', v_inv, 'nickname', t.nickname, 'avatar_key', t.avatar_key);
end $$;

-- prévia do convite por código/link: só da MINHA clínica; de outra clínica responde como se não existisse
create or replace function public.cordada_invite_preview(p_code text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; c public.cordadas%rowtype; e public.expeditions%rowtype; l public.community_profiles%rowtype; v_n int; v_state text; v_today date := private.brt_date(now());
begin
  select g.patient_id, g.clinic_id into v_pat, v_clinic from private.cordada_guard() g;
  select * into c from public.cordadas x where x.invite_code = upper(btrim(coalesce(p_code, '')));
  if not found or c.clinic_id <> v_clinic then return jsonb_build_object('found', false, 'state', 'indisponivel'); end if;
  select * into e from public.expeditions x where x.id = c.expedition_id;
  select * into l from public.community_profiles cp where cp.patient_id = c.leader_patient_id;
  select count(*)::int into v_n from public.cordada_members m where m.cordada_id = c.id and m.status = 'ativo';
  v_state := case
    when exists (select 1 from public.cordada_members m where m.cordada_id = c.id and m.patient_id = v_pat and m.status = 'ativo') then 'ja_membro'
    when c.status <> 'ativa' then 'encerrada'
    when e.window_start is not null and (v_today < e.window_start or v_today > e.window_end) then 'fora_da_janela'
    when v_n >= private.cordada_max_members() then 'cheia'
    when exists (select 1 from public.expedition_participants p where p.expedition_id = c.expedition_id and p.patient_id = v_pat and p.status = 'ativa') then 'ja_sobe'
    else 'aberta' end;
  return jsonb_build_object('found', true, 'state', v_state, 'cordada_id', c.id, 'members', v_n, 'max_members', private.cordada_max_members(),
    'expedition', jsonb_build_object('id', e.id, 'slug', e.slug, 'title', e.title, 'cover_url', e.cover_url, 'duration_days', e.duration_days, 'goal_meters', e.goal_meters),
    'leader', jsonb_build_object('nickname', l.nickname, 'avatar_key', l.avatar_key));
end $$;

-- aceitar ou recusar: por convite da lista (p_invite) ou por código/link (p_code)
create or replace function public.respond_cordada_invite(p_accept boolean, p_invite uuid default null, p_code text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; i public.cordada_invites%rowtype; c public.cordadas%rowtype; v_member uuid; v_cordada uuid; v_exp uuid;
begin
  select g.patient_id, g.clinic_id into v_pat, v_clinic from private.cordada_guard() g;
  if p_accept is null or (p_invite is null) = (p_code is null) then raise exception 'inform invite or code and the answer' using errcode = '22023', hint = 'BAD_REQUEST'; end if;
  perform pg_advisory_xact_lock(hashtextextended('cordada_join:' || v_pat::text, 0));
  if p_invite is not null then
    select * into i from public.cordada_invites x where x.id = p_invite and x.invitee_patient_id = v_pat for update;
    if not found then raise exception 'invite not found' using errcode = 'P0002', hint = 'NOT_FOUND'; end if;
    v_cordada := i.cordada_id;
    perform pg_advisory_xact_lock(hashtextextended('cordada:' || v_cordada::text, 0));
    select * into i from public.cordada_invites x where x.id = p_invite for update;
    if i.status <> 'pendente' then raise exception 'invite already answered' using errcode = '23505', hint = 'ALREADY_RESPONDED'; end if;
    if not p_accept then
      update public.cordada_invites set status = 'recusado', responded_at = now() where id = i.id;
      return jsonb_build_object('accepted', false, 'cordada_id', v_cordada);
    end if;
    v_member := private.cordada_add_member(v_cordada, v_pat, 'member');
    update public.cordada_invites set status = 'aceito', responded_at = now() where id = i.id;
  else
    select * into c from public.cordadas x where x.invite_code = upper(btrim(p_code));
    if not found or c.clinic_id <> v_clinic then raise exception 'invite not found' using errcode = 'P0002', hint = 'NOT_FOUND'; end if;
    v_cordada := c.id;
    perform pg_advisory_xact_lock(hashtextextended('cordada:' || v_cordada::text, 0));
    if exists (select 1 from public.cordada_members m where m.cordada_id = v_cordada and m.patient_id = v_pat and m.status = 'ativo') then raise exception 'already in this cordada' using errcode = '23505', hint = 'ALREADY_MEMBER'; end if;
    if not p_accept then
      update public.cordada_invites set status = 'recusado', responded_at = now() where cordada_id = v_cordada and invitee_patient_id = v_pat and status = 'pendente';
      if not found then insert into public.cordada_invites (cordada_id, kind, invited_by, invitee_patient_id, status, responded_at) values (v_cordada, 'codigo', c.leader_patient_id, v_pat, 'recusado', now()); end if;
      return jsonb_build_object('accepted', false, 'cordada_id', v_cordada);
    end if;
    v_member := private.cordada_add_member(v_cordada, v_pat, 'member');
    update public.cordada_invites set status = 'aceito', responded_at = now() where cordada_id = v_cordada and invitee_patient_id = v_pat and status = 'pendente';
    if not found then insert into public.cordada_invites (cordada_id, kind, invited_by, invitee_patient_id, status, responded_at) values (v_cordada, 'codigo', c.leader_patient_id, v_pat, 'aceito', now()); end if;
  end if;
  select c2.expedition_id into v_exp from public.cordadas c2 where c2.id = v_cordada;
  return jsonb_build_object('accepted', true, 'cordada_id', v_cordada, 'expedition_id', v_exp, 'member_id', v_member);
end $$;

create or replace function public.leave_cordada(p_cordada uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; m public.cordada_members%rowtype; v_next uuid; v_today date := private.brt_date(now());
begin
  select g.patient_id, g.clinic_id into v_pat, v_clinic from private.cordada_guard() g;
  perform pg_advisory_xact_lock(hashtextextended('cordada:' || p_cordada::text, 0));
  select * into m from public.cordada_members x where x.cordada_id = p_cordada and x.patient_id = v_pat and x.status = 'ativo' for update;
  if not found then raise exception 'not in this cordada' using errcode = '42501', hint = 'NOT_MEMBER'; end if;
  update public.cordada_members set status = 'saiu', left_on = v_today where id = m.id;
  update public.expedition_participants set status = 'abandonada', finished_at = now() where id = m.participant_id and status = 'ativa';
  if m.role = 'leader' then
    select x.patient_id into v_next from public.cordada_members x where x.cordada_id = p_cordada and x.status = 'ativo' order by x.joined_on, x.created_at limit 1;
    if v_next is not null then
      update public.cordada_members set role = 'leader' where cordada_id = p_cordada and patient_id = v_next and status = 'ativo';
      update public.cordadas set leader_patient_id = v_next where id = p_cordada;
    end if;
  end if;
  perform private.cordada_refresh(p_cordada);
  return jsonb_build_object('left', true);
end $$;

-- visão geral: minhas cordadas, convites pendentes para mim, meu perfil de comunidade e os limites
create or replace function public.my_cordadas() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; v_cords jsonb; v_inv jsonb; v_today date := private.brt_date(now());
begin
  select g.patient_id, g.clinic_id into v_pat, v_clinic from private.cordada_guard() g;
  perform private.ensure_community_profile(v_pat);
  perform private.cordada_refresh_patient(v_pat);
  select coalesce(jsonb_agg(x.j order by x.s desc, x.t desc), '[]'::jsonb) into v_cords from (
    select (c.status = 'ativa') as s, c.created_at as t, jsonb_build_object('cordada_id', c.id, 'status', c.status, 'role', m.role,
      'expedition', jsonb_build_object('id', e.id, 'slug', e.slug, 'title', e.title, 'cover_url', e.cover_url, 'total_days', e.duration_days),
      'members', (select count(*) from public.cordada_members mm where mm.cordada_id = c.id and mm.status = 'ativo'),
      'up_today', (select count(*) from public.cordada_members mm where mm.cordada_id = c.id and mm.status = 'ativo' and private.cordada_member_state(mm.id, v_today) in ('subiu', 'protegido')),
      'my_today', private.cordada_member_state(m.id, v_today)) as j
    from public.cordada_members m join public.cordadas c on c.id = m.cordada_id join public.expeditions e on e.id = c.expedition_id
    where m.patient_id = v_pat and m.status = 'ativo' and c.status in ('ativa', 'concluida', 'encerrada') order by c.created_at desc limit 20) x;
  select coalesce(jsonb_agg(jsonb_build_object('invite_id', i.id, 'cordada_id', c.id, 'created_at', i.created_at,
      'expedition', jsonb_build_object('id', e.id, 'slug', e.slug, 'title', e.title, 'cover_url', e.cover_url, 'duration_days', e.duration_days),
      'from', jsonb_build_object('nickname', cp.nickname, 'avatar_key', cp.avatar_key),
      'members', (select count(*) from public.cordada_members mm where mm.cordada_id = c.id and mm.status = 'ativo')) order by i.created_at desc), '[]'::jsonb) into v_inv
    from public.cordada_invites i join public.cordadas c on c.id = i.cordada_id join public.expeditions e on e.id = c.expedition_id
    left join public.community_profiles cp on cp.patient_id = i.invited_by
   where i.invitee_patient_id = v_pat and i.status = 'pendente' and c.status = 'ativa';
  return jsonb_build_object('limits', jsonb_build_object('min', private.cordada_min_members(), 'max', private.cordada_max_members(), 'weekly_protections', private.cordada_weekly_protections()),
    'profile', public.my_community_profile(), 'cordadas', v_cords, 'invites', v_inv);
end $$;

-- a cordada: membros (só apelido e avatar), quem subiu hoje/ontem, proteção da semana, sequência, código (só o líder)
create or replace function public.my_cordada(p_cordada uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pat uuid; v_clinic uuid; c public.cordadas%rowtype; e public.expeditions%rowtype; me public.cordada_members%rowtype;
  v_today date := private.brt_date(now()); v_yday date := private.brt_date(now()) - 1; v_members jsonb; v_pending jsonb; v_n int; v_up int;
  v_ws_t date; v_ws_y date; v_avail_t boolean; v_avail_y boolean; v_me_t text; v_me_y text; v_ok_base boolean;
begin
  select g.patient_id, g.clinic_id into v_pat, v_clinic from private.cordada_guard() g;
  select * into c from public.cordadas x where x.id = p_cordada;
  if not found or not private.cordada_is_member(c.id) then raise exception 'not in this cordada' using errcode = '42501', hint = 'NOT_MEMBER'; end if;
  perform private.cordada_refresh(c.id);
  select * into c from public.cordadas x where x.id = p_cordada;
  select * into me from public.cordada_members m where m.cordada_id = c.id and m.patient_id = v_pat and m.status = 'ativo';
  select * into e from public.expeditions x where x.id = c.expedition_id;
  select count(*)::int into v_n from public.cordada_members m where m.cordada_id = c.id and m.status = 'ativo';
  v_ws_t := private.cordada_week_start(v_today); v_ws_y := private.cordada_week_start(v_yday);
  v_avail_t := (select count(*) from public.cordada_protections pr where pr.cordada_id = c.id and pr.week_start = v_ws_t) < private.cordada_weekly_protections();
  v_avail_y := (select count(*) from public.cordada_protections pr where pr.cordada_id = c.id and pr.week_start = v_ws_y) < private.cordada_weekly_protections();
  v_me_t := private.cordada_member_state(me.id, v_today); v_me_y := private.cordada_member_state(me.id, v_yday);
  v_ok_base := c.status = 'ativa' and v_n >= private.cordada_min_members();

  select coalesce(jsonb_agg(jsonb_build_object(
      'member_id', m.id, 'nickname', coalesce(cp.nickname, 'Alpinista'), 'avatar_key', coalesce(cp.avatar_key, 'tigre'), 'role', m.role, 'is_me', m.patient_id = v_pat,
      'today', s.t, 'yesterday', s.y,
      'can_hold_today', v_ok_base and v_avail_t and m.patient_id <> v_pat and s.t = 'nao_subiu' and v_me_t = 'subiu',
      'can_hold_yesterday', v_ok_base and v_avail_y and m.patient_id <> v_pat and s.y = 'nao_subiu' and v_me_y = 'subiu',
      'can_cheer', c.status = 'ativa' and m.patient_id <> v_pat,
      'cheered_today', exists (select 1 from public.cordada_incentives i where i.cordada_id = c.id and i.from_patient = v_pat and i.to_patient = m.patient_id and i.day = v_today))
    order by (m.role = 'leader') desc, m.joined_on, m.created_at), '[]'::jsonb) into v_members
    from public.cordada_members m left join public.community_profiles cp on cp.patient_id = m.patient_id
    cross join lateral (select private.cordada_member_state(m.id, v_today) as t, private.cordada_member_state(m.id, v_yday) as y) s
   where m.cordada_id = c.id and m.status = 'ativo';
  select count(*)::int into v_up from public.cordada_members m where m.cordada_id = c.id and m.status = 'ativo' and private.cordada_member_state(m.id, v_today) in ('subiu', 'protegido');

  if c.leader_patient_id = v_pat then
    select coalesce(jsonb_agg(jsonb_build_object('invite_id', i.id, 'nickname', coalesce(cp.nickname, 'Alpinista'), 'avatar_key', coalesce(cp.avatar_key, 'tigre'), 'created_at', i.created_at) order by i.created_at), '[]'::jsonb) into v_pending
      from public.cordada_invites i left join public.community_profiles cp on cp.patient_id = i.invitee_patient_id where i.cordada_id = c.id and i.status = 'pendente';
  else v_pending := '[]'::jsonb; end if;

  return jsonb_build_object('cordada_id', c.id, 'status', c.status, 'role', me.role, 'is_leader', c.leader_patient_id = v_pat, 'today', v_today,
    'expedition', jsonb_build_object('id', e.id, 'slug', e.slug, 'title', e.title, 'cover_url', e.cover_url, 'total_days', e.duration_days, 'goal_meters', e.goal_meters),
    'invite_code', case when c.leader_patient_id = v_pat and c.status = 'ativa' then c.invite_code end,
    'limits', jsonb_build_object('min', private.cordada_min_members(), 'max', private.cordada_max_members(), 'weekly_protections', private.cordada_weekly_protections()),
    'members_count', v_n, 'up_today', v_up, 'streak', private.cordada_streak(c.id),
    'protection', jsonb_build_object('week_start', v_ws_t, 'available_today', v_avail_t, 'available_yesterday', v_avail_y,
      'used_this_week', (select count(*) from public.cordada_protections pr where pr.cordada_id = c.id and pr.week_start = v_ws_t)),
    'members', v_members, 'pending_invites', v_pending);
end $$;

-- segurar a corda: quem JÁ cumpriu o dia segura quem NÃO cumpriu (hoje ou ontem); 1 proteção por semana por cordada
create or replace function public.hold_rope(p_cordada uuid, p_member uuid, p_day date default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pat uuid; v_clinic uuid; c public.cordadas%rowtype; me public.cordada_members%rowtype; t public.cordada_members%rowtype; tp public.expedition_participants%rowtype; e public.expeditions%rowtype;
  v_today date := private.brt_date(now()); v_day date; v_ws date; v_n int; v_concluded boolean := false; v_tstate text;
begin
  select g.patient_id, g.clinic_id into v_pat, v_clinic from private.cordada_guard() g;
  perform pg_advisory_xact_lock(hashtextextended('cordada:' || p_cordada::text, 0));
  select * into c from public.cordadas x where x.id = p_cordada;
  if not found or not private.cordada_is_member(c.id) then raise exception 'not in this cordada' using errcode = '42501', hint = 'NOT_MEMBER'; end if;
  if c.status <> 'ativa' then raise exception 'cordada is closed' using errcode = '22023', hint = 'CORDADA_CLOSED'; end if;
  select * into me from public.cordada_members m where m.cordada_id = c.id and m.patient_id = v_pat and m.status = 'ativo';
  select * into t from public.cordada_members m where m.id = p_member and m.cordada_id = c.id and m.status = 'ativo';
  if not found then raise exception 'member not found' using errcode = 'P0002', hint = 'NOT_FOUND'; end if;
  if t.patient_id = v_pat then raise exception 'cannot hold your own rope' using errcode = '22023', hint = 'SELF_HOLD'; end if;
  select count(*)::int into v_n from public.cordada_members m where m.cordada_id = c.id and m.status = 'ativo';
  if v_n < private.cordada_min_members() then raise exception 'cordada needs more members' using errcode = '22023', hint = 'CORDADA_TOO_SMALL'; end if;
  v_day := coalesce(p_day, v_today);
  if v_day not in (v_today, v_today - 1) then raise exception 'only today or yesterday can be held' using errcode = '22023', hint = 'INVALID_DAY'; end if;
  if private.cordada_member_state(me.id, v_day) is distinct from 'subiu' then raise exception 'only who climbed that day holds the rope' using errcode = '22023', hint = 'HOLDER_MUST_CLIMB'; end if;
  v_tstate := private.cordada_member_state(t.id, v_day);
  if v_tstate is null then raise exception 'member was not in the cordada that day' using errcode = '22023', hint = 'INVALID_DAY'; end if;
  if v_tstate = 'subiu' then raise exception 'member already climbed that day' using errcode = '22023', hint = 'NOT_NEEDED'; end if;
  if v_tstate = 'protegido' then raise exception 'day already protected' using errcode = '23505', hint = 'ALREADY_PROTECTED'; end if;
  select * into tp from public.expedition_participants p where p.id = t.participant_id;
  if tp.status <> 'ativa' then raise exception 'member is not climbing' using errcode = '22023', hint = 'NOT_ACTIVE'; end if;
  select * into e from public.expeditions x where x.id = c.expedition_id;
  if v_day > private.expedition_anchor(e.window_start, tp.started_on) + e.duration_days - 1 then raise exception 'day is outside the expedition' using errcode = '22023', hint = 'INVALID_DAY'; end if;
  v_ws := private.cordada_week_start(v_day);
  if (select count(*) from public.cordada_protections pr where pr.cordada_id = c.id and pr.week_start = v_ws) >= private.cordada_weekly_protections() then
    raise exception 'this week protection was already used' using errcode = '22023', hint = 'WEEK_LIMIT';
  end if;
  insert into public.cordada_protections (cordada_id, participant_id, protected_patient, protector_patient, day, week_start) values (c.id, t.participant_id, t.patient_id, v_pat, v_day, v_ws);
  -- o dia protegido conta para chegar ao cume: se fechou a meta, conclui e concede
  if private.expedition_effective_meters(tp.id) >= e.goal_meters then
    update public.expedition_participants set status = 'concluida', finished_at = now() where id = tp.id and status = 'ativa';
    v_concluded := true;
    perform private.cordada_on_complete(t.patient_id, tp.id);
    perform private.expedition_award(t.patient_id);
  end if;
  perform private.expedition_award(v_pat);
  return jsonb_build_object('protected', true, 'day', v_day, 'member_id', t.id, 'week_start', v_ws, 'completed', v_concluded, 'streak', private.cordada_streak(c.id));
end $$;

-- incentivo ("Dar força"): 1 por colega por dia, sem texto; 25 enviados = medalha Segurou a Corda
create or replace function public.send_cordada_incentive(p_cordada uuid, p_member uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; c public.cordadas%rowtype; t public.cordada_members%rowtype; v_total int; v_aw jsonb;
begin
  select g.patient_id, g.clinic_id into v_pat, v_clinic from private.cordada_guard() g;
  perform pg_advisory_xact_lock(hashtextextended('cordada:' || p_cordada::text, 0));
  select * into c from public.cordadas x where x.id = p_cordada;
  if not found or not private.cordada_is_member(c.id) then raise exception 'not in this cordada' using errcode = '42501', hint = 'NOT_MEMBER'; end if;
  if c.status <> 'ativa' then raise exception 'cordada is closed' using errcode = '22023', hint = 'CORDADA_CLOSED'; end if;
  select * into t from public.cordada_members m where m.id = p_member and m.cordada_id = c.id and m.status = 'ativo';
  if not found then raise exception 'member not found' using errcode = 'P0002', hint = 'NOT_FOUND'; end if;
  if t.patient_id = v_pat then raise exception 'cannot cheer yourself' using errcode = '22023', hint = 'SELF_CHEER'; end if;
  begin
    insert into public.cordada_incentives (cordada_id, from_patient, to_patient, day) values (c.id, v_pat, t.patient_id, private.brt_date(now()));
  exception when unique_violation then
    raise exception 'already cheered today' using errcode = '23505', hint = 'ALREADY_SENT';
  end;
  v_aw := private.expedition_award(v_pat);
  select count(*)::int into v_total from public.cordada_incentives i where i.from_patient = v_pat;
  return jsonb_build_object('sent', true, 'total_sent', v_total, 'achievements', v_aw->'items');
end $$;

-- ───────────────────────── Grants: só authenticated executa; anon nada; privadas sem execução
revoke all on function private.cordada_min_members(), private.cordada_max_members(), private.cordada_weekly_protections(), private.cordada_incentives_for_medal(),
  private.cordada_invites_for_guia(), private.community_avatar_ok(text), private.cordada_actor(), private.cordada_guard(), private.cordada_week_start(date),
  private.cordada_new_code(), private.ensure_community_profile(uuid), private.cordada_member_state(uuid, date), private.cordada_streak(uuid),
  private.expedition_protected_days(uuid), private.expedition_effective_meters(uuid), private.cordada_refresh(uuid), private.cordada_award_members(uuid, uuid),
  private.cordada_on_complete(uuid, uuid), private.cordada_refresh_patient(uuid), private.cordada_add_member(uuid, uuid, text), private.cordada_create(uuid, uuid, uuid)
  from public, anon, authenticated;
revoke all on function private.cordada_is_member(uuid) from public, anon;
grant execute on function private.cordada_is_member(uuid) to authenticated;           -- as policies chamam como a própria paciente (só devolve sim/não)
revoke all on function public.create_cordada(uuid), public.my_community_profile(), public.update_community_profile(text, text, boolean), public.list_invitable_patients(uuid, text),
  public.invite_to_cordada(uuid, uuid), public.cordada_invite_preview(text), public.respond_cordada_invite(boolean, uuid, text), public.leave_cordada(uuid),
  public.my_cordadas(), public.my_cordada(uuid), public.hold_rope(uuid, uuid, date), public.send_cordada_incentive(uuid, uuid) from public, anon;
grant execute on function public.create_cordada(uuid), public.my_community_profile(), public.update_community_profile(text, text, boolean), public.list_invitable_patients(uuid, text),
  public.invite_to_cordada(uuid, uuid), public.cordada_invite_preview(text), public.respond_cordada_invite(boolean, uuid, text), public.leave_cordada(uuid),
  public.my_cordadas(), public.my_cordada(uuid), public.hold_rope(uuid, uuid, date), public.send_cordada_incentive(uuid, uuid) to authenticated;
revoke all on function public.join_expedition(uuid, text), public.my_expeditions_hub(), public.claim_expedition_day(uuid), public.my_achievements() from public, anon;
grant execute on function public.join_expedition(uuid, text), public.my_expeditions_hub(), public.claim_expedition_day(uuid), public.my_achievements() to authenticated;
revoke all on function private.expedition_settle(uuid), private.achievement_catalog(), private.expedition_metrics(uuid), private.expedition_award(uuid) from public, anon, authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261203130000','20261203130000_c2280_e3_cordada.sql','C2280-E3: cordada de 2 a 4 da mesma clínica, convite (código/link/lista), aceite, segurar a corda (1 por semana), incentivos, perfil de comunidade e medalhas de cordada.','C2280-E3');
