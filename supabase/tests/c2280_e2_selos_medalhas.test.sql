-- Prova SQL da Entrega 2 (Quadro #2280): selos e medalhas concedidos pelo servidor, bônus fora do teto de 100 m/dia, idempotência, isolamento.
-- Postgres LOCAL descartável. Uso: scripts/c2280-e2-sql-proof.sh
-- Fixture: Ana f1, Bia f2 (Clínica QA), Zé f3 (clínica B, sem Expedições), Cris f4 (clínica C, ligada aqui) + pacientes de regra d1..d9 (Dani, Eli, Flo, Gil, Hal, Ivo, Leo, Mia, Nia).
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
-- chaves conquistadas de um paciente, ordenadas
create function pg_temp.keys(p_pat uuid) returns text language sql as
$$ select coalesce(string_agg(key, ',' order by key), '') from public.expedition_achievements where patient_id = p_pat $$;
-- evento às 10h (ou 06:30 / 07:30) BRT num dia
create function pg_temp.at_brt(p_day date, p_hm text) returns timestamptz language sql as
$$ select ((p_day::text || ' ' || p_hm)::timestamp) at time zone 'America/Sao_Paulo' $$;
create function pg_temp.completed(p_pat uuid, p_day date, p_hm text) returns void language sql as
$$ insert into public.activity_events (patient_id, type, payload, created_at)
   values (p_pat, 'workout_checked', jsonb_build_object('workoutId', gen_random_uuid()::text, 'action', 'completed'), pg_temp.at_brt(p_day, p_hm)) $$;
grant execute on function pg_temp.chk(text, boolean, text), pg_temp.as_user(uuid), pg_temp.su(), pg_temp.expect(text, text, text), pg_temp.keys(uuid),
  pg_temp.at_brt(date, text), pg_temp.completed(uuid, date, text) to public;

do $t$
declare
  qa uuid := '0772a4aa-bf03-482b-8512-ea6557f06a04'; cc uuid := '00000000-0000-0000-0000-00000000cc01';
  ana uuid := '00000000-0000-0000-0000-0000000000c1'; bia uuid := '00000000-0000-0000-0000-0000000000c2'; ze uuid := '00000000-0000-0000-0000-0000000000c3'; cris uuid := '00000000-0000-0000-0000-0000000000c4';
  f_ana uuid := '00000000-0000-0000-0000-0000000000f1'; f_bia uuid := '00000000-0000-0000-0000-0000000000f2'; f_ze uuid := '00000000-0000-0000-0000-0000000000f3'; f_cris uuid := '00000000-0000-0000-0000-0000000000f4';
  dani uuid := '00000000-0000-0000-0000-0000000000d1'; eli uuid := '00000000-0000-0000-0000-0000000000d2'; flo uuid := '00000000-0000-0000-0000-0000000000d3';
  gil uuid := '00000000-0000-0000-0000-0000000000d4'; hal uuid := '00000000-0000-0000-0000-0000000000d5'; ivo uuid := '00000000-0000-0000-0000-0000000000d6';
  leo uuid := '00000000-0000-0000-0000-0000000000d7'; mia uuid := '00000000-0000-0000-0000-0000000000d8'; nia uuid := '00000000-0000-0000-0000-0000000000d9';
  today date := private.brt_date(now()); trilha uuid; habito uuid; recomeco uuid; expc uuid; trilha30 uuid;
  r jsonb; a jsonb; mm jsonb; n int; gi int; p_ana uuid; p_bia uuid; p_cris uuid; p_ana2 uuid; v_seen timestamptz; v_ids uuid[];
  ev_types text; sl text;
begin
  select id into trilha from public.expeditions where slug = 'primeira-trilha' and clinic_id is null;
  select id into habito from public.expeditions where slug = 'habito-21' and clinic_id is null;
  select id into recomeco from public.expeditions where slug = 'recomeco' and clinic_id is null;
  select id into expc from public.expeditions where slug = 'expedicao-30' and clinic_id is null;
  insert into public.clinic_expedition_settings (clinic_id, enabled) values ('00000000-0000-0000-0000-00000000cc01', true);

  ---------------------------------------------------------------- A) estrutura, catálogo, grants
  perform pg_temp.chk('A1 catálogo do servidor: 24 medalhas e 23 selos, ids únicos', (select count(*) from private.achievement_catalog() where kind = 'medalha') = 24
    and (select count(*) from private.achievement_catalog() where kind = 'selo') = 23 and (select count(distinct key) from private.achievement_catalog()) = 47, null);
  perform pg_temp.chk('A2 medalhas e selos com concessão; o resto sem dado',
    (select count(*) from private.achievement_catalog() where kind = 'medalha' and awardable) = case when to_regclass('public.cordadas') is null then 14 else 17 end
    and (select count(*) from private.achievement_catalog() where kind = 'selo' and awardable) = 22
    and (select string_agg(key, ',' order by key) from private.achievement_catalog() where not awardable) =
        case when to_regclass('public.cordadas') is null
             then 'agua-em-dia,coracao-em-dia,corpo-livre,exp-cume-coletivo,guia,lider-de-cordada,maratona,milhao-de-passos,passos-10k,segurou-a-corda,semana-10k'
             else 'agua-em-dia,coracao-em-dia,corpo-livre,exp-cume-coletivo,maratona,milhao-de-passos,passos-10k,semana-10k' end, null);
  perform pg_temp.chk('A3 bônus por nível = PDF: Trilha +100, Altitude +300, Cume +600, Lendário +1.000 (nenhuma medalha fora disso)',
    not exists (select 1 from private.achievement_catalog() where kind = 'medalha' and bonus <> case nivel when 1 then 100 when 2 then 300 when 3 then 600 when 4 then 1000 end)
    and (select count(*) from private.achievement_catalog() where kind = 'medalha' and nivel = 4) = 1, null);
  perform pg_temp.chk('A4 RLS ligada na tabela; paciente só lê (sem insert/update/delete); anon sem nada',
    (select relrowsecurity from pg_class where relname = 'expedition_achievements') and has_table_privilege('authenticated', 'public.expedition_achievements', 'select')
    and not has_table_privilege('authenticated', 'public.expedition_achievements', 'insert') and not has_table_privilege('authenticated', 'public.expedition_achievements', 'update')
    and not has_table_privilege('authenticated', 'public.expedition_achievements', 'delete') and not has_table_privilege('anon', 'public.expedition_achievements', 'select'), null);
  perform pg_temp.chk('A5 RPCs novas: SECURITY DEFINER, search_path fixo, anon sem execução, authenticated com',
    (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname in ('my_achievements','mark_achievements_seen','claim_expedition_day')
       and p.prosecdef and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')) = 3
    and not has_function_privilege('anon', 'public.my_achievements()', 'execute') and not has_function_privilege('anon', 'public.mark_achievements_seen(text[])', 'execute')
    and not has_function_privilege('anon', 'public.claim_expedition_day(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.my_achievements()', 'execute') and has_function_privilege('authenticated', 'public.mark_achievements_seen(text[])', 'execute'), null);
  perform pg_temp.chk('A6 funções privadas (award, métricas, catálogo) sem execução para authenticated e anon',
    not has_function_privilege('authenticated', 'private.expedition_award(uuid)', 'execute') and not has_function_privilege('anon', 'private.expedition_award(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'private.expedition_metrics(uuid)', 'execute') and not has_function_privilege('authenticated', 'private.achievement_catalog()', 'execute'), null);
  perform pg_temp.expect('A7 o banco recusa chave fora do catálogo', '23514', format('insert into public.expedition_achievements (patient_id, kind, key, nivel) values (%L, ''selo'', ''selo-inventado'', 0)', dani));
  perform pg_temp.expect('A8 o banco recusa medalha com nível trocado', '23514', format('insert into public.expedition_achievements (patient_id, kind, key, nivel, bonus_meters) values (%L, ''medalha'', ''sequencia-7'', 3, 100)', dani));

  ---------------------------------------------------------------- B) Ana: dia + cume + selos + medalha NA ORDEM, bônus fora do teto
  -- Ana: Primeira Trilha com 6 dias já cumpridos (600 m) + 6 dias passados com registro (sequência) + hoje 3 de 6 previstos (metade).
  insert into public.expedition_participants (expedition_id, patient_id, started_on) values (trilha, f_ana, today - 6) returning id into p_ana;
  insert into public.expedition_days (participant_id, patient_id, day, meters) select p_ana, f_ana, today - g, 100 from generate_series(1, 6) g;
  insert into public.activity_events (patient_id, type, created_at) select f_ana, 'meal_logged', pg_temp.at_brt(today - g, '12:00') from generate_series(1, 6) g;
  insert into public.meal_logs (patient_id, meal_id, consumed_on) select f_ana, m.id, today from public.meals m join public.nutrition_plans np on np.id = m.nutrition_plan_id
    where np.patient_id = f_ana order by m.order_index limit 3;
  perform pg_temp.as_user(ana);
  perform pg_temp.chk('B1 antes de confirmar: my_achievements vazio, altitude 600 (6 dias) e bônus 0', jsonb_array_length(public.my_achievements()->'items') = 0
    and (public.my_achievements()->'altitude'->>'total')::int = 600 and (public.my_achievements()->'altitude'->>'bonus')::int = 0, public.my_achievements()::text);
  r := public.claim_expedition_day(trilha);
  select string_agg(e->>'tipo', ',') into ev_types from jsonb_array_elements(r->'events') e;
  perform pg_temp.chk('B2 ordem dia → cume → selo → selo → medalha', ev_types = 'dia,cume,selo,selo,medalha', coalesce(ev_types, 'null') || ' · ' || left(r::text, 300));
  perform pg_temp.chk('B3 selos: Primeira Trilha e Primeira Escalada; medalha: 7 Dias Sem Falhar',
    r->'events'->2->>'id' = 'exp-primeira-trilha' and r->'events'->3->>'id' = 'marco-primeira-escalada' and r->'events'->4->>'id' = 'sequencia-7'
    and (r->'events'->2->>'data')::date = today, r::text);
  perform pg_temp.chk('B4 o dia: +100 m na expedição (600→700), cume no título e metros da Primeira Trilha',
    (r->'events'->0->>'dia')::int = 7 and (r->'events'->0->>'de')::int = 600 and (r->'events'->0->>'para')::int = 700 and r->'events'->1->>'titulo' = 'Primeira Trilha'
    and (r->'events'->1->>'metros')::int = 700 and (r->>'expedition_completed')::boolean, r::text);
  perform pg_temp.chk('B5 achievements da resposta = selos depois medalhas, com bônus só na medalha',
    jsonb_array_length(r->'achievements') = 3 and r->'achievements'->0->>'kind' = 'selo' and r->'achievements'->1->>'kind' = 'selo' and r->'achievements'->2->>'kind' = 'medalha'
    and (r->'achievements'->2->>'bonus_meters')::int = 100 and (r->'achievements'->0->>'bonus_meters')::int = 0, r->>'achievements');
  perform pg_temp.chk('B6 BÔNUS FORA DO TETO: o dia rendeu 100 m (gained), o bônus +100 m vem separado (bonus_gained), altitude 600 → 800',
    (r->>'gained')::int = 100 and (r->>'bonus_gained')::int = 100 and (r->>'altitude_from')::int = 600 and (r->>'altitude_to')::int = 800, r::text);
  perform pg_temp.su();
  perform pg_temp.chk('B7 expedition_days intacto: nenhum dia acima de 100 m e soma = 7 dias × 100 (o bônus não foi para lá)',
    (select max(meters) from public.expedition_days where patient_id = f_ana) = 100 and (select sum(meters) from public.expedition_days where patient_id = f_ana) = 700
    and (select sum(bonus_meters) from public.expedition_achievements where patient_id = f_ana) = 100, null);
  perform pg_temp.as_user(ana);
  perform pg_temp.chk('B8 hub e my_achievements mostram a altitude total 800 (700 de dias + 100 de bônus)', (public.my_expeditions_hub()->>'altitude')::int = 800
    and (public.my_achievements()->'altitude'->>'days')::int = 700 and (public.my_achievements()->'altitude'->>'bonus')::int = 100, public.my_achievements()->>'altitude');
  -- idempotência: confirmar de novo não duplica nada
  perform public.join_expedition(habito, 'solo');   -- 2ª subida ativa (Hábito 21) para provar o teto de 100 m/dia
  perform pg_temp.su();
  r := null;
  perform pg_temp.chk('B9 a Primeira Trilha ficou concluída (status gravado pelo claim)', (select status from public.expedition_participants where id = p_ana) = 'concluida', null);
  perform pg_temp.as_user(ana);
  r := public.claim_expedition_day(habito);
  perform pg_temp.chk('B10 2ª expedição no MESMO dia: dia entra (progresso), mas altitude não sobe (teto) e nada novo é concedido',
    (r->>'new')::boolean and (r->>'gained')::int = 0 and (r->>'bonus_gained')::int = 0 and (r->>'altitude_to')::int = 800 and jsonb_array_length(r->'achievements') = 0
    and (select string_agg(e->>'tipo', ',') from jsonb_array_elements(r->'events') e) = 'dia', r::text);
  r := public.claim_expedition_day(habito);
  perform pg_temp.chk('B11 confirmar de novo é idempotente: sem eventos, sem conquista nova, altitude igual', not (r->>'new')::boolean and jsonb_array_length(r->'events') = 0
    and jsonb_array_length(r->'achievements') = 0 and (r->>'altitude_to')::int = 800, r::text);
  perform pg_temp.su();
  perform pg_temp.chk('B12 só 3 conquistas gravadas para a Ana (2 selos e 1 medalha), sem duplicata', pg_temp.keys(f_ana) = 'exp-primeira-trilha,marco-primeira-escalada,sequencia-7'
    and (select count(*) from public.expedition_achievements where patient_id = f_ana) = 3, pg_temp.keys(f_ana));

  -- direto como dono: rodar a concessão de novo não muda nada
  perform private.expedition_award(f_ana); perform private.expedition_award(f_ana);
  perform pg_temp.chk('B13 award repetido (como dono) não duplica nem soma bônus em dobro', (select count(*) from public.expedition_achievements where patient_id = f_ana) = 3
    and private.expedition_altitude_bonus(f_ana) = 100 and private.expedition_altitude(f_ana) = 800, null);

  ---------------------------------------------------------------- C) visto_em, isolamento entre pacientes e clínicas
  perform pg_temp.as_user(ana);
  mm := public.my_achievements();
  perform pg_temp.chk('C1 my_achievements: 3 itens, todos sem visto_em; medal_animated_today = false; catálogo de 47 com 36 concedíveis',
    (mm->>'enabled')::boolean and jsonb_array_length(mm->'items') = 3 and not exists (select 1 from jsonb_array_elements(mm->'items') i where i->>'visto_em' is not null) and not (mm->>'medal_animated_today')::boolean
    and jsonb_array_length(mm->'catalog') = 47 and (select count(*) from jsonb_array_elements(mm->'catalog') c where (c->>'awardable')::boolean) = case when to_regclass('public.cordadas') is null then 36 else 39 end, left(mm::text, 200));
  perform pg_temp.chk('C2 progresso para a barra: 7 dias seguidos = 7 de 7 (cheia); 30 dias = 7 de 30; escaladas 1 de 5',
    mm->'progress'->'sequencia-7' = '[7,7]'::jsonb and mm->'progress'->'sequencia-30' = '[7,30]'::jsonb and mm->'progress'->'escalada-5' = '[1,5]'::jsonb, mm->>'progress');
  r := public.mark_achievements_seen(array['exp-primeira-trilha', 'sequencia-7', 'nao-existe']);
  perform pg_temp.chk('C3 marcar como visto: grava visto_em nas 2 que existem; a que não existe é ignorada', jsonb_array_length(r->'marked') = 2
    and (select count(*) from public.expedition_achievements where visto_em is not null) = 2, r::text);
  select visto_em into v_seen from public.expedition_achievements where key = 'sequencia-7';
  r := public.mark_achievements_seen(array['exp-primeira-trilha', 'sequencia-7']);
  perform pg_temp.chk('C4 marcar de novo é idempotente: nada novo e o visto_em original fica', jsonb_array_length(r->'marked') = 0
    and (select visto_em from public.expedition_achievements where key = 'sequencia-7') = v_seen, r::text);
  perform pg_temp.chk('C5 medal_animated_today vira true depois de ver a medalha (1 animada por dia)', (public.my_achievements()->>'medal_animated_today')::boolean, null);
  perform pg_temp.expect('C6 paciente não grava conquista direto', '42501', format('insert into public.expedition_achievements (patient_id, kind, key, nivel) values (%L, ''selo'', ''exp-natal'', 0)', f_ana));
  perform pg_temp.expect('C7 paciente não apaga nem altera conquista', '42501', 'update public.expedition_achievements set bonus_meters = 1000');
  perform pg_temp.expect('C8 paciente não chama a concessão', '42501', format('select private.expedition_award(%L)', f_ana));
  perform pg_temp.expect('C9 mais de 50 chaves recusado', '22023', format('select public.mark_achievements_seen(array(select ''x'' || g from generate_series(1, 51) g))'));
  perform pg_temp.su();

  perform pg_temp.as_user(bia);
  perform pg_temp.chk('C10 Bia (mesma clínica) não lê nenhuma conquista da Ana', (select count(*) from public.expedition_achievements) = 0 and jsonb_array_length(public.my_achievements()->'items') = 0, null);
  r := public.mark_achievements_seen(array['marco-primeira-escalada', 'exp-primeira-trilha', 'sequencia-7']);
  perform pg_temp.chk('C11 Bia não marca como visto o que é da Ana (mesmas chaves, outro paciente)', jsonb_array_length(r->'marked') = 0, r::text);
  perform pg_temp.su();
  perform pg_temp.chk('C12 a Ana continua com o visto_em dela (o selo que ela ainda não viu segue sem visto) e nenhuma linha mudou de dono', (select count(*) from public.expedition_achievements where patient_id = f_ana and visto_em is not null) = 2
    and (select visto_em from public.expedition_achievements where patient_id = f_ana and key = 'marco-primeira-escalada') is null
    and (select count(*) from public.expedition_achievements where patient_id <> f_ana) = 0, null);
  perform pg_temp.as_user(cris);
  perform pg_temp.chk('C13 Cris (outra clínica) também não lê nada da Ana', (select count(*) from public.expedition_achievements) = 0, null);
  perform pg_temp.su();
  perform pg_temp.as_user(ze);
  perform pg_temp.expect('C14 clínica sem Expedições: claim recusado, nada é concedido', '42501', format('select public.claim_expedition_day(%L)', trilha));
  perform pg_temp.chk('C15 e my_achievements dela volta enabled=false e vazio (sem vazar nada)', jsonb_array_length(public.my_achievements()->'items') = 0 and (public.my_achievements()->>'enabled')::boolean = false, null);
  perform pg_temp.su();

  ---------------------------------------------------------------- D) Bia: Mil Metros (só dias), Everest soma o bônus
  perform pg_temp.as_user(bia);
  perform public.join_expedition(habito, 'solo');
  perform pg_temp.su();
  -- os 86 dias antigos ficam numa subida antiga (abandonada) para não fechar a Hábito 21 de hoje
  insert into public.expedition_participants (expedition_id, patient_id, started_on, status, finished_at) values (recomeco, f_bia, today - 90, 'abandonada', now()) returning id into p_bia;
  insert into public.expedition_days (participant_id, patient_id, day, meters) select p_bia, f_bia, today - g, 100 from generate_series(1, 86) g;     -- 8.600 m
  insert into public.meal_logs (patient_id, meal_id, consumed_on) select f_bia, m.id, today from public.meals m join public.nutrition_plans np on np.id = m.nutrition_plan_id where np.patient_id = f_bia order by m.order_index limit 1;
  perform pg_temp.as_user(bia);
  r := public.claim_expedition_day(habito);
  perform pg_temp.chk('D1 Bia no 87º dia (8.700 m de dias): ganha Mil Metros (+100); Everest ainda não (8.800 total < 8.848)',
    r->'achievements'->0->>'key' = 'altitude-1000' and jsonb_array_length(r->'achievements') = 1 and (r->>'altitude_to')::int = 8800 and (r->>'gained')::int = 100 and (r->>'bonus_gained')::int = 100
    and (select max(meters) from public.expedition_days where patient_id = f_bia) = 100, r::text);
  perform pg_temp.su();
  insert into public.expedition_days (participant_id, patient_id, day, meters) values (p_bia, f_bia, today - 200, 100);  -- 88 dias = 8.800 m de dias; com o bônus 8.900
  perform private.expedition_award(f_bia);
  perform pg_temp.chk('D2 Everest conta a altitude TOTAL (8.800 m de dias < 8.848, mas 8.800 + 100 de bônus = 8.900 ≥ 8.848)', pg_temp.keys(f_bia) = 'altitude-1000,marco-everest'
    and private.expedition_altitude_days(f_bia) = 8800 and private.expedition_altitude(f_bia) = 8900, pg_temp.keys(f_bia));
  perform pg_temp.as_user(bia);
  perform pg_temp.chk('D3 hub da Bia: 8.900 m = nível Cume', public.my_expeditions_hub()->'level'->>'name' = 'Cume', public.my_expeditions_hub()->>'level');
  perform pg_temp.su();

  ---------------------------------------------------------------- E) Cris: Mil Metros NÃO soma bônus (regra: 10 dias cumpridos)
  perform pg_temp.as_user(cris);
  perform public.join_expedition(habito, 'solo');
  perform pg_temp.su();
  select id into p_cris from public.expedition_participants where patient_id = f_cris and status = 'ativa';
  insert into public.expedition_days (participant_id, patient_id, day, meters) select p_cris, f_cris, today - g, 100 from generate_series(1, 8) g;   -- 800 m de dias
  insert into public.expedition_achievements (patient_id, kind, key, nivel, bonus_meters) values
    (f_cris, 'medalha', 'sequencia-7', 1, 100), (f_cris, 'medalha', 'sequencia-30', 2, 300), (f_cris, 'medalha', 'sequencia-100', 3, 600);             -- 1.000 m de bônus
  insert into public.activity_events (patient_id, type) values (f_cris, 'meal_logged');
  perform pg_temp.as_user(cris);
  r := public.claim_expedition_day(habito);
  perform pg_temp.chk('E1 Cris: 900 m de dias + 1.000 m de bônus = 1.900 m; Mil Metros NÃO é concedido (só 9 dias cumpridos)', (r->>'altitude_to')::int = 1900 and (r->>'new')::boolean
    and jsonb_array_length(r->'achievements') = 0 and r->'level_to'->>'name' = 'Acampamento 2', r::text);
  perform pg_temp.su();
  insert into public.expedition_days (participant_id, patient_id, day, meters) values (p_cris, f_cris, today - 100, 100);
  perform private.expedition_award(f_cris);
  perform pg_temp.chk('E2 com o 10º dia cumprido (1.000 m de dias) o Mil Metros é concedido', exists (select 1 from public.expedition_achievements where patient_id = f_cris and key = 'altitude-1000'), null);

  ---------------------------------------------------------------- F) regras por dado (concessão direta como dono, com dados semeados)
  -- F1) sequências: Leo 366 dias seguidos; Mia 99; Nia 6
  insert into public.activity_events (patient_id, type, created_at) select p, 'meal_logged', pg_temp.at_brt(today - g, '12:00')
    from (values (leo, 365), (mia, 98), (nia, 5)) v(p, mx), generate_series(0, 400) g where g <= mx;
  perform private.expedition_award(leo); perform private.expedition_award(mia); perform private.expedition_award(nia);
  perform pg_temp.chk('F1 Leo (366 dias seguidos): 7, 30 e 100 dias + selo Um Ano Sem Falhar', pg_temp.keys(leo) = 'marco-um-ano-sem-falhar,sequencia-100,sequencia-30,sequencia-7', pg_temp.keys(leo));
  perform pg_temp.chk('F2 Mia (99 dias): 7 e 30, sem 100 e sem o selo de 365', pg_temp.keys(mia) = 'sequencia-30,sequencia-7', pg_temp.keys(mia));
  perform pg_temp.chk('F3 Nia (6 dias): nada (7 dias é o mínimo)', pg_temp.keys(nia) = '', pg_temp.keys(nia));
  perform pg_temp.chk('F4 bônus somado por nível: Leo = 100 + 300 + 600 = 1.000 m', private.expedition_altitude_bonus(leo) = 1000 and private.expedition_altitude(leo) = 1000, null);

  -- F2) treinos concluídos (Dani): 49 distintos (19 às 6:30, 2 às 7:30, 28 às 10h) + 10 só "started"
  for gi in 1..19 loop perform pg_temp.completed(dani, today - 3 * gi, '06:30'); end loop;
  for gi in 20..21 loop perform pg_temp.completed(dani, today - 3 * gi, '07:30'); end loop;
  for gi in 22..49 loop perform pg_temp.completed(dani, today - 3 * gi, '10:00'); end loop;
  insert into public.activity_events (patient_id, type, payload, created_at) select dani, 'workout_checked', jsonb_build_object('workoutId', gen_random_uuid()::text, 'action', 'started'), pg_temp.at_brt(today - 3 * g - 1, '10:00') from generate_series(60, 69) g;
  perform private.expedition_award(dani);
  perform pg_temp.chk('F5 49 treinos concluídos (10 "started" não contam; 21 antes das 8h mas só 19 antes das 7h): nada de Treino 50 nem Madrugador', pg_temp.keys(dani) = '', pg_temp.keys(dani));
  insert into public.activity_events (patient_id, type, payload, created_at) select dani, type, payload, created_at + interval '2 minutes' from public.activity_events
    where patient_id = dani and payload->>'action' = 'completed' order by created_at limit 2;       -- repetição do mesmo treino no mesmo dia
  perform private.expedition_award(dani);
  perform pg_temp.chk('F6 o mesmo treino no mesmo dia repetido conta 1 vez só (continua 49)', pg_temp.keys(dani) = '' and (private.expedition_metrics(dani)->>'treinos')::int = 49, private.expedition_metrics(dani)::text);
  perform pg_temp.completed(dani, today - 300, '06:30');
  r := private.expedition_award(dani);
  perform pg_temp.chk('F7 o 50º treino (e o 20º antes das 7h) concede 50 Treinos e Madrugador (+300 +300)', pg_temp.keys(dani) = 'madrugador,treino-50' and (r->>'bonus_meters')::int = 600, pg_temp.keys(dani));
  for gi in 101..150 loop perform pg_temp.completed(dani, today - 3 * gi, '10:00'); end loop;
  perform private.expedition_award(dani);
  perform pg_temp.chk('F8 100 treinos concluídos concede 100 Treinos (+600)', pg_temp.keys(dani) = 'madrugador,treino-100,treino-50', pg_temp.keys(dani));

  -- F3) Prato em Dia (Dani): 29 dias com 4 de 5 refeições (80%) + 5 dias com 3 de 5 (60%)
  insert into public.meal_logs (patient_id, meal_id, consumed_on) select dani, m.id, today - 1 - g from generate_series(1, 29) g,
    lateral (select m2.id from public.meals m2 join public.nutrition_plans np on np.id = m2.nutrition_plan_id where np.patient_id = dani order by m2.order_index limit 4) m;
  insert into public.meal_logs (patient_id, meal_id, consumed_on) select dani, m.id, today - 100 - g from generate_series(1, 5) g,
    lateral (select m2.id from public.meals m2 join public.nutrition_plans np on np.id = m2.nutrition_plan_id where np.patient_id = dani order by m2.order_index limit 3) m;
  perform private.expedition_award(dani);
  perform pg_temp.chk('F9 29 dias com 80% e 5 dias com 60%: ainda sem Prato em Dia', not exists (select 1 from public.expedition_achievements where patient_id = dani and key = 'prato-em-dia'), private.expedition_metrics(dani)::text);
  insert into public.meal_logs (patient_id, meal_id, consumed_on) select dani, m.id, today - 31 from (select m2.id from public.meals m2 join public.nutrition_plans np on np.id = m2.nutrition_plan_id where np.patient_id = dani order by m2.order_index limit 4) m;
  perform private.expedition_award(dani);
  perform pg_temp.chk('F10 o 30º dia com 80% concede Prato em Dia', exists (select 1 from public.expedition_achievements where patient_id = dani and key = 'prato-em-dia'), private.expedition_metrics(dani)::text);

  -- F4) Retorno em Dia (Dani): 2 no prazo + 1 atrasada + 1 de exames no prazo = ainda 2
  insert into public.care_milestones (patient_id, kind, status, due_on, done_at) values
    (dani, 'consult', 'done', today - 10, pg_temp.at_brt(today - 10, '10:00')), (dani, 'consult', 'done', today - 20, pg_temp.at_brt(today - 21, '10:00')),
    (dani, 'consult', 'done', today - 5, pg_temp.at_brt(today, '10:00')), (dani, 'exams', 'done', today - 9, pg_temp.at_brt(today - 9, '10:00')),
    (dani, 'consult', 'planned', today + 5, null);
  perform private.expedition_award(dani);
  perform pg_temp.chk('F11 2 retornos no prazo (1 atrasado, 1 de exames e 1 futuro não contam): sem Retorno em Dia', not exists (select 1 from public.expedition_achievements where patient_id = dani and key = 'retorno-em-dia'), null);
  insert into public.care_milestones (patient_id, kind, status, due_on, done_at) values (dani, 'consult', 'done', today - 3, pg_temp.at_brt(today - 3, '09:00'));
  perform private.expedition_award(dani);
  perform pg_temp.chk('F12 o 3º retorno no prazo concede Retorno em Dia', exists (select 1 from public.expedition_achievements where patient_id = dani and key = 'retorno-em-dia'), null);

  -- F5) 1 Ano de Vertexa (Dani)
  update public.patients set start_date = today - 364 where id = dani;
  perform private.expedition_award(dani);
  perform pg_temp.chk('F13 364 dias de acompanhamento: ainda sem o selo 1 Ano de Vertexa', not exists (select 1 from public.expedition_achievements where patient_id = dani and key = 'marco-um-ano-de-vertexa'), null);
  update public.patients set start_date = today - 365 where id = dani;
  perform private.expedition_award(dani);
  perform pg_temp.chk('F14 365 dias: concede 1 Ano de Vertexa', exists (select 1 from public.expedition_achievements where patient_id = dani and key = 'marco-um-ano-de-vertexa'), null);
  perform pg_temp.chk('F15 100 Medalhas é inalcançável hoje (24 no catálogo, 14 concedíveis): nunca concedido', not exists (select 1 from public.expedition_achievements where key = 'marco-cem-medalhas'), null);

  -- F6) escaladas e estações (Eli: 03/20 verão, 06/20 outono, 09/22 inverno, 09/23 primavera; Flo troca 03/20 por 03/21 = só 3 estações)
  insert into public.expedition_participants (expedition_id, patient_id, started_on, status, finished_at) values
    (recomeco, eli, '2026-03-13', 'concluida', pg_temp.at_brt('2026-03-20', '12:00')), (habito, eli, '2026-05-30', 'concluida', pg_temp.at_brt('2026-06-20', '12:00')),
    (expc, eli, '2026-08-20', 'concluida', pg_temp.at_brt('2026-09-22', '12:00')), (trilha, eli, '2026-09-16', 'concluida', pg_temp.at_brt('2026-09-23', '12:00')),
    (recomeco, flo, '2026-03-13', 'concluida', pg_temp.at_brt('2026-03-21', '12:00')), (habito, flo, '2026-05-30', 'concluida', pg_temp.at_brt('2026-06-20', '12:00')),
    (expc, flo, '2026-08-20', 'concluida', pg_temp.at_brt('2026-09-22', '12:00')), (trilha, flo, '2026-09-16', 'concluida', pg_temp.at_brt('2026-09-23', '12:00'));
  perform private.expedition_award(eli); perform private.expedition_award(flo);
  perform pg_temp.chk('F16 Eli (verão, outono, inverno e primavera): Quatro Estações + 4 selos de expedição + Primeira Escalada',
    pg_temp.keys(eli) = 'exp-expedicao-30,exp-habito-21,exp-primeira-trilha,exp-recomeco,marco-primeira-escalada,marco-quatro-estacoes', pg_temp.keys(eli));
  perform pg_temp.chk('F17 Flo (3 estações; 21/3 já é outono): sem Quatro Estações', pg_temp.keys(flo) = 'exp-expedicao-30,exp-habito-21,exp-primeira-trilha,exp-recomeco,marco-primeira-escalada', pg_temp.keys(flo));
  perform pg_temp.chk('F18 o selo leva a data da conclusão (Recomeço da Eli = 20/03/2026) e Escalada 5 ainda não (4 concluídas)',
    (select private.brt_date(conquistado_em) from public.expedition_achievements where patient_id = eli and key = 'exp-recomeco') = '2026-03-20' and pg_temp.keys(eli) not like '%escalada-5%', null);
  insert into public.expedition_participants (expedition_id, patient_id, started_on, status, finished_at) values (recomeco, eli, '2026-01-01', 'concluida', pg_temp.at_brt('2026-01-08', '12:00'));
  r := private.expedition_award(eli);
  perform pg_temp.chk('F19 5ª expedição concluída concede 5 Escaladas (+100) sem repetir selo; a data do selo Recomeço continua a primeira', (r->>'bonus_meters')::int = 100 and jsonb_array_length(r->'selos') = 0
    and (select count(*) from public.expedition_achievements where patient_id = eli and key = 'exp-recomeco') = 1
    and (select private.brt_date(conquistado_em) from public.expedition_achievements where patient_id = eli and key = 'exp-recomeco') = '2026-03-20', r::text);

  -- F7) Recomeço de Verdade: Gil (parou 20 dias, voltou e cumpre 21) · Hal (parou só 10) · Ivo (21 dias sem histórico antes)
  insert into public.activity_events (patient_id, type, created_at) select gil, 'meal_logged', pg_temp.at_brt(today - 60 + g, '12:00') from generate_series(0, 19) g;     -- hoje-60..hoje-41
  insert into public.activity_events (patient_id, type, created_at) select hal, 'meal_logged', pg_temp.at_brt(today - 50 + g, '12:00') from generate_series(0, 19) g;     -- hoje-50..hoje-31
  insert into public.activity_events (patient_id, type, created_at) select p, 'meal_logged', pg_temp.at_brt(today - g, '12:00') from (values (gil), (hal), (ivo)) v(p), generate_series(0, 20) g;  -- 21 dias seguidos até hoje
  perform private.expedition_award(gil); perform private.expedition_award(hal); perform private.expedition_award(ivo);
  perform pg_temp.chk('F20 Gil (parado 20 dias, depois 21 seguidos): Recomeço de Verdade (+600) e 7 dias', pg_temp.keys(gil) = 'recomeco-de-verdade,sequencia-7', pg_temp.keys(gil));
  perform pg_temp.chk('F21 Hal (parado só 10 dias): não é recomeço', pg_temp.keys(hal) = 'sequencia-7', pg_temp.keys(hal));
  perform pg_temp.chk('F22 Ivo (21 seguidos sem histórico de parada): não é recomeço', pg_temp.keys(ivo) = 'sequencia-7', pg_temp.keys(ivo));

  ---------------------------------------------------------------- G) nada concedido sem dado
  perform pg_temp.chk('G1 ninguém recebeu medalha de passos, mobilidade, água, coração, cordada nem o selo do Cume Coletivo (sem dado)',
    not exists (select 1 from public.expedition_achievements a join private.achievement_catalog() c on c.key = a.key and c.kind = a.kind where not c.awardable), null);
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
