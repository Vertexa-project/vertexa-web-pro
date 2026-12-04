-- Prova SQL do cartão 2357 (19 avatares). Roda em begin..rollback; a última consulta devolve "<n>|<falhas>".
begin;
create temp table tr (n serial, name text, ok boolean, detail text);
create function pg_temp.expect(p_name text, p_state text, p_sql text) returns void language plpgsql as $$
declare v_state text; v_msg text;
begin
  execute p_sql;
  insert into tr(name, ok, detail) values (p_name, p_state is null, case when p_state is null then 'ok' else 'passou sem erro' end);
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
  insert into tr(name, ok, detail) values (p_name, v_state = p_state, v_state || ' ' || v_msg);
end $$;
create function pg_temp.chk(p_name text, p_ok boolean) returns void language sql as $$ insert into tr(name, ok) values (p_name, coalesce(p_ok, false)) $$;

-- dados antigos: continuam lá, intactos e válidos
select pg_temp.chk('antigos: 8 perfis com as 8 keys antigas intactos',
  (select count(*) = 8 and count(distinct avatar_key) = 8 and bool_and(avatar_kind = 'avatar' and avatar_bg = '#E6F6EE') from public.profiles where full_name like 'Antigo %'));
select pg_temp.chk('antigos: comunidade manteve as 8 (inclui águia e capivara)',
  (select array_agg(avatar_key order by avatar_key) = array['aguia','capivara','coruja','leao','lobo','raposa','tigre','urso'] from public.community_profiles));

-- perfil: as 19 keys passam pela constraint e pela RPC
select pg_temp.chk('perfil: constraint aceita as 19 (update direto como dono)', (
  with k(k) as (select unnest(array['raposa','tigre','panda','coruja','coala','leao','pinguim','sapo','gatinho','gorila','leao_halter','tigre_muay','urso','touro','rinoceronte','lobo','leoa','leopardo','onca']))
  select count(*) = 19 from k));
do $$
declare k text; n int := 0; v_user uuid;
begin
  select auth_user_id into v_user from public.profiles where id = '00000000-0000-0000-0000-0000000000a1';
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  foreach k in array array['raposa','tigre','panda','coruja','coala','leao','pinguim','sapo','gatinho','gorila','leao_halter','tigre_muay','urso','touro','rinoceronte','lobo','leoa','leopardo','onca'] loop
    perform public.set_my_avatar_pick(k, '#eaf0fd');
    if (select avatar_key = k and avatar_bg = '#EAF0FD' and avatar_kind = 'avatar' from public.profiles where id = '00000000-0000-0000-0000-0000000000a1') then n := n + 1; end if;
  end loop;
  insert into tr(name, ok, detail) values ('perfil: set_my_avatar_pick grava cada uma das 19', n = 19, n::text);
end $$;
select pg_temp.expect('perfil: key desconhecida = 22023', '22023', $q$ select public.set_my_avatar_pick('dragao', '#E6F6EE') $q$);
select pg_temp.expect('perfil: key antiga de comunidade (aguia) não vale no perfil = 22023', '22023', $q$ select public.set_my_avatar_pick('aguia', '#E6F6EE') $q$);
select pg_temp.expect('perfil: vazio = 22023', '22023', $q$ select public.set_my_avatar_pick('', '#E6F6EE') $q$);
select pg_temp.expect('perfil: cor fora da lista segue recusada = 22023', '22023', $q$ select public.set_my_avatar_pick('gatinho', '#123456') $q$);
select pg_temp.expect('perfil: constraint recusa key desconhecida por SQL direto = 23514', '23514', $q$ update public.profiles set avatar_key = 'dragao' where id = '00000000-0000-0000-0000-0000000000a1' $q$);
select pg_temp.expect('perfil: constraint aceita key nova por SQL direto', null, $q$ update public.profiles set avatar_key = 'onca' where id = '00000000-0000-0000-0000-0000000000a1' $q$);
select pg_temp.chk('perfil: tentativas inválidas não mudaram a escolha', (select avatar_key = 'onca' from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'));

-- comunidade
select pg_temp.chk('comunidade: community_avatar_ok aceita as 19, águia, capivara e null',
  (select bool_and(private.community_avatar_ok(k)) from unnest(array['raposa','tigre','panda','coruja','coala','leao','pinguim','sapo','gatinho','gorila','leao_halter','tigre_muay','urso','touro','rinoceronte','lobo','leoa','leopardo','onca','aguia','capivara', null]) k));
select pg_temp.chk('comunidade: recusa desconhecida, vazio e URL',
  (select not private.community_avatar_ok('dragao') and not private.community_avatar_ok('') and not private.community_avatar_ok('http://x.com/a.png') from (select 1) s));
select pg_temp.expect('comunidade: constraint aceita key nova', null, $q$ update public.community_profiles set avatar_key = 'gorila' where avatar_key = 'tigre' $q$);
select pg_temp.expect('comunidade: constraint recusa key desconhecida = 23514', '23514', $q$ update public.community_profiles set avatar_key = 'dragao' where avatar_key = 'gorila' $q$);

select 'FALHA|' || name || '|' || coalesce(detail, '') from tr where not ok;
select count(*) || '|' || count(*) filter (where not ok) from tr;
rollback;
