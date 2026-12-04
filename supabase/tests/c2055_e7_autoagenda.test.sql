-- Prova SQL da Entrega 7 do cartão 2055 (agenda com autoagendamento pelo paciente). Roda em begin..rollback; a última consulta devolve "<n>|<falhas>".
-- Uso: scripts/c2055-e7-sql-proof.sh  (a concorrência real, com várias sessões, está em c2055_e7_concurrency.sh)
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

-- ═════════ A. Padrão desligado, quem configura
select pg_temp.as_user('owner');
select pg_temp.chk('A1 Clínica nasce com o autoagendamento DESLIGADO', (public.ag_get_settings(pg_temp.f('c')) ->> 'self_booking_enabled')::boolean = false and (public.ag_get_settings(pg_temp.f('c')) ->> 'confirm_mode') = 'recepcao');
select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.chk('A2 Desligado: o app não oferece serviço', (public.my_agenda_options() ->> 'enabled')::boolean = false and jsonb_array_length(public.my_agenda_options() -> 'services') = 0);
select pg_temp.expect('A3 Desligado não reserva', '42501', format($q$select public.my_agenda_book(%L, null, now() + interval '5 days')$q$, pg_temp.f('s1')), 'SELF_BOOKING_OFF');
select pg_temp.su();
select pg_temp.as_user('fin');
select pg_temp.expect('A4 Financeiro não configura a agenda', '42501', format($q$select pg_temp.settings(true, 'recepcao', 12, 60, 24, false, 24, 30)$q$));
select pg_temp.expect('A5 Financeiro não lê a agenda da equipe', '42501', format($q$select public.ag_agenda_list(%L, now() - interval '1 day', now() + interval '60 days')$q$, pg_temp.f('c')));
select pg_temp.expect('A5b Financeiro não vê os pedidos', '42501', format($q$select public.ag_requests_list(%L)$q$, pg_temp.f('c')));
select pg_temp.chk('A5c Financeiro não é gestor da agenda', (public.ag_my_access(pg_temp.f('c')) ->> 'can_manage')::boolean = false and (public.ag_my_access(pg_temp.f('c')) ->> 'can_config_own')::boolean = false);
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.expect('A6 Profissional comum não liga o autoagendamento', '42501', format($q$select pg_temp.settings(true, 'recepcao', 12, 60, 24, false, 24, 30)$q$));
select pg_temp.expect('A6b Profissional comum não define serviços', '42501', format($q$select public.ag_save_service(%L, 30, true, array[%L]::uuid[])$q$, pg_temp.f('s1'), pg_temp.f('pro_medico')));
select pg_temp.su();
select pg_temp.as_user('other');
select pg_temp.expect('A7 Admin de OUTRA clínica não configura', '42501', format($q$select pg_temp.settings(true, 'recepcao', 12, 60, 24, false, 24, 30)$q$));
select pg_temp.su();
select pg_temp.as_user('recep');
select pg_temp.expect('A8 Recepção configura regras', null, format($q$select pg_temp.settings(false, 'recepcao', 12, 60, 24, true, 24, 30)$q$));
select pg_temp.expect('A9 Regra inválida (passo 3 min)', '22023', format($q$select pg_temp.settings(false, 'recepcao', 12, 60, 24, true, 24, 3)$q$), 'INVALID_SETTINGS');
select pg_temp.expect('A10 Recepção define serviço com duração e quem atende', null, format($q$select public.ag_save_service(%L, 30, true, array[%L, %L]::uuid[])$q$, pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.f('pro_nutri')));
select pg_temp.expect('A11 Recepção não é profissional que atende', '22023', format($q$select public.ag_save_service(%L, 30, true, array[%L]::uuid[])$q$, pg_temp.f('s2'), pg_temp.f('pro_recep')), 'INVALID_PROFESSIONAL');
select pg_temp.expect('A12 Profissional de outra clínica não atende o serviço', '22023', format($q$select public.ag_save_service(%L, 30, true, array[%L]::uuid[])$q$, pg_temp.f('s2'), pg_temp.f('pro_other')), 'INVALID_PROFESSIONAL');
select pg_temp.expect('A13 Online sem nenhum profissional é recusado', '22023', format($q$select public.ag_save_service(%L, 30, true, '{}'::uuid[])$q$, pg_temp.f('s2')), 'PROFESSIONAL_REQUIRED');
select pg_temp.expect('A14 Duração inválida', '22023', format($q$select public.ag_save_service(%L, 2, false, '{}'::uuid[])$q$, pg_temp.f('s2')), 'INVALID_DURATION');
select pg_temp.expect('A15 Avaliação de 60 min', null, format($q$select public.ag_save_service(%L, 60, true, array[%L, %L]::uuid[])$q$, pg_temp.f('s2'), pg_temp.f('pro_medico'), pg_temp.f('pro_nutri')));
select pg_temp.expect('A15b Serviço só da equipe (não reservável online)', null, format($q$select public.ag_save_service(%L, 30, false, array[%L]::uuid[])$q$, pg_temp.f('s3'), pg_temp.f('pro_medico')));
select pg_temp.chk('A16 Recepção vê os serviços com duração e profissionais', (select (x ->> 'duration_min')::int = 30 and jsonb_array_length(x -> 'professional_ids') = 2 from jsonb_array_elements(public.ag_list_services(pg_temp.f('c'))) x where x ->> 'name' = 'Consulta'));
select pg_temp.chk('A16c Só profissionais clínicos (owner, médico, nutri, gestor)', (select count(*) from jsonb_array_elements(public.ag_list_professionals(pg_temp.f('c')))) = 4);
-- disponibilidade da Recepção para a nutri e do próprio médico
select pg_temp.expect('A17 Recepção define as faixas da nutri (todos os dias, 08-18)', null,
  format($q$select public.ag_save_bands(%L, (select jsonb_agg(jsonb_build_object('weekday', d, 'start_time', '08:00', 'end_time', '18:00')) from generate_series(1,7) d))$q$, pg_temp.f('pro_nutri')));
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.expect('A18 O profissional configura a PRÓPRIA disponibilidade (seg e ter, manhã e tarde com intervalo)', null,
  format($q$select public.ag_save_bands(%L, '[{"weekday":1,"start_time":"09:00","end_time":"12:00"},{"weekday":1,"start_time":"14:00","end_time":"17:00"},{"weekday":2,"start_time":"09:00","end_time":"12:00"},{"weekday":2,"start_time":"14:00","end_time":"17:00"}]'::jsonb)$q$, pg_temp.f('pro_medico')));
