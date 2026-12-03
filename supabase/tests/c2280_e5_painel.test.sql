-- Prova SQL da Entrega 5 (Quadro #2280): painel do profissional — ligar Expedições na clínica, criar/editar/arquivar a expedição da clínica,
-- acompanhamento agregado, meta coletiva do Cume Coletivo (selo) e capa no Storage. Postgres LOCAL descartável. Uso: scripts/c2280-e5-sql-proof.sh
-- Fixture: Clínica QA (ligada, Ana c1/f1, Bia c2/f2, Cao c5/f5, Duda c6/f6, Edu c7/f7, Hugo ca/fa), Clínica B (Zé, sem Expedições), Clínica C (Cris c4/f4, Dani d7/fb; NÃO ligada no início).
-- Equipe: d1 admin QA, d2 clínico QA, d3 Recepção, d4 Financeiro, d5 Gestor, d6 clínico da C, d8 admin da C (Cadu).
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

create function pg_temp.cov(p_clinic uuid, p_url text) returns boolean language sql security definer as $$ select private.expedition_cover_ok(p_clinic, p_url) $$;
grant execute on function pg_temp.cov(uuid, text) to public;
create function pg_temp.cat(p jsonb, p_title text) returns jsonb language sql as $$
  select x from jsonb_array_elements(p->'catalog') x where x->>'title' = p_title limit 1 $$;
create function pg_temp.has_cat(p jsonb, p_id uuid) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(p->'catalog') x where x->>'id' = p_id::text) $$;
create function pg_temp.item(p jsonb, p_id uuid) returns jsonb language sql as $$
  select x from jsonb_array_elements(p->'items') x where x->>'expedition_id' = p_id::text limit 1 $$;
create function pg_temp.own(p jsonb, p_id uuid) returns jsonb language sql as $$
  select x from jsonb_array_elements(p->'clinic') x where x->>'id' = p_id::text limit 1 $$;
create function pg_temp.selos(p_pat uuid) returns int language sql security definer as $$
  select count(*)::int from public.expedition_achievements where patient_id = p_pat and key = 'exp-cume-coletivo' $$;
grant execute on function pg_temp.cat(jsonb, text), pg_temp.has_cat(jsonb, uuid), pg_temp.item(jsonb, uuid), pg_temp.own(jsonb, uuid), pg_temp.selos(uuid) to public;

do $t$
declare
  qa uuid := '0772a4aa-bf03-482b-8512-ea6557f06a04'; cc uuid := '00000000-0000-0000-0000-00000000cc01'; cb uuid := '00000000-0000-0000-0000-00000000cb01';
  ana uuid := '00000000-0000-0000-0000-0000000000c1'; bia uuid := '00000000-0000-0000-0000-0000000000c2'; ze uuid := '00000000-0000-0000-0000-0000000000c3'; cris uuid := '00000000-0000-0000-0000-0000000000c4';
  cao uuid := '00000000-0000-0000-0000-0000000000c5'; duda uuid := '00000000-0000-0000-0000-0000000000c6'; edu uuid := '00000000-0000-0000-0000-0000000000c7'; hugo uuid := '00000000-0000-0000-0000-0000000000ca';
  adm uuid := '00000000-0000-0000-0000-0000000000d1'; pro uuid := '00000000-0000-0000-0000-0000000000d2'; rec uuid := '00000000-0000-0000-0000-0000000000d3'; fin uuid := '00000000-0000-0000-0000-0000000000d4';
  ges uuid := '00000000-0000-0000-0000-0000000000d5'; proc uuid := '00000000-0000-0000-0000-0000000000d6'; dani uuid := '00000000-0000-0000-0000-0000000000d7'; cadu uuid := '00000000-0000-0000-0000-0000000000d8';
  f_ana uuid := '00000000-0000-0000-0000-0000000000f1'; f_bia uuid := '00000000-0000-0000-0000-0000000000f2'; f_cris uuid := '00000000-0000-0000-0000-0000000000f4'; f_cao uuid := '00000000-0000-0000-0000-0000000000f5';
  f_duda uuid := '00000000-0000-0000-0000-0000000000f6'; f_edu uuid := '00000000-0000-0000-0000-0000000000f7'; f_hugo uuid := '00000000-0000-0000-0000-0000000000fa';
  v_t date := private.brt_date(now()); xa uuid; xc uuid; xu uuid; xcord uuid; xcume uuid; np uuid; r jsonb; r2 jsonb; k text; n0 int; part_bia uuid;
  long_title text := repeat('a', 61); long_desc text := repeat('d', 501);
