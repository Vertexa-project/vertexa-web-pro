-- Prova SQL da Entrega 3 do cartão 2570 (página pública de agendamento para paciente novo). Roda em begin..rollback; a última consulta devolve "<n>|<falhas>".
-- Uso: scripts/c2570-e3-sql-proof.sh (aplica stubs, E1/A1/E7/E2 e a migração da E3 duas vezes, e roda este arquivo).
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
  foreach kk in array array['owner','medico','recep','fin','gestor','other','pac','pac2','pac3','pac4','pacb'] loop
    insert into public.profiles (auth_user_id, full_name) values (gen_random_uuid(), 'U ' || kk) returning id into pid;
    insert into fx values ('prof_' || kk, pid);
  end loop;
  update public.profiles set full_name = 'Mariana Teste', email = 'Mariana@Exemplo.com' where id = pg_temp.f('prof_pac');
  update public.profiles set full_name = 'Duplicada Um', email = 'dup@exemplo.com' where id = pg_temp.f('prof_pac2');
  update public.profiles set full_name = 'Duplicada Dois', email = 'dup@exemplo.com' where id = pg_temp.f('prof_pac3');
  update public.profiles set full_name = 'Paciente Importada', email = null where id = pg_temp.f('prof_pac4');
  update public.profiles set full_name = 'Paciente da Clínica B', email = 'outra@exemplo.com' where id = pg_temp.f('prof_pacb');
  update public.profiles set full_name = 'Dr Medico' where id = pg_temp.f('prof_medico');
  insert into public.clinics (name, owner_profile_id) values ('Clínica Ação & Saúde', pg_temp.f('prof_owner')) returning id into c;
  insert into public.clinics (name, owner_profile_id) values ('Clínica B', pg_temp.f('prof_other')) returning id into c2;
  insert into fx values ('c', c), ('c2', c2);
  foreach kk in array array['owner','medico','recep','fin','gestor'] loop
    insert into public.professionals (profile_id, clinic_id, clinic_role) values (pg_temp.f('prof_' || kk), c, case when kk = 'owner' then 'admin' end) returning id into pro;
    insert into fx values ('pro_' || kk, pro);
  end loop;
  insert into public.professionals (profile_id, clinic_id, clinic_role) values (pg_temp.f('prof_other'), c2, 'admin') returning id into pro; insert into fx values ('pro_other', pro);
  insert into public.clinic_staff_roles (clinic_id, professional_id, role) values (c, pg_temp.f('pro_recep'), 'recepcao'), (c, pg_temp.f('pro_fin'), 'financeiro'), (c, pg_temp.f('pro_gestor'), 'gestor');
  select id into v_id from public.clinic_units where clinic_id = c and is_primary; insert into fx values ('u1', v_id);
  update public.clinic_units set address = 'Rua A, 10', name = 'Consultório' where id = v_id;
  insert into public.clinic_units (clinic_id, name, address, online_booking) values (c, 'Unidade só da equipe', 'Rua B, 20', false) returning id into v_id; insert into fx values ('u2', v_id);
  insert into public.clinic_units (clinic_id, name, is_telemedicine, online_booking) values (c, 'Telemedicina', true, true) returning id into v_id; insert into fx values ('u3', v_id);
  insert into public.clinic_units (clinic_id, name, address, is_active) values (c, 'Unidade fechada', 'Rua C, 30', false) returning id into v_id; insert into fx values ('u4', v_id);
  select id into v_id from public.clinic_units where clinic_id = c2 and is_primary; insert into fx values ('u1b', v_id);
  foreach kk in array array['pac','pac2','pac3','pac4'] loop
    insert into public.patients (profile_id, clinic_id) values (pg_temp.f('prof_' || kk), c) returning id into v_id; insert into fx values (replace(kk, 'pac', 'pat'), v_id);
  end loop;
  insert into public.patients (profile_id, clinic_id) values (pg_temp.f('prof_pacb'), c2) returning id into v_id; insert into fx values ('patb', v_id);
  insert into public.patient_import_origin (patient_id, clinic_id, phone, phone_key) values (pg_temp.f('pat4'), c, '(11) 99999-8888', '11999998888');
  insert into public.fin_services (clinic_id, name, category, default_price_cents) values (c, 'Consulta', 'consulta', 30000) returning id into v_id; insert into fx values ('s1', v_id);
  insert into public.fin_services (clinic_id, name, category, default_price_cents) values (c, 'Só da equipe', 'consulta', 1000) returning id into v_id; insert into fx values ('s2', v_id);
  insert into public.fin_services (clinic_id, name, category, default_price_cents) values (c, 'Sem profissional', 'consulta', 1000) returning id into v_id; insert into fx values ('s3', v_id);
  insert into public.fin_services (clinic_id, name, category, default_price_cents, is_active) values (c, 'Serviço inativo', 'consulta', 1000, false) returning id into v_id; insert into fx values ('s4', v_id);
  insert into public.fin_services (clinic_id, name, category, default_price_cents) values (c2, 'Consulta B', 'consulta', 1000) returning id into v_id; insert into fx values ('sb', v_id);
  insert into public.ag_services (service_id, clinic_id, duration_min, online_enabled) values (pg_temp.f('s1'), c, 30, true), (pg_temp.f('s2'), c, 30, false), (pg_temp.f('s3'), c, 30, true), (pg_temp.f('s4'), c, 30, true), (pg_temp.f('sb'), c2, 30, true);
  insert into public.ag_service_professionals (service_id, professional_id, clinic_id) values (pg_temp.f('s1'), pg_temp.f('pro_medico'), c), (pg_temp.f('s2'), pg_temp.f('pro_medico'), c), (pg_temp.f('s4'), pg_temp.f('pro_medico'), c);
  -- terça 09:00–12:00 no consultório (unidade nula = principal); quarta 12:00–14:00 na telemedicina; quinta 09:00–10:00 na unidade só da equipe
  insert into public.ag_availability (clinic_id, professional_id, unit_id, weekday, start_time, end_time) values
    (c, pg_temp.f('pro_medico'), null, 2, '09:00', '12:00'), (c, pg_temp.f('pro_medico'), pg_temp.f('u3'), 3, '12:00', '14:00'), (c, pg_temp.f('pro_medico'), pg_temp.f('u2'), 4, '09:00', '10:00');
  insert into public.ag_settings (clinic_id) values (c), (c2);
