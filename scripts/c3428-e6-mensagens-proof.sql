-- Asserções da C18 (#3428 E6). Usa o cenário de scripts/c2570-e5-proof.sql; rodar por scripts/c3428-e6-mensagens-sql-proof.sh.
grant all on tr, fx to anon; grant usage, select on sequence tr_n_seq to anon;
create temp table ev (k text primary key, v uuid); grant all on ev to authenticated, anon;
create function pg_temp.e(p text) returns uuid language sql as $$ select v from ev where k = p $$;
create function pg_temp.tok(p text) returns text language sql security definer as $$ select token from public.ag_appointment_links where appointment_id = (select v from ev where k = p) $$;
create function pg_temp.anon() returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', '{"role":"anon"}', true); execute 'set local role anon'; end $$;
create function pg_temp.item(p_kind text, p_on boolean, p_lead int default null, p_body text default null) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('kind', p_kind, 'enabled', p_on, 'lead_hours', p_lead, 'subject', null, 'body', p_body, 'send_app', true, 'send_email', true)) $$;
create function pg_temp.msg(p text, p_kind text) returns text language sql security definer as $$
  select body from public.communication_log where ref_id = (select v from ev where k = p) and msg_kind = p_kind and channel = 'app' order by created_at desc limit 1 $$;
grant execute on all functions in schema pg_temp to public;

