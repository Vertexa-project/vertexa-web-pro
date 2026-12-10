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


-- ═════════ M. A migração do status antigo não perde dado (os dados antigos foram semeados antes da migração)
select pg_temp.chk('M1 confirmado → confirmada (status antigo intacto)', (select situation = 'confirmada' and status = 'confirmado' from public.appointments where id = '00000000-0000-0000-0000-00000000a001'));
select pg_temp.chk('M2 pendente → agendada (status antigo intacto)', (select situation = 'agendada' and status = 'pendente' from public.appointments where id = '00000000-0000-0000-0000-00000000a002'));
select pg_temp.chk('M3 desmarcado sem autor → cancelada pela profissional', (select situation = 'cancelada_profissional' and status = 'desmarcado' from public.appointments where id = '00000000-0000-0000-0000-00000000a003'));
select pg_temp.chk('M4 desmarcado pelo paciente → cancelada pelo paciente', (select situation = 'cancelada_paciente' and status = 'desmarcado' from public.appointments where id = '00000000-0000-0000-0000-00000000a004'));
select pg_temp.chk('M5 nenhuma consulta ficou sem situação', (select count(*) = 0 from public.appointments where situation is null));
select pg_temp.chk('M6 a coluna situação é obrigatória e só aceita os 7 valores', (select is_nullable = 'NO' from information_schema.columns where table_schema = 'public' and table_name = 'appointments' and column_name = 'situation')
  and (select count(*) = 1 from pg_constraint where conname = 'appointments_situation_check'));

-- ═════════ S. Situação e status andam em par (quem escreve só o status antigo continua funcionando)
do $t$ declare c uuid := pg_temp.f('c'); pr uuid := pg_temp.f('pro_medico'); pt uuid := pg_temp.f('pat'); v uuid;
begin
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, status) values (c, pt, pr, 'S legado pendente', now() + interval '20 days', now() + interval '20 days 1 hour', 'consulta', 'pendente') returning id into v;
  insert into fx values ('s_pend', v);
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, status) values (c, pt, pr, 'S legado padrão', now() + interval '21 days', now() + interval '21 days 1 hour', 'consulta', 'confirmado') returning id into v;
  insert into fx values ('s_conf', v);
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation) values (c, pt, pr, 'S nova realizada', now() - interval '3 days', now() - interval '2 days 23 hours', 'consulta', 'realizada') returning id into v;
  insert into fx values ('s_real', v);
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation) values (c, pt, pr, 'S nova agendada', now() + interval '22 days', now() + interval '22 days 1 hour', 'consulta', 'agendada') returning id into v;
  insert into fx values ('s_ag', v);
end $t$;
select pg_temp.chk('S1 inserir só com status pendente vira agendada', (select situation = 'agendada' from public.appointments where id = pg_temp.f('s_pend')));
select pg_temp.chk('S2 inserir só com status confirmado vira confirmada', (select situation = 'confirmada' from public.appointments where id = pg_temp.f('s_conf')));
select pg_temp.chk('S3 inserir com a situação nova ajusta o status antigo (realizada → confirmado; agendada → pendente)',
  (select status = 'confirmado' from public.appointments where id = pg_temp.f('s_real')) and (select status = 'pendente' from public.appointments where id = pg_temp.f('s_ag')));
update public.appointments set status = 'desmarcado' where id = pg_temp.f('s_pend');
select pg_temp.chk('S4 desmarcar pelo status antigo vira cancelada pela profissional e registra quem cancelou', (select situation = 'cancelada_profissional' and canceled_by = 'equipe' and canceled_at is not null from public.appointments where id = pg_temp.f('s_pend')));
update public.appointments set status = 'confirmado' where id = pg_temp.f('s_pend');
select pg_temp.chk('S5 reativar pelo status antigo volta a confirmada e limpa o cancelamento', (select situation = 'confirmada' and canceled_by is null and canceled_at is null from public.appointments where id = pg_temp.f('s_pend')));
update public.appointments set situation = 'faltou' where id = pg_temp.f('s_real');
select pg_temp.chk('S6 faltou continua "confirmado" para quem lê o status antigo (não conta como desmarcada)', (select status = 'confirmado' and situation = 'faltou' from public.appointments where id = pg_temp.f('s_real')));
update public.appointments set situation = 'cancelada_paciente' where id = pg_temp.f('s_conf');
select pg_temp.chk('S7 cancelada pelo paciente vira desmarcado e canceled_by = paciente', (select status = 'desmarcado' and canceled_by = 'paciente' and canceled_at is not null from public.appointments where id = pg_temp.f('s_conf')));
update public.appointments set situation = 'em_consulta' where id = pg_temp.f('s_conf');
select pg_temp.chk('S8 reabrir uma cancelada (em consulta) limpa o cancelamento e volta o status para confirmado', (select status = 'confirmado' and canceled_by is null and canceled_at is null from public.appointments where id = pg_temp.f('s_conf')));
select pg_temp.chk('S9 o histórico guarda cada mudança (de, para)', (select count(*) >= 3 from public.ag_situation_log where appointment_id = pg_temp.f('s_conf')) and (select to_situation = 'em_consulta' and from_situation = 'cancelada_paciente' from public.ag_situation_log where appointment_id = pg_temp.f('s_conf') order by created_at desc, id limit 1));
do $t$ declare t0 timestamptz; t1 timestamptz; begin
  select situation_at into t0 from public.appointments where id = pg_temp.f('s_ag');
  update public.appointments set notes = 'só uma observação' where id = pg_temp.f('s_ag');
  select situation_at into t1 from public.appointments where id = pg_temp.f('s_ag');
  perform pg_temp.chk('S10 editar outra coisa não mexe no "quando" da situação', t0 = t1);
