-- =====================================================================================
-- Quadro #2280 · Entrega 4 — Mural da cordada e da comunidade da clínica: mensagens, reações, denúncia e moderação pela equipe.
--
-- FONTE: plano do cliente "mensagens e reações, sem foto de corpo ou de prato, denúncia pelo paciente e moderação pela equipe no painel"
--   e PDF "Vertexa · Expedições" ("Sem foto do corpo ou da dieta na cordada. Isso fica com a clínica"; "Apelido e avatar por padrão").
--   O PDF não traz número de denúncias nem limite de mensagens: valem as decisões abaixo (constantes de uma linha em private.mural_*()).
--
-- DECISÕES (troca fácil, tudo em funções private.mural_*):
--   1. Dois murais: 'cordada' (só membros ativos da cordada) e 'comunidade' (todos os pacientes da clínica com Expedições ligada). Isolamento total entre clínicas.
--   2. SÓ TEXTO, sem foto, sem link: é o jeito mais simples e seguro de cumprir "sem foto de corpo ou de prato". Até 500 caracteres.
--   3. Autor sai SÓ com apelido, avatar e id opaco (community_profiles.handle); nunca patient_id, nome ou e-mail. Ninguém lê a tabela de mensagens
--      de outro paciente por SELECT (RLS só devolve as próprias); o mural inteiro vem pelas RPCs.
--   4. Reações de um conjunto fixo: forca, aplauso, coracao; uma de cada tipo por paciente por mensagem; a mesma chamada liga e desliga.
--   5. Paciente apaga a PRÓPRIA mensagem (some, fica guardada como removida pelo autor). Nunca a de outro.
--   6. Denúncia com motivo (ofensivo, spam, dado_pessoal, outro): a mensagem some NA HORA para quem denunciou; com 3 denúncias abertas de pacientes diferentes
--      ela sai do mural de todos até a equipe decidir. Uma denúncia por paciente por mensagem; não denuncia a própria.
--   7. Equipe (admin da clínica, ou profissional clínico/gestor; Recepção, Financeiro e Estoque NÃO): lista as denunciadas DA PRÓPRIA clínica e decide.
--      'manter' volta ao mural e zera as denúncias abertas (quem denunciou continua sem ver); 'remover' some para todos e grava quem removeu e quando.
--      Toda decisão entra em mural_moderation_log.
--   8. Proteção: no máximo 5 mensagens por minuto por paciente; filtro mínimo de dados pessoais (e-mail, telefone BR com DDD e link) no texto.
--      O filtro é barato e NÃO é à prova de burla: a denúncia e a equipe cobrem o resto.
--      (created_at e last_read_at usam clock_timestamp(): relógio real mesmo dentro de uma transação, necessário para contar o 'novo' com precisão.)
--   9. Notificação só dentro do app: contador de novas (mural_unread) e mural_mark_read.
--
-- Tabelas (RLS ligada; paciente só LÊ o que é dele): mural_posts, mural_reactions, mural_reports, mural_reads, mural_moderation_log.
-- Reversão: drop das RPCs public.mural_*, das private.mural_* e das 5 tabelas.
-- =====================================================================================

-- ───────────────────────── Constantes (um lugar só)
create or replace function private.mural_max_chars() returns int language sql immutable set search_path = '' as $$ select 500 $$;
create or replace function private.mural_posts_per_minute() returns int language sql immutable set search_path = '' as $$ select 5 $$;
create or replace function private.mural_report_threshold() returns int language sql immutable set search_path = '' as $$ select 3 $$;
create or replace function private.mural_reaction_kinds() returns text[] language sql immutable set search_path = '' as $$ select array['forca','aplauso','coracao'] $$;
create or replace function private.mural_report_reasons() returns text[] language sql immutable set search_path = '' as $$ select array['ofensivo','spam','dado_pessoal','outro'] $$;

-- filtro mínimo de dados pessoais: e-mail, link e telefone BR com DDD (10 ou 11 dígitos). Números soltos ("1000 2000 3000 m") passam.
create or replace function private.mural_has_pii(p_text text) returns boolean language sql immutable set search_path = '' as $$
  select p_text ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}'
      or p_text ~* '(https?://|www\.)'
      or p_text ~ '(^|[^0-9])(\+?55[ .-]?)?\(?[1-9][0-9]\)?[ .-]?9?[0-9]{4}[ .-]?[0-9]{4}([^0-9]|$)'
$$;