select pg_temp.expect('A19 Não configura a de outro profissional', '42501', format($q$select public.ag_save_bands(%L, '[]'::jsonb)$q$, pg_temp.f('pro_nutri')));
select pg_temp.expect('A20 Faixas que se sobrepõem no mesmo dia são recusadas', '22023', format($q$select public.ag_save_bands(%L, '[{"weekday":3,"start_time":"09:00","end_time":"12:00"},{"weekday":3,"start_time":"11:00","end_time":"13:00"}]'::jsonb)$q$, pg_temp.f('pro_medico')), 'BANDS_OVERLAP');
select pg_temp.expect('A21 Fim antes do início é recusado', '22023', format($q$select public.ag_save_bands(%L, '[{"weekday":3,"start_time":"12:00","end_time":"09:00"}]'::jsonb)$q$, pg_temp.f('pro_medico')), 'INVALID_BANDS');
select pg_temp.expect('A22 Unidade de outra clínica é recusada', '22023', format($q$select public.ag_save_bands(%L, '[{"weekday":3,"start_time":"09:00","end_time":"12:00","unit_id":"00000000-0000-0000-0000-000000000001"}]'::jsonb)$q$, pg_temp.f('pro_medico')), 'INVALID_UNIT');
select pg_temp.chk('A23 As faixas anteriores seguem (a recusa não apaga)', (select count(*) = 4 from jsonb_array_elements(public.ag_get_availability(pg_temp.f('pro_medico')) -> 'bands')));
select pg_temp.su();
select pg_temp.as_user('other');
select pg_temp.expect('A24 Admin de outra clínica não lê a disponibilidade', '42501', format($q$select public.ag_get_availability(%L)$q$, pg_temp.f('pro_medico')));
select pg_temp.su();

-- liga o autoagendamento (confirma pela Recepção, antecedência 12 h, janela 60 dias, cancelar até 24 h, lembrete 24 h, passo 30)
select pg_temp.as_user('owner');
select pg_temp.settings(true, 'recepcao', 12, 60, 24, true, 24, 30);
select pg_temp.su();
select pg_temp.chk('A25 Ligada e guardada', (select self_booking_enabled and reminder_enabled and reminder_hours = 24 from public.ag_settings where clinic_id = pg_temp.f('c')));

-- ═════════ B. Horários livres calculados no servidor
select pg_temp.as_user('pac');
select pg_temp.chk('B1 O app oferece Consulta e Avaliação (não o serviço só da equipe), com duração e profissionais',
  (select count(*) = 2 and bool_and(jsonb_array_length(x -> 'professionals') = 2) from jsonb_array_elements(public.my_agenda_options() -> 'services') x) and (public.my_agenda_options() -> 'services' @> '[{"duration_min":60}]'::jsonb));
select pg_temp.chk('B2 Segunda do médico: manhã e tarde, sem o intervalo do almoço (12-14)',
  pg_temp.times(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.dd(1)) = '09:00,09:30,10:00,10:30,11:00,11:30,14:00,14:30,15:00,15:30,16:00,16:30', pg_temp.times(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.dd(1)));
select pg_temp.chk('B3 Avaliação de 60 min só cabe inteira na faixa (último às 11:00 e 16:00)', pg_temp.times(pg_temp.f('s2'), pg_temp.f('pro_medico'), pg_temp.dd(1)) = '09:00,09:30,10:00,10:30,11:00,14:00,14:30,15:00,15:30,16:00', pg_temp.times(pg_temp.f('s2'), pg_temp.f('pro_medico'), pg_temp.dd(1)));
select pg_temp.chk('B4 Dia sem faixa (quarta do médico) não tem horário', pg_temp.times(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.dd(3)) = '');
select pg_temp.chk('B5 Serviço não reservável online não tem horário', pg_temp.times(pg_temp.f('s3'), null, pg_temp.dd(1)) = '');
select pg_temp.chk('B6 Horários vêm em America/Sao_Paulo (primeiro da segunda às 09:00 BRT)', (select (x ->> 'starts_at')::timestamptz = pg_temp.at(1, '09:00') from jsonb_array_elements(public.my_agenda_slots(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.dd(1), pg_temp.dd(1))) x limit 1));
select pg_temp.chk('B7 "Qualquer um": cada horário aparece uma vez (médico e nutri livres às 10:00)', (select count(*) = 1 from jsonb_array_elements(public.my_agenda_slots(pg_temp.f('s1'), null, pg_temp.dd(1), pg_temp.dd(1))) x where pg_temp.hhmm((x ->> 'starts_at')::timestamptz) = '10:00'));
select pg_temp.chk('B8 "Qualquer um" soma os dois profissionais (nutri atende às 08:00, o médico não)', pg_temp.times(pg_temp.f('s1'), null, pg_temp.dd(1)) like '08:00,08:30,09:00%');
select pg_temp.expect('B9 Janela de consulta de mais de 31 dias é recusada', '22023', format($q$select public.my_agenda_slots(%L, null, current_date, current_date + 40)$q$, pg_temp.f('s1')), 'INVALID_RANGE');
select pg_temp.su();

-- bloqueios
select pg_temp.as_user('medico');
select pg_temp.chk('B10 Médico bloqueia o próprio intervalo (segunda 14:00-15:00)', (public.ag_add_block(pg_temp.f('c'), pg_temp.f('pro_medico'), pg_temp.at(1, '14:00'), pg_temp.at(1, '15:00'), 'intervalo') ->> 'id') is not null);
select pg_temp.expect('B11 Não bloqueia a agenda de outro profissional', '42501', format($q$select public.ag_add_block(%L, %L, now() + interval '2 days', now() + interval '3 days', 'folga')$q$, pg_temp.f('c'), pg_temp.f('pro_nutri')));
select pg_temp.expect('B12 Não bloqueia a clínica toda (feriado é da equipe da agenda)', '42501', format($q$select public.ag_add_block(%L, null, now() + interval '2 days', now() + interval '3 days', 'feriado')$q$, pg_temp.f('c')));
select pg_temp.expect('B13 Bloqueio com fim antes do início é recusado', '22023', format($q$select public.ag_add_block(%L, %L, now() + interval '3 days', now() + interval '2 days', 'folga')$q$, pg_temp.f('c'), pg_temp.f('pro_medico')), 'INVALID_BLOCK');
select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.chk('B14 Horário bloqueado não aparece (14:00 e 14:30 somem, 15:00 volta)', pg_temp.times(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.dd(1)) = '09:00,09:30,10:00,10:30,11:00,11:30,15:00,15:30,16:00,16:30', pg_temp.times(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.dd(1)));
select pg_temp.su();
select pg_temp.as_user('recep');
select pg_temp.chk('B15 Recepção marca férias do médico na terça inteira e feriado da clínica na sexta', (public.ag_add_block(pg_temp.f('c'), pg_temp.f('pro_medico'), pg_temp.at(2, '00:00'), pg_temp.at(2, '23:59'), 'ferias', 'Férias') ->> 'id') is not null
  and (public.ag_add_block(pg_temp.f('c'), null, pg_temp.at(5, '00:00'), pg_temp.at(5, '23:59'), 'feriado', 'Feriado') ->> 'id') is not null);