end $t$;
select pg_temp.expect('S11 situação inventada é recusada pelo banco', '23514', format($q$update public.appointments set situation = 'sumiu' where id = %L$q$, pg_temp.f('s_ag')));
select pg_temp.expect('S12 local de outra clínica é recusado', '22023', format($q$update public.appointments set unit_id = (select id from public.clinic_units where clinic_id <> %L limit 1) where id = %L$q$, pg_temp.f('c'), pg_temp.f('s_ag')), 'INVALID_UNIT');
-- consulta do paciente (origem paciente) cancelada pelo app
do $t$ declare v uuid; begin
  perform set_config('vertexa.ag_write', '1', true);
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, status, origin) values (pg_temp.f('c'), pg_temp.f('pat2'), pg_temp.f('pro_nutri'), 'App cancela', now() + interval '30 days', now() + interval '30 days 1 hour', 'consulta', 'pendente', 'paciente') returning id into v;
  insert into fx values ('app_c', v);
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, status, origin) values (pg_temp.f('c'), pg_temp.f('pat2'), pg_temp.f('pro_nutri'), 'App confirma', now() + interval '31 days', now() + interval '31 days 1 hour', 'consulta', 'pendente', 'paciente') returning id into v;
  insert into fx values ('app_k', v);
  perform set_config('vertexa.ag_write', '', true);
end $t$;
select pg_temp.as_user('pac2');
select public.my_agenda_confirm(pg_temp.f('app_k'));
select public.my_agenda_cancel(pg_temp.f('app_c'));
select pg_temp.su();
select pg_temp.chk('S13 paciente confirma a presença no app: agendada → confirmada', (select situation = 'confirmada' and patient_confirmed_at is not null from public.appointments where id = pg_temp.f('app_k')));
select pg_temp.chk('S14 paciente cancela no app: cancelada pelo paciente (e o status antigo desmarcado)', (select situation = 'cancelada_paciente' and status = 'desmarcado' and canceled_by = 'paciente' from public.appointments where id = pg_temp.f('app_c')));
select pg_temp.chk('S15 o histórico mostra quem mudou (o paciente, no cancelamento do app)', (select count(*) = 1 from public.ag_situation_log l join public.profiles p on p.id = l.by_profile_id where l.appointment_id = pg_temp.f('app_c') and l.to_situation = 'cancelada_paciente' and p.id = pg_temp.f('prof_pac2')));

-- ═════════ P. Mudar a situação na consulta (quem pode) e o histórico
do $t$ declare c uuid := pg_temp.f('c'); v uuid; begin
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, service_id, unit_id) values (c, pg_temp.f('pat'), pg_temp.f('pro_medico'), 'P do médico', now() + interval '40 days', now() + interval '40 days 1 hour', 'consulta', 'agendada', pg_temp.f('s1'), pg_temp.f('u1')) returning id into v;
  insert into fx values ('p_med', v);
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, service_id, unit_id) values (c, pg_temp.f('pat3'), pg_temp.f('pro_nutri'), 'P da nutri', now() + interval '41 days', now() + interval '41 days 1 hour', 'consulta', 'agendada', pg_temp.f('s1'), pg_temp.f('u1')) returning id into v;
  insert into fx values ('p_nut', v);
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, service_id, unit_id) values (c, pg_temp.f('pat4'), pg_temp.f('pro_medico'), 'P ja passou', now() - interval '2 hours', now() - interval '1 hour', 'consulta', 'agendada', pg_temp.f('s1'), pg_temp.f('u1')) returning id into v;
  insert into fx values ('p_past', v);
end $t$;
select pg_temp.as_user('recep');
select pg_temp.expect('P1 Recepção marca a consulta como confirmada', null, format($q$select public.ag_set_situation(%L, 'confirmada', 'Confirmou por telefone')$q$, pg_temp.f('p_med')));
select pg_temp.su();
select pg_temp.chk('P2 a situação mudou, o status antigo acompanhou e ficou registrado quem e quando', (select situation = 'confirmada' and status = 'confirmado' and situation_by = pg_temp.f('prof_recep') and situation_at is not null from public.appointments where id = pg_temp.f('p_med')));
select pg_temp.as_user('recep');
select pg_temp.chk('P3 o histórico traz quem mudou, de/para e o motivo', (select (h ->> 'by_name') = 'U recep' and (h ->> 'from') = 'agendada' and (h ->> 'to') = 'confirmada' and (h ->> 'note') = 'Confirmou por telefone'
  from jsonb_array_elements(public.ag_appointment_history(pg_temp.f('p_med'))) h where (h ->> 'to') = 'confirmada' limit 1));
