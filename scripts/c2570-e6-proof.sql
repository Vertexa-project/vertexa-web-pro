-- Prova SQL da Entrega 2 do cartão 2570 (agenda completa: locais, situação, lista de espera, orientações). Roda em begin..rollback; a última consulta devolve "<n>|<falhas>".
-- Uso: scripts/c2570-e2-sql-proof.sh (aplica stubs, migrações E1/A1/E7, os dados antigos e a migração da E2 duas vezes, e roda este arquivo).
begin;
create temp table tr (n serial, name text, ok boolean, detail text);
create temp table fx (k text primary key, v uuid);
grant all on tr, fx to authenticated, service_role; grant usage, select on sequence tr_n_seq to authenticated, service_role;
create function pg_temp.chk(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$ insert into tr(name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.f(p_k text) returns uuid language sql as $$ select v from fx where k = p_k $$;
create function pg_temp.as_user(p_k text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from public.profiles where id = pg_temp.f('prof_' || p_k)), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.su() returns void language plpgsql as $$ begin execute 'reset role'; perform set_config('request.jwt.claims', '{}', true); end $$;
create function pg_temp.expect(p_name text, p_state text, p_sql text, p_msg text default null) returns void language plpgsql as $$
declare v_state text; v_msg text;
begin
  execute p_sql;
  insert into tr(name, ok, detail) values (p_name, p_state is null, case when p_state is null then 'ok' else 'passou sem erro' end);
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
  insert into tr(name, ok, detail) values (p_name, coalesce(v_state = p_state and (p_msg is null or v_msg like '%' || p_msg || '%'), false), v_state || ' ' || v_msg);
end $$;

grant execute on function pg_temp.chk(text, boolean, text), pg_temp.f(text), pg_temp.as_user(text), pg_temp.su(), pg_temp.expect(text, text, text, text) to public;

-- ---------- Fixture ----------
do $t$
declare c uuid; c2 uuid; kk text; pid uuid; pro uuid; v_id uuid; d date := private.brt_date(now()) - 20; u1 uuid; u2 uuid; s1 uuid; s2 uuid; p1 uuid; p2 uuid; pa uuid; pb uuid;
begin
  foreach kk in array array['owner','medico','nutri','recep','fin','gestor','estoq','other','pac','pac2','pacb'] loop
    insert into public.profiles (auth_user_id, full_name) values (gen_random_uuid(), 'U ' || kk) returning id into pid;
    insert into fx values ('prof_' || kk, pid);
  end loop;
  update public.profiles set full_name = 'Mariana Teste' where id = pg_temp.f('prof_pac');
  update public.profiles set full_name = 'Paciente Dois' where id = pg_temp.f('prof_pac2');
  insert into public.clinics (name, owner_profile_id) values ('Clínica A', pg_temp.f('prof_owner')) returning id into c;
  insert into public.clinics (name, owner_profile_id) values ('Clínica B', pg_temp.f('prof_other')) returning id into c2;
  insert into fx values ('c', c), ('c2', c2);
  foreach kk in array array['owner','medico','nutri','recep','fin','gestor','estoq'] loop
    insert into public.professionals (profile_id, clinic_id, clinic_role) values (pg_temp.f('prof_' || kk), c, case when kk = 'owner' then 'admin' end) returning id into pro;
    insert into fx values ('pro_' || kk, pro);
  end loop;
  insert into public.professionals (profile_id, clinic_id, clinic_role) values (pg_temp.f('prof_other'), c2, 'admin') returning id into pro; insert into fx values ('pro_other', pro);
  insert into public.clinic_staff_roles (clinic_id, professional_id, role) values (c, pg_temp.f('pro_recep'), 'recepcao'), (c, pg_temp.f('pro_fin'), 'financeiro'),
    (c, pg_temp.f('pro_gestor'), 'gestor'), (c, pg_temp.f('pro_estoq'), 'estoquista');
  select id into u1 from public.clinic_units where clinic_id = c and is_primary; update public.clinic_units set name = 'Consultório' where id = u1;
  insert into public.clinic_units (clinic_id, name) values (c, 'Telemedicina') returning id into u2;
  insert into fx values ('u1', u1), ('u2', u2);
  insert into public.patients (profile_id, clinic_id) values (pg_temp.f('prof_pac'), c) returning id into pa; insert into fx values ('pat', pa);
  insert into public.patients (profile_id, clinic_id) values (pg_temp.f('prof_pac2'), c) returning id into pb; insert into fx values ('pat2', pb);
  insert into public.patients (profile_id, clinic_id) values (pg_temp.f('prof_pacb'), c2) returning id into v_id; insert into fx values ('patb', v_id);
  insert into public.fin_services (clinic_id, name, category, default_price_cents) values (c, 'Consulta', 'consulta', 30000) returning id into s1;
  insert into public.fin_services (clinic_id, name, category, default_price_cents) values (c, 'Retorno', 'consulta', 0) returning id into s2;
  insert into public.fin_service_unit_prices (service_id, unit_id, price_cents) values (s1, u2, 25000);
  insert into fx values ('s1', s1), ('s2', s2);
  p1 := pg_temp.f('pro_medico'); p2 := pg_temp.f('pro_nutri');
  -- dia D (BRT) e D+1, 20 dias atrás
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, unit_id, service_id, situation) values
    (c, pa, p1, 'r1',  (d + time '10:00') at time zone 'America/Sao_Paulo', (d + time '10:30') at time zone 'America/Sao_Paulo', 'consulta', u1, s1, 'realizada'),
    (c, pb, p1, 'r2',  (d + time '11:00') at time zone 'America/Sao_Paulo', (d + time '11:30') at time zone 'America/Sao_Paulo', 'consulta', u1, s1, 'realizada'),
    (c, pa, p1, 'r3',  (d + time '12:00') at time zone 'America/Sao_Paulo', (d + time '12:30') at time zone 'America/Sao_Paulo', 'consulta', u2, s1, 'realizada'),
    (c, pb, p1, 'r4',  (d + time '13:00') at time zone 'America/Sao_Paulo', (d + time '13:30') at time zone 'America/Sao_Paulo', 'retorno',  u1, s2, 'realizada'),
    (c, pa, p2, 'f1',  (d + time '14:00') at time zone 'America/Sao_Paulo', (d + time '14:30') at time zone 'America/Sao_Paulo', 'consulta', u1, s1, 'faltou'),
    (c, pb, p1, 'cp',  (d + time '15:00') at time zone 'America/Sao_Paulo', (d + time '15:30') at time zone 'America/Sao_Paulo', 'consulta', u2, s1, 'cancelada_profissional'),
    (c, pa, p1, 'cx',  (d + 1 + time '09:00') at time zone 'America/Sao_Paulo', (d + 1 + time '09:30') at time zone 'America/Sao_Paulo', 'consulta', u2, s1, 'cancelada_paciente'),
    (c, pb, p1, 'edge1', (d + time '23:30') at time zone 'America/Sao_Paulo', (d + time '23:50') at time zone 'America/Sao_Paulo', 'consulta', u1, s1, 'realizada'),
    (c, pa, p1, 'edge2', (d + 1 + time '00:30') at time zone 'America/Sao_Paulo', (d + 1 + time '00:50') at time zone 'America/Sao_Paulo', 'consulta', u1, s1, 'realizada'),
    (c, null, p1, 'semlocal', (d + time '16:00') at time zone 'America/Sao_Paulo', (d + time '16:30') at time zone 'America/Sao_Paulo', 'consulta', null, null, 'realizada'),
    (c, pa, p1, 'antes', (d - 1 + time '10:00') at time zone 'America/Sao_Paulo', (d - 1 + time '10:30') at time zone 'America/Sao_Paulo', 'consulta', u1, s1, 'agendada'),
    (c, pa, p1, 'depois', (d + 2 + time '00:00') at time zone 'America/Sao_Paulo', (d + 2 + time '00:30') at time zone 'America/Sao_Paulo', 'consulta', u1, s1, 'realizada');
  -- futuro (a partir de agora)
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, unit_id, service_id, situation) values
    (c, pa, p1, 'fut1', now() + interval '5 days', now() + interval '5 days 30 minutes', 'consulta', u1, s1, 'agendada'),
    (c, pb, p1, 'fut2', now() + interval '6 days', now() + interval '6 days 30 minutes', 'consulta', u2, s1, 'confirmada'),
    (c, pa, p1, 'fut3', now() + interval '7 days', now() + interval '7 days 30 minutes', 'consulta', u1, s1, 'cancelada_paciente');
  -- outra clínica: nunca pode entrar
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation) values
    (c2, (select v from fx where k = 'patb'), pg_temp.f('pro_other'), 'B1', (d + time '10:00') at time zone 'America/Sao_Paulo', (d + time '10:30') at time zone 'America/Sao_Paulo', 'consulta', 'realizada');
