-- Prova SQL da Entrega 8 (Quadro #2114): comunicação integrada (app + e-mail numa caixa só). Postgres LOCAL descartável. Uso: scripts/c2114-e8-sql-proof.sh
-- Médico A (a5, acompanha só Mariana), Admin B (b1); pacientes Mariana f1 (c1), Paulo f2 (c2), Zélia f3 (c3, clínica B).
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
grant execute on function pg_temp.chk(text, boolean, text), pg_temp.as_user(uuid), pg_temp.su(), pg_temp.expect(text, text, text) to public;

do $t$
declare
  ca uuid := '00000000-0000-0000-0000-00000000ca01'; cb uuid := '00000000-0000-0000-0000-00000000cb01';
  admin uuid := '00000000-0000-0000-0000-0000000000a1'; edu uuid := '00000000-0000-0000-0000-0000000000a2';
  recep uuid := '00000000-0000-0000-0000-0000000000a4'; medico uuid := '00000000-0000-0000-0000-0000000000a5';
  admb uuid := '00000000-0000-0000-0000-0000000000b1'; marp uuid := '00000000-0000-0000-0000-0000000000c1';
  mar uuid := '00000000-0000-0000-0000-0000000000f1'; pau uuid := '00000000-0000-0000-0000-0000000000f2'; zel uuid := '00000000-0000-0000-0000-0000000000f3';
  sem uuid := '00000000-0000-0000-0000-0000000000f4';
  r jsonb; r2 jsonb; l1 uuid; l2 uuid; l3 uuid; t jsonb; n int; ok boolean; c jsonb; ch uuid;
begin
  ---------------------------------------------------------------- A) aceita e-mail e contato
  perform pg_temp.chk('A1 aceita e-mail nasce SIM para todos os cadastros existentes', (select bool_and(accepts_email) from public.patients), null);
  perform pg_temp.as_user(edu);
  c := public.patient_comm_contact(mar);
  perform pg_temp.chk('A2 contato da Mariana: tem e-mail, aceita, tem app, pode e-mail', c->>'email' = 'mariana@exemplo.test' and (c->>'can_email')::boolean and (c->>'has_app')::boolean, c::text);
  c := public.patient_comm_contact(pau);
  perform pg_temp.chk('A3 Paulo sem e-mail: can_email falso', not (c->>'can_email')::boolean and c->'email' = 'null'::jsonb, c::text);
  perform pg_temp.expect('A4 profissional sem vínculo (Edu não acompanha a Zélia da clínica B) não vê contato', '42501', format('select public.patient_comm_contact(%L)', zel));
  perform pg_temp.su();

  ---------------------------------------------------------------- B) envio por app, e-mail e os dois
  perform pg_temp.as_user(edu);
  r := public.comm_send(mar, array['app'], 'Olá, Mariana! Traga os exames.', 'Lembrete de exames', 'manual');
  perform pg_temp.su();
  perform pg_temp.chk('B1 só app: grava notificação do paciente e log sent; e-mail nulo', r->'app'->>'status' = 'sent' and r->'email' = 'null'::jsonb
    and (select count(*) from public.notifications where patient_id = mar and type = 'reminder' and body like 'Olá, Mariana!%') = 1
    and (select count(*) from public.communication_log where patient_id = mar and channel = 'app' and status = 'sent') = 1, r::text);
  perform pg_temp.as_user(edu);
  r := public.comm_send(mar, array['app','email'], 'Olá, Mariana! Lembrete dos dois canais.', null, 'care', null, current_date + 7);
  perform pg_temp.su();
  l1 := (r->'email'->>'log_id')::uuid;
  perform pg_temp.chk('B2 app + e-mail: app sent, e-mail pendente com o endereço certo e assunto padrão', r->'app'->>'status' = 'sent' and r->'email'->>'status' = 'pending'
    and (select to_email = 'mariana@exemplo.test' and status = 'pending' and subject = 'Lembrete da Clínica A' and source = 'care' from public.communication_log where id = l1), r::text);
  perform pg_temp.as_user(edu);
  r := public.comm_send(pau, array['email'], 'Olá, Paulo!', null, 'manual');
  perform pg_temp.su();
  perform pg_temp.chk('B3 sem e-mail cadastrado: e-mail bloqueado (no_email) e nada gravado', r->'email'->>'status' = 'blocked' and r->'email'->>'reason' = 'no_email'
    and not exists (select 1 from public.communication_log where patient_id = pau), r::text);
  perform pg_temp.as_user(edu);
  perform public.set_patient_accepts_email(mar, false);
  r := public.comm_send(mar, array['email','app'], 'Olá, Mariana! Depois do opt-out.', null, 'manual');
  perform pg_temp.su();
  perform pg_temp.chk('B4 opt-out: e-mail bloqueado (opt_out), app continua saindo', r->'email'->>'reason' = 'opt_out' and r->'app'->>'status' = 'sent'
    and (select count(*) from public.communication_log where patient_id = mar and channel = 'email') = 1, r::text);
  perform pg_temp.as_user(edu);
  perform pg_temp.expect('B5 claim de e-mail pendente é recusado depois do opt-out (não sai)', '22023', format('select public.comm_email_claim(%L)', l1));
  perform public.set_patient_accepts_email(mar, true);
  c := public.comm_email_claim(l1);
  perform pg_temp.su();
  perform pg_temp.chk('B6 voltando a aceitar, o claim devolve destinatário, assunto, texto e remetente (envio desligado por padrão)', c->>'to' = 'mariana@exemplo.test'
    and not (c->>'email_enabled')::boolean and c->>'clinic_name' = 'Clínica A' and c->>'from_address' is null, c::text);
  perform pg_temp.as_user(admin);
  r := public.comm_send(sem, array['app','email'], 'Olá!', null, 'manual');
  perform pg_temp.su();
  perform pg_temp.chk('B7 paciente sem conta no app: app bloqueado (no_app) e e-mail bloqueado (no_email)', r->'app'->>'reason' = 'no_app' and r->'email'->>'reason' = 'no_email', r::text);
  perform pg_temp.as_user(edu);
  perform pg_temp.expect('B8 canal inválido', '22023', format('select public.comm_send(%L, array[''whatsapp''], ''x'', null, ''manual'')', mar));
  perform pg_temp.expect('B9 lista de canais vazia', '22023', format('select public.comm_send(%L, array[]::text[], ''x'', null, ''manual'')', mar));
  perform pg_temp.expect('B10 texto vazio (clínico)', '22023', format('select public.comm_send(%L, array[''app''], ''   '', null, ''manual'')', mar));
  perform pg_temp.expect('B11 origem inválida', '22023', format('select public.comm_send(%L, array[''app''], ''x'', null, ''spam'')', mar));
  perform pg_temp.su();

  ---------------------------------------------------------------- C) finalizar (só service_role) e idempotência
  perform pg_temp.as_user(edu);
  perform pg_temp.expect('C1 usuário logado não finaliza envio (não forja "enviado")', '42501', format('select public.comm_email_finish(%L, ''sent'', ''x'', null)', l1));
  perform pg_temp.su();
  execute 'set local role service_role';
  ok := public.comm_email_finish(l1, 'simulated', null, null);
  r2 := to_jsonb(ok);
  n := case when public.comm_email_finish(l1, 'sent', 'abc', null) then 1 else 0 end;
  execute 'reset role';
  perform pg_temp.chk('C3 segunda finalização não sobrescreve (idempotente)', n = 0 and (select status from public.communication_log where id = l1) = 'simulated', null);
  perform pg_temp.chk('C2 service_role marca simulado', ok and (select status = 'simulated' and finished_at is not null and provider_id is null from public.communication_log where id = l1), null);
  perform pg_temp.as_user(edu);
  perform pg_temp.expect('C5 claim de e-mail já concluído', '55000', format('select public.comm_email_claim(%L)', l1));
  perform pg_temp.su();
  perform pg_temp.as_user(medico);
  perform pg_temp.expect('C6 outro profissional não faz claim do e-mail alheio', '42501', format('select public.comm_email_claim(%L)', l1));
  perform pg_temp.su();
  -- falha e reenvio
  perform pg_temp.as_user(edu);
  r := public.comm_send(mar, array['email'], 'Olá, de novo.', null, 'manual');
  perform pg_temp.su();
  l2 := (r->'email'->>'log_id')::uuid;
  execute 'set local role service_role';
  perform public.comm_email_finish(l2, 'failed', null, 'Resend 422: domínio não verificado');
  execute 'reset role';
  perform pg_temp.chk('C7 falha guarda o motivo', (select status = 'failed' and error like 'Resend 422%' from public.communication_log where id = l2), null);
  perform pg_temp.as_user(edu);
  c := public.comm_email_claim(l2);
  perform pg_temp.su();
  perform pg_temp.chk('C8 envio que falhou pode ser reenviado pelo autor', c->>'id' = l2::text, null);

  ---------------------------------------------------------------- D) recepção: administrativo sem conteúdo clínico
  perform pg_temp.as_user(admin);
  perform public.comm_settings_save(ca, true, 'Clínica A Saúde', 'avisos@clinicaa.test', 'contato@clinicaa.test', 'Oi {nome}, sua consulta na {clinica} é em {data}.');
  perform pg_temp.su();
  perform pg_temp.as_user(recep);
  r := public.comm_send(mar, array['app','email'], 'TEXTO CLINICO: seu diabetes piorou', 'Assunto livre', 'secretary', null, date '2026-12-20');
  perform pg_temp.su();
  l3 := (r->'email'->>'log_id')::uuid;
  perform pg_temp.chk('D1 recepção: o texto vem do modelo da clínica com {nome} {clinica} {data}; o texto enviado pelo navegador é ignorado',
    (select body = 'Oi Mariana, sua consulta na Clínica A é em 20/12/2026.' and subject = 'Lembrete da Clínica A' and administrative from public.communication_log where id = l3)
    and exists (select 1 from public.notifications where patient_id = mar and body = 'Oi Mariana, sua consulta na Clínica A é em 20/12/2026.') and not exists (select 1 from public.notifications where body like '%diabetes%'), r::text);
  perform pg_temp.as_user(recep);
  t := public.comm_timeline(mar);
  perform pg_temp.su();
  perform pg_temp.chk('D2 recepção vê só lembretes na caixa, nenhuma mensagem do chat', (select count(*) from jsonb_array_elements(t) e where e->>'kind' = 'message') = 0 and jsonb_array_length(t) >= 3, t::text);
  perform pg_temp.chk('D3 recepção não vê o corpo de lembrete escrito por profissional clínico, mas vê o administrativo',
    (select count(*) from jsonb_array_elements(t) e where e->>'body' is null) >= 2 and (select count(*) from jsonb_array_elements(t) e where e->>'body' like 'Oi Mariana%') = 2
    and (select count(*) from jsonb_array_elements(t) e where e->>'to_email' is not null) = 0, null);
  perform pg_temp.as_user(recep);
  select count(*) into n from public.communication_log;
  perform pg_temp.su();
  perform pg_temp.chk('D5 recepção lê 0 linhas direto da tabela do log', n = 0, n::text);
  perform pg_temp.as_user(recep);
  perform pg_temp.expect('D6 recepção não edita a configuração', '42501', format('select public.comm_settings_save(%L, true, ''x'', null, null, null)', ca));
  perform pg_temp.su();

  ---------------------------------------------------------------- E) configuração da clínica
  perform pg_temp.as_user(edu);
  c := public.comm_settings_get(ca);
  perform pg_temp.su();
  perform pg_temp.chk('E1 equipe lê a configuração (sem segredo): remetente, modelo, envio ligado', c->>'from_address' = 'avisos@clinicaa.test' and (c->>'email_enabled')::boolean and c->>'template' like 'Oi {nome}%' and not (c ? 'api_key'), c::text);
  perform pg_temp.as_user(admin);
  perform pg_temp.expect('E2 remetente inválido é recusado', '22023', format('select public.comm_settings_save(%L, true, ''x'', ''isso nao e email'', null, null)', ca));
  perform public.comm_settings_save(ca, false, null, null, null, null);
  c := public.comm_settings_get(ca);
  perform pg_temp.su();
  perform pg_temp.chk('E3 limpar volta ao modelo padrão e envio desligado', not (c->>'email_enabled')::boolean and not (c->>'custom_template')::boolean and c->>'template' like 'Olá, {nome}!%', c::text);
  perform pg_temp.as_user(admb);
  perform pg_temp.expect('E4 admin de outra clínica não lê nem grava a configuração da A', '42501', format('select public.comm_settings_get(%L)', ca));
  perform pg_temp.expect('E5 nem grava', '42501', format('select public.comm_settings_save(%L, true, null, null, null, null)', ca));
  perform pg_temp.su();

  ---------------------------------------------------------------- F) caixa única
  insert into public.chat_channels (patient_id) values (mar) returning id into ch;
  insert into public.chat_messages (channel_id, sender_profile_id, sender_role, body, created_at) values
    (ch, marp, 'patient', 'Doutora, posso trocar o horário?', now() - interval '1 hour'), (ch, '00000000-0000-0000-0000-0000000000a2', 'professional', 'Pode sim.', now() - interval '50 minutes');
  perform pg_temp.as_user(edu);
  t := public.comm_timeline(mar);
  perform pg_temp.su();
  perform pg_temp.chk('F1 profissional vê mensagens do app + lembretes (app e e-mail) na mesma lista, mais recente primeiro',
    (select count(*) from jsonb_array_elements(t) e where e->>'kind' = 'message') = 2 and (select count(*) from jsonb_array_elements(t) e where e->>'channel' = 'email') = 3
    and (select count(*) from jsonb_array_elements(t) e where e->>'channel' = 'app' and e->>'kind' = 'reminder') >= 3
    and (t->0->>'at')::timestamptz >= (t->(jsonb_array_length(t) - 1)->>'at')::timestamptz, jsonb_array_length(t)::text);
  perform pg_temp.chk('F2 mensagem do paciente aparece como recebida (in) e a do profissional como enviada (out)',
    (select count(*) from jsonb_array_elements(t) e where e->>'kind' = 'message' and e->>'direction' = 'in' and e->>'status' = 'received') = 1
    and (select count(*) from jsonb_array_elements(t) e where e->>'kind' = 'message' and e->>'direction' = 'out') = 1, null);
  perform pg_temp.chk('F3 status do e-mail visível: simulado, falhou e pendente',
    (select array_agg(e->>'status' order by e->>'status') from jsonb_array_elements(t) e where e->>'channel' = 'email') = array['failed','pending','simulated'], null);
  perform pg_temp.as_user(edu);
  perform pg_temp.chk('F4 limite respeitado', jsonb_array_length(public.comm_timeline(mar, 2)) = 2, null);
  perform pg_temp.su();
  perform pg_temp.as_user(admb);
  perform pg_temp.expect('F5 admin de outra clínica não vê a caixa da Mariana', '42501', format('select public.comm_timeline(%L)', mar));
  perform pg_temp.expect('F6 nem envia', '42501', format('select public.comm_send(%L, array[''app''], ''x'', null, ''manual'')', mar));
  perform pg_temp.expect('F7 nem muda "aceita e-mail"', '42501', format('select public.set_patient_accepts_email(%L, false)', mar));
  perform pg_temp.su();
  perform pg_temp.as_user(medico);
  perform pg_temp.expect('F8 quem não enxerga o paciente (Médico A só acompanha Mariana, e Paulo?) — Paulo da mesma clínica sem vínculo: clínico não vê', '42501', format('select public.comm_timeline(%L)', pau));
  perform pg_temp.su();

  ---------------------------------------------------------------- G) estrutura
  perform pg_temp.chk('G1 toda RPC nova é SECURITY DEFINER com search_path vazio', (
    select count(*) = 8 and bool_and(p.prosecdef) and bool_and(coalesce(p.proconfig, '{}') @> array['search_path=""'])
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('comm_settings_get','comm_settings_save','comm_send','comm_email_claim','comm_email_finish','comm_timeline','patient_comm_contact','set_patient_accepts_email')), null);
  perform pg_temp.chk('G2 RLS ligada nas 2 tabelas novas', (select count(*) = 2 and bool_and(c.relrowsecurity) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname in ('clinic_comm_settings','communication_log')), null);
  perform pg_temp.chk('G3 anon não executa; authenticated não escreve direto; finish só service_role', (
    not has_function_privilege('anon', 'public.comm_send(uuid,text[],text,text,text,uuid,date)', 'execute') and not has_function_privilege('anon', 'public.comm_timeline(uuid,int)', 'execute')
    and not has_table_privilege('authenticated', 'public.communication_log', 'insert') and not has_table_privilege('authenticated', 'public.communication_log', 'update')
    and not has_table_privilege('authenticated', 'public.clinic_comm_settings', 'insert')
    and not has_function_privilege('authenticated', 'public.comm_email_finish(uuid,text,text,text)', 'execute') and has_function_privilege('service_role', 'public.comm_email_finish(uuid,text,text,text)', 'execute')), null);
  perform pg_temp.chk('G4 sem segredo no banco: nenhuma coluna de chave/token nas tabelas novas', not exists (select 1 from information_schema.columns where table_schema = 'public'
    and table_name in ('clinic_comm_settings','communication_log') and column_name ~* '(api_?key|secret|token|password)'), null);
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