select pg_temp.expect('P4 situação inventada', '22023', format($q$select public.ag_set_situation(%L, 'sumiu')$q$, pg_temp.f('p_med')), 'INVALID_SITUATION');
select pg_temp.expect('P5 só marca "faltou" depois do horário da consulta', '22023', format($q$select public.ag_set_situation(%L, 'faltou')$q$, pg_temp.f('p_med')), 'TOO_EARLY');
select pg_temp.expect('P6 depois do horário, marcar "faltou" funciona', null, format($q$select public.ag_set_situation(%L, 'faltou')$q$, pg_temp.f('p_past')));
select pg_temp.chk('P6b repetir a mesma situação não muda nada (changed = false)', (public.ag_set_situation(pg_temp.f('p_past'), 'faltou') ->> 'changed')::boolean = false);
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.expect('P7 o médico muda a situação da consulta dele', null, format($q$select public.ag_set_situation(%L, 'em_consulta')$q$, pg_temp.f('p_med')));
select pg_temp.expect('P8 o médico NÃO mexe na consulta da nutri de paciente que não é dele', '42501', format($q$select public.ag_set_situation(%L, 'realizada')$q$, pg_temp.f('p_nut')));
select pg_temp.su();
select pg_temp.as_user('fin');
select pg_temp.expect('P9 Financeiro não muda situação', '42501', format($q$select public.ag_set_situation(%L, 'realizada')$q$, pg_temp.f('p_med')));
select pg_temp.expect('P9b Financeiro não lê o histórico', '42501', format($q$select public.ag_appointment_history(%L)$q$, pg_temp.f('p_med')));
select pg_temp.su();
select pg_temp.as_user('estoq');
select pg_temp.expect('P10 Estoque não muda situação', '42501', format($q$select public.ag_set_situation(%L, 'realizada')$q$, pg_temp.f('p_med')));
select pg_temp.su();
select pg_temp.as_user('other');
select pg_temp.expect('P11 admin de outra clínica não muda situação', '42501', format($q$select public.ag_set_situation(%L, 'realizada')$q$, pg_temp.f('p_med')));
select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.expect('P12 paciente não muda situação pelo painel', '42501', format($q$select public.ag_set_situation(%L, 'realizada')$q$, pg_temp.f('p_med')));
select pg_temp.su();
select pg_temp.as_user('gestor');
select pg_temp.expect('P13 Gestor muda situação', null, format($q$select public.ag_set_situation(%L, 'realizada', 'Atendida')$q$, pg_temp.f('p_med')));
select pg_temp.su();
-- reativar uma cancelada que agora conflita com outra reserva do paciente não pode duplicar o horário
do $t$ declare v1 uuid; v2 uuid; begin
  perform set_config('vertexa.ag_write', '1', true);
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, status, origin) values (pg_temp.f('c'), pg_temp.f('pat5'), pg_temp.f('pro_nutri'), 'Reserva A', now() + interval '50 days', now() + interval '50 days 1 hour', 'consulta', 'desmarcado', 'paciente') returning id into v1;
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, status, origin) values (pg_temp.f('c'), pg_temp.f('pat6'), pg_temp.f('pro_nutri'), 'Reserva B', now() + interval '50 days', now() + interval '50 days 1 hour', 'consulta', 'pendente', 'paciente') returning id into v2;
  perform set_config('vertexa.ag_write', '', true);
  insert into fx values ('rv_a', v1), ('rv_b', v2);
end $t$;
select pg_temp.as_user('recep');
select pg_temp.expect('P14 reativar cancelada em cima de outra reserva do mesmo profissional é recusado', '22023', format($q$select public.ag_set_situation(%L, 'confirmada')$q$, pg_temp.f('rv_a')), 'SLOT_UNAVAILABLE');
select pg_temp.su();
select pg_temp.chk('P14b ...e a cancelada continua cancelada', (select situation = 'cancelada_profissional' or situation = 'cancelada_paciente' from public.appointments where id = pg_temp.f('rv_a')));

-- ═════════ L. Locais (unidades com endereço e teleconsulta)
select pg_temp.as_user('recep');
select pg_temp.expect('L1 Recepção cria o local Telemedicina', null, format($q$select public.ag_save_location(%L, null, 'Telemedicina', null, true, true, null)$q$, pg_temp.f('c')));
select pg_temp.expect('L2 Recepção cria o consultório com endereço', null, format($q$select public.ag_save_location(%L, null, 'Consultório Dra. Juliana', 'Rua Jaír Martins Mil Homens 500, São José do Rio Preto', false, true, null)$q$, pg_temp.f('c')));
select pg_temp.expect('L3 Recepção cria o local sem marcação online', null, format($q$select public.ag_save_location(%L, null, 'Edifício Vieiralves', 'Rua Salvador 120, Manaus', false, false, null)$q$, pg_temp.f('c')));
select pg_temp.expect('L4 nome repetido na mesma clínica é recusado', '23505', format($q$select public.ag_save_location(%L, null, 'telemedicina', null, true, true, null)$q$, pg_temp.f('c')));
select pg_temp.expect('L5 nome vazio é recusado', '22023', format($q$select public.ag_save_location(%L, null, '   ', null, false, true, null)$q$, pg_temp.f('c')), 'NAME_REQUIRED');
select pg_temp.expect('L6 a unidade principal não desativa', '22023', format($q$select public.ag_save_location(%L, %L, 'Unidade', null, false, true, null, false)$q$, pg_temp.f('c'), pg_temp.f('u1')), 'PRIMARY_UNIT');
select pg_temp.chk('L7 a lista traz os locais com endereço, teleconsulta e marcação online', (select count(*) = 3 and bool_or((l ->> 'is_telemedicine')::boolean and l ->> 'name' = 'Telemedicina') and bool_or(l ->> 'address' like 'Rua Salvador 120%' and not (l ->> 'online_booking')::boolean)
  from jsonb_array_elements(public.ag_list_locations(pg_temp.f('c'))) l where (l ->> 'is_primary')::boolean is not true and (l ->> 'name') <> 'Unidade Centro'));
