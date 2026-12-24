-- Prova SQL do cartão #3428 E4: blocos de exames salvos. Dados 100% sintéticos.
-- Uso: scripts/c3428e4-sql-proof.sh (cria o cluster/banco local, aplica tudo, roda este arquivo e apaga tudo).
-- Roda dentro de begin ... rollback; a última consulta lista as asserções (ok=false = falha).
begin;
create temp table tr (n serial, name text, ok boolean, detail text);
create temp table fx (k text primary key, v uuid);
grant all on tr, fx to authenticated, service_role, anon; grant usage, select on sequence tr_n_seq to authenticated, service_role, anon;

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
-- abre sessão como o usuário atual e devolve o id
create function pg_temp.open(p_type text, p_patient text default 'pat', p_enc text default null, p_appt text default null) returns uuid language sql as $$
  select (public.doc_open_session(pg_temp.f('c'), pg_temp.f(p_patient), p_type, case when p_enc is null then null else pg_temp.f(p_enc) end,
                                  case when p_appt is null then null else pg_temp.f(p_appt) end)->>'session_id')::uuid $$;
create function pg_temp.rx_items() returns jsonb language sql as $$
  select '[{"name":"Semaglutida 1 mg/mL","dose":"0,25 mg","posology":"1 aplicação por semana","quantity":"1 caneta"}]'::jsonb $$;
grant execute on function pg_temp.chk(text, boolean, text), pg_temp.f(text), pg_temp.as_user(text), pg_temp.su(), pg_temp.expect(text, text, text, text),
  pg_temp.open(text, text, text, text), pg_temp.rx_items() to public;

-- ---------- Fixture (nomes e dados fictícios) ----------
do $t$
declare c uuid; c2 uuid; k text; pid uuid; pro uuid;
begin
  foreach k in array array['owner','pro','pro2','gestor','fin','recep','estoq','other'] loop
    insert into public.profiles (auth_user_id, full_name) values (gen_random_uuid(), 'Fulano ' || k) returning id into pid;
    insert into fx values ('prof_' || k, pid);
  end loop;
  insert into public.clinics (name, owner_profile_id) values ('Clínica Fictícia A', pg_temp.f('prof_owner')) returning id into c;
  insert into public.clinics (name, owner_profile_id) values ('Clínica Fictícia B', pg_temp.f('prof_other')) returning id into c2;
  insert into fx values ('c', c), ('c2', c2);
  insert into public.professionals (profile_id, clinic_id, clinic_role, type) values (pg_temp.f('prof_owner'), c, 'admin', 'other') returning id into pro; insert into fx values ('pro_owner', pro);
  insert into public.professionals (profile_id, clinic_id, type, registry_number) values (pg_temp.f('prof_pro'), c, 'physician', 'CRM-SP 000001') returning id into pro; insert into fx values ('pro_pro', pro);
  insert into public.professionals (profile_id, clinic_id, type, registry_number) values (pg_temp.f('prof_pro2'), c, 'physician', 'CRM-SP 000002') returning id into pro; insert into fx values ('pro_pro2', pro);
  foreach k in array array['gestor','fin','recep','estoq'] loop
    insert into public.professionals (profile_id, clinic_id, type) values (pg_temp.f('prof_' || k), c, 'other') returning id into pro; insert into fx values ('pro_' || k, pro);
  end loop;
  insert into public.professionals (profile_id, clinic_id, clinic_role, type) values (pg_temp.f('prof_other'), c2, 'admin', 'other') returning id into pro; insert into fx values ('pro_other', pro);
  insert into public.clinic_staff_roles (clinic_id, professional_id, role) values
    (c, pg_temp.f('pro_gestor'), 'gestor'), (c, pg_temp.f('pro_fin'), 'financeiro'), (c, pg_temp.f('pro_recep'), 'recepcao'), (c, pg_temp.f('pro_estoq'), 'estoquista');
end $t$;