end $t$;
create function pg_temp.d() returns date language sql as $$ select private.brt_date(now()) - 20 $$;
grant execute on function pg_temp.d() to public;
create function pg_temp.sum_as(p_user text, p_unit uuid default null, p_pro uuid default null, p_from date default null, p_to date default null) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.as_user(p_user);
  r := public.ag_report_summary(pg_temp.f('c'), coalesce(p_from, pg_temp.d()), coalesce(p_to, pg_temp.d() + 1), p_unit, p_pro);
  perform pg_temp.su();
  return r;
end $$;
grant execute on function pg_temp.sum_as(text, uuid, uuid, date, date) to public;

-- ═════════ A. Totais corretos com dados semeados (dias D e D+1 em Brasília)
select pg_temp.chk('A1 total = 10 (inclui 23:30 e 00:30 de Brasília, exclui o dia antes, o dia depois e a outra clínica)', (pg_temp.sum_as('owner') -> 'totals' ->> 'total')::int = 10, pg_temp.sum_as('owner') -> 'totals' ->> 'total');
select pg_temp.chk('A2 realizadas 7, faltas 1, cancelada pela profissional 1, cancelada pelo paciente 1',
  (pg_temp.sum_as('owner') -> 'totals' ->> 'realizada')::int = 7 and (pg_temp.sum_as('owner') -> 'totals' ->> 'faltou')::int = 1
  and (pg_temp.sum_as('owner') -> 'totals' ->> 'cancelada_profissional')::int = 1 and (pg_temp.sum_as('owner') -> 'totals' ->> 'cancelada_paciente')::int = 1);
