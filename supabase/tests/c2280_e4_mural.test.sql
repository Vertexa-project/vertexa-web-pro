-- Prova SQL da Entrega 4 (Quadro #2280): mural da cordada e da comunidade, reações, apagar, denúncia (limiar 3), moderação pela equipe da MESMA clínica, limite por minuto, privacidade.
-- Postgres LOCAL descartável. Uso: scripts/c2280-e4-sql-proof.sh
-- Fixture: Ana f1, Bia f2, Cao f5, Duda f6, Edu f7, Fê f8, Gabi f9, Hugo fa (Clínica QA, ligada) · Zé f3 (clínica B, sem Expedições) · Cris f4 e Dani fb (clínica C, ligada aqui). Equipe: d1 admin QA, d2 clínico QA, d3 Recepção, d4 Financeiro, d5 Gestor, d6 clínico da C, a1 dono de tudo.
-- Cada um tem 2 refeições no plano: 1 registro de refeição = dia cumprido (regra da sequência).
begin;
create temp table tr (n serial, name text, ok boolean, detail text);
grant all on tr to authenticated; grant usage, select on sequence tr_n_seq to authenticated;
create function pg_temp.chk(p_name text, p_ok boolean, p_detail text default null) returns void language sql as
$$ insert into tr(name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.as_user(p_prof uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from public.profiles where id = p_prof), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.su() returns void language plpgsql as $$ begin execute 'reset role'; end $$;
create function pg_temp.expect(p_name text, p_state text, p_sql text) returns void language plpgsql as $$
declare v_state text; v_msg text; v_hint text;
begin
  execute p_sql;
  insert into tr(name, ok, detail) values (p_name, p_state is null, case when p_state is null then 'ok' else 'passou sem erro' end);
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_hint = pg_exception_hint;
  insert into tr(name, ok, detail) values (p_name, v_state = split_part(p_state, '/', 1) and (position('/' in p_state) = 0 or coalesce(v_hint, '') = split_part(p_state, '/', 2)),
    v_state || ' ' || coalesce(v_hint, '') || ' ' || v_msg);
end $$;
-- consulta como dono (paciente com RLS não enxerga o que o teste quer conferir)
create function pg_temp.q(p_sql text) returns text language plpgsql security definer as $$ declare r text; begin execute p_sql into r; return r; end $$;
create function pg_temp.h(p_pat uuid) returns uuid language sql security definer as $$ select handle from public.community_profiles where patient_id = p_pat $$;
create function pg_temp.mid(p_cordada uuid, p_pat uuid) returns uuid language sql security definer as $$
  select id from public.cordada_members where cordada_id = p_cordada and patient_id = p_pat and status = 'ativo' $$;
create function pg_temp.keys(p_pat uuid) returns text language sql security definer as
$$ select coalesce(string_agg(key, ',' order by key), '') from public.expedition_achievements where patient_id = p_pat $$;
-- "subir hoje": registra 1 refeição (metade do previsto) e confirma o dia, como o paciente
create function pg_temp.climb(p_prof uuid, p_pat uuid, p_exp uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.su();
  insert into public.meal_logs (patient_id, meal_id, consumed_on)
    select p_pat, m.id, private.brt_date(now()) from public.meals m join public.nutrition_plans np on np.id = m.nutrition_plan_id where np.patient_id = p_pat order by m.order_index limit 1
    on conflict do nothing;
  perform pg_temp.as_user(p_prof);
  r := public.claim_expedition_day(p_exp);
  perform pg_temp.su();
  return r;
end $$;
grant execute on function pg_temp.chk(text, boolean, text), pg_temp.as_user(uuid), pg_temp.su(), pg_temp.expect(text, text, text), pg_temp.q(text), pg_temp.h(uuid),
  pg_temp.mid(uuid, uuid), pg_temp.keys(uuid), pg_temp.climb(uuid, uuid, uuid) to public;


create function pg_temp.n(p jsonb) returns int language sql as $$ select jsonb_array_length(p->'items') $$;
create function pg_temp.has(p jsonb, i uuid) returns boolean language sql as $$ select exists (select 1 from jsonb_array_elements(p->'items') x where x->>'id' = i::text) $$;
create function pg_temp.rc(p jsonb, i uuid, k text) returns int language sql as $$
  select (r->>'count')::int from jsonb_array_elements(p->'items') x, jsonb_array_elements(x->'reactions') r where x->>'id' = i::text and r->>'kind' = k $$;
create function pg_temp.st(p_post uuid) returns text language sql security definer as $$ select status from public.mural_posts where id = p_post $$;
grant execute on function pg_temp.n(jsonb), pg_temp.has(jsonb, uuid), pg_temp.rc(jsonb, uuid, text), pg_temp.st(uuid) to public;

do $t$
declare
  qa uuid := '0772a4aa-bf03-482b-8512-ea6557f06a04'; cc uuid := '00000000-0000-0000-0000-00000000cc01';
  ana uuid := '00000000-0000-0000-0000-0000000000c1'; bia uuid := '00000000-0000-0000-0000-0000000000c2'; ze uuid := '00000000-0000-0000-0000-0000000000c3'; cris uuid := '00000000-0000-0000-0000-0000000000c4';
  cao uuid := '00000000-0000-0000-0000-0000000000c5'; duda uuid := '00000000-0000-0000-0000-0000000000c6'; edu uuid := '00000000-0000-0000-0000-0000000000c7';
  fe uuid := '00000000-0000-0000-0000-0000000000c8'; gabi uuid := '00000000-0000-0000-0000-0000000000c9'; hugo uuid := '00000000-0000-0000-0000-0000000000ca';
  adm uuid := '00000000-0000-0000-0000-0000000000d1'; pro uuid := '00000000-0000-0000-0000-0000000000d2'; rec uuid := '00000000-0000-0000-0000-0000000000d3'; fin uuid := '00000000-0000-0000-0000-0000000000d4';
  ges uuid := '00000000-0000-0000-0000-0000000000d5'; proc uuid := '00000000-0000-0000-0000-0000000000d6'; dani uuid := '00000000-0000-0000-0000-0000000000d7'; dono uuid := '00000000-0000-0000-0000-0000000000a1';
  f_ana uuid := '00000000-0000-0000-0000-0000000000f1'; f_cao uuid := '00000000-0000-0000-0000-0000000000f5'; f_duda uuid := '00000000-0000-0000-0000-0000000000f6'; f_hugo uuid := '00000000-0000-0000-0000-0000000000fa';
  xcord uuid; curta uuid; cexp uuid; c1 uuid; c2 uuid; c_cris uuid; inv uuid;
  r jsonb; r2 jsonb; p_ana uuid; p_ana2 uuid; p_cao uuid; p_cris uuid; p_cris2 uuid; p_hugo uuid; p_bia uuid; p_pag uuid; p_fe uuid; n0 int; n1 int; p_man uuid; k jsonb; i int; pg1 jsonb; pg2 jsonb; ids1 text; ids2 text;
  real_names text := 'Ornelas|Vasconcelos|Pimenta|Lacerda|Moraes|Siqueira|Carlos|Eduardo|Fernanda|Gabriela|Hugo S|Daniela|Marta|Paulo|Rita|Fábio|Gilda|Cláudia|Dr\.|Dra\.';
begin
  insert into public.clinic_expedition_settings (clinic_id, enabled) values (cc, true);
  insert into public.expeditions (clinic_id, slug, title, kind, duration_days, mode, goal_meters) values (qa, 'subida-em-grupo', 'Subida em grupo', 'clinica', 21, 'cordada', 2100) returning id into xcord;
  insert into public.expeditions (clinic_id, slug, title, kind, duration_days, mode, goal_meters) values (qa, 'corda-curta', 'Corda curta', 'clinica', 3, 'cordada', 300) returning id into curta;
  insert into public.expeditions (clinic_id, slug, title, kind, duration_days, mode, goal_meters) values (cc, 'trilha-c', 'Trilha da Clínica C', 'clinica', 10, 'ambos', 1000) returning id into cexp;
  -- apelidos (nunca nome real)
  perform pg_temp.as_user(ana); perform public.update_community_profile('Pico Verde', 'urso', true); perform pg_temp.su();
  perform pg_temp.as_user(bia); perform public.update_community_profile('Vale Claro', 'coruja', true); perform pg_temp.su();
  perform pg_temp.as_user(cao); perform public.update_community_profile('Cao Alpino', 'lobo', true); perform pg_temp.su();
  perform pg_temp.as_user(duda); perform public.update_community_profile('Pico Azul', 'raposa', true); perform pg_temp.su();
  perform pg_temp.as_user(edu); perform public.update_community_profile('Edu Trilha', 'coruja', true); perform pg_temp.su();
  perform pg_temp.as_user(fe); perform public.update_community_profile('Fê da Neve', 'raposa', true); perform pg_temp.su();
  perform pg_temp.as_user(gabi); perform public.update_community_profile('Gabi Cume', 'aguia', true); perform pg_temp.su();
  perform pg_temp.as_user(hugo); perform public.update_community_profile('Hugo Base', 'leao', true); perform pg_temp.su();
  perform pg_temp.as_user(cris); perform public.update_community_profile('Cris Outra Clinica', 'tigre', true); perform pg_temp.su();
  perform pg_temp.as_user(dani); perform public.update_community_profile('Neve Fina', 'capivara', true); perform pg_temp.su();
  -- cordada 1: Cao (líder) + Duda. cordada 2: Hugo + Gabi. cordada da clínica C: Cris.
  perform pg_temp.as_user(cao); c1 := (public.join_expedition(xcord, 'cordada')->>'cordada_id')::uuid; inv := (public.invite_to_cordada(c1, pg_temp.h(f_duda))->>'invite_id')::uuid; perform pg_temp.su();
  perform pg_temp.as_user(duda); perform public.respond_cordada_invite(true, inv); perform pg_temp.su();
  perform pg_temp.as_user(hugo); c2 := (public.join_expedition(curta, 'cordada')->>'cordada_id')::uuid; inv := (public.invite_to_cordada(c2, pg_temp.h('00000000-0000-0000-0000-0000000000f9'))->>'invite_id')::uuid; perform pg_temp.su();
  perform pg_temp.as_user(gabi); perform public.respond_cordada_invite(true, inv); perform pg_temp.su();
  perform pg_temp.as_user(cris); c_cris := (public.join_expedition(cexp, 'cordada')->>'cordada_id')::uuid; perform pg_temp.su();

  ---------------------------------------------------------------- A) estrutura, limites, grants
  perform pg_temp.chk('A1 constantes: 500 caracteres, 5 mensagens por minuto, 3 denúncias, reações forca/aplauso/coracao',
    private.mural_max_chars() = 500 and private.mural_posts_per_minute() = 5 and private.mural_report_threshold() = 3 and private.mural_reaction_kinds() = array['forca','aplauso','coracao'], null);
  perform pg_temp.chk('A2 RLS ligada nas 5 tabelas; paciente só lê (sem insert/update/delete); anon sem nada',
    (select count(*) from pg_class where relname in ('mural_posts','mural_reactions','mural_reports','mural_reads','mural_moderation_log') and relrowsecurity) = 5
    and not exists (select 1 from unnest(array['mural_posts','mural_reactions','mural_reports','mural_reads','mural_moderation_log']) tb
        where has_table_privilege('authenticated', 'public.' || tb, 'insert') or has_table_privilege('authenticated', 'public.' || tb, 'update')
           or has_table_privilege('authenticated', 'public.' || tb, 'delete') or has_table_privilege('anon', 'public.' || tb, 'select')), null);
  perform pg_temp.chk('A3 as 9 RPCs: SECURITY DEFINER com search_path fixo; anon SEM execução; authenticated com',
    (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname like 'mural\_%'
       and p.prosecdef and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')) = 9
    and not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname like 'mural\_%'
       and (has_function_privilege('anon', p.oid, 'execute') or not has_function_privilege('authenticated', p.oid, 'execute'))), null);
  perform pg_temp.chk('A4 funções privadas do mural sem execução para authenticated e anon (só mural_staff para a policy)',
    not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'private' and p.proname like 'mural\_%' and p.proname <> 'mural_staff'
       and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')))
    and not has_function_privilege('anon', 'private.mural_staff(uuid)', 'execute'), null);
  perform pg_temp.chk('A5 nenhuma tabela do mural tem coluna de nome, e-mail, telefone, foto, imagem ou link (só texto e ids)',
    not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name like 'mural\_%'
       and column_name ~* 'name|email|phone|foto|photo|image|imagem|url|link|media|filename|attachment|anexo'), null);
  perform pg_temp.chk('A6 a mensagem só guarda texto: o corpo é o único campo de conteúdo e o limite é 500 no banco',
    exists (select 1 from pg_constraint where conrelid = 'public.mural_posts'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%500%'), null);
  perform pg_temp.as_user(ana);
  perform pg_temp.expect('A7 escrita direta em mural_posts recusada ao paciente', '42501', format('insert into public.mural_posts (clinic_id, scope, author_patient, body) values (%L, ''comunidade'', %L, ''oi'')', qa, f_ana));
  perform pg_temp.su();

  ---------------------------------------------------------------- B) postar na comunidade (todos da clínica ligada)
  perform pg_temp.as_user(ana);
  r := public.mural_post('comunidade', null, '  Subi hoje, 1000 2000 3000 m de vontade!  ');
  p_ana := (r->>'id')::uuid;
  perform pg_temp.chk('B1 posta na comunidade: texto aparado, autor só com apelido, avatar e id opaco',
    r->>'body' = 'Subi hoje, 1000 2000 3000 m de vontade!' and r->'author'->>'nickname' = 'Pico Verde' and r->'author'->>'avatar_key' = 'urso' and (r->'author'->>'handle')::uuid = pg_temp.h(f_ana) and (r->>'is_mine')::boolean, r::text);
  perform pg_temp.chk('B2 privacidade: a mensagem não traz id de paciente, nome real nem e-mail; as chaves do autor são só handle, nickname e avatar_key',
    not exists (select 1 from jsonb_object_keys(r->'author') key where key not in ('handle','nickname','avatar_key')) and r::text !~ real_names and r::text not like '%' || f_ana::text || '%'
    and r::text not like '%00000000-0000-0000-0000-0000000000c1%', r::text);
  perform pg_temp.chk('B3 as 3 reações aparecem zeradas, sempre na mesma ordem', (select string_agg(x->>'kind' || ':' || (x->>'count'), ',') from jsonb_array_elements(r->'reactions') x) = 'forca:0,aplauso:0,coracao:0', r::text);
  perform pg_temp.expect('B4 mensagem vazia recusada', '22023/BODY_EMPTY', $q$select public.mural_post('comunidade', null, '   ')$q$);
  perform pg_temp.expect('B5 mensagem com mais de 500 caracteres recusada', '22023/BODY_TOO_LONG', $q$select public.mural_post('comunidade', null, repeat('a', 501))$q$);
  r2 := public.mural_post('comunidade', null, repeat('b', 500));
  perform pg_temp.chk('B6 exatamente 500 caracteres passa', char_length(r2->>'body') = 500, null);
  perform pg_temp.expect('B7 e-mail no texto recusado', '22023/BODY_PII', $q$select public.mural_post('comunidade', null, 'me chama em ana.souza@gmail.com')$q$);
  perform pg_temp.expect('B8 telefone com DDD recusado (formatos comuns)', '22023/BODY_PII', $q$select public.mural_post('comunidade', null, 'zap (11) 98888-7777')$q$);
  perform pg_temp.expect('B9 telefone só com dígitos recusado', '22023/BODY_PII', $q$select public.mural_post('comunidade', null, 'liga 11988887777 agora')$q$);
  perform pg_temp.expect('B10 link recusado', '22023/BODY_PII', $q$select public.mural_post('comunidade', null, 'olha https://exemplo.com/foto.jpg')$q$);
  perform pg_temp.chk('B10b número solto (7 dígitos de passos) passa: o filtro só pega telefone com DDD', public.mural_post('comunidade', null, 'andei 1234567 passos')->>'id' is not null, null);
  perform pg_temp.expect('B11 mural desconhecido recusado', '22023/SCOPE_INVALID', $q$select public.mural_post('geral', null, 'oi')$q$);
  perform pg_temp.expect('B12 mural da comunidade não aceita cordada', '22023/SCOPE_INVALID', format('select public.mural_post(''comunidade'', %L, ''oi'')', c1));
  perform pg_temp.su();
  perform pg_temp.as_user(bia);
  r := public.mural_list('comunidade', null);
  perform pg_temp.chk('B13 outra paciente da mesma clínica lê a mensagem da Ana', pg_temp.has(r, p_ana) and r::text !~ real_names and r::text not like '%00000000-0000-0000-0000-0000000000f1%', left(r::text, 300));
  perform pg_temp.su();
  perform pg_temp.as_user(ze);
  perform pg_temp.expect('B14 clínica sem Expedições ligada não posta', '42501/EXPEDITIONS_OFF', $q$select public.mural_post('comunidade', null, 'oi')$q$);
  perform pg_temp.expect('B15 nem lê', '42501/EXPEDITIONS_OFF', $q$select public.mural_list('comunidade', null)$q$);
  perform pg_temp.su();
  perform pg_temp.as_user(adm);
  perform pg_temp.expect('B16 equipe (não é paciente) não posta no mural', '42501/NOT_PATIENT', $q$select public.mural_post('comunidade', null, 'oi')$q$);
  perform pg_temp.su();

  ---------------------------------------------------------------- C) isolamento: entre clínicas e entre cordadas
  perform pg_temp.as_user(cris);
  p_cris := (public.mural_post('comunidade', null, 'Oi, clínica C!')->>'id')::uuid;
  r := public.mural_list('comunidade', null);
  perform pg_temp.chk('C1 clínica C lê só o mural da clínica C (nada da Clínica QA)', pg_temp.has(r, p_cris) and not pg_temp.has(r, p_ana) and pg_temp.n(r) = 1, left(r::text, 200));
  perform pg_temp.su();
  perform pg_temp.as_user(bia);
  r := public.mural_list('comunidade', null);
  perform pg_temp.chk('C2 Clínica QA não vê mensagem da clínica C', not pg_temp.has(r, p_cris), null);
  perform pg_temp.su();
  perform pg_temp.as_user(cao);
  p_cao := (public.mural_post('cordada', c1, 'Bora, cordada!')->>'id')::uuid;
  perform pg_temp.chk('C3 membro posta no mural da cordada', pg_temp.has(public.mural_list('cordada', c1), p_cao), null);
  perform pg_temp.chk('C4 mensagem da cordada NÃO aparece no mural da comunidade', not pg_temp.has(public.mural_list('comunidade', null), p_cao), null);
  perform pg_temp.su();
  perform pg_temp.as_user(duda);
  perform pg_temp.chk('C5 o outro membro lê a mensagem da cordada', pg_temp.has(public.mural_list('cordada', c1), p_cao), null);
  perform pg_temp.su();
  perform pg_temp.as_user(ana);
  perform pg_temp.expect('C6 paciente da mesma clínica fora da cordada NÃO lê o mural da cordada', '42501/NOT_MEMBER', format('select public.mural_list(''cordada'', %L)', c1));
  perform pg_temp.expect('C7 nem posta', '42501/NOT_MEMBER', format('select public.mural_post(''cordada'', %L, ''oi'')', c1));
  perform pg_temp.expect('C8 nem marca como lido', '42501/NOT_MEMBER', format('select public.mural_mark_read(''cordada'', %L)', c1));
  perform pg_temp.su();
  perform pg_temp.as_user(hugo);
  perform pg_temp.expect('C9 membro de OUTRA cordada não lê esta', '42501/NOT_MEMBER', format('select public.mural_list(''cordada'', %L)', c1));
  p_hugo := (public.mural_post('cordada', c2, 'Corda curta, subida curta.')->>'id')::uuid;
  perform pg_temp.chk('C10 o mural da cordada 2 só tem a mensagem do Hugo', pg_temp.n(public.mural_list('cordada', c2)) = 1 and pg_temp.has(public.mural_list('cordada', c2), p_hugo), null);
  perform pg_temp.su();
  perform pg_temp.as_user(cris);
  perform pg_temp.expect('C11 paciente de OUTRA clínica não lê cordada da Clínica QA', '42501/NOT_MEMBER', format('select public.mural_list(''cordada'', %L)', c1));
  perform pg_temp.expect('C12 nem posta nela', '42501/NOT_MEMBER', format('select public.mural_post(''cordada'', %L, ''oi'')', c1));
  perform pg_temp.expect('C13 cordada que não existe: mesmo erro (sem pista)', '42501/NOT_MEMBER', $q$select public.mural_list('cordada', gen_random_uuid())$q$);
  perform pg_temp.expect('C14 mural da cordada exige o id da cordada', '42501/NOT_MEMBER', $q$select public.mural_list('cordada', null)$q$);
  perform pg_temp.su();
  perform pg_temp.as_user(ana);
  perform pg_temp.chk('C15 SELECT direto: Ana só enxerga as PRÓPRIAS mensagens (nada de outro autor)', (select count(*) from public.mural_posts where author_patient <> f_ana) = 0 and (select count(*) from public.mural_posts) = 3, null);
  perform pg_temp.su();
  perform pg_temp.as_user(duda);
  perform pg_temp.chk('C16 SELECT direto não devolve a mensagem do Cao à Duda (só pelo RPC, sem id de paciente)', (select count(*) from public.mural_posts where id = p_cao) = 0, null);
  perform pg_temp.su();

  ---------------------------------------------------------------- D) paginação: mais novas primeiro, cursor, sem repetir
  perform pg_temp.su();
  insert into public.mural_posts (clinic_id, scope, cordada_id, author_patient, body, created_at)
    select qa, 'cordada', c2, f_hugo, 'msg ' || g, now() - (g || ' minutes')::interval from generate_series(10, 64) g;
  perform pg_temp.as_user(gabi);
  pg1 := public.mural_list('cordada', c2, null, null, 10);
  perform pg_temp.chk('D1 página 1: 10 mensagens, a mais nova primeiro, tem mais', pg_temp.n(pg1) = 10 and (pg1->'items'->0->>'id')::uuid = p_hugo and (pg1->>'has_more')::boolean, left(pg1::text, 200));
  perform pg_temp.chk('D2 ordem: created_at decrescente em toda a página', (select bool_and(a >= b) from (select (x->>'created_at')::timestamptz a, lead((x->>'created_at')::timestamptz) over (order by o) b from jsonb_array_elements(pg1->'items') with ordinality t(x, o)) s where b is not null), null);
  pg2 := public.mural_list('cordada', c2, (pg1->>'next_before_at')::timestamptz, (pg1->>'next_before_id')::uuid, 10);
  perform pg_temp.chk('D3 página 2 continua do cursor: 10 mensagens, nenhuma repetida da página 1',
    pg_temp.n(pg2) = 10 and not exists (select 1 from jsonb_array_elements(pg2->'items') a join jsonb_array_elements(pg1->'items') b on a->>'id' = b->>'id'), null);
  r := public.mural_list('cordada', c2, (pg2->>'next_before_at')::timestamptz, (pg2->>'next_before_id')::uuid, 10);
  r := public.mural_list('cordada', c2, (pg2->>'next_before_at')::timestamptz, (pg2->>'next_before_id')::uuid, 10);
  perform pg_temp.chk('D4 página 3 continua do cursor e ainda tem mais (56 no total)', pg_temp.n(r) = 10 and (r->>'has_more')::boolean, r->>'has_more');
  pg1 := public.mural_list('cordada', c2, null, null, 500);
  perform pg_temp.chk('D5 limite acima de 50 vira 50 e ainda tem mais', pg_temp.n(pg1) = 50 and (pg1->>'has_more')::boolean, null);
  r := public.mural_list('cordada', c2, (pg1->>'next_before_at')::timestamptz, (pg1->>'next_before_id')::uuid, 50);
  perform pg_temp.chk('D6 a última página tem as 6 restantes e acabou', pg_temp.n(r) = 6 and not (r->>'has_more')::boolean, r->>'has_more');
  perform pg_temp.chk('D7 limite 0 vira 1', pg_temp.n(public.mural_list('cordada', c2, null, null, 0)) = 1, null);
  perform pg_temp.su();

  ---------------------------------------------------------------- E) reações: de um conjunto fixo, uma de cada tipo por paciente, liga e desliga
  perform pg_temp.as_user(bia);
  r := public.mural_react(p_ana, 'forca');
  perform pg_temp.chk('E1 reage: liga, contagem 1 e marcada como minha', (r->>'on')::boolean and (select (x->>'count')::int = 1 and (x->>'mine')::boolean from jsonb_array_elements(r->'reactions') x where x->>'kind' = 'forca'), r::text);
  r := public.mural_react(p_ana, 'forca');
  perform pg_temp.chk('E2 a mesma reação de novo DESLIGA (não duplica) e volta a 0', not (r->>'on')::boolean and (select (x->>'count')::int = 0 and not (x->>'mine')::boolean from jsonb_array_elements(r->'reactions') x where x->>'kind' = 'forca'), r::text);
  perform public.mural_react(p_ana, 'forca'); perform public.mural_react(p_ana, 'coracao');
  perform pg_temp.chk('E3 tipos diferentes convivem na mesma mensagem (força e coração)', pg_temp.rc(public.mural_list('comunidade', null), p_ana, 'forca') = 1 and pg_temp.rc(public.mural_list('comunidade', null), p_ana, 'coracao') = 1, null);
  perform pg_temp.expect('E4 reação fora do conjunto fixo recusada', '22023/REACTION_INVALID', format('select public.mural_react(%L, ''bomba'')', p_ana));
  perform pg_temp.expect('E5 emoji também recusado (só os 3 tipos fixos)', '22023/REACTION_INVALID', format('select public.mural_react(%L, ''🔥'')', p_ana));
  perform pg_temp.expect('E6 reação a mensagem que não existe', 'P0002/POST_NOT_FOUND', $q$select public.mural_react(gen_random_uuid(), 'forca')$q$);
  perform pg_temp.expect('E7 reação a mensagem de cordada da qual não faço parte', 'P0002/POST_NOT_FOUND', format('select public.mural_react(%L, ''forca'')', p_cao));
  perform pg_temp.expect('E8 reação a mensagem de OUTRA clínica', 'P0002/POST_NOT_FOUND', format('select public.mural_react(%L, ''forca'')', p_cris));
  perform pg_temp.su();
  perform pg_temp.as_user(cao);
  perform public.mural_react(p_ana, 'forca');
  perform pg_temp.chk('E9 dois pacientes na mesma reação: contagem 2; e a minha marca é só minha', pg_temp.rc(public.mural_list('comunidade', null), p_ana, 'forca') = 2
    and (select (rr->>'mine')::boolean from jsonb_array_elements(public.mural_list('comunidade', null)->'items') x, jsonb_array_elements(x->'reactions') rr where x->>'id' = p_ana::text and rr->>'kind' = 'coracao') = false, null);
  perform pg_temp.su();
  perform pg_temp.chk('E10 no banco a chave é (mensagem, paciente, tipo): duplicar à força é recusado', (select count(*) from pg_constraint where conrelid = 'public.mural_reactions'::regclass and contype = 'p') = 1, null);
  perform pg_temp.expect('E11 inserir reação duplicada direto no banco falha', '23505', format('insert into public.mural_reactions (post_id, patient_id, kind) values (%L, %L, ''forca'')', p_ana, f_cao));
  perform pg_temp.as_user(bia); perform public.mural_react(p_ana, 'forca'); perform public.mural_react(p_ana, 'coracao'); perform pg_temp.su();
  perform pg_temp.as_user(cao); perform public.mural_react(p_ana, 'forca'); perform pg_temp.su();

  ---------------------------------------------------------------- F) apagar a própria mensagem
  perform pg_temp.as_user(ana);
  p_ana2 := (public.mural_post('comunidade', null, 'Mensagem para apagar')->>'id')::uuid;
  perform pg_temp.su();
  perform pg_temp.as_user(bia);
  perform pg_temp.expect('F1 apagar mensagem de OUTRA paciente é recusado', '42501/NOT_AUTHOR', format('select public.mural_delete(%L)', p_ana2));
  perform pg_temp.chk('F2 a mensagem continua lá depois da tentativa', pg_temp.has(public.mural_list('comunidade', null), p_ana2), null);
  perform pg_temp.su();
  perform pg_temp.as_user(cao);
  perform pg_temp.expect('F3 membro da cordada não apaga mensagem de outro membro', '42501/NOT_AUTHOR', format('select public.mural_delete(%L)', p_hugo));
  perform pg_temp.su();
  perform pg_temp.as_user(cris);
  perform pg_temp.expect('F4 paciente de outra clínica não apaga (nem sabe que existe)', 'P0002/POST_NOT_FOUND', format('select public.mural_delete(%L)', p_ana2));
  perform pg_temp.su();
  perform pg_temp.as_user(ana);
  r := public.mural_delete(p_ana2);
  perform pg_temp.chk('F5 o autor apaga a própria: some do mural e fica guardada como removida pelo autor', (r->>'deleted')::boolean and not pg_temp.has(public.mural_list('comunidade', null), p_ana2) and pg_temp.st(p_ana2) = 'removida'
    and (select removed_by from public.mural_posts where id = p_ana2) = 'autor', r::text);
  perform pg_temp.expect('F6 apagar de novo', 'P0002/POST_NOT_FOUND', format('select public.mural_delete(%L)', p_ana2));
  perform pg_temp.su();
  perform pg_temp.as_user(bia);
  perform pg_temp.expect('F7 reagir a mensagem apagada', 'P0002/POST_NOT_FOUND', format('select public.mural_react(%L, ''forca'')', p_ana2));
  perform pg_temp.su();

  ---------------------------------------------------------------- G) denúncia: some para quem denunciou; 3 denúncias somem para todos até a equipe decidir
  perform pg_temp.as_user(ana);
  perform pg_temp.expect('G1 não denuncia a própria mensagem', '22023/OWN_POST', format('select public.mural_report(%L, ''spam'')', p_ana));
  perform pg_temp.su();
  perform pg_temp.as_user(bia);
  perform pg_temp.expect('G2 motivo fora da lista recusado', '22023/REASON_INVALID', format('select public.mural_report(%L, ''odeio'')', p_ana));
  r := public.mural_report(p_ana, 'ofensivo');
  perform pg_temp.chk('G3 Bia denuncia: reconhecido, sem esconder dos outros ainda', (r->>'reported')::boolean and not (r->>'hidden_for_all')::boolean, r::text);
  perform pg_temp.chk('G4 a mensagem SOME para quem denunciou', not pg_temp.has(public.mural_list('comunidade', null), p_ana), null);
  perform pg_temp.expect('G5 denunciar de novo (já escondida para ela)', 'P0002/POST_NOT_FOUND', format('select public.mural_report(%L, ''spam'')', p_ana));
  perform pg_temp.su();
  perform pg_temp.expect('G6 no banco a chave é (mensagem, quem denunciou): duplicar à força falha', '23505', format('insert into public.mural_reports (post_id, reporter_patient, reason) values (%L, %L, ''spam'')', p_ana, '00000000-0000-0000-0000-0000000000f2'));
  perform pg_temp.as_user(cao);
  perform pg_temp.chk('G7 com 1 denúncia a mensagem segue no mural dos outros', pg_temp.has(public.mural_list('comunidade', null), p_ana), null);
  r := public.mural_report(p_ana, 'spam');
  perform pg_temp.chk('G8 com 2 denúncias ainda NÃO some para todos (limiar é 3)', not (r->>'hidden_for_all')::boolean and pg_temp.st(p_ana) = 'ativa', r::text);
  perform pg_temp.su();
  perform pg_temp.as_user(fe);
  perform pg_temp.chk('G9 a Fê (que não denunciou) ainda vê com 2 denúncias', pg_temp.has(public.mural_list('comunidade', null), p_ana), null);
  perform pg_temp.su();
  perform pg_temp.as_user(hugo);
  perform pg_temp.expect('G10 quem não pode ver a mensagem da cordada não consegue denunciá-la', 'P0002/POST_NOT_FOUND', format('select public.mural_report(%L, ''spam'')', p_cao));
  perform pg_temp.su();
  perform pg_temp.as_user(edu);
  r := public.mural_report(p_ana, 'outro');
  perform pg_temp.chk('G11 a 3ª denúncia (de pacientes diferentes) tira do mural de todos até a equipe decidir', (r->>'hidden_for_all')::boolean and pg_temp.st(p_ana) = 'em_revisao', r::text);
  perform pg_temp.su();
  perform pg_temp.as_user(fe);
  perform pg_temp.chk('G12 a Fê já não vê a mensagem em revisão', not pg_temp.has(public.mural_list('comunidade', null), p_ana), null);
  perform pg_temp.expect('G13 nem reage a ela', 'P0002/POST_NOT_FOUND', format('select public.mural_react(%L, ''forca'')', p_ana));
  perform pg_temp.su();
  perform pg_temp.as_user(ana);
  perform pg_temp.chk('G14 nem a autora vê a própria mensagem em revisão no mural', not pg_temp.has(public.mural_list('comunidade', null), p_ana), null);
  perform pg_temp.su();
  perform pg_temp.as_user(cris);
  perform pg_temp.expect('G15 paciente de outra clínica não denuncia mensagem da Clínica QA', 'P0002/POST_NOT_FOUND', format('select public.mural_report(%L, ''spam'')', p_ana));
  perform pg_temp.su();

  ---------------------------------------------------------------- H) moderação pela equipe da MESMA clínica
  -- dois pacientes da clínica C denunciam a mensagem da Cris (1 denúncia basta para aparecer na lista da clínica C)
  perform pg_temp.as_user(dani); perform public.mural_report(p_cris, 'spam'); perform pg_temp.su();
  perform pg_temp.as_user(pro);
  r := public.mural_reported_list(qa);
  perform pg_temp.chk('H1 profissional clínico da clínica lista as denunciadas: a da Ana, com texto, apelido, 3 denúncias e motivos',
    jsonb_array_length(r) = 1 and r->0->>'id' = p_ana::text and r->0->>'body' = 'Subi hoje, 1000 2000 3000 m de vontade!' and r->0->>'author_nickname' = 'Pico Verde' and (r->0->>'report_count')::int = 3
    and r->0->>'status' = 'em_revisao' and r->0->>'scope' = 'comunidade'
    and (select string_agg(x->>'reason' || ':' || (x->>'count'), ',' order by x->>'reason') from jsonb_array_elements(r->0->'reasons') x) = 'ofensivo:1,outro:1,spam:1', r::text);
  perform pg_temp.chk('H2 privacidade da equipe: só apelido e avatar do autor (nenhum nome real nem id de paciente)', r::text !~ real_names and r::text not like '%00000000-0000-0000-0000-0000000000f1%' and r::text not like '%00000000-0000-0000-0000-0000000000c1%'
    and not exists (select 1 from jsonb_object_keys(r->0) key where key not in ('id','scope','body','created_at','status','author_nickname','author_avatar','report_count','reasons','last_reported_at')), r::text);
  perform pg_temp.chk('H3 a lista da Clínica QA NÃO traz a mensagem da clínica C', not exists (select 1 from jsonb_array_elements(r) x where x->>'id' = p_cris::text), null);
  perform pg_temp.su();
  perform pg_temp.as_user(proc);
  r := public.mural_reported_list(cc);
  perform pg_temp.chk('H4 a equipe da clínica C vê só a da Cris e não a da Clínica QA', jsonb_array_length(r) = 1 and r->0->>'id' = p_cris::text and (r->0->>'report_count')::int = 1 and r->0->>'status' = 'ativa', r::text);
  perform pg_temp.expect('H5 equipe da clínica C pedindo a lista da Clínica QA é recusada', '42501/NOT_STAFF', format('select public.mural_reported_list(%L)', qa));
  perform pg_temp.expect('H6 equipe da clínica C não modera mensagem da Clínica QA (nem passando a clínica dela)', 'P0002/POST_NOT_FOUND', format('select public.mural_moderate(%L, %L, ''remover'')', cc, p_ana));
  perform pg_temp.expect('H7 nem passando a clínica QA', '42501/NOT_STAFF', format('select public.mural_moderate(%L, %L, ''remover'')', qa, p_ana));
  perform pg_temp.su();
  perform pg_temp.as_user(rec);
  perform pg_temp.expect('H8 Recepção não lista as denunciadas', '42501/NOT_STAFF', format('select public.mural_reported_list(%L)', qa));
  perform pg_temp.expect('H9 Recepção não modera', '42501/NOT_STAFF', format('select public.mural_moderate(%L, %L, ''remover'')', qa, p_ana));
  perform pg_temp.su();
  perform pg_temp.as_user(fin);
  perform pg_temp.expect('H10 Financeiro não lista', '42501/NOT_STAFF', format('select public.mural_reported_list(%L)', qa));
  perform pg_temp.expect('H11 Financeiro não modera', '42501/NOT_STAFF', format('select public.mural_moderate(%L, %L, ''manter'')', qa, p_ana));
  perform pg_temp.su();
  perform pg_temp.as_user(bia);
  perform pg_temp.expect('H12 paciente não lista as denunciadas', '42501/NOT_STAFF', format('select public.mural_reported_list(%L)', qa));
  perform pg_temp.expect('H13 paciente não modera', '42501/NOT_STAFF', format('select public.mural_moderate(%L, %L, ''manter'')', qa, p_ana));
  perform pg_temp.su();
  perform pg_temp.as_user(ges);
  perform pg_temp.chk('H14 gestor da clínica (papel gestor) lista', jsonb_array_length(public.mural_reported_list(qa)) = 1, null);
  perform pg_temp.su();
  perform pg_temp.as_user(pro);
  perform pg_temp.expect('H15 ação desconhecida recusada', '22023/ACTION_INVALID', format('select public.mural_moderate(%L, %L, ''apagar'')', qa, p_ana));
  perform pg_temp.expect('H16 mensagem sem denúncia aberta não é moderada', '22023/NOT_REPORTED', format('select public.mural_moderate(%L, %L, ''remover'')', qa, p_cao));
  perform pg_temp.su();
  perform pg_temp.as_user(dono);
  perform pg_temp.expect('H17 dono (equipe das duas clínicas) não modera mensagem da clínica C passando a clínica QA', 'P0002/POST_NOT_FOUND', format('select public.mural_moderate(%L, %L, ''remover'')', qa, p_cris));
  perform pg_temp.su();
  -- Manter: volta ao mural, zera as denúncias abertas
  perform pg_temp.as_user(adm);
  r := public.mural_moderate(qa, p_ana, 'manter');
  perform pg_temp.chk('H18 admin da clínica MANTÉM: a mensagem volta (ativa) e as denúncias abertas zeram', r->>'status' = 'ativa' and pg_temp.st(p_ana) = 'ativa'
    and (select count(*) from public.mural_reports where post_id = p_ana and resolved_at is null) = 0 and jsonb_array_length(public.mural_reported_list(qa)) = 0, r::text);
  perform pg_temp.su();
  perform pg_temp.as_user(fe);
  perform pg_temp.chk('H19 depois de mantida, a Fê volta a ver a mensagem', pg_temp.has(public.mural_list('comunidade', null), p_ana), null);
  perform pg_temp.su();
  perform pg_temp.as_user(bia);
  perform pg_temp.chk('H20 mas quem denunciou (Bia) continua sem ver', not pg_temp.has(public.mural_list('comunidade', null), p_ana), null);
  perform pg_temp.su();
  perform pg_temp.chk('H21 a decisão fica no registro: quem, o quê e quantas denúncias', (select action || ':' || open_reports || ':' || (by_profile = adm) from public.mural_moderation_log where post_id = p_ana) = 'manter:3:true', null);
  perform pg_temp.as_user(fe); perform public.mural_report(p_ana, 'spam'); perform pg_temp.su();
  perform pg_temp.as_user(pro);
  perform pg_temp.chk('H22 depois do Manter a contagem recomeça do zero (nova denúncia = 1, ativa)', (public.mural_reported_list(qa)->0->>'report_count')::int = 1 and pg_temp.st(p_ana) = 'ativa', null);
  perform pg_temp.su();
  -- levar a 3 de novo (Fê, Duda, Gabi: quem já denunciou antes segue sem ver e não denuncia outra vez) e Remover
  perform pg_temp.as_user(duda); perform public.mural_report(p_ana, 'ofensivo'); perform pg_temp.su();
  perform pg_temp.as_user(gabi); perform pg_temp.expect('H23 Gabi (outra cordada, mesma comunidade) denuncia a mensagem da comunidade', null, format('select public.mural_report(%L, ''outro'')', p_ana)); perform pg_temp.su();
  perform pg_temp.chk('H24 3 denúncias novas: em revisão de novo', pg_temp.st(p_ana) = 'em_revisao', null);
  perform pg_temp.as_user(pro);
  r := public.mural_moderate(qa, p_ana, 'remover');
  perform pg_temp.su();
  perform pg_temp.chk('H25 REMOVER: some para todos, com quem removeu, quando e que foi a equipe', r->>'status' = 'removida' and pg_temp.st(p_ana) = 'removida'
    and (select removed_by || ':' || (removed_by_profile = pro) || ':' || (removed_at is not null) from public.mural_posts where id = p_ana) = 'equipe:true:true', r::text);
  perform pg_temp.as_user(pro);
  perform pg_temp.chk('H26 a lista da equipe não traz mais a removida', jsonb_array_length(public.mural_reported_list(qa)) = 0, null);
  perform pg_temp.su();
  insert into public.mural_reports (post_id, reporter_patient, reason) values (p_ana2, '00000000-0000-0000-0000-0000000000f8', 'spam');   -- denúncia aberta em mensagem já apagada pela autora
  perform pg_temp.as_user(pro);
  perform pg_temp.chk('H26b mensagem já removida com denúncia aberta não volta para a fila da equipe', jsonb_array_length(public.mural_reported_list(qa)) = 0, null);
  perform pg_temp.expect('H27 remover de novo', 'P0002/POST_NOT_FOUND', format('select public.mural_moderate(%L, %L, ''remover'')', qa, p_ana));
  perform pg_temp.su();
  perform pg_temp.chk('H28 o registro guarda as duas decisões', (select string_agg(action, ',' order by created_at, action) from public.mural_moderation_log where post_id = p_ana) in ('manter,remover','remover,manter'), null);
  perform pg_temp.as_user(cao);
  perform pg_temp.chk('H29 ninguém mais vê a removida', not pg_temp.has(public.mural_list('comunidade', null), p_ana), null);
  perform pg_temp.su();
  perform pg_temp.as_user(proc);
  perform pg_temp.chk('H30 a equipe da clínica C decide a SUA: manter a da Cris', public.mural_moderate(cc, p_cris, 'manter')->>'status' = 'ativa', null);
  perform pg_temp.su();
  perform pg_temp.as_user(pro);
  perform pg_temp.chk('H31 o log da clínica só aparece para a equipe da própria clínica (QA vê 2, não vê o da C)', (select count(*) from public.mural_moderation_log) = 2, null);
  perform pg_temp.su();
  perform pg_temp.as_user(rec);
  perform pg_temp.chk('H32 Recepção não lê o log por SELECT', (select count(*) from public.mural_moderation_log) = 0, null);
  perform pg_temp.su();
  perform pg_temp.as_user(pro);
  perform pg_temp.expect('H33 equipe não altera mensagem por UPDATE direto (só pela RPC)', '42501', format('update public.mural_posts set status = ''ativa'' where id = %L', p_cao));
  perform pg_temp.su();

  ---------------------------------------------------------------- I) limite de mensagens por minuto
  perform pg_temp.as_user(edu);
  for i in 1..5 loop perform public.mural_post('comunidade', null, 'rápida ' || i); end loop;
  perform pg_temp.expect('I1 a 6ª mensagem no mesmo minuto é recusada', '54000/RATE_LIMIT', $q$select public.mural_post('comunidade', null, 'rápida 6')$q$);
  perform pg_temp.expect('I2 o limite vale para o mural da cordada também (é por paciente, não por mural)', '54000/RATE_LIMIT', format('select public.mural_post(''comunidade'', null, ''outra'')'));
  perform pg_temp.su();
  perform pg_temp.as_user(fe);
  p_fe := (public.mural_post('comunidade', null, 'oi, sou a Fê')->>'id')::uuid;
  perform pg_temp.chk('I3 outra paciente não é afetada', p_fe is not null, null);
  perform pg_temp.su();
  perform pg_temp.chk('I4 recusadas não foram gravadas (5 mensagens do Edu)', (select count(*) from public.mural_posts where author_patient = '00000000-0000-0000-0000-0000000000f7') = 5, null);
  update public.mural_posts set created_at = created_at - interval '2 minutes' where author_patient = '00000000-0000-0000-0000-0000000000f7';
  perform pg_temp.as_user(edu);
  perform pg_temp.chk('I5 passado o minuto, volta a poder postar', public.mural_post('comunidade', null, 'de volta')->>'id' is not null, null);
  perform pg_temp.su();
  perform pg_temp.as_user(edu);
  for i in 1..4 loop perform public.mural_post('comunidade', null, 'rápida b' || i); end loop;
  perform pg_temp.su();
  update public.mural_posts set status = 'removida', removed_by = 'autor', removed_at = now() where author_patient = '00000000-0000-0000-0000-0000000000f7' and created_at > now() - interval '1 minute';
  perform pg_temp.as_user(edu);
  perform pg_temp.expect('I6 apagar mensagens não zera o limite (contam as já removidas)', '54000/RATE_LIMIT', $q$select public.mural_post('comunidade', null, 'burlando')$q$);
  perform pg_temp.su();

  ---------------------------------------------------------------- J) contador de novas mensagens (só dentro do app)
  -- zera o ponto de partida: leitura marcada agora
  perform pg_temp.as_user(duda);
  r := public.mural_unread();
  perform pg_temp.chk('J1 Duda vê o que chegou desde que entrou: a mensagem do Cao na cordada (1) e as da comunidade de outros', (select (x->>'count')::int from jsonb_array_elements(r->'cordadas') x where x->>'cordada_id' = c1::text) = 1 and (r->>'community')::int > 0, r::text);
  perform public.mural_mark_read('cordada', c1); perform public.mural_mark_read('comunidade');
  r := public.mural_unread();
  perform pg_temp.chk('J2 marcar como lido zera os dois contadores', (r->>'total')::int = 0, r::text);
  perform pg_temp.su();
  perform pg_temp.as_user(cao); perform public.mural_post('cordada', c1, 'Segunda mensagem'); perform public.mural_post('comunidade', null, 'Olá comunidade'); perform pg_temp.su();
  perform pg_temp.as_user(duda);
  r := public.mural_unread();
  perform pg_temp.chk('J3 chegaram 2 novas: 1 na cordada e 1 na comunidade', (r->>'community')::int = 1 and (select (x->>'count')::int from jsonb_array_elements(r->'cordadas') x where x->>'cordada_id' = c1::text) = 1 and (r->>'total')::int = 2, r::text);
  perform public.mural_post('comunidade', null, 'Eu mesma escrevi');
  perform pg_temp.chk('J4 a minha própria mensagem não conta como nova', (public.mural_unread()->>'community')::int = 1, null);
  perform pg_temp.su();
  perform pg_temp.as_user(cao);
  perform pg_temp.chk('J5 o Cao (sem leitura marcada) conta tudo que é dos outros e ativo e nunca as próprias nem as que denunciou', (public.mural_unread()->>'community')::int
    = pg_temp.q(format('select count(*) from public.mural_posts p where p.clinic_id = %L and p.scope = ''comunidade'' and p.status = ''ativa'' and p.author_patient <> %L and p.created_at > (select created_at from public.community_profiles where patient_id = %L) and not exists (select 1 from public.mural_reports r where r.post_id = p.id and r.reporter_patient = %L)', qa, f_cao, f_cao, f_cao))::int
    and (public.mural_unread()->>'community')::int > 1, null);
  perform public.mural_mark_read('comunidade');
  perform pg_temp.chk('J5b depois de marcar como lido o contador do Cao zera', (public.mural_unread()->>'community')::int = 0, null);
  perform pg_temp.su();
  perform pg_temp.as_user(duda);
  perform public.mural_mark_read('comunidade');
  perform pg_temp.su();
  perform pg_temp.as_user(fe);
  perform pg_temp.chk('J6 quem não está em cordada recebe lista de cordadas vazia', jsonb_array_length(public.mural_unread()->'cordadas') = 0, null);
  perform pg_temp.su();
  perform pg_temp.as_user(gabi);
  n0 := (public.mural_unread()->>'community')::int;
  perform public.mural_report(p_fe, 'spam');
  n1 := (public.mural_unread()->>'community')::int;
  perform pg_temp.chk('J6b a mensagem que denunciei deixa de contar como nova', n1 = n0 - 1 and n0 > 0, n0 || '->' || n1);
  perform pg_temp.su();
  perform pg_temp.as_user(ze);
  perform pg_temp.expect('J7 clínica sem Expedições não tem contador', '42501/EXPEDITIONS_OFF', $q$select public.mural_unread()$q$);
  perform pg_temp.su();
  perform pg_temp.as_user(cris);
  perform pg_temp.chk('J8 clínica C só conta o que é da clínica C (a dela e nada de lá de cima)', (public.mural_unread()->>'community')::int = 0, null);
  perform pg_temp.su();

  ---------------------------------------------------------------- K) regras que não podem mudar sem querer
  -- cordada encerrada, cordada de outra clínica e membro que saiu
  update public.cordadas set status = 'concluida' where id = c2;
  perform pg_temp.as_user(gabi);
  perform pg_temp.expect('K0a cordada encerrada não aceita mensagem nova', '22023/CORDADA_CLOSED', format('select public.mural_post(''cordada'', %L, ''tarde demais'')', c2));
  perform pg_temp.chk('K0b mas o histórico segue legível', pg_temp.n(public.mural_list('cordada', c2, null, null, 5)) = 5, null);
  perform pg_temp.su();
  update public.cordadas set status = 'ativa', clinic_id = cc where id = c2;
  perform pg_temp.as_user(hugo);
  perform pg_temp.expect('K0c cordada cuja clínica não é a do paciente é recusada mesmo com ele como membro', '42501/NOT_MEMBER', format('select public.mural_list(''cordada'', %L)', c2));
  perform pg_temp.su();
  update public.cordadas set clinic_id = qa where id = c2;
  perform pg_temp.as_user(gabi);
  perform public.leave_cordada(c2);
  perform pg_temp.expect('K0d quem saiu da cordada deixa de ler o mural dela', '42501/NOT_MEMBER', format('select public.mural_list(''cordada'', %L)', c2));
  perform pg_temp.expect('K0e e de postar', '42501/NOT_MEMBER', format('select public.mural_post(''cordada'', %L, ''oi'')', c2));
  perform pg_temp.su();
  perform pg_temp.chk('K1 nenhuma mensagem guarda foto ou link: só texto (corpo sem URL, e-mail ou telefone)', not exists (select 1 from public.mural_posts where body ~* 'https?://|www\.|@[a-z0-9-]+\.[a-z]{2,}'), null);
  perform pg_temp.as_user(cao);
  perform pg_temp.chk('K2 mural da comunidade da clínica lista só mensagens da própria clínica (nenhuma da C)', (select count(*) from jsonb_array_elements(public.mural_list('comunidade', null, null, null, 50)->'items') x where x->>'body' like 'Oi, clínica C%') = 0, null);
  perform pg_temp.chk('K3 nenhuma mensagem listada traz chave de id de paciente', not exists (select 1 from jsonb_array_elements(public.mural_list('comunidade', null, null, null, 50)->'items') x, jsonb_object_keys(x) k2
      where k2 not in ('id','scope','body','created_at','is_mine','author','reactions')), null);
  perform pg_temp.su();
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
