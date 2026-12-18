-- Quadro #3297 · Tutorial "Adicione o Vertexa à sua tela de início" no app do paciente.
-- Recurso temporário, enquanto o app não está nas lojas.
-- 1) Configuração única (liga/desliga, dias do "Lembrar depois", links das lojas), lida pelo app sem
--    publicar código novo e trocada pelo admin da plataforma em Configurações da plataforma.
-- 2) Registro do que o paciente fez no tutorial (exibido, variante, Instalar, Já adicionei, Lembrar
--    depois). "Já adicionei" ou a instalação aceita valem para todos os aparelhos do paciente.
-- Só cria objetos novos: nenhuma linha existente é alterada ou apagada.

create table if not exists public.install_tutorial_config (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  snooze_days integer not null default 3 check (snooze_days between 0 and 60),
  store_links jsonb not null default '{"ios": null, "android": null}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by_profile_id uuid
);

insert into public.install_tutorial_config (id) values (true) on conflict (id) do nothing;

alter table public.install_tutorial_config enable row level security;
revoke all on public.install_tutorial_config from anon, authenticated;

create table if not exists public.install_tutorial_events (
  id bigint generated always as identity primary key,
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  event text not null check (event in ('shown', 'install_tapped', 'install_accepted', 'install_dismissed',
                                       'app_installed', 'done', 'snoozed', 'opened_from_menu')),
  variant text check (variant is null or variant in ('A', 'B', 'C', 'D', 'E', 'F')),
  created_at timestamptz not null default now()
);

create index if not exists install_tutorial_events_user_idx
  on public.install_tutorial_events (auth_user_id, event);

alter table public.install_tutorial_events enable row level security;
revoke all on public.install_tutorial_events from anon, authenticated;

-- Configuração para o app (também antes do login, sem dado pessoal).
create or replace function public.get_install_tutorial_config()
returns table (enabled boolean, snooze_days integer, store_links jsonb)
language sql stable security definer set search_path = '' as $$
  select c.enabled, c.snooze_days, c.store_links from public.install_tutorial_config c where c.id
$$;

-- O paciente já disse que adicionou (ou aceitou a instalação) em algum aparelho?
create or replace function public.get_my_install_tutorial_done()
returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  return exists (
    select 1 from public.install_tutorial_events e
     where e.auth_user_id = (select auth.uid())
       and e.event in ('done', 'install_accepted', 'app_installed')
  );
end $$;

create or replace function public.log_my_install_tutorial_event(p_event text, p_variant text default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  insert into public.install_tutorial_events (auth_user_id, event, variant)
  values ((select auth.uid()), p_event, nullif(p_variant, ''));
end $$;

-- Admin da plataforma: ler e trocar a configuração.
create or replace function public.platform_get_install_tutorial_config()
returns table (enabled boolean, snooze_days integer, store_links jsonb, updated_at timestamptz,
               updated_by_name text, done_patients bigint, shown_patients bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then
    raise exception 'platform_admin_required' using errcode = '42501';
  end if;
  return query
    select c.enabled, c.snooze_days, c.store_links, c.updated_at, p.full_name,
           (select count(distinct e.auth_user_id) from public.install_tutorial_events e
             where e.event in ('done', 'install_accepted', 'app_installed')),
           (select count(distinct e.auth_user_id) from public.install_tutorial_events e where e.event = 'shown')
      from public.install_tutorial_config c
      left join public.profiles p on p.id = c.updated_by_profile_id
     where c.id;
end $$;

create or replace function public.platform_set_install_tutorial_config(p_enabled boolean, p_snooze_days integer)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then
    raise exception 'platform_admin_required' using errcode = '42501';
  end if;
  if p_enabled is null or p_snooze_days is null or p_snooze_days < 0 or p_snooze_days > 60 then
    raise exception 'invalid_config' using errcode = '22023';
  end if;
  update public.install_tutorial_config
     set enabled = p_enabled,
         snooze_days = p_snooze_days,
         updated_at = now(),
         updated_by_profile_id = private.current_profile_id()
   where id;
end $$;

revoke all on function public.get_install_tutorial_config() from public;
revoke all on function public.get_my_install_tutorial_done() from public, anon;
revoke all on function public.log_my_install_tutorial_event(text, text) from public, anon;
revoke all on function public.platform_get_install_tutorial_config() from public, anon;
revoke all on function public.platform_set_install_tutorial_config(boolean, integer) from public, anon;
grant execute on function public.get_install_tutorial_config() to anon, authenticated;
grant execute on function public.get_my_install_tutorial_done() to authenticated;
grant execute on function public.log_my_install_tutorial_event(text, text) to authenticated;
grant execute on function public.platform_get_install_tutorial_config() to authenticated;
grant execute on function public.platform_set_install_tutorial_config(boolean, integer) to authenticated;