end $t$;
select pg_temp.chk('Z0 fixture: clínica A com 4 locais e 4 pacientes; clínica B separada', (select count(*) = 4 from public.clinic_units where clinic_id = pg_temp.f('c')) and (select count(*) = 4 from public.patients where clinic_id = pg_temp.f('c')));

-- ═════════ A. O anônimo não lê nenhuma tabela; só as 3 RPCs públicas
select pg_temp.chk('A1 anon sem SELECT/INSERT/UPDATE/DELETE direto nas tabelas da agenda e dos pacientes',
  not exists (select 1 from unnest(array['public.ag_settings','public.ag_public_requests','public.appointments','public.patients','public.profiles','public.clinics','public.clinic_units','public.fin_services','public.ag_services','public.ag_availability']) t
               cross join unnest(array['select','insert','update','delete']) p where has_table_privilege('anon', t, p)));
select pg_temp.chk('A2 anon executa só pb_get, pb_slots e pb_book (nenhuma outra função do painel)',
  has_function_privilege('anon', 'public.pb_get(text)', 'execute') and has_function_privilege('anon', 'public.pb_slots(text,uuid,uuid,date,date)', 'execute')
  and has_function_privilege('anon', 'public.pb_book(text,uuid,uuid,timestamptz,text,text,text,date,boolean,text,text)', 'execute')
  and not has_function_privilege('anon', 'public.ag_public_page_get(uuid)', 'execute') and not has_function_privilege('anon', 'public.ag_public_page_set(uuid,boolean,text)', 'execute')
  and not has_function_privilege('anon', 'public.ag_public_request_get(uuid)', 'execute') and not has_function_privilege('anon', 'public.ag_public_request_set(uuid,text,uuid)', 'execute')
  and not has_function_privilege('anon', 'public.my_agenda_book(uuid,uuid,timestamptz,uuid,text,boolean)', 'execute') and not has_function_privilege('anon', 'private.pb_result(uuid)', 'execute'));
select pg_temp.as_anon();
select pg_temp.expect('A3 anon não lê a tabela de solicitantes', '42501', 'select count(*) from public.ag_public_requests');
select pg_temp.expect('A4 anon não lê consultas', '42501', 'select count(*) from public.appointments');
select pg_temp.expect('A5 anon não chama a lista do painel', '42501', format($q$select public.ag_public_page_get(%L)$q$, pg_temp.f('c')));
select pg_temp.su();
select pg_temp.chk('A6 a configuração nasce DESLIGADA e sem endereço', (select not public_booking_enabled and public_slug is null from public.ag_settings where clinic_id = pg_temp.f('c')));

