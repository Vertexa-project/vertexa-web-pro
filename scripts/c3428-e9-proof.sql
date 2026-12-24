-- Prova da Entrega 9. Cada linha que falha aparece como FALHA; a última linha é "FIM|asserções|falhas".
create table t (ok boolean, msg text);
grant all on t to public;
create function public.ok(c boolean, m text) returns void language plpgsql as $$ begin insert into t values (coalesce(c, false), m); if not coalesce(c, false) then raise warning 'FALHA: %', m; end if; end $$;
create function public.err(q text) returns text language plpgsql as $$ begin execute q; return 'sem erro'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function public.asp(p uuid) returns void language sql as $$ select set_config('app.profile', coalesce(p::text, ''), false); select null::void $$;
grant execute on function public.ok(boolean, text), public.err(text), public.asp(uuid) to public;
-- relógio da prova: hoje às p_h de Brasília
create function public.clock(p_h text) returns void language plpgsql as $$ begin
  execute format('create or replace function private.followup_now() returns timestamptz language sql stable set search_path = %L as %L', '',
    format('select ((now() at time zone ''America/Sao_Paulo'')::date + time %L) at time zone ''America/Sao_Paulo''', p_h));
end $$;
select clock('10:00');

\set c '''c0000000-0000-0000-0000-000000000001'''
\set c2 '''c0000000-0000-0000-0000-000000000002'''
\set adm '''20000000-0000-0000-0000-000000000001'''
\set dr '''20000000-0000-0000-0000-000000000002'''
\set rec '''20000000-0000-0000-0000-000000000003'''
\set fin '''20000000-0000-0000-0000-000000000004'''
\set est '''20000000-0000-0000-0000-000000000005'''
\set adm2 '''20000000-0000-0000-0000-000000000006'''
\set prdr '''30000000-0000-0000-0000-000000000002'''
insert into profiles (id, full_name, email, auth_user_id) values (:adm,'Admin Teste','admin@teste.invalid',:adm),(:dr,'Dra. Teste','dra@teste.invalid',:dr),(:rec,'Recepção Teste',null,:rec),
  (:fin,'Financeiro Teste',null,:fin),(:est,'Estoque Teste',null,:est),(:adm2,'Admin Outra',null,:adm2);
insert into clinics values (:c,'Clínica Teste',:adm),(:c2,'Outra Clínica',:adm2);
insert into professionals (id, clinic_id, profile_id) values ('30000000-0000-0000-0000-000000000001',:c,:adm),(:prdr,:c,:dr),('30000000-0000-0000-0000-000000000003',:c,:rec),
  ('30000000-0000-0000-0000-000000000004',:c,:fin),('30000000-0000-0000-0000-000000000005',:c,:est),('30000000-0000-0000-0000-000000000006',:c2,:adm2);
insert into clinic_staff_roles values (:c,'30000000-0000-0000-0000-000000000003','recepcao'),(:c,'30000000-0000-0000-0000-000000000004','financeiro'),(:c,'30000000-0000-0000-0000-000000000005','estoquista');

