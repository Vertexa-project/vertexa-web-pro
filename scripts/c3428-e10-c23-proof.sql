-- Prova SQL da C23 (#3428 E10). Matriz: admin (dono), profissional A, profissional B, recepção, financeiro, outra clínica. Dados inventados.
begin;
create temp table tr (n serial, name text, ok boolean, detail text);
create temp table fx (k text primary key, v uuid);
grant all on tr, fx to authenticated; grant usage, select on sequence tr_n_seq to authenticated;
create function pg_temp.chk(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$ insert into tr(name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.f(p_k text) returns uuid language sql as $$ select v from fx where k = p_k $$;
create function pg_temp.as_user(p_k text) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from public.profiles where id = pg_temp.f('prof_' || p_k)), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.su() returns void language plpgsql as $$ begin execute 'reset role'; end $$;
create function pg_temp.expect(p_name text, p_state text, p_sql text, p_msg text default null) returns void language plpgsql as $$
declare v_state text; v_msg text;
begin
  execute p_sql;
  insert into tr(name, ok, detail) values (p_name, p_state is null, case when p_state is null then 'ok' else 'passou sem erro' end);
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
  insert into tr(name, ok, detail) values (p_name, coalesce(v_state = p_state and (p_msg is null or v_msg like '%' || p_msg || '%'), false), v_state || ' ' || v_msg);
end $$;
grant execute on function pg_temp.chk(text, boolean, text), pg_temp.f(text), pg_temp.expect(text, text, text, text) to authenticated;

do $$
declare k text; pid uuid; pro uuid; c uuid; c2 uuid; u1 uuid; u2 uuid; v uuid; sv uuid; a uuid; m date := date_trunc('month', private.fin_today())::date; pm date;
begin
  pm := (m - interval '1 month')::date;
  foreach k in array array['owner','gestor','fin','recep','pa','pb','other','pat','pat2'] loop
    insert into public.profiles (auth_user_id, full_name) values (gen_random_uuid(), case k when 'pa' then 'Profissional Alfa' when 'pb' then 'Profissional Beta' else 'Pessoa ' || k end) returning id into pid;
    insert into fx values ('prof_' || k, pid);
  end loop;
  insert into public.clinics (name, owner_profile_id) values ('Clínica A', pg_temp.f('prof_owner')) returning id into c;
  insert into public.clinics (name, owner_profile_id) values ('Clínica B', pg_temp.f('prof_other')) returning id into c2;
  insert into fx values ('c', c), ('c2', c2);
  foreach k in array array['owner','gestor','fin','recep','pa','pb'] loop
    insert into public.professionals (profile_id, clinic_id, clinic_role, type) values (pg_temp.f('prof_' || k), c, case when k = 'owner' then 'admin' end, case when k in ('gestor','fin','recep') then 'other' end) returning id into pro;
    insert into fx values ('pro_' || k, pro);
  end loop;
  insert into public.professionals (profile_id, clinic_id, clinic_role) values (pg_temp.f('prof_other'), c2, 'admin') returning id into pro; insert into fx values ('pro_other', pro);
  insert into public.clinic_staff_roles (clinic_id, professional_id, role) values (c, pg_temp.f('pro_gestor'), 'gestor'), (c, pg_temp.f('pro_fin'), 'financeiro'), (c, pg_temp.f('pro_recep'), 'recepcao');
  select id into u1 from public.clinic_units where clinic_id = c and is_primary;
  if u1 is null then insert into public.clinic_units (clinic_id, name, is_primary) values (c, 'Matriz', true) returning id into u1; end if;
  insert into public.clinic_units (clinic_id, name) values (c, 'Filial') returning id into u2;
  insert into fx values ('u1', u1), ('u2', u2);
  insert into public.patients (profile_id, clinic_id) values (pg_temp.f('prof_pat'), c) returning id into v; insert into fx values ('pat', v);
  insert into public.patients (profile_id, clinic_id) values (pg_temp.f('prof_pat2'), c) returning id into v; insert into fx values ('pat2', v);
  -- o paciente 'pat' é dos dois profissionais; 'pat2' só do B
  insert into public.professional_patient_links (professional_id, patient_id) values (pg_temp.f('pro_pa'), pg_temp.f('pat')), (pg_temp.f('pro_pb'), pg_temp.f('pat')), (pg_temp.f('pro_pb'), pg_temp.f('pat2'));
  insert into public.fin_services (clinic_id, name, category, default_price_cents, roles) values (c, 'Consulta', 'consulta', 50000, '{responsavel}') returning id into sv; insert into fx values ('sv', sv);

  -- consultas: uma de A e duas de B (uma do paciente em comum) no mês atual; uma de A no anterior
  foreach k in array array['a','b','b2','a_prev'] loop
    insert into public.appointments (clinic_id, unit_id, patient_id, professional_id, title, starts_at, ends_at, service_id, situation, price_cents, payment_status, payment_method)
    values (c, u1, pg_temp.f(case when k = 'b2' then 'pat2' else 'pat' end), pg_temp.f(case when k like 'a%' then 'pro_pa' else 'pro_pb' end), 'Consulta ' || k,
      ((case when k = 'a_prev' then pm else m end) + case k when 'a' then 0 when 'b' then 1 when 'b2' then 2 else 0 end + time '09:00') at time zone 'America/Sao_Paulo',
      ((case when k = 'a_prev' then pm else m end) + case k when 'a' then 0 when 'b' then 1 when 'b2' then 2 else 0 end + time '10:00') at time zone 'America/Sao_Paulo',
      sv, 'realizada', case k when 'a' then 11100 when 'b' then 22200 when 'b2' then 33300 else 5000 end, 'pendente', 'pix') returning id into a;
    insert into fx values ('ap_' || k, a);
  end loop;

  -- atendimentos e repasse (modelo financeiro existente)
  for k in select unnest(array['a','b','a_prev']) loop
    insert into public.fin_appointments (clinic_id, unit_id, patient_id, service_id, service_name, performed_on, status, base_value_cents, material_cost_cents, done_at)
    values (c, u1, pg_temp.f('pat'), sv, 'Consulta', case when k = 'a_prev' then pm else m end, 'done', case k when 'a' then 10000 when 'b' then 70000 else 4000 end, case k when 'a' then 1000 when 'b' then 7000 else 0 end, now()) returning id into a;
    insert into public.fin_appointment_participants (appointment_id, clinic_id, professional_id, role, position) values (a, c, pg_temp.f(case when k = 'b' then 'pro_pb' else 'pro_pa' end), 'responsavel', 1);
    insert into public.fin_share_lines (clinic_id, unit_id, professional_id, period, line_type, role, scope_type, scope_id, line_key, source_date, appointment_id, amount_cents)
    values (c, u1, pg_temp.f(case when k = 'b' then 'pro_pb' else 'pro_pa' end), to_char(case when k = 'a_prev' then pm else m end, 'YYYY-MM'), 'pct', 'responsavel', 'appointment', a, 'k:' || k,
      case when k = 'a_prev' then pm else m end, a, case k when 'a' then 4000 when 'b' then 28000 else 1600 end);
  end loop;

  -- ocupação de A: atende das 9h às 11h no dia da semana do dia 1; consulta de 1h no dia 1 e bloqueio de 30 min nesse dia
  insert into public.ag_availability (clinic_id, professional_id, weekday, start_time, end_time) values (c, pg_temp.f('pro_pa'), extract(isodow from m)::int, '09:00', '11:00');
  insert into public.ag_blocks (clinic_id, professional_id, kind, starts_at, ends_at) values (c, pg_temp.f('pro_pa'), 'outro', (m + time '10:30') at time zone 'America/Sao_Paulo', (m + time '11:00') at time zone 'America/Sao_Paulo');

  -- mensagem de cobrança da consulta de B (com valor) e um lembrete sem valor, no paciente em comum
  insert into public.communication_log (clinic_id, patient_id, channel, source, msg_kind, ref_id, subject, body, status, administrative) values
    (c, pg_temp.f('pat'), 'app', 'auto', 'cobranca', pg_temp.f('ap_b'), 'Pagamento', 'Valor: R$ 222,00', 'sent', true),
    (c, pg_temp.f('pat'), 'app', 'auto', 'lembrete', pg_temp.f('ap_b'), 'Lembrete', 'Sua consulta é amanhã', 'sent', true),
    (c, pg_temp.f('pat'), 'app', 'auto', 'cobranca', pg_temp.f('ap_a'), 'Pagamento', 'Valor: R$ 111,00', 'sent', true);
end $$;

-- ───────── 1) Valor da consulta: direto na tabela
select pg_temp.as_user('pa');
select pg_temp.expect('A não lê price_cents direto na tabela', '42501', format('select price_cents from public.appointments where id = %L', pg_temp.f('ap_b')));
select pg_temp.expect('A não lê payment_status direto', '42501', 'select payment_status from public.appointments');
select pg_temp.expect('A não usa o valor como filtro', '42501', 'select id from public.appointments where price_cents > 20000');
select pg_temp.expect('select * falha (o painel lista as colunas)', '42501', 'select * from public.appointments');
select pg_temp.chk('A segue vendo a consulta do paciente em comum (ficha)', (select count(*) from public.appointments where id = pg_temp.f('ap_b')) = 1);
select pg_temp.chk('A não vê a consulta de paciente só do B', (select count(*) from public.appointments where id = pg_temp.f('ap_b2')) = 0);
create temp table mm as select null::text as who, null::jsonb as j limit 0; grant all on mm to authenticated;
insert into mm select 'pa', public.ag_appointment_money(pg_temp.f('c'), now() - interval '90 days', now() + interval '90 days');
select pg_temp.chk('A: função de valor traz só as próprias', (select jsonb_array_length(j) = 2 and j::text not like '%22200%' and j::text like '%11100%' from mm where who = 'pa'), (select j::text from mm where who = 'pa'));
select pg_temp.expect('A não altera o valor da consulta do B', '42501', format('update public.appointments set price_cents = 1 where id = %L', pg_temp.f('ap_b')), 'MONEY_LOCKED');
select pg_temp.expect('A não apaga o valor da consulta do B', '42501', format('update public.appointments set price_cents = null where id = %L', pg_temp.f('ap_b')), 'MONEY_LOCKED');
select pg_temp.expect('A não passa para si a consulta do B para ler o valor', '42501', format('update public.appointments set professional_id = %L where id = %L', pg_temp.f('pro_pa'), pg_temp.f('ap_b')), 'MONEY_LOCKED');
select pg_temp.expect('A ainda remarca a consulta do paciente em comum', null, format('update public.appointments set notes = %L where id = %L', 'ok', pg_temp.f('ap_b')));
select pg_temp.expect('A altera o valor da própria', null, format('update public.appointments set price_cents = 11100 where id = %L', pg_temp.f('ap_a')));
select pg_temp.expect('A cria consulta com valor (insert)', null, format('insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, price_cents) values (%L, %L, %L, %L, now() + interval %L, 100) returning id, title', pg_temp.f('c'), pg_temp.f('pat'), pg_temp.f('pro_pa'), 'nova', '40 days'));
-- mensagens
select pg_temp.chk('A não lê o texto da cobrança do B direto', (select count(*) from public.communication_log where body like '%222,00%') = 0);
select pg_temp.chk('A lê a própria cobrança e o lembrete sem valor', (select count(*) from public.communication_log where body like '%111,00%' or body like 'Sua consulta%') = 2);
select pg_temp.chk('A: histórico da consulta do B sem o valor', public.ag_msg_history(pg_temp.f('ap_b'))::text not like '%222,00%' and public.ag_msg_history(pg_temp.f('ap_b'))::text like '%outro profissional%' and public.ag_msg_history(pg_temp.f('ap_b'))::text like '%amanhã%');
select pg_temp.chk('A: caixa do paciente sem o valor do B, com o seu', public.comm_timeline(pg_temp.f('pat'))::text not like '%222,00%' and public.comm_timeline(pg_temp.f('pat'))::text like '%111,00%');
select pg_temp.su();
select pg_temp.chk('followup_detail usa o filtro do texto', pg_get_functiondef('public.followup_detail(uuid)'::regprocedure) like '%private.ag_msg_body(l.ref_id, l.body)%');

-- ───────── 2) Financeiro do outro, chamando o banco direto
select pg_temp.as_user('pa');
do $$
declare t text; n bigint; bad text := '';
begin
  foreach t in array array['fin_share_lines','fin_share_rules','fin_appointments','fin_appointment_participants','fin_closing_pros','fin_closings','fin_receivables','fin_payments','fin_sales','fin_professional_finance'] loop
    begin
      if t in ('fin_share_lines','fin_appointment_participants','fin_closing_pros') then
        execute format('select count(*) from public.%I where professional_id = %L', t, pg_temp.f('pro_pb')) into n;
      else execute format('select count(*) from public.%I', t) into n; end if;
      if n > 0 then bad := bad || t || ' '; end if;
    exception when insufficient_privilege then null;
    end;
  end loop;
  perform pg_temp.chk('A não lê nenhuma linha financeira do B nas tabelas', bad = '', bad);
