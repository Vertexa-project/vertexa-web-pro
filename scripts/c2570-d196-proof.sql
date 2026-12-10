-- Prova SQL dos ajustes D196 do cartão 2570 (nome de quem pediu no relatório e na Agenda; descartar cancela e libera o horário; pb_get sem local sem disponibilidade). begin..rollback; a última consulta devolve "<n>|<falhas>".
-- Uso: scripts/c2570-d196-sql-proof.sh (aplica as migrações até 20261210180000, esta duas vezes).
begin;
create temp table tr (n serial, name text, ok boolean, detail text);
create temp table fx (k text primary key, v uuid);
grant all on tr, fx to authenticated, service_role, anon; grant usage, select on sequence tr_n_seq to authenticated, service_role, anon;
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

create function pg_temp.as_anon() returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', '{}', true); execute 'set local role anon'; end $$;
create function pg_temp.slots_at(p_slug text, p_service uuid, p_unit uuid, p_day date) returns text language sql as $$
  select coalesce(string_agg(pg_temp.hhmm((x ->> 'starts_at')::timestamptz), ',' order by (x ->> 'starts_at')::timestamptz), '')
    from jsonb_array_elements(public.pb_slots(p_slug, p_service, p_unit, p_day, p_day)) x $$;
create function pg_temp.book(p_slug text, p_service uuid, p_unit uuid, p_at timestamptz, p_name text, p_phone text, p_email text, p_key text, p_accept boolean default false, p_web text default null, p_birth date default date '1990-05-17') returns jsonb language sql as $$
  select public.pb_book(p_slug, p_service, p_unit, p_at, p_name, p_phone, p_email, p_birth, p_accept, p_key, p_web) $$;
create function pg_temp.q(p_sql text) returns bigint language plpgsql security definer as $$ declare n bigint; begin execute p_sql into n; return n; end $$;
grant execute on function pg_temp.as_anon(), pg_temp.slots_at(text, uuid, uuid, date), pg_temp.book(text, uuid, uuid, timestamptz, text, text, text, text, boolean, text, date), pg_temp.q(text) to public;