select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.chk('B16 Dia de férias do médico: sem horário', pg_temp.times(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.dd(2)) = '');
select pg_temp.chk('B17 Feriado da clínica tira os horários de todos (nutri também)', pg_temp.times(pg_temp.f('s1'), null, pg_temp.dd(5)) = '');
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.chk('B18 A disponibilidade mostra bloqueios próprios e o feriado da clínica', (select count(*) = 3 from jsonb_array_elements(public.ag_get_availability(pg_temp.f('pro_medico')) -> 'blocks')));
select pg_temp.su();
select pg_temp.as_user('recep');
select pg_temp.chk('B19 Bloqueio informa quantas consultas já marcadas caem dentro (nenhuma é cancelada)', (public.ag_add_block(pg_temp.f('c'), pg_temp.f('pro_medico'), pg_temp.at(6, '00:00'), pg_temp.at(6, '23:00'), 'folga') ->> 'conflicts')::int = 0);
select pg_temp.su();

-- antecedência mínima e janela máxima (nutri atende todos os dias 08-18)
select pg_temp.as_user('owner'); select pg_temp.settings(true, 'recepcao', 48, 5, 24, true, 24, 30); select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.chk('B20 Antecedência mínima: nada antes de agora + 48 h', (select count(*) > 0 and min((x ->> 'starts_at')::timestamptz) >= now() + interval '48 hours'
   from jsonb_array_elements(public.my_agenda_slots(pg_temp.f('s1'), pg_temp.f('pro_nutri'), private.brt_date(now()), private.brt_date(now()) + 8)) x));
select pg_temp.chk('B21 Janela máxima: nada depois de hoje + 5 dias', (select count(*) > 0 and max(private.brt_date((x ->> 'starts_at')::timestamptz)) <= private.brt_date(now()) + 5
   from jsonb_array_elements(public.my_agenda_slots(pg_temp.f('s1'), pg_temp.f('pro_nutri'), private.brt_date(now()), private.brt_date(now()) + 8)) x));
select pg_temp.expect('B22 Reservar antes da antecedência é recusado', '22023', format($q$select public.my_agenda_book(%L, %L, now() + interval '30 hours')$q$, pg_temp.f('s1'), pg_temp.f('pro_nutri')), 'SLOT_UNAVAILABLE');
select pg_temp.su();
select pg_temp.as_user('owner'); select pg_temp.settings(true, 'recepcao', 12, 60, 24, true, 24, 30); select pg_temp.su();

-- ═════════ C. Reserva
select pg_temp.as_user('owner'); select public.set_pre_consulta_settings(pg_temp.f('c'), true); select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.chk('C1 Mariana reserva segunda 10:00 com o médico: fica "a confirmar" (regra da clínica)',
  (public.my_agenda_book(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.at(1, '10:00')) ->> 'status') = 'pendente');
select pg_temp.su();
select pg_temp.chk('C2 A consulta entrou na agenda existente: origem paciente, serviço, unidade, fuso, 30 min, paciente e profissional certos',
  (select a.origin = 'paciente' and a.type = 'consulta' and a.status = 'pendente' and a.patient_id = pg_temp.f('pat') and a.professional_id = pg_temp.f('pro_medico') and a.service_id = pg_temp.f('s1')
      and a.unit_id = pg_temp.f('u1') and a.timezone = 'America/Sao_Paulo' and a.ends_at = a.starts_at + interval '30 minutes' and a.title = 'Consulta' and a.canceled_at is null
     from public.appointments a where a.patient_id = pg_temp.f('pat') and a.starts_at = pg_temp.at(1, '10:00')));