end $$;
select pg_temp.expect('A não lista lançamentos do B', '42501', format('select public.fin_share_lines_list(%L, %L)', pg_temp.f('c'), pg_temp.f('pro_pb')));
select pg_temp.expect('A não abre o painel da clínica', '42501', format('select public.fin_dashboard_summary(%L)', pg_temp.f('c')));
select pg_temp.expect('função interna do resumo não é chamável', '42501', format('select * from private.fin_month_pros(%L, current_date, current_date, %L, array[]::uuid[], true, null)', pg_temp.f('c'), '2026-12'));
create temp table ms (who text, j jsonb); grant all on ms to authenticated;
insert into ms select 'pa', public.fin_month_summary(pg_temp.f('c'));
select pg_temp.chk('A: resumo é só o próprio, sem total da clínica', (select j->>'scope' = 'own' and j->'clinic' = 'null'::jsonb and jsonb_array_length(j->'professionals') = 1 and (j->'professionals'->0->>'id')::uuid = pg_temp.f('pro_pa') from ms where who = 'pa'), (select j::text from ms where who = 'pa'));
select pg_temp.chk('A: nada do B no resumo (70000/28000/Beta)', (select j::text not like '%70000%' and j::text not like '%28000%' and j::text not like '%Beta%' from ms where who = 'pa'));
select pg_temp.chk('A: receita, material, repasse e consultas do mês e do anterior',
  (select (j->'professionals'->0->'current'->>'revenue_cents') = '10000' and (j->'professionals'->0->'current'->>'material_cents') = '1000' and (j->'professionals'->0->'current'->>'repasse_cents') = '4000'
      and (j->'professionals'->0->'current'->>'consultas') = '1' and (j->'professionals'->0->'previous'->>'revenue_cents') = '4000' and (j->'professionals'->0->'previous'->>'repasse_cents') = '1600' from ms where who = 'pa'));