-- ═════════ B. Página desligada ou inexistente: indisponível, sem diferenciar
select pg_temp.as_anon();
select pg_temp.chk('B1 slug inexistente: indisponível', (public.pb_get('nao-existe') ->> 'available')::boolean = false);
select pg_temp.chk('B2 pb_slots numa página que não existe devolve vazio', public.pb_slots('nao-existe', pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.dd(2), pg_temp.dd(2)) = '[]'::jsonb);
select pg_temp.expect('B3 reservar numa página que não existe é recusado (PAGE_OFF)', '42501', format($q$select pg_temp.book('nao-existe', %L, %L, %L, 'Maria Silva', '11988887777', 'maria@x.com', 'chave-b3-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '09:00')), 'PAGE_OFF');
select pg_temp.su();

-- ═════════ C. Painel: liga/desliga e slug (só admin e gestor)
select pg_temp.as_user('recep');
select pg_temp.chk('C1 Recepção vê a configuração mas não edita', (public.ag_public_page_get(pg_temp.f('c')) ->> 'can_edit')::boolean = false);
select pg_temp.expect('C2 Recepção não liga a página', '42501', format($q$select public.ag_public_page_set(%L, true, 'minha-clinica')$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.as_user('fin');
select pg_temp.expect('C3 Financeiro não vê a configuração', '42501', format($q$select public.ag_public_page_get(%L)$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.as_user('other');
select pg_temp.expect('C4 admin de outra clínica não liga a página desta', '42501', format($q$select public.ag_public_page_set(%L, true, 'minha-clinica')$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.as_user('gestor');
select pg_temp.chk('C5 o Gestor edita; sugestão de endereço vem do nome sem acento', (public.ag_public_page_get(pg_temp.f('c')) ->> 'can_edit')::boolean and public.ag_public_page_get(pg_temp.f('c')) ->> 'suggested_slug' = 'clinica-acao-saude');
select pg_temp.expect('C6 endereço inválido (maiúscula/espaço/curto) é recusado', '22023', format($q$select public.ag_public_page_set(%L, true, 'Minha Clinica')$q$, pg_temp.f('c')), 'INVALID_SLUG');
select pg_temp.expect('C6b endereço curto demais', '22023', format($q$select public.ag_public_page_set(%L, true, 'ab')$q$, pg_temp.f('c')), 'INVALID_SLUG');
select pg_temp.as_user('other');
select pg_temp.expect('C7 a clínica B pega o endereço "dra-ana"', null, format($q$select public.ag_public_page_set(%L, false, 'Dra-Ana')$q$, pg_temp.f('c2')));
select pg_temp.as_user('owner');
select pg_temp.expect('C8 a clínica A não pega o mesmo endereço (SLUG_TAKEN)', '22023', format($q$select public.ag_public_page_set(%L, true, 'dra-ana')$q$, pg_temp.f('c')), 'SLUG_TAKEN');
select pg_temp.chk('C9 ligar sem endereço gera um a partir do nome', (public.ag_public_page_set(pg_temp.f('c'), true, null) ->> 'slug') = 'clinica-acao-saude');
select pg_temp.expect('C10 editar o endereço', null, format($q$select public.ag_public_page_set(%L, true, 'minha-clinica')$q$, pg_temp.f('c')));
select pg_temp.su();
select pg_temp.chk('C11 gravado: ligado, endereço em minúsculas, único', (select public_booking_enabled and public_slug = 'minha-clinica' from public.ag_settings where clinic_id = pg_temp.f('c'))
  and (select public_slug = 'dra-ana' and not public_booking_enabled from public.ag_settings where clinic_id = pg_temp.f('c2')));
select pg_temp.as_user('gestor');
select pg_temp.expect('C12 endereço "dra-ana" já existe em outra clínica: SLUG_TAKEN em vez de erro cru', '22023', format($q$select public.ag_public_page_set(%L, true, 'DRA-ANA')$q$, pg_temp.f('c')), 'SLUG_TAKEN');
select pg_temp.su();

-- ═════════ D. O que a página mostra
select pg_temp.as_anon();
select pg_temp.chk('D1 a página traz o nome da clínica', (public.pb_get('MINHA-clinica') -> 'clinic' ->> 'name') = 'Clínica Ação & Saúde');
select pg_temp.chk('D2 só locais ativos com marcação online (Consultório e Telemedicina)', (select array_agg(x ->> 'name' order by x ->> 'name') = array['Consultório','Telemedicina'] from jsonb_array_elements(public.pb_get('minha-clinica') -> 'units') x));
select pg_temp.chk('D3 só serviços online, ativos e com profissional que atende', (select array_agg(x ->> 'name') = array['Consulta'] from jsonb_array_elements(public.pb_get('minha-clinica') -> 'services') x));
select pg_temp.chk('D4 nada de paciente, profissional, e-mail ou id de outra clínica na resposta',
  public.pb_get('minha-clinica')::text !~* 'Medico|Mariana|exemplo\.com|Clínica B|owner|profession' and public.pb_get('minha-clinica')::text not like '%' || pg_temp.f('pro_medico')::text || '%');
select pg_temp.chk('D5 a página da clínica B (desligada) segue indisponível', (public.pb_get('dra-ana') ->> 'available')::boolean = false);

-- ═════════ E. Horários livres: mesma regra da autoagenda
select pg_temp.chk('E1 terça: 6 horários de 30 min entre 09:00 e 11:30 no consultório', pg_temp.slots_at('minha-clinica', pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.dd(2)) = '09:00,09:30,10:00,10:30,11:00,11:30');
select pg_temp.chk('E2 dia sem expediente: nenhum horário', pg_temp.slots_at('minha-clinica', pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.dd(1)) = '');
select pg_temp.chk('E3 a telemedicina só tem os horários dela (quarta 12:00–13:30); o consultório não tem quarta', pg_temp.slots_at('minha-clinica', pg_temp.f('s1'), pg_temp.f('u3'), pg_temp.dd(3)) = '12:00,12:30,13:00,13:30'
  and pg_temp.slots_at('minha-clinica', pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.dd(3)) = '');
select pg_temp.chk('E4 local só da equipe (sem marcação online) não oferece horário, mesmo com expediente', pg_temp.slots_at('minha-clinica', pg_temp.f('s1'), pg_temp.f('u2'), pg_temp.dd(4)) = '');
select pg_temp.chk('E5 serviço só da equipe, sem profissional ou inativo: nenhum horário', pg_temp.slots_at('minha-clinica', pg_temp.f('s2'), pg_temp.f('u1'), pg_temp.dd(2)) = ''
  and pg_temp.slots_at('minha-clinica', pg_temp.f('s3'), pg_temp.f('u1'), pg_temp.dd(2)) = '' and pg_temp.slots_at('minha-clinica', pg_temp.f('s4'), pg_temp.f('u1'), pg_temp.dd(2)) = '');
select pg_temp.chk('E6 serviço de outra clínica não vaza horário', public.pb_slots('minha-clinica', pg_temp.f('sb'), pg_temp.f('u1'), pg_temp.dd(2), pg_temp.dd(2)) = '[]'::jsonb);
select pg_temp.chk('E7 os horários não trazem profissional nem paciente', (select bool_and((select array_agg(k order by k) from jsonb_object_keys(x) k) = array['ends_at','starts_at','unit_id']) from jsonb_array_elements(public.pb_slots('minha-clinica', pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.dd(2), pg_temp.dd(2))) x));
select pg_temp.expect('E8 intervalo maior que 14 dias é recusado', '22023', format($q$select public.pb_slots('minha-clinica', %L, %L, %L, %L)$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.dd(2), pg_temp.dd(2) + 15), 'INVALID_RANGE');
select pg_temp.su();
-- consulta existente, bloqueio e antecedência
insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, status) values
  (pg_temp.f('c'), pg_temp.f('pat'), pg_temp.f('pro_medico'), 'Paciente da equipe', pg_temp.at(2, '09:30'), pg_temp.at(2, '10:30'), 'consulta', 'confirmado');
select pg_temp.as_anon();
select pg_temp.chk('E9 horário ocupado por consulta existente (1 h às 09:30) some; só sobram 09:00, 10:30, 11:00, 11:30', pg_temp.slots_at('minha-clinica', pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.dd(2)) = '09:00,10:30,11:00,11:30');
select pg_temp.su();
update public.appointments set status = 'desmarcado' where title = 'Paciente da equipe';
select pg_temp.as_anon();
select pg_temp.chk('E10 consulta desmarcada libera o horário', pg_temp.slots_at('minha-clinica', pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.dd(2)) = '09:00,09:30,10:00,10:30,11:00,11:30');
select pg_temp.su();
insert into public.ag_blocks (clinic_id, professional_id, kind, starts_at, ends_at) values (pg_temp.f('c'), pg_temp.f('pro_medico'), 'intervalo', pg_temp.at(2, '10:00'), pg_temp.at(2, '11:00'));
select pg_temp.as_anon();
select pg_temp.chk('E11 bloqueio da profissional (10:00–11:00) tira esses horários', pg_temp.slots_at('minha-clinica', pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.dd(2)) = '09:00,09:30,11:00,11:30');
select pg_temp.su();
delete from public.ag_blocks where clinic_id = pg_temp.f('c');

-- ═════════ F. Reservar
select pg_temp.as_anon();
select pg_temp.expect('F1 reservar como anônimo funciona', null, format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Maria da Silva', '(11) 98888-7777', 'maria.silva@exemplo.com', 'chave-f1-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '09:00')));
select pg_temp.su();
select pg_temp.chk('F2 a consulta nasce agendada, origem página pública, no serviço e local, sem paciente (pré-cadastro)',
  (select a.situation = 'agendada' and a.status = 'pendente' and a.origin = 'pagina_publica' and a.service_id = pg_temp.f('s1') and a.unit_id = pg_temp.f('u1') and a.patient_id is null and a.professional_id = pg_temp.f('pro_medico')
      and a.ends_at = a.starts_at + interval '30 minutes' and a.title = 'Maria da Silva · Consulta'
     from public.appointments a join public.ag_public_requests r on r.appointment_id = a.id where r.idem_key = 'chave-f1-0001'));
select pg_temp.chk('F3 o solicitante fica guardado para a Recepção; nenhum login foi criado', (select r.name = 'Maria da Silva' and r.phone_key = '11988887777' and r.email_key = 'maria.silva@exemplo.com' and r.birth_date = date '1990-05-17' and r.status = 'novo' and r.patient_id is null and not r.linked_existing from public.ag_public_requests r where r.idem_key = 'chave-f1-0001')
  and (select count(*) = 11 from public.profiles) and (select count(*) = 5 from public.patients));
select pg_temp.as_anon();
select pg_temp.chk('F4 o horário reservado some da lista pública', pg_temp.slots_at('minha-clinica', pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.dd(2)) = '09:30,10:00,10:30,11:00,11:30');
select pg_temp.chk('F5 a resposta traz só a consulta (serviço, local, horário) e nada de paciente ou profissional',
  pg_temp.book('minha-clinica', pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '09:00'), 'Maria da Silva', '(11) 98888-7777', 'maria.silva@exemplo.com', 'chave-f1-0001')::text !~* 'patient|profession|exemplo|11988887777|Medico');
-- clique duplo: mesma chave devolve a mesma consulta
select pg_temp.chk('F6 clique duplo (mesma chave): devolve a mesma consulta com replay', (pg_temp.book('minha-clinica', pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '09:00'), 'Maria da Silva', '(11) 98888-7777', 'maria.silva@exemplo.com', 'chave-f1-0001') ->> 'replay')::boolean);
select pg_temp.su();
select pg_temp.chk('F7 clique duplo não criou outra consulta nem outro solicitante', (select count(*) = 1 from public.ag_public_requests where idem_key = 'chave-f1-0001') and (select count(*) = 1 from public.appointments where origin = 'pagina_publica'));
select pg_temp.as_anon();
select pg_temp.expect('F8 horário já ocupado, outra pessoa e outra chave: SLOT_UNAVAILABLE', '22023', format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'João Pereira', '11977776666', 'joao@exemplo.com', 'chave-f8-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '09:00')), 'SLOT_UNAVAILABLE');
select pg_temp.expect('F9 horário que o servidor nunca ofereceu (fora da grade de 30 min) é recusado', '22023', format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'João Pereira', '11977776666', 'joao@exemplo.com', 'chave-f9-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '09:10')), 'SLOT_UNAVAILABLE');
select pg_temp.expect('F10 horário fora do expediente é recusado', '22023', format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'João Pereira', '11977776666', 'joao@exemplo.com', 'chave-f10-001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '15:00')), 'SLOT_UNAVAILABLE');
select pg_temp.expect('F11 horário no passado é recusado', '22023', format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'João Pereira', '11977776666', 'joao@exemplo.com', 'chave-f11-001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), now() - interval '1 day'), 'SLOT_UNAVAILABLE');
select pg_temp.expect('F12 local só da equipe: UNIT_UNAVAILABLE', '22023', format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'João Pereira', '11977776666', 'joao@exemplo.com', 'chave-f12-001')$q$, pg_temp.f('s1'), pg_temp.f('u2'), pg_temp.at(4, '09:00')), 'UNIT_UNAVAILABLE');
select pg_temp.expect('F13 serviço só da equipe: SERVICE_UNAVAILABLE', '22023', format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'João Pereira', '11977776666', 'joao@exemplo.com', 'chave-f13-001')$q$, pg_temp.f('s2'), pg_temp.f('u1'), pg_temp.at(2, '10:00')), 'SERVICE_UNAVAILABLE');
select pg_temp.expect('F14 serviço e local de outra clínica: recusado', '22023', format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'João Pereira', '11977776666', 'joao@exemplo.com', 'chave-f14-001')$q$, pg_temp.f('sb'), pg_temp.f('u1b'), pg_temp.at(2, '10:00')));
select pg_temp.expect('F15 telemedicina: reserva na quarta', null, format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Paulo Tele Medicina', '11966665555', 'paulo.tele@exemplo.com', 'chave-f15-001')$q$, pg_temp.f('s1'), pg_temp.f('u3'), pg_temp.at(3, '12:30')));
select pg_temp.su();
select pg_temp.chk('F16 as recusas não gravaram nada', (select count(*) = 2 from public.ag_public_requests) and (select count(*) = 2 from public.appointments where origin = 'pagina_publica'));
select pg_temp.chk('F17 EXCLUDE de conflito vale para a origem nova (rede de segurança)', (select count(*) = 1 from pg_constraint where conname = 'appointments_ag_no_overlap' and pg_get_constraintdef(oid) like '%pagina_publica%'));
select pg_temp.expect('F18 inserção direta sobreposta na origem da página é barrada pelo banco (23P01)', '23P01', format($q$
  do $b$ begin perform set_config('vertexa.ag_write', '1', true);
    insert into public.appointments (clinic_id, professional_id, title, starts_at, ends_at, type, situation, origin) values (%L, %L, 'x', %L, %L, 'consulta', 'agendada', 'pagina_publica'); end $b$$q$,
  pg_temp.f('c'), pg_temp.f('pro_medico'), pg_temp.at(2, '09:15'), pg_temp.at(2, '09:45')));
insert into public.appointments (clinic_id, professional_id, title, starts_at, ends_at, type, status, origin) values (pg_temp.f('c'), pg_temp.f('pro_medico'), 'forjada', pg_temp.at(2, '16:00'), pg_temp.at(2, '16:30'), 'consulta', 'confirmado', 'pagina_publica');
select pg_temp.chk('F19 a equipe não consegue fingir que a consulta veio da página (a origem volta a painel)', (select origin = 'painel' from public.appointments where title = 'forjada'));

-- ═════════ G. Orientações ao paciente
select pg_temp.as_user('recep');
select pg_temp.expect('G0 a Recepção grava a orientação da clínica', null, format($q$select public.ag_set_notice(%L, 'Cancelamentos com menos de 24 horas são cobrados.')$q$, pg_temp.f('c')));
select pg_temp.as_anon();
select pg_temp.chk('G1 a orientação aparece na página (da clínica e do local)', public.pb_get('minha-clinica') ->> 'notice' like 'Cancelamentos%' and (select bool_and(x ->> 'notice' like 'Cancelamentos%') from jsonb_array_elements(public.pb_get('minha-clinica') -> 'units') x));
select pg_temp.expect('G2 sem aceitar a orientação: NOTICE_REQUIRED', '22023', format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Carla Orientada', '11955554444', 'carla@exemplo.com', 'chave-g2-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '10:00')), 'NOTICE_REQUIRED');
select pg_temp.expect('G3 aceitando, reserva', null, format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Carla Orientada', '11955554444', 'carla@exemplo.com', 'chave-g3-0001', true)$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '10:00')));
select pg_temp.su();
select pg_temp.chk('G4 o aceite fica na consulta com dia, hora e o texto aceito', (select a.notice_accepted_at is not null and a.notice_accepted_text like 'Cancelamentos%' from public.appointments a join public.ag_public_requests r on r.appointment_id = a.id where r.idem_key = 'chave-g3-0001'));
update public.ag_settings set patient_notice = null where clinic_id = pg_temp.f('c');

-- ═════════ H. Validação dos dados e honeypot
select pg_temp.as_anon();
select pg_temp.expect('H1 nome só com um termo', '22023', format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Maria', '11955554444', 'h1@exemplo.com', 'chave-h1-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '10:30')), 'INVALID_NAME');
select pg_temp.expect('H2 celular inválido', '22023', format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Maria Souza', '12345', 'h2@exemplo.com', 'chave-h2-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '10:30')), 'INVALID_PHONE');
select pg_temp.expect('H3 e-mail inválido', '22023', format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Maria Souza', '11955554444', 'sem-arroba', 'chave-h3-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '10:30')), 'INVALID_EMAIL');
select pg_temp.expect('H4 nascimento no futuro', '22023', format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Maria Souza', '11955554444', 'h4@exemplo.com', 'chave-h4-0001', false, null, current_date + 1)$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '10:30')), 'INVALID_BIRTH');
select pg_temp.expect('H5 chave de clique curta', '22023', format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Maria Souza', '11955554444', 'h5@exemplo.com', 'abc')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '10:30')), 'INVALID_KEY');
select pg_temp.chk('H6 honeypot preenchido: responde ok sem gravar nada', (pg_temp.book('minha-clinica', pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '10:30'), 'Robô Spammer', '11955554444', 'robo@exemplo.com', 'chave-h6-0001', false, 'http://spam') ->> 'honeypot')::boolean);
select pg_temp.su();
select pg_temp.chk('H7 nada foi gravado pelas recusas nem pelo honeypot', (select count(*) = 3 from public.ag_public_requests) and (select count(*) = 0 from public.ag_public_requests where email_key in ('robo@exemplo.com','h1@exemplo.com')));

-- ═════════ I. Limite contra abuso
select pg_temp.as_anon();
select pg_temp.expect('I1 mesma pessoa, 1ª reserva futura (já tinha a F1: Maria 09:00)... 2ª reserva com a mesma conta de e-mail', null, format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Maria da Silva', '(11) 98888-7777', 'maria.silva@exemplo.com', 'chave-i1-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '10:30')));
select pg_temp.expect('I2 3ª reserva futura em aberto pela mesma pessoa (mesmo e-mail, celular diferente): TOO_MANY_BOOKINGS', '22023', format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Maria da Silva', '11922223333', 'MARIA.SILVA@exemplo.com', 'chave-i2-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '11:00')), 'TOO_MANY_BOOKINGS');
select pg_temp.expect('I3 o mesmo celular com outro e-mail também conta como a mesma pessoa', '22023', format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Maria da Silva', '+55 (11) 98888-7777', 'outro@exemplo.com', 'chave-i3-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '11:00')), 'TOO_MANY_BOOKINGS');
select pg_temp.su();
update public.appointments set situation = 'cancelada_paciente' where id in (select appointment_id from public.ag_public_requests where email_key = 'maria.silva@exemplo.com');
select pg_temp.as_anon();
select pg_temp.expect('I4 cancelando as duas, ela reserva de novo (3ª na última hora ainda passa)', null, format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Maria da Silva', '11988887777', 'maria.silva@exemplo.com', 'chave-i4-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '11:00')));
select pg_temp.su();
update public.appointments set situation = 'cancelada_paciente' where id in (select appointment_id from public.ag_public_requests where idem_key = 'chave-i4-0001');
select pg_temp.as_anon();
select pg_temp.expect('I5 4ª tentativa na mesma hora: RATE_LIMITED (por janela de tempo)', '22023', format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Maria da Silva', '11988887777', 'maria.silva@exemplo.com', 'chave-i5-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '11:30')), 'RATE_LIMITED');
select pg_temp.expect('I6 outra pessoa continua reservando normalmente', null, format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Rita Outra Pessoa', '11944443333', 'rita@exemplo.com', 'chave-i6-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '11:30')));
select pg_temp.su();
-- a janela é de 1 hora: passada a hora, volta a poder
update public.ag_public_requests set created_at = now() - interval '2 hours' where email_key = 'maria.silva@exemplo.com';
select pg_temp.as_anon();
select pg_temp.expect('I7 depois da janela de 1 hora, a mesma pessoa volta a reservar', null, format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Maria da Silva', '11988887777', 'maria.silva@exemplo.com', 'chave-i7-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '11:00')));
select pg_temp.su();
-- limite da clínica inteira por hora (proteção contra inundação com e-mails e celulares sempre diferentes)
do $t$ declare i int; v uuid; begin
  for i in 1..40 loop
    insert into public.appointments (clinic_id, professional_id, title, starts_at, ends_at, type, status, origin) values (pg_temp.f('c'), pg_temp.f('pro_medico'), 'carga ' || i, now() + interval '90 days' + (i || ' hours')::interval, now() + interval '90 days 1 hour' + (i || ' hours')::interval, 'consulta', 'confirmado', 'painel') returning id into v;
    insert into public.ag_public_requests (clinic_id, appointment_id, name, phone, phone_key, email, email_key, birth_date, idem_key)
    values (pg_temp.f('c'), v, 'Fila ' || i, '11900000000', '119' || lpad(i::text, 8, '0'), 'f' || i || '@exemplo.com', 'f' || i || '@exemplo.com', date '1990-01-01', 'fila-' || lpad(i::text, 6, '0'));
  end loop;