select pg_temp.chk('C3 O gatilho da pré-consulta (A1) segue: a consulta reservada gerou o pedido', (select count(*) = 1 and bool_and(status = 'enviada' and source = 'auto') from public.pre_consultas where patient_id = pg_temp.f('pat')));
select pg_temp.chk('C4 Lembrete agendado para 24 h antes', (select count(*) = 1 and bool_and(status = 'scheduled' and due_at = pg_temp.at(1, '10:00') - interval '24 hours') from public.ag_reminders where patient_id = pg_temp.f('pat')));
select pg_temp.as_user('pac2');
select pg_temp.expect('C5 Segunda paciente no MESMO horário: só uma confirma', '22023', format($q$select public.my_agenda_book(%L, %L, %L)$q$, pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.at(1, '10:00')), 'SLOT_UNAVAILABLE');
select pg_temp.expect('C6 Horário que sobrepõe (Avaliação 09:30 até 10:30) também é recusado', '22023', format($q$select public.my_agenda_book(%L, %L, %L)$q$, pg_temp.f('s2'), pg_temp.f('pro_medico'), pg_temp.at(1, '09:30')), 'SLOT_UNAVAILABLE');
select pg_temp.chk('C7 Horário reservado some da lista; vizinho livre segue', pg_temp.times(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.dd(1)) = '09:00,09:30,10:30,11:00,11:30,15:00,15:30,16:00,16:30', pg_temp.times(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.dd(1)));
select pg_temp.chk('C8 Avaliação de 60 min: 09:00 cabe (acaba 10:00), 09:30 e 10:00 não', pg_temp.times(pg_temp.f('s2'), pg_temp.f('pro_medico'), pg_temp.dd(1)) = '09:00,10:30,11:00,15:00,15:30,16:00', pg_temp.times(pg_temp.f('s2'), pg_temp.f('pro_medico'), pg_temp.dd(1)));
select pg_temp.expect('C9 Horário bloqueado é recusado no servidor (mesmo escolhido à mão)', '22023', format($q$select public.my_agenda_book(%L, %L, %L)$q$, pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.at(1, '14:00')), 'SLOT_UNAVAILABLE');
select pg_temp.expect('C10 Fora da faixa (12:30) é recusado', '22023', format($q$select public.my_agenda_book(%L, %L, %L)$q$, pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.at(1, '12:30')), 'SLOT_UNAVAILABLE');
select pg_temp.expect('C11 Fora da grade (10:15) é recusado', '22023', format($q$select public.my_agenda_book(%L, %L, %L)$q$, pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.at(1, '10:45')), 'SLOT_UNAVAILABLE');
select pg_temp.expect('C12 Dia de férias é recusado', '22023', format($q$select public.my_agenda_book(%L, %L, %L)$q$, pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.at(2, '10:00')), 'SLOT_UNAVAILABLE');
select pg_temp.expect('C13 Passado (ontem às 10:00, dentro da faixa da nutri) é recusado', '22023', format($q$select public.my_agenda_book(%L, %L, %L)$q$, pg_temp.f('s1'), pg_temp.f('pro_nutri'), ((private.brt_date(now()) - 1) + time '10:00') at time zone 'America/Sao_Paulo'), 'SLOT_UNAVAILABLE');
select pg_temp.expect('C14 Além da janela (60 dias) é recusado', '22023', format($q$select public.my_agenda_book(%L, %L, %L)$q$, pg_temp.f('s1'), pg_temp.f('pro_nutri'), pg_temp.at(1, '10:00') + interval '70 days'), 'SLOT_UNAVAILABLE');
select pg_temp.expect('C15 Serviço da equipe (não online) é recusado', '22023', format($q$select public.my_agenda_book(%L, %L, %L)$q$, pg_temp.f('s3'), pg_temp.f('pro_medico'), pg_temp.at(1, '11:00')), 'SERVICE_UNAVAILABLE');
select pg_temp.expect('C16 Serviço de OUTRA clínica é recusado', '22023', format($q$select public.my_agenda_book(%L, null, %L)$q$, pg_temp.f('sb'), pg_temp.at(1, '11:00')), 'SERVICE_UNAVAILABLE');
select pg_temp.expect('C17 Profissional que não atende o serviço não é aceito', '22023', format($q$select public.my_agenda_book(%L, %L, %L)$q$, pg_temp.f('s1'), pg_temp.f('pro_gestor'), pg_temp.at(1, '11:00')), 'SLOT_UNAVAILABLE');
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.expect('C18 Quem não é paciente não reserva', '42501', format($q$select public.my_agenda_book(%L, null, %L)$q$, pg_temp.f('s1'), pg_temp.at(1, '11:00')));
select pg_temp.su();
select pg_temp.as_user('pacb');
select pg_temp.expect('C19 Paciente de OUTRA clínica: lá o autoagendamento está desligado', '42501', format($q$select public.my_agenda_book(%L, %L, %L)$q$, pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.at(1, '11:00')), 'SELF_BOOKING_OFF');
select pg_temp.chk('C20 Paciente da clínica B: nenhum horário e nenhum serviço da clínica A', (public.my_agenda_options() ->> 'enabled')::boolean = false and pg_temp.times(pg_temp.f('s1'), null, pg_temp.dd(1)) = '');
select pg_temp.su();
select pg_temp.as_user('other'); select public.ag_set_settings(pg_temp.f('c2'), true, 'auto', 12, 60, 24, false, 24, 30); select pg_temp.su();
select pg_temp.as_user('pacb');
select pg_temp.expect('C19b Mesmo com a clínica B ligada, o serviço da A não vale para o paciente da B', '22023', format($q$select public.my_agenda_book(%L, %L, %L)$q$, pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.at(1, '11:00')), 'SERVICE_UNAVAILABLE');
select pg_temp.chk('C20b ...e ele não vê horário da clínica A', pg_temp.times(pg_temp.f('s1'), null, pg_temp.dd(1)) = '');
select pg_temp.su();
-- "qualquer um": o médico está ocupado às 10:00, a reserva cai na nutri
select pg_temp.as_user('pac2');
select pg_temp.chk('C21 "Qualquer um" às 10:00 (médico ocupado) vai para a nutri', (public.my_agenda_book(pg_temp.f('s1'), null, pg_temp.at(1, '10:00')) ->> 'professional_id')::uuid = pg_temp.f('pro_nutri'));
select pg_temp.su();
select pg_temp.as_user('owner');
insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, origin) values (pg_temp.f('c'), pg_temp.f('pat2'), pg_temp.f('pro_medico'), 'Encaixe da equipe', pg_temp.at(1, '10:00'), pg_temp.at(1, '10:30'), 'paciente');
select pg_temp.su();
select pg_temp.chk('C23 Encaixe do painel gravou (sem restrição) e a origem "paciente" digitada no painel virou "painel"', (select origin = 'painel' from public.appointments where title = 'Encaixe da equipe'));
delete from public.appointments where title = 'Encaixe da equipe';
select pg_temp.as_user('owner');
insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at) values (pg_temp.f('c'), pg_temp.f('pat2'), pg_temp.f('pro_medico'), 'Consulta do painel 11:00', pg_temp.at(1, '11:00'), pg_temp.at(1, '11:30'));
insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, type) values (pg_temp.f('c'), pg_temp.f('pat2'), pg_temp.f('pro_medico'), 'Previsão de retorno', pg_temp.at(1, '15:00'), pg_temp.at(1, '15:30'), 'previsao_retorno');
select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.chk('C24 Consulta do painel às 11:00 ocupa o horário (some da lista); previsão de retorno não ocupa', pg_temp.times(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.dd(1)) = '09:00,09:30,10:30,11:30,15:00,15:30,16:00,16:30', pg_temp.times(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.dd(1)));
select pg_temp.chk('C25 A lista de horários nunca traz paciente (nem nome nem id de consulta)', (public.my_agenda_slots(pg_temp.f('s1'), null, pg_temp.dd(1), pg_temp.dd(1)))::text !~* '(Mariana|Paciente Dois|patient|title|Encaixe)');
select pg_temp.su();
-- restrição de conflito no banco (defesa em profundidade): mesmo profissional e faixa, origem paciente/pedido
select pg_temp.expect('C26 O banco recusa duas reservas do paciente sobrepostas no mesmo profissional', '23P01',
  format($q$select set_config('vertexa.ag_write', '1', true); insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, origin) values (%L, %L, %L, 'X', %L, %L, 'paciente')$q$,
    pg_temp.f('c'), pg_temp.f('pat3'), pg_temp.f('pro_medico'), pg_temp.at(1, '10:00') + interval '10 minutes', pg_temp.at(1, '10:00') + interval '40 minutes'));
select pg_temp.expect('C27 Faixas encostadas (10:30 logo após 10:00-10:30) não conflitam', null,
  format($q$select set_config('vertexa.ag_write', '1', true); insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, origin) values (%L, %L, %L, 'X', %L, %L, 'paciente')$q$,
    pg_temp.f('c'), pg_temp.f('pat3'), pg_temp.f('pro_medico'), pg_temp.at(1, '10:30'), pg_temp.at(1, '11:00')));
delete from public.appointments where patient_id = pg_temp.f('pat3');
-- limite de reservas
select pg_temp.as_user('owner'); select public.ag_set_settings(pg_temp.f('c'), true, 'auto', 12, 60, 24, true, 24, 30); select pg_temp.su();
select pg_temp.as_user('pac4');
select pg_temp.chk('C29 Confirmação direta: a reserva já nasce "confirmado"', (public.my_agenda_book(pg_temp.f('s1'), pg_temp.f('pro_nutri'), pg_temp.at(2, '08:00')) ->> 'status') = 'confirmado');
select pg_temp.su();
select pg_temp.as_user('pac5');
do $t$ declare i int; begin for i in 0..4 loop perform public.my_agenda_book(pg_temp.f('s1'), pg_temp.f('pro_nutri'), pg_temp.at(3, '08:00') + (i * interval '30 minutes')); end loop; end $t$;
select pg_temp.expect('C30 A sexta reserva futura ativa da mesma paciente é recusada (limite 5)', '22023', format($q$select public.my_agenda_book(%L, %L, %L)$q$, pg_temp.f('s1'), pg_temp.f('pro_nutri'), pg_temp.at(3, '11:00')), 'TOO_MANY_BOOKINGS');
select pg_temp.su();
select pg_temp.as_user('owner'); select public.ag_set_settings(pg_temp.f('c'), true, 'recepcao', 12, 60, 24, true, 24, 30); select pg_temp.su();