-- dia 1: 2h de agenda − 30 min de bloqueio; nas outras semanas do mês, 2h por dia igual
select pg_temp.su();
select pg_temp.chk('A: ocupação (bloqueio desconta; 60 min marcados)',
  (select (j->'professionals'->0->'current'->>'booked_min')::int = 60
      and (j->'professionals'->0->'current'->>'available_min')::int = 120 * (select count(*) from generate_series(date_trunc('month', private.fin_today())::timestamp, date_trunc('month', private.fin_today()) + interval '1 month - 1 day', interval '7 days')) - 30
     from ms where who = 'pa'), (select j->'professionals'->0->'current'->>'available_min' from ms where who = 'pa'));

-- ───────── 3) Quem vê tudo, recepção e outra clínica
select pg_temp.as_user('owner'); insert into ms select 'owner', public.fin_month_summary(pg_temp.f('c'));
select pg_temp.chk('dono: clínica e os dois profissionais', (select j->>'scope' = 'clinic' and j::text like '%Alfa%' and j::text like '%Beta%' and (j->'clinic'->'current'->>'repasse_cents') = '32000' and (j->'clinic'->'current'->>'material_cents') = '8000' and (j->'clinic'->'current'->>'consultas') = '3' and (j->'clinic'->'previous'->>'consultas') = '1' from ms where who = 'owner'), (select j->>'clinic' from ms where who = 'owner'));
select pg_temp.chk('resumo sem nome de paciente', (select j::text not like '%Pessoa pat%' from ms where who = 'owner'));
select pg_temp.chk('dono lê o valor de todas', jsonb_array_length(public.ag_appointment_money(pg_temp.f('c'), now() - interval '90 days', now() + interval '90 days')) = 5);
select pg_temp.as_user('fin'); insert into ms select 'fin', public.fin_month_summary(pg_temp.f('c'));
select pg_temp.chk('financeiro vê o resumo da clínica', (select j->>'scope' = 'clinic' from ms where who = 'fin'));
select pg_temp.chk('financeiro lê os valores', public.ag_appointment_money(pg_temp.f('c'), now() - interval '90 days', now() + interval '90 days')::text like '%22200%');
select pg_temp.as_user('recep');
select pg_temp.chk('recepção segue vendo o valor na agenda (como hoje)', public.ag_agenda_list(pg_temp.f('c'), now() - interval '90 days', now() + interval '90 days')::text like '%22200%' and public.ag_appointment_money(pg_temp.f('c'), now() - interval '90 days', now() + interval '90 days')::text like '%22200%');
select pg_temp.expect('recepção não vê o painel', '42501', format('select public.fin_dashboard_summary(%L)', pg_temp.f('c')));
select pg_temp.expect('recepção não abre o resumo financeiro', '42501', format('select public.fin_month_summary(%L)', pg_temp.f('c')));
select pg_temp.as_user('other');
select pg_temp.expect('outra clínica: sem resumo', '42501', format('select public.fin_month_summary(%L)', pg_temp.f('c')));
select pg_temp.expect('outra clínica: sem valores', '42501', format('select public.ag_appointment_money(%L, now(), now())', pg_temp.f('c')));
select pg_temp.expect('outra clínica: sem salas', '42501', format('select public.ag_list_rooms(%L)', pg_temp.f('c')));
select pg_temp.chk('outra clínica: sem consultas', (select count(*) from public.appointments where clinic_id = pg_temp.f('c')) = 0);