-- ---------- Blocos ----------
do $t$
declare v_plat uuid; v_meu uuid; v_pack uuid; v_inst uuid; j jsonb;
begin
  select id into v_plat from public.exam_request_templates where clinic_id is null order by title limit 1;
  perform pg_temp.as_user('pro');
  v_meu := public.exam_template_save(null, 'personal', 'Meu Holter', 'Holter 24 h', '', 'Base.', '[]', '[]');
  j := jsonb_build_array(jsonb_build_object('kind','modelo','template_id',v_plat,'justification','DADO DO PACIENTE'), jsonb_build_object('kind','modelo','template_id',v_meu),
         jsonb_build_object('kind','lab','name','TSH'), jsonb_build_object('kind','lab','name',' tsh '), jsonb_build_object('kind','avulso','name','Tomografia   de tórax'));
  v_pack := public.exam_pack_save(null, 'personal', 'Check-up', j);
  perform pg_temp.chk('B1 salva e lista só para quem salvou', (select count(*) from public.exam_pack_list() where id = v_pack and can_edit) = 1);
  perform pg_temp.chk('B2 tira repetido e normaliza espaço', (select jsonb_array_length(items) = 4 and items -> 3 ->> 'name' = 'Tomografia de tórax' from public.exam_pack_list() where id = v_pack));
  perform pg_temp.chk('B3 não guarda justificativa nem campo extra', (select items::text not like '%PACIENTE%' and items::text not like '%justification%' from public.exam_pack_list() where id = v_pack));
  perform pg_temp.expect('B4 nome repetido', '23505', format('select public.exam_pack_save(null, %L, %L, %L)', 'personal', 'check-up', j));
  perform pg_temp.expect('B5 bloco vazio', '22023', $q$select public.exam_pack_save(null, 'personal', 'Vazio', '[]')$q$);
  perform pg_temp.expect('B6 tipo desconhecido', '22023', $q$select public.exam_pack_save(null, 'personal', 'X', '[{"kind":"outro","name":"a"}]')$q$);
  perform pg_temp.expect('B7 modelo inexistente', 'P0002', format('select public.exam_pack_save(null, %L, %L, %L)', 'personal', 'Y', jsonb_build_array(jsonb_build_object('kind','modelo','template_id',gen_random_uuid()))));
  perform pg_temp.expect('B8 mais de 15 exames', '22023', format('select public.exam_pack_save(null, %L, %L, %L)', 'personal', 'Z', (select jsonb_agg(jsonb_build_object('kind','avulso','name','Exame '||g)) from generate_series(1,16) g)));
  perform pg_temp.chk('B9 20 laboratoriais contam como 1', public.exam_pack_save(null, 'personal', 'Labs', (select jsonb_agg(jsonb_build_object('kind','lab','name','Lab '||g)) from generate_series(1,20) g)) is not null);
  perform pg_temp.expect('B10 profissional comum não cria bloco da clínica', '42501', $q$select public.exam_pack_save(null, 'institutional', 'Da clínica', '[{"kind":"lab","name":"TSH"}]')$q$);
  perform pg_temp.expect('B11 sem escrita direta na tabela', '42501', 'delete from public.exam_request_packs');
  perform pg_temp.su(); perform pg_temp.as_user('pro2');
  perform pg_temp.chk('B12 colega não vê bloco pessoal', (select count(*) from public.exam_pack_list()) = 0 and (select count(*) from public.exam_request_packs) = 0);
  perform pg_temp.expect('B13 colega não arquiva', 'P0002', format('select public.exam_pack_archive(%L)', v_pack));
  perform pg_temp.expect('B14 colega não usa modelo pessoal alheio', 'P0002', format('select public.exam_pack_save(null, %L, %L, %L)', 'personal', 'W', jsonb_build_array(jsonb_build_object('kind','modelo','template_id',v_meu))));
  perform pg_temp.su(); perform pg_temp.as_user('owner');
  v_inst := public.exam_pack_save(null, 'institutional', 'Da clínica', '[{"kind":"lab","name":"TSH"}]');
  perform pg_temp.su(); perform pg_temp.as_user('pro2');
  perform pg_temp.chk('B15 colega usa o da clínica, sem editar', (select count(*) from public.exam_pack_list() where id = v_inst and not can_edit) = 1);
  perform pg_temp.expect('B21 colega não arquiva o bloco da clínica', '42501', format('select public.exam_pack_archive(%L)', v_inst));
  perform pg_temp.expect('B22 colega não altera o bloco da clínica', '42501', format('select public.exam_pack_save(%L, %L, %L, %L)', v_inst, 'institutional', 'Trocado', '[{"kind":"lab","name":"TSH"}]'));
  perform pg_temp.su(); perform pg_temp.as_user('recep');
  perform pg_temp.chk('B16 recepção não vê bloco nenhum', (select count(*) from public.exam_pack_list()) = 0);
  perform pg_temp.su(); perform pg_temp.as_user('other');
  perform pg_temp.chk('B17 outra clínica não vê nada', (select count(*) from public.exam_pack_list()) = 0 and (select count(*) from public.exam_request_packs) = 0);
  perform pg_temp.expect('B18 outra clínica não arquiva', 'P0002', format('select public.exam_pack_archive(%L)', v_inst));
  perform pg_temp.su(); perform pg_temp.as_user('pro');
  perform public.exam_pack_archive(v_pack);
  perform pg_temp.chk('B19 arquivado some da lista', not exists (select 1 from public.exam_pack_list() where id = v_pack));
  perform public.exam_pack_archive(v_pack, false);
  perform pg_temp.chk('B20 restaurado volta inteiro', (select jsonb_array_length(items) from public.exam_pack_list() where id = v_pack) = 4);
  perform pg_temp.su();