begin
  -- plano da Cris (para subir na C)
  np := gen_random_uuid();
  insert into public.nutrition_plans (id, patient_id) values (np, f_cris);
  insert into public.meals (nutrition_plan_id, time, name, order_index) values (np, '08:00', 'Café', 1), (np, '12:00', 'Almoço', 2);
  select id into xcume from public.expeditions where slug = 'cume-coletivo' and clinic_id is null;

  ---------------------------------------------------------------- A) estrutura e grants
  perform pg_temp.chk('A1 as 8 RPCs do painel: SECURITY DEFINER com search_path fixo; anon SEM execução; authenticated com',
    (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public'
       and p.proname in ('set_clinic_expeditions','create_clinic_expedition','update_clinic_expedition','archive_clinic_expedition','clinic_expeditions_overview','clinic_expedition_stats','clinic_collective_goal','my_collective_goal')
       and p.prosecdef and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')
       and not has_function_privilege('anon', p.oid, 'execute') and has_function_privilege('authenticated', p.oid, 'execute')) = 8, null);
  perform pg_temp.chk('A2 funções privadas do painel sem execução para authenticated e anon (só expedition_staff para as policies)',
    not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'private'
       and (p.proname like 'expedition\_clinic\_%' or p.proname in ('expedition_cover_ok','expedition_slug','expedition_log','clinic_expedition_check','collective_progress','collective_on_day','expedition_title_max','expedition_description_max'))
       and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')))
    and not has_function_privilege('anon', 'private.expedition_staff(uuid)', 'execute'), null);
  perform pg_temp.chk('A3 a expedição não tem escrita direta (authenticated sem insert/update/delete) e não existe RPC de apagar',
    not has_table_privilege('authenticated', 'public.expeditions', 'insert') and not has_table_privilege('authenticated', 'public.expeditions', 'update')
    and not has_table_privilege('authenticated', 'public.expeditions', 'delete') and not has_table_privilege('authenticated', 'public.clinic_expedition_settings', 'update')
    and not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname ~ '(delete|remove|drop).*expedition'), null);
  perform pg_temp.chk('A4 o registro do painel tem RLS e ninguém escreve direto', (select relrowsecurity from pg_class where relname = 'expedition_admin_log')
    and not has_table_privilege('authenticated', 'public.expedition_admin_log', 'insert') and not has_table_privilege('anon', 'public.expedition_admin_log', 'select'), null);
  perform pg_temp.chk('A5 constantes: duração da clínica 21 a 30 dias, 100 m por dia, título 60 e descrição 500',
    private.expedition_clinic_min_days() = 21 and private.expedition_clinic_max_days() = 30 and private.expedition_day_meters() = 100
    and private.expedition_title_max() = 60 and private.expedition_description_max() = 500, null);
  perform pg_temp.chk('A6 bucket expedition-covers: público, 2 MB, só jpeg/png/webp',
    exists (select 1 from storage.buckets where id = 'expedition-covers' and public and file_size_limit = 2097152 and allowed_mime_types = array['image/jpeg','image/png','image/webp']), null);

  ---------------------------------------------------------------- B) ligar e desligar (só admin da própria clínica)
  perform pg_temp.as_user(cris);
  perform pg_temp.chk('B1 clínica C ainda desligada: o hub da Cris diz enabled=false', (public.my_expeditions_hub()->>'enabled')::boolean = false, null);
  perform pg_temp.su();
  perform pg_temp.as_user(pro); perform pg_temp.expect('B2a clínico QA', '42501/NOT_ADMIN', format('select public.set_clinic_expeditions(%L, false)', qa)); perform pg_temp.su();
  perform pg_temp.as_user(ges); perform pg_temp.expect('B2b gestor não liga (só admin)', '42501/NOT_ADMIN', format('select public.set_clinic_expeditions(%L, false)', qa)); perform pg_temp.su();
  perform pg_temp.as_user(rec); perform pg_temp.expect('B2c Recepção não liga', '42501/NOT_ADMIN', format('select public.set_clinic_expeditions(%L, true)', qa)); perform pg_temp.su();
  perform pg_temp.as_user(adm); perform pg_temp.expect('B3 admin da QA não liga a clínica C', '42501/NOT_ADMIN', format('select public.set_clinic_expeditions(%L, true)', cc));
  perform pg_temp.expect('B3a nem a clínica B', '42501/NOT_ADMIN', format('select public.set_clinic_expeditions(%L, true)', cb));
  perform pg_temp.expect('B3b enabled nulo recusado', '22023/ENABLED_REQUIRED', format('select public.set_clinic_expeditions(%L, null)', qa)); perform pg_temp.su();
  delete from public.communities where clinic_id = cc;     -- fixture: ligar tem que (re)criar a comunidade da clínica
  update public.clinic_expedition_settings set enabled_at = now() - interval '5 days' where clinic_id = qa;   -- fixture: a data original de ligar tem que sobreviver a desligar/religar
  perform pg_temp.as_user(cadu); perform pg_temp.expect('B3c admin da C não mexe na QA', '42501/NOT_ADMIN', format('select public.set_clinic_expeditions(%L, false)', qa));
  r := public.set_clinic_expeditions(cc, true); perform pg_temp.su();
  perform pg_temp.chk('B4 o admin da C liga a C (primeira vez, sem linha antes) e o servidor devolve enabled + data', (r->>'enabled')::boolean and r->>'enabled_at' is not null, r::text);
  perform pg_temp.as_user(cris); perform pg_temp.chk('B5 a Cris passa a ver Expedições (hub enabled=true)', (public.my_expeditions_hub()->>'enabled')::boolean, null); perform pg_temp.su();
  perform pg_temp.chk('B6 a comunidade da C existe (criada ao ligar)', exists (select 1 from public.communities where clinic_id = cc and kind = 'clinic'), null);
  perform pg_temp.as_user(adm); r := public.set_clinic_expeditions(qa, false); perform pg_temp.su();
  perform pg_temp.chk('B7 admin da QA desliga a QA', not (r->>'enabled')::boolean, r::text);
  perform pg_temp.as_user(ana); perform pg_temp.chk('B8 com a QA desligada o hub da Ana diz enabled=false', (public.my_expeditions_hub()->>'enabled')::boolean = false, null);
  perform pg_temp.expect('B9 e entrar numa expedição é recusado', '42501/EXPEDITIONS_OFF', format('select public.join_expedition(%L, ''solo'')', xcume)); perform pg_temp.su();
  perform pg_temp.as_user(adm); r := public.set_clinic_expeditions(qa, true); perform pg_temp.su();
  perform pg_temp.chk('B10 religa a QA; a data de ligar original (5 dias atrás) é mantida', (r->>'enabled')::boolean and (r->>'enabled_at')::timestamptz < now() - interval '4 days', r::text);
  perform pg_temp.chk('B11 o registro guarda ligou/desligou com quem fez',
    (select count(*) from public.expedition_admin_log where clinic_id = qa and action = 'desligou' and by_profile = adm) = 1
    and (select count(*) from public.expedition_admin_log where clinic_id = qa and action = 'ligou' and by_profile = adm) = 1 and exists (select 1 from public.expedition_admin_log where clinic_id = cc and action = 'ligou' and by_profile = cadu), null);

  ---------------------------------------------------------------- C) quem pode (Recepção, Financeiro e Estoque recusados; isolamento entre clínicas)
  perform pg_temp.as_user(rec);
  perform pg_temp.expect('C1 Recepção: lista recusada', '42501/NOT_STAFF', format('select public.clinic_expeditions_overview(%L)', qa));
  perform pg_temp.expect('C2 Recepção: acompanhamento recusado', '42501/NOT_STAFF', format('select public.clinic_expedition_stats(%L)', qa));
  perform pg_temp.expect('C3 Recepção: criar recusado', '42501/NOT_STAFF', format('select public.create_clinic_expedition(%L, ''Tentativa'', null, null, %L, %L, ''solo'')', qa, v_t, v_t + 20));
  perform pg_temp.expect('C3a Recepção: meta coletiva recusada', '42501/NOT_STAFF', format('select public.clinic_collective_goal(%L)', qa));
  perform pg_temp.su();
  perform pg_temp.as_user(fin);
  perform pg_temp.expect('C4 Financeiro: lista recusada', '42501/NOT_STAFF', format('select public.clinic_expeditions_overview(%L)', qa));
  perform pg_temp.expect('C5 Financeiro: criar recusado', '42501/NOT_STAFF', format('select public.create_clinic_expedition(%L, ''Tentativa'', null, null, %L, %L, ''solo'')', qa, v_t, v_t + 20));
  perform pg_temp.expect('C5a Financeiro: acompanhamento recusado', '42501/NOT_STAFF', format('select public.clinic_expedition_stats(%L)', qa));
  perform pg_temp.su();
  perform pg_temp.as_user(proc);
  perform pg_temp.expect('C6 clínico da clínica C não lê a lista da QA', '42501/NOT_STAFF', format('select public.clinic_expeditions_overview(%L)', qa));
  perform pg_temp.expect('C7 nem cria na QA', '42501/NOT_STAFF', format('select public.create_clinic_expedition(%L, ''Invasão'', null, null, %L, %L, ''solo'')', qa, v_t, v_t + 20));
  perform pg_temp.expect('C7a nem vê o acompanhamento da QA', '42501/NOT_STAFF', format('select public.clinic_expedition_stats(%L)', qa));
  perform pg_temp.su();
  perform pg_temp.as_user(cris);
  perform pg_temp.expect('C8 paciente não usa o painel', '42501/NOT_STAFF', format('select public.clinic_expeditions_overview(%L)', cc));
  perform pg_temp.expect('C8a nem liga', '42501/NOT_ADMIN', format('select public.set_clinic_expeditions(%L, false)', cc));
  perform pg_temp.su();
  perform pg_temp.as_user(pro); r := public.clinic_expeditions_overview(qa); perform pg_temp.su();
  perform pg_temp.chk('C9 clínico lê a lista; não é admin (is_admin=false); catálogo de 17', (r->>'enabled')::boolean and not (r->>'is_admin')::boolean and jsonb_array_length(r->'catalog') = 17, left(r::text, 120));
  perform pg_temp.as_user(ges); r := public.clinic_expeditions_overview(qa); perform pg_temp.su();
  perform pg_temp.chk('C10 gestor também lê', jsonb_array_length(r->'catalog') = 17, null);

  ---------------------------------------------------------------- D) criar: regras do servidor
  perform pg_temp.as_user(pro);
  perform pg_temp.expect('D1 título curto', '22023/TITLE_INVALID', format('select public.create_clinic_expedition(%L, ''ab'', null, null, %L, %L, ''solo'')', qa, v_t, v_t + 20));
  perform pg_temp.expect('D2 título nulo', '22023/TITLE_INVALID', format('select public.create_clinic_expedition(%L, null, null, null, %L, %L, ''solo'')', qa, v_t, v_t + 20));
  perform pg_temp.expect('D3 título de 61 caracteres', '22023/TITLE_INVALID', format('select public.create_clinic_expedition(%L, %L, null, null, %L, %L, ''solo'')', qa, long_title, v_t, v_t + 20));
  perform pg_temp.expect('D4 descrição de 501 caracteres', '22023/DESCRIPTION_TOO_LONG', format('select public.create_clinic_expedition(%L, ''Título ok'', %L, null, %L, %L, ''solo'')', qa, long_desc, v_t, v_t + 20));
  perform pg_temp.expect('D5 capa javascript:', '22023/COVER_INVALID', format('select public.create_clinic_expedition(%L, ''Título ok'', null, ''javascript:alert(1)'', %L, %L, ''solo'')', qa, v_t, v_t + 20));
  perform pg_temp.expect('D6 capa http (sem https)', '22023/COVER_INVALID', format('select public.create_clinic_expedition(%L, ''Título ok'', null, ''http://x.com/a.png'', %L, %L, ''solo'')', qa, v_t, v_t + 20));
  perform pg_temp.expect('D7 capa data:', '22023/COVER_INVALID', format('select public.create_clinic_expedition(%L, ''Título ok'', null, ''data:image/png;base64,AAAA'', %L, %L, ''solo'')', qa, v_t, v_t + 20));
  perform pg_temp.expect('D8 capa do bucket de OUTRA clínica', '22023/COVER_INVALID', format('select public.create_clinic_expedition(%L, ''Título ok'', null, %L, %L, %L, ''solo'')', qa, 'https://x.supabase.co/storage/v1/object/public/expedition-covers/' || cc || '/capa.png', v_t, v_t + 20));
  perform pg_temp.expect('D9 modo inválido', '22023/MODE_INVALID', format('select public.create_clinic_expedition(%L, ''Título ok'', null, null, %L, %L, ''todos'')', qa, v_t, v_t + 20));
  perform pg_temp.expect('D10 sem datas', '22023/DATES_REQUIRED', format('select public.create_clinic_expedition(%L, ''Título ok'', null, null, null, null, ''solo'')', qa));
  perform pg_temp.expect('D11 fim antes do início', '22023/DATES_ORDER', format('select public.create_clinic_expedition(%L, ''Título ok'', null, null, %L, %L, ''solo'')', qa, v_t + 30, v_t));
  perform pg_temp.expect('D12 20 dias (menos que 21)', '22023/DURATION_INVALID', format('select public.create_clinic_expedition(%L, ''Título ok'', null, null, %L, %L, ''solo'')', qa, v_t, v_t + 19));
  perform pg_temp.expect('D13 31 dias (mais que 30)', '22023/DURATION_INVALID', format('select public.create_clinic_expedition(%L, ''Título ok'', null, null, %L, %L, ''solo'')', qa, v_t, v_t + 30));
  perform pg_temp.expect('D14 início no passado', '22023/START_IN_PAST', format('select public.create_clinic_expedition(%L, ''Título ok'', null, null, %L, %L, ''solo'')', qa, v_t - 1, v_t + 20));
  perform pg_temp.expect('D15 21 e 30 dias passam (limites)', null, format('select public.create_clinic_expedition(%L, ''Limite 21'', null, null, %L, %L, ''solo''), public.create_clinic_expedition(%L, ''Limite 30'', null, null, %L, %L, ''cordada'')', qa, v_t + 40, v_t + 60, qa, v_t + 40, v_t + 69));
  perform pg_temp.chk('D16 capa: arte do app, https e do próprio bucket passam; espaço e outra clínica não',
    pg_temp.cov(qa, '/expeditions/natal.webp') and pg_temp.cov(qa, 'https://x.com/a.png') and pg_temp.cov(qa, null)
    and pg_temp.cov(qa, 'https://x.supabase.co/storage/v1/object/public/expedition-covers/' || qa || '/c.webp')
    and not pg_temp.cov(qa, 'https://x.supabase.co/storage/v1/object/public/expedition-covers/' || cc || '/c.webp')
    and not pg_temp.cov(qa, 'https://x.com/a b.png') and not pg_temp.cov(qa, 'ftp://x.com/a.png') and not pg_temp.cov(qa, repeat('a', 501)), null);
  r := public.create_clinic_expedition(qa, '  Verão da Clínica QA ', 'Vinte e um dias juntos.', 'https://x.supabase.co/storage/v1/object/public/expedition-covers/' || qa || '/verao.webp', v_t, v_t + 20, 'ambos');
  xa := (r->>'id')::uuid; perform pg_temp.su();
  perform pg_temp.chk('D17 criada: 21 dias, meta 2.100 m (dias × 100, calculada pelo servidor)', (r->>'duration_days')::int = 21 and (r->>'goal_meters')::int = 2100, r::text);
  perform pg_temp.chk('D18 gravada como da clínica (kind clinica, ativa, antes do catálogo), título aparado, slug com sufixo',
    exists (select 1 from public.expeditions e where e.id = xa and e.clinic_id = qa and e.kind = 'clinica' and e.is_active and e.sort_order = 5 and e.title = 'Verão da Clínica QA'
            and e.slug ~ '^verao-da-clinica-qa-[0-9a-f]{6}$' and e.window_start = v_t and e.window_end = v_t + 20 and e.mode = 'ambos' and e.goal_meters = 2100 and e.duration_days = 21 and e.description = 'Vinte e um dias juntos.'), null);
  perform pg_temp.as_user(bia); r := public.my_expeditions_hub(); perform pg_temp.su();
  perform pg_temp.chk('D19 a expedição criada pela clínica A APARECE no hub da paciente A (capa, janela, modo, meta, marcada da clínica, aberta)',
    pg_temp.has_cat(r, xa) and (pg_temp.cat(r, 'Verão da Clínica QA')->>'from_clinic')::boolean and pg_temp.cat(r, 'Verão da Clínica QA')->>'cover_url' like '%/expedition-covers/%'
    and pg_temp.cat(r, 'Verão da Clínica QA')->>'mode' = 'ambos' and (pg_temp.cat(r, 'Verão da Clínica QA')->>'goal_meters')::int = 2100
    and pg_temp.cat(r, 'Verão da Clínica QA')->>'window_start' = v_t::text and pg_temp.cat(r, 'Verão da Clínica QA')->>'status' = 'aberta', left(coalesce(pg_temp.cat(r, 'Verão da Clínica QA')::text, 'null'), 200));
  perform pg_temp.as_user(cao); perform pg_temp.chk('D20 e no hub de outro paciente da mesma clínica', pg_temp.has_cat(public.my_expeditions_hub(), xa), null); perform pg_temp.su();
  perform pg_temp.as_user(cris); r := public.my_expeditions_hub();
  perform pg_temp.chk('D21 e NÃO aparece no hub da paciente da clínica C', not pg_temp.has_cat(r, xa), null);
  perform pg_temp.expect('D22 nem dá para entrar nela por id', '42501/OTHER_CLINIC', format('select public.join_expedition(%L, ''solo'')', xa)); perform pg_temp.su();
  perform pg_temp.as_user(cadu); r := public.create_clinic_expedition(cc, 'Trilha da Clínica C', null, '/expeditions/natal.webp', v_t + 5, v_t + 25, 'solo'); xc := (r->>'id')::uuid; perform pg_temp.su();
  perform pg_temp.as_user(cris); r := public.my_expeditions_hub();
  perform pg_temp.chk('D23 a expedição da C aparece para a Cris, ainda como «em breve» (começa em 5 dias)', pg_temp.has_cat(r, xc) and pg_temp.cat(r, 'Trilha da Clínica C')->>'status' = 'em_breve', null);
  perform pg_temp.expect('D24 e não dá para entrar antes da janela', '22023/NOT_OPEN', format('select public.join_expedition(%L, ''solo'')', xc)); perform pg_temp.su();
  perform pg_temp.as_user(ana); perform pg_temp.chk('D25 a Ana (QA) não vê a da C', not pg_temp.has_cat(public.my_expeditions_hub(), xc), null); perform pg_temp.su();
  perform pg_temp.as_user(adm); r := public.clinic_expeditions_overview(qa); perform pg_temp.su();
  perform pg_temp.chk('D26 a lista da QA traz a dela e nunca a da C; status e travas corretos', pg_temp.own(r, xa) is not null and pg_temp.own(r, xc) is null
    and pg_temp.own(r, xa)->>'status' = 'aberta' and not (pg_temp.own(r, xa)->>'locked')::boolean and (r->>'is_admin')::boolean, null);
  perform pg_temp.chk('D27 o registro guarda quem criou', exists (select 1 from public.expedition_admin_log where expedition_id = xa and action = 'criou' and by_profile = pro), null);

  ---------------------------------------------------------------- E) editar (trava com inscritos) e arquivar (nunca apaga)
  perform pg_temp.as_user(bia); perform public.join_expedition(xa, 'solo'); perform pg_temp.su();
  select id into part_bia from public.expedition_participants where expedition_id = xa and patient_id = f_bia;
  perform pg_temp.as_user(pro);
  perform pg_temp.expect('E1 com inscrita, mudar as datas é recusado', '22023/HAS_PARTICIPANTS', format('select public.update_clinic_expedition(%L, %L, ''Verão da Clínica QA'', null, null, %L, %L, ''ambos'')', qa, xa, v_t, v_t + 25));
  perform pg_temp.expect('E2 nem o modo', '22023/HAS_PARTICIPANTS', format('select public.update_clinic_expedition(%L, %L, ''Verão da Clínica QA'', null, null, %L, %L, ''solo'')', qa, xa, v_t, v_t + 20));
  r := public.update_clinic_expedition(qa, xa, 'Verão QA 2027', 'Texto novo.', '/expeditions/verao.webp', v_t, v_t + 20, 'ambos'); perform pg_temp.su();
  perform pg_temp.chk('E3 título, texto e capa mudam mesmo com inscrita; meta e janela intactas', exists (select 1 from public.expeditions e where e.id = xa and e.title = 'Verão QA 2027' and e.description = 'Texto novo.' and e.cover_url = '/expeditions/verao.webp' and e.goal_meters = 2100 and e.window_start = v_t), null);
  perform pg_temp.as_user(cao); perform pg_temp.chk('E4 o app já mostra o título novo', pg_temp.cat(public.my_expeditions_hub(), 'Verão QA 2027') is not null, null); perform pg_temp.su();
  perform pg_temp.as_user(pro); r := public.create_clinic_expedition(qa, 'Extra', null, null, v_t + 3, v_t + 23, 'solo'); xu := (r->>'id')::uuid;
  r := public.update_clinic_expedition(qa, xu, 'Extra', null, null, v_t + 4, v_t + 30, 'cordada'); perform pg_temp.su();
  perform pg_temp.chk('E5 sem inscritos: datas e modo mudam e a meta é recalculada (27 dias = 2.700 m)', (r->>'goal_meters')::int = 2700 and exists (select 1 from public.expeditions e where e.id = xu and e.duration_days = 27 and e.goal_meters = 2700 and e.mode = 'cordada' and e.window_start = v_t + 4), r::text);
  perform pg_temp.as_user(pro);
  perform pg_temp.expect('E6 duração continua valendo na edição', '22023/DURATION_INVALID', format('select public.update_clinic_expedition(%L, %L, ''Extra'', null, null, %L, %L, ''cordada'')', qa, xu, v_t + 4, v_t + 10));
  perform pg_temp.expect('E7 início no passado recusado na edição', '22023/START_IN_PAST', format('select public.update_clinic_expedition(%L, %L, ''Extra'', null, null, %L, %L, ''cordada'')', qa, xu, v_t - 2, v_t + 25));
  perform pg_temp.expect('E8 não edita expedição do catálogo', 'P0002/NOT_FOUND', format('select public.update_clinic_expedition(%L, %L, ''Hackeada'', null, null, %L, %L, ''solo'')', qa, xcume, v_t, v_t + 20));
  perform pg_temp.expect('E9 não edita a de outra clínica (C) mesmo informando a QA', 'P0002/NOT_FOUND', format('select public.update_clinic_expedition(%L, %L, ''Hackeada'', null, null, %L, %L, ''solo'')', qa, xc, v_t + 5, v_t + 25));
  perform pg_temp.expect('E10 nem arquiva a da C', 'P0002/NOT_FOUND', format('select public.archive_clinic_expedition(%L, %L, true)', qa, xc));
  perform pg_temp.su();
  perform pg_temp.as_user(rec); perform pg_temp.expect('E11 Recepção não edita', '42501/NOT_STAFF', format('select public.update_clinic_expedition(%L, %L, ''X x x'', null, null, %L, %L, ''solo'')', qa, xu, v_t + 4, v_t + 30));
  perform pg_temp.expect('E11a nem arquiva', '42501/NOT_STAFF', format('select public.archive_clinic_expedition(%L, %L, true)', qa, xa)); perform pg_temp.su();
  perform pg_temp.as_user(adm); r := public.clinic_expeditions_overview(qa); perform pg_temp.su();
  perform pg_temp.chk('E12 a lista mostra a trava (inscrita = travada; sem inscritos = livre) e o nº de inscritos', (pg_temp.own(r, xa)->>'locked')::boolean and (pg_temp.own(r, xa)->>'enrolled')::int = 1 and not (pg_temp.own(r, xu)->>'locked')::boolean, null);
  -- arquivar: não apaga quem já subiu
  perform pg_temp.as_user(pro); perform public.archive_clinic_expedition(qa, xa, true); perform pg_temp.su();
  perform pg_temp.as_user(cao); perform pg_temp.chk('E13 arquivada: some do Explorar dos pacientes', not pg_temp.has_cat(public.my_expeditions_hub(), xa), null);
  perform pg_temp.su();
  perform pg_temp.as_user(edu); perform pg_temp.expect('E14 e ninguém novo entra', 'P0002/NOT_FOUND', format('select public.join_expedition(%L, ''solo'')', xa)); perform pg_temp.su();
  perform pg_temp.as_user(bia); r := public.my_expeditions_hub();
  perform pg_temp.chk('E15 quem já subiu continua com a subida ativa e o dia abre', exists (select 1 from jsonb_array_elements(r->'active') a where a->>'expedition_id' = xa::text), null);
  perform pg_temp.chk('E15a o dia da arquivada abre para quem já subiu', (public.expedition_today(xa)->>'expedition_id') = xa::text, null); perform pg_temp.su();
  perform pg_temp.chk('E16 nada foi apagado: expedição, inscrição e log continuam', exists (select 1 from public.expeditions where id = xa and not is_active) and exists (select 1 from public.expedition_participants where id = part_bia)
    and exists (select 1 from public.expedition_admin_log where expedition_id = xa and action = 'arquivou'), null);
  perform pg_temp.as_user(adm); r := public.clinic_expeditions_overview(qa); perform pg_temp.su();
  perform pg_temp.chk('E17 na lista do painel ela segue visível, marcada «arquivada»', pg_temp.own(r, xa)->>'status' = 'arquivada' and not (pg_temp.own(r, xa)->>'is_active')::boolean, null);
  perform pg_temp.as_user(pro); perform public.archive_clinic_expedition(qa, xa, false); perform pg_temp.su();
  perform pg_temp.as_user(edu); perform pg_temp.chk('E18 restaurada: volta ao Explorar', pg_temp.has_cat(public.my_expeditions_hub(), xa), null); perform pg_temp.su();

  ---------------------------------------------------------------- F) acompanhamento agregado
  perform pg_temp.climb(bia, f_bia, xa);
  perform pg_temp.as_user(pro); r := public.create_clinic_expedition(qa, 'Subida em grupo', null, null, v_t, v_t + 20, 'cordada'); xcord := (r->>'id')::uuid; perform pg_temp.su();
  perform pg_temp.as_user(cao); perform public.join_expedition(xcord, 'cordada'); perform pg_temp.su();
  perform pg_temp.as_user(bia); perform public.join_expedition(xcord, 'cordada'); perform pg_temp.su();
  perform pg_temp.climb(bia, f_bia, xcord);                      -- o MESMO dia de hoje em duas expedições: nos totais conta uma vez
  insert into public.expedition_participants (expedition_id, patient_id, mode, started_on, status) select id, f_duda, 'solo', v_t - 20, 'ativa' from public.expeditions where slug = 'primeira-trilha' and clinic_id is null;   -- fixture: subida velha que ninguém encerrou
  insert into public.expedition_days (participant_id, patient_id, day, meters) values (part_bia, f_bia, v_t - 3, 100), (part_bia, f_bia, v_t - 6, 100), (part_bia, f_bia, v_t - 7, 100), (part_bia, f_bia, v_t - 20, 100),
    (part_bia, f_bia, v_t - 29, 100), (part_bia, f_bia, v_t - 30, 100), (part_bia, f_bia, v_t - 40, 100);
  perform pg_temp.as_user(ges); r := public.clinic_expedition_stats(qa); perform pg_temp.su();
  perform pg_temp.chk('F1 inscritos, ativos e cordadas por expedição', (pg_temp.item(r, xa)->>'enrolled')::int = 1 and (pg_temp.item(r, xa)->>'active')::int = 1 and (pg_temp.item(r, xa)->>'cordadas')::int = 0
    and (pg_temp.item(r, xcord)->>'enrolled')::int = 2 and (pg_temp.item(r, xcord)->>'cordadas')::int = 2 and (pg_temp.item(r, xcord)->>'cordadas_active')::int = 2, left(r::text, 300));
  perform pg_temp.chk('F2 dias cumpridos nos últimos 7 e 30 dias (hoje, −3 e −6 = 3 em 7; −7 fica fora dos 7; até −29 = 6 em 30; −30 e −40 ficam de fora)', (pg_temp.item(r, xa)->>'days_7')::int = 3 and (pg_temp.item(r, xa)->>'days_30')::int = 6, pg_temp.item(r, xa)::text);
  perform pg_temp.chk('F3 totais da clínica: 3 pacientes (Duda só com a subida velha), 2 ativos, 2 cordadas; um dia de um paciente conta uma vez', (r->'totals'->>'patients')::int = 3 and (r->'totals'->>'active_patients')::int = 2 and (r->'totals'->>'cordadas_active')::int = 2
    and (r->'totals'->>'days_7')::int = 3 and (r->'totals'->>'days_30')::int = 6, (r->'totals')::text);
  perform pg_temp.chk('F3a a subida velha que ninguém encerrou não conta como ativa (a janela dela já acabou)', (pg_temp.item(r, (select id from public.expeditions where slug = 'primeira-trilha' and clinic_id is null))->>'enrolled')::int = 1 and (pg_temp.item(r, (select id from public.expeditions where slug = 'primeira-trilha' and clinic_id is null))->>'active')::int = 0, null);
  perform pg_temp.chk('F4 só agregado: nenhuma chave de paciente, apelido ou nome no retorno', r::text !~* 'patient_id|nickname|full_name|"name"|email|handle' and r::text !~ '\mAna\M|Carlos|Cao Alpino|Bia', left(r::text, 200));
  perform pg_temp.chk('F5 a QA não conta o que é da C: nenhum item da C na lista da QA', pg_temp.item(r, xc) is null, null);
  perform pg_temp.as_user(cris); perform pg_temp.su();
  update public.expedition_participants set status = 'concluida', finished_at = now() where id = part_bia;
  perform pg_temp.as_user(pro); r := public.clinic_expedition_stats(qa); perform pg_temp.su();
  perform pg_temp.chk('F6 concluídos contam à parte e saem dos ativos', (pg_temp.item(r, xa)->>'completed')::int = 1 and (pg_temp.item(r, xa)->>'active')::int = 0, pg_temp.item(r, xa)::text);
  perform pg_temp.as_user(cadu); r := public.clinic_expedition_stats(cc); perform pg_temp.su();
  perform pg_temp.chk('F7 o acompanhamento da C só tem pacientes da C (nenhum inscrito)', (r->'totals'->>'patients')::int = 0 and jsonb_array_length(r->'items') = 1 and pg_temp.item(r, xc) is not null, left(r::text, 200));

  ---------------------------------------------------------------- G) meta coletiva (Cume Coletivo) e selo
  update public.expeditions set goal_meters = 200 where id = xcume;        -- fixture: meta de 200 m para provar o cruzamento (a real é 8.848)
  perform pg_temp.as_user(edu); perform public.join_expedition(xcume, 'cordada'); perform pg_temp.su();
  perform pg_temp.as_user(duda); perform public.join_expedition(xcume, 'cordada'); perform pg_temp.su();
  perform pg_temp.as_user(hugo); perform public.join_expedition(xcume, 'cordada'); perform pg_temp.su();
  perform pg_temp.as_user(cris); perform public.join_expedition(xcume, 'cordada'); perform pg_temp.su();
  insert into public.expedition_days (participant_id, patient_id, day, meters)    -- fixture: um dia do mês anterior e um do seguinte NÃO entram na meta do mês
    select p.id, f_hugo, d, 100 from public.expedition_participants p, unnest(array[(date_trunc('month', v_t) - interval '1 day')::date, (date_trunc('month', v_t) + interval '1 month')::date]) d
     where p.patient_id = f_hugo and p.expedition_id = xcume;
  perform pg_temp.as_user(edu); r := public.my_collective_goal(); perform pg_temp.su();
  perform pg_temp.chk('G1 antes de subir: meta 200, 0 m, ninguém contribuiu', (r->>'goal')::int = 200 and (r->>'meters')::int = 0 and (r->>'my_meters')::int = 0 and not (r->>'reached')::boolean, r::text);
  perform pg_temp.climb(edu, f_edu, xcume);
  perform pg_temp.chk('G2 1ª contribuição (100 de 200): ainda sem selo', pg_temp.selos(f_edu) = 0, null);
  perform pg_temp.climb(cris, f_cris, xcume);
  perform pg_temp.climb(duda, f_duda, xcume);
  perform pg_temp.chk('G3 a soma cruza a meta: quem contribuiu (Edu e Duda) recebe o selo exp-cume-coletivo', pg_temp.selos(f_edu) = 1 and pg_temp.selos(f_duda) = 1, null);
  perform pg_temp.climb(hugo, f_hugo, xcume);
  perform pg_temp.chk('G4 quem contribui DEPOIS do cruzamento não recebe (nem quem não subiu)', pg_temp.selos(f_hugo) = 0 and pg_temp.selos(f_ana) = 0 and pg_temp.selos(f_bia) = 0, null);
  perform pg_temp.chk('G5 a clínica C soma à parte (100 de 200, subiu antes do cruzamento da QA) e a Cris não ganha selo com os metros da QA', pg_temp.selos(f_cris) = 0, null);
  perform pg_temp.as_user(ges); r := public.clinic_collective_goal(qa);
  perform pg_temp.su();
  perform pg_temp.chk('G6 a equipe da QA vê 300 m, 3 contribuintes, meta batida; só agregado', (r->>'meters')::int = 300 and (r->>'contributors')::int = 3 and (r->>'reached')::boolean and (r->>'remaining')::int = 0 and r::text !~* 'patient|nick', r::text);
  perform pg_temp.as_user(cadu); r2 := public.clinic_collective_goal(cc); perform pg_temp.su();
  perform pg_temp.chk('G7 a C soma 100 m, 1 contribuinte, falta 100: isolada da QA', (r2->>'meters')::int = 100 and (r2->>'contributors')::int = 1 and not (r2->>'reached')::boolean and (r2->>'remaining')::int = 100, r2::text);
  perform pg_temp.as_user(edu); r := public.my_collective_goal(); perform pg_temp.su();
  perform pg_temp.chk('G8 o paciente vê a meta da PRÓPRIA clínica e os próprios metros (100)', (r->>'meters')::int = 300 and (r->>'my_meters')::int = 100 and (r->>'reached')::boolean, r::text);
  perform pg_temp.as_user(ze); r := public.my_collective_goal(); perform pg_temp.su();
  perform pg_temp.chk('G9 paciente de clínica sem Expedições não vê meta (enabled=false)', not (r->>'enabled')::boolean and r->'meters' is null, r::text);
  perform pg_temp.as_user(rec); perform pg_temp.expect('G10 Recepção não lê a meta', '42501/NOT_STAFF', format('select public.clinic_collective_goal(%L)', qa)); perform pg_temp.su();
  perform pg_temp.chk('G11 o selo é concedido uma só vez por paciente e o catálogo individual segue sem concessão',
    pg_temp.selos(f_edu) = 1 and not (select awardable from private.achievement_catalog() where key = 'exp-cume-coletivo'), null);
  perform pg_temp.as_user(edu); perform public.claim_expedition_day(xcume); perform pg_temp.su();
  perform pg_temp.chk('G12 confirmar de novo não repete o selo', pg_temp.selos(f_edu) = 1, null);
  perform pg_temp.chk('G13 dia de OUTRA expedição não conta para a meta (a Bia subiu hoje e a soma da QA continua 300)', (private.collective_progress(qa, v_t)->>'meters')::int = 300, null);

  perform pg_temp.as_user(pro); r := public.clinic_expedition_stats(qa); perform pg_temp.su();
  perform pg_temp.chk('G14 o acompanhamento traz a meta coletiva da clínica (300 m) e o Cume Coletivo com 3 inscritos da clínica (a Cris da C não entra)',
    (r->'collective'->>'meters')::int = 300 and (pg_temp.item(r, xcume)->>'enrolled')::int = 3, (r->'collective')::text);

  ---------------------------------------------------------------- I) registro do painel: a equipe só lê o da própria clínica
  perform pg_temp.as_user(pro); perform pg_temp.chk('I1 a equipe da QA lê o registro da QA e só dela', (select count(*) from public.expedition_admin_log) > 0 and not exists (select 1 from public.expedition_admin_log where clinic_id <> qa), null); perform pg_temp.su();
  perform pg_temp.as_user(cadu); perform pg_temp.chk('I2 o admin da C lê só o da C', (select count(*) from public.expedition_admin_log) > 0 and not exists (select 1 from public.expedition_admin_log where clinic_id <> cc), null); perform pg_temp.su();
  perform pg_temp.as_user(rec); perform pg_temp.chk('I3 Recepção não lê o registro', (select count(*) from public.expedition_admin_log) = 0, null); perform pg_temp.su();
  perform pg_temp.as_user(ana); perform pg_temp.chk('I4 paciente não lê o registro', (select count(*) from public.expedition_admin_log) = 0, null); perform pg_temp.su();

  ---------------------------------------------------------------- H) capa no Storage (só a equipe da própria clínica, na pasta dela)
  perform pg_temp.as_user(pro);
  perform pg_temp.expect('H1 equipe da QA envia a capa para a pasta da QA', null, format('insert into storage.objects (bucket_id, name) values (''expedition-covers'', %L)', qa || '/capa1.webp'));
  perform pg_temp.expect('H2 mas não para a pasta de outra clínica', '42501', format('insert into storage.objects (bucket_id, name) values (''expedition-covers'', %L)', cc || '/capa2.webp'));
  perform pg_temp.expect('H3 nem sem pasta', '42501', 'insert into storage.objects (bucket_id, name) values (''expedition-covers'', ''solta.webp'')');
  perform pg_temp.su();
  perform pg_temp.as_user(rec); perform pg_temp.expect('H4 Recepção não envia capa', '42501', format('insert into storage.objects (bucket_id, name) values (''expedition-covers'', %L)', qa || '/capa3.webp')); perform pg_temp.su();
  perform pg_temp.as_user(ana); perform pg_temp.expect('H5 paciente não envia capa', '42501', format('insert into storage.objects (bucket_id, name) values (''expedition-covers'', %L)', qa || '/capa4.webp')); perform pg_temp.su();
  perform pg_temp.as_user(proc); perform pg_temp.expect('H6 equipe da C não apaga/atualiza a da QA (0 linhas)', null, format('delete from storage.objects where bucket_id = ''expedition-covers'' and name = %L', qa || '/capa1.webp')); perform pg_temp.su();
  perform pg_temp.chk('H7 a capa da QA continua lá', exists (select 1 from storage.objects where bucket_id = 'expedition-covers' and name = qa || '/capa1.webp'), null);
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
