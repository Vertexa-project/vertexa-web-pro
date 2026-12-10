-- Medição de desempenho da E2 (40 mil consultas, 3 mil pacientes, 4 mil itens na lista de espera). Uso: PROOF=scripts/c2570-e2-perf.sql SKIP_E7=1 SKIP_SVC=1 scripts/c2570-e2-sql-proof.sh [porta]  (as linhas PERF saem como WARNING)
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
-- próximo dia (BRT) com o dia da semana n (1 = segunda) a pelo menos 4 dias; horário t em BRT
create function pg_temp.dd(n int) returns date language sql as $$
  select d from (select (private.brt_date(now()) + 4 + ((n - extract(isodow from (private.brt_date(now()) + 4))::int + 7) % 7))::date as d) x $$;
create function pg_temp.at(n int, t time) returns timestamptz language sql as $$ select (pg_temp.dd(n) + t) at time zone 'America/Sao_Paulo' $$;
create function pg_temp.hhmm(p_ts timestamptz) returns text language sql as $$ select to_char(p_ts at time zone 'America/Sao_Paulo', 'HH24:MI') $$;
-- horários livres (HH:MI separados por vírgula) de um dia, como o usuário atual
create function pg_temp.times(p_service uuid, p_pro uuid, p_day date) returns text language sql as $$
  select coalesce(string_agg(pg_temp.hhmm((x ->> 'starts_at')::timestamptz), ',' order by (x ->> 'starts_at')::timestamptz), '')
    from jsonb_array_elements(public.my_agenda_slots(p_service, p_pro, p_day, p_day)) x $$;
create function pg_temp.settings(p_on boolean, p_mode text, p_min int, p_win int, p_cancel int, p_rem boolean, p_remh int, p_step int) returns void language sql as $$
  select public.ag_set_settings(pg_temp.f('c'), p_on, p_mode, p_min, p_win, p_cancel, p_rem, p_remh, p_step) $$;
create function pg_temp.n_appt(p_where text) returns bigint language plpgsql security definer as $$ declare n bigint; begin execute 'select count(*) from public.appointments where ' || p_where into n; return n; end $$;
grant execute on function pg_temp.dd(int), pg_temp.at(int, time), pg_temp.hhmm(timestamptz), pg_temp.times(uuid, uuid, date), pg_temp.settings(boolean, text, int, int, int, boolean, int, int), pg_temp.n_appt(text) to public;

-- ---------- Fixture ----------
do $t$
declare c uuid; c2 uuid; kk text; pid uuid; pro uuid; v_id uuid;
begin
  foreach kk in array array['owner','medico','nutri','recep','fin','gestor','estoq','other','pac','pac2','pacb','pac3','pac4','pac5','pac6'] loop
    insert into public.profiles (auth_user_id, full_name) values (gen_random_uuid(), 'U ' || kk) returning id into pid;
    insert into fx values ('prof_' || kk, pid);
  end loop;
  update public.profiles set full_name = 'Mariana Teste' where id = pg_temp.f('prof_pac');
  update public.profiles set full_name = 'Paciente Dois' where id = pg_temp.f('prof_pac2');
  update public.profiles set full_name = 'Dr Medico' where id = pg_temp.f('prof_medico');
  update public.profiles set full_name = 'Nutri Ana' where id = pg_temp.f('prof_nutri');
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
  select id into v_id from public.clinic_units where clinic_id = c and is_primary; insert into fx values ('u1', v_id);
  insert into public.clinic_units (clinic_id, name) values (c, 'Unidade Centro') returning id into v_id; insert into fx values ('u2', v_id);
  foreach kk in array array['pac','pac2','pac3','pac4','pac5','pac6'] loop
    insert into public.patients (profile_id, clinic_id) values (pg_temp.f('prof_' || kk), c) returning id into v_id; insert into fx values (replace(kk, 'pac', 'pat'), v_id);
  end loop;
  insert into public.patients (profile_id, clinic_id) values (pg_temp.f('prof_pacb'), c2) returning id into v_id; insert into fx values ('patb', v_id);
  insert into public.professional_patient_links (professional_id, patient_id) values (pg_temp.f('pro_medico'), pg_temp.f('pat'));
  insert into public.fin_services (clinic_id, name, category, default_price_cents) values (c, 'Consulta', 'consulta', 30000) returning id into v_id; insert into fx values ('s1', v_id);
  insert into public.fin_services (clinic_id, name, category, default_price_cents) values (c, 'Avaliação', 'avaliacao', 40000) returning id into v_id; insert into fx values ('s2', v_id);
  insert into public.fin_services (clinic_id, name, category, default_price_cents) values (c, 'Serviço só da equipe', 'procedimento', 1000) returning id into v_id; insert into fx values ('s3', v_id);
  insert into public.fin_services (clinic_id, name, category, default_price_cents) values (c2, 'Consulta B', 'consulta', 30000) returning id into v_id; insert into fx values ('sb', v_id);
