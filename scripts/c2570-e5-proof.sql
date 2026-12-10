-- Prova SQL da Entrega 5 do cartão 2570 (mensagens automáticas da consulta e mensagens rápidas). Roda em begin..rollback; a última consulta devolve "<n>|<falhas>".
-- Uso: scripts/c2570-e5-sql-proof.sh (aplica stubs, migrações E1/A1/E7/E2/E3/E4 e a da E5 duas vezes, e roda este arquivo).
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
select pg_temp.chk('Z0 fixture: clínica A com 6 pacientes', (select count(*) = 6 from public.patients where clinic_id = pg_temp.f('c')));

-- ajudantes da E5
create function pg_temp.cnt(p_sql text) returns bigint language plpgsql security definer as $$ declare n bigint; begin execute p_sql into n; return n; end $$;
create function pg_temp.msgs(p_pat text) returns bigint language sql security definer as $$ select count(*) from public.notifications where patient_id = pg_temp.f(p_pat) $$;
create function pg_temp.logs(p_appt uuid, p_kind text, p_channel text default null) returns bigint language sql security definer as $$
  select count(*) from public.communication_log where ref_id = p_appt and msg_kind = p_kind and (p_channel is null or channel = p_channel) $$;
create function pg_temp.rem(p_appt uuid, p_kind text, p_status text default null) returns bigint language sql security definer as $$
  select count(*) from public.ag_reminders where appointment_id = p_appt and kind = p_kind and (p_status is null or status = p_status) $$;
create function pg_temp.appt(p_pat text, p_pro text, p_in interval, p_title text default 'T') returns uuid language plpgsql security definer as $$
declare v uuid;
begin
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation)
  values (pg_temp.f('c'), case when p_pat is null then null else pg_temp.f(p_pat) end, pg_temp.f(p_pro), p_title, now() + p_in, now() + p_in + interval '30 minutes', 'consulta', 'agendada') returning id into v;
  return v;
end $$;
create function pg_temp.save1(p_kind text, p_en boolean, p_lead int default null, p_sub text default null, p_body text default null, p_app boolean default true, p_mail boolean default true) returns void language sql as $$
  select public.ag_msg_save(pg_temp.f('c'), jsonb_build_array(jsonb_build_object('kind', p_kind, 'enabled', p_en, 'lead_hours', p_lead, 'subject', p_sub, 'body', p_body, 'send_app', p_app, 'send_email', p_mail))) $$;
create function pg_temp.dispatch() returns jsonb language sql security definer as $$ select private.ag_dispatch(null, null) $$;
create function pg_temp.body_of(p_appt uuid, p_kind text, p_channel text) returns text language sql security definer as $$
  select body from public.communication_log where ref_id = p_appt and msg_kind = p_kind and channel = p_channel order by created_at desc limit 1 $$;
create function pg_temp.enq(p_appt uuid, p_kind text) returns boolean language sql security definer as $$ select private.ag_msg_enqueue(a, p_kind) from public.appointments a where a.id = p_appt $$;
grant execute on function pg_temp.enq(uuid, text), pg_temp.cnt(text), pg_temp.msgs(text), pg_temp.logs(uuid, text, text), pg_temp.rem(uuid, text, text), pg_temp.appt(text, text, interval, text),
  pg_temp.save1(text, boolean, int, text, text, boolean, boolean), pg_temp.dispatch(), pg_temp.body_of(uuid, text, text) to public;
update public.profiles set email = 'mariana@exemplo.test' where id = pg_temp.f('prof_pac');
update public.profiles set email = 'dois@exemplo.test' where id = pg_temp.f('prof_pac2');
update public.profiles set email = 'quatro@exemplo.test' where id = pg_temp.f('prof_pac4');
update public.patients set accepts_email = false where id = pg_temp.f('pat4');
do $t$ declare v uuid; begin insert into public.patients (clinic_id) values (pg_temp.f('c')) returning id into v; insert into fx values ('patx', v); end $t$;
create temp table ev (k text primary key, v uuid); grant all on ev to authenticated, service_role;

-- ═════════ A. Tudo nasce desligado; permissões da tela
select pg_temp.as_user('recep');
select pg_temp.chk('A1 recepção vê: cinco tipos, todos desligados; pedido 48 h e lembrete 24 h; sem poder editar',
  (select count(*) = 5 and bool_and(not (i ->> 'enabled')::boolean) and (public.ag_msg_get(pg_temp.f('c')) ->> 'can_edit')::boolean is false
     and max((i ->> 'lead_hours')::int) filter (where i ->> 'kind' = 'pedido_confirmacao') = 48 and max((i ->> 'lead_hours')::int) filter (where i ->> 'kind' = 'lembrete') = 24
     from jsonb_array_elements(public.ag_msg_get(pg_temp.f('c')) -> 'items') i));