do $t$
declare v uuid; j jsonb; t0 timestamptz := pg_temp.at(1, '10:00'); s text; n int; t text;
begin
  insert into public.ag_services (service_id, clinic_id, duration_min, online_enabled) values (pg_temp.f('s1'), pg_temp.f('c'), 30, true);
  insert into public.ag_service_professionals (service_id, professional_id, clinic_id) values (pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.f('c'));
  insert into public.ag_availability (clinic_id, professional_id, weekday, start_time, end_time) select pg_temp.f('c'), pg_temp.f('pro_medico'), d, '08:00', '12:00' from generate_series(1, 5) d;
  perform pg_temp.as_user('gestor');
  perform pg_temp.settings(true, 'auto', 1, 60, 24, false, 24, 30);
  perform pg_temp.expect('avaliação sem link é recusada', '22023', format('select public.ag_msg_save(%L, %L::jsonb)', pg_temp.f('c'), pg_temp.item('avaliacao', true)), 'REVIEW_URL_REQUIRED');
  perform pg_temp.expect('cobrança sem chave é recusada', '22023', format('select public.ag_msg_save(%L, %L::jsonb)', pg_temp.f('c'), pg_temp.item('cobranca', true, 48)), 'PIX_KEY_REQUIRED');
  perform pg_temp.expect('link de avaliação só https', '22023', format('select public.ag_msg_settings_save(%L, %L, null, null)', pg_temp.f('c'), 'javascript:alert(1)'), 'INVALID_REVIEW_URL');
  perform public.ag_msg_settings_save(pg_temp.f('c'), 'https://g.page/r/teste/review', 'pix@clinica.test', 'Clínica A');
  perform pg_temp.chk('config devolve os sete tipos e os dados', jsonb_array_length(public.ag_msg_get(pg_temp.f('c')) -> 'items') = 7 and public.ag_msg_get(pg_temp.f('c')) -> 'settings' ->> 'pix_key' = 'pix@clinica.test');
  perform public.ag_msg_save(pg_temp.f('c'), pg_temp.item('confirmacao', true, null, 'Oi {nome}, {data} {hora} {link}'));
  perform public.ag_msg_save(pg_temp.f('c'), pg_temp.item('remarcacao', true));
  perform public.ag_msg_save(pg_temp.f('c'), pg_temp.item('cobranca', true, 48));
  perform public.ag_msg_save(pg_temp.f('c'), pg_temp.item('avaliacao', true));
  perform pg_temp.su();
  perform pg_temp.as_user('recep');
  perform pg_temp.expect('recepção não muda a chave Pix', '42501', format('select public.ag_msg_settings_save(%L, null, %L, null)', pg_temp.f('c'), 'outra@chave'));
  perform pg_temp.su();

  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, service_id, unit_id, price_cents, payment_status)
  values (pg_temp.f('c'), pg_temp.f('pat'), pg_temp.f('pro_medico'), 'Consulta', t0, t0 + interval '30 minutes', 'consulta', 'agendada', pg_temp.f('s1'), pg_temp.f('u1'), 123456, 'pendente') returning id into v;
  insert into ev values ('a', v);
  s := pg_temp.msg('a', 'confirmacao');
  perform pg_temp.chk('confirmação leva nome e link', s like 'Oi Mariana, %https://app.vertexa.app.br/consulta/' || pg_temp.tok('a'), s);
  perform pg_temp.chk('código do link tem 32 caracteres', pg_temp.tok('a') ~ '^[0-9a-f]{32}$');
  perform pg_temp.chk('cobrança agendada para 48 h antes', (select due_at = t0 - interval '48 hours' and status = 'scheduled' from public.ag_reminders where appointment_id = v and kind = 'cobranca'));

  perform pg_temp.anon();
  perform pg_temp.chk('código errado não mostra nada', public.pc_get(repeat('0', 32)) = '{"available": false}'::jsonb);
  j := public.pc_get(pg_temp.tok('a'));
  perform pg_temp.chk('página aberta com confirmar, remarcar e Pix', j ->> 'state' = 'aberta' and (j ->> 'can_confirm')::boolean and (j ->> 'can_reschedule')::boolean and j -> 'payment' ->> 'pix_key' = 'pix@clinica.test' and (j -> 'payment' ->> 'amount_cents')::int = 123456, j::text);
  perform pg_temp.chk('página não expõe serviço, título nem nome do paciente', j::text not like '%Mariana%' and not j ? 'service_name' and not j ? 'title' and not j ? 'patient_id');
  perform pg_temp.expect('anônimo não lê a tabela de links', '42501', 'select * from public.ag_appointment_links');
  perform pg_temp.expect('anônimo não lê a chave Pix direto', '42501', 'select * from public.ag_msg_settings');
  perform pg_temp.expect('anônimo não grava configuração', '42501', format('select public.ag_msg_settings_save(%L, null, null, null)', pg_temp.f('c')));
  perform public.pc_confirm(pg_temp.tok('a')); perform public.pc_confirm(pg_temp.tok('a'));
  perform pg_temp.su();
  perform pg_temp.chk('confirmar pelo link muda a agenda', (select situation = 'confirmada' and patient_confirmed_at is not null from public.appointments where id = v));

  perform pg_temp.anon();
  j := public.pc_slots(pg_temp.tok('a'), pg_temp.dd(1), pg_temp.dd(1));
  perform pg_temp.chk('horários livres sem o já ocupado', jsonb_array_length(j) = 7, j::text);
  perform pg_temp.expect('horário fora da grade é recusado', '22023', format('select public.pc_reschedule(%L, %L)', pg_temp.tok('a'), pg_temp.at(1, '15:00')), 'SLOT_UNAVAILABLE');
  j := public.pc_reschedule(pg_temp.tok('a'), pg_temp.at(1, '11:00'));
  perform public.pc_reschedule(pg_temp.tok('a'), pg_temp.at(1, '11:00'));
  perform pg_temp.su();
  perform pg_temp.chk('remarcar pelo link atualiza a agenda, com a mesma duração', (select starts_at = pg_temp.at(1, '11:00') and ends_at = pg_temp.at(1, '11:30') and unit_id = pg_temp.f('u1') and professional_id = pg_temp.f('pro_medico') from public.appointments where id = v));
  perform pg_temp.chk('clique repetido conta uma vez', (select reschedules = 1 from public.ag_appointment_links where appointment_id = v));
  perform pg_temp.chk('aviso de remarcação sai uma vez', (select count(*) = 1 from public.communication_log where ref_id = v and msg_kind = 'remarcacao' and channel = 'app'));
  perform pg_temp.chk('cobrança vai para o horário novo', (select count(*) = 1 from public.ag_reminders where appointment_id = v and kind = 'cobranca' and status = 'scheduled' and due_at = pg_temp.at(1, '11:00') - interval '48 hours'));

  update public.ag_reminders set due_at = now() - interval '1 minute' where appointment_id = v and kind = 'cobranca' and status = 'scheduled';
  perform private.ag_dispatch(pg_temp.f('c'), v);
  perform pg_temp.chk('cobrança leva valor em reais e link', pg_temp.msg('a', 'cobranca') like '%R$ 1.234,56%/consulta/%', pg_temp.msg('a', 'cobranca'));

  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, service_id, unit_id, price_cents, payment_status)
  values (pg_temp.f('c'), pg_temp.f('pat2'), pg_temp.f('pro_medico'), 'B', now() + interval '20 hours', now() + interval '20 hours 30 minutes', 'consulta', 'agendada', pg_temp.f('s1'), pg_temp.f('u1'), 5000, 'pendente') returning id into v;
  insert into ev values ('b', v);
  perform pg_temp.chk('marcada em cima da hora: cobrança sai logo', (select due_at <= now() and status = 'sent' from public.ag_reminders where appointment_id = v and kind = 'cobranca'));
  update public.appointments set payment_status = 'pago' where id = v;
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, price_cents, payment_status)
  values (pg_temp.f('c'), pg_temp.f('pat5'), pg_temp.f('pro_nutri'), 'E', t0, t0 + interval '30 minutes', 'consulta', 'agendada', 5000, 'pendente') returning id into v;
  update public.appointments set payment_status = 'pago' where id = v;
  perform pg_temp.chk('pago cancela a cobrança', (select status = 'cancelled' from public.ag_reminders where appointment_id = v and kind = 'cobranca'));
  perform pg_temp.anon();
  j := public.pc_get(pg_temp.tok('b'));
  perform pg_temp.chk('dentro do prazo mínimo: sem remarcar, com pedido, sem Pix depois de pago', not (j ->> 'can_reschedule')::boolean and (j ->> 'can_request')::boolean and j -> 'payment' = 'null'::jsonb, j::text);
  perform pg_temp.expect('servidor recusa remarcar fora do prazo', '22023', format('select public.pc_reschedule(%L, %L)', pg_temp.tok('b'), pg_temp.at(2, '09:00')), 'RESCHEDULE_OFF');
  perform public.pc_request_reschedule(pg_temp.tok('b')); perform public.pc_request_reschedule(pg_temp.tok('b'));
  perform pg_temp.chk('página mostra que o pedido foi feito', (public.pc_get(pg_temp.tok('b')) ->> 'requested')::boolean);
  perform pg_temp.su();
  perform pg_temp.chk('pedido entra uma vez na fila', (select count(*) = 1 from public.ag_requests where patient_id = pg_temp.f('pat2') and note like 'Quer remarcar%'));
  update public.ag_settings set reminder_enabled = true where clinic_id = pg_temp.f('c');
  perform pg_temp.chk('com lembrete de 24 h, sobra prazo para remarcar', (public.pc_get(pg_temp.tok('b')) ->> 'can_reschedule')::boolean);

  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation, service_id, unit_id)
  values (pg_temp.f('c'), pg_temp.f('pat3'), pg_temp.f('pro_medico'), 'C', now() - interval '40 minutes', now() - interval '10 minutes', 'consulta', 'confirmada', pg_temp.f('s1'), pg_temp.f('u1')) returning id into v;
  insert into ev values ('c', v);
  update public.appointments set situation = 'realizada' where id = v;
  perform pg_temp.chk('avaliação 2 h depois do fim', (select due_at = (select ends_at from public.appointments where id = v) + interval '2 hours' from public.ag_reminders where appointment_id = v and kind = 'avaliacao'));
  update public.ag_reminders set due_at = now() - interval '1 minute' where appointment_id = v and kind = 'avaliacao';
  perform private.ag_dispatch(pg_temp.f('c'), v);
  perform pg_temp.chk('avaliação leva o link da clínica', pg_temp.msg('c', 'avaliacao') like '%https://g.page/r/teste/review', pg_temp.msg('c', 'avaliacao'));
  perform pg_temp.chk('link gerado para quem recebeu, página já passada', public.pc_get(pg_temp.tok('c')) ->> 'state' = 'passada');

  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, situation) values (pg_temp.f('c'), pg_temp.f('pat4'), pg_temp.f('pro_medico'), 'D', now() - interval '5 days', now() - interval '119 hours', 'consulta', 'confirmada') returning id into v;
  update public.appointments set situation = 'realizada' where id = v;
  perform pg_temp.chk('consulta antiga marcada hoje não pede avaliação', not exists (select 1 from public.ag_reminders where appointment_id = v));

  update public.appointments set situation = 'cancelada_profissional' where id = pg_temp.e('a');
  perform pg_temp.chk('cancelada: página avisa e não deixa agir', public.pc_get(pg_temp.tok('a')) ->> 'state' = 'cancelada' and not (public.pc_get(pg_temp.tok('a')) ->> 'can_confirm')::boolean);
  perform pg_temp.expect('cancelada não confirma', '22023', format('select public.pc_confirm(%L)', pg_temp.tok('a')), 'APPOINTMENT_CLOSED');
end $t$;
select name || ' => ' || coalesce(detail, '') as "FALHA" from tr where ok is not true;
select count(*), count(*) filter (where ok is not true) from tr;
rollback;