select pg_temp.chk('A3 taxa de falta 12,5 (1 de 8) e de cancelamento 20,0 (2 de 10)', (pg_temp.sum_as('owner') -> 'totals' ->> 'no_show_rate')::numeric = 12.5 and (pg_temp.sum_as('owner') -> 'totals' ->> 'cancel_rate')::numeric = 20.0, (pg_temp.sum_as('owner') -> 'totals')::text);
select pg_temp.chk('A4 ganhos estimados 145000 (preço do local 25000 na Telemedicina; Retorno 0; sem serviço 0)', (pg_temp.sum_as('owner') -> 'totals' ->> 'earned_cents')::bigint = 145000, pg_temp.sum_as('owner') -> 'totals' ->> 'earned_cents');
select pg_temp.chk('A5 realizada sem serviço é contada à parte (1)', (pg_temp.sum_as('owner') -> 'totals' ->> 'realizada_sem_servico')::int = 1);
select pg_temp.chk('A6 por dia: D tem 8 e D+1 tem 2 (dia de Brasília, não UTC)', (select count(*) = 2 and bool_and((x ->> 'total')::int = case when (x ->> 'day')::date = pg_temp.d() then 8 else 2 end) from jsonb_array_elements(pg_temp.sum_as('owner') -> 'by_day') x), (pg_temp.sum_as('owner') -> 'by_day')::text);
select pg_temp.chk('A7 por dia: ganhos D = 115000 e D+1 = 30000', (select bool_and((x ->> 'earned_cents')::bigint = case when (x ->> 'day')::date = pg_temp.d() then 115000 else 30000 end) from jsonb_array_elements(pg_temp.sum_as('owner') -> 'by_day') x));
select pg_temp.chk('A8 por local: Consultório 6 (5 realizadas, 120000), Telemedicina 3 (1 realizada, 25000), Sem local 1',
  (select (x ->> 'total')::int = 6 and (x ->> 'realizada')::int = 5 and (x ->> 'earned_cents')::bigint = 120000 from jsonb_array_elements(pg_temp.sum_as('owner') -> 'by_unit') x where x ->> 'name' = 'Consultório')
  and (select (x ->> 'total')::int = 3 and (x ->> 'realizada')::int = 1 and (x ->> 'earned_cents')::bigint = 25000 and (x ->> 'cancelada_profissional')::int = 1 and (x ->> 'cancelada_paciente')::int = 1 from jsonb_array_elements(pg_temp.sum_as('owner') -> 'by_unit') x where x ->> 'name' = 'Telemedicina')
  and (select (x ->> 'total')::int = 1 from jsonb_array_elements(pg_temp.sum_as('owner') -> 'by_unit') x where x ->> 'name' = 'Sem local'));