end $t$;
-- forma do PDF do pedido (D300): quem abre o documento guarda e troca; recepção e outra clínica não
do $t$
declare v_doc uuid; v_pid uuid; v_pat uuid;
begin
  insert into public.profiles (full_name) values ('Paciente Fictício') returning id into v_pid;
  insert into public.patients (profile_id, clinic_id, birth_date) values (v_pid, pg_temp.f('c'), date '1990-05-17') returning id into v_pat; insert into fx values ('pat', v_pat);
  insert into public.care_team values (v_pat, pg_temp.f('prof_pro'));
  perform pg_temp.as_user('pro');
  v_doc := (public.exam_request_issue(pg_temp.f('pat'), null, '[{"title":"ECG QA","requests":"ECG","justification":"Acompanhamento.","cids":[],"orientations":[]},{"title":"Eco QA","requests":"Eco","justification":"Acompanhamento.","cids":[],"orientations":[]}]'::jsonb) ->> 'document_id')::uuid;
  perform public.doc_exam_layout_set(v_doc, 'together');
  perform pg_temp.chk('L1 guarda a forma', (select layout from public.clinical_document_exam_layouts where document_id = v_doc) = 'together');
  perform public.doc_exam_layout_set(v_doc, 'separate');
  perform pg_temp.chk('L2 troca sem duplicar', (select string_agg(layout, ',') from public.clinical_document_exam_layouts where document_id = v_doc) = 'separate');
  perform pg_temp.expect('L3 forma inválida', '22023', format('select public.doc_exam_layout_set(%L, %L)', v_doc, 'x'));
  perform pg_temp.expect('L4 escrita direta barrada', '42501', format('update public.clinical_document_exam_layouts set layout = %L where document_id = %L', 'together', v_doc));
  perform pg_temp.su(); perform pg_temp.as_user('recep');
  perform pg_temp.chk('L5 recepção não lê', (select count(*) from public.clinical_document_exam_layouts) = 0);
  perform pg_temp.expect('L6 recepção não troca', '42501', format('select public.doc_exam_layout_set(%L, %L)', v_doc, 'together'));
  perform pg_temp.su(); perform pg_temp.as_user('other');
  perform pg_temp.chk('L7 outra clínica não lê', (select count(*) from public.clinical_document_exam_layouts) = 0);
  perform pg_temp.expect('L8 outra clínica não troca', '42501', format('select public.doc_exam_layout_set(%L, %L)', v_doc, 'together'));
  perform pg_temp.su();
end $t$;
select n, name, 'FALHA', detail from tr where not ok order by n;
select count(*), count(*) filter (where not ok) from tr;
rollback;