end $t$;
select pg_temp.as_anon();
select pg_temp.expect('I8 mais de 40 pedidos na hora na clínica toda: RATE_LIMITED', '22023', format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Pessoa Nova Aqui', '11933332222', 'nova@exemplo.com', 'chave-i8-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '11:30')), 'RATE_LIMITED');
select pg_temp.su();
delete from public.ag_public_requests where idem_key like 'fila-%'; delete from public.appointments where title like 'carga %';

-- ═════════ J. Paciente que já existe na clínica
select pg_temp.as_anon();
select pg_temp.expect('J1 e-mail de paciente existente (caixa diferente): reserva normal', null, format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Mariana Teste', '11900001111', ' MARIANA@exemplo.COM ', 'chave-j1-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '09:00')));
select pg_temp.chk('J2 a resposta não diz que a pessoa já era paciente', pg_temp.book('minha-clinica', pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '09:00'), 'Mariana Teste', '11900001111', ' MARIANA@exemplo.COM ', 'chave-j1-0001')::text !~* 'linked|paciente|patient|cadastr');
select pg_temp.su();
select pg_temp.chk('J3 a consulta ficou ligada à paciente existente, já como cadastrada', (select a.patient_id = pg_temp.f('pat') and r.patient_id = pg_temp.f('pat') and r.linked_existing and r.status = 'cadastrado' from public.ag_public_requests r join public.appointments a on a.id = r.appointment_id where r.idem_key = 'chave-j1-0001'));
select pg_temp.chk('J4 não criou paciente nem conta nova', (select count(*) = 5 from public.patients) and (select count(*) = 11 from public.profiles));
update public.appointments set status = 'desmarcado' where origin = 'pagina_publica' and starts_at::date > current_date and title like 'Mariana%';
select pg_temp.as_anon();
select pg_temp.expect('J5 celular de paciente importada (com 55 e máscara): liga pelo celular', null, format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Importada Paciente', '+55 (11) 99999-8888', 'nova.importada@exemplo.com', 'chave-j5-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '09:30')));
select pg_temp.expect('J6 e-mail duplicado em dois pacientes: reserva, mas sem ligar a ninguém', null, format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Alguém Duplicado', '11900002222', 'dup@exemplo.com', 'chave-j6-0001')$q$, pg_temp.f('s1'), pg_temp.f('u3'), pg_temp.at(3, '13:00')));
select pg_temp.expect('J7 e-mail de paciente de OUTRA clínica: não liga', null, format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Paciente Outra Clínica', '11900003333', 'outra@exemplo.com', 'chave-j7-0001')$q$, pg_temp.f('s1'), pg_temp.f('u3'), pg_temp.at(3, '13:30')));
select pg_temp.su();
select pg_temp.chk('J8 celular liga; e-mail ambíguo e e-mail de outra clínica não ligam',
  (select r.patient_id = pg_temp.f('pat4') and r.linked_existing from public.ag_public_requests r where r.idem_key = 'chave-j5-0001')
  and (select r.patient_id is null and not r.linked_existing and r.status = 'novo' from public.ag_public_requests r where r.idem_key = 'chave-j6-0001')
  and (select r.patient_id is null and r.status = 'novo' from public.ag_public_requests r where r.idem_key = 'chave-j7-0001'));

-- ═════════ K. Painel: Agenda mostra a consulta e os dados do solicitante
insert into fx select 'ap_f1', appointment_id from public.ag_public_requests where idem_key = 'chave-f1-0001';
insert into fx select 'ap_forj', id from public.appointments where title = 'forjada';
select pg_temp.as_user('recep');
select pg_temp.chk('K1 a Agenda (lista da equipe) traz a origem "pagina_publica" e a situação agendada', (select count(*) >= 2 from jsonb_array_elements(public.ag_agenda_list(pg_temp.f('c'), now(), now() + interval '60 days')) x where x ->> 'origin' = 'pagina_publica' and x ->> 'situation' = 'agendada'));
select pg_temp.chk('K2 a Recepção lê os dados do solicitante', (select x ->> 'name' = 'Maria da Silva' and x ->> 'phone' = '(11) 98888-7777' and x ->> 'email' = 'maria.silva@exemplo.com' and x ->> 'status' = 'novo' and x ->> 'birth_date' = '1990-05-17'
  from (select public.ag_public_request_get(pg_temp.f('ap_f1')) x) q));
select pg_temp.chk('K3 consulta que não veio da página não tem solicitante (nulo)', public.ag_public_request_get(pg_temp.f('ap_forj')) is null);
select pg_temp.expect('K4 Recepção marca o solicitante como cadastrado, ligando ao paciente', null, format($q$select public.ag_public_request_set(pg_temp.f('ap_f1'), 'cadastrado', %L)$q$, pg_temp.f('pat2')));
select pg_temp.expect('K5 paciente de outra clínica não pode ser ligado', '22023', format($q$select public.ag_public_request_set(pg_temp.f('ap_f1'), 'cadastrado', %L)$q$, pg_temp.f('patb')));
select pg_temp.expect('K6 estado inválido', '22023', format($q$select public.ag_public_request_set(pg_temp.f('ap_f1'), 'qualquer', null)$q$));
select pg_temp.as_user('fin');
select pg_temp.expect('K7 Financeiro não vê dados do solicitante', '42501', format($q$select public.ag_public_request_get(pg_temp.f('ap_f1'))$q$), 'forbidden');
select pg_temp.as_user('other');
select pg_temp.expect('K8 admin de outra clínica não vê nem altera', '42501', format($q$select public.ag_public_request_set(pg_temp.f('ap_f1'), 'descartado', null)$q$), 'forbidden');
select pg_temp.su();
select pg_temp.chk('K9 ficou ligado: consulta e solicitante apontam para a paciente escolhida', (select a.patient_id = pg_temp.f('pat2') and r.patient_id = pg_temp.f('pat2') and r.status = 'cadastrado' and r.handled_by_profile_id = pg_temp.f('prof_recep') and r.handled_at is not null
  from public.ag_public_requests r join public.appointments a on a.id = r.appointment_id where r.idem_key = 'chave-f1-0001'));

-- ═════════ L. Clínica desligada ou suspensa recusa
select pg_temp.as_user('gestor');
select pg_temp.expect('L1 desligar a página', null, format($q$select public.ag_public_page_set(%L, false, null)$q$, pg_temp.f('c')));
select pg_temp.as_anon();
select pg_temp.chk('L2 desligada: a página fica indisponível e sem horários', (public.pb_get('minha-clinica') ->> 'available')::boolean = false and public.pb_slots('minha-clinica', pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.dd(2), pg_temp.dd(2)) = '[]'::jsonb);
select pg_temp.expect('L3 desligada: reservar é recusado (PAGE_OFF), mesmo com horário livre', '42501', format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Pessoa Atrasada', '11922221111', 'atrasada@exemplo.com', 'chave-l3-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '11:30')), 'PAGE_OFF');
select pg_temp.su();
select pg_temp.chk('L4 religar mantém o mesmo endereço', (select public_slug = 'minha-clinica' and not public_booking_enabled from public.ag_settings where clinic_id = pg_temp.f('c')));
update public.ag_settings set public_booking_enabled = true where clinic_id = pg_temp.f('c');
update public.clinics set status = 'suspended' where id = pg_temp.f('c');
select pg_temp.as_anon();
select pg_temp.chk('L5 clínica suspensa: página indisponível', (public.pb_get('minha-clinica') ->> 'available')::boolean = false);
select pg_temp.expect('L6 clínica suspensa: não reserva', '42501', format($q$select pg_temp.book('minha-clinica', %L, %L, %L, 'Pessoa Suspensa', '11922221111', 'suspensa@exemplo.com', 'chave-l6-0001')$q$, pg_temp.f('s1'), pg_temp.f('u1'), pg_temp.at(2, '11:30')), 'PAGE_OFF');
select pg_temp.su();
update public.clinics set status = 'active' where id = pg_temp.f('c');

