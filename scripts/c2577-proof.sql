-- Prova SQL do cartão #2577 (WhatsApp CRM, plano máximo). Tudo dentro de begin … rollback: nada fica no banco.
-- Local (descartável, com stubs):  scripts/c2577-sql-proof.sh
-- Banco com a migration 20261210120000 aplicada:  psql "$DB" -v ON_ERROR_STOP=1 -At -f scripts/c2577-proof.sql
--   (cria clínicas/usuários de teste dentro da transação e desfaz; precisa de superusuário para trocar de papel.)
-- Plano máximo = contrato ativo no plano de maior sort_order (apex); liberação manual = private.wa_crm_grants.
begin;
create temp table tr (n serial, name text, ok boolean, detail text);
grant all on tr to authenticated, service_role; grant usage, select on sequence tr_n_seq to authenticated, service_role;
create function pg_temp.chk(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$ insert into tr(name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.as_user(p_prof uuid, p_platform boolean default false) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from public.profiles where id = p_prof), 'role', 'authenticated', 'platform', case when p_platform then 'yes' else 'no' end)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.as_service() returns void language plpgsql as $$ begin execute 'reset role'; execute 'set local role service_role'; end $$;
create function pg_temp.su() returns void language plpgsql as $$ begin execute 'reset role'; end $$;
-- Espera erro com SQLSTATE (e opcionalmente /hint). p_state nulo = não pode dar erro.
create function pg_temp.expect(p_name text, p_state text, p_sql text) returns void language plpgsql as $$
declare v_state text; v_msg text; v_hint text;
begin
  execute p_sql;
  insert into tr(name, ok, detail) values (p_name, p_state is null, case when p_state is null then 'ok' else 'passou sem erro' end);
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_hint = pg_exception_hint;
  insert into tr(name, ok, detail) values (p_name, v_state = split_part(p_state, '/', 1) and (position('/' in p_state) = 0 or coalesce(v_hint, '') = split_part(p_state, '/', 2)), v_state || ' ' || coalesce(v_hint, '') || ' ' || v_msg);
  execute 'reset role';
end $$;
grant execute on function pg_temp.chk(text, boolean, text), pg_temp.as_user(uuid, boolean), pg_temp.as_service(), pg_temp.su(), pg_temp.expect(text, text, text) to public;

create function pg_temp.update_ct(p_clinic uuid, p_status text) returns void language sql as $$ update private.billing_commercial_contracts set status = p_status where clinic_id = p_clinic $$;
create function pg_temp.wa_send_prepare_as(p_prof uuid, p_clinic uuid, p_lead uuid, p_req uuid, p_kind text, p_parts text[], p_tpl jsonb) returns jsonb language plpgsql as $$
declare r jsonb; begin perform pg_temp.as_user(p_prof); r := public.wa_send_prepare(p_clinic, p_lead, p_req, p_kind, p_parts, p_tpl); perform pg_temp.su(); return r; end $$;
create function pg_temp.wa_list_leads_as(p_prof uuid, p_clinic uuid, p_search text default null, p_stage text default null, p_assigned text default null)
returns table (id uuid, window_open boolean, patient_name text) language plpgsql as $$
begin perform pg_temp.as_user(p_prof); return query select l.id, l.window_open, l.patient_name from public.wa_list_leads(p_clinic, p_search, p_stage, p_assigned) l; perform pg_temp.su(); end $$;
grant execute on function pg_temp.update_ct(uuid, text), pg_temp.wa_send_prepare_as(uuid, uuid, uuid, uuid, text, text[], jsonb), pg_temp.wa_list_leads_as(uuid, uuid, text, text, text) to public;

do $t$ declare
  ca uuid := '25770000-0000-0000-0000-00000000ca01'; cb uuid := '25770000-0000-0000-0000-00000000cb01'; cq uuid := '25770000-0000-0000-0000-00000000cc01';
  pa uuid := '25770000-0000-0000-0000-0000000000a1'; pg_ uuid := '25770000-0000-0000-0000-0000000000a2'; pr_ uuid := '25770000-0000-0000-0000-0000000000a3';
  pf uuid := '25770000-0000-0000-0000-0000000000a4'; pe uuid := '25770000-0000-0000-0000-0000000000a5'; pm uuid := '25770000-0000-0000-0000-0000000000a6';
  pb uuid := '25770000-0000-0000-0000-0000000000b1'; pq uuid := '25770000-0000-0000-0000-0000000000c1';
  ra uuid := '25770000-0000-0000-0000-0000000000e1'; rg uuid := '25770000-0000-0000-0000-0000000000e2'; rr uuid := '25770000-0000-0000-0000-0000000000e3';
  rf uuid := '25770000-0000-0000-0000-0000000000e4'; re uuid := '25770000-0000-0000-0000-0000000000e5'; rm uuid := '25770000-0000-0000-0000-0000000000e6';
  rb uuid := '25770000-0000-0000-0000-0000000000eb'; rq uuid := '25770000-0000-0000-0000-0000000000ec';
  patA uuid := '25770000-0000-0000-0000-0000000000f1'; patB uuid := '25770000-0000-0000-0000-0000000000f2'; patAp uuid := '25770000-0000-0000-0000-0000000000f3';
  v_apex uuid; v_pulse uuid; r jsonb; n int; v_token text; lead1 uuid; lead2 uuid; msg1 uuid; ob1 uuid; v_st text; rec record;
  v_req uuid := gen_random_uuid(); v_req2 uuid := gen_random_uuid(); v_big text := repeat('x', 4097); v_ob2 uuid; v_msg2 uuid;
  pidA text := '257700000000001'; pidB text := '257700000000002'; sec text := 'abcdefghij1234567890ABCD'; tok text := 'EAAGtestetoken1234567890abcdefXYZ9';