end $t$;
-- o fixture usa 'pat' para a primeira paciente (pac → pat): chave "pat" já veio como replace('pac','pat')
select pg_temp.chk('Z0 fixture: clínica A com 2 unidades e 6 pacientes', (select count(*) = 2 from public.clinic_units where clinic_id = pg_temp.f('c')) and (select count(*) = 6 from public.patients where clinic_id = pg_temp.f('c')));


-- volume: 40 mil consultas, 3 mil pacientes, 4 mil itens na lista de espera (clínica A)
do $t$ declare c uuid := pg_temp.f('c'); pr uuid := pg_temp.f('pro_medico'); un uuid := pg_temp.f('u1'); sv uuid := pg_temp.f('s1'); pids uuid[]; i int;
begin
  insert into public.profiles (auth_user_id, full_name) select gen_random_uuid(), 'Paciente ' || g from generate_series(1, 3000) g;
  insert into public.patients (profile_id, clinic_id) select p.id, c from public.profiles p where p.full_name like 'Paciente %' and p.full_name not like 'Paciente Dois%' and not exists (select 1 from public.patients x where x.profile_id = p.id);
  select array_agg(id) into pids from public.patients where clinic_id = c;
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, service_id, unit_id)
    select c, pids[1 + (g % cardinality(pids))], pr, 'Consulta ' || g, now() - interval '400 days' + (g * interval '20 minutes'), now() - interval '400 days' + (g * interval '20 minutes') + interval '1 hour', 'consulta',
           (array['agendada','confirmada','realizada','faltou','cancelada_paciente'])[1 + g % 5], sv, un from generate_series(1, 40000) g;
  insert into public.ag_waitlist (clinic_id, patient_id, service_id, unit_id, preferred_days, preferred_period)
    select c, pids[1 + (g % cardinality(pids))], case when g % 3 = 0 then null else sv end, case when g % 4 = 0 then null else un end, case when g % 2 = 0 then '{}'::smallint[] else array[(1 + g % 7)::smallint] end, 'qualquer' from generate_series(1, 4000) g on conflict do nothing;
  analyze public.appointments; analyze public.ag_waitlist;
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, service_id, unit_id) values (c, pids[1], pr, 'ALVO', now() + interval '3 days', now() + interval '3 days 1 hour', 'consulta', 'agendada', sv, un);
end $t$;
select pg_temp.as_user('recep');
do $t$ declare t0 timestamptz; a uuid; r jsonb; c uuid := pg_temp.f('c'); begin
  select id into a from public.appointments where title = 'ALVO' and clinic_id = c;
  t0 := clock_timestamp(); r := public.ag_waitlist_list(c); raise warning 'PERF lista de espera (% itens): % ms', jsonb_array_length(r), round(extract(epoch from clock_timestamp() - t0) * 1000);
  t0 := clock_timestamp(); r := public.ag_waitlist_match(c, pg_temp.f('s1'), pg_temp.f('u1'), now() + interval '3 days'); raise warning 'PERF horario liberado -> lista (% itens): % ms', jsonb_array_length(r), round(extract(epoch from clock_timestamp() - t0) * 1000);
  t0 := clock_timestamp(); r := public.ag_set_situation(a, 'cancelada_profissional', 'teste'); raise warning 'PERF cancelar + lista (% itens): % ms', jsonb_array_length(r -> 'waitlist'), round(extract(epoch from clock_timestamp() - t0) * 1000);
  t0 := clock_timestamp(); r := public.ag_set_situation(a, 'confirmada'); raise warning 'PERF reativar: % ms', round(extract(epoch from clock_timestamp() - t0) * 1000);
  t0 := clock_timestamp(); r := public.ag_agenda_list(c, now() - interval '15 days', now() + interval '15 days'); raise warning 'PERF agenda do mes (% consultas): % ms', jsonb_array_length(r), round(extract(epoch from clock_timestamp() - t0) * 1000);
  t0 := clock_timestamp(); r := public.ag_appointment_history(a); raise warning 'PERF historico (% linhas): % ms', jsonb_array_length(r), round(extract(epoch from clock_timestamp() - t0) * 1000);
  t0 := clock_timestamp(); r := public.ag_waitlist_patients(c, 'Paciente 12'); raise warning 'PERF busca de paciente (% achados): % ms', jsonb_array_length(r), round(extract(epoch from clock_timestamp() - t0) * 1000);
  t0 := clock_timestamp(); r := public.ag_list_locations(c); raise warning 'PERF locais: % ms', round(extract(epoch from clock_timestamp() - t0) * 1000);
end $t$;
select pg_temp.su();
select 1, 0;
rollback;