-- clínica suspensa
update public.clinics set status = 'suspended' where id = pg_temp.f('c');
select pg_temp.as_user('pac6');
select pg_temp.expect('C31 Clínica suspensa não recebe reserva', '42501', format($q$select public.my_agenda_book(%L, %L, %L)$q$, pg_temp.f('s1'), pg_temp.f('pro_nutri'), pg_temp.at(4, '08:00')), 'CLINIC_SUSPENDED');
select pg_temp.expect('C32 Clínica suspensa não recebe pedido', '42501', format($q$select public.my_agenda_request(%L)$q$, pg_temp.f('s1')), 'CLINIC_SUSPENDED');
select pg_temp.chk('C33 Clínica suspensa: o app não oferece nada e não lista horário', (public.my_agenda_options() ->> 'enabled')::boolean = false and pg_temp.times(pg_temp.f('s1'), null, pg_temp.dd(4)) = '');
select pg_temp.su();
select pg_temp.as_user('recep');
select pg_temp.expect('C34 Clínica suspensa: a Recepção também não opera a agenda', '42501', format($q$select public.ag_agenda_list(%L, now(), now() + interval '30 days')$q$, pg_temp.f('c')));
select pg_temp.su();
update public.clinics set status = 'active' where id = pg_temp.f('c');

-- ═════════ D. Cancelar e remarcar
select pg_temp.as_user('pac');
select pg_temp.chk('D1 Minhas consultas: só as minhas, com cancelar/remarcar/confirmar liberados', (select count(*) = 1 and bool_and((x ->> 'can_cancel')::boolean and (x ->> 'can_reschedule')::boolean and (x ->> 'can_confirm')::boolean and x ->> 'professional_name' = 'Dr Medico')
  from jsonb_array_elements(public.my_agenda_list() -> 'appointments') x where x ->> 'status' <> 'desmarcado' and (x ->> 'starts_at')::timestamptz > now() + interval '3 days'));
select pg_temp.chk('D2 Minhas consultas nunca traz consulta de outro paciente', (select count(*) = 1 from jsonb_array_elements(public.my_agenda_list() -> 'appointments')) and public.my_agenda_list()::text !~* 'Paciente Dois');
select pg_temp.su();
create temp table ap as select id from public.appointments where patient_id = pg_temp.f('pat') and starts_at = pg_temp.at(1, '10:00');
grant select on ap to authenticated;
select pg_temp.as_user('pac2');
select pg_temp.expect('D3 Outra paciente não cancela a consulta da Mariana', 'P0002', format($q$select public.my_agenda_cancel(%L)$q$, (select id from ap)), 'APPOINTMENT_NOT_FOUND');
select pg_temp.expect('D4 Outra paciente não remarca a da Mariana', 'P0002', format($q$select public.my_agenda_reschedule(%L, %L)$q$, (select id from ap), pg_temp.at(1, '09:00')), 'APPOINTMENT_NOT_FOUND');
select pg_temp.expect('D5 Outra paciente não confirma a presença da Mariana', 'P0002', format($q$select public.my_agenda_confirm(%L)$q$, (select id from ap)), 'APPOINTMENT_NOT_FOUND');
select pg_temp.su();
select pg_temp.as_user('pacb');
select pg_temp.expect('D6 Paciente de outra clínica não cancela', 'P0002', format($q$select public.my_agenda_cancel(%L)$q$, (select id from ap)), 'APPOINTMENT_NOT_FOUND');
select pg_temp.su();
-- confirmar presença
select pg_temp.as_user('pac');
select pg_temp.expect('D7 Mariana confirma a presença', null, format($q$select public.my_agenda_confirm(%L)$q$, (select id from ap)));
select pg_temp.su();
select pg_temp.chk('D8 Fica gravado "confirmada pelo paciente" e a origem segue paciente', (select patient_confirmed_at is not null and origin = 'paciente' from public.appointments where id = (select id from ap)));
select pg_temp.as_user('recep');
select pg_temp.chk('D9 A agenda do painel (Recepção) mostra a marca "marcada pelo paciente", a confirmação e o nome', (select (x ->> 'origin') = 'paciente' and (x ->> 'patient_confirmed_at') is not null and (x ->> 'patient_name') = 'Mariana Teste' and (x ->> 'professional_name') = 'Dr Medico'
   from jsonb_array_elements(public.ag_agenda_list(pg_temp.f('c'), now(), now() + interval '60 days')) x where x ->> 'id' = (select id::text from ap)));
select pg_temp.su();
-- remarcar
select pg_temp.as_user('pac');
select pg_temp.chk('D10 Remarcar para segunda 09:00: muda horário, volta para "a confirmar" e zera a confirmação', (public.my_agenda_reschedule((select id from ap), pg_temp.at(1, '09:00')) ->> 'status') = 'pendente');
select pg_temp.su();
select pg_temp.chk('D11 Horário novo ocupado, antigo liberado, confirmação limpa, lembrete recalculado', (select starts_at = pg_temp.at(1, '09:00') and ends_at = pg_temp.at(1, '09:30') and patient_confirmed_at is null and status = 'pendente' from public.appointments where id = (select id from ap))
  and (select due_at = pg_temp.at(1, '09:00') - interval '24 hours' and status = 'scheduled' from public.ag_reminders where appointment_id = (select id from ap)));