begin
  select pv.id into v_apex from private.billing_plan_versions pv join private.billing_plans p on p.id = pv.plan_id where p.code = 'apex' limit 1;
  select pv.id into v_pulse from private.billing_plan_versions pv join private.billing_plans p on p.id = pv.plan_id where p.code = 'pulse' limit 1;

  -- ===== dados de teste (clínica A no plano máximo; B e QA no Pulse)
  insert into public.profiles (id, auth_user_id, role, full_name, status) values
    (pa, pa, 'professional', 'Admin A', 'active'), (pg_, pg_, 'professional', 'Gestora A', 'active'), (pr_, pr_, 'professional', 'Recepção A', 'active'),
    (pf, pf, 'professional', 'Financeiro A', 'active'), (pe, pe, 'professional', 'Estoque A', 'active'), (pm, pm, 'professional', 'Médica A', 'active'),
    (pb, pb, 'professional', 'Admin B', 'active'), (pq, pq, 'professional', 'Admin QA', 'active'),
    (patA, patA, 'patient', 'Marina Paciente', 'active'), (patB, patB, 'patient', 'Paciente da B', 'active'), (patAp, patAp, 'patient', 'Outra Paciente', 'active');
  insert into public.clinics (id, name, owner_profile_id) values (ca, 'Clínica A (apex)', pa), (cb, 'Clínica B (pulse)', pb), (cq, 'Clínica QA proof', pq);
  insert into public.professionals (id, profile_id, clinic_id, clinic_role) values
    (ra, pa, ca, 'admin'), (rg, pg_, ca, 'member'), (rr, pr_, ca, 'member'), (rf, pf, ca, 'member'), (re, pe, ca, 'member'), (rm, pm, ca, 'member'),
    (rb, pb, cb, 'admin'), (rq, pq, cq, 'admin');
  insert into public.clinic_staff_roles (clinic_id, professional_id, role) values (ca, rg, 'gestor'), (ca, rr, 'recepcao'), (ca, rf, 'financeiro'), (ca, re, 'estoquista');
  insert into public.patients (id, profile_id, clinic_id) values (patA, patA, ca), (patAp, patAp, ca), (patB, patB, cb);
  insert into private.billing_commercial_contracts (clinic_id, plan_version_id, contracted_price_cents, contracted_currency, billing_cycle, status, effective_from)
    values (ca, v_apex, 0, 'BRL', 'monthly', 'active', now() - interval '1 day'), (cb, v_pulse, 0, 'BRL', 'monthly', 'active', now() - interval '1 day'),
           (cq, v_pulse, 0, 'BRL', 'monthly', 'active', now() - interval '1 day');
  -- telefone importado da paciente (celular com 9) e a chave que o resto do sistema usa
  insert into public.patient_import_origin (patient_id, clinic_id, phone, phone_key) values (patA, ca, '(41) 99999-8888', '41999998888');

  -- ===== 1. plano máximo e liberação
  perform pg_temp.chk('plano máximo = apex (maior sort_order ativo)', (select code from private.billing_plans where status = 'active' order by sort_order desc limit 1) = 'apex');
  perform pg_temp.chk('clínica no apex: entitlement plan', private.wa_clinic_entitlement(ca) = 'plan');
  perform pg_temp.chk('clínica no Pulse: sem entitlement', private.wa_clinic_entitlement(cb) is null and private.wa_clinic_entitlement(cq) is null);
  perform pg_temp.update_ct(ca, 'ended');
  perform pg_temp.chk('contrato encerrado não vale', private.wa_clinic_entitlement(ca) is null);
  perform pg_temp.update_ct(ca, 'active');
  perform pg_temp.chk('contrato reativado volta', private.wa_clinic_entitlement(ca) = 'plan');
  perform pg_temp.as_user(pq);
  perform pg_temp.expect('admin da clínica NÃO libera o próprio plano', '42501/WA_PLATFORM_ONLY', format('select public.platform_set_whatsapp_crm_grant(%L, true, %L)', cq, 'quero'));
  perform pg_temp.as_user(pq, true);
  perform pg_temp.expect('liberação manual exige motivo', '22023/WA_REASON_REQUIRED', format('select public.platform_set_whatsapp_crm_grant(%L, true, %L)', cq, ' '));
  r := public.platform_set_whatsapp_crm_grant(cq, true, 'Clínica QA de teste');
  perform pg_temp.su();
  perform pg_temp.chk('platform admin libera a Clínica QA (grant) sem trocar o plano', r->>'entitlement' = 'grant' and private.wa_current_plan_code(cq) = 'pulse');

  -- ===== 2. quem atende
  perform pg_temp.as_user(pa); r := public.wa_my_access(ca); perform pg_temp.chk('admin: atende, admin, no plano', (r->>'can_attend')::boolean and (r->>'is_admin')::boolean and (r->>'entitled')::boolean and r->>'plan_code' = 'apex');
  perform pg_temp.as_user(pg_); r := public.wa_my_access(ca); perform pg_temp.chk('gestor atende, não é admin', (r->>'can_attend')::boolean and not (r->>'is_admin')::boolean);
  perform pg_temp.as_user(pr_); r := public.wa_my_access(ca); perform pg_temp.chk('Recepção atende', (r->>'can_attend')::boolean and (r->>'entitled')::boolean);
  perform pg_temp.as_user(pf); r := public.wa_my_access(ca); perform pg_temp.chk('Financeiro NÃO atende', not (r->>'can_attend')::boolean);
  perform pg_temp.as_user(pe); r := public.wa_my_access(ca); perform pg_temp.chk('Estoque NÃO atende', not (r->>'can_attend')::boolean);
  perform pg_temp.as_user(pm); r := public.wa_my_access(ca); perform pg_temp.chk('profissional clínico sem papel NÃO atende', not (r->>'can_attend')::boolean);
  perform pg_temp.as_user(pb); r := public.wa_my_access(cb); perform pg_temp.chk('admin fora do plano: pode atender mas sem entitlement (tela de upgrade)', (r->>'can_attend')::boolean and not (r->>'entitled')::boolean);
  perform pg_temp.as_user(pq); r := public.wa_my_access(cq); perform pg_temp.chk('Clínica QA liberada: entitled via grant', (r->>'entitled')::boolean and r->>'entitlement' = 'grant');
  perform pg_temp.as_user(pa); r := public.wa_my_access(cb); perform pg_temp.chk('admin da A em outra clínica: sem acesso', not (r->>'can_attend')::boolean);
  perform pg_temp.su();

  -- ===== 3. recusas
  perform pg_temp.as_user(pf);
  perform pg_temp.expect('Financeiro: lista de leads recusada', '42501/WA_FORBIDDEN', format('select * from public.wa_list_leads(%L)', ca));
  perform pg_temp.expect('Financeiro: configuração recusada', '42501/WA_FORBIDDEN', format('select public.wa_get_setup(%L)', ca));
  perform pg_temp.as_user(pb);
  perform pg_temp.expect('clínica fora do plano: lista recusada com WA_PLAN_REQUIRED', '42501/WA_PLAN_REQUIRED', format('select * from public.wa_list_leads(%L)', cb));
  perform pg_temp.expect('clínica fora do plano: configurar recusado', '42501/WA_PLAN_REQUIRED', format('select public.wa_get_setup(%L)', cb));
  perform pg_temp.as_user(pg_);
  perform pg_temp.expect('gestor não configura a conexão (só admin)', '42501/WA_ADMIN_ONLY', format('select public.wa_get_setup(%L)', ca));
  perform pg_temp.expect('gestor não grava segredos', '42501/WA_ADMIN_ONLY', format('select public.wa_save_connection(%L, %L, %L, %L, %L)', ca, pidA, pidA, sec, tok));
  perform pg_temp.su();

  -- ===== 4. segredos e configuração
  perform pg_temp.chk('segredos: sem select/insert para o navegador', not has_table_privilege('authenticated', 'private.wa_secrets', 'select') and not has_table_privilege('anon', 'private.wa_secrets', 'select')
    and not has_table_privilege('authenticated', 'private.wa_secrets', 'insert'));
  perform pg_temp.chk('segredos: RLS ligada', (select relrowsecurity from pg_class where oid = 'private.wa_secrets'::regclass));
  perform pg_temp.chk('navegador sem escrita direta nas tabelas wa_*', not has_table_privilege('authenticated', 'public.wa_leads', 'insert') and not has_table_privilege('authenticated', 'public.wa_messages', 'update')
    and not has_table_privilege('authenticated', 'public.wa_outbox', 'select') and not has_table_privilege('anon', 'public.wa_leads', 'select'));
  perform pg_temp.chk('webhook/envio só service_role', not has_function_privilege('authenticated', 'public.wa_ingest_inbound(text,text,text,text,text,text,text,text,text,timestamptz)', 'execute')
    and has_function_privilege('service_role', 'public.wa_ingest_inbound(text,text,text,text,text,text,text,text,text,timestamptz)', 'execute')
    and not has_function_privilege('authenticated', 'public.wa_server_secrets(uuid)', 'execute') and not has_function_privilege('anon', 'public.wa_outbox_claim(uuid)', 'execute'));
  perform pg_temp.chk('RPCs com security definer e search_path vazio', (select count(*) from pg_proc where proname like 'wa\_%' and pronamespace = 'public'::regnamespace and not (prosecdef and proconfig @> array['search_path=""'])) = 0);
  perform pg_temp.as_user(pa);
  r := public.wa_get_setup(ca); v_token := r->>'verify_token';
  perform pg_temp.chk('Verify Token gerado pelo sistema (48 hex) e estável', length(v_token) = 64 and public.wa_get_setup(ca)->>'verify_token' = v_token);
  perform pg_temp.chk('sem configuração: status disconnected e nada de segredo na resposta', r->>'status' = 'disconnected' and not (r ? 'app_secret') and not (r ? 'access_token'));
  perform pg_temp.expect('App Secret fora do formato recusado', '22023/WA_BAD_APP_SECRET', format('select public.wa_save_connection(%L, %L, %L, %L, %L)', ca, pidA, pidA, 'curto', tok));
  perform pg_temp.expect('Phone Number ID inválido recusado', '22023/WA_BAD_PHONE_NUMBER_ID', format('select public.wa_save_connection(%L, %L, %L, %L, %L)', ca, 'abc', pidA, sec, tok));
  r := public.wa_save_connection(ca, pidA, '257700000009999', sec, tok);
  perform pg_temp.chk('salvar devolve só os 4 últimos e status configured', r->>'app_secret_last4' = right(sec, 4) and r->>'token_last4' = right(tok, 4) and r->>'status' = 'configured' and not (r::text like '%' || sec || '%') and not (r::text like '%' || tok || '%'));
  perform pg_temp.su();
  perform pg_temp.chk('segredos gravados na tabela privada', (select app_secret = sec and access_token = tok from private.wa_secrets where clinic_id = ca));
  -- sem alterar segredos: vazio mantém
  perform pg_temp.as_user(pa); r := public.wa_save_connection(ca, pidA, '257700000009999', '', ''); perform pg_temp.su();
  perform pg_temp.chk('campo vazio mantém o segredo gravado', (select app_secret = sec and access_token = tok from private.wa_secrets where clinic_id = ca) and r->>'status' = 'configured');
  -- número já usado por outra clínica
  perform pg_temp.as_user(pq);
  perform public.wa_save_connection(cq, pidB, '257700000009998', sec, tok);
  perform pg_temp.as_user(pa);
  perform pg_temp.expect('o mesmo número não entra em duas clínicas', '23505/WA_PHONE_IN_USE', format('select public.wa_save_connection(%L, %L, %L, %L, %L)', ca, pidB, '257700000009999', sec, tok));
  perform pg_temp.su();

  -- ===== 5. webhook (service_role): verificação, dono do número, dedupe
  perform pg_temp.as_service();
  perform pg_temp.chk('GET: Verify Token certo da clínica no plano', public.wa_server_verify_token_ok(v_token));
  perform pg_temp.chk('GET: Verify Token errado = não', not public.wa_server_verify_token_ok('errado-errado-errado-errado') and not public.wa_server_verify_token_ok(null));
  r := public.wa_server_resolve_phone(pidA);
  perform pg_temp.chk('número da clínica resolve com App Secret e entitled', r->>'clinic_id' = ca::text and r->>'app_secret' = sec and (r->>'entitled')::boolean);
  perform pg_temp.chk('número desconhecido não resolve', public.wa_server_resolve_phone('999999999999') is null);
  perform pg_temp.chk('há App Secret em alguma clínica', public.wa_server_any_secret());
  r := public.wa_ingest_inbound(pidA, 'wamid.IN1', '5541999998888', 'Maria Interessada', 'text', 'Oi, quero marcar consulta', null, null, null, now() - interval '5 minutes');
  perform pg_temp.chk('entrada: mensagem gravada e lead criado', (r->>'inserted')::boolean and (r->>'lead_created')::boolean);
  lead1 := (r->>'lead_id')::uuid;
  perform pg_temp.chk('entrada: lead novo, 1 não lida, prévia', (select stage = 'novo' and unread_count = 1 and last_message_preview = 'Oi, quero marcar consulta' and display_name = 'Maria Interessada' and phone_key = '41999998888' from public.wa_leads where id = lead1));
  r := public.wa_ingest_inbound(pidA, 'wamid.IN1', '5541999998888', 'Maria Interessada', 'text', 'Oi, quero marcar consulta', null, null, null, now());
  perform pg_temp.chk('dedupe por wamid: reentrega não duplica', (r->>'duplicate')::boolean and (select count(*) from public.wa_messages where lead_id = lead1) = 1 and (select unread_count from public.wa_leads where id = lead1) = 1);
  r := public.wa_ingest_inbound(pidA, 'wamid.IN2', '554199998888', null, 'text', 'Segunda mensagem', null, null, null, now() - interval '4 minutes');
  perform pg_temp.chk('mesmo telefone (sem o 9 da Meta) cai no MESMO lead', (r->>'lead_id')::uuid = lead1 and (select unread_count = 2 and display_name = 'Maria Interessada' from public.wa_leads where id = lead1)
    and (select count(*) from public.wa_leads where clinic_id = ca) = 1);
  r := public.wa_ingest_inbound(pidA, 'wamid.IMG1', '5541999998888', null, 'image', 'foto da receita', 'MEDIA123', 'image/jpeg', null, now() - interval '3 minutes');
  perform pg_temp.chk('mídia: guarda media_id e fica pendente de download', (r->>'media_pending')::boolean and (select media_state = 'pending' and media_id = 'MEDIA123' from public.wa_messages where wamid = 'wamid.IMG1'));
  r := public.wa_ingest_inbound('999999999999', 'wamid.X1', '5541999990000', null, 'text', 'x', null, null, null, now());
  perform pg_temp.chk('número desconhecido: descartado sem gravar', r->>'ignored' = 'unknown_number' and not exists (select 1 from public.wa_inbound_events where wamid = 'wamid.X1'));
  r := public.wa_ingest_inbound(pidB, 'wamid.Q1', '5541999990001', null, 'text', 'olá QA', null, null, null, now());
  perform pg_temp.chk('Clínica QA (grant) recebe', (r->>'inserted')::boolean and (r->>'clinic_id')::uuid = cq);
  r := public.wa_ingest_inbound(pidA, '', '5541999990002', null, 'text', 'x', null, null, null, now());
  perform pg_temp.chk('evento sem wamid é descartado', r->>'ignored' = 'bad_event');
  perform pg_temp.su();

  -- ===== 6. envio: fila idempotente, janela de 24 h, texto longo
  perform pg_temp.as_service(); perform public.wa_server_apply_check(ca, true, '+55 41 99999-0000', 'Clínica A', 'GREEN', null); perform pg_temp.su();
  perform pg_temp.chk('conferir na Meta marca connected', (select status = 'connected' and display_phone = '+55 41 99999-0000' from public.wa_connections where clinic_id = ca));
  perform pg_temp.as_user(pr_);
  r := public.wa_send_prepare(ca, lead1, v_req, 'text', array['Olá Maria! Aqui é a recepção.'], null);
  perform pg_temp.chk('Recepção responde: 1 linha na fila, pendente', jsonb_array_length(r) = 1 and r->0->>'status' = 'pending' and not (r->0->>'duplicate')::boolean);
  ob1 := (r->0->>'outbox_id')::uuid; msg1 := (r->0->>'message_id')::uuid;
  r := public.wa_send_prepare(ca, lead1, v_req, 'text', array['Olá Maria! Aqui é a recepção.'], null);
  perform pg_temp.chk('mesmo request_id: não cria outra (idempotente)', (r->0->>'duplicate')::boolean and (r->0->>'outbox_id')::uuid = ob1);
  perform pg_temp.su();
  perform pg_temp.chk('nenhuma linha dobrada no banco', (select count(*) from public.wa_outbox where lead_id = lead1) = 1 and (select count(*) from public.wa_messages where lead_id = lead1 and direction = 'out') = 1);
  perform pg_temp.chk('responder move Novo → Em atendimento e zera não lidas', (select stage = 'em_atendimento' and unread_count = 0 from public.wa_leads where id = lead1));
  perform pg_temp.as_user(pr_);
  perform pg_temp.expect('texto acima de 4096 em uma peça é recusado', '22023/WA_BAD_TEXT', format('select public.wa_send_prepare(%L, %L, gen_random_uuid(), %L, array[%L], null)', ca, lead1, 'text', v_big));
  r := public.wa_send_prepare(ca, lead1, v_req2, 'text', array[repeat('a', 4096), 'resto'], null);
  perform pg_temp.chk('texto dividido em 2 peças = 2 envios, ids distintos', jsonb_array_length(r) = 2 and (r->0->>'outbox_id') <> (r->1->>'outbox_id'));
  r := public.wa_send_prepare(ca, lead1, v_req2, 'text', array[repeat('a', 4096), 'resto'], null);
  perform pg_temp.chk('reenvio das 2 peças com o mesmo request_id não dobra', (r->0->>'duplicate')::boolean and (r->1->>'duplicate')::boolean and (select count(*) from public.wa_outbox where lead_id = lead1) = 3);
  perform pg_temp.su();
  -- despacho: só uma execução consegue pegar
  perform pg_temp.as_service();
  r := public.wa_outbox_claim(ob1);
  perform pg_temp.chk('claim devolve destino e texto', r->>'to' = '5541999998888' and r->'payload'->>'text' like 'Olá Maria%');
  perform pg_temp.chk('segundo claim da mesma linha NÃO envia', public.wa_outbox_claim(ob1) is null);
  perform public.wa_outbox_finish(ob1, 'sent', 'wamid.OUT1', null);
  perform pg_temp.su();
  perform pg_temp.chk('finalizar grava wamid e status sent', (select status = 'sent' and wamid = 'wamid.OUT1' from public.wa_messages where id = msg1));
  perform pg_temp.as_service(); perform public.wa_outbox_finish(ob1, 'failed', null, 'tarde'); perform pg_temp.su();
  perform pg_temp.chk('finalizar duas vezes não regride', (select status = 'sent' from public.wa_messages where id = msg1));

  -- ===== 7. recibos sem regredir
  perform pg_temp.as_service();
  perform public.wa_apply_status(pidA, 'wamid.OUT1', 'delivered', now(), null);
  perform pg_temp.chk('delivered aplicado', (select status = 'delivered' from public.wa_messages where id = msg1));
  perform public.wa_apply_status(pidA, 'wamid.OUT1', 'sent', now(), null);
  perform pg_temp.chk('sent depois de delivered NÃO regride', (select status = 'delivered' from public.wa_messages where id = msg1));
  perform public.wa_apply_status(pidA, 'wamid.OUT1', 'read', now(), null);
  perform public.wa_apply_status(pidA, 'wamid.OUT1', 'delivered', now(), null);
  perform public.wa_apply_status(pidA, 'wamid.OUT1', 'failed', now(), 'tarde');
  perform pg_temp.chk('read vence delivered tardio e failed tardio', (select status = 'read' and error is null from public.wa_messages where id = msg1));
  perform pg_temp.su();
  perform pg_temp.chk('o recibo guardado também não regride (read segue read)', (select status = 'read' from public.wa_statuses where wamid = 'wamid.OUT1'));
  update public.wa_statuses set status = 'sent', status_rank = 2 where wamid = 'wamid.OUT1';
  perform private.wa_reconcile_status(ca, 'wamid.OUT1');
  perform pg_temp.chk('reconciliar com recibo mais fraco não rebaixa a mensagem', (select status = 'read' from public.wa_messages where wamid = 'wamid.OUT1'));
  perform pg_temp.as_service();
  perform pg_temp.chk('recibo de número desconhecido ignorado', public.wa_apply_status('999999999999', 'wamid.OUT1', 'failed', now(), 'x')->>'ignored' = 'unknown_number');
  -- recibo chega ANTES de a Meta devolver o wamid ao envio
  perform public.wa_apply_status(pidA, 'wamid.OUT2', 'delivered', now(), null);
  perform pg_temp.su();
  select outbox_id, message_id into ob1, msg1 from (select (e->>'outbox_id')::uuid outbox_id, (e->>'message_id')::uuid message_id from jsonb_array_elements((select pg_temp.wa_send_prepare_as(pr_, ca, lead1, gen_random_uuid(), 'text', array['segunda resposta'], null))) e) z;
  perform pg_temp.as_service(); perform public.wa_outbox_claim(ob1); perform public.wa_outbox_finish(ob1, 'sent', 'wamid.OUT2', null); perform pg_temp.su();
  perform pg_temp.chk('recibo adiantado é aplicado quando o wamid chega', (select status = 'delivered' from public.wa_messages where id = msg1));
  perform pg_temp.as_service();
  perform public.wa_apply_status(pidA, 'wamid.OUT3', 'failed', now(), 'Mensagem não entregue (131026)');
  perform pg_temp.su();
  select outbox_id, message_id into ob1, msg1 from (select (e->>'outbox_id')::uuid outbox_id, (e->>'message_id')::uuid message_id from jsonb_array_elements((select pg_temp.wa_send_prepare_as(pr_, ca, lead1, gen_random_uuid(), 'text', array['terceira'], null))) e) z;
  perform pg_temp.as_service(); perform public.wa_outbox_claim(ob1); perform public.wa_outbox_finish(ob1, 'sent', 'wamid.OUT3', null); perform pg_temp.su();
  perform pg_temp.chk('failed adiantado vira failed com o motivo', (select status = 'failed' and error like '%131026%' from public.wa_messages where id = msg1));
  -- incerto nunca reenvia sozinho; failed pode voltar por ação da pessoa
  perform pg_temp.as_user(pr_);
  select (e->>'outbox_id')::uuid, (e->>'message_id')::uuid into ob1, msg1 from jsonb_array_elements(public.wa_send_prepare(ca, lead1, gen_random_uuid(), 'text', array['quarta'], null)) e;
  perform pg_temp.as_service(); perform public.wa_outbox_claim(ob1); perform public.wa_outbox_finish(ob1, 'uncertain', null, 'timeout'); perform pg_temp.su();
  perform pg_temp.as_user(pr_);
  perform pg_temp.expect('incerto não volta para a fila (evita dobrar)', '55000/WA_NOT_RETRYABLE', format('select public.wa_outbox_retry(%L, %L)', ca, msg1));
  perform pg_temp.su();
  perform pg_temp.chk('incerto aparece como uncertain', (select status = 'uncertain' from public.wa_messages where id = msg1));
  select (e->>'outbox_id')::uuid into ob1 from jsonb_array_elements(pg_temp.wa_send_prepare_as(pr_, ca, lead1, gen_random_uuid(), 'text', array['quinta'], null)) e;
  update public.wa_outbox set status = 'sending', claimed_at = now() - interval '10 minutes' where id = ob1;
  perform pg_temp.as_user(pr_); perform public.wa_send_prepare(ca, lead1, gen_random_uuid(), 'text', array['sexta'], null); perform pg_temp.su();
  perform pg_temp.chk('"enviando" há mais de 2 min vira incerto (sweep), nunca reenvia', (select count(*) from public.wa_outbox where status = 'uncertain' and lead_id = lead1) = 2);

  -- ===== 8. janela de 24 h e modelo
  perform pg_temp.as_service();
  r := public.wa_ingest_inbound(pidA, 'wamid.OLD', '5541988887777', 'Contato antigo', 'text', 'oi faz tempo', null, null, null, now() - interval '30 hours');
  lead2 := (r->>'lead_id')::uuid; perform pg_temp.su();
  perform pg_temp.as_user(pr_);
  perform pg_temp.expect('fora da janela: texto livre recusado', '55000/WA_WINDOW_CLOSED', format('select public.wa_send_prepare(%L, %L, gen_random_uuid(), %L, array[%L], null)', ca, lead2, 'text', 'oi'));
  r := public.wa_send_prepare(ca, lead2, gen_random_uuid(), 'template', null, jsonb_build_object('name', 'boas_vindas', 'language', 'pt_BR', 'components', jsonb_build_array(), 'rendered', 'Olá, Contato!'));
  perform pg_temp.chk('fora da janela: modelo aprovado entra na fila', r->0->>'status' = 'pending');
  perform pg_temp.expect('modelo sem nome recusado', '22023/WA_BAD_TEMPLATE', format('select public.wa_send_prepare(%L, %L, gen_random_uuid(), %L, null, %L::jsonb)', ca, lead2, 'template', '{"language":"pt_BR"}'));
  perform pg_temp.su();
  perform pg_temp.chk('janela aberta/fechada na lista', (select bool_and(case when id = lead1 then window_open else not window_open end) from pg_temp.wa_list_leads_as(pr_, ca)));

  -- clínica não conectada não envia
  perform pg_temp.as_user(pq); perform public.wa_get_setup(cq);
  perform pg_temp.expect('canal não conferido: envio recusado WA_NOT_CONNECTED', '55000/WA_NOT_CONNECTED', format('select public.wa_send_prepare(%L, (select id from public.wa_leads where clinic_id = %L limit 1), gen_random_uuid(), %L, array[%L], null)', cq, cq, 'text', 'oi'));
  perform pg_temp.su();

  -- ===== 9. CRM: atribuir, etapas, notas, paciente
  perform pg_temp.as_user(pr_);
  r := (select jsonb_agg(to_jsonb(a)) from public.wa_attendants(ca) a);
  perform pg_temp.chk('responsáveis possíveis: admin, gestor e Recepção (não Financeiro/Estoque/médica)', jsonb_array_length(r) = 3 and not (r::text like '%Financeiro%') and not (r::text like '%Estoque%') and not (r::text like '%Médica%'));
  perform public.wa_assign(lead1, rg);
  perform pg_temp.expect('atribuir a quem não atende (Financeiro) é recusado', '22023/WA_BAD_ASSIGNEE', format('select public.wa_assign(%L, %L)', lead1, rf));
  perform pg_temp.su();
  perform pg_temp.chk('responsável gravado', (select assigned_professional_id = rg from public.wa_leads where id = lead1));
  perform pg_temp.as_user(pr_);
  perform pg_temp.expect('Perdido sem motivo é recusado', '22023/WA_LOST_REASON_REQUIRED', format('select public.wa_set_stage(%L, %L, null)', lead1, 'perdido'));
  perform pg_temp.expect('etapa inválida é recusada', '22023/WA_BAD_STAGE', format('select public.wa_set_stage(%L, %L, null)', lead1, 'xyz'));
  perform public.wa_set_stage(lead1, 'perdido', 'Sem interesse no valor');
  perform pg_temp.su();
  perform pg_temp.chk('Perdido guarda o motivo', (select stage = 'perdido' and lost_reason = 'Sem interesse no valor' from public.wa_leads where id = lead1));
  perform pg_temp.as_service(); perform public.wa_ingest_inbound(pidA, 'wamid.IN9', '5541999998888', null, 'text', 'voltei, ainda dá?', null, null, null, now()); perform pg_temp.su();
  perform pg_temp.chk('quem estava Perdido e volta a falar reabre como Novo (sem motivo)', (select stage = 'novo' and lost_reason is null from public.wa_leads where id = lead1)
    and exists (select 1 from public.wa_lead_events where lead_id = lead1 and kind = 'reopened'));
  perform pg_temp.as_user(pg_);
  perform public.wa_add_note(lead1, 'Pediu horário à tarde');
  perform pg_temp.expect('nota vazia recusada', '22023/WA_BAD_NOTE', format('select public.wa_add_note(%L, %L)', lead1, '  '));
  perform pg_temp.chk('nota interna listada com autor', (select count(*) = 1 and bool_and(author_name = 'Gestora A') from public.wa_list_notes(lead1)));
  perform pg_temp.su();
  perform pg_temp.chk('nota NÃO vira mensagem', not exists (select 1 from public.wa_messages where body = 'Pediu horário à tarde'));
  perform pg_temp.as_user(pr_);
  perform pg_temp.chk('sugere o paciente pelo telefone (com e sem o 9)', (select count(*) = 1 and bool_and(patient_id = patA) from public.wa_suggest_patients(lead1)));
  perform pg_temp.expect('paciente de outra clínica não liga', '42501/WA_PATIENT_OTHER_CLINIC', format('select public.wa_link_patient(%L, %L)', lead1, patB));
  perform public.wa_link_patient(lead1, patA);
  perform pg_temp.su();
  perform pg_temp.chk('ligar ao paciente marca "Virou paciente"', (select stage = 'virou_paciente' and patient_id = patA from public.wa_leads where id = lead1));
  perform pg_temp.chk('lista mostra o nome do paciente ligado', (select bool_or(patient_name = 'Marina Paciente') from pg_temp.wa_list_leads_as(pr_, ca)));
  perform pg_temp.chk('busca por nome, telefone e etapa', (select count(*) from pg_temp.wa_list_leads_as(pr_, ca, 'maria')) = 1 and (select count(*) from pg_temp.wa_list_leads_as(pr_, ca, '99998888')) = 1
    and (select count(*) from pg_temp.wa_list_leads_as(pr_, ca, null, 'virou_paciente')) = 1 and (select count(*) from pg_temp.wa_list_leads_as(pr_, ca, null, null, 'none')) = 1);
  perform pg_temp.as_user(pr_); r := public.wa_stage_counts(ca); perform pg_temp.su();
  perform pg_temp.chk('contagem por etapa', (r->>'virou_paciente')::int = 1 and (r->>'em_atendimento')::int = 1 and r->>'novo' is null);
  perform pg_temp.as_user(pr_); perform public.wa_link_patient(lead1, null); perform public.wa_mark_read(lead1); perform pg_temp.su();
  perform pg_temp.chk('soltar paciente e marcar como lida', (select patient_id is null and unread_count = 0 from public.wa_leads where id = lead1));

  -- ===== 10. isolamento entre clínicas e RLS
  perform pg_temp.as_user(pq);
  perform pg_temp.expect('admin da QA não lê mensagens de lead da A', '42501/WA_FORBIDDEN', format('select * from public.wa_get_messages(%L)', lead1));
  perform pg_temp.expect('admin da QA não atribui lead da A', '42501/WA_FORBIDDEN', format('select public.wa_assign(%L, null)', lead1));
  perform pg_temp.as_user(pq); select count(*) into n from public.wa_leads where clinic_id = ca; perform pg_temp.chk('RLS: admin da QA enxerga 0 leads da A', n = 0);
  perform pg_temp.as_user(pf); select count(*) into n from public.wa_leads; perform pg_temp.chk('RLS: Financeiro enxerga 0 leads', n = 0);
  perform pg_temp.as_user(pm); select count(*) into n from public.wa_messages; perform pg_temp.chk('RLS: médica sem papel enxerga 0 mensagens', n = 0);
  perform pg_temp.as_user(pr_); select count(*) into n from public.wa_leads where clinic_id = ca; perform pg_temp.chk('RLS: Recepção enxerga os leads da A', n = 2);
  perform pg_temp.expect('navegador não insere lead direto', '42501', format('insert into public.wa_leads (clinic_id, wa_id) values (%L, %L)', ca, '5500000000000'));
  perform pg_temp.as_user(pb); select count(*) into n from public.wa_leads; perform pg_temp.chk('RLS: clínica fora do plano enxerga 0 mesmo com dados', n = 0);
  perform pg_temp.su();
  -- perder o plano fecha tudo na hora
  update private.billing_commercial_contracts set status = 'ended' where clinic_id = ca;
  perform pg_temp.as_user(pr_); perform pg_temp.expect('cair do plano: lista passa a recusar', '42501/WA_PLAN_REQUIRED', format('select * from public.wa_list_leads(%L)', ca)); perform pg_temp.su();
  perform pg_temp.as_service(); perform pg_temp.chk('cair do plano: webhook descarta (no_plan)', public.wa_ingest_inbound(pidA, 'wamid.NOPLAN', '5541999998888', null, 'text', 'x', null, null, null, now())->>'ignored' = 'no_plan'); perform pg_temp.su();
  update private.billing_commercial_contracts set status = 'active' where clinic_id = ca;
  perform pg_temp.as_user(pq, true); perform public.platform_set_whatsapp_crm_grant(cq, false); perform pg_temp.su();
  perform pg_temp.chk('revogar a liberação fecha a Clínica QA', private.wa_clinic_entitlement(cq) is null);
  perform pg_temp.as_user(pq); select count(*) into n from public.wa_leads; perform pg_temp.chk('RLS: QA sem liberação enxerga 0 leads mesmo com dados gravados', n = 0 and exists (select 1 from public.wa_leads where clinic_id = cq) is not null);
  perform pg_temp.su();
  perform pg_temp.chk('dados da QA seguem guardados (só o acesso fecha)', (select count(*) from public.wa_leads where clinic_id = cq) = 1);
  select verify_token into v_token from private.wa_secrets where clinic_id = cq; perform pg_temp.as_service(); perform pg_temp.chk('Verify Token de clínica fora do plano não verifica', not public.wa_server_verify_token_ok(v_token)); perform pg_temp.su();

  -- ===== 10b. coexistência (20261215120000): eco do celular
  perform pg_temp.as_service();
  select unread_count, last_inbound_at into rec from public.wa_leads where id = lead1; n := rec.unread_count;
  r := public.wa_ingest_echo(pidA, 'wamid.ECO1', '554199998888', 'text', 'Oi Maria, aqui é a clínica (pelo celular)', null, null, null, now() + interval '1 hour');
  perform pg_temp.chk('eco: grava como saída enviada, origem celular, no MESMO lead (telefone sem o 9)', (r->>'inserted')::boolean and (r->>'lead_id')::uuid = lead1
    and (select direction = 'out' and status = 'sent' and status_rank = 2 and source = 'celular' from public.wa_messages where wamid = 'wamid.ECO1'));
  perform pg_temp.chk('eco: não mexe nas não lidas nem na janela de 24 h', (select unread_count = n and last_inbound_at is not distinct from rec.last_inbound_at from public.wa_leads where id = lead1)
    and (select last_message_preview = 'Oi Maria, aqui é a clínica (pelo celular)' from public.wa_leads where id = lead1));
  r := public.wa_ingest_echo(pidA, 'wamid.ECO1', '554199998888', 'text', 'Oi Maria, aqui é a clínica (pelo celular)', null, null, null, now() + interval '1 hour');
  perform pg_temp.chk('eco: reentrega do mesmo wamid é duplicata (nenhuma linha nova)', (r->>'duplicate')::boolean and (select count(*) from public.wa_messages where wamid = 'wamid.ECO1') = 1);
  r := public.wa_ingest_echo(pidA, 'wamid.ECO2', '5592988887777', 'image', 'receita', 'MEDIAECO1', 'image/jpeg', null, now());
  perform pg_temp.chk('eco para telefone sem lead: cria lead em "novo" com 0 não lidas e mídia pendente', (r->>'lead_created')::boolean and (r->>'media_pending')::boolean
    and (select stage = 'novo' and unread_count = 0 and last_inbound_at is null from public.wa_leads where id = (r->>'lead_id')::uuid));
  perform pg_temp.chk('eco: lead criado registra o evento "created"', exists (select 1 from public.wa_lead_events where lead_id = (r->>'lead_id')::uuid and kind = 'created'));
  perform pg_temp.chk('eco: número desconhecido é descartado', public.wa_ingest_echo('999999999999', 'wamid.ECOX', '5541999990000', 'text', 'x', null, null, null, now())->>'ignored' = 'unknown_number');
  perform pg_temp.chk('eco: sem wamid é descartado', public.wa_ingest_echo(pidA, '', '5541999990000', 'text', 'x', null, null, null, now())->>'ignored' = 'bad_event');
  perform pg_temp.su();
  perform pg_temp.as_user(pa);
  perform pg_temp.chk('tela lê a origem: wa_get_messages devolve source = celular', exists (select 1 from public.wa_get_messages(lead1) m where m.source = 'celular' and m.direction = 'out'));
  perform pg_temp.expect('navegador não executa wa_ingest_echo', '42501', format('select public.wa_ingest_echo(%L, %L, %L, %L, %L, null, null, null, now())', pidA, 'wamid.HACK', '5541999990000', 'text', 'x'));
  perform pg_temp.su();

  -- ===== 11. desconectar
  perform pg_temp.as_user(pa); r := public.wa_disconnect(ca); perform pg_temp.su();
  perform pg_temp.chk('desconectar apaga token, App Secret e solta o número, mantendo o histórico', r->>'status' = 'disconnected' and r->>'phone_number_id' is null
    and (select app_secret is null and access_token is null from private.wa_secrets where clinic_id = ca) and (select count(*) from public.wa_messages where clinic_id = ca) > 0);
  perform pg_temp.as_service(); perform pg_temp.chk('depois de desconectar o número não resolve (descartado)', public.wa_server_resolve_phone(pidA) is null); perform pg_temp.su();
end $t$;

select n || '|' || case when ok then 'ok' else 'FALHA' end || '|' || name || coalesce('|' || detail, '') from tr where not ok or true order by n;
select count(*) || '|' || count(*) filter (where not ok) from tr;
rollback;