select pg_temp.su();
do $t$ begin
  insert into fx select 'u_tele', id from public.clinic_units where clinic_id = pg_temp.f('c') and name = 'Telemedicina';
  insert into fx select 'u_cons', id from public.clinic_units where clinic_id = pg_temp.f('c') and name = 'Consultório Dra. Juliana';
  insert into fx select 'u_off', id from public.clinic_units where clinic_id = pg_temp.f('c') and name = 'Edifício Vieiralves';
end $t$;
select pg_temp.as_user('recep');
select pg_temp.expect('L8 Recepção edita o endereço do local', null, format($q$select public.ag_save_location(%L, %L, 'Consultório Dra. Juliana', 'Rua Jaír Martins Mil Homens 500 - Centro', false, true, null)$q$, pg_temp.f('c'), pg_temp.f('u_cons')));
select pg_temp.su();
select pg_temp.chk('L8b o endereço novo foi salvo', (select address like '%Centro' from public.clinic_units where id = pg_temp.f('u_cons')));
select pg_temp.chk('L8c a criação e a edição ficaram no registro de auditoria', (select count(*) >= 4 from public.fin_audit_log where entity = 'unit' and clinic_id = pg_temp.f('c')));
select pg_temp.as_user('fin');
select pg_temp.expect('L9 Financeiro não cria local pela agenda', '42501', format($q$select public.ag_save_location(%L, null, 'X', null, false, true, null)$q$, pg_temp.f('c')));
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.expect('L10 o médico não cria local', '42501', format($q$select public.ag_save_location(%L, null, 'X', null, false, true, null)$q$, pg_temp.f('c')));
select pg_temp.chk('L10b ...mas lê a lista de locais', jsonb_array_length(public.ag_list_locations(pg_temp.f('c'))) >= 3);
select pg_temp.su();
select pg_temp.as_user('other');
select pg_temp.expect('L11 admin de outra clínica não mexe nos locais desta', '42501', format($q$select public.ag_save_location(%L, %L, 'Invadido', null, false, true, null)$q$, pg_temp.f('c'), pg_temp.f('u_cons')));
select pg_temp.expect('L11b nem lê', '42501', format($q$select public.ag_list_locations(%L)$q$, pg_temp.f('c')));
select pg_temp.su();
select pg_temp.as_user('owner');
select pg_temp.expect('L12 o admin troca o local de uma consulta', null, format($q$update public.appointments set unit_id = %L where id = %L$q$, pg_temp.f('u_tele'), pg_temp.f('s_ag')));
select pg_temp.su();
select pg_temp.chk('L12b a consulta ficou no novo local', (select unit_id = pg_temp.f('u_tele') from public.appointments where id = pg_temp.f('s_ag')));

-- ═════════ N. Orientações ao paciente e disponibilidade por local
select pg_temp.as_user('owner');
select public.ag_save_service(pg_temp.f('s1'), 60, true, array[pg_temp.f('pro_medico')]::uuid[]);
select pg_temp.settings(true, 'recepcao', 12, 60, 24, false, 24, 60);
select public.ag_save_bands(pg_temp.f('pro_medico'), jsonb_build_array(
  jsonb_build_object('weekday', 1, 'start_time', '09:00', 'end_time', '12:00', 'unit_id', pg_temp.f('u_cons')),
  jsonb_build_object('weekday', 2, 'start_time', '09:00', 'end_time', '12:00', 'unit_id', pg_temp.f('u_tele')),
  jsonb_build_object('weekday', 3, 'start_time', '09:00', 'end_time', '12:00', 'unit_id', pg_temp.f('u_off'))));
select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.chk('N1 o app só oferece locais liberados para marcação online', (select count(*) = 2 from jsonb_array_elements(public.my_agenda_options() -> 'units') u where u ->> 'name' in ('Telemedicina', 'Consultório Dra. Juliana'))
  and (select count(*) = 0 from jsonb_array_elements(public.my_agenda_options() -> 'units') u where u ->> 'name' = 'Edifício Vieiralves'));
