-- Prova SQL da Entrega 4 do cartão 2570 (teleconsulta). Roda em begin..rollback; a última consulta devolve "<n>|<falhas>".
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



create function pg_temp.tele_of(p_k text, p_appt text) returns jsonb language sql as $$
  select nullif(a -> 'tele', 'null'::jsonb) from jsonb_array_elements(public.my_agenda_list() -> 'appointments') a where (a ->> 'id')::uuid = pg_temp.f(p_appt) $$;
create function pg_temp.has_appt(p_appt text) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(public.my_agenda_list() -> 'appointments') a where (a ->> 'id')::uuid = pg_temp.f(p_appt)) $$;
create function pg_temp.room_of(p_appt text) returns text language sql security definer as $$ select room from public.appointment_tele_rooms where appointment_id = pg_temp.f(p_appt) $$;
grant execute on function pg_temp.tele_of(text, text), pg_temp.has_appt(text), pg_temp.room_of(text) to public;

-- ═════════ Fixture da teleconsulta
do $t$ declare c uuid := pg_temp.f('c'); c2 uuid := pg_temp.f('c2'); ut uuid; v uuid;
begin
  insert into public.clinic_units (clinic_id, name, is_telemedicine) values (c, 'Telemedicina', true) returning id into ut; insert into fx values ('ut', ut);
  -- A: telemedicina, começa em 20 min (janela aberta)
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, unit_id) values (c, pg_temp.f('pat'), pg_temp.f('pro_medico'), 'A', now() + interval '20 minutes', now() + interval '80 minutes', 'consulta', 'agendada', ut) returning id into v; insert into fx values ('A', v);
  -- B: telemedicina, daqui a 3 dias (janela ainda fechada)
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, unit_id) values (c, pg_temp.f('pat'), pg_temp.f('pro_medico'), 'B', now() + interval '3 days', now() + interval '3 days 1 hour', 'consulta', 'confirmada', ut) returning id into v; insert into fx values ('B', v);
  -- C: local comum (sem sala automática), começa em 31 min
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, unit_id) values (c, pg_temp.f('pat'), pg_temp.f('pro_nutri'), 'C', now() + interval '31 minutes', now() + interval '91 minutes', 'consulta', 'agendada', pg_temp.f('u1')) returning id into v; insert into fx values ('C', v);
  -- D: telemedicina que já terminou
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, unit_id) values (c, pg_temp.f('pat'), pg_temp.f('pro_owner'), 'D', now() - interval '65 minutes', now() - interval '5 minutes', 'consulta', 'confirmada', ut) returning id into v; insert into fx values ('D', v);
  -- E: telemedicina já nascida cancelada
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, unit_id) values (c, pg_temp.f('pat5'), pg_temp.f('pro_gestor'), 'E', now() + interval '25 minutes', now() + interval '85 minutes', 'consulta', 'cancelada_paciente', ut) returning id into v; insert into fx values ('E', v);
  -- F: telemedicina que será cancelada depois
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, unit_id) values (c, pg_temp.f('pat'), pg_temp.f('pro_medico'), 'F', now() + interval '100 minutes', now() + interval '160 minutes', 'consulta', 'agendada', ut) returning id into v; insert into fx values ('F', v);
  -- G: telemedicina de OUTRA paciente (pat2), aberta
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, unit_id) values (c, pg_temp.f('pat2'), pg_temp.f('pro_nutri'), 'G', now() + interval '5 minutes', now() + interval '25 minutes', 'consulta', 'agendada', ut) returning id into v; insert into fx values ('G', v);
  -- H: local comum que depois vira telemedicina
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, unit_id) values (c, pg_temp.f('pat'), pg_temp.f('pro_owner'), 'H', now() + interval '40 minutes', now() + interval '100 minutes', 'consulta', 'agendada', pg_temp.f('u1')) returning id into v; insert into fx values ('H', v);
  -- I (29 min) e J (31 min): bordas da janela
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, unit_id) values (c, pg_temp.f('pat3'), pg_temp.f('pro_fin'), 'I', now() + interval '29 minutes', now() + interval '89 minutes', 'consulta', 'agendada', ut) returning id into v; insert into fx values ('I', v);
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, unit_id) values (c, pg_temp.f('pat4'), pg_temp.f('pro_estoq'), 'J', now() + interval '31 minutes', now() + interval '91 minutes', 'consulta', 'agendada', ut) returning id into v; insert into fx values ('J', v);
  -- clínica B: telemedicina própria
  insert into public.clinic_units (clinic_id, name, is_telemedicine) values (c2, 'Tele B', true) returning id into v; insert into fx values ('utb', v);
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, unit_id) values (c2, pg_temp.f('patb'), pg_temp.f('pro_other'), 'K', now() + interval '10 minutes', now() + interval '50 minutes', 'consulta', 'agendada', v) returning id into v; insert into fx values ('K', v);
end $t$;

