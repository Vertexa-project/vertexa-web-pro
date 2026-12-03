-- Prova SQL da Entrega 1 das Expedições (Quadro #2280): RLS, RPCs, recusas, dia cumprido pela regra da sequência, teto de 100 m/dia, níveis.
-- Postgres LOCAL descartável. Uso: scripts/c2280-e1-sql-proof.sh
-- Fixture (c2280_e1_stub.sql): Ana f1 e Bia f2 (clínica QA, ligada pelo seed), Zé f3 (clínica B, desligada), Cris f4 (clínica C, ligada aqui).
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
declare v_state text; v_msg text;
begin
  execute p_sql;
  insert into tr(name, ok, detail) values (p_name, p_state is null, case when p_state is null then 'ok' else 'passou sem erro' end);
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
  insert into tr(name, ok, detail) values (p_name, v_state = p_state, v_state || ' ' || v_msg);
end $$;
grant execute on function pg_temp.chk(text, boolean, text), pg_temp.as_user(uuid), pg_temp.su(), pg_temp.expect(text, text, text) to public;

do $t$
declare
  qa uuid := '0772a4aa-bf03-482b-8512-ea6557f06a04'; cb uuid := '00000000-0000-0000-0000-00000000cb01'; cc uuid := '00000000-0000-0000-0000-00000000cc01';
  ana uuid := '00000000-0000-0000-0000-0000000000c1'; bia uuid := '00000000-0000-0000-0000-0000000000c2'; ze uuid := '00000000-0000-0000-0000-0000000000c3'; cris uuid := '00000000-0000-0000-0000-0000000000c4';
  f_ana uuid := '00000000-0000-0000-0000-0000000000f1'; f_bia uuid := '00000000-0000-0000-0000-0000000000f2'; f_cris uuid := '00000000-0000-0000-0000-0000000000f4';
  today date := private.brt_date(now()); natal uuid; trilha uuid; maes uuid; ano uuid; recomeco uuid; cexp uuid; h jsonb; r jsonb; t jsonb; n int; pid uuid; p_bia uuid; p_old1 uuid; p_old2 uuid;
begin
  select id into natal from public.expeditions where slug = 'natal' and clinic_id is null;
  select id into trilha from public.expeditions where slug = 'primeira-trilha';
  select id into maes from public.expeditions where slug = 'maes';
  select id into ano from public.expeditions where slug = 'ano-novo';
  select id into recomeco from public.expeditions where slug = 'recomeco';

  ---------------------------------------------------------------- A) seed e estrutura
  perform pg_temp.chk('A1 catálogo: 17 expedições sem clínica (12 temporada, 4 sempre, 1 coletiva)',
    (select count(*) from public.expeditions where clinic_id is null) = 17 and (select count(*) from public.expeditions where kind = 'temporada') = 12
    and (select count(*) from public.expeditions where kind = 'sempre') = 4 and (select count(*) from public.expeditions where kind = 'coletiva') = 1, null);
  perform pg_temp.chk('A2 meta = 100 m × dias nas de uma subida solo (Natal 24 dias = 2.400 m)', (select goal_meters from public.expeditions where id = natal) = 2400
    and not exists (select 1 from public.expeditions where kind <> 'coletiva' and goal_meters <> duration_days * 100), null);
  perform pg_temp.chk('A3 Expedições ligadas só na Clínica Teste Hefesto (QA)', (select enabled from public.clinic_expedition_settings where clinic_id = qa)
    and not exists (select 1 from public.clinic_expedition_settings where clinic_id <> qa and enabled), null);
  perform pg_temp.chk('A4 uma comunidade kind=clinic por clínica', (select count(*) from public.communities where kind = 'clinic') = (select count(*) from public.clinics)
    and not exists (select 1 from public.communities group by clinic_id having count(*) > 1), null);
  perform pg_temp.chk('A5 RLS ligada nas 6 tabelas, sem escrita direta para o paciente',
    (select count(*) from pg_class where relname in ('communities','clinic_expedition_settings','expeditions','expedition_participants','expedition_days','community_profiles') and relrowsecurity) = 6
    and not has_table_privilege('authenticated', 'public.expedition_days', 'insert') and not has_table_privilege('authenticated', 'public.expedition_participants', 'update')
    and not has_table_privilege('authenticated', 'public.expeditions', 'insert') and not has_table_privilege('authenticated', 'public.clinic_expedition_settings', 'update')
    and not has_table_privilege('authenticated', 'public.community_profiles', 'insert') and not has_table_privilege('anon', 'public.expeditions', 'select'), null);
  perform pg_temp.chk('A6 as 4 RPCs são SECURITY DEFINER com search_path fixo e sem execução para anon',
    (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname in ('my_expeditions_hub','join_expedition','expedition_today','claim_expedition_day')
       and p.prosecdef and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')) = 4
    and not has_function_privilege('anon', 'public.my_expeditions_hub()', 'execute') and not has_function_privilege('anon', 'public.claim_expedition_day(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.claim_expedition_day(uuid)', 'execute'), null);

  ---------------------------------------------------------------- B) níveis
  perform pg_temp.chk('B1 níveis: 0 Base · 299 Base · 300 Acamp.1 · 999 Acamp.1 · 1000 Acamp.2 · 2000 Acamp.3 · 4000 Acamp.4 · 6000 Acamp.5 · 8848 Cume',
    private.expedition_level_info(0)->>'name' = 'Base' and private.expedition_level_info(299)->>'name' = 'Base' and private.expedition_level_info(300)->>'name' = 'Acampamento 1'
    and private.expedition_level_info(999)->>'name' = 'Acampamento 1' and private.expedition_level_info(1000)->>'name' = 'Acampamento 2' and private.expedition_level_info(1999)->>'name' = 'Acampamento 2'
    and private.expedition_level_info(2000)->>'name' = 'Acampamento 3' and private.expedition_level_info(4000)->>'name' = 'Acampamento 4' and private.expedition_level_info(6000)->>'name' = 'Acampamento 5'
    and private.expedition_level_info(8848)->>'name' = 'Cume' and private.expedition_level_info(9999)->>'name' = 'Cume', null);
  perform pg_temp.chk('B2 1.840 m = Acampamento 2 e faltam 160 m para o 3; no Cume não há próximo',
    (private.expedition_level_info(1840)->>'remaining')::int = 160 and private.expedition_level_info(1840)->>'next_name' = 'Acampamento 3'
    and private.expedition_level_info(8848)->>'next_floor' is null, null);

  ---------------------------------------------------------------- C) clínica sem Expedições ligada: tudo recusado
  perform pg_temp.as_user(ze);
  h := public.my_expeditions_hub();
  perform pg_temp.chk('C1 paciente de clínica desligada: hub devolve enabled=false e nenhum catálogo', (h->>'enabled')::boolean = false and h->'catalog' is null, h::text);
  perform pg_temp.chk('C2 e não enxerga o catálogo pela tabela (só a própria comunidade, 1 linha)', (select count(*) from public.expeditions) = 0 and (select count(*) from public.communities) = 1 and (select count(*) from public.expedition_participants) = 0, null);
  perform pg_temp.expect('C3 join recusado (clínica sem Expedições)', '42501', format('select public.join_expedition(%L, ''solo'')', natal));
  perform pg_temp.expect('C4 expedition_today recusado (clínica sem Expedições)', '42501', format('select public.expedition_today(%L)', natal));
  perform pg_temp.expect('C5 claim recusado (clínica sem Expedições)', '42501', format('select public.claim_expedition_day(%L)', natal));
  perform pg_temp.su();

  ---------------------------------------------------------------- D) Ana: hub, entrar, recusas
  perform pg_temp.as_user(ana);
  h := public.my_expeditions_hub();
  perform pg_temp.chk('D1 hub: ligada, altitude 0, nível Base, sem subida ativa, catálogo com as 17', (h->>'enabled')::boolean and (h->>'altitude')::int = 0 and h->'level'->>'name' = 'Base'
    and jsonb_array_length(h->'active') = 0 and jsonb_array_length(h->'catalog') = 17, left(h::text, 300));
  perform pg_temp.chk('D2 Natal está aberta (janela 1 a 24/12) e Ano Novo em breve', (select c->>'status' from jsonb_array_elements(h->'catalog') c where c->>'slug' = 'natal') = 'aberta'
    and (select c->>'status' from jsonb_array_elements(h->'catalog') c where c->>'slug' = 'ano-novo') = 'em_breve', null);
  perform pg_temp.chk('D3 paciente lê só as próprias tabelas: comunidade da clínica dela (1) e catálogo (17)', (select count(*) from public.communities) = 1 and (select count(*) from public.expeditions) = 17, null);
  if to_regclass('public.cordadas') is null then   -- a partir da E3 'cordada' cria uma cordada (provado em c2280_e3_cordada.test.sql)
    perform pg_temp.expect('D4 modo cordada recusado nesta entrega', '22023', format('select public.join_expedition(%L, ''cordada'')', natal));
  end if;
  perform pg_temp.expect('D5 expedição só de cordada (Mães) recusada no solo', '22023', format('select public.join_expedition(%L, ''solo'')', maes));
  perform pg_temp.expect('D6 janela ainda não aberta (Ano Novo) recusada', '22023', format('select public.join_expedition(%L, ''solo'')', ano));
  perform pg_temp.expect('D7 expedição inexistente', 'P0002', format('select public.join_expedition(%L, ''solo'')', gen_random_uuid()));
  r := public.join_expedition(natal, 'solo');
  perform pg_temp.chk('D8 entrar sozinho na Natal funciona', r->>'mode' = 'solo' and (r->>'started_on')::date = today and (r->>'goal_meters')::int = 2400, r::text);
  perform pg_temp.expect('D9 entrar de novo na mesma expedição é recusado', '23505', format('select public.join_expedition(%L, ''solo'')', natal));
  perform pg_temp.chk('D10 hub: subida ativa Natal dia 1 de 24 com 0 dias cumpridos', (select (a->>'day_index')::int = (today - '2026-12-01'::date + 1) and (a->>'total_days')::int = 24 and (a->>'days_done')::int = 0 and not (a->>'today_claimed')::boolean
    from jsonb_array_elements(public.my_expeditions_hub()->'active') a where a->>'slug' = 'natal'), null);
  perform pg_temp.su();

  -- expedição de OUTRA clínica (C): criada pelo dono do sistema; ligada a clínica C
  insert into public.clinic_expedition_settings (clinic_id, enabled) values (cc, true);
  insert into public.expeditions (clinic_id, slug, title, kind, duration_days, mode, goal_meters) values (cc, 'trilha-c', 'Trilha da Clínica C', 'clinica', 10, 'ambos', 1000) returning id into cexp;
  perform pg_temp.as_user(ana);
  perform pg_temp.expect('D11 expedição de outra clínica recusada', '42501', format('select public.join_expedition(%L, ''solo'')', cexp));
  perform pg_temp.chk('D12 e nem aparece no catálogo da Ana', not exists (select 1 from jsonb_array_elements(public.my_expeditions_hub()->'catalog') c where c->>'slug' = 'trilha-c') and not exists (select 1 from public.expeditions where id = cexp), null);
  perform pg_temp.su();

  ---------------------------------------------------------------- E) o dia: tarefas do plano e dia cumprido (regra da sequência)
  perform pg_temp.as_user(ana);
  t := public.expedition_today(natal);
  perform pg_temp.chk('E1 dia: 6 tarefas do plano (1 treino do dia, 4 refeições, 1 suplemento), nenhuma feita', (t->>'planned')::int = 6 and (t->>'done_count')::int = 0 and jsonb_array_length(t->'tasks') = 6
    and t->'tasks'->0->>'kind' = 'workout' and t->'tasks'->0->>'title' = 'Treino B · Costas e bíceps' and not (t->>'fulfilled')::boolean and not (t->>'claimed')::boolean, left(t::text, 300));
  r := public.claim_expedition_day(natal);
  perform pg_temp.chk('E2 sem nada feito: claim não confirma o dia e não dá metro', not (r->>'claimed')::boolean and (r->>'gained')::int = 0 and (r->>'altitude_to')::int = 0, r::text);
  perform pg_temp.su();
  insert into public.meal_logs (patient_id, meal_id, consumed_on) select f_ana, m.id, today from public.meals m join public.nutrition_plans np on np.id = m.nutrition_plan_id where np.patient_id = f_ana order by m.order_index limit 2;
  perform pg_temp.as_user(ana);
  r := public.claim_expedition_day(natal);
  perform pg_temp.chk('E3 2 de 6 previstos (menos da metade): dia NÃO cumprido, nada gravado', not (r->>'fulfilled')::boolean and not (r->>'claimed')::boolean
    and (select count(*) from public.expedition_days) = 0, r::text);
  perform pg_temp.su();
  insert into public.meal_logs (patient_id, meal_id, consumed_on) select f_ana, m.id, today from public.meals m join public.nutrition_plans np on np.id = m.nutrition_plan_id where np.patient_id = f_ana order by m.order_index offset 2 limit 1;
  perform pg_temp.as_user(ana);
  t := public.expedition_today(natal);
  perform pg_temp.chk('E4 3 de 6 (metade): o dia aparece como cumprido, ainda não confirmado', (t->>'done_count')::int = 3 and (t->>'fulfilled')::boolean and not (t->>'claimed')::boolean, left(t::text, 300));
  r := public.claim_expedition_day(natal);
  perform pg_temp.chk('E5 claim confirma o dia: +100 m, altitude 0→100, expedição 0→100, ainda Base', (r->>'new')::boolean and (r->>'claimed')::boolean and (r->>'gained')::int = 100
    and (r->>'altitude_from')::int = 0 and (r->>'altitude_to')::int = 100 and (r->>'expedition_meters_from')::int = 0 and (r->>'expedition_meters_to')::int = 100
    and r->'level_to'->>'name' = 'Base' and not (r->>'level_up')::boolean, r::text);
  r := public.claim_expedition_day(natal);
  perform pg_temp.chk('E6 claim repetido é idempotente: nada novo, +0 m, uma linha só', not (r->>'new')::boolean and (r->>'claimed')::boolean and (r->>'gained')::int = 0 and (r->>'altitude_to')::int = 100
    and (select count(*) from public.expedition_days) = 1, r::text);
  perform pg_temp.chk('E7 expedition_today agora mostra claimed=true e 100 m', (public.expedition_today(natal)->>'claimed')::boolean and (public.expedition_today(natal)->>'meters')::int = 100, null);
  perform pg_temp.su();

  ---------------------------------------------------------------- F) TETO de 100 m por dia
  insert into public.meal_logs (patient_id, meal_id, consumed_on) select f_ana, m.id, today from public.meals m join public.nutrition_plans np on np.id = m.nutrition_plan_id where np.patient_id = f_ana order by m.order_index offset 3 limit 1;
  insert into public.supplement_intakes (patient_id, supplement_id, taken_on) select f_ana, id, today from public.supplements where patient_id = f_ana;
  insert into public.activity_events (patient_id, type) select f_ana, 'workout_checked' from generate_series(1, 4);       -- treino "a mais": 4 check-ins no mesmo dia
  perform pg_temp.as_user(ana);
  t := public.expedition_today(natal);
  perform pg_temp.chk('F1 tudo feito + treino a mais: 6 de 6 previstos (treino a mais não vira tarefa nova)', (t->>'done_count')::int = 6 and (t->>'planned')::int = 6, left(t::text, 300));
  r := public.claim_expedition_day(natal);
  perform pg_temp.chk('F2 treino a mais e dia completo continuam valendo 100 m (teto por dia)', (r->>'gained')::int = 0 and (r->>'altitude_to')::int = 100 and (r->>'expedition_meters_to')::int = 100
    and (select count(*) from public.expedition_days) = 1 and (select sum(meters) from public.expedition_days) = 100, r::text);
  r := public.join_expedition(trilha, 'solo');
  r := public.claim_expedition_day(trilha);
  perform pg_temp.chk('F3 segunda expedição no MESMO dia: progresso da expedição +100, mas a altitude do paciente fica em 100 m (teto 100 m/dia)',
    (r->>'new')::boolean and (r->>'gained')::int = 0 and (r->>'altitude_from')::int = 100 and (r->>'altitude_to')::int = 100 and (r->>'expedition_meters_to')::int = 100
    and (select count(*) from public.expedition_days) = 2 and public.my_expeditions_hub()->>'altitude' = '100', r::text);
  perform pg_temp.su();
  perform pg_temp.expect('F4 o banco também trava: dia com mais de 100 m', '23514', format('insert into public.expedition_days (participant_id, patient_id, day, meters) select id, patient_id, %L, 101 from public.expedition_participants limit 1', today - 5));
  perform pg_temp.expect('F5 o banco também trava: dia duplicado no mesmo participante', '23505', format('insert into public.expedition_days (participant_id, patient_id, day, meters) select participant_id, patient_id, day, 100 from public.expedition_days limit 1'));

  ---------------------------------------------------------------- G) Bia: nível sobe no claim; privacidade entre pacientes; escrita direta negada
  perform pg_temp.as_user(bia);
  r := public.join_expedition(natal, 'solo'); p_bia := (r->>'participant_id')::uuid;
  perform pg_temp.chk('G1 Bia não vê as subidas nem os dias da Ana (RLS)', (select count(*) from public.expedition_participants) = 1 and (select count(*) from public.expedition_days) = 0, null);
  perform pg_temp.su();
  insert into public.expedition_days (participant_id, patient_id, day, meters) values (p_bia, f_bia, today - 3, 100), (p_bia, f_bia, today - 2, 100);   -- 200 m de histórico
  insert into public.meal_logs (patient_id, meal_id, consumed_on) select f_bia, m.id, today from public.meals m join public.nutrition_plans np on np.id = m.nutrition_plan_id where np.patient_id = f_bia order by m.order_index limit 1;
  perform pg_temp.as_user(bia);
  r := public.claim_expedition_day(natal);
  perform pg_temp.chk('G2 1 de 2 previstos já é metade: 200 → 300 m sobe para Acampamento 1 (level_up)', (r->>'gained')::int = 100 and (r->>'altitude_from')::int = 200 and (r->>'altitude_to')::int = 300
    and r->'level_from'->>'name' = 'Base' and r->'level_to'->>'name' = 'Acampamento 1' and (r->>'level_up')::boolean, r::text);
  perform pg_temp.expect('G3 paciente não grava dia direto', '42501', format('insert into public.expedition_days (participant_id, patient_id, day, meters) values (%L, %L, %L, 100)', p_bia, f_bia, today - 9));
  perform pg_temp.expect('G4 paciente não liga Expedições na clínica', '42501', format('update public.clinic_expedition_settings set enabled = true where clinic_id = %L', cb));
  perform pg_temp.expect('G5 paciente não altera o catálogo', '42501', format('update public.expeditions set goal_meters = 1 where id = %L', natal));
  perform pg_temp.expect('G6 paciente não escreve no perfil de comunidade', '42501', format('insert into public.community_profiles (patient_id, nickname) values (%L, ''bia'')', f_bia));
  perform pg_temp.su();

  ---------------------------------------------------------------- H) Cris (clínica C): regra de reserva (nada previsto → qualquer registro de adesão); só vê a expedição da clínica dela
  perform pg_temp.as_user(cris);
  h := public.my_expeditions_hub();
  perform pg_temp.chk('H1 Cris vê a expedição da própria clínica (e as 17 do catálogo = 18) e entra', jsonb_array_length(h->'catalog') = 18 and (select (c->>'from_clinic')::boolean from jsonb_array_elements(h->'catalog') c where c->>'slug' = 'trilha-c'), null);
  perform pg_temp.chk('H2 entrar na da clínica dela funciona', (public.join_expedition(cexp, 'solo')->>'mode') = 'solo', null);
  t := public.expedition_today(cexp);
  perform pg_temp.chk('H3 sem plano: sem tarefas, regra de reserva, dia não cumprido', (t->>'planned')::int = 0 and (t->>'fallback_rule')::boolean and not (t->>'fulfilled')::boolean, left(t::text, 200));
  perform pg_temp.su();
  insert into public.activity_events (patient_id, type) values (f_cris, 'help_requested');
  perform pg_temp.as_user(cris);
  perform pg_temp.chk('H4 pedir ajuda (SOS) não conta como dia cumprido', not (public.claim_expedition_day(cexp)->>'claimed')::boolean, null);
  perform pg_temp.su();
  insert into public.activity_events (patient_id, type) values (f_cris, 'meal_logged');
  perform pg_temp.as_user(cris);
  r := public.claim_expedition_day(cexp);
  perform pg_temp.chk('H5 com um registro de adesão e nada previsto, o dia vale +100 m', (r->>'new')::boolean and (r->>'gained')::int = 100, r::text);
  perform pg_temp.su();

  ---------------------------------------------------------------- I) fim do calendário: concluida / abandonada
  perform pg_temp.su();
  insert into public.expedition_participants (expedition_id, patient_id, started_on) values (recomeco, f_bia, today - 10) returning id into p_old1;      -- 7 dias de 7 → concluída
  insert into public.expedition_days (participant_id, patient_id, day, meters) select p_old1, f_bia, today - 10 + g, 100 from generate_series(0, 6) g;
  insert into public.expedition_participants (expedition_id, patient_id, started_on) values (trilha, f_bia, today - 10) returning id into p_old2;        -- sem dias → abandonada
  perform pg_temp.as_user(bia);
  perform public.my_expeditions_hub();
  perform pg_temp.chk('I1 calendário vencido: com a meta batida vira concluida, sem ela abandonada', (select status from public.expedition_participants where id = p_old1) = 'concluida'
    and (select status from public.expedition_participants where id = p_old2) = 'abandonada', null);
  perform pg_temp.chk('I2 a altitude de Bia soma só dias distintos (100 m por dia, não por expedição)',
    (public.my_expeditions_hub()->>'altitude')::int = (select count(distinct day) * 100 from public.expedition_days where patient_id = f_bia), null);
  perform pg_temp.su();

  ---------------------------------------------------------------- J) perfil de comunidade separado da saúde
  perform pg_temp.chk('J1 community_profiles não tem coluna de saúde (peso, medida, diagnóstico)', not exists (select 1 from information_schema.columns where table_name = 'community_profiles'
    and (column_name ilike '%weight%' or column_name ilike '%peso%' or column_name ilike '%height%' or column_name ilike '%diag%' or column_name ilike '%goal%')), null);
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
