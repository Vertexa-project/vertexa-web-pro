-- Prova SQL da parte 4 do redesign (importar/exportar pacientes) num Postgres LOCAL descartável. Uso: scripts/p4-sql-proof.sh
-- Roda dentro de begin ... rollback; a última consulta lista as asserções (ok=false = falha).
begin;
create temp table tr (n serial, name text, ok boolean, detail text);
create temp table fx (k text primary key, v uuid);
grant all on tr, fx to authenticated; grant usage, select on sequence tr_n_seq to authenticated;
create function pg_temp.chk(p_name text, p_ok boolean, p_detail text default null) returns void language sql as
$$ insert into tr(name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.f(p_k text) returns uuid language sql as $$ select v from fx where k = p_k $$;
create function pg_temp.as_user(p_k text) returns void language plpgsql as $$
begin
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
  insert into tr(name, ok, detail) values (p_name, v_state = p_state and (p_msg is null or v_msg like '%' || p_msg || '%'), v_state || ' ' || v_msg);
end $$;

-- fixture: clínica A (dono = admin; Gestor; Recepção), clínica B (outro dono)
do $t$
declare pa uuid; pg uuid; pr uuid; pb uuid; ca uuid; cb uuid; prog uuid; prr uuid;
begin
  insert into public.profiles (auth_user_id, full_name, status) values (gen_random_uuid(), 'Admin A', 'active') returning id into pa;
  insert into public.profiles (auth_user_id, full_name, status) values (gen_random_uuid(), 'Gestora A', 'active') returning id into pg;
  insert into public.profiles (auth_user_id, full_name, status) values (gen_random_uuid(), 'Recepção A', 'active') returning id into pr;
  insert into public.profiles (auth_user_id, full_name, status) values (gen_random_uuid(), 'Admin B', 'active') returning id into pb;
  insert into public.clinics (name, owner_profile_id) values ('Clínica A', pa) returning id into ca;
  insert into public.clinics (name, owner_profile_id) values ('Clínica B', pb) returning id into cb;
  insert into public.professionals (profile_id, clinic_id) values (pg, ca) returning id into prog;
  insert into public.professionals (profile_id, clinic_id) values (pr, ca) returning id into prr;
  insert into public.clinic_staff_roles (clinic_id, professional_id, role) values (ca, prog, 'gestor'), (ca, prr, 'recepcao');
  insert into fx values ('prof_admin', pa), ('prof_gestor', pg), ('prof_recep', pr), ('prof_outro', pb), ('ca', ca), ('cb', cb);
end $t$;


do $t$
declare ca uuid := pg_temp.f('ca'); cb uuid := pg_temp.f('cb'); r jsonb; v_n integer; v_b1 uuid; v_pid uuid; v_pid2 uuid; v_pid3 uuid;
begin
  -- CPF válido/ inválido
  perform pg_temp.chk('C1 cpf_is_valid: válido, dígito errado, repetido, curto',
    private.cpf_is_valid('52998224725') and not private.cpf_is_valid('52998224726') and not private.cpf_is_valid('11111111111') and not private.cpf_is_valid('123') and not private.cpf_is_valid(null), null);

  perform pg_temp.as_user('admin');
  r := public.import_patients(ca, 'doctoralia.csv', '[
    {"line":2,"name":"Ana Doc","email":"ana.doc@x.com","phone":"(17) 99812-3344","birth_date":"1990-05-10","cpf":"52998224725","sex":"feminino"},
    {"line":3,"name":"Bia Doc","email":"bia.doc@x.com"},
    {"line":4,"name":"Caio CPF Ruim","cpf":"52998224726"},
    {"line":5,"name":"Davi CPF Repetido","cpf":"529.982.247-25"},
    {"line":6,"name":"Edu Novo","cpf":"39053344705"}]'::jsonb);
  perform pg_temp.su();
  v_b1 := (r->>'batch_id')::uuid;
  perform pg_temp.chk('I1 lote 1: 3 criados (Ana, Bia, Edu), 1 duplicado por CPF no arquivo, 1 CPF inválido',
    (r->>'imported')::int = 3 and (r->>'duplicates')::int = 1 and (r->>'errors')::int = 1
    and (select x->>'reason' from jsonb_array_elements(r->'results') x where (x->>'line')::int = 5) = 'cpf'
    and (select x->>'reason' from jsonb_array_elements(r->'results') x where (x->>'line')::int = 4) = 'cpf_invalido', r::text);
  perform pg_temp.chk('I2 CPF guardado só com dígitos na origem, created = true',
    exists (select 1 from public.patient_import_origin where clinic_id = ca and cpf_key = '52998224725' and created), null);
  perform pg_temp.as_user('admin');
  perform pg_temp.chk('K1 chaves de duplicado trazem patient_id e cpf_key',
    (select count(*) from jsonb_array_elements(public.patient_import_dedupe_keys(ca)) k where k->>'patient_id' is not null) = 3
    and exists (select 1 from jsonb_array_elements(public.patient_import_dedupe_keys(ca)) k where k->>'cpf_key' = '52998224725'), null);
  perform pg_temp.su();

  -- duplicado na base: CPF (outro nome/e-mail) e e-mail
  perform pg_temp.as_user('admin');
  r := public.import_patients(ca, 'lote2.csv', '[
    {"line":2,"name":"Outra Ana","email":"outra@x.com","cpf":"52998224725"},
    {"line":3,"name":"Bia Doc","email":"BIA.DOC@x.com"},
    {"line":4,"name":"Forçar CPF","cpf":"52998224725","force":true}]'::jsonb);
  perform pg_temp.su();
  perform pg_temp.chk('D1 duplicado por CPF e por e-mail na base ficam de fora; force não libera CPF',
    (r->>'imported')::int = 0 and (r->>'duplicates')::int = 3
    and (select array_agg(x->>'reason' order by (x->>'line')::int) from jsonb_array_elements(r->'results') x) = array['cpf','email','cpf'], r::text);

  -- ATUALIZAR: completa só o vazio, não troca o preenchido, registra a trilha, não cria
  select id into v_pid from public.patients where clinic_id = ca and profile_id = (select id from public.profiles where email = 'bia.doc@x.com');
  select id into v_pid2 from public.patients where clinic_id = ca and profile_id = (select id from public.profiles where email = 'ana.doc@x.com');
  select count(*) into v_n from public.patients where clinic_id = ca;
  perform pg_temp.as_user('admin');
  r := public.import_patients(ca, 'atualiza.csv', jsonb_build_array(
    jsonb_build_object('line',2,'name','Bia Doc','email','bia.doc@x.com','birth_date','1991-02-03','sex','feminino','goal','Hipertrofia','height_cm',168,'phone','(17) 98888-7777','cpf','390.533.447-05','update_patient_id',v_pid),
    jsonb_build_object('line',3,'name','Ana Doc','email','ana.doc@x.com','birth_date','2000-01-01','sex','masculino','goal','Outra meta','update_patient_id',v_pid2)));
  perform pg_temp.su();
  perform pg_temp.chk('U1 CPF com pontuação é normalizado para dígitos e as duas linhas atualizam', (r->>'updated')::int = 2 and (r->>'errors')::int = 0
    and exists (select 1 from public.patient_import_origin where patient_id = v_pid and cpf_key = '39053344705'), r::text);
  perform pg_temp.as_user('admin');
  r := public.import_patients(ca, 'cpf_ruim.csv', jsonb_build_array(jsonb_build_object('line',2,'name','Bia Doc','email','bia.doc@x.com','cpf','39053344706','update_patient_id',v_pid)));
  perform pg_temp.su();
  perform pg_temp.chk('U1b CPF inválido no servidor barra a linha de atualização', (r->>'updated')::int = 0 and r->'results'->0->>'reason' = 'cpf_invalido', r::text);
  perform pg_temp.as_user('admin');
  r := public.import_patients(ca, 'atualiza2.csv', jsonb_build_array(
    jsonb_build_object('line',2,'name','Bia Doc','email','bia.doc@x.com','birth_date','1991-02-03','sex','feminino','goal','Hipertrofia','height_cm',168,'phone','(17) 98888-7777','update_patient_id',v_pid)));
  perform pg_temp.su();
  perform pg_temp.chk('U2 atualizar completa nascimento, sexo, objetivo, altura e telefone; não cria paciente',
    (r->>'updated')::int = 1 and (r->>'imported')::int = 0
    and (select birth_date = '1991-02-03' and sex = 'feminino' and goal = 'Hipertrofia' and height_cm = 168 from public.patients where id = v_pid)
    and (select count(*) from public.patients where clinic_id = ca) = v_n
    and exists (select 1 from public.patient_import_origin where patient_id = v_pid and phone_key = '17988887777'), r::text);
  perform pg_temp.as_user('admin');
  r := public.import_patients(ca, 'atualiza3.csv', jsonb_build_array(
    jsonb_build_object('line',2,'name','Ana Doc','email','ana.doc@x.com','birth_date','2000-01-01','sex','masculino','goal','Outra meta','update_patient_id',v_pid2)));
  perform pg_temp.su();
  perform pg_temp.chk('U3 atualizar NUNCA troca o que já está preenchido (Ana mantém 1990-05-10 e feminino)',
    (select birth_date = '1990-05-10' and sex = 'feminino' from public.patients where id = v_pid2), r::text);
  perform pg_temp.chk('U4 trilha de edição registra só os campos preenchidos (sem valores)',
    exists (select 1 from public.patient_registration_events where patient_id = v_pid and changed_fields @> array['birth_date','sex','goal','height_cm','phone'] and not email_changed), null);
  perform pg_temp.as_user('admin');
  r := public.import_patients(ca, 'atualiza4.csv', jsonb_build_array(
    jsonb_build_object('line',2,'name','Quem Sou Eu','email','ninguem@x.com','update_patient_id',v_pid),
    jsonb_build_object('line',3,'name','Outra','email','bia.doc@x.com','update_patient_id',gen_random_uuid())));
  perform pg_temp.su();
  perform pg_temp.chk('U5 atualizar só vale se a linha bate com aquele paciente (senão erro, nada muda)',
    (r->>'updated')::int = 0 and (r->>'errors')::int = 2
    and (select array_agg(x->>'reason') from jsonb_array_elements(r->'results') x) = array['atualizar_sem_correspondencia','atualizar_sem_correspondencia'], r::text);
  perform pg_temp.su();
  perform pg_temp.as_user('outro');
  perform pg_temp.expect('U6 admin de outra clínica não importa/atualiza na clínica A', '42501',
    format($q$ select public.import_patients(%L, 'x.csv', jsonb_build_array(jsonb_build_object('line',2,'name','Bia Doc','update_patient_id', %L))) $q$, ca, v_pid));
  perform pg_temp.su();

  -- DESFAZER LOTE
  select count(*) into v_n from public.patients where clinic_id = ca;
  perform pg_temp.as_user('gestor');
  perform pg_temp.expect('Z1 Gestor (não admin) não desfaz lote', '42501', format($q$ select public.undo_patient_import_batch(%L, %L) $q$, ca, v_b1));
  perform pg_temp.su();
  perform pg_temp.as_user('outro');
  perform pg_temp.expect('Z2 admin de outra clínica não desfaz lote da clínica A', '42501', format($q$ select public.undo_patient_import_batch(%L, %L) $q$, ca, v_b1));
  perform pg_temp.expect('Z3 lote inexistente na própria clínica = BATCH_NOT_FOUND', 'P0002', format($q$ select public.undo_patient_import_batch(%L, %L) $q$, cb, v_b1));
  perform pg_temp.su();
  -- Ana (do lote 1) ganha peso: tem atividade, não pode ser apagada
  insert into public.weight_logs (patient_id, weight_kg) values (v_pid2, 70);
  perform pg_temp.as_user('admin');
  r := public.undo_patient_import_batch(ca, v_b1);
  perform pg_temp.su();
  perform pg_temp.chk('Z4 desfazer: Bia e Edu (sem uso) saem; Ana (com peso) fica e vem listada com o motivo',
    (r->>'removed')::int = 2 and (r->>'kept')::int = 1
    and (r->'kept_details'->0->>'patient_id')::uuid = v_pid2 and r->'kept_details'->0->>'reason' = 'PATIENT_DELETE_HAS_CLINICAL_DATA', r::text);
  perform pg_temp.chk('Z5 só os do lote saíram: Ana fica, ninguém mais mexido',
    (select count(*) from public.patients where clinic_id = ca) = v_n - 2 and exists (select 1 from public.patients where id = v_pid2), null);
  perform pg_temp.chk('Z6 lote com paciente que ficou não é marcado como desfeito; contagem registrada',
    (select undone_at is null and undone_count = 2 from public.patient_import_batches where id = v_b1), null);
  delete from public.weight_logs where patient_id = v_pid2;
  perform pg_temp.as_user('admin');
  r := public.undo_patient_import_batch(ca, v_b1);
  perform pg_temp.su();
  perform pg_temp.chk('Z7 repetir depois que a atividade some remove o resto e marca o lote como desfeito',
    (r->>'removed')::int = 1 and (r->>'kept')::int = 0 and (select undone_at is not null and undone_count = 3 and undone_by is not null from public.patient_import_batches where id = v_b1), r::text);
  perform pg_temp.as_user('admin');
  perform pg_temp.expect('Z8 lote já desfeito não desfaz de novo', '55000', format($q$ select public.undo_patient_import_batch(%L, %L) $q$, ca, v_b1));
  perform pg_temp.su();
  -- Z9: paciente que já existia (cadastro manual) e só foi completado por um lote NUNCA é apagado ao desfazer esse lote
  perform pg_temp.as_user('admin');
  v_pid3 := public.create_patient(ca, 'Cadastro Manual', 'manual@x.com');
  r := public.import_patients(ca, 'completa_manual.csv', jsonb_build_array(
    jsonb_build_object('line',2,'name','Cadastro Manual','email','manual@x.com','phone','(17) 97777-6666','update_patient_id',v_pid3)));
  v_b1 := (r->>'batch_id')::uuid;
  perform pg_temp.chk('Z9a o lote só atualizou (created = false, telefone guardado)',
    (r->>'updated')::int = 1 and exists (select 1 from public.patient_import_origin where patient_id = v_pid3 and not created and phone_key = '17977776666'), r::text);
  r := public.undo_patient_import_batch(ca, v_b1);
  perform pg_temp.su();
  perform pg_temp.chk('Z9b desfazer o lote que só atualizou não apaga o cadastro manual', (r->>'removed')::int = 0 and exists (select 1 from public.patients where id = v_pid3), r::text);
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
