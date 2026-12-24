-- Prova da Entrega 10 (#3428 C22). Última linha: FIM|asserções|falhas.
create table public.t (n serial, ok boolean, msg text);
create function public.ok(c boolean, m text) returns void language plpgsql as $$
begin insert into public.t (ok, msg) values (coalesce(c, false), m); if not coalesce(c, false) then raise warning 'FALHA: %', m; end if; end $$;
create function public.como(p text) returns void language sql as $$ select set_config('app.profile', p, false) $$;
create function public.erra(q text, parte text) returns boolean language plpgsql as $$
begin execute q; return false; exception when others then return position(parte in sqlerrm) > 0; end $$;

\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000001'''
\set adm '00000000-0000-0000-0000-0000000000a1'
\set rec '00000000-0000-0000-0000-0000000000a2'
\set med '00000000-0000-0000-0000-0000000000a3'
\set fin '00000000-0000-0000-0000-0000000000a4'
\set admb '00000000-0000-0000-0000-0000000000b1'
insert into profiles (id, full_name, email, auth_user_id) values (:'adm','Admin Teste','Admin@teste.invalid',:'adm'), (:'rec','Recepção Teste','rec@teste.invalid',:'rec'),
  (:'med','Médico Teste','med@teste.invalid',:'med'), (:'fin','Fin Teste','fin@teste.invalid',:'fin'), (:'admb','Admin B','b@teste.invalid',:'admb');
insert into clinics values (:A, 'Clínica A', :'adm'), (:B, 'Clínica B', :'admb');
insert into professionals values ('10000000-0000-0000-0000-0000000000a1', :A, :'adm', 'active', 'admin'), ('10000000-0000-0000-0000-0000000000a2', :A, :'rec', 'active', null),
  ('10000000-0000-0000-0000-0000000000a3', :A, :'med', 'active', null), ('10000000-0000-0000-0000-0000000000a4', :A, :'fin', 'active', null), ('10000000-0000-0000-0000-0000000000b1', :B, :'admb', 'active', 'admin');
insert into clinic_staff_roles values (:A, '10000000-0000-0000-0000-0000000000a2', 'recepcao'), (:A, '10000000-0000-0000-0000-0000000000a4', 'financeiro');
insert into clinic_units values ('20000000-0000-0000-0000-000000000001', :A, 'Manaus', false), ('20000000-0000-0000-0000-000000000002', :A, 'Telemedicina', true);
insert into fin_services (id, clinic_id, name, default_price_cents) values ('30000000-0000-0000-0000-000000000001', :A, 'Medicina Esportiva', 60000),
  ('30000000-0000-0000-0000-000000000002', :A, 'Retorno', 0), ('30000000-0000-0000-0000-000000000003', :A, 'Medicina do Esporte', 70000), ('30000000-0000-0000-0000-00000000000b', :B, 'Serviço B', 100);
insert into profiles (id, full_name) select ('40000000-0000-0000-0000-00000000000' || i)::uuid, 'Paciente Fictício ' || i from generate_series(1, 7) i;
insert into patients (id, clinic_id, profile_id) select ('50000000-0000-0000-0000-00000000000' || i)::uuid, :A, ('40000000-0000-0000-0000-00000000000' || i)::uuid from generate_series(1, 7) i;
create function public.ap(p int, d text, sit text, svc int default 1, tp text default 'consulta', price int default null, c uuid default 'aaaaaaaa-0000-0000-0000-000000000001') returns void language sql as $$
  insert into public.appointments (clinic_id, patient_id, professional_id, starts_at, situation, service_id, type, price_cents, unit_id)
  values (c, case when p is not null then ('50000000-0000-0000-0000-00000000000' || p)::uuid end, '10000000-0000-0000-0000-0000000000a1', (d || ' 10:00-03')::timestamptz, sit,
    case when svc is not null then ('30000000-0000-0000-0000-00000000000' || svc)::uuid end, tp, price, '20000000-0000-0000-0000-000000000001') $$;
select ap(1,'2025-01-10','realizada'), ap(1,'2025-03-01','realizada',2,'retorno'), ap(1,'2025-04-10','agendada'),
       ap(2,'2025-02-01','realizada',1,'consulta',50000), ap(2,'2025-02-21','realizada',1,'consulta',50000), ap(3,'2025-05-05','realizada',null),
       ap(4,'2025-05-06','faltou'), ap(5,'2025-05-07','cancelada_paciente'), ap(6,'2030-01-07','agendada'),
       ap(1,'2025-06-01','realizada',1,'outros'), ap(1,'2025-06-02','agendada',1,'previsao_retorno');
select ap(null,'2025-03-03','realizada',null,'consulta',999999, :B);

update appointments set payment_method = 'pix' where situation = 'realizada' and clinic_id = :A;
-- ═════════ indicadores
select como(:'adm');
create table r as select ag_report_summary(:A, '2025-01-01', '2025-12-31') as j;
select ok(j #>> '{indicators,consultas}' = '6' and j #>> '{indicators,primeiras}' = '5' and j #>> '{indicators,retornos}' = '1', 'consultas 6 = 5 primeiras + 1 retorno: ' || (j -> 'indicators')::text) from r;
select ok(j #>> '{indicators,pacientes}' = '3' and j #>> '{indicators,voltaram}' = '2' and j #>> '{indicators,return_rate}' = '66.7', 'taxa 2 de 3') from r;
select ok(j #>> '{indicators,freq_1}' = '1' and j #>> '{indicators,freq_2}' = '1' and j #>> '{indicators,freq_3}' = '1', 'frequência 1/1/1') from r;
select ok((j #>> '{indicators,median_days}')::numeric = 40, 'mediana 40 dias: ' || (j #>> '{indicators,median_days}')) from r;
select ok(j #>> '{indicators,revenue_cents}' = '220000' and j #>> '{indicators,revenue_no_value}' = '1' and j #>> '{indicators,free_count}' = '1', 'receita e sem cobrança') from r;
select ok(j #>> '{totals,faltou}' = '1' and j #>> '{totals,cancelada_paciente}' = '1' and j #>> '{totals,sem_desfecho}' = '1' and j #>> '{totals,total}' = '8', 'totais sem outros/previsão/clínica B: ' || (j -> 'totals')::text) from r;
select ok((select sum((e ->> 'total')::int) from jsonb_array_elements(j -> 'by_weekday') e) = 6, 'dia da semana soma as consultas') from r;
select ok(j #>> '{messages,sent}' = '0' and j #>> '{messages,recovered}' is null and j #>> '{messages,answered}' is null, 'sem mensagens: recuperados sem registro') from r;
select ok((select sum((x ->> 'consultas')::int) from jsonb_array_elements(j -> t) x) = (j #>> '{indicators,consultas}')::int
      and (select bool_and((x ->> 'total')::int = (x ->> 'consultas')::int + (x ->> 'a_vir')::int + (x ->> 'faltou')::int + coalesce((x ->> 'canceladas')::int, (x ->> 'cancelada_profissional')::int + (x ->> 'cancelada_paciente')::int)) from jsonb_array_elements(j -> t) x)
      and (j #>> '{indicators,consultas}')::int < (j #>> '{totals,total}')::int, 'tabela ' || t || ' bate com o cartão de consultas')
  from (select ag_report_summary(:A, null, null) j) s, unnest(array['by_unit', 'by_service', 'by_day']) t;
select ok(ag_report_summary(:A, null, null) #>> '{totals,total}' = '9' and ag_report_summary(:A, null, null) ->> 'from' = '2025-01-10', 'todas: sem limite de 366 dias');
select ok(ag_report_summary(:A, '2020-01-01', '2026-12-31') #>> '{indicators,consultas}' = '6', 'período de 7 anos aceito');
select ok(ag_report_summary(:A, '2019-01-01', '2019-12-31') #>> '{indicators,return_rate}' is null and ag_report_summary(:A, '2019-01-01', '2019-12-31') #>> '{indicators,free_count}' is null, 'vazio: nulo, nunca zero por cento');
select ok(erra($q$select ag_report_summary('aaaaaaaa-0000-0000-0000-000000000001', '2025-01-01', null)$q$, 'INVALID_RANGE'), 'uma data só é recusada');
insert into communication_log (clinic_id, patient_id, channel, source, subject, body, status) values (:A,'50000000-0000-0000-0000-000000000006','app','auto','s','b','sent'),
  (:A,'50000000-0000-0000-0000-000000000006','email','auto','s','b','sent'), (:A,'50000000-0000-0000-0000-000000000006','email','auto','s','b','failed'), (:A,null,'email','auto','s','b','sent'),
  (:B,'50000000-0000-0000-0000-000000000006','app','auto','s','b','sent');
insert into followup_sends (clinic_id, patient_id, step_key, cycle_on, sent_at, answered_at) values
  (:A,'50000000-0000-0000-0000-000000000006','r15','2026-01-01', now() - interval '1 day', null), (:A,'50000000-0000-0000-0000-000000000007','r30','2026-01-01', now() - interval '1 day', now()),
  (:A,'50000000-0000-0000-0000-000000000007','d1','2026-01-01', now() - interval '1 day', null);
select ok(j #>> '{messages,sent}' = '2' and j #>> '{messages,recovered}' = '1' and j #>> '{messages,return_cycles}' = '2' and j #>> '{messages,answered}' = '1', 'mensagens e recuperados: ' || (j -> 'messages')::text)
  from (select ag_report_summary(:A, null, null) j) x;
select ok(x #>> '{rows,0,value_cents}' = '60000' and x #>> '{rows,0,origin}' = 'painel' and x #>> '{rows,0,professional_name}' = 'Admin Teste' and jsonb_array_length(x -> 'rows') = 9 and x ->> 'truncated' = 'false', 'lista com profissional, origem e valor')
  from (select ag_report_list(:A, null, null) x) z;
select ok(x ->> 'truncated' = 'true' and jsonb_array_length(x -> 'rows') = 3, 'corte avisado') from (select ag_report_list(:A, null, null, null, null, 3) x) z;
select como(:'fin');
select ok(ag_report_summary(:A, null, null) ->> 'can_values' = 'true', 'financeiro vê valores');
select como(:'rec');
select ok(j ->> 'can_values' = 'false' and j #>> '{indicators,revenue_cents}' is null and j #>> '{indicators,free_count}' is null and j #>> '{totals,earned_cents}' is null and j #>> '{by_service,0,earned_cents}' is null, 'recepção sem valores no resumo')
  from (select ag_report_summary(:A, null, null) j) x;
select ok(not exists (select 1 from jsonb_array_elements(ag_report_list(:A, null, null) -> 'rows') e where e ->> 'value_cents' is not null or e ->> 'payment_method' is not null or e ->> 'payment_status' is not null), 'recepção sem valor nem pagamento na lista');
select como(:'med');
select ok(erra($q$select ag_report_summary('aaaaaaaa-0000-0000-0000-000000000001', null, null)$q$, 'forbidden'), 'médico sem papel não vê');
select como(:'admb');
select ok(erra($q$select ag_report_summary('aaaaaaaa-0000-0000-0000-000000000001', null, null)$q$, 'forbidden') and erra($q$select ag_report_list('aaaaaaaa-0000-0000-0000-000000000001', null, null)$q$, 'forbidden'), 'outra clínica não vê');

-- ═════════ e-mail mensal
insert into clinic_comm_settings values (:A, true);
insert into ag_report_mail_prefs (professional_id, clinic_id) values ('10000000-0000-0000-0000-0000000000a1', :A);
select ok(private.ag_report_mail_run('2026-12-01') = 0, 'desligado por padrão: nada sai');
select como(:'rec');
select ok(erra($q$select ag_report_mail_save('aaaaaaaa-0000-0000-0000-000000000001', true)$q$, 'FORBIDDEN') and ag_report_tools(:A) ->> 'is_admin' = 'false', 'recepção não liga');
select como(:'adm');
select ag_report_mail_save(:A, true);
select ok(ag_report_tools(:A) #>> '{monthly,enabled}' = 'true', 'admin ligou');
select como('');
select ok(private.ag_report_mail_run('2027-01-01') = 1, 'um e-mail');
select ok(private.ag_report_mail_run('2027-01-01') = 0, 'não repete no mesmo mês');
select ok(count(*) = 1 and bool_and(to_email = 'admin@teste.invalid' and patient_id is null and status = 'pending' and subject like '%dezembro' and body like '%/agenda/relatorios?periodo=mes_anterior%' and body not like '%Paciente Fict%' and body not like '%R$%'),
  'só para o próprio e-mail, com link e sem dado de paciente') from communication_log where source = 'auto' and subject like 'Relatório%';
update professionals set clinic_role = null where id = '10000000-0000-0000-0000-0000000000a1';
update clinics set owner_profile_id = :'admb' where id = :A;
select ok(private.ag_report_mail_run('2027-02-01') = 0, 'quem deixou de ser admin não recebe');
update professionals set clinic_role = 'admin' where id = '10000000-0000-0000-0000-0000000000a1';
update clinics set owner_profile_id = :'adm' where id = :A;
update clinic_comm_settings set email_enabled = false;
select ok(private.ag_report_mail_run('2027-03-01') = 0, 'e-mail da clínica desligado: nada sai');

-- ═════════ gatilhos reais da agenda (contam envios)
create trigger z_tele after insert or update of unit_id, situation on appointments for each row execute function private.tg_appointments_tele_room();
create trigger z_after after insert or update on appointments for each row execute function private.tg_appointments_ag_after();
create trigger z_msg after insert or update on appointments for each row execute function private.tg_appointments_zz_msg();
create trigger z_pre after insert or update on appointments for each row execute function private.tg_appointments_pre_consulta();
insert into pre_consulta_settings values (:A, true);

-- ═════════ unificar serviços
select como(:'rec');
select ok(erra($q$select ag_service_merge('aaaaaaaa-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000003', true)$q$, 'FORBIDDEN') and erra($q$select ag_service_tools('aaaaaaaa-0000-0000-0000-000000000001')$q$, 'FORBIDDEN'), 'só o admin unifica');
select como(:'adm');
select ok(erra($q$select ag_service_merge('aaaaaaaa-0000-0000-0000-000000000001','30000000-0000-0000-0000-00000000000b','30000000-0000-0000-0000-000000000003', true)$q$, 'SERVICE_NOT_FOUND'), 'serviço de outra clínica não entra');
select ok(erra($q$select ag_service_merge('aaaaaaaa-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001', true)$q$, 'SAME_SERVICE'), 'mesmo serviço recusado');
create table antes as select id, service_id, price_cents from appointments;
create table rec_antes as select ag_report_summary(:A, null, null) #>> '{indicators,revenue_cents}' as v;
insert into ag_requests (clinic_id, service_id) values (:A, '30000000-0000-0000-0000-000000000001');
select ok(x ->> 'appointments' = '9' and x ->> 'upcoming' = '1' and x ->> 'requests' = '1' and not exists (select 1 from antes a join appointments b using (id) where a.service_id is distinct from b.service_id), 'prévia conta e não muda: ' || x::text)
  from (select ag_service_merge(:A, '30000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003') x) z;
create table mg as select ag_service_merge(:A, '30000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', true) as j;
select ok(not exists (select 1 from appointments where service_id = '30000000-0000-0000-0000-000000000001') and not (select is_active from fin_services where id = '30000000-0000-0000-0000-000000000001')
  and not exists (select 1 from ag_requests where service_id = '30000000-0000-0000-0000-000000000001'), 'reapontou e desativou');
select ok(ag_report_summary(:A, null, null) #>> '{indicators,revenue_cents}' = v, 'receita não muda ao unificar') from rec_antes;
select ok(ag_service_tools(:A) #>> '{merges,0,appointments}' = '9', 'histórico da unificação');
update appointments set service_id = '30000000-0000-0000-0000-000000000002' where id = (select id from appointments where service_id = '30000000-0000-0000-0000-000000000003' and starts_at < '2025-02-01' limit 1);
select ok(x ->> 'restored' = '8' and x ->> 'kept' = '1', 'desfaz o que ninguém mudou: ' || x::text) from (select ag_service_merge_undo(:A, (select (j ->> 'merge_id')::uuid from mg)) x) z;
select ok((select count(*) from antes a join appointments b using (id) where a.service_id is distinct from b.service_id or a.price_cents is distinct from b.price_cents and b.service_id = '30000000-0000-0000-0000-000000000001') = 1
  and (select is_active from fin_services where id = '30000000-0000-0000-0000-000000000001'), 'volta serviço, valor e ativo');
select ok(erra(format('select ag_service_merge_undo(%L, %L)', 'aaaaaaaa-0000-0000-0000-000000000001', (select j ->> 'merge_id' from mg)), 'ALREADY_UNDONE'), 'não desfaz duas vezes');

-- ═════════ importar histórico
delete from stub_calls;
update appointments set origin = 'importacao' where patient_id = '50000000-0000-0000-0000-000000000002' and starts_at::date = '2025-02-01';
insert into doctoralia_import_items values ('appointment', (select id from appointments where patient_id = '50000000-0000-0000-0000-000000000002' and starts_at::date = '2025-02-01'), true);
create table linhas as select jsonb_build_array(
  '{"line":2,"date":"2025-07-01","time":"09:00","name":"Pessoa Nova Fictícia","service":"Medicina Esportiva","unit":"Manaus","value_cents":66000,"payment":"pix","situation":"realizada","phone":"(92) 99999-0001"}'::jsonb,
  '{"line":3,"date":"2025-08-01","time":"","name":"pessoa nova ficticia","service":"Coisa Nova","unit":"Lugar Nenhum","situation":""}'::jsonb,
  '{"line":4,"date":"2025-02-01","time":"15:00","name":"Paciente Ficticio 2","situation":"realizada"}'::jsonb,
  '{"line":5,"date":"2025-07-01","time":"09:00","name":"Pessoa Nova Fictícia","situation":"realizada"}'::jsonb,
  '{"line":6,"date":"2025-02-30","name":"Alguém","situation":"realizada"}'::jsonb,
  '{"line":7,"date":"2031-01-01","name":"Alguém","situation":"realizada"}'::jsonb,
  '{"line":8,"date":"2025-07-02","name":"","situation":"realizada"}'::jsonb,
  '{"line":9,"date":"2025-07-02","name":"Alguém","situation":"xyz"}'::jsonb,
  '{"line":10,"date":"2025-09-09","name":"Paciente Fictício 3","situation":"faltou","service":"Retorno"}'::jsonb) as j;
select como(:'rec');
select ok(erra($q$select ag_history_import('aaaaaaaa-0000-0000-0000-000000000001', (select j from linhas), '10000000-0000-0000-0000-0000000000a1', 'x.csv', true)$q$, 'FORBIDDEN') and erra($q$select ag_history_list('aaaaaaaa-0000-0000-0000-000000000001')$q$, 'FORBIDDEN'), 'só o admin importa');
select como(:'adm');
select ok(erra($q$select ag_history_import('aaaaaaaa-0000-0000-0000-000000000001', (select j from linhas), '10000000-0000-0000-0000-0000000000b1', 'x.csv', true)$q$, 'PROFESSIONAL_NOT_FOUND'), 'profissional de outra clínica');
create table n0 as select (select count(*) from appointments) a, (select count(*) from patients) p;
create table pv as select ag_history_import(:A, (select j from linhas), '10000000-0000-0000-0000-0000000000a1', 'lista.csv') as j;
select ok(j -> 'counts' = '{"novo":3,"repetido":2,"problema":4,"new_patients":1}', 'prévia: ' || (j -> 'counts')::text || (j -> 'rows')::text) from pv;
select ok((select count(*) from appointments) = a and (select count(*) from patients) = p and not exists (select 1 from ag_history_imports), 'prévia não grava') from n0;
create table im as select ag_history_import(:A, (select j from linhas), '10000000-0000-0000-0000-0000000000a1', 'lista.csv', true) as j;
select ok(j ->> 'imported' = '3' and j ->> 'patients_created' = '1' and (select count(*) from appointments) = a + 3 and (select count(*) from patients) = p + 1, 'gravou 3 consultas e 1 paciente: ' || j::text) from im, n0;
select ok((select count(*) from stub_calls) = 0, 'importada não gera mensagem, lembrete, pré-consulta nem envio: ' || coalesce((select string_agg(what, ',') from stub_calls), ''));
select ok(bool_and(origin = 'importacao' and payment_status is null) and count(*) filter (where situation = 'agendada' and price_cents is null and service_id is null and unit_id is null) = 1
  and count(*) filter (where price_cents = 66000 and timezone = 'America/Manaus' and starts_at = '2025-07-01 09:00-04' and payment_method = 'pix') = 1, 'campos gravados')
  from appointments where id in (select target_id from ag_history_import_items where kind = 'appointment');
select ok((select count(*) from appointment_tele_rooms) = 0, 'sem sala');
select ok(private.doctoralia_automation_blocked((select target_id from ag_history_import_items where kind = 'patient')), 'paciente da planilha fora das automações');
select ok(ag_history_import(:A, (select j from linhas), '10000000-0000-0000-0000-0000000000a1', 'lista.csv', true) -> 'counts' ->> 'novo' = '0' and (select count(*) from appointments) = a + 3, 'importar de novo não duplica') from n0;
select ok(exists (select 1 from jsonb_array_elements(ag_report_list(:A, null, null) -> 'rows') e where e ->> 'origin' = 'planilha') and exists (select 1 from jsonb_array_elements(ag_report_list(:A, null, null) -> 'rows') e where e ->> 'origin' = 'doctoralia'), 'origem na lista');
-- régua: consulta importada de ontem não gera D+1; a do painel gera
insert into followup_settings values (:A, now() - interval '30 days');
select ag_history_import(:A, jsonb_build_array(jsonb_build_object('line', 2, 'date', to_char(private.brt_date(now()) - 2, 'YYYY-MM-DD'), 'name', 'Paciente Fictício 7', 'situation', 'realizada')), '10000000-0000-0000-0000-0000000000a1', 'b.csv', true);
select ok(not exists (select 1 from private.followup_plan(:A, private.brt_date(now())) where patient_id = '50000000-0000-0000-0000-000000000007' and step_key = 'd1'), 'D+1 não sai de consulta importada');
insert into appointments (clinic_id, patient_id, starts_at, situation) values (:A, '50000000-0000-0000-0000-000000000004', now() - interval '2 days', 'realizada');
select ok(exists (select 1 from private.followup_plan(:A, private.brt_date(now())) where patient_id = '50000000-0000-0000-0000-000000000004' and step_key = 'd1'), 'D+1 continua para consulta do painel');
-- homônimos e CPF
select ok(ag_history_import(:A, '[{"line":2,"date":"2025-01-02","name":"Zé Teste","cpf":"11111111111","situation":""},{"line":3,"date":"2025-01-03","name":"Zé Teste","cpf":"22222222222","situation":""}]', '10000000-0000-0000-0000-0000000000a1', 'c.csv') #>> '{counts,problema}' = '2', 'mesmo nome com CPFs diferentes é problema');
-- desfazer
select como(:'admb');
select ok(erra(format('select ag_history_import_undo(%L, %L)', 'aaaaaaaa-0000-0000-0000-000000000001', (select j ->> 'import_id' from im)), 'FORBIDDEN'), 'outra clínica não desfaz');
select como(:'adm');
create table un as select ag_history_import_undo(:A, (select (j ->> 'import_id')::uuid from im)) as x;
select ok(x ->> 'appointments' = '3' and x ->> 'patients' = '1' and (select count(*) from appointments) = a + 2 and (select count(*) from patients) = p, 'desfazer por lote (o outro lote fica): ' || x::text) from un, n0;

-- ═════════ profissionais do filtro (D324)
insert into professionals values ('10000000-0000-0000-0000-0000000000a5', :A, :'admb', 'inactive', null), ('10000000-0000-0000-0000-0000000000a6', :A, :'admb', 'inactive', null);
insert into appointments (clinic_id, patient_id, professional_id, starts_at, situation, type) values (:A, '50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000a5', now() - interval '900 days', 'realizada', 'consulta');
create temp table quem as select null::text p, null::text ids where false;
select como(:'rec'); insert into quem select 'rec', (select string_agg(right(e ->> 'id', 2) || (e ->> 'active'), ',' order by e ->> 'id') from jsonb_array_elements(ag_report_professionals(:A)) e);
select como(:'fin'); insert into quem select 'fin', (select string_agg(right(e ->> 'id', 2) || (e ->> 'active'), ',' order by e ->> 'id') from jsonb_array_elements(ag_report_professionals(:A)) e);
select ok(ids = '00false,a1true,a3true,a5false', 'filtro do perfil ' || p || ': quem atende e quem saiu com histórico: ' || ids) from quem;
-- soma das opções = total, com consulta sem profissional e sem local (D328)
insert into appointments (clinic_id, patient_id, starts_at, situation, type) values (:A, '50000000-0000-0000-0000-000000000001', now() - interval '901 days', 'realizada', 'consulta');
select como(:'rec');
select ok((select sum((ag_report_summary(:A, null, null, null, (e ->> 'id')::uuid) #>> '{totals,total}')::int) from jsonb_array_elements(ag_report_professionals(:A)) e) = (ag_report_summary(:A, null, null) #>> '{totals,total}')::int, 'soma por profissional = total');
select ok((ag_report_summary(:A, null, null, '00000000-0000-0000-0000-000000000000') #>> '{totals,total}')::int = (select count(*) from appointments where clinic_id = :A and unit_id is null and type in ('consulta', 'retorno')), 'sem local filtra');
select como(:'med'); select ok(erra($q$select ag_report_professionals('aaaaaaaa-0000-0000-0000-000000000001')$q$, 'forbidden'), 'profissional comum não lista');
select como(:'admb'); select ok(erra($q$select ag_report_professionals('aaaaaaaa-0000-0000-0000-000000000001')$q$, 'forbidden'), 'outra clínica não lista');
select como(:'adm');

-- ═════════ permissões
select ok(not has_function_privilege('anon', f, 'execute'), 'anon não executa ' || f) from unnest(array['public.ag_report_professionals(uuid)','public.ag_report_summary(uuid,date,date,uuid,uuid)','public.ag_report_list(uuid,date,date,uuid,uuid,int)',
  'public.ag_report_tools(uuid)','public.ag_report_mail_save(uuid,boolean)','public.ag_service_merge(uuid,uuid,uuid,boolean)','public.ag_history_import(uuid,jsonb,uuid,text,boolean)','public.ag_history_import_undo(uuid,uuid)']) f;
select ok(not has_function_privilege('authenticated', 'private.ag_report_mail_run(date)', 'execute') and not has_table_privilege('authenticated', 'public.ag_history_imports', 'select') and not has_table_privilege('authenticated', 'public.ag_report_mail_prefs', 'select'), 'interno fechado');
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.prosecdef and (p.proname like 'ag\_report\_%' or p.proname like 'ag\_history%' or p.proname like 'ag\_service%') and coalesce(array_to_string(p.proconfig, ','), '') not like '%search_path=""%'), 'search_path vazio');

-- ═════════ volume: 5 mil consultas e 3 mil linhas de planilha
drop trigger z_tele on appointments; drop trigger z_after on appointments; drop trigger z_msg on appointments; drop trigger z_pre on appointments;
insert into profiles (id, full_name) select md5('p' || i)::uuid, 'Volume Fictício ' || i from generate_series(1, 1500) i;
insert into patients (id, clinic_id, profile_id) select md5('q' || i)::uuid, :A, md5('p' || i)::uuid from generate_series(1, 1500) i;
insert into appointments (clinic_id, patient_id, professional_id, starts_at, situation, service_id, unit_id)
  select :A, md5('q' || (i % 1500 + 1))::uuid, '10000000-0000-0000-0000-0000000000a1', timestamptz '2022-01-01 08:00-03' + (i * interval '5 hours'), (array['realizada','realizada','faltou','agendada'])[i % 4 + 1],
         '30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001' from generate_series(1, 5000) i;
insert into followup_sends (clinic_id, patient_id, step_key, cycle_on, sent_at) select :A, md5('q' || i)::uuid, 'r15', date '2023-01-01', timestamptz '2023-01-01' from generate_series(1, 500) i;
analyze;
do $$ declare t0 timestamptz; j jsonb; ms numeric; rows_ jsonb; begin
  t0 := clock_timestamp(); j := public.ag_report_summary('aaaaaaaa-0000-0000-0000-000000000001', null, null); ms := extract(epoch from clock_timestamp() - t0) * 1000;
  raise notice 'TEMPO resumo % ms (% consultas)', round(ms), j #>> '{totals,total}'; perform public.ok(ms < 1000, 'resumo abaixo de 1 s');
  t0 := clock_timestamp(); j := public.ag_report_list('aaaaaaaa-0000-0000-0000-000000000001', null, null); ms := extract(epoch from clock_timestamp() - t0) * 1000;
  raise notice 'TEMPO lista % ms (% linhas)', round(ms), jsonb_array_length(j -> 'rows'); perform public.ok(ms < 1000, 'lista abaixo de 1 s');
  select jsonb_agg(jsonb_build_object('line', i + 1, 'date', to_char(date '2015-01-01' + i, 'YYYY-MM-DD'), 'name', 'Volume Fictício ' || (i % 1500 + 1), 'situation', 'realizada', 'service', 'Medicina Esportiva')) into rows_ from generate_series(1, 3000) i;
  t0 := clock_timestamp(); j := public.ag_history_import('aaaaaaaa-0000-0000-0000-000000000001', rows_, '10000000-0000-0000-0000-0000000000a1', 'v.csv'); ms := extract(epoch from clock_timestamp() - t0) * 1000;
  raise notice 'TEMPO prévia de 3000 linhas % ms (%)', round(ms), j -> 'counts'; perform public.ok(ms < 3000, 'prévia abaixo de 3 s');
  t0 := clock_timestamp(); j := public.ag_history_import('aaaaaaaa-0000-0000-0000-000000000001', rows_, '10000000-0000-0000-0000-0000000000a1', 'v.csv', true); ms := extract(epoch from clock_timestamp() - t0) * 1000;
  raise notice 'TEMPO gravação de 3000 linhas % ms', round(ms); perform public.ok((j ->> 'imported')::int = 2999, 'gravou o que era novo');
end $$;
select msg from t where not ok;
select 'FIM|' || count(*) || '|' || count(*) filter (where not ok) from t;