select pg_temp.chk('N2 o app recebe endereço e teleconsulta de cada local', (select bool_or((u ->> 'is_telemedicine')::boolean) and bool_or(u ->> 'address' like 'Rua Jaír%') from jsonb_array_elements(public.my_agenda_options() -> 'units') u));
select pg_temp.chk('N3 horários do local liberado aparecem (consultório, segunda)', pg_temp.times(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.dd(1)) <> '');
select pg_temp.chk('N4 horários do local SEM marcação online não aparecem (quarta)', pg_temp.times(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.dd(3)) = '');
select pg_temp.chk('N5 sem orientação cadastrada, a reserva segue como antes (compatível com o app antigo)', (public.my_agenda_book(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.at(1, '09:00')) ->> 'notice_accepted')::boolean = false);
select pg_temp.su();
select pg_temp.chk('N5b a consulta marcada pelo app nasce "agendada" (a Recepção confirma)', (select situation = 'agendada' and status = 'pendente' and notice_accepted_at is null from public.appointments where patient_id = pg_temp.f('pat') and origin = 'paciente' and starts_at = pg_temp.at(1, '09:00')));
select pg_temp.as_user('recep');
select pg_temp.expect('N6 Recepção cadastra a orientação da clínica', null, format($q$select public.ag_set_notice(%L, 'Cancelamentos com menos de 24 horas são cobrados.')$q$, pg_temp.f('c')));
select pg_temp.chk('N6b as regras da clínica devolvem a orientação', public.ag_get_settings(pg_temp.f('c')) ->> 'patient_notice' = 'Cancelamentos com menos de 24 horas são cobrados.');
select pg_temp.su();
select pg_temp.as_user('fin');
select pg_temp.expect('N7 Financeiro não cadastra orientação', '42501', format($q$select public.ag_set_notice(%L, 'x')$q$, pg_temp.f('c')));
select pg_temp.su();
select pg_temp.as_user('pac2');
select pg_temp.expect('N8 com orientação cadastrada, reservar sem aceitar é recusado', '22023', format($q$select public.my_agenda_book(%L, null, %L)$q$, pg_temp.f('s1'), pg_temp.at(1, '10:00')), 'NOTICE_REQUIRED');
select pg_temp.expect('N8b aceitar = false também é recusado', '22023', format($q$select public.my_agenda_book(%L, null, %L, null, null, false)$q$, pg_temp.f('s1'), pg_temp.at(1, '10:00')), 'NOTICE_REQUIRED');
select pg_temp.chk('N9 a orientação vai para o app junto das opções', public.my_agenda_options() ->> 'notice' = 'Cancelamentos com menos de 24 horas são cobrados.');
select pg_temp.chk('N10 aceitando, reserva e devolve notice_accepted', (public.my_agenda_book(pg_temp.f('s1'), null, pg_temp.at(1, '10:00'), null, null, true) ->> 'notice_accepted')::boolean);
select pg_temp.su();
select pg_temp.chk('N10b o aceite ficou registrado na consulta (quando e o texto aceito)', (select notice_accepted_at is not null and notice_accepted_text = 'Cancelamentos com menos de 24 horas são cobrados.' from public.appointments where patient_id = pg_temp.f('pat2') and origin = 'paciente' and starts_at = pg_temp.at(1, '10:00')));
select pg_temp.as_user('recep');
select pg_temp.expect('N11 Recepção cadastra orientação própria do consultório', null, format($q$select public.ag_save_location(%L, %L, 'Consultório Dra. Juliana', 'Rua Jaír Martins Mil Homens 500 - Centro', false, true, 'Traga seus exames anteriores.')$q$, pg_temp.f('c'), pg_temp.f('u_cons')));
select pg_temp.su();
select pg_temp.as_user('pac3');
select pg_temp.chk('N12 a orientação do local vale no lugar da clínica', (select u ->> 'notice' = 'Traga seus exames anteriores.' from jsonb_array_elements(public.my_agenda_options() -> 'units') u where u ->> 'name' = 'Consultório Dra. Juliana'));
select pg_temp.chk('N13 a orientação do local aceita grava o texto do local', (public.my_agenda_book(pg_temp.f('s1'), null, pg_temp.at(1, '11:00'), pg_temp.f('u_cons'), null, true) ->> 'notice_accepted')::boolean);
select pg_temp.chk('N14 minhas consultas trazem a situação, o endereço e a teleconsulta', (select bool_or(a ->> 'situation' = 'agendada') and bool_or(a ->> 'unit_address' like 'Rua Jaír%') from jsonb_array_elements(public.my_agenda_list() -> 'appointments') a));
select pg_temp.su();
select pg_temp.chk('N13b o texto gravado é o do local', (select notice_accepted_text = 'Traga seus exames anteriores.' from public.appointments where patient_id = pg_temp.f('pat3') and origin = 'paciente' and starts_at = pg_temp.at(1, '11:00')));
select pg_temp.as_user('owner');
insert into public.appointments (clinic_id, title, starts_at, type, situation, notice_accepted_at, notice_accepted_text) values (pg_temp.f('c'), 'Forjado', now() + interval '70 days', 'consulta', 'agendada', now(), 'aceite falso');
select pg_temp.su();
select pg_temp.chk('N15 o painel não consegue forjar aceite de orientação', (select notice_accepted_at is null and notice_accepted_text is null from public.appointments where title = 'Forjado' and clinic_id = pg_temp.f('c')));