-- ---------- Fixture ----------
do $t$
declare c uuid; c2 uuid; kk text; pid uuid; pro uuid; v_id uuid;
begin
  foreach kk in array array['owner','medico','recep','fin','gestor','other','pac'] loop
    insert into public.profiles (auth_user_id, full_name) values (gen_random_uuid(), 'U ' || kk) returning id into pid;
    insert into fx values ('prof_' || kk, pid);
  end loop;
  update public.profiles set full_name = 'Mariana Teste', email = 'mariana@exemplo.com' where id = pg_temp.f('prof_pac');
  insert into public.clinics (name, owner_profile_id) values ('Clínica D196', pg_temp.f('prof_owner')) returning id into c;
  insert into public.clinics (name, owner_profile_id) values ('Clínica B', pg_temp.f('prof_other')) returning id into c2;
  insert into fx values ('c', c), ('c2', c2);
  foreach kk in array array['owner','medico','recep','fin','gestor'] loop
    insert into public.professionals (profile_id, clinic_id, clinic_role) values (pg_temp.f('prof_' || kk), c, case when kk = 'owner' then 'admin' end) returning id into pro;
    insert into fx values ('pro_' || kk, pro);
  end loop;
  insert into public.professionals (profile_id, clinic_id, clinic_role) values (pg_temp.f('prof_other'), c2, 'admin') returning id into pro; insert into fx values ('pro_other', pro);
  insert into public.clinic_staff_roles (clinic_id, professional_id, role) values (c, pg_temp.f('pro_recep'), 'recepcao'), (c, pg_temp.f('pro_fin'), 'financeiro'), (c, pg_temp.f('pro_gestor'), 'gestor');
  select id into v_id from public.clinic_units where clinic_id = c and is_primary; insert into fx values ('u1', v_id);
  update public.clinic_units set name = 'Consultório', address = 'Rua A, 10' where id = v_id;
  insert into public.clinic_units (clinic_id, name, is_telemedicine, online_booking) values (c, 'Telemedicina', true, true) returning id into v_id; insert into fx values ('u3', v_id);
  insert into public.clinic_units (clinic_id, name, is_telemedicine, online_booking) values (c, 'Telemedicina sem horário', true, true) returning id into v_id; insert into fx values ('u5', v_id);
  insert into public.clinic_units (clinic_id, name, is_telemedicine, online_booking) values (c, 'Online faixa desligada', true, true) returning id into v_id; insert into fx values ('u6', v_id);
  insert into public.clinic_units (clinic_id, name, is_telemedicine, online_booking) values (c, 'Online de outro profissional', true, true) returning id into v_id; insert into fx values ('u7', v_id);
  insert into public.clinic_units (clinic_id, name, is_telemedicine, online_booking) values (c, 'Online só da equipe', true, false) returning id into v_id; insert into fx values ('u8', v_id);
  insert into public.patients (profile_id, clinic_id) values (pg_temp.f('prof_pac'), c) returning id into v_id; insert into fx values ('pat', v_id);
  insert into public.fin_services (clinic_id, name, category, default_price_cents) values (c, 'Consulta', 'consulta', 30000) returning id into v_id; insert into fx values ('s1', v_id);
  insert into public.fin_services (clinic_id, name, category, default_price_cents) values (c, 'Só da equipe', 'consulta', 1000) returning id into v_id; insert into fx values ('s2', v_id);
  insert into public.ag_services (service_id, clinic_id, duration_min, online_enabled) values (pg_temp.f('s1'), c, 30, true), (pg_temp.f('s2'), c, 30, false);
  insert into public.ag_service_professionals (service_id, professional_id, clinic_id) values (pg_temp.f('s1'), pg_temp.f('pro_medico'), c), (pg_temp.f('s2'), pg_temp.f('pro_recep'), c);
  -- terça 09:00–12:00 sem local (= principal); quarta 12:00–14:00 na telemedicina; faixa DESLIGADA na u6; faixa do profissional que só atende serviço de equipe na u7; faixa na u8 (local fechado ao online)
  insert into public.ag_availability (clinic_id, professional_id, unit_id, weekday, start_time, end_time, is_active) values
    (c, pg_temp.f('pro_medico'), null, 2, '09:00', '12:00', true), (c, pg_temp.f('pro_medico'), pg_temp.f('u3'), 3, '12:00', '14:00', true),
    (c, pg_temp.f('pro_medico'), pg_temp.f('u6'), 4, '09:00', '10:00', false), (c, pg_temp.f('pro_recep'), pg_temp.f('u7'), 4, '09:00', '10:00', true),
    (c, pg_temp.f('pro_medico'), pg_temp.f('u8'), 5, '09:00', '10:00', true);
  insert into public.ag_settings (clinic_id, public_booking_enabled, public_slug) values (c, true, 'minha-clinica'), (c2, false, 'dra-ana');
end $t$;
select pg_temp.chk('Z0 fixture: 6 locais na clínica A', (select count(*) = 6 from public.clinic_units where clinic_id = pg_temp.f('c')));

-- ═════════ 3. pb_get: só locais com serviço online e disponibilidade configurada
select pg_temp.as_anon();
select pg_temp.chk('P1 a página lista só Consultório (faixa sem local = principal) e Telemedicina (faixa própria)',
  (select array_agg(x ->> 'name' order by x ->> 'name') = array['Consultório','Telemedicina'] from jsonb_array_elements(public.pb_get('minha-clinica') -> 'units') x),
  (select string_agg(x ->> 'name', ',') from jsonb_array_elements(public.pb_get('minha-clinica') -> 'units') x));
select pg_temp.chk('P2 local online sem nenhuma faixa NÃO aparece', not exists (select 1 from jsonb_array_elements(public.pb_get('minha-clinica') -> 'units') x where x ->> 'name' = 'Telemedicina sem horário'));
select pg_temp.chk('P3 faixa desligada, faixa de profissional de outro serviço e local fechado ao online NÃO aparecem',
  not exists (select 1 from jsonb_array_elements(public.pb_get('minha-clinica') -> 'units') x where x ->> 'name' in ('Online faixa desligada','Online de outro profissional','Online só da equipe')));