-- ───────── 4) Salas
select pg_temp.as_user('recep');
select pg_temp.expect('recepção não cadastra sala', '42501', format('select public.ag_save_room(%L, null, %L, %L)', pg_temp.f('c'), pg_temp.f('u1'), 'Sala 1'));
select pg_temp.as_user('pa');
select pg_temp.expect('profissional não cadastra sala', '42501', format('select public.ag_save_room(%L, null, %L, %L)', pg_temp.f('c'), pg_temp.f('u1'), 'Sala 1'));
select pg_temp.expect('tabela de salas fechada', '42501', 'select * from public.clinic_rooms');
select pg_temp.as_user('owner');
insert into fx select 'r1', public.ag_save_room(pg_temp.f('c'), null, pg_temp.f('u1'), '  Sala 1 ');
insert into fx select 'r2', public.ag_save_room(pg_temp.f('c'), null, pg_temp.f('u2'), 'Sala 1');
select pg_temp.expect('nome repetido no mesmo local', '23505', format('select public.ag_save_room(%L, null, %L, %L)', pg_temp.f('c'), pg_temp.f('u1'), 'sala 1'), 'ROOM_DUPLICATE');
select pg_temp.expect('nome em branco', '22023', format('select public.ag_save_room(%L, null, %L, %L)', pg_temp.f('c'), pg_temp.f('u1'), ' '), 'ROOM_NAME');
select pg_temp.expect('renomear', null, format('select public.ag_save_room(%L, %L, %L, %L)', pg_temp.f('c'), pg_temp.f('r1'), pg_temp.f('u1'), 'Consultório azul'));
select pg_temp.as_user('other');
select pg_temp.expect('outra clínica não renomeia a sala', 'P0002', format('select public.ag_save_room(%L, %L, null, %L)', pg_temp.f('c2'), pg_temp.f('r1'), 'x'), 'ROOM_NOT_FOUND');
select pg_temp.expect('outra clínica não usa a sala', '22023', format('insert into public.appointments (clinic_id, professional_id, title, starts_at, room_id) values (%L, %L, %L, now(), %L) returning id', pg_temp.f('c2'), pg_temp.f('pro_other'), 'x', pg_temp.f('r1')), 'INVALID_ROOM');
select pg_temp.as_user('recep');
select pg_temp.chk('recepção lista as salas', jsonb_array_length(public.ag_list_rooms(pg_temp.f('c'))) = 2);
select pg_temp.expect('recepção marca a sala no compromisso', null, format('update public.appointments set room_id = %L where id = %L', pg_temp.f('r1'), pg_temp.f('ap_b')));
select pg_temp.expect('sala de outro local é recusada', '22023', format('update public.appointments set room_id = %L where id = %L', pg_temp.f('r2'), pg_temp.f('ap_b')), 'INVALID_ROOM');
select pg_temp.chk('conflito: mesmo horário na sala', jsonb_array_length(public.ag_room_busy(pg_temp.f('c'), pg_temp.f('r1'), array[(select starts_at + interval '30 minutes' from public.appointments where id = pg_temp.f('ap_b'))], array[null::timestamptz])) = 1);
select pg_temp.chk('conflito: sem nome de paciente, com o profissional', (select x::text like '%Beta%' and x::text not like '%pat%' from public.ag_room_busy(pg_temp.f('c'), pg_temp.f('r1'), array[(select starts_at from public.appointments where id = pg_temp.f('ap_b'))], array[null::timestamptz]) x));
select pg_temp.chk('encostado não é conflito', jsonb_array_length(public.ag_room_busy(pg_temp.f('c'), pg_temp.f('r1'), array[(select ends_at from public.appointments where id = pg_temp.f('ap_b'))], array[null::timestamptz])) = 0);
select pg_temp.chk('a própria consulta não conta', jsonb_array_length(public.ag_room_busy(pg_temp.f('c'), pg_temp.f('r1'), array[(select starts_at from public.appointments where id = pg_temp.f('ap_b'))], array[null::timestamptz], pg_temp.f('ap_b'))) = 0);
select pg_temp.su();
update public.appointments set situation = 'cancelada_paciente' where id = pg_temp.f('ap_b');
select pg_temp.as_user('recep');
select pg_temp.chk('cancelada libera a sala', jsonb_array_length(public.ag_room_busy(pg_temp.f('c'), pg_temp.f('r1'), array[(select starts_at from public.appointments where id = pg_temp.f('ap_b'))], array[null::timestamptz])) = 0);
select pg_temp.expect('mudar o local solta a sala', null, format('update public.appointments set unit_id = %L where id = %L', pg_temp.f('u2'), pg_temp.f('ap_b')));
select pg_temp.chk('sala saiu', (select room_id is null from public.appointments where id = pg_temp.f('ap_b')));
select pg_temp.as_user('owner');
select pg_temp.expect('desativar a sala', null, format('select public.ag_save_room(%L, %L, null, %L, false)', pg_temp.f('c'), pg_temp.f('r2'), 'Sala 1'));
select pg_temp.expect('sala desativada não entra em compromisso', '22023', format('update public.appointments set room_id = %L where id = %L', pg_temp.f('r2'), pg_temp.f('ap_b')), 'INVALID_ROOM');
select pg_temp.su();
select pg_temp.chk('funções novas: definer com search_path vazio', not exists (select 1 from pg_proc p where p.proname in ('ag_list_rooms','ag_save_room','ag_room_busy','ag_appointment_money','fin_month_summary','fin_month_pros','ag_money_visible','ag_msg_body','tg_appointments_room') and (not p.prosecdef or coalesce(array_to_string(p.proconfig, ','), '') not like '%search_path=""%')));
select pg_temp.chk('anon sem execução', not has_function_privilege('anon', 'public.fin_month_summary(uuid, text)', 'execute') and not has_function_privilege('anon', 'public.ag_appointment_money(uuid, timestamptz, timestamptz)', 'execute') and not has_function_privilege('anon', 'public.ag_save_room(uuid, uuid, uuid, text, boolean)', 'execute'));
select pg_temp.chk('registro no log', (select count(*) from public.schema_migration_log where version in ('20261224240000', '20261224241000')) = 2);