select pg_temp.as_user('pac2');
select pg_temp.chk('D12 O horário antigo (10:00) voltou para a lista', pg_temp.times(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.dd(1)) like '%10:00%' and pg_temp.times(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.dd(1)) not like '09:00%');
select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.expect('D13 Remarcar para horário ocupado é recusado e a consulta fica como estava', '22023', format($q$select public.my_agenda_reschedule(%L, %L)$q$, (select id from ap), pg_temp.at(1, '11:00')), 'SLOT_UNAVAILABLE');
select pg_temp.su();
select pg_temp.chk('D14 Remarcação recusada não mexeu na consulta', (select starts_at = pg_temp.at(1, '09:00') from public.appointments where id = (select id from ap)));
-- cancelar
select pg_temp.as_user('pac');
select pg_temp.expect('D15 Cancelar com antecedência', null, format($q$select public.my_agenda_cancel(%L)$q$, (select id from ap)));
select pg_temp.su();
select pg_temp.chk('D16 Cancelada: desmarcado, por paciente, com data', (select status = 'desmarcado' and canceled_by = 'paciente' and canceled_at is not null from public.appointments where id = (select id from ap)));
select pg_temp.chk('D17 Cancelamento CANCELA os avisos futuros dessa consulta', (select status = 'cancelled' and cancel_reason = 'Consulta desmarcada' from public.ag_reminders where appointment_id = (select id from ap)));
select pg_temp.chk('D18 O gatilho da A1 segue: pré-consulta da consulta cancelada foi cancelada', (select count(*) = 0 from public.pre_consultas where appointment_id = (select id from ap) and status <> 'cancelada') and (select count(*) = 1 from public.pre_consultas where appointment_id = (select id from ap) and status = 'cancelada'));
select pg_temp.as_user('pac2');
select pg_temp.chk('D19 Cancelamento LIBERA o horário (09:00 volta)', pg_temp.times(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.dd(1)) like '09:00,09:30,10:00%', pg_temp.times(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.dd(1)));
select pg_temp.chk('D20 A mesma faixa pode ser reservada de novo depois do cancelamento', (public.my_agenda_book(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.at(1, '09:00')) ->> 'status') = 'pendente');
select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.expect('D21 Cancelar de novo a mesma consulta é recusado', 'P0002', format($q$select public.my_agenda_cancel(%L)$q$, (select id from ap)), 'APPOINTMENT_NOT_FOUND');
select pg_temp.expect('D22 Confirmar presença de consulta cancelada é recusado', 'P0002', format($q$select public.my_agenda_confirm(%L)$q$, (select id from ap)), 'APPOINTMENT_NOT_FOUND');
select pg_temp.su();
-- prazo para cancelar (24 h): consulta marcada pelo painel daqui a ~10 h
select pg_temp.as_user('owner');
insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at) values (pg_temp.f('c'), pg_temp.f('pat'), pg_temp.f('pro_medico'), 'Consulta em 10 h', now() + interval '10 hours', now() + interval '10 hours 30 minutes');
select pg_temp.su();
create temp table ap2 as select id from public.appointments where title = 'Consulta em 10 h';
grant select on ap2 to authenticated;
select pg_temp.as_user('pac');
select pg_temp.chk('D23 Dentro das 24 h o app não oferece cancelar nem remarcar, mas deixa confirmar', (select not (x ->> 'can_cancel')::boolean and not (x ->> 'can_reschedule')::boolean and (x ->> 'can_confirm')::boolean from jsonb_array_elements(public.my_agenda_list() -> 'appointments') x where x ->> 'id' = (select id::text from ap2)));
select pg_temp.expect('D24 Cancelar fora do prazo é recusado no servidor', '22023', format($q$select public.my_agenda_cancel(%L)$q$, (select id from ap2)), 'TOO_LATE');
select pg_temp.expect('D25 Remarcar fora do prazo é recusado', '22023', format($q$select public.my_agenda_reschedule(%L, %L)$q$, (select id from ap2), pg_temp.at(1, '16:00')), 'TOO_LATE');
select pg_temp.su();
select pg_temp.as_user('owner'); select public.ag_set_settings(pg_temp.f('c'), true, 'recepcao', 12, 60, 2, true, 24, 30); select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.expect('D26 Prazo configurável: com 2 h de regra, cancelar a consulta de 10 h passa', null, format($q$select public.my_agenda_cancel(%L)$q$, (select id from ap2)));
select pg_temp.su();
select pg_temp.as_user('owner'); select public.ag_set_settings(pg_temp.f('c'), true, 'recepcao', 12, 60, 24, true, 24, 30); select pg_temp.su();

-- autoagendamento desligado depois de reservar: cancelar segue valendo, remarcar não; serviço tirado do app não remarca
select pg_temp.as_user('pac');
select public.my_agenda_book(pg_temp.f('s1'), pg_temp.f('pro_nutri'), pg_temp.at(4, '14:00'));
select pg_temp.su();
create temp table ap4 as select id from public.appointments where patient_id = pg_temp.f('pat') and starts_at = pg_temp.at(4, '14:00');
grant select on ap4 to authenticated;
select pg_temp.as_user('owner'); select public.ag_save_service(pg_temp.f('s1'), 30, false, array[pg_temp.f('pro_medico'), pg_temp.f('pro_nutri')]); select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.chk('D27 Serviço tirado do app: a consulta já marcada não oferece remarcar (sem horários para escolher), mas oferece cancelar',
  (select not (x ->> 'can_reschedule')::boolean and (x ->> 'can_cancel')::boolean from jsonb_array_elements(public.my_agenda_list() -> 'appointments') x where x ->> 'id' = (select id::text from ap4)));
select pg_temp.su();
select pg_temp.as_user('owner'); select public.ag_save_service(pg_temp.f('s1'), 30, true, array[pg_temp.f('pro_medico'), pg_temp.f('pro_nutri')]); select pg_temp.settings(false, 'recepcao', 12, 60, 24, true, 24, 30); select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.expect('D28 Autoagendamento desligado: remarcar é recusado', '42501', format($q$select public.my_agenda_reschedule(%L, %L)$q$, (select id from ap4), pg_temp.at(4, '15:00')), 'SELF_BOOKING_OFF');
select pg_temp.chk('D29 ...e o app não oferece remarcar, mas oferece cancelar', (select not (x ->> 'can_reschedule')::boolean and (x ->> 'can_cancel')::boolean from jsonb_array_elements(public.my_agenda_list() -> 'appointments') x where x ->> 'id' = (select id::text from ap4)));
select pg_temp.expect('D30 Cancelar continua valendo com o autoagendamento desligado', null, format($q$select public.my_agenda_cancel(%L)$q$, (select id from ap4)));
select pg_temp.su();
select pg_temp.as_user('owner'); select pg_temp.settings(true, 'recepcao', 12, 60, 24, true, 24, 30); select pg_temp.su();