select pg_temp.chk('P4 tudo o que a página lista tem ao menos um horário livre no período (consistência com pb_slots)',
  (select bool_and(exists (select 1 from generate_series(0, 6) k where public.pb_slots('minha-clinica', pg_temp.f('s1'), (x ->> 'id')::uuid, pg_temp.dd(2) + k, pg_temp.dd(2) + k) <> '[]'::jsonb))
     from jsonb_array_elements(public.pb_get('minha-clinica') -> 'units') x));
select pg_temp.su();
-- faixa que passa a existir faz o local aparecer; faixa desligada faz sumir
insert into public.ag_availability (clinic_id, professional_id, unit_id, weekday, start_time, end_time) values (pg_temp.f('c'), pg_temp.f('pro_medico'), pg_temp.f('u5'), 5, '09:00', '10:00');
select pg_temp.as_anon();
select pg_temp.chk('P5 configurou disponibilidade na Telemedicina sem horário: ela passa a aparecer', exists (select 1 from jsonb_array_elements(public.pb_get('minha-clinica') -> 'units') x where x ->> 'name' = 'Telemedicina sem horário'));
select pg_temp.su();
update public.ag_availability set is_active = false where unit_id = pg_temp.f('u5');
select pg_temp.as_anon();
select pg_temp.chk('P6 desligou a faixa: some de novo', not exists (select 1 from jsonb_array_elements(public.pb_get('minha-clinica') -> 'units') x where x ->> 'name' = 'Telemedicina sem horário'));
select pg_temp.su();
update public.ag_service_professionals set professional_id = pg_temp.f('pro_recep') where service_id = pg_temp.f('s1');
select pg_temp.as_anon();
select pg_temp.chk('P7 o serviço online sem profissional com faixa no local: nenhum local aparece', jsonb_array_length(public.pb_get('minha-clinica') -> 'units') = 0);
select pg_temp.su();
update public.ag_service_professionals set professional_id = pg_temp.f('pro_medico') where service_id = pg_temp.f('s1');

-- ═════════ 1 e 2. Reservas pela página
select pg_temp.as_anon();
select pg_temp.expect('R0a reserva de Maria (consulta sem paciente)', null, format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Maria da Silva', '11988887777', 'maria.silva@exemplo.com', 'chave-r0a-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '09:00')));
select pg_temp.expect('R0b reserva de Joana (será descartada)', null, format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Joana do Pedido', '11977776666', 'joana@exemplo.com', 'chave-r0b-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '09:30')));
select pg_temp.chk('R0c os dois horários estão ocupados na página', pg_temp.slots_at('minha-clinica', pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.dd(2)) not like '%09:00%' and pg_temp.slots_at('minha-clinica', pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.dd(2)) not like '%09:30%');
select pg_temp.su();
insert into fx select 'ap_maria', appointment_id from public.ag_public_requests where idem_key = 'chave-r0a-0001';
insert into fx select 'ap_joana', appointment_id from public.ag_public_requests where idem_key = 'chave-r0b-0001';
-- consulta sem paciente e sem solicitante (marcada à mão) e consulta antiga realizada, com solicitante
insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation) values
  (pg_temp.f('c'), null, pg_temp.f('pro_medico'), 'sem nome', pg_temp.at(2, '11:00'), pg_temp.at(2, '11:30'), 'consulta', 'agendada');
insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation) values
  (pg_temp.f('c'), null, pg_temp.f('pro_medico'), 'Ana Antiga · Consulta', now() - interval '3 days', now() - interval '3 days' + interval '30 minutes', 'consulta', 'realizada');
insert into fx select 'ap_antiga', id from public.appointments where title = 'Ana Antiga · Consulta';
insert into public.ag_public_requests (clinic_id, appointment_id, name, phone, phone_key, email, email_key, birth_date, idem_key, status)
  values (pg_temp.f('c'), pg_temp.f('ap_antiga'), 'Ana Antiga Realizada', '11966665555', '11966665555', 'ana@exemplo.com', 'ana@exemplo.com', date '1985-01-01', 'chave-ana-0001', 'novo');