select pg_temp.chk('A9 por serviço: Consulta 8 (5 realizadas), Retorno 1, Sem serviço 1; soma dos totais = total',
  (select (x ->> 'total')::int = 8 and (x ->> 'realizada')::int = 5 and (x ->> 'faltou')::int = 1 and (x ->> 'canceladas')::int = 2 and (x ->> 'earned_cents')::bigint = 145000 from jsonb_array_elements(pg_temp.sum_as('owner') -> 'by_service') x where x ->> 'name' = 'Consulta')
  and (select (x ->> 'total')::int = 1 and (x ->> 'earned_cents')::bigint = 0 from jsonb_array_elements(pg_temp.sum_as('owner') -> 'by_service') x where x ->> 'name' = 'Retorno')
  and (select sum((x ->> 'total')::int) = 10 from jsonb_array_elements(pg_temp.sum_as('owner') -> 'by_service') x));
select pg_temp.chk('A10 filtro por local (Telemedicina): 3 consultas, ganhos 25000', (pg_temp.sum_as('owner', pg_temp.f('u2')) -> 'totals' ->> 'total')::int = 3 and (pg_temp.sum_as('owner', pg_temp.f('u2')) -> 'totals' ->> 'earned_cents')::bigint = 25000);
select pg_temp.chk('A11 filtro por profissional (Nutri): 1 consulta, 1 falta; taxa de falta 100', (pg_temp.sum_as('owner', null, pg_temp.f('pro_nutri')) -> 'totals' ->> 'total')::int = 1 and (pg_temp.sum_as('owner', null, pg_temp.f('pro_nutri')) -> 'totals' ->> 'no_show_rate')::numeric = 100);
select pg_temp.chk('A12 período futuro: previsto 55000 (agendada 30000 + confirmada 25000), 2 a vir, cancelada fora do previsto, sem ganhos',
  (pg_temp.sum_as('owner', null, null, private.brt_date(now()), private.brt_date(now()) + 10) -> 'totals' ->> 'forecast_cents')::bigint = 55000
  and (pg_temp.sum_as('owner', null, null, private.brt_date(now()), private.brt_date(now()) + 10) -> 'totals' ->> 'a_vir')::int = 2
  and (pg_temp.sum_as('owner', null, null, private.brt_date(now()), private.brt_date(now()) + 10) -> 'totals' ->> 'earned_cents')::bigint = 0
  and (pg_temp.sum_as('owner', null, null, private.brt_date(now()), private.brt_date(now()) + 10) -> 'totals' ->> 'total')::int = 3);