-- ───────────────────────── Tabelas
create table if not exists public.mural_posts (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  scope text not null check (scope in ('cordada','comunidade')),
  cordada_id uuid references public.cordadas(id) on delete cascade,
  author_patient uuid not null references public.patients(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  status text not null default 'ativa' check (status in ('ativa','em_revisao','removida')),
  removed_by text check (removed_by in ('autor','equipe')),
  removed_by_profile uuid references public.profiles(id) on delete set null,
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint mural_posts_scope_cordada check ((scope = 'cordada') = (cordada_id is not null)),
  constraint mural_posts_removed_ok check ((status = 'removida') = (removed_by is not null))
);
create index if not exists mural_posts_feed_idx on public.mural_posts (clinic_id, scope, cordada_id, created_at desc, id desc);
create index if not exists mural_posts_author_idx on public.mural_posts (author_patient, created_at desc);
create index if not exists mural_posts_review_idx on public.mural_posts (clinic_id, status) where status <> 'removida';

create table if not exists public.mural_reactions (
  post_id uuid not null references public.mural_posts(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  kind text not null check (kind in ('forca','aplauso','coracao')),
  created_at timestamptz not null default now(),
  primary key (post_id, patient_id, kind)
);
create index if not exists mural_reactions_patient_idx on public.mural_reactions (patient_id);

create table if not exists public.mural_reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.mural_posts(id) on delete cascade,
  reporter_patient uuid not null references public.patients(id) on delete cascade,
  reason text not null check (reason in ('ofensivo','spam','dado_pessoal','outro')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique (post_id, reporter_patient)
);
create index if not exists mural_reports_open_idx on public.mural_reports (post_id) where resolved_at is null;
create index if not exists mural_reports_reporter_idx on public.mural_reports (reporter_patient);

create table if not exists public.mural_reads (
  patient_id uuid not null references public.patients(id) on delete cascade,
  scope text not null check (scope in ('cordada','comunidade')),
  cordada_id uuid references public.cordadas(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  constraint mural_reads_scope_cordada check ((scope = 'cordada') = (cordada_id is not null))
);
create unique index if not exists mural_reads_key on public.mural_reads (patient_id, scope, coalesce(cordada_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table if not exists public.mural_moderation_log (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.mural_posts(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  action text not null check (action in ('manter','remover')),
  by_profile uuid references public.profiles(id) on delete set null,
  open_reports int not null,
  created_at timestamptz not null default now()
);
create index if not exists mural_moderation_log_clinic_idx on public.mural_moderation_log (clinic_id, created_at desc);

-- ───────────────────────── Helpers privados
-- equipe que pode moderar: admin/dono da clínica; ou profissional ativo sem papel administrativo, ou com papel que não seja só Recepção/Financeiro/Estoque (ex.: gestor)
create or replace function private.mural_staff(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_clinic is not null and (
    private.is_clinic_admin(p_clinic)
    or exists (
      select 1 from public.professionals pr
       where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active'
         and (not exists (select 1 from public.clinic_staff_roles r where r.professional_id = pr.id and r.clinic_id = p_clinic)
              or exists (select 1 from public.clinic_staff_roles r where r.professional_id = pr.id and r.clinic_id = p_clinic and r.role not in ('recepcao','financeiro','estoquista')))))
$$;

-- paciente + clínica ligada + acesso ao mural pedido (cordada: membro ativo da MESMA clínica)
create or replace function private.mural_access(p_scope text, p_cordada uuid) returns table (patient_id uuid, clinic_id uuid) language plpgsql stable security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid;
begin
  select g.patient_id, g.clinic_id into v_pat, v_clinic from private.cordada_guard() g;
  if p_scope is null or p_scope not in ('cordada','comunidade') then raise exception 'unknown mural' using errcode = '22023', hint = 'SCOPE_INVALID'; end if;
  if p_scope = 'comunidade' then
    if p_cordada is not null then raise exception 'community mural has no cordada' using errcode = '22023', hint = 'SCOPE_INVALID'; end if;
  else
    if p_cordada is null or not exists (select 1 from public.cordada_members m join public.cordadas c on c.id = m.cordada_id
        where m.cordada_id = p_cordada and m.patient_id = v_pat and m.status = 'ativo' and c.clinic_id = v_clinic) then
      raise exception 'not in this cordada' using errcode = '42501', hint = 'NOT_MEMBER';
    end if;
  end if;
  return query select v_pat, v_clinic;
end $$;

-- a mensagem aparece para ESTE paciente? (mural certo, da clínica dele, ativa, e que ele não denunciou)
create or replace function private.mural_post_visible(p_post uuid, p_pat uuid, p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.mural_posts p
     where p.id = p_post and p.clinic_id = p_clinic and p.status = 'ativa'
       and (p.scope = 'comunidade' or exists (select 1 from public.cordada_members m where m.cordada_id = p.cordada_id and m.patient_id = p_pat and m.status = 'ativo'))
       and not exists (select 1 from public.mural_reports r where r.post_id = p.id and r.reporter_patient = p_pat))
$$;

-- a mensagem como o app vê: só apelido, avatar e id opaco do autor
create or replace function private.mural_item(p_post uuid, p_pat uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'scope', p.scope, 'body', p.body, 'created_at', p.created_at, 'is_mine', p.author_patient = p_pat,
    'author', jsonb_build_object('handle', cp.handle, 'nickname', cp.nickname, 'avatar_key', cp.avatar_key),
    'reactions', (select jsonb_agg(jsonb_build_object('kind', u.k,
        'count', (select count(*) from public.mural_reactions r where r.post_id = p.id and r.kind = u.k),
        'mine', exists (select 1 from public.mural_reactions r where r.post_id = p.id and r.kind = u.k and r.patient_id = p_pat)) order by u.ord)
      from unnest(private.mural_reaction_kinds()) with ordinality as u(k, ord)))
    from public.mural_posts p join public.community_profiles cp on cp.patient_id = p.author_patient
   where p.id = p_post
$$;

-- ───────────────────────── RLS: só leitura, e só do que é do próprio paciente (nada de outro autor sai por SELECT)
alter table public.mural_posts enable row level security;
alter table public.mural_reactions enable row level security;
alter table public.mural_reports enable row level security;
alter table public.mural_reads enable row level security;
alter table public.mural_moderation_log enable row level security;
revoke all on public.mural_posts, public.mural_reactions, public.mural_reports, public.mural_reads, public.mural_moderation_log from anon, authenticated;
grant select on public.mural_posts, public.mural_reactions, public.mural_reports, public.mural_reads, public.mural_moderation_log to authenticated;

drop policy if exists mural_posts_select on public.mural_posts;
create policy mural_posts_select on public.mural_posts for select to authenticated using (author_patient = (select private.current_patient_id()));
drop policy if exists mural_reactions_select on public.mural_reactions;
create policy mural_reactions_select on public.mural_reactions for select to authenticated using (patient_id = (select private.current_patient_id()));
drop policy if exists mural_reports_select on public.mural_reports;
create policy mural_reports_select on public.mural_reports for select to authenticated using (reporter_patient = (select private.current_patient_id()));
drop policy if exists mural_reads_select on public.mural_reads;
create policy mural_reads_select on public.mural_reads for select to authenticated using (patient_id = (select private.current_patient_id()));
drop policy if exists mural_moderation_log_select on public.mural_moderation_log;
create policy mural_moderation_log_select on public.mural_moderation_log for select to authenticated using (private.mural_staff(clinic_id));

-- ───────────────────────── RPCs do paciente (SECURITY DEFINER, search_path fixo, só authenticated)
create or replace function public.mural_post(p_scope text, p_cordada uuid, p_body text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; v_body text := btrim(coalesce(p_body, '')); v_id uuid; v_n int;
begin
  select a.patient_id, a.clinic_id into v_pat, v_clinic from private.mural_access(p_scope, p_cordada) a;
  if p_scope = 'cordada' and (select c.status from public.cordadas c where c.id = p_cordada) <> 'ativa' then
    raise exception 'cordada is closed' using errcode = '22023', hint = 'CORDADA_CLOSED';
  end if;
  if v_body = '' then raise exception 'message is empty' using errcode = '22023', hint = 'BODY_EMPTY'; end if;
  if char_length(v_body) > private.mural_max_chars() then raise exception 'message is too long' using errcode = '22023', hint = 'BODY_TOO_LONG'; end if;
  if private.mural_has_pii(v_body) then raise exception 'message has personal data' using errcode = '22023', hint = 'BODY_PII'; end if;
  perform pg_advisory_xact_lock(hashtextextended('mural:' || v_pat::text, 0));
  select count(*)::int into v_n from public.mural_posts p where p.author_patient = v_pat and p.created_at > clock_timestamp() - interval '1 minute';
  if v_n >= private.mural_posts_per_minute() then raise exception 'too many messages, wait a minute' using errcode = '54000', hint = 'RATE_LIMIT'; end if;
  perform private.ensure_community_profile(v_pat);
  insert into public.mural_posts (clinic_id, scope, cordada_id, author_patient, body, created_at) values (v_clinic, p_scope, p_cordada, v_pat, v_body, clock_timestamp()) returning id into v_id;
  return private.mural_item(v_id, v_pat);
end $$;

-- mais novas primeiro; cursor = (created_at, id) da última mensagem recebida
create or replace function public.mural_list(p_scope text, p_cordada uuid, p_before_at timestamptz default null, p_before_id uuid default null, p_limit int default 20)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; v_lim int := least(greatest(coalesce(p_limit, 20), 1), 50); v_ids uuid[]; v_more boolean; v_last_at timestamptz; v_last_id uuid;
begin
  select a.patient_id, a.clinic_id into v_pat, v_clinic from private.mural_access(p_scope, p_cordada) a;
  select array_agg(x.id order by x.created_at desc, x.id desc) into v_ids from (
    select p.id, p.created_at from public.mural_posts p
     where p.clinic_id = v_clinic and p.scope = p_scope and p.cordada_id is not distinct from p_cordada
       and (p_before_at is null or (p.created_at, p.id) < (p_before_at, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
       and private.mural_post_visible(p.id, v_pat, v_clinic)
     order by p.created_at desc, p.id desc limit v_lim + 1) x;
  v_ids := coalesce(v_ids, '{}');
  v_more := cardinality(v_ids) > v_lim;
  if v_more then v_ids := v_ids[1:v_lim]; end if;
  if cardinality(v_ids) > 0 then select p.created_at, p.id into v_last_at, v_last_id from public.mural_posts p where p.id = v_ids[cardinality(v_ids)]; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(private.mural_item(u.id, v_pat) order by u.ord) from unnest(v_ids) with ordinality u(id, ord)), '[]'::jsonb),
    'has_more', v_more, 'next_before_at', v_last_at, 'next_before_id', v_last_id);
end $$;

-- liga/desliga a reação do paciente (uma de cada tipo por mensagem)
create or replace function public.mural_react(p_post uuid, p_kind text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; v_on boolean;
begin
  select g.patient_id, g.clinic_id into v_pat, v_clinic from private.cordada_guard() g;
  if p_kind is null or not (p_kind = any (private.mural_reaction_kinds())) then raise exception 'unknown reaction' using errcode = '22023', hint = 'REACTION_INVALID'; end if;
  if not private.mural_post_visible(p_post, v_pat, v_clinic) then raise exception 'message not found' using errcode = 'P0002', hint = 'POST_NOT_FOUND'; end if;
  perform pg_advisory_xact_lock(hashtextextended('mural-react:' || p_post::text || v_pat::text, 0));
  if exists (select 1 from public.mural_reactions r where r.post_id = p_post and r.patient_id = v_pat and r.kind = p_kind) then
    delete from public.mural_reactions r where r.post_id = p_post and r.patient_id = v_pat and r.kind = p_kind; v_on := false;
  else
    insert into public.mural_reactions (post_id, patient_id, kind) values (p_post, v_pat, p_kind); v_on := true;
  end if;
  return jsonb_build_object('post_id', p_post, 'kind', p_kind, 'on', v_on, 'reactions', private.mural_item(p_post, v_pat)->'reactions');
end $$;

-- o paciente apaga só a PRÓPRIA mensagem
create or replace function public.mural_delete(p_post uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; p public.mural_posts%rowtype;
begin
  select g.patient_id, g.clinic_id into v_pat, v_clinic from private.cordada_guard() g;
  select * into p from public.mural_posts x where x.id = p_post and x.clinic_id = v_clinic for update;
  if not found or p.status = 'removida' then raise exception 'message not found' using errcode = 'P0002', hint = 'POST_NOT_FOUND'; end if;
  if p.author_patient <> v_pat then raise exception 'only the author deletes' using errcode = '42501', hint = 'NOT_AUTHOR'; end if;
  update public.mural_posts set status = 'removida', removed_by = 'autor', removed_at = now() where id = p.id;
  update public.mural_reports set resolved_at = now() where post_id = p.id and resolved_at is null;
  return jsonb_build_object('post_id', p.id, 'deleted', true);
end $$;

-- denúncia: some para quem denunciou; com N denúncias abertas some para todos até a equipe decidir
create or replace function public.mural_report(p_post uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; v_author uuid; v_open int; v_hidden boolean := false;
begin
  select g.patient_id, g.clinic_id into v_pat, v_clinic from private.cordada_guard() g;
  if p_reason is null or not (p_reason = any (private.mural_report_reasons())) then raise exception 'unknown reason' using errcode = '22023', hint = 'REASON_INVALID'; end if;
  if not private.mural_post_visible(p_post, v_pat, v_clinic) then raise exception 'message not found' using errcode = 'P0002', hint = 'POST_NOT_FOUND'; end if;
  select p.author_patient into v_author from public.mural_posts p where p.id = p_post for update;
  if v_author = v_pat then raise exception 'cannot report your own message' using errcode = '22023', hint = 'OWN_POST'; end if;
  insert into public.mural_reports (post_id, reporter_patient, reason) values (p_post, v_pat, p_reason);
  select count(*)::int into v_open from public.mural_reports r where r.post_id = p_post and r.resolved_at is null;
  if v_open >= private.mural_report_threshold() then
    update public.mural_posts set status = 'em_revisao' where id = p_post and status = 'ativa'; v_hidden := true;
  end if;
  return jsonb_build_object('post_id', p_post, 'reported', true, 'hidden_for_all', v_hidden);
end $$;

-- novas mensagens por mural (sem as minhas, sem as que denunciei); sem leitura registrada conta desde que entrei no mural
create or replace function public.mural_unread() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; v_comm int; v_since timestamptz; v_cord jsonb;
begin
  select g.patient_id, g.clinic_id into v_pat, v_clinic from private.cordada_guard() g;
  select coalesce(rd.last_read_at, cp.created_at, now()) into v_since from (select 1) d
    left join public.community_profiles cp on cp.patient_id = v_pat
    left join public.mural_reads rd on rd.patient_id = v_pat and rd.scope = 'comunidade';
  select count(*)::int into v_comm from public.mural_posts p
   where p.clinic_id = v_clinic and p.scope = 'comunidade' and p.status = 'ativa' and p.author_patient <> v_pat and p.created_at > v_since
     and not exists (select 1 from public.mural_reports r where r.post_id = p.id and r.reporter_patient = v_pat);
  select coalesce(jsonb_agg(jsonb_build_object('cordada_id', x.cordada_id, 'count', x.n) order by x.cordada_id), '[]'::jsonb) into v_cord from (
    select m.cordada_id, (select count(*)::int from public.mural_posts p
       where p.cordada_id = m.cordada_id and p.status = 'ativa' and p.author_patient <> v_pat
         and p.created_at > coalesce(rd.last_read_at, m.created_at)
         and not exists (select 1 from public.mural_reports r where r.post_id = p.id and r.reporter_patient = v_pat)) as n
      from public.cordada_members m join public.cordadas c on c.id = m.cordada_id and c.clinic_id = v_clinic
      left join public.mural_reads rd on rd.patient_id = v_pat and rd.scope = 'cordada' and rd.cordada_id = m.cordada_id
     where m.patient_id = v_pat and m.status = 'ativo') x;
  return jsonb_build_object('community', v_comm, 'cordadas', v_cord,
    'total', v_comm + coalesce((select sum((e->>'count')::int) from jsonb_array_elements(v_cord) e), 0)::int);
end $$;

create or replace function public.mural_mark_read(p_scope text, p_cordada uuid default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid;
begin
  select a.patient_id, a.clinic_id into v_pat, v_clinic from private.mural_access(p_scope, p_cordada) a;
  insert into public.mural_reads (patient_id, scope, cordada_id, last_read_at) values (v_pat, p_scope, p_cordada, clock_timestamp())
    on conflict (patient_id, scope, coalesce(cordada_id, '00000000-0000-0000-0000-000000000000'::uuid)) do update set last_read_at = excluded.last_read_at;
  return jsonb_build_object('scope', p_scope, 'cordada_id', p_cordada, 'read', true);
end $$;

-- ───────────────────────── RPCs da equipe (painel web): só a PRÓPRIA clínica, só quem pode moderar
create or replace function public.mural_reported_list(p_clinic uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.mural_staff(p_clinic) then raise exception 'not allowed to moderate' using errcode = '42501', hint = 'NOT_STAFF'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'scope', x.scope, 'body', x.body, 'created_at', x.created_at, 'status', x.status,
      'author_nickname', x.nickname, 'author_avatar', x.avatar_key, 'report_count', x.n, 'reasons', x.reasons, 'last_reported_at', x.last_at)
      order by (x.status = 'em_revisao') desc, x.n desc, x.last_at desc, x.id)
    from (select p.id, p.scope, p.body, p.created_at, p.status, cp.nickname, cp.avatar_key,
                 (select count(*)::int from public.mural_reports r where r.post_id = p.id and r.resolved_at is null) as n,
                 (select max(r.created_at) from public.mural_reports r where r.post_id = p.id and r.resolved_at is null) as last_at,
                 (select jsonb_agg(jsonb_build_object('reason', g.reason, 'count', g.c) order by g.c desc, g.reason)
                    from (select r.reason, count(*)::int as c from public.mural_reports r where r.post_id = p.id and r.resolved_at is null group by r.reason) g) as reasons
            from public.mural_posts p join public.community_profiles cp on cp.patient_id = p.author_patient
           where p.clinic_id = p_clinic and p.status <> 'removida'
             and exists (select 1 from public.mural_reports r where r.post_id = p.id and r.resolved_at is null)
           limit 200) x), '[]'::jsonb);
end $$;

create or replace function public.mural_moderate(p_clinic uuid, p_post uuid, p_action text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare p public.mural_posts%rowtype; v_open int; v_by uuid := private.current_profile_id();
begin
  if not private.mural_staff(p_clinic) then raise exception 'not allowed to moderate' using errcode = '42501', hint = 'NOT_STAFF'; end if;
  if p_action is null or p_action not in ('manter','remover') then raise exception 'unknown action' using errcode = '22023', hint = 'ACTION_INVALID'; end if;
  select * into p from public.mural_posts x where x.id = p_post and x.clinic_id = p_clinic for update;
  if not found or p.status = 'removida' then raise exception 'message not found' using errcode = 'P0002', hint = 'POST_NOT_FOUND'; end if;
  select count(*)::int into v_open from public.mural_reports r where r.post_id = p.id and r.resolved_at is null;
  if v_open = 0 then raise exception 'message has no open reports' using errcode = '22023', hint = 'NOT_REPORTED'; end if;
  if p_action = 'manter' then
    update public.mural_posts set status = 'ativa' where id = p.id;
  else
    update public.mural_posts set status = 'removida', removed_by = 'equipe', removed_by_profile = v_by, removed_at = now() where id = p.id;
  end if;
  update public.mural_reports set resolved_at = now() where post_id = p.id and resolved_at is null;
  insert into public.mural_moderation_log (post_id, clinic_id, action, by_profile, open_reports) values (p.id, p_clinic, p_action, v_by, v_open);
  return jsonb_build_object('post_id', p.id, 'action', p_action, 'status', case when p_action = 'manter' then 'ativa' else 'removida' end);
end $$;

-- ───────────────────────── Grants: só authenticated executa; anon nada; privadas sem execução
revoke all on function private.mural_max_chars(), private.mural_posts_per_minute(), private.mural_report_threshold(), private.mural_reaction_kinds(),
  private.mural_report_reasons(), private.mural_has_pii(text), private.mural_staff(uuid), private.mural_access(text, uuid),
  private.mural_post_visible(uuid, uuid, uuid), private.mural_item(uuid, uuid) from public, anon, authenticated;
grant execute on function private.mural_staff(uuid) to authenticated;     -- a policy do log chama como a própria equipe (só devolve sim/não)
revoke all on function public.mural_post(text, uuid, text), public.mural_list(text, uuid, timestamptz, uuid, int), public.mural_react(uuid, text), public.mural_delete(uuid),
  public.mural_report(uuid, text), public.mural_unread(), public.mural_mark_read(text, uuid), public.mural_reported_list(uuid), public.mural_moderate(uuid, uuid, text) from public, anon;
grant execute on function public.mural_post(text, uuid, text), public.mural_list(text, uuid, timestamptz, uuid, int), public.mural_react(uuid, text), public.mural_delete(uuid),
  public.mural_report(uuid, text), public.mural_unread(), public.mural_mark_read(text, uuid), public.mural_reported_list(uuid), public.mural_moderate(uuid, uuid, text) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261203140000','20261203140000_c2280_e4_mural.sql','C2280-E4: mural da cordada e da comunidade (só texto), reações fixas, denúncia (3 = some até a equipe), moderação Manter/Remover no painel, limite por minuto e filtro de dados pessoais.','C2280-E4');