-- ═════════ 1. Nome de quem pediu no relatório e na Agenda
select pg_temp.as_user('recep');
select pg_temp.chk('N1 lista do relatório (planilha/CSV/PDF) mostra o nome de quem pediu, não "Paciente"',
  (select x ->> 'patient_name' from jsonb_array_elements(public.ag_report_list(pg_temp.f('c'), pg_temp.dd(2) - 1, pg_temp.dd(2) + 1) -> 'rows') x where x ->> 'id' = pg_temp.f('ap_maria')::text) = 'Maria da Silva');
select pg_temp.chk('N2 consulta sem paciente e sem solicitante segue "Paciente"',
  (select x ->> 'patient_name' from jsonb_array_elements(public.ag_report_list(pg_temp.f('c'), pg_temp.dd(2) - 1, pg_temp.dd(2) + 1) -> 'rows') x where x ->> 'id' = (select id::text from public.appointments where title = 'sem nome')) = 'Paciente');
select pg_temp.chk('N3 a Agenda (ag_agenda_list) traz o nome de quem pediu quando não há paciente ligado',
  (select x ->> 'patient_name' from jsonb_array_elements(public.ag_agenda_list(pg_temp.f('c'), now(), now() + interval '60 days')) x where x ->> 'id' = pg_temp.f('ap_maria')::text) = 'Maria da Silva');
select pg_temp.chk('N4 consulta marcada à mão sem paciente segue sem nome na Agenda',
  (select x -> 'patient_name' = 'null'::jsonb from jsonb_array_elements(public.ag_agenda_list(pg_temp.f('c'), now(), now() + interval '60 days')) x where x ->> 'title' = 'sem nome'));