-- ═════════ E. Lembretes in-app
select pg_temp.as_user('pac');
select public.my_agenda_book(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.at(1, '16:00'));
select pg_temp.su();
create temp table ap3 as select id from public.appointments where patient_id = pg_temp.f('pat') and starts_at = pg_temp.at(1, '16:00');
grant select on ap3 to authenticated;
update public.ag_reminders set due_at = now() - interval '1 hour' where appointment_id = (select id from ap3);
select pg_temp.as_user('fin');
select pg_temp.expect('E1 Financeiro não dispara lembretes', '42501', format($q$select public.ag_dispatch_reminders(%L)$q$, pg_temp.f('c')));
select pg_temp.su();
select pg_temp.as_user('recep');
select pg_temp.chk('E2 Lembrete vencido é enviado (in-app)', (public.ag_dispatch_reminders(pg_temp.f('c')) ->> 'sent')::int = 1);
select pg_temp.chk('E2b Segundo disparo não reenvia', (public.ag_dispatch_reminders(pg_temp.f('c')) ->> 'sent')::int = 0);
select pg_temp.su();
select pg_temp.chk('E3 A paciente recebeu o aviso com data e o convite para confirmar', (select count(*) = 1 and bool_and(body like '%Confirme sua presença%' and title = 'Lembrete de consulta') from public.notifications where patient_id = pg_temp.f('pat') and type = 'reminder'));
select pg_temp.chk('E4 O aviso ficou registrado na comunicação (app, simulado/in-app, sem e-mail)', (select count(*) = 1 and bool_and(channel = 'app' and status = 'sent') from public.communication_log where patient_id = pg_temp.f('pat') and source = 'reminder'));
select pg_temp.chk('E5 O lembrete virou "enviado"', (select status = 'sent' and sent_at is not null from public.ag_reminders where appointment_id = (select id from ap3)));
select pg_temp.as_user('pac');
select pg_temp.expect('E6 Mariana cancela a consulta; um lembrete que ia sair depois não sai', null, format($q$select public.my_agenda_cancel(%L)$q$, (select id from ap3)));
select pg_temp.su();
select pg_temp.as_user('pac2');
select public.my_agenda_book(pg_temp.f('s1'), pg_temp.f('pro_medico'), pg_temp.at(1, '16:30'));
select pg_temp.su();
update public.ag_reminders set due_at = now() - interval '1 hour' where patient_id = pg_temp.f('pat2');
select pg_temp.as_user('owner'); select public.ag_set_settings(pg_temp.f('c'), true, 'recepcao', 12, 60, 24, false, 24, 30); select pg_temp.su();
select pg_temp.chk('E7 Lembrete desligado cancela os agendados e nada é enviado', (select count(*) = 0 from public.ag_reminders where status in ('scheduled','failed') and clinic_id = pg_temp.f('c'))
  and (select count(*) > 0 from public.ag_reminders where status = 'cancelled' and cancel_reason = 'Lembrete desligado'));
select pg_temp.as_user('recep');
select pg_temp.chk('E8 Disparo com lembrete desligado não envia', (public.ag_dispatch_reminders(pg_temp.f('c')) ->> 'sent')::int = 0);
select pg_temp.su();
select pg_temp.as_user('owner'); select public.ag_set_settings(pg_temp.f('c'), true, 'recepcao', 12, 60, 24, true, 6, 30); select pg_temp.su();
select pg_temp.chk('E9 Ligar de novo (6 h antes) reagenda os avisos das consultas futuras', (select count(*) > 0 and bool_and(due_at = a.starts_at - interval '6 hours') from public.ag_reminders r join public.appointments a on a.id = r.appointment_id where r.status = 'scheduled' and r.clinic_id = pg_temp.f('c')));
select pg_temp.as_user('owner'); select public.ag_set_settings(pg_temp.f('c'), true, 'recepcao', 12, 60, 24, true, 24, 30); select pg_temp.su();

-- ═════════ F. Falar com a secretária
select pg_temp.as_user('owner'); select public.ag_set_settings(pg_temp.f('c'), false, 'recepcao', 12, 60, 24, true, 24, 30); select pg_temp.su();
select pg_temp.as_user('pac3');
select pg_temp.chk('F1 Com o autoagendamento desligado o paciente ainda pede à secretária (dia, período, observação)', public.my_agenda_request(pg_temp.f('s1'), null, array[1,3], 'manha', 'Prefiro cedo', 'desligado') is not null);
select pg_temp.expect('F2 Período inválido', '22023', format($q$select public.my_agenda_request(null, null, '{}'::int[], 'madrugada')$q$), 'INVALID_REQUEST');
select pg_temp.expect('F3 Dia da semana inválido', '22023', format($q$select public.my_agenda_request(null, null, array[9], 'tarde')$q$), 'INVALID_REQUEST');
select pg_temp.expect('F4 Serviço de outra clínica', '22023', format($q$select public.my_agenda_request(%L)$q$, pg_temp.f('sb')), 'INVALID_REQUEST');
select public.my_agenda_request(null, null, '{}'::int[], 'qualquer', 'Segundo pedido');
select public.my_agenda_request(null, null, '{}'::int[], 'tarde', 'Terceiro pedido');
select pg_temp.expect('F5 No máximo 3 pedidos abertos por paciente', '22023', format($q$select public.my_agenda_request(null, null, '{}'::int[], 'noite', 'Quarto')$q$), 'TOO_MANY_REQUESTS');
select pg_temp.chk('F6 Minhas consultas lista meus pedidos abertos', (select count(*) = 3 from jsonb_array_elements(public.my_agenda_list() -> 'requests') x where x ->> 'status' = 'aberto'));
select pg_temp.su();
create temp table rq as select id, note from public.ag_requests where patient_id = pg_temp.f('pat3');
grant select on rq to authenticated;
select pg_temp.as_user('recep');
select pg_temp.chk('F7 A fila da Recepção traz o pedido com nome, serviço, dias e período', (select count(*) = 3 and bool_or(x ->> 'patient_name' = 'U pac3' and x ->> 'service_name' = 'Consulta' and x -> 'preferred_days' = '[1,3]'::jsonb and x ->> 'preferred_period' = 'manha' and x ->> 'note' = 'Prefiro cedo' and x ->> 'reason' = 'desligado')
  from jsonb_array_elements(public.ag_requests_list(pg_temp.f('c'))) x));
