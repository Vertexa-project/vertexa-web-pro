-- Cartão 2578 · Tutorial passo a passo (pop-ups) no app do paciente e na web do profissional.
-- 1) Registro de "passo a passo visto" por usuário, público e versão do tour. Quem nunca viu (inclusive
--    cadastros antigos) não tem linha: o tour aparece uma vez; ao subir a versão no código, aparece de novo.
-- 2) Vídeo do tutorial também por link do YouTube (coluna nova em onboarding_tutorials) + funções novas
--    de leitura e de gravação. As funções do cartão 1087 ficam como estão (clientes antigos seguem funcionando).
-- Só cria objetos novos: nenhuma linha existente é alterada ou apagada.

create table if not exists public.onboarding_tour_views (
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  audience text not null check (audience in ('clinic', 'patient')),
  tour_version integer not null check (tour_version > 0),
  seen_at timestamptz not null default now(),
  primary key (auth_user_id, audience)
);

alter table public.onboarding_tour_views enable row level security;
revoke all on public.onboarding_tour_views from anon, authenticated;
-- Leitura e escrita só pelas funções abaixo (cada usuário só enxerga e grava a própria linha).

alter table public.onboarding_tutorials
  add column if not exists video_url text
  check (
    video_url is null
    or video_url ~ '^https://(www\.|m\.)?(youtube\.com/(watch\?(.*&)?v=|embed/|shorts/)|youtu\.be/)[A-Za-z0-9_-]{11}([?&#/].*)?$'
  );

-- Última versão do tour que o usuário já viu (0 = nunca viu).
create or replace function public.get_my_tour_seen_version(p_audience text)
returns integer
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_audience not in ('clinic', 'patient') then
    raise exception 'invalid_audience' using errcode = '22023';
  end if;
  return coalesce((
    select v.tour_version
      from public.onboarding_tour_views v
     where v.auth_user_id = (select auth.uid()) and v.audience = p_audience
  ), 0);
end $$;

-- Marca o tour como visto nesta versão (nunca volta para uma versão menor).
create or replace function public.mark_my_tour_seen(p_audience text, p_version integer)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_audience not in ('clinic', 'patient') then
    raise exception 'invalid_audience' using errcode = '22023';
  end if;
  if p_version is null or p_version < 1 then
    raise exception 'invalid_version' using errcode = '22023';
  end if;
  insert into public.onboarding_tour_views (auth_user_id, audience, tour_version)
  values ((select auth.uid()), p_audience, p_version)
  on conflict (auth_user_id, audience) do update
     set tour_version = greatest(public.onboarding_tour_views.tour_version, excluded.tour_version),
         seen_at = now();
end $$;

-- Vídeo publicado para o público (arquivo ou link do YouTube). Sem linha = sem vídeo.
create or replace function public.get_my_tutorial_video(p_audience text)
returns table (audience text, title text, video_path text, video_url text)
language sql stable security definer set search_path = '' as $$
  select t.audience, t.title, t.video_path, t.video_url
    from public.onboarding_tutorials t
   where (select auth.uid()) is not null
     and t.audience = p_audience
     and t.is_active
     and (t.video_path is not null or t.video_url is not null)
$$;

create or replace function public.platform_list_tutorial_videos()
returns table (audience text, title text, video_path text, video_url text, is_active boolean,
               updated_at timestamptz, updated_by_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then
    raise exception 'platform_admin_required' using errcode = '42501';
  end if;
  return query
    select t.audience, t.title, t.video_path, t.video_url, t.is_active, t.updated_at, p.full_name
      from public.onboarding_tutorials t
      left join public.profiles p on p.id = t.updated_by_profile_id
     order by case t.audience when 'clinic' then 0 else 1 end;
end $$;

-- Grava o vídeo: arquivo OU link do YouTube (se vierem os dois, vale o link).
create or replace function public.platform_set_tutorial_video(
  p_audience text, p_title text, p_video_path text, p_video_url text, p_is_active boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text := nullif(trim(coalesce(p_video_url, '')), '');
  v_path text := nullif(p_video_path, '');
begin
  if not private.is_platform_admin() then
    raise exception 'platform_admin_required' using errcode = '42501';
  end if;
  if p_audience not in ('clinic', 'patient') then
    raise exception 'invalid_audience' using errcode = '22023';
  end if;
  if v_url is not null then
    if v_url !~ '^https://(www\.|m\.)?(youtube\.com/(watch\?(.*&)?v=|embed/|shorts/)|youtu\.be/)[A-Za-z0-9_-]{11}([?&#/].*)?$' then
      raise exception 'invalid_video_url' using errcode = '22023';
    end if;
    v_path := null;
  end if;
  if coalesce(p_is_active, false) and v_path is null and v_url is null then
    raise exception 'video_required' using errcode = '22023';
  end if;
  insert into public.onboarding_tutorials (audience, title, video_path, video_url, is_active, updated_at, updated_by_profile_id)
  values (p_audience, coalesce(trim(p_title), ''), v_path, v_url, coalesce(p_is_active, false), now(),
          private.current_profile_id())
  on conflict (audience) do update
     set title = excluded.title,
         video_path = excluded.video_path,
         video_url = excluded.video_url,
         is_active = excluded.is_active,
         updated_at = excluded.updated_at,
         updated_by_profile_id = excluded.updated_by_profile_id;
end $$;

revoke all on function public.get_my_tour_seen_version(text) from public, anon;
revoke all on function public.mark_my_tour_seen(text, integer) from public, anon;
revoke all on function public.get_my_tutorial_video(text) from public, anon;
revoke all on function public.platform_list_tutorial_videos() from public, anon;
revoke all on function public.platform_set_tutorial_video(text, text, text, text, boolean) from public, anon;
grant execute on function public.get_my_tour_seen_version(text) to authenticated;
grant execute on function public.mark_my_tour_seen(text, integer) to authenticated;
grant execute on function public.get_my_tutorial_video(text) to authenticated;
grant execute on function public.platform_list_tutorial_videos() to authenticated;
grant execute on function public.platform_set_tutorial_video(text, text, text, text, boolean) to authenticated;