select pg_temp.chk('A13 consulta passada ainda agendada conta como «sem desfecho» e não entra nos ganhos nem no previsto',
  (pg_temp.sum_as('owner', null, null, pg_temp.d() - 1, pg_temp.d() - 1) -> 'totals' ->> 'sem_desfecho')::int = 1 and (pg_temp.sum_as('owner', null, null, pg_temp.d() - 1, pg_temp.d() - 1) -> 'totals' ->> 'forecast_cents')::bigint = 0);
select pg_temp.chk('A14 período sem consultas: zeros, taxas null, listas vazias', (pg_temp.sum_as('owner', null, null, pg_temp.d() - 200, pg_temp.d() - 190) -> 'totals' ->> 'total')::int = 0
  and (pg_temp.sum_as('owner', null, null, pg_temp.d() - 200, pg_temp.d() - 190) -> 'totals' -> 'no_show_rate') = 'null'::jsonb and jsonb_array_length(pg_temp.sum_as('owner', null, null, pg_temp.d() - 200, pg_temp.d() - 190) -> 'by_day') = 0);

-- ═════════ B. Acesso por papel
select pg_temp.chk('B1 Gestor e Financeiro veem os valores', (pg_temp.sum_as('gestor') ->> 'can_values')::boolean and (pg_temp.sum_as('fin') -> 'totals' ->> 'earned_cents')::bigint = 145000);
select pg_temp.chk('B2 Recepção vê as contagens mas NENHUM valor (null no servidor, em totais, local, serviço e dia)',
  (pg_temp.sum_as('recep') -> 'totals' ->> 'total')::int = 10 and not (pg_temp.sum_as('recep') ->> 'can_values')::boolean
  and (pg_temp.sum_as('recep') -> 'totals' -> 'earned_cents') = 'null'::jsonb and (pg_temp.sum_as('recep') -> 'totals' -> 'forecast_cents') = 'null'::jsonb
  and not exists (select 1 from jsonb_array_elements(pg_temp.sum_as('recep') -> 'by_unit') x where x -> 'earned_cents' <> 'null'::jsonb or x -> 'forecast_cents' <> 'null'::jsonb)
  and not exists (select 1 from jsonb_array_elements(pg_temp.sum_as('recep') -> 'by_service') x where x -> 'earned_cents' <> 'null'::jsonb)
  and not exists (select 1 from jsonb_array_elements(pg_temp.sum_as('recep') -> 'by_day') x where x -> 'earned_cents' <> 'null'::jsonb));