select pg_temp.chk('F8 O pedido não expõe nada clínico (só campos administrativos)', (public.ag_requests_list(pg_temp.f('c')))::text !~* '(anamnese|prontuario|prescri|diagn)');
select pg_temp.su();
select pg_temp.as_user('fin');
select pg_temp.expect('F9 Financeiro não vê a fila', '42501', format($q$select public.ag_requests_list(%L)$q$, pg_temp.f('c')));
select pg_temp.su();
select pg_temp.as_user('other');
select pg_temp.expect('F10 Admin de outra clínica não vê a fila', '42501', format($q$select public.ag_requests_list(%L)$q$, pg_temp.f('c')));
select pg_temp.expect('F11 Admin de outra clínica não marca o pedido', '42501', format($q$select public.ag_request_schedule(%L, %L, %L)$q$, (select id from rq where note = 'Prefiro cedo'), pg_temp.f('pro_medico'), pg_temp.at(1, '11:00')));
select pg_temp.su();
select pg_temp.as_user('pac2');
select pg_temp.expect('F12 Outra paciente não cancela o pedido de Pac3', 'P0002', format($q$select public.my_agenda_cancel_request(%L)$q$, (select id from rq where note = 'Prefiro cedo')), 'REQUEST_NOT_FOUND');
select pg_temp.su();
select pg_temp.as_user('recep');
select pg_temp.expect('F13 Recusar exige motivo', '22023', format($q$select public.ag_request_refuse(%L, ' ')$q$, (select id from rq where note = 'Segundo pedido')), 'REASON_REQUIRED');
select pg_temp.expect('F14 Recepção recusa com motivo', null, format($q$select public.ag_request_refuse(%L, 'Sem agenda nessa semana')$q$, (select id from rq where note = 'Segundo pedido')));
select pg_temp.expect('F15 Pedido já tratado não é tratado de novo', '22023', format($q$select public.ag_request_refuse(%L, 'De novo')$q$, (select id from rq where note = 'Segundo pedido')), 'REQUEST_CLOSED');
select pg_temp.expect('F16 Horário ocupado ao marcar o pedido é recusado (11:00 do painel)', '22023', format($q$select public.ag_request_schedule(%L, %L, %L)$q$, (select id from rq where note = 'Prefiro cedo'), pg_temp.f('pro_medico'), pg_temp.at(1, '11:00')), 'SLOT_UNAVAILABLE');
select pg_temp.expect('F17 Não marca no passado', '22023', format($q$select public.ag_request_schedule(%L, %L, now() - interval '1 day')$q$, (select id from rq where note = 'Prefiro cedo'), pg_temp.f('pro_medico')), 'INVALID_APPOINTMENT');
select pg_temp.expect('F18 Não marca com quem não atende (Recepção)', '22023', format($q$select public.ag_request_schedule(%L, %L, %L)$q$, (select id from rq where note = 'Prefiro cedo'), pg_temp.f('pro_recep'), pg_temp.at(1, '12:00')), 'INVALID_APPOINTMENT');
select pg_temp.chk('F19 Recepção marca o pedido numa terça às 09:30 com o médico', public.ag_request_schedule((select id from rq where note = 'Prefiro cedo'), pg_temp.f('pro_nutri'), pg_temp.at(4, '09:30')) is not null);
select pg_temp.su();
select pg_temp.chk('F20 A consulta entrou na agenda: origem "pedido", confirmada, 30 min do serviço, paciente certo', (select origin = 'pedido' and status = 'confirmado' and ends_at = starts_at + interval '30 minutes' and patient_id = pg_temp.f('pat3') and service_id = pg_temp.f('s1') from public.appointments where patient_id = pg_temp.f('pat3')));
select pg_temp.chk('F21 O pedido ficou "marcado" ligado à consulta', (select status = 'marcado' and appointment_id is not null and handled_at is not null from public.ag_requests where id = (select id from rq where note = 'Prefiro cedo')));
select pg_temp.chk('F22 O paciente foi avisado da consulta marcada e da recusa (com o motivo)', (select count(*) = 2 and bool_or(title = 'Consulta marcada' and body like '%marcou sua consulta%') and bool_or(body like '%Sem agenda nessa semana%') from public.notifications where patient_id = pg_temp.f('pat3') and type = 'system'));
select pg_temp.as_user('pac3');
select pg_temp.chk('F23 O app mostra o pedido recusado com o motivo e o marcado', (select count(*) = 1 from jsonb_array_elements(public.my_agenda_list() -> 'requests') x where x ->> 'status' = 'recusado' and x ->> 'refusal_reason' = 'Sem agenda nessa semana')
  and (select count(*) = 1 from jsonb_array_elements(public.my_agenda_list() -> 'requests') x where x ->> 'status' = 'marcado'));
select pg_temp.expect('F24 O paciente cancela o próprio pedido ainda aberto', null, format($q$select public.my_agenda_cancel_request(%L)$q$, (select id from rq where note = 'Terceiro pedido')));
select pg_temp.expect('F25 Pedido já fechado não cancela', 'P0002', format($q$select public.my_agenda_cancel_request(%L)$q$, (select id from rq where note = 'Segundo pedido')), 'REQUEST_NOT_FOUND');
select pg_temp.su();

-- ═════════ G. Acesso da equipe à agenda (RLS) e isolamento
select pg_temp.as_user('recep');
select pg_temp.chk('G1 Recepção LÊ a agenda da clínica (policy nova) e não vê a da outra', (select count(*) > 0 from public.appointments) and (select count(*) = 0 from public.appointments where clinic_id = pg_temp.f('c2')));
select pg_temp.expect('G2 Recepção cria compromisso na agenda', null, format($q$insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at) values (%L, %L, %L, 'Marcada pela Recepção', now() + interval '20 days', now() + interval '20 days 30 minutes')$q$, pg_temp.f('c'), pg_temp.f('pat2'), pg_temp.f('pro_medico')));
select pg_temp.expect('G3 Recepção desmarca (status) mas não apaga', null, format($q$update public.appointments set status = 'desmarcado' where title = 'Marcada pela Recepção'$q$));
select pg_temp.chk('G3b Desmarcado pela equipe fica registrado como "equipe"', (select canceled_by = 'equipe' and canceled_at is not null from public.appointments where title = 'Marcada pela Recepção'));
select pg_temp.expect('G4 Recepção não cria compromisso em outra clínica', '42501', format($q$insert into public.appointments (clinic_id, title, starts_at) values (%L, 'X', now())$q$, pg_temp.f('c2')));
select pg_temp.su();
select pg_temp.as_user('fin');
select pg_temp.chk('G5 Financeiro NÃO vê a agenda (regra já vigente)', (select count(*) = 0 from public.appointments));
select pg_temp.expect('G6 Financeiro não cria compromisso', '42501', format($q$insert into public.appointments (clinic_id, title, starts_at) values (%L, 'X', now())$q$, pg_temp.f('c')));
select pg_temp.su();
select pg_temp.as_user('estoq');
select pg_temp.chk('G7 Estoque NÃO vê a agenda', (select count(*) = 0 from public.appointments));
select pg_temp.su();
select pg_temp.as_user('gestor');
select pg_temp.chk('G8 Gestor opera a agenda (lê e lista pelo painel)', (select count(*) > 0 from public.appointments) and jsonb_array_length(public.ag_agenda_list(pg_temp.f('c'), now() - interval '1 day', now() + interval '90 days')) > 0);
select pg_temp.su();
select pg_temp.as_user('other');
select pg_temp.chk('G9 Admin de outra clínica não vê nenhuma consulta da A', (select count(*) = 0 from public.appointments where clinic_id = pg_temp.f('c')));
select pg_temp.expect('G10 ...nem pela listagem do painel', '42501', format($q$select public.ag_agenda_list(%L, now(), now() + interval '30 days')$q$, pg_temp.f('c')));
select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.expect('G12 Paciente não lê ag_availability', '42501', 'select * from public.ag_availability');
select pg_temp.expect('G13 Paciente não lê ag_requests', '42501', 'select * from public.ag_requests');
select pg_temp.expect('G14 Paciente não lê a agenda da equipe', '42501', format($q$select public.ag_agenda_list(%L, now(), now() + interval '30 days')$q$, pg_temp.f('c')));
select pg_temp.expect('G15 Paciente não altera a consulta direto (sem policy de update)', null, format($q$update public.appointments set status = 'desmarcado' where patient_id = %L$q$, pg_temp.f('pat')));
select pg_temp.su();
select pg_temp.chk('G15b ...e o update direto do paciente não mudou nada', (select count(*) = 0 from public.appointments where patient_id = pg_temp.f('pat') and canceled_by = 'paciente' and starts_at > now() + interval '15 days'));

select name || ' => ' || coalesce(detail, '') as "FALHA" from tr where ok is not true;
select count(*), count(*) filter (where ok is not true) from tr;
rollback;