-- ═════════ R. Sala nasce no local de telemedicina
select pg_temp.chk('R1 consulta em local de telemedicina ganha a sala na criação (A, B, D, F, G, I, J)', (select count(*) = 7 from public.appointment_tele_rooms where appointment_id in (pg_temp.f('A'), pg_temp.f('B'), pg_temp.f('D'), pg_temp.f('F'), pg_temp.f('G'), pg_temp.f('I'), pg_temp.f('J'))));
select pg_temp.chk('R2 consulta em local comum não ganha sala (C, H)', (select count(*) = 0 from public.appointment_tele_rooms where appointment_id in (pg_temp.f('C'), pg_temp.f('H'))));
select pg_temp.chk('R3 consulta já nascida cancelada não ganha sala (E)', (select count(*) = 0 from public.appointment_tele_rooms where appointment_id = pg_temp.f('E')));
select pg_temp.chk('R4 nome da sala: vertexa- + 64 hexadecimais, todos diferentes', (select bool_and(room ~ '^vertexa-[0-9a-f]{64}$') and count(distinct room) = count(*) from public.appointment_tele_rooms));
select pg_temp.chk('R5 sala da clínica certa', (select clinic_id = pg_temp.f('c2') from public.appointment_tele_rooms where appointment_id = pg_temp.f('K')));
update public.appointments set unit_id = pg_temp.f('ut') where id = pg_temp.f('H');
select pg_temp.chk('R6 trocar o local para telemedicina gera a sala (H)', (select count(*) = 1 from public.appointment_tele_rooms where appointment_id = pg_temp.f('H') and origin = 'auto'));
create temp table room_before as select appointment_id, room from public.appointment_tele_rooms;
grant select on room_before to authenticated;
update public.appointments set unit_id = pg_temp.f('u1') where id = pg_temp.f('H'); update public.appointments set unit_id = pg_temp.f('ut') where id = pg_temp.f('H'); update public.appointments set notes = 'x' where id = pg_temp.f('A');
select pg_temp.chk('R7 mexer na consulta ou voltar ao local não troca o nome da sala', (select count(*) = 0 from public.appointment_tele_rooms r join room_before b using (appointment_id) where r.room <> b.room));
select pg_temp.chk('R8 a tabela das salas é fechada para a API (nem select, nem insert)', not has_table_privilege('authenticated', 'public.appointment_tele_rooms', 'select') and not has_table_privilege('authenticated', 'public.appointment_tele_rooms', 'insert')
  and not has_table_privilege('anon', 'public.appointment_tele_rooms', 'select') and (select relrowsecurity from pg_class where oid = 'public.appointment_tele_rooms'::regclass));