create function public.pid(n int) returns uuid language sql immutable as $$ select ('10000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function public.newp(n int, app boolean, p_clinic uuid default 'c0000000-0000-0000-0000-000000000001') returns uuid language plpgsql as $$
declare v uuid := pid(n); u uuid := ('40000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid;
begin
  insert into profiles (id, full_name, email, auth_user_id) values (u, 'Paciente ' || lpad(n::text, 3, '0'), 'p' || n || '@teste.invalid', case when app then u end);
  insert into patients (id, clinic_id, profile_id) values (v, p_clinic, u);
  return v;
end $$;
create function public.hoje() returns date language sql stable as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;
-- consulta realizada há d dias, com retorno em "ret" (dias a partir de hoje)
create function public.visit(n int, d int, ret int default null, c uuid default 'c0000000-0000-0000-0000-000000000001') returns void language plpgsql as $$ begin
  insert into appointments (clinic_id, patient_id, professional_id, starts_at, situation) values (c, pid(n), '30000000-0000-0000-0000-000000000002', ((hoje() - d) + time '09:00') at time zone 'America/Sao_Paulo', 'realizada');
  insert into clinical_encounters (clinic_id, patient_id, finalized_at, return_on) values (c, pid(n), ((hoje() - d) + time '10:00') at time zone 'America/Sao_Paulo', hoje() + ret);
end $$;
create function public.exam(n int, d int, pend int, rec int) returns void language plpgsql as $$ declare o uuid; begin
  insert into exam_orders (clinic_id, patient_id, created_at) values ('c0000000-0000-0000-0000-000000000001', pid(n), now() - make_interval(days => d)) returning id into o;
  insert into exam_order_items (order_id, clinic_id, patient_id, name, status, received_at)
  select o, 'c0000000-0000-0000-0000-000000000001', pid(n), 'item ' || g, case when g <= pend then 'pending' else 'received' end, case when g > pend then now() - interval '5 days' end
    from generate_series(1, pend + rec) g;
end $$;
create function public.sit(n int) returns text language sql as $$ select followup_detail(pid(n)) -> 'patient' ->> 'situation' $$;
create function public.sends(n int) returns int language sql security definer as $$ select count(*)::int from followup_sends where patient_id = pid(n) $$;

select newp(1, true), newp(2, true), newp(3, false), newp(4, false), newp(5, true), newp(6, true), newp(7, false), newp(8, true), newp(9, true), newp(90, true, :c2);
select visit(1, 61, -1);                                   -- retorno de 60 dias venceu ontem
select visit(2, 25, 5);                                    -- a vencer
select visit(3, 40); select exam(3, 31, 2, 0);             -- sem exame
select visit(4, 20); select exam(4, 10, 1, 1);             -- exame pendente
select visit(5, 200);                                      -- inativo
select visit(6, 3);                                        -- em dia
select visit(8, 61, -1); insert into appointments (clinic_id, patient_id, starts_at) values (:c, pid(8), now() + interval '3 days');  -- vencido mas já marcou
select visit(90, 61, -1, :c2);
insert into professional_patient_links (professional_id, patient_id) values (:prdr, pid(1)), (:prdr, pid(2));

select ok((select count(*) from notifications) = 0 and (select count(*) from communication_log) = 0 and (select count(*) from followup_sends) = 0
  and (select count(*) from clinic_features) = 0, 'aplicar as migrações não envia nem liga nada');
select ok(private.followup_run() = 0 and private.followup_digest_run() = 0 and (select count(*) from notifications) = 0, 'rotinas com tudo desligado não fazem nada');

-- situações
select asp(:adm);
select ok(sit(1) = 'retorno_vencido', 'retorno de 60 dias vencido aparece no dia seguinte');
select ok(sit(2) = 'retorno_a_vencer', 'retorno a vencer em 5 dias');
select ok(sit(3) = 'sem_exame', 'sem exame depois de 30 dias');
select ok(sit(4) = 'exame_pendente', 'exame pendente (entregou parte)');
select ok(sit(5) = 'inativo', 'inativo depois de 180 dias');
select ok(sit(6) = 'em_dia', 'em dia');
select ok(sit(7) = 'sem_consulta', 'cadastrado sem consulta');
select ok(sit(8) = 'em_dia', 'quem já marcou não está vencido');
select followup_action(pid(6), 'close', 'mudou de cidade');
select ok(sit(6) = 'encerrado', 'marcado como encerrado');
select followup_action(pid(6), 'reopen');
select ok((followup_list(:c) ->> 'total')::int = 9, 'admin vê os 9 da clínica');
select ok(followup_list(:c, '{"situation":"retorno_vencido"}') -> 'items' -> 0 ->> 'patient_id' = pid(1)::text and (followup_list(:c, '{"situation":"retorno_vencido"}') ->> 'total')::int = 1, 'filtro por situação');
select ok((followup_list(:c, '{"channel":"app"}') ->> 'total')::int = 6 and (followup_list(:c, '{"channel":"sem_canal"}') ->> 'total')::int = 3, 'filtro por canal');
select ok((followup_list(:c, '{"last_visit":"mais180"}') ->> 'total')::int = 1 and (followup_list(:c, '{"last_visit":"nunca"}') ->> 'total')::int = 2, 'filtro por última consulta');
select ok(jsonb_array_length(followup_list(:c, '{}', 3, 6) -> 'items') = 3, 'paginação no servidor');
-- papéis
select asp(:dr);
select ok((followup_list(:c) ->> 'total')::int = 2, 'profissional vê só quem atende');
select ok(err(format('select followup_detail(%L)', pid(3))) like '42501%', 'profissional não abre quem não atende');
select asp(:rec);
select ok((followup_list(:c) ->> 'total')::int = 9 and (followup_list(:c) ->> 'clinical')::boolean = false, 'recepção vê a lista sem dado clínico');
select asp(:fin);
select ok(err(format('select followup_list(%L)', :c)) like '42501%', 'financeiro não vê');
select asp(:est);
select ok(err(format('select followup_list(%L)', :c)) like '42501%' and err(format('select followup_detail(%L)', pid(1))) like '42501%', 'estoque não vê');
select asp(:adm2);
select ok(err(format('select followup_list(%L)', :c)) like '42501%' and err(format('select followup_detail(%L)', pid(1))) like '42501%'
  and err(format('select followup_action(%L, ''pause'')', pid(1))) like '42501%' and err(format('select followup_send_now(%L)', pid(1))) like '42501%'
  and err(format('select followup_consent_register(%L, true)', pid(1))) like '42501%' and err(format('select followup_config_save(%L, true, null)', :c)) like '42501%', 'outra clínica não acessa nada');
select ok(not has_function_privilege('anon', 'public.followup_list(uuid,jsonb,int,int)', 'execute') and not has_function_privilege('anon', 'public.followup_send_now(uuid,text,text)', 'execute')
  and not has_function_privilege('authenticated', 'private.followup_run(uuid)', 'execute') and not has_function_privilege('authenticated', 'private.auto_msg_take(uuid,text)', 'execute')
  and not has_function_privilege('authenticated', 'private.followup_digest_run()', 'execute') and not has_table_privilege('authenticated', 'public.followup_sends', 'select'), 'permissões fechadas');

-- ── régua ligada: nada do histórico sai, e sem consentimento nada sai
select asp(:adm);
select visit(9, 100, -40);                                 -- retorno vencido há 40 dias: já passou
select followup_config_save(:c, true, null);
select ok((select count(*) from followup_settings) = 1, 'ligar grava o dia');
update followup_settings set activated_at = now() - interval '3 days';      -- como se tivesse ligado há 3 dias
select ok(private.followup_run() = 0 and (select count(*) from followup_sends) = 0, 'sem consentimento a régua não envia');
update followup_settings set activated_at = now();
select followup_consent_register(pid(n), true) from generate_series(1, 9) n;
select clock('07:59');
select ok(private.followup_run() = 0, 'antes das 8h não envia');
select clock('20:00');
select ok(private.followup_run() = 0, 'às 20h não envia mais');
select ok(not private.auto_msg_ok(pid(1)), 'às 20h os outros remetentes também esperam');
select clock('08:00');
insert into stub_imported values (pid(2));
select ok(private.followup_run() = 0 and (select count(*) from followup_sends) = 0, 'no dia em que liga, nada do que já venceu sai');
update followup_settings set activated_at = now() - interval '3 days';      -- como se tivesse ligado há 3 dias
select ok(private.followup_run() > 0, 'às 8h envia');
select ok(sends(1) = 1 and (select step_key from followup_sends where patient_id = pid(1)) = 'r0', 'um passo só: o do retorno vencido ontem');
select ok(sends(9) = 0, 'passo vencido antes de ligar (40 dias) não sai');
select ok(sends(2) = 0, 'importado sem login fica de fora');
select ok(sends(8) = 0, 'quem já marcou não recebe lembrete de retorno');
select ok(private.followup_run() = 0, 'segunda rodada no mesmo dia não repete');
select ok((select count(*) from communication_log l where l.source = 'auto' and l.body ~* '(exame de|cid|diagn|mg\M)') = 0, 'texto sem dado clínico');

-- ── limite central: nunca 3 na semana, somando os remetentes
select asp(:adm);
insert into patients (id, clinic_id, profile_id) values (pid(20), :c, null);
insert into reengagement_sends (patient_id, anchor_day, step) values (pid(20), hoje(), 1);
insert into campaign_sends (campaign_id, patient_id, period_key) values (gen_random_uuid(), pid(20), 'a');
insert into reengagement_sends (patient_id, anchor_day, step) values (pid(20), hoje(), 2);
insert into campaign_sends (campaign_id, patient_id, period_key) values (gen_random_uuid(), pid(20), 'b');
select ok((select count(*) from reengagement_sends where patient_id = pid(20)) + (select count(*) from campaign_sends where patient_id = pid(20)) = 2
  and (select count(*) from patient_auto_messages where patient_id = pid(20)) = 2, 'reengajamento e campanha param no 2');
insert into reengagement_sends (patient_id, anchor_day, step) values (pid(20), hoje(), 1) on conflict do nothing;
select ok((select count(*) from patient_auto_messages where patient_id = pid(20)) = 2, 'repetido não conta duas vezes');
-- medicação e cobrança da agenda
select newp(21, true), newp(22, true);
insert into patient_auto_messages (clinic_id, patient_id, source) select :c, pid(n), 'x' from (values (21),(21),(22)) v(n);
update patient_auto_messages set sent_at = private.followup_now() - interval '1 day' where source = 'x';
insert into clinic_med_settings values (:c, true);
insert into med_items (id, name) values ('50000000-0000-0000-0000-000000000001', 'Item');
insert into med_applications (id, clinic_id, patient_id, item_id, scheduled_on) values ('51000000-0000-0000-0000-000000000021', :c, pid(21), '50000000-0000-0000-0000-000000000001', hoje()),
  ('51000000-0000-0000-0000-000000000022', :c, pid(22), '50000000-0000-0000-0000-000000000001', hoje());
insert into med_reminders (clinic_id, patient_id, application_id, due_on) values (:c, pid(21), '51000000-0000-0000-0000-000000000021', hoje()), (:c, pid(22), '51000000-0000-0000-0000-000000000022', hoje());
select private.med_dispatch(:c);
select ok((select count(*) from notifications where patient_id = pid(21)) = 0 and (select status from med_reminders where patient_id = pid(21)) = 'scheduled', 'medicação barrada no limite fica para depois');
select ok((select count(*) from notifications where patient_id = pid(22)) = 1, 'medicação com vaga sai e conta');
insert into appointments (id, clinic_id, patient_id, starts_at, situation) values ('60000000-0000-0000-0000-000000000022', :c, pid(22), now() + interval '2 days', 'agendada');
insert into ag_reminders (clinic_id, appointment_id, patient_id, kind, ref_starts_at, due_at)
  select :c, id, patient_id, k, starts_at, now() - interval '1 minute' from appointments, (values ('cobranca'), ('lembrete')) x(k) where id = '60000000-0000-0000-0000-000000000022';
select private.ag_dispatch(:c);
select ok((select status from ag_reminders where kind = 'cobranca') = 'scheduled' and (select status from ag_reminders where kind = 'lembrete') = 'sent', 'lembrete de consulta marcada não conta; cobrança respeita o limite');
-- mensagem manual conta para o automático
select newp(23, true);
insert into communication_log (clinic_id, patient_id, channel, source, subject, body, status, created_by_profile_id) values
  (:c, pid(23), 'app', 'manual', 'a', 'a', 'sent', :adm), (:c, pid(23), 'email', 'manual', 'a', 'a', 'sent', :adm), (:c, pid(23), 'app', 'manual', 'b', 'b', 'sent', :adm);
select ok(private.auto_msg_count(pid(23)) = 2 and not private.auto_msg_ok(pid(23)), 'duas manuais (app e e-mail contam uma) fecham a semana');
select ok(err(format('select followup_send_now(%L)', pid(23))) like '%WEEKLY_LIMIT%', 'Enviar agora também respeita o limite');
-- disparo em massa: conta no limite, pula quem já tem 2, some com quem saiu e respeita o horário
select newp(26, true), newp(27, true), newp(28, true);
update profiles set status = 'inactive' where id in (select profile_id from patients where id not in (pid(26), pid(27), pid(28)));
insert into patient_auto_messages (clinic_id, patient_id, source, sent_at) select :c, pid(27), 'x', private.followup_now() - interval '1 day' from generate_series(1, 2);
select followup_consent_register(pid(28), false);
select ok(preview_broadcast(:c, 'all') = 1, 'contagem do disparo já tira quem está no limite e quem saiu');
select ok((send_broadcast(:c, 'all', null, 'Aviso', 'Olá, {nome}') ->> 'recipients')::int = 1 and private.auto_msg_count(pid(26)) = 1, 'disparo sai para quem tem vaga e conta');
select ok((send_broadcast(:c, 'all', null, 'Aviso', 'Olá') ->> 'recipients')::int = 1 and (send_broadcast(:c, 'all', null, 'Aviso', 'Olá') ->> 'recipients')::int = 0, 'terceiro disparo na semana não sai');
select clock('21:00');
select ok(err(format('select send_broadcast(%L, %L, null, %L, %L)', :c, 'all', 'a', 'b')) like '%OUT_OF_WINDOW%', 'disparo fora das 8h às 20h é recusado');
select clock('10:00');
update profiles set status = 'active';
-- duas conexões ao mesmo tempo
select newp(24, true);
select followup_consent_register(pid(24), true);
\setenv E9CONN :conn
create extension if not exists dblink;
select dblink_connect('b', :'conn');
begin;
select ok(private.auto_msg_take(pid(24), 'a'), 'primeira conexão pega a vaga');
select ok((select r from dblink('b', 'select private.auto_msg_take(''10000000-0000-0000-0000-000000000024'', ''b'')') as x(r boolean)) = false, 'segunda conexão não passa junto');
commit;
select dblink_disconnect('b');

-- ── Enviar agora, canal e-mail, rascunho
select newp(30, false);
select ok(err(format('select followup_send_now(%L)', pid(30))) like '%NO_CHANNEL%', 'sem canal não envia');
insert into clinic_comm_settings values (:c, true);
select followup_save_draft(pid(30), 'r0', 'Oi', 'Olá, {nome}! Agende na {clinica}: {link}');
select ok((followup_send_now(pid(30), null, 'Olá, {nome}! Vamos marcar? {link}') ->> 'channel') = 'email', 'sem app vai por e-mail');
select ok((select status = 'pending' and body like 'Olá, Paciente! Vamos marcar?%/avisos/%' from communication_log where patient_id = pid(30)), 'e-mail na fila com a saída de um toque');
select ok(err(format('select followup_send_now(%L, null, %L)', pid(30), 'Seu resultado: 10 mg')) like '%CLINICAL_TERM%', 'termo clínico é recusado');
select ok(err(format('select followup_save_draft(%L, ''r0'', ''a'', %L)', pid(30), '{senha}')) like '%INVALID_VARIABLE%' and err(format('select followup_save_draft(%L, ''r0'', ''a'', %L)', pid(30), 'veja http://x.co')) like '%LINK_NOT_ALLOWED%', 'variável e link fora da lista são recusados');
-- a caixa mostra o link pronto: editar uma palavra e salvar ou enviar tem de funcionar
select ok(err(format('select followup_save_draft(%L, ''r0'', ''a'', %L)', pid(30), 'Oi! ' || (followup_rules_detail(pid(30)) -> 'next' ->> 'body'))) = 'sem erro', 'editar o texto mostrado e salvar');
select ok((select draft_body like 'Oi! %{link}%' and draft_body not like '%https:%' from patient_followup_state where patient_id = pid(30)), 'rascunho guarda {link}, não o endereço');
select ok(err(format('select private.followup_check_text(private.followup_relink(%L, %L))', pid(30), 'veja https://outro.site/x')) like '%LINK_NOT_ALLOWED%', 'endereço de fora segue recusado');
-- D319: termos de saúde e endereço sem http
select ok(err(format('select private.followup_check_text(%L)', x)) like '%CLINICAL_TERM%', 'recusa: ' || x) from unnest(array['Seu exame de glicose deu 180, diabetes.', 'Sua pressão arterial subiu', 'Tome o Ozempic', 'Seus remédios chegaram',
  'Você está com 82 kg', 'A medida foi 12 por 8', 'Seu exame deu 180', 'Sobre a sua hipertensão', 'Traga a semaglutida', 'RESULTADOS prontos', 'Sua injeção é amanhã']) x;
select ok(err(format('select private.followup_check_text(%L)', x)) like '%LINK_NOT_ALLOWED%', 'recusa endereço: ' || x) from unnest(array['exemplo-externo.com.br/promo', 'bit.ly/abc123', 'veja clinica.com.br', 'WWW.X.COM', 'ftp://a', 'wa.me/5592']) x;
select ok(err(format('select private.followup_check_text(%L)', x)) = 'sem erro', 'aceita: ' || x) from unnest(array['Olá, {nome}! Seu retorno é 15/01/2027 às 14:30.', 'Traga seus exames.Até breve!', 'Ligue (92) 99999-0000', 'Treine 3x por semana', 'Dra. Ana e equipe', 'Sem pressão, no seu tempo']) x;
select ok((select bool_and(err(format('select private.followup_check_text(%L)', d.subject || ' ' || d.body)) = 'sem erro') from private.followup_defaults() d), 'os textos padrão passam na trava');
update clinics set name = 'Centro de Obesidade Teste' where id = :c;
select ok(err(format('select followup_save_draft(%L, ''r0'', %L, %L)', pid(30), 'Centro de Obesidade Teste', 'Oi do Centro de Obesidade Teste')) = 'sem erro', 'nome da clínica não conta como dado de saúde');
update clinics set name = 'Clínica Teste' where id = :c;
select followup_save_draft(pid(30), 'r0', 'Oi', 'Olá, {nome}! Agende na {clinica}: {link}');
select ok(err(format('select followup_config_save(%L, null, %L)', :c, s)) like '%INVALID_DAYS%', 'dias recusados: ' || s) from unnest(array['[{"key":"d15","days":null}]', '[{"key":"d15","days":0}]', '[{"key":"d15","days":""}]', '[{"key":"r0","days":366}]', '[{"key":"r0","days":1.5}]']) s;
select ok(err(format('select followup_config_save(%L, null, %L)', :c, '[{"key":"r0","days":0}]')) = 'sem erro', 'dia do retorno aceita 0');
select ok(followup_rules_detail(pid(8)) -> 'next' ->> 'step' is not null or followup_rules_detail(pid(8)) -> 'next' ->> 'body' not like '%ainda não foi marcado%', 'quem tem horário marcado não lê que falta marcar');
select ok(not exists (select 1 from private.followup_defaults() d where d.body ~* '\m(hoje|ontem|amanhã)\M'), 'texto padrão não afirma dia');
select asp(:rec);
select ok(err(format('select followup_save_draft(%L, ''r0'', ''a'', ''b'')', pid(30))) like '42501%', 'recepção não escreve texto');
select followup_send_now(pid(30), 'Assunto livre', 'texto livre da recepção');
select ok((select count(*) from communication_log where patient_id = pid(30) and body like '%texto livre%') = 0, 'recepção manda só o modelo');

-- ── resposta "com dificuldade"
select asp(:adm);
select newp(40, true); select visit(40, 15);
select followup_consent_register(pid(40), true);
select private.followup_run(:c);
select ok((select step_key from followup_sends where patient_id = pid(40)) = 'd15', 'D+15 enviado');
select asp(('40000000-0000-0000-0000-000000000040')::uuid);
set role authenticated;
select ok(followup_me() -> 'question' ->> 'send_id' is not null, 'paciente vê a pergunta');
select followup_reply((followup_me() -> 'question' ->> 'send_id')::uuid, 'com_dificuldade');
select ok(followup_me() -> 'question' = 'null'::jsonb, 'respondida some');
reset role;
select ok((select paused_reason from patient_followup_state where patient_id = pid(40)) = 'dificuldade', 'com dificuldade pausa a régua');
select ok((select count(*) from followup_alerts where patient_id = pid(40) and kind = 'dificuldade' and resolved_at is null) = 1, 'com dificuldade cria aviso');
select asp(:adm);
select ok(followup_alerts_list(:c) @> jsonb_build_array(jsonb_build_object('kind', 'dificuldade', 'patient_id', pid(40))), 'aviso aparece para a equipe');
select asp(:rec);
select ok(followup_alerts_list(:c) = '[]'::jsonb and followup_detail(pid(40)) -> 'patient' ->> 'paused_reason' = 'manual' and followup_rules_detail(pid(40)) -> 'replies' = '[]'::jsonb
  and err(format('select followup_action(%L, ''resume'')', pid(40))) like '42501%', 'recepção não vê a resposta nem retoma');
select asp(:adm);
select ok((select count(*) from private.followup_plan(:c, hoje(), pid(40))) = 0, 'pausado não tem próximo passo');

-- ── para sozinha: exame entregue e retorno marcado
select newp(41, true); select visit(41, 40); select exam(41, 30, 1, 0);
select ok(exists (select 1 from private.followup_plan(:c, hoje(), pid(41)) where step_key = 'd30'), 'exame não entregue no D+30');
update exam_order_items set status = 'received' where patient_id = pid(41);
select ok(not exists (select 1 from private.followup_plan(:c, hoje(), pid(41)) where step_key in ('d7','d30','d45')), 'entregou o exame: para');
select newp(42, true); select visit(42, 60, 0);
select ok(exists (select 1 from private.followup_plan(:c, hoje(), pid(42)) where step_key = 'r0'), 'retorno hoje no plano');
insert into appointments (clinic_id, patient_id, starts_at) values (:c, pid(42), now() + interval '5 days');
select ok(not exists (select 1 from private.followup_plan(:c, hoje(), pid(42)) where step_key like 'r%'), 'agendou: para');
-- sem resposta depois do R+30
select newp(43, true); select visit(43, 90, -30);
update followup_settings set activated_at = now() - interval '1 day';
select followup_consent_register(pid(43), true);
select private.followup_run(:c);
select ok(sit(43) = 'sem_resposta' and exists (select 1 from followup_alerts where patient_id = pid(43) and kind = 'sem_resposta'), 'R+30 sem resposta: situação e aviso');
-- exame recebido sem análise: tarefa que some
update followup_settings set activated_at = now() - interval '10 days';
select ok(followup_alerts_list(:c) @> '[{"kind":"exame_sem_analise"}]', 'exame sem análise há 3 dias vira tarefa');
select followup_exam_analyzed(id) from exam_order_items where status = 'received';
select ok(not followup_alerts_list(:c) @> '[{"kind":"exame_sem_analise"}]', 'analisado: a tarefa some');
-- semana inteira: nenhum paciente passa de 2
select ok((select coalesce(max(n), 0) from (select count(*) n from followup_sends group by patient_id) x) <= 2
  and (select max(n) from (select count(*) n from patient_auto_messages where source <> 'x' group by patient_id) y) <= 2, 'ninguém passa de 2 automáticas');

-- ── saída com um toque pelo link, sem login
select asp(null);
set role anon;
reset role;
select private.followup_token(pid(3)) as tk \gset
set role anon;
select ok((followup_public(:'tk') ->> 'clinic_name') = 'Clínica Teste' and (followup_public('nada') ->> 'available')::boolean = false, 'página do link');
select followup_public_stop(:'tk');
reset role;
select ok(private.followup_consent_of(pid(3)) = false and not private.auto_msg_ok(pid(3)), 'saiu pelo link: nada automático');
select asp(:adm);
select ok(err(format('select followup_consent_register(%L, true)', pid(3))) like '%PATIENT_OPTED_OUT%', 'a equipe não desfaz a saída do paciente');
select ok(err(format('select followup_send_now(%L)', pid(3))) like '%OPTED_OUT%', 'Enviar agora respeita a saída');
-- desligar a régua: outros remetentes voltam ao de antes, a saída continua
select followup_config_save(:c, false, null);
select newp(44, true); select visit(44, 60, 0); select followup_consent_register(pid(44), true);
select ok(private.followup_run() = 0 and sends(44) = 0, 'régua desligada não envia nem com passo vencendo hoje');
select clock('23:00');
select ok(private.auto_msg_ok(pid(20)) and not private.auto_msg_ok(pid(3)) and private.followup_run() = 0, 'régua desligada: sem limite novo, saída mantida');
select followup_config_save(:c, true, null);
select ok((select activated_at > now() - interval '1 minute' from followup_settings), 'religar vale daqui para a frente');
select clock('10:00');

-- ── resumo diário
select asp(:dr);
select ok(private.followup_digest_run() = 0, 'resumo desligado não envia');
select followup_digest_save(:c, true, true);
select asp(:adm2);
select followup_digest_save(:c2, true, true);
delete from clinical_encounters where clinic_id = :c2; delete from appointments where clinic_id = :c2;
select ok(private.followup_digest_run() = 1, 'só quem tem pendência recebe (clínica sem pendência não)');
select ok((select count(*) from followup_digests where clinic_id = :c2) = 0, 'resumo sem pendência não é enviado');
select ok((select (counts ->> 'retornos_vencidos')::int = 1 and emailed from followup_digests where clinic_id = :c), 'resumo do profissional conta só os dele');
select ok((select count(*) = 1 and bool_and(body !~ 'Paciente 0' and body like '%Retornos vencidos: 1%' and to_email = 'dra@teste.invalid') from communication_log where subject = 'Resumo do dia'), 'e-mail na fila, sem nome de paciente');
select ok(private.followup_digest_run() = 0, 'um resumo por dia');
select asp(:rec);
select ok((followup_digest(:c) ->> 'available')::boolean = false and err(format('select followup_digest_save(%L, true, true)', :c)) like '42501%', 'recepção não tem resumo');

-- ── LGPD e volume
select asp(('40000000-0000-0000-0000-000000000040')::uuid);
select ok(my_data_export() ?& array['patient_followup_state','patient_comm_consents','followup_sends','followup_alerts','patient_auto_messages'] and jsonb_array_length(my_data_export() -> 'followup_sends') = 1, 'exportação LGPD inclui os dados novos');
select asp(:adm);
select newp(n, n % 2 = 0), visit(n, 1 + n % 300, case when n % 3 = 0 then (n % 40) - 20 end) from generate_series(100, 599) n;
analyze;
\timing on
\o /dev/null
select clock_timestamp() as t0 \gset
select followup_list(:c);
select round(extract(epoch from clock_timestamp() - :'t0') * 1000) as ms \gset
\o
\timing off
select 'TEMPO|lista com 500+ pacientes: ' || :ms || ' ms';
select ok(:ms < 2000, 'lista com 500 pacientes abaixo de 2 s');

select 'FIM|' || count(*) || '|' || count(*) filter (where not ok) from t;