-- ═════════ W. Lista de espera (CRUD, quem vê, ao liberar horário, marcar a partir da lista)
select pg_temp.as_user('recep');
select pg_temp.chk('W1 busca de paciente pelo nome', (select count(*) = 1 and (min(x ->> 'name')) = 'Mariana Teste' from jsonb_array_elements(public.ag_waitlist_patients(pg_temp.f('c'), 'mariana')) x));
select pg_temp.chk('W1b a busca não traz paciente de outra clínica', (select count(*) = 0 from jsonb_array_elements(public.ag_waitlist_patients(pg_temp.f('c'), '')) x where (x ->> 'id')::uuid = pg_temp.f('patb')));
select pg_temp.expect('W2 Recepção coloca paciente na lista de espera', null, format($q$select public.ag_waitlist_save(%L, null, %L, %L, %L, array[2,4]::int[], 'manha', 'Prefere terça de manhã')$q$, pg_temp.f('c'), pg_temp.f('pat'), pg_temp.f('s1'), pg_temp.f('u_cons')));
select pg_temp.expect('W3 mesmo paciente, mesmo serviço e local não entra duas vezes', '23505', format($q$select public.ag_waitlist_save(%L, null, %L, %L, %L, '{}'::int[], 'qualquer', null)$q$, pg_temp.f('c'), pg_temp.f('pat'), pg_temp.f('s1'), pg_temp.f('u_cons')));
select pg_temp.expect('W4 dia da semana inválido', '22023', format($q$select public.ag_waitlist_save(%L, null, %L, %L, %L, array[9]::int[], 'qualquer', null)$q$, pg_temp.f('c'), pg_temp.f('pat2'), pg_temp.f('s1'), pg_temp.f('u_cons')), 'INVALID_WAITLIST');
select pg_temp.expect('W5 paciente de outra clínica é recusado', '22023', format($q$select public.ag_waitlist_save(%L, null, %L, %L, %L, '{}'::int[], 'qualquer', null)$q$, pg_temp.f('c'), pg_temp.f('patb'), pg_temp.f('s1'), pg_temp.f('u_cons')), 'INVALID_WAITLIST');
select pg_temp.expect('W6 serviço de outra clínica é recusado', '22023', format($q$select public.ag_waitlist_save(%L, null, %L, %L, %L, '{}'::int[], 'qualquer', null)$q$, pg_temp.f('c'), pg_temp.f('pat2'), pg_temp.f('sb'), pg_temp.f('u_cons')), 'INVALID_WAITLIST');
select pg_temp.expect('W6b período inválido', '22023', format($q$select public.ag_waitlist_save(%L, null, %L, %L, %L, '{}'::int[], 'madrugada', null)$q$, pg_temp.f('c'), pg_temp.f('pat2'), pg_temp.f('s1'), pg_temp.f('u_cons')), 'INVALID_WAITLIST');
select pg_temp.expect('W7 qualquer serviço e qualquer local (campos vazios)', null, format($q$select public.ag_waitlist_save(%L, null, %L, null, null, '{}'::int[], 'qualquer', 'Qualquer horário')$q$, pg_temp.f('c'), pg_temp.f('pat2')));
select pg_temp.expect('W7b e mais um em outro serviço/local', null, format($q$select public.ag_waitlist_save(%L, null, %L, %L, %L, array[1]::int[], 'tarde', null)$q$, pg_temp.f('c'), pg_temp.f('pat3'), pg_temp.f('s2'), pg_temp.f('u_tele')));
select pg_temp.su();
do $t$ begin
  insert into fx select 'w_pat', id from public.ag_waitlist where patient_id = pg_temp.f('pat');
  insert into fx select 'w_pat2', id from public.ag_waitlist where patient_id = pg_temp.f('pat2');
  insert into fx select 'w_pat3', id from public.ag_waitlist where patient_id = pg_temp.f('pat3');
end $t$;
select pg_temp.as_user('recep');
select pg_temp.chk('W8 a lista mostra paciente, serviço, local, dias, período e observação', (select (x ->> 'patient_name') = 'Mariana Teste' and (x ->> 'service_name') = 'Consulta' and (x ->> 'unit_name') = 'Consultório Dra. Juliana' and (x -> 'preferred_days') = '[2,4]'::jsonb
  and (x ->> 'preferred_period') = 'manha' and (x ->> 'note') = 'Prefere terça de manhã' from jsonb_array_elements(public.ag_waitlist_list(pg_temp.f('c'))) x where (x ->> 'id')::uuid = pg_temp.f('w_pat')));
