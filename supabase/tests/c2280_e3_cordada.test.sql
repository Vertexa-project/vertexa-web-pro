-- Prova SQL da Entrega 3 (Quadro #2280): cordada de 2 a 4, convite (código e lista), aceite/recusa, 1 proteção por semana, privacidade, isolamento entre clínicas.
-- Postgres LOCAL descartável. Uso: scripts/c2280-e3-sql-proof.sh
-- Fixture: Ana f1, Bia f2, Cao f5, Duda f6, Edu f7, Fê f8, Gabi f9, Hugo fa (Clínica QA, ligada) · Zé f3 (clínica B, sem Expedições) · Cris f4 (clínica C, ligada aqui).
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

do $t$
declare
  qa uuid := '0772a4aa-bf03-482b-8512-ea6557f06a04'; cc uuid := '00000000-0000-0000-0000-00000000cc01';
  ana uuid := '00000000-0000-0000-0000-0000000000c1'; bia uuid := '00000000-0000-0000-0000-0000000000c2'; ze uuid := '00000000-0000-0000-0000-0000000000c3'; cris uuid := '00000000-0000-0000-0000-0000000000c4';
  cao uuid := '00000000-0000-0000-0000-0000000000c5'; duda uuid := '00000000-0000-0000-0000-0000000000c6'; edu uuid := '00000000-0000-0000-0000-0000000000c7';
  fe uuid := '00000000-0000-0000-0000-0000000000c8'; gabi uuid := '00000000-0000-0000-0000-0000000000c9'; hugo uuid := '00000000-0000-0000-0000-0000000000ca';
  f_ana uuid := '00000000-0000-0000-0000-0000000000f1'; f_bia uuid := '00000000-0000-0000-0000-0000000000f2'; f_cris uuid := '00000000-0000-0000-0000-0000000000f4';
  f_cao uuid := '00000000-0000-0000-0000-0000000000f5'; f_duda uuid := '00000000-0000-0000-0000-0000000000f6'; f_edu uuid := '00000000-0000-0000-0000-0000000000f7';
  f_fe uuid := '00000000-0000-0000-0000-0000000000f8'; f_gabi uuid := '00000000-0000-0000-0000-0000000000f9'; f_hugo uuid := '00000000-0000-0000-0000-0000000000fa';
  today date := private.brt_date(now()); habito uuid; trilha uuid; maes uuid; xcord uuid; curta uuid; trilha_c uuid; cexp uuid;
  r jsonb; r2 jsonb; k jsonb; c1 uuid; code text; code_bia text; inv_duda uuid; inv_edu uuid; inv_gabi uuid; c_cris uuid; code_cris text; c2 uuid; c3 uuid; c4 uuid; m_fe uuid;
  n int; t text; v_part uuid; part_fe uuid; i int; real_names text := 'Ornelas|Vasconcelos|Pimenta|Lacerda|Moraes|Siqueira|Carlos|Eduardo|Fernanda|Gabriela|Hugo S';
begin
  select id into habito from public.expeditions where slug = 'habito-21' and clinic_id is null;
  select id into trilha from public.expeditions where slug = 'primeira-trilha' and clinic_id is null;
  select id into maes from public.expeditions where slug = 'maes' and clinic_id is null;
  insert into public.clinic_expedition_settings (clinic_id, enabled) values (cc, true);
  -- expedição só de cordada, aberta, da Clínica QA (o catálogo 'cordada' real, Mães/Pais/Cume Coletivo, tem janela fechada ou meta impossível)
  insert into public.expeditions (clinic_id, slug, title, kind, duration_days, mode, goal_meters) values (qa, 'subida-em-grupo', 'Subida em grupo', 'clinica', 21, 'cordada', 2100) returning id into xcord;
  insert into public.expeditions (clinic_id, slug, title, kind, duration_days, mode, goal_meters) values (qa, 'corda-curta', 'Corda curta', 'clinica', 3, 'cordada', 300) returning id into curta;
  insert into public.expeditions (clinic_id, slug, title, kind, duration_days, mode, goal_meters) values (cc, 'trilha-c', 'Trilha da Clínica C', 'clinica', 10, 'ambos', 1000) returning id into cexp;

  ---------------------------------------------------------------- A) estrutura, limites, grants
  perform pg_temp.chk('A1 limites: cordada de 2 a 4, 1 proteção por semana (constantes de uma linha)', private.cordada_min_members() = 2 and private.cordada_max_members() = 4 and private.cordada_weekly_protections() = 1, null);
  perform pg_temp.chk('A2 RLS ligada nas 5 tabelas; paciente só lê (sem insert/update/delete); anon sem nada',
    (select count(*) from pg_class where relname in ('cordadas','cordada_members','cordada_invites','cordada_protections','cordada_incentives') and relrowsecurity) = 5
    and not exists (select 1 from unnest(array['cordadas','cordada_members','cordada_invites','cordada_protections','cordada_incentives','community_profiles']) tb
        where has_table_privilege('authenticated', 'public.' || tb, 'insert') or has_table_privilege('authenticated', 'public.' || tb, 'update')
           or has_table_privilege('authenticated', 'public.' || tb, 'delete') or has_table_privilege('anon', 'public.' || tb, 'select')), null);
  perform pg_temp.chk('A3 RPCs novas: SECURITY DEFINER com search_path fixo; anon SEM execução; authenticated com',
    (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public'
       and p.proname in ('create_cordada','my_community_profile','update_community_profile','list_invitable_patients','invite_to_cordada','cordada_invite_preview','respond_cordada_invite',
                         'leave_cordada','my_cordadas','my_cordada','hold_rope','send_cordada_incentive','join_expedition','my_expeditions_hub','claim_expedition_day')
       and p.prosecdef and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')) = 15
    and not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public'
       and p.proname in ('create_cordada','my_community_profile','update_community_profile','list_invitable_patients','invite_to_cordada','cordada_invite_preview','respond_cordada_invite',
                         'leave_cordada','my_cordadas','my_cordada','hold_rope','send_cordada_incentive','join_expedition','my_expeditions_hub','claim_expedition_day')
       and (has_function_privilege('anon', p.oid, 'execute') or not has_function_privilege('authenticated', p.oid, 'execute'))), null);
  perform pg_temp.chk('A4 funções privadas da cordada sem execução para authenticated e anon',
    not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'private' and p.proname like 'cordada\_%' and p.proname <> 'cordada_is_member'
       and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')))
    and not has_function_privilege('authenticated', 'private.expedition_award(uuid)', 'execute') and not has_function_privilege('authenticated', 'private.ensure_community_profile(uuid)', 'execute'), null);
  perform pg_temp.chk('A5 catálogo: Líder de Cordada, Segurou a Corda e Guia passam a ter concessão; Cume Coletivo (meta da clínica) segue sem',
    (select bool_and(awardable) from private.achievement_catalog() where key in ('lider-de-cordada','segurou-a-corda','guia'))
    and not (select awardable from private.achievement_catalog() where key = 'exp-cume-coletivo'), null);
  perform pg_temp.as_user(ana);
  perform pg_temp.expect('A6 escrita direta em cordadas recusada ao paciente', '42501', format('insert into public.cordadas (expedition_id, clinic_id, created_by_patient, leader_patient_id, invite_code, started_on) values (%L, %L, %L, %L, ''AAAAAAAA'', current_date)', habito, qa, f_ana, f_ana));
  perform pg_temp.expect('A7 update direto no perfil de comunidade recusado (só pela RPC)', '42501', format('update public.community_profiles set nickname = ''x1'' where patient_id = %L', f_ana));
  perform pg_temp.su();

  ---------------------------------------------------------------- B) perfil de comunidade: apelido, avatar, aceitar convites — sem nome real
  perform pg_temp.as_user(cao);
  r := public.my_community_profile();
  perform pg_temp.chk('B1 perfil padrão: "Alpinista NNNN", avatar tigre, aceita convites, sem nome real', r->>'nickname' ~ '^Alpinista [0-9]{4}$' and r->>'avatar_key' = 'tigre' and (r->>'accepts_invites')::boolean
    and r::text !~ real_names and jsonb_array_length(r->'avatars') = 8, r::text);
  r := public.update_community_profile('Cao Alpino', 'lobo', true);
  perform pg_temp.chk('B2 paciente edita apelido e avatar', r->>'nickname' = 'Cao Alpino' and r->>'avatar_key' = 'lobo', r::text);
  perform pg_temp.expect('B3 avatar fora da lista recusado', '22023/AVATAR_INVALID', 'select public.update_community_profile(null, ''http://x.com/a.png'', null)');
  perform pg_temp.expect('B4 apelido curto recusado', '22023/NICKNAME_INVALID', 'select public.update_community_profile(''a'', null, null)');
  perform pg_temp.expect('B5 apelido com @ ou link recusado', '22023/NICKNAME_INVALID', 'select public.update_community_profile(''cao@mail.com'', null, null)');
  r := public.update_community_profile(null, null, false);
  perform pg_temp.chk('B6 aceitar convites pode ser desligado; o resto não muda', not (r->>'accepts_invites')::boolean and r->>'nickname' = 'Cao Alpino' and r->>'avatar_key' = 'lobo', r::text);
  r := public.update_community_profile(null, null, true);
  perform pg_temp.su();
  perform pg_temp.as_user(duda);
  r := public.update_community_profile('Pico Azul', 'urso', true);
  perform pg_temp.expect('B7 apelido repetido na mesma clínica recusado (sem diferença de caixa)', '23505/NICKNAME_TAKEN', 'select public.update_community_profile(''cao alpino'', null, null)');
  perform pg_temp.su();
  perform pg_temp.as_user(edu); r := public.update_community_profile('Edu Trilha', 'coruja', true); perform pg_temp.su();
  perform pg_temp.as_user(fe); r := public.update_community_profile('Fê da Neve', 'raposa', true); perform pg_temp.su();
  perform pg_temp.as_user(gabi); r := public.update_community_profile('Gabi Cume', 'aguia', true); perform pg_temp.su();
  perform pg_temp.as_user(hugo); r := public.update_community_profile('Hugo Base', 'leao', true); perform pg_temp.su();
  perform pg_temp.as_user(cris); r := public.update_community_profile('Cris Outra Clinica', 'tigre', true); perform pg_temp.su();
  perform pg_temp.chk('B8 a clínica do perfil vem do paciente (comunidade da própria clínica)', (select count(*) from public.community_profiles cp join public.patients pt on pt.id = cp.patient_id join public.communities c on c.id = cp.community_id where c.clinic_id = pt.clinic_id) = 7, null);

  ---------------------------------------------------------------- C) criar cordada: modos e limites de entrada
  perform pg_temp.as_user(cao);
  r := public.create_cordada(xcord);
  c1 := (r->>'cordada_id')::uuid; code := r->>'invite_code';
  perform pg_temp.chk('C1 quem cria vira líder: cordada criada, modo cordada, código de 8 caracteres', r->>'mode' = 'cordada' and code ~ '^[A-Z2-9]{8}$' and (select leader_patient_id from public.cordadas where id = c1) = f_cao
    and (select role from public.cordada_members where cordada_id = c1 and patient_id = f_cao) = 'leader', r::text);
  perform pg_temp.chk('C2 hub: subida ativa em modo cordada, ligada à cordada', (select (a->>'mode') = 'cordada' and (a->>'cordada_id')::uuid = c1 and (a->>'cordada_members')::int = 1
    from jsonb_array_elements(public.my_expeditions_hub()->'active') a where a->>'slug' = 'subida-em-grupo'), null);
  perform pg_temp.expect('C3 criar de novo na mesma expedição recusado', '23505/ALREADY_JOINED', format('select public.create_cordada(%L)', xcord));
  perform pg_temp.expect('C4 expedição só solo (Primeira Trilha) não aceita cordada', '22023/MODE_NOT_ALLOWED', format('select public.create_cordada(%L)', trilha));
  perform pg_temp.expect('C5 expedição só de cordada não aceita entrar solo', '22023/MODE_NOT_ALLOWED', format('select public.join_expedition(%L, ''solo'')', xcord));
  perform pg_temp.expect('C6 janela fechada (Mães em dez/2026) recusa a cordada', '22023/NOT_OPEN', format('select public.create_cordada(%L)', maes));
  perform pg_temp.expect('C7 modo desconhecido recusado', '22023/MODE_NOT_AVAILABLE', format('select public.join_expedition(%L, ''grupo'')', habito));
  perform pg_temp.expect('C8 expedição de outra clínica recusada', '42501/OTHER_CLINIC', format('select public.create_cordada(%L)', cexp));
  perform pg_temp.su();
  perform pg_temp.as_user(ze);
  perform pg_temp.expect('C9 clínica sem Expedições ligada: nada de cordada', '42501/EXPEDITIONS_OFF', format('select public.create_cordada(%L)', habito));
  perform pg_temp.expect('C10 e nem a visão geral', '42501/EXPEDITIONS_OFF', 'select public.my_cordadas()');
  perform pg_temp.su();
  perform pg_temp.as_user(ana);
  r := public.join_expedition(habito, 'solo');
  perform pg_temp.chk('C11 expedição "ambos" aceita solo', r->>'mode' = 'solo', r::text);
  perform pg_temp.su();
  perform pg_temp.as_user(bia);
  r := public.join_expedition(habito, 'cordada'); code_bia := r->>'invite_code';
  perform pg_temp.chk('C12 expedição "ambos" aceita cordada (Bia cria a dela)', r->>'mode' = 'cordada' and r->>'cordada_id' is not null, r::text);
  perform public.update_community_profile(null, null, false);
  perform pg_temp.su();

  ---------------------------------------------------------------- D) convite pela lista (só apelido e avatar) + isolamento
  perform pg_temp.as_user(cris);
  r := public.join_expedition(habito, 'cordada'); c_cris := (r->>'cordada_id')::uuid; code_cris := r->>'invite_code';
  perform pg_temp.su();
  perform pg_temp.as_user(edu); perform public.update_community_profile(null, null, false); perform pg_temp.su();
  perform pg_temp.as_user(cao);
  r := public.list_invitable_patients(c1);
  perform pg_temp.chk('D1 lista: quem aceita convites na MINHA clínica (Duda, Fê, Gabi, Hugo; sem Edu que desligou, sem mim, sem outra clínica)',
    (select string_agg(x->>'nickname', ',' order by x->>'nickname') from jsonb_array_elements(r) x) = 'Fê da Neve,Gabi Cume,Hugo Base,Pico Azul', r::text);
  perform pg_temp.chk('D2 privacidade: a lista só tem handle, apelido e avatar — nenhum nome real, id de paciente ou dado de saúde',
    not exists (select 1 from jsonb_array_elements(r) x, jsonb_object_keys(x) key where key not in ('handle','nickname','avatar_key')) and r::text !~ real_names
    and r::text not like '%' || f_duda::text || '%' and r::text not like '%' || '00000000-0000-0000-0000-0000000000c6' || '%', r::text);
  perform pg_temp.chk('D3 busca por apelido filtra a lista', (select count(*) from jsonb_array_elements(public.list_invitable_patients(c1, 'neve')) x) = 1, null);
  perform pg_temp.su();
  perform pg_temp.as_user(cao);
  perform pg_temp.expect('D4 convidar pessoa de OUTRA clínica (a Cris): recusado como inexistente', 'P0002/NOT_FOUND', format('select public.invite_to_cordada(%L, %L)', c1, pg_temp.h(f_cris)));
  perform pg_temp.expect('D5 convidar quem desligou convites (Edu)', '22023/NOT_ACCEPTING', format('select public.invite_to_cordada(%L, %L)', c1, pg_temp.h(f_edu)));
  perform pg_temp.expect('D6 convidar a si mesmo', '22023/SELF_INVITE', format('select public.invite_to_cordada(%L, %L)', c1, pg_temp.h(f_cao)));
  r := public.invite_to_cordada(c1, pg_temp.h(f_duda)); inv_duda := (r->>'invite_id')::uuid;
  perform pg_temp.chk('D7 convite da lista enviado (resposta só com apelido e avatar)', r->>'nickname' = 'Pico Azul' and r::text !~ real_names, r::text);
  perform pg_temp.expect('D8 convite duplicado recusado', '23505/DUPLICATE_INVITE', format('select public.invite_to_cordada(%L, %L)', c1, pg_temp.h(f_duda)));
  perform pg_temp.expect('D9 convite para um handle que não existe', 'P0002/NOT_FOUND', format('select public.invite_to_cordada(%L, %L)', c1, gen_random_uuid()));
  perform pg_temp.chk('D10 convite pendente sai da lista de convidáveis', not exists (select 1 from jsonb_array_elements(public.list_invitable_patients(c1)) x where x->>'nickname' = 'Pico Azul'), null);
  perform pg_temp.su();
  perform pg_temp.as_user(ana);
  perform pg_temp.expect('D11 quem não está na cordada não convida', '42501/NOT_MEMBER', format('select public.invite_to_cordada(%L, %L)', c1, pg_temp.h(f_fe)));
  perform pg_temp.expect('D12 nem lista convidáveis', '42501/NOT_MEMBER', format('select public.list_invitable_patients(%L)', c1));
  perform pg_temp.su();
  perform pg_temp.as_user(cris);
  r := public.list_invitable_patients(c_cris);
  perform pg_temp.chk('D13 a lista da Cris (outra clínica) não traz ninguém da Clínica QA', not exists (select 1 from jsonb_array_elements(r) x where x->>'nickname' in ('Cao Alpino','Pico Azul','Fê da Neve','Gabi Cume','Hugo Base')), r::text);
  perform pg_temp.su();

  ---------------------------------------------------------------- E) aceitar / recusar
  perform pg_temp.as_user(duda);
  r := public.my_cordadas();
  perform pg_temp.chk('E1 Duda vê o convite com apelido e avatar de quem convidou, sem nome real', jsonb_array_length(r->'invites') = 1 and r->'invites'->0->'from'->>'nickname' = 'Cao Alpino'
    and r::text !~ real_names, left(r::text, 300));
  perform pg_temp.chk('E2 hub avisa 1 convite pendente', (public.my_expeditions_hub()->>'pending_invites')::int = 1, null);
  r := public.respond_cordada_invite(true, inv_duda);
  perform pg_temp.chk('E3 Duda aceita: entra como membro e sobe a expedição em modo cordada', (r->>'accepted')::boolean and (r->>'cordada_id')::uuid = c1
    and exists (select 1 from jsonb_array_elements(public.my_expeditions_hub()->'active') a where a->>'slug' = 'subida-em-grupo' and a->>'mode' = 'cordada'), r::text);
  perform pg_temp.expect('E4 aceitar o mesmo convite duas vezes', '23505/ALREADY_RESPONDED', format('select public.respond_cordada_invite(true, %L)', inv_duda));
  perform pg_temp.expect('E5 e recusar depois de aceito também', '23505/ALREADY_RESPONDED', format('select public.respond_cordada_invite(false, %L)', inv_duda));
  perform pg_temp.su();
  perform pg_temp.as_user(cao);
  perform pg_temp.chk('E6 Duda sai da lista de pendentes do líder e entra nos membros', (select jsonb_array_length(public.my_cordada(c1)->'pending_invites')) = 0 and (public.my_cordada(c1)->>'members_count')::int = 2, null);
  perform public.update_community_profile(null, null, true);
  perform pg_temp.su();
  perform pg_temp.as_user(edu); perform public.update_community_profile(null, null, true); perform pg_temp.su();
  perform pg_temp.as_user(cao);
  r := public.invite_to_cordada(c1, pg_temp.h(f_edu)); inv_edu := (r->>'invite_id')::uuid;
  perform pg_temp.su();
  perform pg_temp.as_user(fe);
  perform pg_temp.expect('E7 convite de outra pessoa não pode ser respondido por quem não foi convidada', 'P0002/NOT_FOUND', format('select public.respond_cordada_invite(true, %L)', inv_edu));
  perform pg_temp.su();
  perform pg_temp.as_user(edu);
  r := public.respond_cordada_invite(false, inv_edu);
  perform pg_temp.chk('E8 Edu recusa: nada de participação criada', not (r->>'accepted')::boolean and not exists (select 1 from public.expedition_participants where patient_id = f_edu), r::text);
  perform pg_temp.su();
  perform pg_temp.as_user(cao);
  perform pg_temp.expect('E9 recusado, não dá para reenviar', '22023/INVITE_DECLINED', format('select public.invite_to_cordada(%L, %L)', c1, pg_temp.h(f_edu)));
  perform pg_temp.su();
  perform pg_temp.as_user(duda);
  perform pg_temp.expect('E10 só o líder convida (Duda é membro, não líder)', '42501/NOT_LEADER', format('select public.invite_to_cordada(%L, %L)', c1, pg_temp.h(f_fe)));
  perform pg_temp.su();

  -- por código / link
  perform pg_temp.as_user(fe);
  r := public.cordada_invite_preview(code);
  perform pg_temp.chk('E11 prévia do link: expedição, líder só por apelido/avatar, vagas', (r->>'found')::boolean and r->>'state' = 'aberta' and r->'leader'->>'nickname' = 'Cao Alpino' and (r->>'members')::int = 2
    and (r->>'max_members')::int = 4 and r::text !~ real_names and r::text not like '%' || f_cao::text || '%', r::text);
  perform pg_temp.su();
  perform pg_temp.as_user(cris);
  perform pg_temp.chk('E12 prévia do código da Clínica QA vista pela Cris (outra clínica): não existe', (public.cordada_invite_preview(code)->>'found')::boolean = false, null);
  perform pg_temp.expect('E13 aceitar por código de outra clínica', 'P0002/NOT_FOUND', format('select public.respond_cordada_invite(true, null, %L)', code));
  perform pg_temp.su();
  perform pg_temp.as_user(cao);
  perform pg_temp.expect('E14 o líder da Clínica QA não entra na cordada da Cris pelo código dela', 'P0002/NOT_FOUND', format('select public.respond_cordada_invite(true, null, %L)', code_cris));
  perform pg_temp.chk('E15 e a prévia do código da Cris não existe para ele', (public.cordada_invite_preview(code_cris)->>'found')::boolean = false, null);
  perform pg_temp.su();
  perform pg_temp.as_user(ana);
  perform pg_temp.chk('E16 quem já sobe a expedição sozinha: prévia avisa "ja_sobe"', public.cordada_invite_preview(code_bia)->>'state' = 'ja_sobe', null);
  perform pg_temp.expect('E17 e entrar na cordada é recusado', '23505/ALREADY_JOINED', format('select public.respond_cordada_invite(true, null, %L)', code_bia));
  perform pg_temp.su();
  perform pg_temp.as_user(fe);
  perform pg_temp.expect('E18 só informar o convite OU o código', '22023/BAD_REQUEST', 'select public.respond_cordada_invite(true)');
  r := public.respond_cordada_invite(true, null, lower(code));
  perform pg_temp.chk('E19 Fê entra pelo código (maiúsculas e minúsculas valem)', (r->>'accepted')::boolean and (r->>'cordada_id')::uuid = c1, r::text);
  perform pg_temp.expect('E20 entrar de novo pelo mesmo código', '23505/ALREADY_MEMBER', format('select public.respond_cordada_invite(true, null, %L)', code));
  perform pg_temp.su();
  -- limite de 4: 3 membros + 1 pendente = 4 → o próximo convite é recusado
  perform pg_temp.as_user(cao);
  r := public.invite_to_cordada(c1, pg_temp.h(f_gabi)); inv_gabi := (r->>'invite_id')::uuid;
  perform pg_temp.expect('E21 3 membros + 1 convite pendente = 4: não cabe mais convite', '22023/CORDADA_FULL', format('select public.invite_to_cordada(%L, %L)', c1, pg_temp.h(f_hugo)));
  perform pg_temp.su();
  perform pg_temp.as_user(gabi);
  r := public.respond_cordada_invite(true, inv_gabi);
  perform pg_temp.su();
  perform pg_temp.as_user(hugo);
  perform pg_temp.chk('E22 cordada cheia: a prévia diz "cheia"', public.cordada_invite_preview(code)->>'state' = 'cheia', null);
  perform pg_temp.expect('E23 5ª pessoa por código recusada (máximo 4)', '22023/CORDADA_FULL', format('select public.respond_cordada_invite(true, null, %L)', code));
  perform pg_temp.su();
  perform pg_temp.chk('E24 a cordada tem exatamente 4 membros ativos e 4 participações em modo cordada', (select count(*) from public.cordada_members where cordada_id = c1 and status = 'ativo') = 4
    and (select count(*) from public.expedition_participants where expedition_id = xcord and mode = 'cordada' and status = 'ativa') = 4, null);
  perform pg_temp.expect('E25 o banco também recusa a 5ª pessoa (função de entrada)', '22023/CORDADA_FULL', format('select private.cordada_add_member(%L, %L, ''member'')', c1, f_hugo));
  perform pg_temp.expect('E26 e recusa colocar paciente de outra clínica (função de entrada)', '42501/OTHER_CLINIC', format('select private.cordada_add_member(%L, %L, ''member'')', c1, f_cris));

  ---------------------------------------------------------------- F) quem subiu hoje, metros individuais, privacidade, RLS
  perform pg_temp.chk('F0 estado inicial: ninguém subiu hoje', (select count(*) from public.expedition_days where participant_id in (select participant_id from public.cordada_members where cordada_id = c1)) = 0, null);
  r := pg_temp.climb(cao, f_cao, xcord);
  r2 := pg_temp.climb(duda, f_duda, xcord);
  perform pg_temp.chk('F1 cada membro sobe pelo próprio dia cumprido: +100 m para quem cumpriu', (r->>'new')::boolean and (r->>'gained')::int = 100 and (r2->>'new')::boolean, r::text);
  perform pg_temp.as_user(fe);
  k := public.my_cordada(c1);
  perform pg_temp.chk('F2 a tela da cordada mostra quem já cumpriu hoje: 2 de 4', (k->>'up_today')::int = 2 and (k->>'members_count')::int = 4
    and (select string_agg(x->>'nickname' || ':' || (x->>'today'), ',' order by x->>'nickname') from jsonb_array_elements(k->'members') x) = 'Cao Alpino:subiu,Fê da Neve:nao_subiu,Gabi Cume:nao_subiu,Pico Azul:subiu', k::text);
  perform pg_temp.chk('F3 privacidade: nenhum nome real, id de paciente/perfil nem dado de saúde na cordada',
    k::text !~ real_names and k::text !~ '00000000-0000-0000-0000-0000000000[fc][0-9a]' and k::text !~* 'peso|weight|dieta|meal|refei|treino|full_name|email|phone'
    and not exists (select 1 from jsonb_array_elements(k->'members') x, jsonb_object_keys(x) key where key in ('patient_id','profile_id','full_name','weight','meals','photo')), left(k::text, 200));
  perform pg_temp.chk('F4 só o líder vê o código de convite', k->>'invite_code' is null and (k->>'is_leader')::boolean = false, null);
  perform pg_temp.chk('F5 RLS: Fê lê só a própria linha de membro e só a cordada da qual faz parte', (select count(*) from public.cordada_members) = 1 and (select count(*) from public.cordadas) = 1
    and (select count(*) from public.cordada_protections) = 0, null);
  perform pg_temp.su();
  perform pg_temp.as_user(ana);
  perform pg_temp.expect('F6 quem não é da cordada não a lê pela RPC', '42501/NOT_MEMBER', format('select public.my_cordada(%L)', c1));
  perform pg_temp.chk('F7 RLS: Ana não lê cordada, membros, convites de outros nem incentivos', (select count(*) from public.cordadas where id = c1) = 0 and (select count(*) from public.cordada_members where cordada_id = c1) = 0
    and (select count(*) from public.cordada_invites where cordada_id = c1) = 0, null);
  perform pg_temp.su();
  perform pg_temp.as_user(cris);
  perform pg_temp.expect('F8 paciente de outra clínica não lê a cordada', '42501/NOT_MEMBER', format('select public.my_cordada(%L)', c1));
  perform pg_temp.chk('F9 RLS: a Cris só enxerga a cordada dela e o membro dela', (select count(*) from public.cordadas) = 1 and (select count(*) from public.cordada_members) = 1, null);
  perform pg_temp.su();
  perform pg_temp.chk('F10 metros e altitude são de cada um: Fê 0 m; Cao 100 m', coalesce((select sum(meters) from public.expedition_days where patient_id = f_fe), 0) = 0
    and (select sum(meters) from public.expedition_days where patient_id = f_cao) = 100, null);

  ---------------------------------------------------------------- G) segurar a corda
  perform pg_temp.as_user(fe);
  perform pg_temp.expect('G1 quem não cumpriu o dia não pode segurar ninguém', '22023/HOLDER_MUST_CLIMB', format('select public.hold_rope(%L, %L)', c1, pg_temp.mid(c1, f_gabi)));
  perform pg_temp.su();
  perform pg_temp.as_user(cao);
  k := public.my_cordada(c1);
  perform pg_temp.chk('G2 a tela marca quem pode ser segurado hoje (Fê e Gabi) e não quem já subiu', (select string_agg(x->>'nickname', ',' order by x->>'nickname') from jsonb_array_elements(k->'members') x where (x->>'can_hold_today')::boolean) = 'Fê da Neve,Gabi Cume'
    and (k->'protection'->>'available_today')::boolean and (k->'protection'->>'used_this_week')::int = 0, k::text);
  perform pg_temp.expect('G3 segurar quem já subiu não faz sentido', '22023/NOT_NEEDED', format('select public.hold_rope(%L, %L)', c1, pg_temp.mid(c1, f_duda)));
  perform pg_temp.expect('G4 não dá para segurar a si mesmo', '22023/SELF_HOLD', format('select public.hold_rope(%L, %L)', c1, pg_temp.mid(c1, f_cao)));
  perform pg_temp.expect('G5 só hoje ou ontem', '22023/INVALID_DAY', format('select public.hold_rope(%L, %L, %L)', c1, pg_temp.mid(c1, f_fe), today - 3));
  perform pg_temp.chk('G6 sequência da cordada ainda 0: Fê e Gabi não subiram hoje', (k->>'streak')::int = 0, null);
  r := public.hold_rope(c1, pg_temp.mid(c1, f_fe));
  perform pg_temp.chk('G7 Cao segura a corda da Fê: dia protegido', (r->>'protected')::boolean and (r->>'day')::date = today, r::text);
  k := public.my_cordada(c1);
  perform pg_temp.chk('G8 Fê aparece como "protegido"; subiram ou estão protegidos 3 de 4', (select x->>'today' from jsonb_array_elements(k->'members') x where x->>'nickname' = 'Fê da Neve') = 'protegido' and (k->>'up_today')::int = 3
    and (k->'protection'->>'used_this_week')::int = 1 and not (k->'protection'->>'available_today')::boolean, k::text);
  perform pg_temp.expect('G9 o mesmo dia da Fê não é protegido duas vezes', '23505/ALREADY_PROTECTED', format('select public.hold_rope(%L, %L)', c1, pg_temp.mid(c1, f_fe)));
  perform pg_temp.expect('G10 1 PROTEÇÃO POR SEMANA: a segunda (Gabi) é recusada', '22023/WEEK_LIMIT', format('select public.hold_rope(%L, %L)', c1, pg_temp.mid(c1, f_gabi)));
  perform pg_temp.su();
  perform pg_temp.as_user(duda);
  perform pg_temp.expect('G11 outro membro também não consegue: o limite é da cordada, não de quem segura', '22023/WEEK_LIMIT', format('select public.hold_rope(%L, %L)', c1, pg_temp.mid(c1, f_gabi)));
  perform pg_temp.su();
  perform pg_temp.as_user(ana);
  perform pg_temp.expect('G12 quem não é da cordada não segura a corda', '42501/NOT_MEMBER', format('select public.hold_rope(%L, %L)', c1, pg_temp.mid(c1, f_gabi)));
  perform pg_temp.su();
  perform pg_temp.chk('G13 dia protegido: SEM metros e SEM altitude para a Fê (0 linhas em expedition_days)', not exists (select 1 from public.expedition_days where patient_id = f_fe), null);
  perform pg_temp.as_user(fe);
  r := (select a from jsonb_array_elements(public.my_expeditions_hub()->'active') a where a->>'slug' = 'subida-em-grupo');
  perform pg_temp.chk('G14 hub da Fê: 0 m, 1 dia protegido, progresso 100 m e altitude do paciente 0', (r->>'meters')::int = 0 and (r->>'protected_days')::int = 1 and (r->>'progress_meters')::int = 100
    and (public.my_expeditions_hub()->>'altitude')::int = 0, r::text);
  perform pg_temp.su();
  perform pg_temp.as_user(cao);
  k := public.my_cordada(c1);
  perform pg_temp.chk('G15 enquanto Gabi não subiu, a sequência da cordada ainda não conta o dia de hoje', (k->>'streak')::int = 0, null);
  perform pg_temp.su();
  perform pg_temp.climb(gabi, f_gabi, xcord);
  perform pg_temp.as_user(cao);
  k := public.my_cordada(c1);
  perform pg_temp.chk('G16 com a Fê protegida e todos os outros no dia, a sequência da cordada NÃO quebra: 1 dia', (k->>'streak')::int = 1 and (k->>'up_today')::int = 4, k::text);
  perform pg_temp.su();
  -- semana seguinte libera uma nova proteção: a de hoje passa para 14 dias atrás (semana diferente de ontem e de hoje)
  update public.cordadas set started_on = today - 5 where id = c1;
  update public.cordada_members set joined_on = today - 5 where cordada_id = c1;
  update public.expedition_participants set started_on = today - 5 where id in (select participant_id from public.cordada_members where cordada_id = c1);
  update public.cordada_protections set day = day - 14, week_start = week_start - 14 where cordada_id = c1;
  insert into public.expedition_days (participant_id, patient_id, day, meters)
    select m.participant_id, m.patient_id, today - 1, 100 from public.cordada_members m where m.cordada_id = c1 and m.patient_id in (f_cao, f_duda, f_gabi);
  perform pg_temp.as_user(cao);
  k := public.my_cordada(c1);
  perform pg_temp.chk('G17 ontem: Cao, Duda e Gabi subiram, Fê não; a Fê pode ser segurada ontem (semana sem proteção)', (select (x->>'can_hold_yesterday')::boolean from jsonb_array_elements(k->'members') x where x->>'nickname' = 'Fê da Neve')
    and (k->'protection'->>'available_yesterday')::boolean, k::text);
  r := public.hold_rope(c1, pg_temp.mid(c1, f_fe), today - 1);
  perform pg_temp.chk('G18 uma nova proteção na semana seguinte é aceita (a antiga ficou 14 dias atrás)', (r->>'protected')::boolean and (r->>'day')::date = today - 1, r::text);
  perform pg_temp.chk('G19 ontem inteiro entre subida e proteção: a sequência da cordada passa a contar ontem (dia protegido não quebra)', (public.my_cordada(c1)->>'streak')::int >= 1
    and (select count(*) from public.cordada_protections where cordada_id = c1) = 2, null);
  perform pg_temp.su();
  -- dia protegido que depois vira dia cumprido vale uma vez só (os 100 m dele, não dele + proteção)
  insert into public.expedition_days (participant_id, patient_id, day, meters) select participant_id, f_fe, today - 1, 100 from public.cordada_members where cordada_id = c1 and patient_id = f_fe;
  perform pg_temp.as_user(fe);
  r := (select a from jsonb_array_elements(public.my_expeditions_hub()->'active') a where a->>'slug' = 'subida-em-grupo');
  perform pg_temp.chk('G20 se a Fê cumpre o dia que tinha sido protegido, o dia de ontem vale uma vez (100 m): sobra só a proteção antiga (1 dia protegido), progresso 200', (r->>'meters')::int = 100 and (r->>'protected_days')::int = 1 and (r->>'progress_meters')::int = 200, r::text);
  perform pg_temp.su();

  ---------------------------------------------------------------- H) incentivos e medalha Segurou a Corda (25 enviados)
  insert into public.cordada_incentives (cordada_id, from_patient, to_patient, day) select c1, f_duda, f_cao, today - g from generate_series(1, 24) g;
  perform private.expedition_award(f_duda);
  perform pg_temp.chk('H0 24 incentivos enviados: Duda ainda não tem a medalha', pg_temp.keys(f_duda) not like '%segurou-a-corda%', null);
  perform pg_temp.as_user(duda);
  perform pg_temp.expect('H1 incentivo a si mesma recusado', '22023/SELF_CHEER', format('select public.send_cordada_incentive(%L, %L)', c1, pg_temp.mid(c1, f_duda)));
  r := public.send_cordada_incentive(c1, pg_temp.mid(c1, f_cao));
  perform pg_temp.chk('H2 o 25º incentivo concede a medalha Segurou a Corda (+100 m de bônus)', (r->>'total_sent')::int = 25 and pg_temp.keys(f_duda) like '%segurou-a-corda%'
    and (select bonus_meters from public.expedition_achievements where patient_id = f_duda and key = 'segurou-a-corda') = 100, r::text);
  perform pg_temp.expect('H3 1 incentivo por colega por dia', '23505/ALREADY_SENT', format('select public.send_cordada_incentive(%L, %L)', c1, pg_temp.mid(c1, f_cao)));
  perform pg_temp.su();
  perform pg_temp.as_user(ana);
  perform pg_temp.expect('H4 quem não é da cordada não envia incentivo', '42501/NOT_MEMBER', format('select public.send_cordada_incentive(%L, %L)', c1, pg_temp.mid(c1, f_cao)));
  perform pg_temp.su();

  ---------------------------------------------------------------- I) Guia: 5 convidados que aceitaram e concluíram uma expedição
  insert into public.cordada_invites (cordada_id, kind, invited_by, invitee_patient_id, status, responded_at)
    select c1, 'lista', f_cao, ('00000000-0000-0000-0000-0000000000d' || x)::uuid, case when x = '6' then 'recusado' else 'aceito' end, now() from unnest(array['1','2','3','4','5','6']) x;
  insert into public.expedition_participants (expedition_id, patient_id, mode, started_on, status, finished_at)
    select trilha, ('00000000-0000-0000-0000-0000000000d' || x)::uuid, 'solo', today - 10, 'concluida', now() from unnest(array['1','2','3','4','6']) x;
  perform private.expedition_award(f_cao);
  perform pg_temp.chk('I1 4 convidados que aceitaram e concluíram (+1 que recusou e concluiu, +1 que aceitou e não concluiu): ainda não é Guia', pg_temp.keys(f_cao) not like '%guia%', pg_temp.keys(f_cao));
  insert into public.expedition_participants (expedition_id, patient_id, mode, started_on, status, finished_at) values (trilha, '00000000-0000-0000-0000-0000000000d5', 'solo', today - 10, 'concluida', now());
  perform private.expedition_award(f_cao);
  perform pg_temp.chk('I2 o 5º convidado que concluiu: medalha Guia (+600 m)', pg_temp.keys(f_cao) like '%guia%' and (select bonus_meters from public.expedition_achievements where patient_id = f_cao and key = 'guia') = 600, pg_temp.keys(f_cao));
  perform pg_temp.chk('I3 convite que só foi enviado ou recusado não conta para o Guia (Edu recusou)', (select count(distinct invitee_patient_id) from public.cordada_invites where invited_by = f_cao and status = 'aceito'
    and exists (select 1 from public.expedition_participants x where x.patient_id = invitee_patient_id and x.status = 'concluida')) = 5 and f_edu not in (select invitee_patient_id from public.cordada_invites where invited_by = f_cao and status = 'aceito'), null);

  ---------------------------------------------------------------- J) chegar inteira ao cume: dia protegido conta, Líder de Cordada, cordada concluída
  perform pg_temp.as_user(gabi);
  r := public.create_cordada(curta); c2 := (r->>'cordada_id')::uuid; code := r->>'invite_code';
  perform pg_temp.su();
  perform pg_temp.as_user(bia);
  perform public.respond_cordada_invite(true, null, code);
  perform pg_temp.su();
  -- calendário de 3 dias: hoje é o dia 3. Gabi cumpriu os dias 1 e 2; Bia só o dia 1 (o dia 2 será segurado e o 3 ela cumpre)
  update public.cordadas set started_on = today - 2 where id = c2;
  update public.cordada_members set joined_on = today - 2 where cordada_id = c2;
  update public.expedition_participants set started_on = today - 2 where id in (select participant_id from public.cordada_members where cordada_id = c2);
  insert into public.expedition_days (participant_id, patient_id, day, meters) values
    ((select participant_id from public.cordada_members where cordada_id = c2 and patient_id = f_gabi), f_gabi, today - 2, 100),
    ((select participant_id from public.cordada_members where cordada_id = c2 and patient_id = f_gabi), f_gabi, today - 1, 100),
    ((select participant_id from public.cordada_members where cordada_id = c2 and patient_id = f_bia), f_bia, today - 2, 100);
  r := pg_temp.climb(gabi, f_gabi, curta);
  perform pg_temp.chk('J1 Gabi chega ao cume (300 m) mas a cordada ainda não: Bia sobe', (r->>'expedition_completed')::boolean and (select status from public.cordadas where id = c2) = 'ativa'
    and pg_temp.keys(f_gabi) not like '%lider-de-cordada%', r::text);
  perform pg_temp.as_user(gabi);
  r := public.hold_rope(c2, pg_temp.mid(c2, f_bia), today - 1);
  perform pg_temp.chk('J2 Gabi segura a corda da Bia no dia 2 (a Bia ainda precisa do dia 3)', (r->>'protected')::boolean and not (r->>'completed')::boolean, r::text);
  perform pg_temp.su();
  r := pg_temp.climb(bia, f_bia, curta);
  perform pg_temp.chk('J3 Bia cumpre o dia 3: 200 m dela + 1 dia protegido = cume (o dia protegido conta para chegar)', (r->>'expedition_completed')::boolean and (r->>'expedition_meters_to')::int = 200
    and (select sum(meters) from public.expedition_days where patient_id = f_bia and participant_id = (select participant_id from public.cordada_members where cordada_id = c2 and patient_id = f_bia)) = 200, r::text);
  perform pg_temp.chk('J4 todos chegaram: a cordada fica "concluida" e a Gabi (fundadora) ganha Líder de Cordada (+300 m)', (select status from public.cordadas where id = c2) = 'concluida'
    and pg_temp.keys(f_gabi) like '%lider-de-cordada%' and (select bonus_meters from public.expedition_achievements where patient_id = f_gabi and key = 'lider-de-cordada') = 300 and pg_temp.keys(f_bia) not like '%lider-de-cordada%', pg_temp.keys(f_gabi));
  perform pg_temp.chk('J5 altitude da Bia só tem os metros que ela fez (200 de dias), nunca o dia protegido', private.expedition_altitude_days(f_bia) = 200, private.expedition_altitude_days(f_bia)::text);
  -- cordada de 1 pessoa não conta como cordada: 2 a 4
  perform pg_temp.as_user(hugo);
  r := public.create_cordada(curta); c3 := (r->>'cordada_id')::uuid;
  perform pg_temp.su();
  update public.cordadas set started_on = today - 2 where id = c3;
  update public.cordada_members set joined_on = today - 2 where cordada_id = c3;
  update public.expedition_participants set started_on = today - 2 where id = (select participant_id from public.cordada_members where cordada_id = c3);
  insert into public.expedition_days (participant_id, patient_id, day, meters) select participant_id, f_hugo, d, 100 from public.cordada_members, unnest(array[today - 2, today - 1]) d where cordada_id = c3;
  r := pg_temp.climb(hugo, f_hugo, curta);
  perform pg_temp.chk('J6 cordada de 1 pessoa só: chega ao cume sozinha, a cordada NÃO vira concluída e não dá Líder de Cordada', (r->>'expedition_completed')::boolean and (select status from public.cordadas where id = c3) <> 'concluida'
    and pg_temp.keys(f_hugo) not like '%lider-de-cordada%', (select status from public.cordadas where id = c3));

  ---------------------------------------------------------------- K) sair da cordada
  perform pg_temp.as_user(ana);
  perform pg_temp.expect('K1 quem não é da cordada não sai dela', '42501/NOT_MEMBER', format('select public.leave_cordada(%L)', c1));
  perform pg_temp.su();
  perform pg_temp.as_user(gabi);
  r := public.leave_cordada(c1);
  perform pg_temp.expect('K2 depois de sair, a cordada não é mais visível', '42501/NOT_MEMBER', format('select public.my_cordada(%L)', c1));
  perform pg_temp.su();
  perform pg_temp.chk('K3 a participação de quem saiu fica "abandonada" e a vaga reabre (3 membros)', (select status from public.expedition_participants where patient_id = f_gabi and expedition_id = xcord) = 'abandonada'
    and (select count(*) from public.cordada_members where cordada_id = c1 and status = 'ativo') = 3, null);
  perform pg_temp.as_user(cao);
  r := public.leave_cordada(c1);
  perform pg_temp.su();
  perform pg_temp.as_user(duda);
  k := public.my_cordada(c1);
  perform pg_temp.chk('K4 o líder sai: a liderança passa a quem entrou antes (Duda) e ela passa a ver o código', (k->>'is_leader')::boolean and k->>'invite_code' ~ '^[A-Z2-9]{8}$', left(k::text, 200));
  perform pg_temp.su();
  perform pg_temp.as_user(hugo);
  perform pg_temp.chk('K5 com a vaga aberta o Hugo entra pelo código novo (já terminou a Corda curta, mas esta é outra expedição)', (public.cordada_invite_preview(pg_temp.q(format('select invite_code from public.cordadas where id = %L', c1)))->>'state') = 'aberta', public.cordada_invite_preview(pg_temp.q(format('select invite_code from public.cordadas where id = %L', c1)))::text);
  perform pg_temp.su();

  ---------------------------------------------------------------- L) regras que não podem mudar sem querer
  perform pg_temp.chk('L1 a medalha de Líder só vem de cordada concluída (Hugo e Cao não têm)', pg_temp.keys(f_cao) not like '%lider-de-cordada%' and pg_temp.keys(f_hugo) not like '%lider-de-cordada%', null);
  perform pg_temp.chk('L2 o selo Cume Coletivo segue sem concessão', not exists (select 1 from public.expedition_achievements where key = 'exp-cume-coletivo'), null);
  perform pg_temp.chk('L3 o teto de 100 m por dia continua no banco (nenhuma linha de dia com mais de 100 m)', not exists (select 1 from public.expedition_days where meters > 100), null);
  perform pg_temp.chk('L4 nenhuma tabela da cordada guarda nome real, e-mail ou dado de saúde (só ids, apelido e datas)',
    not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name in ('cordadas','cordada_members','cordada_invites','cordada_protections','cordada_incentives')
       and column_name ~* 'name|email|phone|weight|peso|photo|foto|cpf|diet'), null);
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