select pg_temp.expect('A2 recepção não edita', '42501', format($q$select public.ag_msg_save(%L, '[{"kind":"lembrete","enabled":true}]'::jsonb)$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.expect('A3 profissional comum não abre a configuração', '42501', format($q$select public.ag_msg_get(%L)$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.su();
select pg_temp.as_user('fin');
select pg_temp.expect('A4 financeiro não abre a configuração', '42501', format($q$select public.ag_msg_get(%L)$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.su();
select pg_temp.as_user('other');
select pg_temp.expect('A5 admin de outra clínica não vê nem edita', '42501', format($q$select public.ag_msg_get(%L)$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.expect('A6 admin de outra clínica não edita', '42501', format($q$select public.ag_msg_save(%L, '[]'::jsonb)$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.expect('A7 paciente não abre a configuração', '42501', format($q$select public.ag_msg_get(%L)$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.su();
select pg_temp.chk('A8 as tabelas novas são fechadas para a API', not has_table_privilege('authenticated', 'public.ag_msg_config', 'select') and not has_table_privilege('authenticated', 'public.ag_quick_templates', 'select')
  and not has_table_privilege('anon', 'public.ag_msg_config', 'select') and (select relrowsecurity from pg_class where oid = 'public.ag_msg_config'::regclass) and (select relrowsecurity from pg_class where oid = 'public.ag_quick_templates'::regclass));
-- desligado: marcar consulta não manda nada
do $t$ declare v uuid; begin v := pg_temp.appt('pat', 'pro_medico', interval '3 days', 'A'); insert into ev values ('A', v); end $t$;
select pg_temp.chk('A9 com tudo desligado, marcar uma consulta não envia nada nem agenda nada', pg_temp.msgs('pat') = 0 and (select count(*) = 0 from public.communication_log) and (select count(*) = 0 from public.ag_reminders));

-- ═════════ B. Edição: gestor e admin; validações
select pg_temp.as_user('gestor');
select pg_temp.chk('B1 gestor edita', (select public.ag_msg_get(pg_temp.f('c')) ->> 'can_edit') = 'true');
select pg_temp.expect('B2 variável desconhecida é recusada', '22023', format($q$select public.ag_msg_save(%L, '[{"kind":"confirmacao","enabled":true,"body":"Oi {nome_errado}"}]'::jsonb)$q$, pg_temp.f('c')), 'INVALID_VARIABLE');
select pg_temp.expect('B3 antecedência fora de 1–168 h é recusada', '22023', format($q$select public.ag_msg_save(%L, '[{"kind":"pedido_confirmacao","enabled":true,"lead_hours":500}]'::jsonb)$q$, pg_temp.f('c')), 'INVALID_LEAD');
select pg_temp.expect('B4 tipo inválido é recusado', '22023', format($q$select public.ag_msg_save(%L, '[{"kind":"zzz","enabled":true}]'::jsonb)$q$, pg_temp.f('c')), 'INVALID_MESSAGES');
select pg_temp.expect('B5 texto longo demais é recusado', '22023', format($q$select public.ag_msg_save(%L, jsonb_build_array(jsonb_build_object('kind','confirmacao','enabled',true,'body',repeat('a',1001))))$q$, pg_temp.f('c')), 'TEXT_TOO_LONG');
select pg_temp.su();
select pg_temp.chk('B6 nada foi gravado pelas tentativas inválidas', pg_temp.cnt('select count(*) from public.ag_msg_config') = 0);

-- ═════════ C. Confirmação ao marcar (app + e-mail simulado); idempotente
select pg_temp.as_user('owner');
select pg_temp.save1('confirmacao', true, null, null, 'Olá, {paciente}! Consulta com {profissional} em {data} às {hora}. Local: {local}. {link_teleconsulta}');
select pg_temp.su();
do $t$ declare v uuid; begin v := pg_temp.appt('pat', 'pro_medico', interval '3 days', 'C'); insert into ev values ('C', v); end $t$;
select pg_temp.chk('C1 marcar com a confirmação ligada: 1 aviso no app', pg_temp.msgs('pat') = 1);
select pg_temp.chk('C1b o link do aviso leva à consulta', (select link = '/consultas?consulta=' || (select v::text from ev where k = 'C') from public.notifications where patient_id = pg_temp.f('pat')));
select pg_temp.chk('C2 e-mail registrado como SIMULADO (envio desligado na clínica) com o texto', pg_temp.logs((select v from ev where k = 'C'), 'confirmacao', 'email') = 1
  and (select status = 'simulated' and to_email = 'mariana@exemplo.test' from public.communication_log where ref_id = (select v from ev where k = 'C') and channel = 'email'));
select pg_temp.chk('C3 o texto traz profissional, data, hora e local (variáveis trocadas)', (select body like 'Olá, Mariana! Consulta com Dr Medico em %/%/% às __:__. Local:%' and body not like '%{%' from public.communication_log where ref_id = (select v from ev where k = 'C') and channel = 'app') );
select pg_temp.chk('C4 registro do app (sent) e fila marcada como enviada', pg_temp.logs((select v from ev where k = 'C'), 'confirmacao', 'app') = 1 and pg_temp.rem((select v from ev where k = 'C'), 'confirmacao', 'sent') = 1);
update public.appointments set notes = 'x' where id = (select v from ev where k = 'C');
select pg_temp.dispatch();
select pg_temp.chk('C5 idempotente: mexer na consulta e rodar a rotina de novo não repete', pg_temp.msgs('pat') = 1 and pg_temp.logs((select v from ev where k = 'C'), 'confirmacao') = 2);
select pg_temp.chk('C5b a chave (consulta, tipo, horário) impede enfileirar de novo o mesmo aviso e a rotina não reenvia', pg_temp.enq((select v from ev where k = 'C'), 'confirmacao') is false and pg_temp.rem((select v from ev where k = 'C'), 'confirmacao') = 1
  and (select (pg_temp.dispatch() ->> 'sent')::int = 0) and pg_temp.logs((select v from ev where k = 'C'), 'confirmacao', 'app') = 1);
select pg_temp.chk('C6 tipo desligado (remarcação, cancelamento) não enfileira nada', pg_temp.rem((select v from ev where k = 'C'), 'remarcacao') = 0 and pg_temp.rem((select v from ev where k = 'C'), 'cancelamento') = 0);
-- consulta passada: sem mensagem
do $t$ declare v uuid; begin v := pg_temp.appt('pat2', 'pro_medico', interval '-2 days', 'passada'); insert into ev values ('Pass', v); end $t$;
select pg_temp.chk('C7 consulta no passado não gera confirmação', pg_temp.msgs('pat2') = 0);
-- paciente de outra pessoa não recebe
select pg_temp.chk('C8 só a paciente da consulta recebeu', pg_temp.msgs('pat2') = 0 and pg_temp.msgs('pat3') = 0);

-- ═════════ D. E-mail ligado na clínica: pendente para a função enviar; canais por tipo
insert into public.clinic_comm_settings (clinic_id, email_enabled, from_address) values (pg_temp.f('c'), true, 'agenda@clinica.test');
do $t$ declare v uuid; begin v := pg_temp.appt('pat2', 'pro_nutri', interval '4 days', 'D'); insert into ev values ('D', v); end $t$;
select pg_temp.chk('D1 e-mail ligado: fica pendente (a função comm-email envia ou simula)', (select status = 'pending' and finished_at is null from public.communication_log where ref_id = (select v from ev where k = 'D') and channel = 'email'));
select pg_temp.chk('D2 comm_auto_pending só para a chave de serviço e devolve o pendente', not has_function_privilege('authenticated', 'public.comm_auto_pending(int)', 'execute') and has_function_privilege('service_role', 'public.comm_auto_pending(int)', 'execute')
  and (select count(*) = 1 from jsonb_array_elements(public.comm_auto_pending(20)) x where x ->> 'to' = 'dois@exemplo.test' and (x ->> 'email_enabled')::boolean));
select pg_temp.as_user('owner');
select pg_temp.save1('confirmacao', true, null, null, null, true, false);
select pg_temp.su();
do $t$ declare v uuid; begin v := pg_temp.appt('pat', 'pro_nutri', interval '5 days', 'D2'); insert into ev values ('D2', v); end $t$;
select pg_temp.chk('D3 só app (e-mail desligado no tipo): 1 app, 0 e-mail', pg_temp.logs((select v from ev where k = 'D2'), 'confirmacao', 'app') = 1 and pg_temp.logs((select v from ev where k = 'D2'), 'confirmacao', 'email') = 0);
select pg_temp.as_user('owner');
select pg_temp.save1('confirmacao', true, null, null, null, true, true);
select pg_temp.su();
-- paciente que não aceita e-mail; paciente sem app/e-mail
do $t$ declare v uuid; begin v := pg_temp.appt('pat4', 'pro_nutri', interval '6 days', 'D4'); insert into ev values ('D4', v); v := pg_temp.appt('patx', 'pro_nutri', interval '7 days', 'DX'); insert into ev values ('DX', v); end $t$;
select pg_temp.chk('D4 quem não aceita e-mail recebe só no app', pg_temp.logs((select v from ev where k = 'D4'), 'confirmacao', 'app') = 1 and pg_temp.logs((select v from ev where k = 'D4'), 'confirmacao', 'email') = 0);
select pg_temp.chk('D5 paciente sem app e sem e-mail: nada enviado, motivo registrado', pg_temp.logs((select v from ev where k = 'DX'), 'confirmacao') = 0
  and (select status = 'failed' and last_error like '%sem app e sem e-mail%' from public.ag_reminders where appointment_id = (select v from ev where k = 'DX') and kind = 'confirmacao'));
-- paciente sem e-mail (pat3: tem app, sem e-mail)
do $t$ declare v uuid; begin v := pg_temp.appt('pat3', 'pro_nutri', interval '8 days', 'D3'); insert into ev values ('D3', v); end $t$;
select pg_temp.chk('D6 paciente sem e-mail: só app', pg_temp.logs((select v from ev where k = 'D3'), 'confirmacao', 'app') = 1 and pg_temp.logs((select v from ev where k = 'D3'), 'confirmacao', 'email') = 0);

-- ═════════ E. Remarcação e cancelamento
select pg_temp.as_user('owner');
select pg_temp.save1('remarcacao', true, null, null, 'Remarcada para {data} às {hora}.');
select pg_temp.save1('cancelamento', true);
select pg_temp.su();
update public.appointments set starts_at = starts_at + interval '1 day', ends_at = ends_at + interval '1 day' where id = (select v from ev where k = 'C');
select pg_temp.chk('E1 remarcar manda 1 aviso de remarcação com o horário novo', pg_temp.logs((select v from ev where k = 'C'), 'remarcacao', 'app') = 1
  and pg_temp.body_of((select v from ev where k = 'C'), 'remarcacao', 'app') like 'Remarcada para %');
update public.appointments set notes = 'y' where id = (select v from ev where k = 'C');
select pg_temp.dispatch();
select pg_temp.chk('E2 sem mudar o horário, não repete a remarcação', pg_temp.logs((select v from ev where k = 'C'), 'remarcacao', 'app') = 1);
update public.appointments set starts_at = starts_at + interval '2 hours', ends_at = ends_at + interval '2 hours' where id = (select v from ev where k = 'C');
select pg_temp.chk('E3 outro horário novo: outro aviso', pg_temp.logs((select v from ev where k = 'C'), 'remarcacao', 'app') = 2);
select pg_temp.as_user('recep');
select public.ag_set_situation((select v from ev where k = 'C'), 'cancelada_profissional', 'teste');
select pg_temp.su();
select pg_temp.chk('E4 cancelar manda 1 aviso de cancelamento (app + e-mail)', pg_temp.logs((select v from ev where k = 'C'), 'cancelamento', 'app') = 1 and pg_temp.logs((select v from ev where k = 'C'), 'cancelamento', 'email') = 1);
select pg_temp.dispatch();
update public.appointments set notes = 'z' where id = (select v from ev where k = 'C');
select pg_temp.chk('E5 cancelamento não se repete', pg_temp.logs((select v from ev where k = 'C'), 'cancelamento', 'app') = 1);
-- cancelamento pelo paciente (app)
do $t$ declare v uuid; begin v := pg_temp.appt('pat2', 'pro_medico', interval '9 days', 'E6'); insert into ev values ('E6', v); end $t$;
select pg_temp.as_user('pac2');
select public.my_agenda_cancel((select v from ev where k = 'E6'));
select pg_temp.su();
select pg_temp.chk('E6 cancelamento feito pelo paciente também avisa', pg_temp.logs((select v from ev where k = 'E6'), 'cancelamento', 'app') = 1);

-- ═════════ F. Lembrete e pedido de confirmação (agendados), idempotência e remarcação
select pg_temp.as_user('owner');
select pg_temp.save1('lembrete', true, 24);
select pg_temp.save1('pedido_confirmacao', true, 48, null, null, true, false);
select pg_temp.su();
select pg_temp.chk('F1 ligar agenda lembrete e pedido para as consultas futuras (A: em 3 dias)', pg_temp.rem((select v from ev where k = 'A'), 'lembrete', 'scheduled') = 1 and pg_temp.rem((select v from ev where k = 'A'), 'pedido_confirmacao', 'scheduled') = 1);
select pg_temp.chk('F2 horários: lembrete 24 h antes e pedido 48 h antes', (select due_at = a.starts_at - interval '24 hours' from public.ag_reminders r join public.appointments a on a.id = r.appointment_id where r.appointment_id = (select v from ev where k = 'A') and r.kind = 'lembrete')
  and (select due_at = a.starts_at - interval '48 hours' from public.ag_reminders r join public.appointments a on a.id = r.appointment_id where r.appointment_id = (select v from ev where k = 'A') and r.kind = 'pedido_confirmacao'));
select pg_temp.chk('F3 a consulta A (marcada antes de ligar) não recebeu confirmação retroativa', pg_temp.logs((select v from ev where k = 'A'), 'confirmacao') = 0);
update public.ag_reminders set due_at = now() - interval '1 minute' where appointment_id = (select v from ev where k = 'A') and kind in ('lembrete','pedido_confirmacao');
select pg_temp.dispatch();
select pg_temp.chk('F4 venceu: sai 1 lembrete e 1 pedido (pedido só no app; lembrete app + e-mail)', pg_temp.logs((select v from ev where k = 'A'), 'lembrete', 'app') = 1 and pg_temp.logs((select v from ev where k = 'A'), 'pedido_confirmacao', 'app') = 1
  and pg_temp.logs((select v from ev where k = 'A'), 'pedido_confirmacao', 'email') = 0 and pg_temp.logs((select v from ev where k = 'A'), 'lembrete', 'email') = 1);
select pg_temp.chk('F5 o pedido leva à consulta e é mensagem do app', (select count(*) = 1 from public.notifications where patient_id = pg_temp.f('pat') and title = 'Confirme sua presença' and link = '/consultas?consulta=' || (select v::text from ev where k = 'A')));
select pg_temp.dispatch(); select pg_temp.dispatch();
update public.appointments set notes = 'n' where id = (select v from ev where k = 'A');
select pg_temp.chk('F6 idempotente: rodar a rotina de novo não manda de novo', pg_temp.logs((select v from ev where k = 'A'), 'lembrete', 'app') = 1 and pg_temp.logs((select v from ev where k = 'A'), 'pedido_confirmacao', 'app') = 1);
-- remarcar reagenda; o enviado do horário antigo fica
update public.appointments set starts_at = starts_at + interval '2 days', ends_at = ends_at + interval '2 days' where id = (select v from ev where k = 'A');
select pg_temp.chk('F7 remarcar: avisos do horário antigo cancelados (os já enviados ficam) e novos agendados', pg_temp.rem((select v from ev where k = 'A'), 'lembrete', 'sent') = 1 and pg_temp.rem((select v from ev where k = 'A'), 'lembrete', 'scheduled') = 1
  and pg_temp.rem((select v from ev where k = 'A'), 'pedido_confirmacao', 'scheduled') = 1 and pg_temp.logs((select v from ev where k = 'A'), 'remarcacao', 'app') = 1);
select pg_temp.chk('F8 novos horários certos (24 h e 48 h antes do novo horário)', (select count(*) = 2 from public.ag_reminders r join public.appointments a on a.id = r.appointment_id
  where r.appointment_id = (select v from ev where k = 'A') and r.status = 'scheduled' and ((r.kind = 'lembrete' and r.due_at = a.starts_at - interval '24 hours') or (r.kind = 'pedido_confirmacao' and r.due_at = a.starts_at - interval '48 hours'))));
update public.ag_reminders set due_at = now() - interval '1 minute' where appointment_id = (select v from ev where k = 'A') and status = 'scheduled';
select pg_temp.dispatch();
select pg_temp.chk('F9 depois da remarcação cada tipo sai de novo (para o horário novo), uma vez', pg_temp.logs((select v from ev where k = 'A'), 'lembrete', 'app') = 2 and pg_temp.logs((select v from ev where k = 'A'), 'pedido_confirmacao', 'app') = 2);
-- paciente confirma: o pedido agendado é cancelado
do $t$ declare v uuid; begin v := pg_temp.appt('pat', 'pro_nutri', interval '10 days', 'F10'); insert into ev values ('F10', v); end $t$;
select pg_temp.chk('F10 consulta nova com tudo ligado: agenda lembrete e pedido', pg_temp.rem((select v from ev where k = 'F10'), 'lembrete', 'scheduled') = 1 and pg_temp.rem((select v from ev where k = 'F10'), 'pedido_confirmacao', 'scheduled') = 1);
select pg_temp.as_user('pac');
select public.my_agenda_confirm((select v from ev where k = 'F10'));
select pg_temp.su();
select pg_temp.chk('F11 o paciente confirmou a presença: o pedido agendado é cancelado, o lembrete segue', pg_temp.rem((select v from ev where k = 'F10'), 'pedido_confirmacao', 'cancelled') = 1 and pg_temp.rem((select v from ev where k = 'F10'), 'lembrete', 'scheduled') = 1);
update public.appointments set situation = 'cancelada_profissional' where id = (select v from ev where k = 'F10');
select pg_temp.chk('F12 cancelar a consulta cancela o lembrete agendado', pg_temp.rem((select v from ev where k = 'F10'), 'lembrete', 'cancelled') = 1);
-- marcada em cima da hora: só a confirmação
do $t$ declare v uuid; begin v := pg_temp.appt('pat', 'pro_nutri', interval '5 hours', 'F13'); insert into ev values ('F13', v); end $t$;
select pg_temp.chk('F13 consulta marcada para daqui a 5 h: confirmação sim, lembrete e pedido (já vencidos) não', pg_temp.logs((select v from ev where k = 'F13'), 'confirmacao', 'app') = 1
  and pg_temp.rem((select v from ev where k = 'F13'), 'lembrete') = 0 and pg_temp.rem((select v from ev where k = 'F13'), 'pedido_confirmacao') = 0);
-- desligar o pedido cancela o agendado
do $t$ declare v uuid; begin v := pg_temp.appt('pat2', 'pro_nutri', interval '12 days', 'F14'); insert into ev values ('F14', v); end $t$;
select pg_temp.as_user('owner');
select pg_temp.save1('pedido_confirmacao', false, 48);
select pg_temp.su();
select pg_temp.chk('F14 desligar o pedido cancela os já agendados e ele não sai', pg_temp.rem((select v from ev where k = 'F14'), 'pedido_confirmacao', 'cancelled') = 1);
update public.ag_reminders set due_at = now() - interval '1 minute' where appointment_id = (select v from ev where k = 'F14') and kind = 'lembrete';
select pg_temp.dispatch();
select pg_temp.chk('F15 o lembrete sai, o pedido desligado não', pg_temp.logs((select v from ev where k = 'F14'), 'lembrete', 'app') = 1 and pg_temp.logs((select v from ev where k = 'F14'), 'pedido_confirmacao') = 0);
-- lembrete antigo (E7): a tela edita os mesmos campos
select pg_temp.chk('F16 o lembrete usa a configuração da autoagenda (mesmos campos)', (select reminder_enabled and reminder_hours = 24 from public.ag_settings where clinic_id = pg_temp.f('c')));
select pg_temp.as_user('gestor');
select public.ag_set_settings(pg_temp.f('c'), true, 'recepcao', 12, 60, 24, true, 36, 30);
select pg_temp.chk('F17 mudar a antecedência pela tela da autoagenda vale na tela nova (36 h, ligado)', (select (i ->> 'lead_hours')::int = 36 and (i ->> 'enabled')::boolean from jsonb_array_elements(public.ag_msg_get(pg_temp.f('c')) -> 'items') i where i ->> 'kind' = 'lembrete'));
select pg_temp.su();

-- ═════════ G. Consulta sem paciente (página pública): só e-mail
do $t$ declare v uuid; begin v := pg_temp.appt(null, 'pro_medico', interval '6 days', 'G'); insert into ev values ('G', v); end $t$;
select pg_temp.chk('G1 sem paciente e sem solicitante ainda: nada enviado, fica na fila', pg_temp.logs((select v from ev where k = 'G'), 'confirmacao') = 0 and pg_temp.rem((select v from ev where k = 'G'), 'confirmacao', 'scheduled') = 1);
insert into public.ag_public_requests (clinic_id, appointment_id, name, phone, phone_key, email, email_key, birth_date, idem_key, status)
values (pg_temp.f('c'), (select v from ev where k = 'G'), 'Carla Pública', '(11) 98888-7777', '11988887777', 'carla@exemplo.test', 'carla@exemplo.test', '1990-01-01', 'idem-key-g-0001', 'novo');
select pg_temp.chk('G2 ao gravar o solicitante: a confirmação sai SÓ por e-mail (simulada/pendente), nunca pelo app', pg_temp.logs((select v from ev where k = 'G'), 'confirmacao', 'email') = 1 and pg_temp.logs((select v from ev where k = 'G'), 'confirmacao', 'app') = 0
  and (select to_email = 'carla@exemplo.test' and patient_id is null from public.communication_log where ref_id = (select v from ev where k = 'G') and channel = 'email')
  and (select body like 'Olá, Carla!%' from public.communication_log where ref_id = (select v from ev where k = 'G') and channel = 'email'));
select pg_temp.chk('G3 ninguém mais recebeu aviso do app por causa dela', (select count(*) from public.notifications) = (select count(*) from public.communication_log where channel = 'app' and source in ('auto','reminder','quick')));
select pg_temp.chk('G4 lembrete agendado para o solicitante (consulta sem paciente)', pg_temp.rem((select v from ev where k = 'G'), 'lembrete', 'scheduled') = 1);
update public.ag_reminders set due_at = now() - interval '1 minute' where appointment_id = (select v from ev where k = 'G') and kind = 'lembrete';
select pg_temp.dispatch();
select pg_temp.chk('G5 o lembrete também só por e-mail', pg_temp.logs((select v from ev where k = 'G'), 'lembrete', 'email') = 1 and pg_temp.logs((select v from ev where k = 'G'), 'lembrete', 'app') = 0);

-- ═════════ H. Histórico da consulta e RLS
select pg_temp.as_user('recep');
select pg_temp.chk('H1 recepção vê o histórico (tipo, canal, status) da consulta A', (select count(*) >= 4 and bool_and(x ->> 'kind' is not null) and bool_or(x ->> 'status' in ('simulated','pending')) from jsonb_array_elements(public.ag_msg_history((select v from ev where k = 'A'))) x));
select pg_temp.chk('H2 histórico traz o agendado e o enviado', (select bool_or(x ->> 'status' = 'sent') from jsonb_array_elements(public.ag_msg_history((select v from ev where k = 'A'))) x));
select pg_temp.chk('H3 recepção lê as mensagens da agenda da clínica direto (RLS por clínica)', (select count(*) > 0 from public.communication_log));
select pg_temp.su();
select pg_temp.as_user('other');
select pg_temp.expect('H4 outra clínica não vê o histórico', '42501', format($q$select public.ag_msg_history(%L)$q$, (select v from ev where k = 'A')), 'forbidden');
select pg_temp.chk('H5 outra clínica não lê nenhuma mensagem', (select count(*) = 0 from public.communication_log));
select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.chk('H6 paciente só vê os próprios avisos (nenhum da paciente 2 nem da 4)', (select count(*) > 0 from public.notifications) and (select count(*) = 0 from public.notifications where patient_id <> pg_temp.f('pat')));
select pg_temp.expect('H7 paciente não abre o histórico da equipe', '42501', format($q$select public.ag_msg_history(%L)$q$, (select v from ev where k = 'A')), 'forbidden');
select pg_temp.chk('H8 paciente lê só o próprio log de comunicação', (select count(*) > 0 and bool_and(patient_id = pg_temp.f('pat')) from public.communication_log));
select pg_temp.su();
select pg_temp.as_user('pac2');
select pg_temp.chk('H9 a paciente 2 vê só os dela', (select count(*) > 0 and bool_and(patient_id = pg_temp.f('pat2')) from public.notifications));
select pg_temp.su();
select pg_temp.as_user('fin');
select pg_temp.expect('H10 financeiro não abre o histórico', '42501', format($q$select public.ag_msg_history(%L)$q$, (select v from ev where k = 'A')), 'forbidden');
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.chk('H11 profissional da consulta vê o histórico dela', (select count(*) > 0 from jsonb_array_elements(public.ag_msg_history((select v from ev where k = 'A')))));
select pg_temp.su();

-- ═════════ I. Mensagens rápidas
select pg_temp.as_user('recep');
select pg_temp.chk('I1 recepção vê os modelos (cinco de partida) e não edita', (select jsonb_array_length(public.ag_quick_list(pg_temp.f('c')) -> 'items') = 5 and (public.ag_quick_list(pg_temp.f('c')) ->> 'can_edit') = 'false'));
select pg_temp.expect('I2 recepção não cria modelo', '42501', format($q$select public.ag_quick_save(%L, null, 'X', 'Y', true)$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.chk('I3 recepção envia mensagem rápida por app e e-mail', (select public.ag_quick_send((select v from ev where k = 'A'), (select (public.ag_quick_list(pg_temp.f('c')) -> 'items' -> 0 ->> 'id')::uuid), array['app','email']) -> 'app' ->> 'status') = 'sent');
select pg_temp.su();
select pg_temp.chk('I4 a mensagem rápida chegou no app (tipo profissional) e ficou no log com quem enviou', (select count(*) = 1 from public.notifications where patient_id = pg_temp.f('pat') and type = 'professional')
  and (select count(*) = 2 from public.communication_log where ref_id = (select v from ev where k = 'A') and msg_kind = 'rapida' and created_by_profile_id = pg_temp.f('prof_recep')));
select pg_temp.as_user('gestor');
select pg_temp.chk('I5 gestor cria modelo', (select public.ag_quick_save(pg_temp.f('c'), null, 'Bem-vinda', 'Olá, {paciente}! Esperamos você em {data}.', true)) is not null);
select pg_temp.expect('I6 modelo com variável desconhecida é recusado', '22023', format($q$select public.ag_quick_save(%L, null, 'Ruim', 'Oi {xx}', true)$q$, pg_temp.f('c')), 'INVALID_VARIABLE');
select pg_temp.su();
do $t$ declare v uuid; begin select id into v from public.ag_quick_templates where title = 'Bem-vinda'; insert into ev values ('Q', v); end $t$;
select pg_temp.as_user('gestor');
select public.ag_quick_save(pg_temp.f('c'), (select v from ev where k = 'Q'), 'Bem-vinda', 'Olá, {paciente}!', false);
select pg_temp.su();
select pg_temp.as_user('recep');
select pg_temp.expect('I7 modelo desativado não pode ser enviado', 'P0002', format($q$select public.ag_quick_send(%L, %L, array['app'])$q$, (select v from ev where k = 'A'), (select v from ev where k = 'Q')), 'TEMPLATE_NOT_FOUND');
select pg_temp.expect('I8 canal inválido é recusado', '22023', format($q$select public.ag_quick_send(%L, %L, array['sms'])$q$, (select v from ev where k = 'A'), (select (public.ag_quick_list(pg_temp.f('c')) -> 'items' -> 0 ->> 'id')::uuid)), 'INVALID_CHANNELS');
select pg_temp.chk('I9 consulta sem paciente: rápida só chega por e-mail (app bloqueado)', (select public.ag_quick_send((select v from ev where k = 'G'), (select (public.ag_quick_list(pg_temp.f('c')) -> 'items' -> 0 ->> 'id')::uuid), array['app','email']) -> 'app' ->> 'reason') = 'no_app');
select pg_temp.su();
select pg_temp.chk('I10 e-mail da rápida do solicitante registrado, sem app', pg_temp.logs((select v from ev where k = 'G'), 'rapida', 'email') = 1 and pg_temp.logs((select v from ev where k = 'G'), 'rapida', 'app') = 0);
select pg_temp.as_user('other');
select pg_temp.expect('I11 outra clínica não envia nem lista', '42501', format($q$select public.ag_quick_list(%L)$q$, pg_temp.f('c')), 'forbidden');
select pg_temp.expect('I12 outra clínica não envia para a consulta', '42501', format($q$select public.ag_quick_send(%L, %L, array['app'])$q$, (select v from ev where k = 'A'), (select v from ev where k = 'Q')), 'forbidden');
select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.expect('I13 paciente não envia mensagem rápida', '42501', format($q$select public.ag_quick_send(%L, %L, array['app'])$q$, (select v from ev where k = 'A'), (select v from ev where k = 'Q')), 'forbidden');
select pg_temp.su();
select pg_temp.as_user('fin');
select pg_temp.expect('I14 financeiro não envia', '42501', format($q$select public.ag_quick_send(%L, %L, array['app'])$q$, (select v from ev where k = 'A'), (select v from ev where k = 'Q')), 'forbidden');
select pg_temp.su();

-- ═════════ J. Fuso da consulta
do $t$ declare v uuid; begin
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, timezone)
  values (pg_temp.f('c'), pg_temp.f('pat'), pg_temp.f('pro_nutri'), 'Manaus', date_trunc('day', now()) + interval '20 days 14 hours', date_trunc('day', now()) + interval '20 days 15 hours', 'consulta', 'agendada', 'America/Manaus') returning id into v; insert into ev values ('Man', v);
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, timezone)
  values (pg_temp.f('c'), pg_temp.f('pat'), pg_temp.f('pro_nutri'), 'Zona inválida', (select starts_at from public.appointments where id = v), (select ends_at from public.appointments where id = v), 'consulta', 'agendada', 'Mars/Base') returning id into v; insert into ev values ('Bad', v);
end $t$;
select pg_temp.chk('J1 Manaus mostra a hora de Manaus; padrão e fuso inválido mostram Brasília (1 h a mais)',
  (select (regexp_match(pg_temp.body_of((select v from ev where k = 'Man'), 'confirmacao', 'email'), 'às (\d\d):(\d\d)'))[1]::int = ((extract(hour from (select starts_at at time zone 'America/Manaus' from public.appointments where id = (select v from ev where k = 'Man'))))::int))
  and (select (regexp_match(pg_temp.body_of((select v from ev where k = 'Bad'), 'confirmacao', 'email'), 'às (\d\d):(\d\d)'))[1]::int = ((extract(hour from (select starts_at at time zone 'America/Sao_Paulo' from public.appointments where id = (select v from ev where k = 'Bad'))))::int)));

-- ═════════ K. Tele-link, estrutura e idempotência da migração
do $t$ declare ut uuid; v uuid; begin
  insert into public.clinic_units (clinic_id, name, is_telemedicine) values (pg_temp.f('c'), 'Tele X', true) returning id into ut;
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, unit_id)
  values (pg_temp.f('c'), pg_temp.f('pat2'), pg_temp.f('pro_nutri'), 'Tele', now() + interval '15 days', now() + interval '15 days 30 minutes', 'consulta', 'agendada', ut) returning id into v; insert into ev values ('Tele', v);
end $t$;
select pg_temp.chk('K1 o texto da teleconsulta traz o link da sala (a sala nasce antes da mensagem)', (select position('https://meet.jit.si/vertexa-' in pg_temp.body_of((select v from ev where k = 'Tele'), 'confirmacao', 'app')) > 0));
select pg_temp.chk('K2 chave de idempotência (consulta, tipo, horário) existe e a antiga (só consulta) saiu', (select count(*) = 1 from pg_indexes where indexname = 'ag_reminders_appt_kind_ref_uq')
  and (select count(*) = 0 from pg_constraint where conrelid = 'public.ag_reminders'::regclass and contype = 'u' and conkey = array[(select attnum from pg_attribute where attrelid = 'public.ag_reminders'::regclass and attname = 'appointment_id')]));
select pg_temp.chk('K3 a rotina agendada existente é a que envia (private.ag_dispatch)', (select count(*) = 1 from pg_proc where proname = 'ag_dispatch' and pronamespace = 'private'::regnamespace));
select pg_temp.chk('K4 o gatilho novo está em appointments', exists (select 1 from pg_trigger where tgname = 'trg_appointments_zz_msg' and tgrelid = 'public.appointments'::regclass));
select pg_temp.chk('K5 histórico existente continua: situação registrada nas mudanças', (select count(*) > 0 from public.ag_situation_log));

select name || ' => ' || coalesce(detail, '') as "FALHA" from tr where ok is not true;
select count(*), count(*) filter (where ok is not true) from tr;
rollback;