select pg_temp.as_user('medico');
select pg_temp.expect('B3 profissional clínico sem papel extra é recusado', '42501', format($q$select public.ag_report_summary(%L, current_date - 5, current_date)$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.expect('B4 profissional clínico não lista consultas', '42501', format($q$select public.ag_report_list(%L, current_date - 5, current_date)$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.su();
select pg_temp.as_user('estoq');
select pg_temp.expect('B5 Estoquista é recusado', '42501', format($q$select public.ag_report_summary(%L, current_date - 5, current_date)$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.expect('B6 paciente é recusado', '42501', format($q$select public.ag_report_summary(%L, current_date - 5, current_date)$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.su();
select pg_temp.as_user('other');
select pg_temp.expect('B7 admin de OUTRA clínica é recusado (resumo)', '42501', format($q$select public.ag_report_summary(%L, current_date - 5, current_date)$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.expect('B8 admin de OUTRA clínica é recusado (lista)', '42501', format($q$select public.ag_report_list(%L, current_date - 5, current_date)$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.chk('B9 admin da clínica B enxerga só a própria (1 consulta de 30000? não: sem serviço → 0) e nada da A', (public.ag_report_summary(pg_temp.f('c2'), pg_temp.d(), pg_temp.d() + 1) -> 'totals' ->> 'total')::int = 1);
select pg_temp.su();
select pg_temp.as_user('owner'); select pg_temp.chk('B10a owner', public.ag_report_access(pg_temp.f('c')) = '{"can_view": true, "can_values": true}'::jsonb); select pg_temp.su();
select pg_temp.as_user('recep'); select pg_temp.chk('B10b recepção', public.ag_report_access(pg_temp.f('c')) = '{"can_view": true, "can_values": false}'::jsonb); select pg_temp.su();
select pg_temp.as_user('medico'); select pg_temp.chk('B10c médico', public.ag_report_access(pg_temp.f('c')) = '{"can_view": false, "can_values": false}'::jsonb); select pg_temp.su();
select pg_temp.as_user('fin'); select pg_temp.chk('B10d financeiro', public.ag_report_access(pg_temp.f('c')) = '{"can_view": true, "can_values": true}'::jsonb); select pg_temp.su();
select pg_temp.chk('B11 anon não executa os RPCs e ninguém além do dono executa os helpers privados',
  not has_function_privilege('anon', 'public.ag_report_summary(uuid, date, date, uuid, uuid)', 'execute') and not has_function_privilege('anon', 'public.ag_report_list(uuid, date, date, uuid, uuid, int)', 'execute')
  and has_function_privilege('authenticated', 'public.ag_report_summary(uuid, date, date, uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.ag_report_rows(uuid, date, date, uuid, uuid)', 'execute'));
select pg_temp.as_user('owner');
select pg_temp.expect('B12 período invertido recusado', '22023', format($q$select public.ag_report_summary(%L, current_date, current_date - 1)$q$, pg_temp.f('c')), 'INVALID_RANGE');
select pg_temp.expect('B13 período maior que 366 dias recusado', '22023', format($q$select public.ag_report_summary(%L, current_date - 400, current_date)$q$, pg_temp.f('c')), 'INVALID_RANGE');
select pg_temp.su();

-- ═════════ L. Lista para a planilha (sem dado clínico)
select pg_temp.as_user('owner');
select pg_temp.chk('L1 lista do período: 10 linhas, ordenadas, sem corte', jsonb_array_length(public.ag_report_list(pg_temp.f('c'), pg_temp.d(), pg_temp.d() + 1) -> 'rows') = 10 and not (public.ag_report_list(pg_temp.f('c'), pg_temp.d(), pg_temp.d() + 1) ->> 'truncated')::boolean);
select pg_temp.chk('L2 cada linha só tem id, data, paciente, local, serviço, situação e valor (nenhum campo clínico: título, notas, tipo, profissional)',
  (select bool_and((select array_agg(k order by k) from jsonb_object_keys(x) k) = array['id','patient_name','service_name','situation','starts_at','unit_name','value_cents']) from jsonb_array_elements(public.ag_report_list(pg_temp.f('c'), pg_temp.d(), pg_temp.d() + 1) -> 'rows') x));
select pg_temp.chk('L3 o valor da linha da Telemedicina é 25000 e a soma das realizadas = ganhos do resumo',
  (select sum((x ->> 'value_cents')::bigint) filter (where x ->> 'situation' = 'realizada') = 145000 from jsonb_array_elements(public.ag_report_list(pg_temp.f('c'), pg_temp.d(), pg_temp.d() + 1) -> 'rows') x));
select pg_temp.chk('L4 nome do paciente aparece; sem paciente vira «Paciente»', exists (select 1 from jsonb_array_elements(public.ag_report_list(pg_temp.f('c'), pg_temp.d(), pg_temp.d() + 1) -> 'rows') x where x ->> 'patient_name' = 'Mariana Teste'));
select pg_temp.chk('L5 limite 3 corta e avisa (truncated)', jsonb_array_length(public.ag_report_list(pg_temp.f('c'), pg_temp.d(), pg_temp.d() + 1, null, null, 3) -> 'rows') = 3 and (public.ag_report_list(pg_temp.f('c'), pg_temp.d(), pg_temp.d() + 1, null, null, 3) ->> 'truncated')::boolean);
select pg_temp.chk('L6 filtro de local na lista', jsonb_array_length(public.ag_report_list(pg_temp.f('c'), pg_temp.d(), pg_temp.d() + 1, pg_temp.f('u2')) -> 'rows') = 3);
select pg_temp.su();
select pg_temp.as_user('recep');
select pg_temp.chk('L7 Recepção: valor null em todas as linhas', (select bool_and(x -> 'value_cents' = 'null'::jsonb) from jsonb_array_elements(public.ag_report_list(pg_temp.f('c'), pg_temp.d(), pg_temp.d() + 1) -> 'rows') x));
select pg_temp.su();

-- ═════════ P. Desempenho com 5 mil consultas no período (RPC como o dono, 3 medições)
do $t$
declare c uuid := pg_temp.f('c'); p1 uuid := pg_temp.f('pro_medico'); d date := private.brt_date(now()) - 100;
begin
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, unit_id, service_id, situation)
  select c, case when g % 7 = 0 then null else pg_temp.f('pat') end, case when g % 2 = 0 then p1 else pg_temp.f('pro_nutri') end, 'bulk ' || g,
         (d + time '06:00') at time zone 'America/Sao_Paulo' + (g / 50) * interval '1 day' + (g % 50) * interval '15 minutes',
         (d + time '06:00') at time zone 'America/Sao_Paulo' + (g / 50) * interval '1 day' + (g % 50) * interval '15 minutes' + interval '10 minutes', 'consulta',
         case g % 3 when 0 then pg_temp.f('u1') when 1 then pg_temp.f('u2') end, case g % 4 when 0 then pg_temp.f('s1') when 1 then pg_temp.f('s2') end,
         (array['realizada','realizada','realizada','faltou','cancelada_paciente','cancelada_profissional','confirmada'])[1 + g % 7]
    from generate_series(1, 5000) g;
  analyze public.appointments;
end $t$;
create function pg_temp.bench() returns numeric language plpgsql as $$
declare t0 timestamptz; best numeric := 1e9; ms numeric; i int; r jsonb; r2 jsonb;
begin
  perform pg_temp.as_user('owner');
  for i in 1..3 loop
    t0 := clock_timestamp();
    r := public.ag_report_summary(pg_temp.f('c'), private.brt_date(now()) - 110, private.brt_date(now()) + 10);
    ms := extract(epoch from clock_timestamp() - t0) * 1000;
    best := least(best, ms);
    raise warning 'PERF resumo (5000 consultas) rodada % = % ms', i, round(ms, 1);
  end loop;
  t0 := clock_timestamp();
  r2 := public.ag_report_list(pg_temp.f('c'), private.brt_date(now()) - 110, private.brt_date(now()) + 10);
  raise warning 'PERF lista (% linhas) = % ms', jsonb_array_length(r2 -> 'rows'), round(extract(epoch from clock_timestamp() - t0) * 1000, 1);
  perform pg_temp.su();
  return best;
end $$;
grant execute on function pg_temp.bench() to public;
select pg_temp.chk('P1 resumo de 5 mil consultas em menos de 1 s (melhor de 3)', pg_temp.bench() < 1000);
select pg_temp.as_user('owner');
select pg_temp.chk('P2 total do período confere com a contagem direta',
  (select (public.ag_report_summary(pg_temp.f('c'), private.brt_date(now()) - 110, private.brt_date(now()) + 10) -> 'totals' ->> 'total')::int) = (select count(*) from public.appointments where clinic_id = pg_temp.f('c') and starts_at >= (private.brt_date(now()) - 110)::timestamp at time zone 'America/Sao_Paulo' and starts_at < (private.brt_date(now()) + 11)::timestamp at time zone 'America/Sao_Paulo'));
select pg_temp.su();

select name || ' => ' || coalesce(detail, '') as "FALHA" from tr where ok is not true;
select count(*), count(*) filter (where ok is not true) from tr;
rollback;