select pg_temp.expect('W9 editar: troca a observação e o período', null, format($q$select public.ag_waitlist_save(%L, %L, null, %L, %L, array[2]::int[], 'tarde', 'Mudou para a tarde')$q$, pg_temp.f('c'), pg_temp.f('w_pat'), pg_temp.f('s1'), pg_temp.f('u_cons')));
select pg_temp.chk('W9b a edição ficou salva', (select (x ->> 'note') = 'Mudou para a tarde' and (x ->> 'preferred_period') = 'tarde' from jsonb_array_elements(public.ag_waitlist_list(pg_temp.f('c'))) x where (x ->> 'id')::uuid = pg_temp.f('w_pat')));
select pg_temp.su();
select pg_temp.as_user('fin');
select pg_temp.expect('W10 Financeiro não vê a lista de espera', '42501', format($q$select public.ag_waitlist_list(%L)$q$, pg_temp.f('c')));
select pg_temp.expect('W10b Financeiro não grava na lista', '42501', format($q$select public.ag_waitlist_save(%L, null, %L, null, null, '{}'::int[], 'qualquer', null)$q$, pg_temp.f('c'), pg_temp.f('pat4')));
select pg_temp.expect('W10c Financeiro não busca paciente', '42501', format($q$select public.ag_waitlist_patients(%L, 'a')$q$, pg_temp.f('c')));
select pg_temp.su();
select pg_temp.as_user('estoq');
select pg_temp.expect('W11 Estoque não vê a lista de espera', '42501', format($q$select public.ag_waitlist_list(%L)$q$, pg_temp.f('c')));
select pg_temp.su();
select pg_temp.as_user('other');
select pg_temp.expect('W12 admin de outra clínica não vê a lista', '42501', format($q$select public.ag_waitlist_list(%L)$q$, pg_temp.f('c')));
select pg_temp.expect('W12b nem apaga item de outra clínica', '42501', format($q$select public.ag_waitlist_delete(%L)$q$, pg_temp.f('w_pat')));
select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.expect('W13 paciente não vê a lista de espera', '42501', format($q$select public.ag_waitlist_list(%L)$q$, pg_temp.f('c')));
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.chk('W14 o médico só vê na lista os pacientes vinculados a ele', (select count(*) = 1 and bool_or((x ->> 'patient_id')::uuid = pg_temp.f('pat')) from jsonb_array_elements(public.ag_waitlist_list(pg_temp.f('c'))) x));
select pg_temp.expect('W14b o médico não coloca na lista paciente que não é dele', '42501', format($q$select public.ag_waitlist_save(%L, null, %L, null, null, '{}'::int[], 'qualquer', null)$q$, pg_temp.f('c'), pg_temp.f('pat4')));
select pg_temp.expect('W14c nem apaga item de paciente que não é dele', '42501', format($q$select public.ag_waitlist_delete(%L)$q$, pg_temp.f('w_pat2')));
select pg_temp.su();
-- ao liberar um horário
do $t$ declare v uuid; begin
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, service_id, unit_id) values (pg_temp.f('c'), pg_temp.f('pat5'), pg_temp.f('pro_medico'), 'W horário', (select pg_temp.at(2, '10:00')), (select pg_temp.at(2, '11:00')), 'consulta', 'confirmada', pg_temp.f('s1'), pg_temp.f('u_cons')) returning id into v;
  insert into fx values ('w_slot', v);
end $t$;
select pg_temp.as_user('recep');
select pg_temp.chk('W15 cancelar mostra quem espera por aquele serviço e local (e quem só aceita qualquer coisa)', (
  with r as (select public.ag_set_situation(pg_temp.f('w_slot'), 'cancelada_profissional', 'Imprevisto') as j)
  select (j ->> 'freed')::boolean and jsonb_array_length(j -> 'waitlist') = 2
         and (select bool_or((x ->> 'id')::uuid = pg_temp.f('w_pat')) and bool_or((x ->> 'id')::uuid = pg_temp.f('w_pat2')) and not bool_or((x ->> 'id')::uuid = pg_temp.f('w_pat3')) from jsonb_array_elements(j -> 'waitlist') x)
    from r));
select pg_temp.su();
select pg_temp.as_user('recep');
select pg_temp.chk('W16 a falta (consulta de hoje, no local principal) devolve quem espera por qualquer local', (
  with r as (select public.ag_set_situation(pg_temp.f('p_past'), 'realizada') as j0, public.ag_set_situation(pg_temp.f('p_past'), 'faltou') as j) select jsonb_array_length(j -> 'waitlist') = 1 and (j -> 'waitlist' -> 0 ->> 'id')::uuid = pg_temp.f('w_pat2') from r));