-- ───────── 5) Desempenho: 12 profissionais, 12 mil consultas
insert into public.profiles (auth_user_id, full_name) select gen_random_uuid(), 'Carga ' || i from generate_series(1, 10) i;
insert into public.professionals (profile_id, clinic_id) select id, pg_temp.f('c') from public.profiles where full_name like 'Carga %';
insert into public.ag_availability (clinic_id, professional_id, weekday, start_time, end_time) select pg_temp.f('c'), pr.id, w, '08:00', '18:00' from public.professionals pr, generate_series(1, 5) w where pr.clinic_id = pg_temp.f('c');
insert into public.appointments (clinic_id, professional_id, title, starts_at, ends_at, situation, price_cents)
  select pg_temp.f('c'), p.id, 'c', date_trunc('month', now()) - interval '1 month' + (i % 58) * interval '1 day' + interval '8 hours' + (i % 10) * interval '1 hour', date_trunc('month', now()) - interval '1 month' + (i % 58) * interval '1 day' + interval '9 hours' + (i % 10) * interval '1 hour', 'realizada', 1000
    from (select id, row_number() over () as rn from public.professionals where clinic_id = pg_temp.f('c')) p join generate_series(1, 12000) i on i % 16 = p.rn % 16;
analyze;
select pg_temp.as_user('owner');
create temp table tm (k text, ms numeric); grant all on tm to authenticated;
do $$ declare t0 timestamptz; begin
  t0 := clock_timestamp(); perform public.fin_month_summary(pg_temp.f('c')); insert into tm values ('resumo', extract(epoch from clock_timestamp() - t0) * 1000);
  t0 := clock_timestamp(); perform public.ag_appointment_money(pg_temp.f('c'), date_trunc('month', now()), date_trunc('month', now()) + interval '42 days'); insert into tm values ('valores', extract(epoch from clock_timestamp() - t0) * 1000);
end $$;
select pg_temp.su();
select pg_temp.chk('resumo e valores abaixo de 1 s', (select max(ms) < 1000 from tm));
select 'TEMPO|' || k || '|' || round(ms) || ' ms' from tm;
select 'FALHA|' || n || '|' || name || '|' || coalesce(left(detail, 400), '') from tr where not ok order by n;
select 'FIM|' || count(*) || '|' || count(*) filter (where not ok) from tr;
rollback;
