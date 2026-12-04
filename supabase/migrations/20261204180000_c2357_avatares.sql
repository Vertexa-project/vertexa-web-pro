-- =====================================================================================
-- Quadro #2357 — novos avatares da cliente: 19 mascotes (9 bichinhos + 10 esportivos).
-- Amplia as validações do banco para as 19 keys; NÃO muda nenhum dado existente (as 8 keys antigas seguem valendo,
-- águia e capivara de community_profiles também). Idempotente (pode rodar mais de uma vez).
--   · profiles.profiles_avatar_key_chk
--   · public.set_my_avatar_pick(key, bg)
--   · private.community_avatar_ok(key)  (usada por community_profiles_avatar_ok e update_community_profile)
--   · public.my_community_profile()     (devolve a lista oferecida: as 19; águia e capivara não são mais oferecidas)
-- Keys: raposa tigre panda coruja coala leao pinguim sapo gatinho
--       gorila leao_halter tigre_muay urso touro rinoceronte lobo leoa leopardo onca
-- NÃO APLICAR sem ordem (o projeto Supabase real está pausado).
-- Reversão: recriar as funções e a constraint com as listas das migrations 20261123100000 e 20261203130000 (só serve se ninguém tiver escolhido key nova).
-- =====================================================================================

alter table public.profiles drop constraint if exists profiles_avatar_key_chk;
alter table public.profiles add constraint profiles_avatar_key_chk
  check (avatar_key is null or avatar_key in ('raposa', 'tigre', 'panda', 'coruja', 'coala', 'leao', 'pinguim', 'sapo', 'gatinho',
    'gorila', 'leao_halter', 'tigre_muay', 'urso', 'touro', 'rinoceronte', 'lobo', 'leoa', 'leopardo', 'onca'));

create or replace function public.set_my_avatar_pick(p_key text, p_bg text)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_profile uuid := private.current_profile_id();
begin
  if v_profile is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_key is null or p_key not in ('raposa', 'tigre', 'panda', 'coruja', 'coala', 'leao', 'pinguim', 'sapo', 'gatinho',
    'gorila', 'leao_halter', 'tigre_muay', 'urso', 'touro', 'rinoceronte', 'lobo', 'leoa', 'leopardo', 'onca') then
    raise exception 'invalid avatar key' using errcode = '22023';
  end if;
  if p_bg is null or upper(p_bg) not in ('#E6F6EE', '#FFEDE8', '#EAF0FD', '#FEF5DC', '#F2F2F0') then
    raise exception 'invalid avatar background' using errcode = '22023';
  end if;
  update public.profiles
     set avatar_kind = 'avatar', avatar_key = p_key, avatar_bg = upper(p_bg)
   where id = v_profile;
end;
$$;
comment on function public.set_my_avatar_pick(text, text) is 'P7 + #2357: grava o avatar (mascote + cor) do chamador (JWT); 19 keys. Valores fora da lista = 22023.';

-- Comunidade (cordada e mural): as 19 + águia e capivara, que já existiam e continuam válidas para quem as escolheu.
create or replace function private.community_avatar_ok(p text) returns boolean language sql immutable set search_path = '' as $$
  select p is null or p = any (array['raposa','tigre','panda','coruja','coala','leao','pinguim','sapo','gatinho',
    'gorila','leao_halter','tigre_muay','urso','touro','rinoceronte','lobo','leoa','leopardo','onca','aguia','capivara'])
$$;

create or replace function public.my_community_profile() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid; v_clinic uuid; r public.community_profiles%rowtype;
begin
  select g.patient_id, g.clinic_id into v_pat, v_clinic from private.cordada_guard() g;
  perform private.ensure_community_profile(v_pat);
  select * into r from public.community_profiles cp where cp.patient_id = v_pat;
  return jsonb_build_object('nickname', r.nickname, 'avatar_key', r.avatar_key, 'accepts_invites', r.accepts_invites,
    'avatars', to_jsonb(array['raposa','tigre','panda','coruja','coala','leao','pinguim','sapo','gatinho',
      'gorila','leao_halter','tigre_muay','urso','touro','rinoceronte','lobo','leoa','leopardo','onca']));
end $$;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261204180000', '20261204180000_c2357_avatares.sql',
  'Quadro #2357: avatares da cliente. Amplia profiles_avatar_key_chk, set_my_avatar_pick, private.community_avatar_ok e my_community_profile para as 19 keys (9 bichinhos + 10 esportivos); nao muda dado existente.',
  'C2357')
on conflict (version) do nothing;