select pg_temp.su();
select pg_temp.as_user('recep');
select pg_temp.expect('N5 Recepção liga Maria à paciente cadastrada', null, format($q$select public.ag_public_request_set(pg_temp.f('ap_maria'), 'cadastrado', %L)$q$, pg_temp.f('pat')));
select pg_temp.chk('N6 depois de ligada, o nome é o da paciente (o do cadastro manda)',
  (select x ->> 'patient_name' from jsonb_array_elements(public.ag_report_list(pg_temp.f('c'), pg_temp.dd(2) - 1, pg_temp.dd(2) + 1) -> 'rows') x where x ->> 'id' = pg_temp.f('ap_maria')::text) = 'Mariana Teste'
  and (select x ->> 'patient_name' from jsonb_array_elements(public.ag_agenda_list(pg_temp.f('c'), now(), now() + interval '60 days')) x where x ->> 'id' = pg_temp.f('ap_maria')::text) = 'Mariana Teste');
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.expect('N7 o profissional (sem acesso à agenda da Recepção) continua sem a lista do relatório', '42501', format($q$select public.ag_report_list(%L, current_date, current_date + 1)$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.su();

-- ═════════ 2. Descartar cancela a consulta e libera o horário
select pg_temp.as_user('recep');
create temp table sm as select public.ag_report_summary(pg_temp.f('c'), pg_temp.dd(2) - 1, pg_temp.dd(2) + 1) -> 'totals' t;
grant all on sm to public;
select pg_temp.as_user('fin');
select pg_temp.expect('D0a Financeiro não descarta', '42501', format($q$select public.ag_public_request_set(pg_temp.f('ap_joana'), 'descartado', null)$q$), 'forbidden');
select pg_temp.as_user('other');
select pg_temp.expect('D0b admin de outra clínica não descarta', '42501', format($q$select public.ag_public_request_set(pg_temp.f('ap_joana'), 'descartado', null)$q$), 'forbidden');
select pg_temp.su();
select pg_temp.chk('D0c os recusados não mexeram em nada: pedido novo e consulta agendada',
  (select r.status = 'novo' and a.situation = 'agendada' from public.ag_public_requests r join public.appointments a on a.id = r.appointment_id where r.idem_key = 'chave-r0b-0001'));
select pg_temp.as_user('recep');
create temp table res as select public.ag_public_request_set(pg_temp.f('ap_joana'), 'descartado', null) r;
grant all on res to public;
select pg_temp.chk('D1 a resposta avisa que a consulta foi cancelada', (select (r ->> 'appointment_canceled')::boolean and r ->> 'status' = 'descartado' from res));
select pg_temp.su();
select pg_temp.chk('D2 a consulta virou cancelada_profissional/desmarcado, cancelada pela equipe, e o pedido ficou descartado',
  (select a.situation = 'cancelada_profissional' and a.status = 'desmarcado' and a.canceled_by = 'equipe' and a.canceled_at is not null and r.status = 'descartado' and r.handled_by_profile_id = pg_temp.f('prof_recep')
     from public.appointments a join public.ag_public_requests r on r.appointment_id = a.id where a.id = pg_temp.f('ap_joana')));
select pg_temp.chk('D3 o histórico de situação registra agendada → cancelada_profissional por quem descartou, com o motivo',
  (select count(*) = 1 from public.ag_situation_log l where l.appointment_id = pg_temp.f('ap_joana') and l.from_situation = 'agendada' and l.to_situation = 'cancelada_profissional'
      and l.by_profile_id = pg_temp.f('prof_recep') and l.note like 'Pedido da página%'));
select pg_temp.as_anon();
select pg_temp.chk('D4 o horário de Joana voltou a ficar livre na página pública; o de Maria segue ocupado',
  pg_temp.slots_at('minha-clinica', pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.dd(2)) like '%09:30%' and pg_temp.slots_at('minha-clinica', pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.dd(2)) not like '%09:00%');
select pg_temp.expect('D5 outra pessoa consegue reservar o horário liberado', null, format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Pedro Novo Horário', '11955554444', 'pedro@exemplo.com', 'chave-d5-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '09:30')));
select pg_temp.su();
select pg_temp.as_user('recep');
select pg_temp.chk('D6 relatório: Joana saiu de "ainda vão acontecer" (Pedro entrou, total igual) e as canceladas pela equipe subiram 1',
  (select (public.ag_report_summary(pg_temp.f('c'), pg_temp.dd(2) - 1, pg_temp.dd(2) + 1) -> 'totals' ->> 'a_vir')::int = (sm.t ->> 'a_vir')::int
        and (public.ag_report_summary(pg_temp.f('c'), pg_temp.dd(2) - 1, pg_temp.dd(2) + 1) -> 'totals' ->> 'cancelada_profissional')::int = (sm.t ->> 'cancelada_profissional')::int + 1 from sm),
  (select (sm.t ->> 'a_vir') || '/' || (sm.t ->> 'cancelada_profissional') from sm));
select pg_temp.expect('D7 descartar de novo não dá erro nem cancela duas vezes', null, format($q$select public.ag_public_request_set(pg_temp.f('ap_joana'), 'descartado', null)$q$));
select pg_temp.su();
select pg_temp.chk('D8 só uma linha de histórico de cancelamento (idempotente)', (select count(*) = 1 from public.ag_situation_log l where l.appointment_id = pg_temp.f('ap_joana') and l.to_situation = 'cancelada_profissional'));
select pg_temp.as_user('gestor');
select pg_temp.expect('D9 consulta já realizada: descartar só marca o pedido, não cancela', null, format($q$select public.ag_public_request_set(pg_temp.f('ap_antiga'), 'descartado', null)$q$));
select pg_temp.su();
select pg_temp.chk('D10 a consulta realizada seguiu realizada', (select a.situation = 'realizada' and r.status = 'descartado' from public.appointments a join public.ag_public_requests r on r.appointment_id = a.id where a.id = pg_temp.f('ap_antiga')));
select pg_temp.as_user('recep');
select pg_temp.expect('D11 marcar como cadastrado (sem descartar) não cancela', null, format($q$select public.ag_public_request_set(pg_temp.f('ap_maria'), 'cadastrado', null)$q$));
select pg_temp.su();
select pg_temp.chk('D12 a consulta de Maria segue agendada', (select situation = 'agendada' from public.appointments where id = pg_temp.f('ap_maria')));

select name || ' => ' || coalesce(detail, '') as "FALHA" from tr where ok is not true;
select count(*), count(*) filter (where ok is not true) from tr;
rollback;
