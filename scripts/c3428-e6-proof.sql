-- Prova SQL da C17 (#3428 E6). Roda em begin..rollback; a última linha devolve "<n>|<falhas>". Uso: scripts/c3428-e6-sql-proof.sh
begin;
create temp table tr (n serial, name text, ok boolean, detail text);
create temp table fx (k text primary key, v uuid);
grant all on tr, fx to authenticated; grant usage, select on sequence tr_n_seq to authenticated;
create function pg_temp.f(p_k text) returns uuid language sql as $$ select v from fx where k = p_k $$;
create function pg_temp.chk(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$ insert into tr(name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.as_user(p_k text) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from public.profiles where id = pg_temp.f('prof_' || p_k)))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.su() returns void language plpgsql as $$ begin execute 'reset role'; end $$;
create function pg_temp.denied(p_name text, p_state text, p_sql text, p_msg text default null) returns void language plpgsql as $$
declare v_state text; v_msg text;
begin
  execute p_sql;
  insert into tr(name, ok, detail) values (p_name, false, 'passou sem erro');
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
  insert into tr(name, ok, detail) values (p_name, v_state = p_state and (p_msg is null or v_msg like '%' || p_msg || '%'), v_state || ' ' || v_msg);
end $$;
grant execute on all functions in schema pg_temp to public;

do $t$
declare c uuid; c2 uuid; kk text; pid uuid; pro uuid;
begin
  foreach kk in array array['owner','medico','nutri','recep','fin','other','pac'] loop
    insert into public.profiles (auth_user_id, full_name) values (gen_random_uuid(), 'U ' || kk) returning id into pid;
    insert into fx values ('prof_' || kk, pid);
  end loop;
  insert into public.clinics (name, owner_profile_id) values ('Clínica A', pg_temp.f('prof_owner')) returning id into c;
  insert into public.clinics (name, owner_profile_id) values ('Clínica B', pg_temp.f('prof_other')) returning id into c2;
  insert into fx values ('c', c), ('c2', c2);
  foreach kk in array array['owner','medico','nutri','recep','fin'] loop
    insert into public.professionals (profile_id, clinic_id, clinic_role) values (pg_temp.f('prof_' || kk), c, case when kk = 'owner' then 'admin' end) returning id into pro;
    insert into fx values ('pro_' || kk, pro);
  end loop;
  insert into public.professionals (profile_id, clinic_id, clinic_role) values (pg_temp.f('prof_other'), c2, 'admin') returning id into pro; insert into fx values ('pro_other', pro);
  insert into public.clinic_staff_roles (clinic_id, professional_id, role) values (c, pg_temp.f('pro_recep'), 'recepcao'), (c, pg_temp.f('pro_fin'), 'financeiro');
  insert into public.patients (profile_id, clinic_id) values (pg_temp.f('prof_pac'), c) returning id into pid; insert into fx values ('pac', pid);
end $t$;

do $t$
declare r jsonb; v_id uuid; v_id2 uuid; j jsonb; t0 timestamptz := date_trunc('day', now()) + interval '10 days 13 hours'; n int; kk text;
begin
  -- cadastro rápido: recepção só com nome e telefone, escolhendo o profissional
  perform pg_temp.as_user('recep');
  r := public.ag_quick_patient(pg_temp.f('c'), 'João Ávila', '(92) 99999-1111', p_professional => pg_temp.f('pro_medico'));
  v_id := (r->>'id')::uuid;
  perform pg_temp.su();
  perform pg_temp.chk('recepção cadastra com nome e telefone', (r->>'created')::boolean and v_id is not null);
  perform pg_temp.chk('grava chave normalizada', (select phone_key from public.patients where id = v_id) = '92999991111');
  perform pg_temp.chk('vincula o profissional da consulta e não a recepção', (select array_agg(professional_id) from public.professional_patient_links where patient_id = v_id) = array[pg_temp.f('pro_medico')]);
  -- repetido: avisa e não cria; deixando seguir, cria
  perform pg_temp.as_user('recep');
  r := public.ag_quick_patient(pg_temp.f('c'), 'Outro Nome', '+55 92 99999-1111');
  perform pg_temp.chk('avisa telefone de outro paciente sem criar', not (r->>'created')::boolean and r->'duplicates'->0->>'name' = 'João Ávila', r::text);
  r := public.ag_quick_patient(pg_temp.f('c'), 'Filho do João', '92999991111', p_allow_duplicate => true);
  perform pg_temp.chk('deixa seguir', (r->>'created')::boolean, r::text);
  -- profissional que atende cadastra e fica vinculado; não vincula um colega
  perform pg_temp.as_user('nutri');
  r := public.ag_quick_patient(pg_temp.f('c'), 'Paciente da Nutri', '92988887777', 'Nova@ex.com', date '1990-05-02', '529.982.247-25', '69000-000', 'Rua A, 1', pg_temp.f('pro_medico'));
  v_id2 := (r->>'id')::uuid;
  perform pg_temp.su();
  perform pg_temp.chk('profissional só se vincula', (select array_agg(professional_id) from public.professional_patient_links where patient_id = v_id2) = array[pg_temp.f('pro_nutri')]);
  perform pg_temp.chk('opcionais gravados', (select cpf = '52998224725' and postal_code = '69000000' and address = 'Rua A, 1' and birth_date = '1990-05-02' from public.patients where id = v_id2));
  perform pg_temp.as_user('medico');
  r := public.ag_quick_patient(pg_temp.f('c'), 'Repetido', '92988887777');
  perform pg_temp.chk('nome de paciente que não acompanha fica escondido', r->'duplicates'->0->>'name' is null and jsonb_array_length(r->'duplicates') = 1, r::text);
  perform pg_temp.denied('e-mail de outro cadastro', '23505', format($q$select public.ag_quick_patient(%L, 'X Y', '92911112222', 'nova@ex.com')$q$, pg_temp.f('c')), 'EMAIL_IN_USE');
  perform pg_temp.denied('telefone inválido', '22023', format($q$select public.ag_quick_patient(%L, 'X Y', '123')$q$, pg_temp.f('c')), 'INVALID_PHONE');
  perform pg_temp.denied('CPF inválido', '22023', format($q$select public.ag_quick_patient(%L, 'X Y', '92911112222', p_cpf => '11111111111')$q$, pg_temp.f('c')), 'INVALID_CPF');
  foreach v_id2 in array array[pg_temp.f('prof_fin'), pg_temp.f('prof_pac'), pg_temp.f('prof_other')] loop
    perform pg_temp.as_user(case v_id2 when pg_temp.f('prof_fin') then 'fin' when pg_temp.f('prof_pac') then 'pac' else 'other' end);
    perform pg_temp.denied('cadastro negado a quem não agenda na clínica', '42501', format($q$select public.ag_quick_patient(%L, 'X Y', '92911112222')$q$, pg_temp.f('c')));
    perform pg_temp.denied('busca negada', '42501', format($q$select public.ag_search_patients(%L, 'joao')$q$, pg_temp.f('c')));
    perform pg_temp.denied('calendário negado (motivo só equipe)', '42501', format($q$select public.ag_calendar_extras(%L, now(), now() + interval '30 days')$q$, pg_temp.f('c')));
    perform pg_temp.denied('lembrete negado', '42501', format($q$select public.ag_save_reminder(%L, null, 'x', now())$q$, pg_temp.f('c')));
  end loop;
  -- busca por nome sem acento e por telefone
  perform pg_temp.as_user('recep');
  perform pg_temp.chk('busca sem acento', public.ag_search_patients(pg_temp.f('c'), 'joao avila')->0->>'id' = v_id::text);
  perform pg_temp.chk('busca por telefone', jsonb_array_length(public.ag_search_patients(pg_temp.f('c'), '99999-1111')) = 2);
  perform pg_temp.as_user('other');
  perform pg_temp.chk('outra clínica não vê', public.ag_search_patients(pg_temp.f('c2'), '99999-1111') = '[]'::jsonb);

  -- bloqueio com repetição
  perform pg_temp.su();
  insert into public.ag_availability (clinic_id, professional_id, weekday, start_time, end_time)
  select pg_temp.f('c'), pg_temp.f('pro_medico'), extract(isodow from t0 at time zone 'America/Sao_Paulo')::int, '08:00', '18:00';
  perform pg_temp.chk('horário livre antes do bloqueio', private.ag_free_unit(pg_temp.f('c'), pg_temp.f('pro_medico'), t0, 30, null, true, null) is not null);
  perform pg_temp.as_user('recep');
  r := public.ag_add_block_series(pg_temp.f('c'), pg_temp.f('pro_medico'), jsonb_build_array(jsonb_build_object('starts_at', t0, 'ends_at', t0 + interval '1 hour'),
    jsonb_build_object('starts_at', t0 + interval '7 days', 'ends_at', t0 + interval '7 days 1 hour'), jsonb_build_object('starts_at', t0 + interval '14 days', 'ends_at', t0 + interval '14 days 1 hour')), 'outro', 'motivo interno');
  j := public.ag_calendar_extras(pg_temp.f('c'), t0 - interval '1 day', t0 + interval '30 days')->'blocks';
  perform pg_temp.chk('três bloqueios na mesma série', (r->>'created')::int = 3 and jsonb_array_length(j) = 3 and j->0->>'series_id' = j->2->>'series_id' and j->0->>'note' = 'motivo interno', j::text);
  perform pg_temp.as_user('nutri');
  perform pg_temp.chk('outro profissional não vê o bloqueio do colega', public.ag_calendar_extras(pg_temp.f('c'), t0 - interval '1 day', t0 + interval '30 days')->'blocks' = '[]'::jsonb);
  perform pg_temp.denied('profissional não bloqueia o colega', '42501', format($q$select public.ag_add_block_series(%L, %L, '[{"starts_at":"2027-03-01T12:00:00Z","ends_at":"2027-03-01T13:00:00Z"}]', 'outro')$q$, pg_temp.f('c'), pg_temp.f('pro_medico')));
  perform pg_temp.denied('profissional não apaga bloqueio do colega', '42501', format($q$select public.ag_remove_block_series(%L)$q$, j->1->>'id'));
  perform pg_temp.su();
  perform pg_temp.chk('bloqueio some do agendamento online', private.ag_free_unit(pg_temp.f('c'), pg_temp.f('pro_medico'), t0, 30, null, true, null) is null
    and private.ag_free_unit(pg_temp.f('c'), pg_temp.f('pro_medico'), t0 + interval '7 days', 30, null, true, null) is null);
  perform pg_temp.as_user('recep');
  n := public.ag_remove_block_series((j->1->>'id')::uuid);
  perform pg_temp.chk('apaga este e os seguintes', n = 2 and jsonb_array_length(public.ag_calendar_extras(pg_temp.f('c'), t0 - interval '1 day', t0 + interval '30 days')->'blocks') = 1);
  perform pg_temp.denied('período invertido não grava nada', '22023', format($q$select public.ag_add_block_series(%L, %L, '[{"starts_at":"2027-04-01T12:00:00Z","ends_at":"2027-04-01T13:00:00Z"},{"starts_at":"2027-04-08T12:00:00Z","ends_at":"2027-04-08T11:00:00Z"}]', 'outro')$q$, pg_temp.f('c'), pg_temp.f('pro_medico')), 'INVALID_BLOCK');
  perform pg_temp.chk('atômico', public.ag_calendar_extras(pg_temp.f('c'), '2027-04-01', '2027-04-30')->'blocks' = '[]'::jsonb);

  -- lembrete = tarefa da secretaria
  v_id2 := public.ag_save_reminder(pg_temp.f('c'), null, 'Ligar', t0, v_id, pg_temp.f('pro_medico'));
  j := public.ag_calendar_extras(pg_temp.f('c'), t0 - interval '1 day', t0 + interval '1 day')->'reminders';
  perform pg_temp.chk('lembrete com paciente no calendário', j->0->>'patient_name' = 'João Ávila' and (j->0->>'starts_at')::timestamptz = t0, j::text);
  perform public.ag_save_reminder(pg_temp.f('c'), v_id2, 'Ligar de novo', t0 + interval '2 days', null, null);
  j := public.ag_calendar_extras(pg_temp.f('c'), t0 - interval '1 day', t0 + interval '3 days')->'reminders';
  perform pg_temp.chk('edita sem paciente', jsonb_array_length(j) = 1 and j->0->>'title' = 'Ligar de novo' and j->0->>'patient_id' is null, j::text);
  perform pg_temp.denied('paciente de outra clínica', '42501', format($q$select public.ag_save_reminder(%L, null, 'x', now(), %L)$q$, pg_temp.f('c2'), v_id));
  perform pg_temp.as_user('other');
  perform pg_temp.denied('outra clínica não apaga', '42501', format($q$select public.ag_delete_reminder(%L)$q$, v_id2));
  perform pg_temp.denied('nem edita pela própria clínica', 'P0002', format($q$select public.ag_save_reminder(%L, %L, 'x', now())$q$, pg_temp.f('c2'), v_id2));
  perform pg_temp.as_user('recep');
  perform public.ag_delete_reminder(v_id2);
  perform pg_temp.chk('apaga', public.ag_calendar_extras(pg_temp.f('c'), t0 - interval '1 day', t0 + interval '3 days')->'reminders' = '[]'::jsonb);
  perform pg_temp.su();

  -- contato na ficha
  perform pg_temp.as_user('owner');
  r := public.save_patient_registration(v_id, 'João Ávila', (select email from public.profiles p join public.patients pt on pt.profile_id = p.id where pt.id = v_id),
    p_phone => '(92) 98888-7777', p_cpf => '529.982.247-25', p_postal_code => '69000-000', p_address => ' Rua A, 10 ');
  perform pg_temp.chk('ficha grava o contato', (select phone = '(92) 98888-7777' and phone_key = '92988887777' and cpf = '52998224725' and postal_code = '69000000' and address = 'Rua A, 10' from public.patients where id = v_id), r::text);
  perform pg_temp.chk('diz o que mudou', r->'changed_fields' @> '["phone","cpf"]', r::text);
  perform pg_temp.chk('auditoria só com nomes dos campos', exists (select 1 from public.patient_registration_events where patient_id = v_id and 'phone' = any(changed_fields)));
  perform pg_temp.chk('importação compara com a ficha', (select k->>'phone_key' = '92988887777' and k->>'cpf_key' = '52998224725' from jsonb_array_elements(public.patient_import_dedupe_keys(pg_temp.f('c'))) k where k->>'patient_id' = v_id::text));
  perform pg_temp.denied('CPF inválido desfaz tudo', '22023', format($q$select public.save_patient_registration(%L, 'Outro Nome', p_cpf => '11111111111')$q$, v_id));
  perform pg_temp.denied('telefone sem DDD', '22023', format($q$select public.save_patient_registration(%L, 'Outro Nome', p_phone => '9888')$q$, v_id));
  perform pg_temp.chk('nome não mudou', (select p.full_name = 'João Ávila' from public.profiles p join public.patients pt on pt.profile_id = p.id where pt.id = v_id));
  foreach kk in array array['recep','medico','fin','other'] loop
    perform pg_temp.as_user(kk);
    perform pg_temp.denied('só administrador edita (' || kk || ')', '42501', format($q$select public.save_patient_registration(%L, 'X Y', p_phone => '92911112222')$q$, v_id));
  end loop;
  perform pg_temp.su();
  perform pg_temp.chk('linha da planilha bate por telefone e CPF', (select array_agg(m.reason order by m.reason) from private.import_dup_matches(pg_temp.f('c'), null, '52998224725', '92988887777', null, null) m where m.patient_id = v_id) = array['cpf','telefone']);
  perform pg_temp.chk('outra clínica não bate', not exists (select 1 from private.import_dup_matches(pg_temp.f('c2'), null, '52998224725', '92988887777', null, null)));

  -- telefone dos próximos: importação e pedido conferido
  insert into public.patient_import_origin values (pg_temp.f('pac'), pg_temp.f('c'), '(92) 3333-4444', '9233334444', '11144477735');
  perform pg_temp.chk('importação preenche o CPF vazio', (select cpf from public.patients where id = pg_temp.f('pac')) = '11144477735');
  perform pg_temp.chk('importação preenche o telefone vazio', (select phone_key from public.patients where id = pg_temp.f('pac')) = '9233334444');
  update public.profiles set full_name = 'Paciente removido', status = 'inactive' where id = pg_temp.f('prof_pac');
  perform pg_temp.chk('anonimização apaga o contato', (select phone is null and phone_key is null from public.patients where id = pg_temp.f('pac')));
end $t$;
select name, detail from tr where not ok;
select count(*), count(*) filter (where not ok) from tr;
rollback;