select pg_temp.chk('W17 a consulta realizada não devolve lista (horário não foi liberado)', (public.ag_set_situation(pg_temp.f('p_nut'), 'realizada') ->> 'freed')::boolean = false);
select pg_temp.chk('W18 a lista por serviço/local sem horário definido também funciona (Telemedicina e Avaliação traz o item da Avaliação)', (select count(*) = 2 from jsonb_array_elements(public.ag_waitlist_match(pg_temp.f('c'), pg_temp.f('s2'), pg_temp.f('u_tele'), null)) x));
select pg_temp.chk('W18b a lista de outro serviço não aparece (Consulta na Telemedicina não traz quem espera Avaliação)', (select count(*) = 1 and bool_or((x ->> 'id')::uuid = pg_temp.f('w_pat2')) and not bool_or((x ->> 'id')::uuid = pg_temp.f('w_pat3')) from jsonb_array_elements(public.ag_waitlist_match(pg_temp.f('c'), pg_temp.f('s1'), pg_temp.f('u_tele'), null)) x));
select pg_temp.chk('W19 quem combina com o dia e o período vem primeiro (terça de manhã)', (select (x -> 0 ->> 'id')::uuid = pg_temp.f('w_pat2') from (select public.ag_waitlist_match(pg_temp.f('c'), pg_temp.f('s1'), pg_temp.f('u_cons'), pg_temp.at(2, '10:00')) x) y));
select pg_temp.expect('W20 marcar a partir da lista (horário no passado é recusado)', '22023', format($q$select public.ag_waitlist_schedule(%L, %L, now() - interval '1 day')$q$, pg_temp.f('w_pat'), pg_temp.f('pro_medico')), 'INVALID_APPOINTMENT');
select pg_temp.expect('W21 marcar a partir da lista (profissional que não atende é recusado)', '22023', format($q$select public.ag_waitlist_schedule(%L, %L, %L)$q$, pg_temp.f('w_pat'), pg_temp.f('pro_recep'), pg_temp.at(2, '10:00')), 'INVALID_APPOINTMENT');
select pg_temp.expect('W22 marcar a partir da lista funciona', null, format($q$select public.ag_waitlist_schedule(%L, %L, %L, null, 'Veio da lista')$q$, pg_temp.f('w_pat'), pg_temp.f('pro_medico'), pg_temp.at(2, '10:00')));
select pg_temp.su();
select pg_temp.chk('W22b a consulta nasce agendada, no serviço e local da lista, com a duração do serviço', (select situation = 'agendada' and status = 'pendente' and service_id = pg_temp.f('s1') and unit_id = pg_temp.f('u_cons') and ends_at - starts_at = interval '60 minutes' and notes = 'Veio da lista'
  from public.appointments where patient_id = pg_temp.f('pat') and notes = 'Veio da lista'));
select pg_temp.chk('W22c o item da lista fechou (marcado) e aponta para a consulta', (select status = 'marcado' and appointment_id is not null from public.ag_waitlist where id = pg_temp.f('w_pat')));
select pg_temp.as_user('recep');
select pg_temp.expect('W23 não marca duas vezes o mesmo item', '22023', format($q$select public.ag_waitlist_schedule(%L, %L, %L)$q$, pg_temp.f('w_pat'), pg_temp.f('pro_medico'), pg_temp.at(2, '15:00')), 'WAITLIST_CLOSED');
select pg_temp.expect('W24 horário ocupado do profissional é recusado', '22023', format($q$select public.ag_waitlist_schedule(%L, %L, %L)$q$, pg_temp.f('w_pat2'), pg_temp.f('pro_medico'), pg_temp.at(2, '10:30')), 'SLOT_UNAVAILABLE');
select pg_temp.expect('W25 item já marcado não edita', '22023', format($q$select public.ag_waitlist_save(%L, %L, null, null, null, '{}'::int[], 'qualquer', 'x')$q$, pg_temp.f('c'), pg_temp.f('w_pat')), 'WAITLIST_CLOSED');
select pg_temp.chk('W26 a lista de "aguardando" não traz mais o item marcado; "todos" traz', (select count(*) = 0 from jsonb_array_elements(public.ag_waitlist_list(pg_temp.f('c'))) x where (x ->> 'id')::uuid = pg_temp.f('w_pat'))
  and (select count(*) = 1 from jsonb_array_elements(public.ag_waitlist_list(pg_temp.f('c'), 'todos')) x where (x ->> 'id')::uuid = pg_temp.f('w_pat')));
select pg_temp.expect('W27 excluir item da lista', null, format($q$select public.ag_waitlist_delete(%L)$q$, pg_temp.f('w_pat2')));
select pg_temp.expect('W28 excluir de novo: não encontrado', 'P0002', format($q$select public.ag_waitlist_delete(%L)$q$, pg_temp.f('w_pat2')), 'WAITLIST_NOT_FOUND');
select pg_temp.su();
select pg_temp.chk('W29 o item excluído sumiu de verdade', (select count(*) = 0 from public.ag_waitlist where id = pg_temp.f('w_pat2')));
select pg_temp.chk('W30 a tabela da lista não é lida nem escrita direto por ninguém', not has_table_privilege('authenticated', 'public.ag_waitlist', 'select') and not has_table_privilege('authenticated', 'public.ag_waitlist', 'insert') and not has_table_privilege('anon', 'public.ag_waitlist', 'select')
  and not has_table_privilege('authenticated', 'public.ag_situation_log', 'select'));

-- ═════════ X. Desempenho e índices
select pg_temp.chk('X1 índices dos filtros novos existem', (select count(*) = 5 from pg_indexes where schemaname = 'public' and indexname in ('appointments_clinic_unit_starts_idx', 'appointments_clinic_situation_idx', 'ag_waitlist_clinic_idx', 'ag_waitlist_match_idx', 'ag_situation_log_appt_idx')));

select name || ' => ' || coalesce(detail, '') as "FALHA" from tr where ok is not true;
select count(*), count(*) filter (where ok is not true) from tr;
rollback;