-- ═════════ E. Equipe: quem vê e gera
select pg_temp.as_user('recep');
select pg_temp.chk('E1 recepção vê o link da consulta online e a URL é do Jitsi', (select (public.ag_tele_room(pg_temp.f('A'), false) ->> 'url') = 'https://meet.jit.si/' || pg_temp.room_of('A')));
select pg_temp.chk('E2 recepção gera a sala de uma consulta em local comum (manual)', (select (public.ag_tele_room(pg_temp.f('C')) ->> 'origin') = 'manual' and pg_temp.room_of('C') ~ '^vertexa-[0-9a-f]{64}$'));
select pg_temp.chk('E3 gerar de novo devolve a mesma sala', (select (public.ag_tele_room(pg_temp.f('C')) ->> 'room') = pg_temp.room_of('C')));
select pg_temp.chk('E4 sem sala e sem pedir para criar: null', public.ag_tele_room(pg_temp.f('E'), false) is null);
select pg_temp.expect('E5 consulta cancelada não gera sala', '22023', format($q$select public.ag_tele_room(%L)$q$, pg_temp.f('E')), 'TELE_CANCELED');
select pg_temp.chk('E6 a lista de salas do período traz as consultas, sem o nome da sala', (select (x::text like '%' || pg_temp.f('A')::text || '%') and (x::text not like '%vertexa-%') from (select public.ag_tele_list(pg_temp.f('c'), now() - interval '1 day', now() + interval '5 days') x) q));
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.chk('E7 o profissional da consulta vê a sala', (public.ag_tele_room(pg_temp.f('A'), false) ->> 'url') is not null);
select pg_temp.su();
select pg_temp.as_user('owner');
select pg_temp.chk('E8 admin da clínica vê a sala', (public.ag_tele_room(pg_temp.f('A'), false) ->> 'url') is not null);
select pg_temp.su();
select pg_temp.as_user('gestor');
select pg_temp.chk('E9 gestor vê a sala', (public.ag_tele_room(pg_temp.f('A'), false) ->> 'url') is not null);
select pg_temp.su();
select pg_temp.as_user('nutri');
select pg_temp.expect('E10 profissional sem vínculo com o paciente nem com a consulta: forbidden', '42501', format($q$select public.ag_tele_room(%L, false)$q$, pg_temp.f('A')), 'forbidden');
select pg_temp.su();
select pg_temp.as_user('fin');
select pg_temp.expect('E11 financeiro: forbidden', '42501', format($q$select public.ag_tele_room(%L, false)$q$, pg_temp.f('A')), 'forbidden');
select pg_temp.expect('E12 financeiro não lista salas', '42501', format($q$select public.ag_tele_list(%L, now(), now() + interval '1 day')$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.su();
select pg_temp.as_user('estoq');
select pg_temp.expect('E13 estoque: forbidden', '42501', format($q$select public.ag_tele_room(%L, false)$q$, pg_temp.f('A')), 'forbidden');
select pg_temp.su();
select pg_temp.as_user('other');
select pg_temp.expect('E14 admin de OUTRA clínica: forbidden', '42501', format($q$select public.ag_tele_room(%L, false)$q$, pg_temp.f('A')), 'forbidden');
select pg_temp.expect('E15 admin de OUTRA clínica não lista salas desta', '42501', format($q$select public.ag_tele_list(%L, now(), now() + interval '1 day')$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.chk('E16 a outra clínica vê só a sala dela', (public.ag_tele_room(pg_temp.f('K'), false) ->> 'url') is not null);
select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.expect('E17 paciente não chama a função da equipe', '42501', format($q$select public.ag_tele_room(%L, false)$q$, pg_temp.f('A')), 'forbidden');
select pg_temp.su();
select pg_temp.expect('E18 anônimo sem permissão de execução', '42501', format($q$set local role anon; select public.ag_tele_room(%L, false)$q$, pg_temp.f('A')), 'permission denied');
select pg_temp.su();

-- ═════════ P. Paciente: só a própria sala, só na janela
select pg_temp.as_user('pac');
select pg_temp.chk('P1 consulta que começa em 20 min: janela aberta com o link', (pg_temp.tele_of('pac', 'A') ->> 'state') = 'open' and (pg_temp.tele_of('pac', 'A') ->> 'url') = 'https://meet.jit.si/' || pg_temp.room_of('A'));
select pg_temp.chk('P2 consulta em 3 dias: só "abre 30 min antes", sem link', (pg_temp.tele_of('pac', 'B') ->> 'state') = 'opens_later' and (pg_temp.tele_of('pac', 'B') ? 'url') is false and (pg_temp.tele_of('pac', 'B') ->> 'opens_at')::timestamptz = (select (a ->> 'starts_at')::timestamptz - interval '30 minutes' from jsonb_array_elements(public.my_agenda_list() -> 'appointments') a where (a ->> 'id')::uuid = pg_temp.f('B')));
select pg_temp.chk('P3 consulta em local comum com sala manual a 31 min: ainda fechada, sem link', (pg_temp.tele_of('pac', 'C') ->> 'state') = 'opens_later' and (pg_temp.tele_of('pac', 'C') ? 'url') is false);
select pg_temp.chk('P4 consulta que já terminou: sem cartão nem link', pg_temp.has_appt('D') and pg_temp.tele_of('pac', 'D') is null);
select pg_temp.chk('P5 consulta que virou telemedicina (H) ganha cartão', pg_temp.tele_of('pac', 'H') is not null);   -- H virou telemedicina (R6): tem sala
select pg_temp.chk('P6 o paciente não vê a consulta nem a sala de outra paciente', not pg_temp.has_appt('G') and not exists (select 1 from jsonb_array_elements(public.my_agenda_list() -> 'appointments') a where a::text like '%' || pg_temp.room_of('G') || '%'));
select pg_temp.chk('P7 o paciente não vê a sala de outra clínica', not pg_temp.has_appt('K'));
select pg_temp.chk('P8 a lista inteira só tem url dentro da janela (nenhum nome de sala de consulta fechada vaza)', not exists (
  select 1 from jsonb_array_elements(public.my_agenda_list() -> 'appointments') a where a::text like '%' || pg_temp.room_of('B') || '%' or a::text like '%' || pg_temp.room_of('C') || '%'));
select pg_temp.su();
select pg_temp.as_user('pac2');
select pg_temp.chk('P9 a outra paciente vê a sala dela (G), com link', (pg_temp.tele_of('pac2', 'G') ->> 'state') = 'open');
select pg_temp.chk('P10 e não vê as da primeira', not pg_temp.has_appt('A'));
select pg_temp.su();
select pg_temp.as_user('pac3');
select pg_temp.chk('P11 borda: 29 min antes já abre', (pg_temp.tele_of('pac3', 'I') ->> 'state') = 'open');
select pg_temp.su();
select pg_temp.as_user('pac4');
select pg_temp.chk('P12 borda: 31 min antes ainda não abre', (pg_temp.tele_of('pac4', 'J') ->> 'state') = 'opens_later' and (pg_temp.tele_of('pac4', 'J') ? 'url') is false);
select pg_temp.su();
select pg_temp.as_user('pac5');
select pg_temp.chk('P13 consulta cancelada (E) aparece sem teleconsulta', pg_temp.has_appt('E') and pg_temp.tele_of('pac5', 'E') is null);
select pg_temp.su();
select pg_temp.as_user('pacb');
select pg_temp.chk('P14 paciente da clínica B vê só a dela (K) e não vê nada da A', pg_temp.has_appt('K') and not pg_temp.has_appt('A') and not pg_temp.has_appt('G'));
select pg_temp.su();

-- ═════════ C. Cancelada, realizada e faltou não mostram link
update public.appointments set situation = 'cancelada_profissional' where id = pg_temp.f('F');
update public.appointments set situation = 'cancelada_paciente' where id = pg_temp.f('A');
select pg_temp.as_user('pac');
select pg_temp.chk('C1 cancelar a consulta tira o link do paciente (A, F)', pg_temp.tele_of('pac', 'A') is null and pg_temp.tele_of('pac', 'F') is null);
select pg_temp.su();
select pg_temp.as_user('recep');
select pg_temp.chk('C2 equipe: consulta cancelada não devolve sala nem link', public.ag_tele_room(pg_temp.f('A'), false) is null);
select pg_temp.chk('C3 a lista de salas do período ignora cancelada', (select x::text not like '%' || pg_temp.f('A')::text || '%' from (select public.ag_tele_list(pg_temp.f('c'), now() - interval '1 day', now() + interval '5 days') x) q));
select pg_temp.su();
update public.appointments set situation = 'agendada' where id = pg_temp.f('A');
select pg_temp.as_user('pac');
select pg_temp.chk('C4 reativar a consulta devolve a MESMA sala (o link combinado continua valendo)', (pg_temp.tele_of('pac', 'A') ->> 'url') = 'https://meet.jit.si/' || pg_temp.room_of('A'));
select pg_temp.su();
update public.appointments set situation = 'realizada' where id = pg_temp.f('A');
select pg_temp.as_user('pac');
select pg_temp.chk('C5 consulta marcada como realizada fecha o link', pg_temp.tele_of('pac', 'A') is null);
select pg_temp.su();
update public.appointments set clinic_id = clinic_id where id = pg_temp.f('A');

-- ═════════ X. Remoção em cascata e índice
delete from public.appointments where id = pg_temp.f('B');
select pg_temp.chk('X1 apagar a consulta apaga a sala', (select count(*) = 0 from public.appointment_tele_rooms where appointment_id = pg_temp.f('B')));
select pg_temp.chk('X2 índice por clínica existe', (select count(*) = 1 from pg_indexes where schemaname = 'public' and indexname = 'appointment_tele_rooms_clinic_idx'));

select name || ' => ' || coalesce(detail, '') as "FALHA" from tr where ok is not true;
select count(*), count(*) filter (where ok is not true) from tr;
rollback;