-- ═════════ M. A autoagenda do paciente logado continua intacta
select pg_temp.chk('M1 my_agenda_book segue com a assinatura da E2 e fechada para anon', has_function_privilege('authenticated', 'public.my_agenda_book(uuid,uuid,timestamptz,uuid,text,boolean)', 'execute') and not has_function_privilege('anon', 'public.my_agenda_book(uuid,uuid,timestamptz,uuid,text,boolean)', 'execute'));
select pg_temp.chk('M2 ag_cfg devolve as colunas novas e o que já existia', (select (c).public_booking_enabled and (c).public_slug = 'minha-clinica' and (c).slot_step_min = 30 and (c).min_notice_hours = 12 from (select private.ag_cfg(pg_temp.f('c')) c) x));
select pg_temp.chk('M3 a origem aceita os 4 valores', (select pg_get_constraintdef(oid) ~ 'painel.*paciente.*pedido.*pagina_publica' from pg_constraint where conname = 'appointments_origin_check'));

-- ═════════ X. Desempenho com dados realistas (≈3 mil pacientes, ≈6 mil consultas)
insert into public.profiles (auth_user_id, full_name, email) select gen_random_uuid(), 'Carga ' || g, 'carga' || g || '@exemplo.com' from generate_series(1, 3000) g;
insert into public.patients (profile_id, clinic_id) select p.id, pg_temp.f('c') from public.profiles p where p.full_name like 'Carga %';
insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, status)
  select pg_temp.f('c'), pt.id, pg_temp.f('pro_medico'), 'Hist ' || row_number() over (), now() - ((row_number() over ()) || ' hours')::interval - interval '3 days', now() - ((row_number() over ()) || ' hours')::interval - interval '3 days' + interval '30 minutes', 'consulta', 'confirmado'
    from public.patients pt where pt.clinic_id = pg_temp.f('c') limit 3000;
insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, status)
  select pg_temp.f('c'), pt.id, pg_temp.f('pro_medico'), 'Hist2 ' || row_number() over (), now() - ((row_number() over ()) || ' hours')::interval - interval '200 days', now() - ((row_number() over ()) || ' hours')::interval - interval '200 days' + interval '30 minutes', 'consulta', 'confirmado'
    from public.patients pt where pt.clinic_id = pg_temp.f('c') limit 3000;
analyze public.appointments; analyze public.patients; analyze public.profiles; analyze public.ag_public_requests;
select pg_temp.as_anon();
do $t$ declare t0 timestamptz; ms numeric; r jsonb; s1 uuid := pg_temp.f('s1'); u1 uuid := pg_temp.f('u1'); d date := pg_temp.dd(2);
begin
  t0 := clock_timestamp(); r := public.pb_get('minha-clinica'); ms := extract(epoch from clock_timestamp() - t0) * 1000;
  insert into tr values (default, 'X1 pb_get abaixo de 1 s (' || round(ms) || ' ms)', ms < 1000, round(ms)::text);
  t0 := clock_timestamp(); r := public.pb_slots('minha-clinica', s1, u1, d - 6, d + 8); ms := extract(epoch from clock_timestamp() - t0) * 1000;
  insert into tr values (default, 'X2 pb_slots de 15 dias abaixo de 1 s (' || round(ms) || ' ms)', ms < 1000, round(ms)::text);
  begin
    t0 := clock_timestamp(); r := public.pb_book('minha-clinica', s1, u1, pg_temp.at(2, '10:30'), 'Pessoa Medida Aqui', '11911119999', 'carga77@exemplo.com', date '1980-01-01', false, 'chave-x3-0001', null); ms := extract(epoch from clock_timestamp() - t0) * 1000;
    insert into tr values (default, 'X3 pb_book com 3 mil pacientes abaixo de 1 s (' || round(ms) || ' ms)', ms < 1000, round(ms)::text);
  exception when others then insert into tr values (default, 'X3 pb_book falhou', false, sqlerrm);
  end;
end $t$;
select pg_temp.su();
select pg_temp.chk('X4 a reserva medida ligou ao paciente pelo e-mail (índice por e-mail usado)', (select r.linked_existing from public.ag_public_requests r where r.idem_key = 'chave-x3-0001'));
select pg_temp.chk('X5 índices existem: e-mail em profiles, solicitantes por e-mail/celular/idempotência, endereço único', (select count(*) = 5 from pg_indexes where schemaname = 'public' and indexname in ('profiles_email_lower_idx', 'ag_public_requests_email_idx', 'ag_public_requests_phone_idx', 'ag_public_requests_idem_uq', 'ag_settings_public_slug_uq')));

select name || ' => ' || coalesce(detail, '') as "FALHA" from tr where ok is not true;
select name as "PERF" from tr where name like 'X_ pb%' or name like 'X_ pb_%';
select count(*), count(*) filter (where ok is not true) from tr;
rollback;
