-- Prova SQL do cartão #2660 E3: modelos de pedido de exame (Vertexa, clínica, pessoal), emissão do pedido como documento clínico + fila de exames. Dados 100% sintéticos.
-- Uso: scripts/c2660-e3-sql-proof.sh (cria o cluster/banco local, aplica tudo, roda este arquivo e apaga tudo).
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
declare c uuid; c2 uuid; k text; pid uuid; pro uuid; v_pat uuid; v_pat2 uuid; v_patb uuid; v_svc uuid; v_unit uuid; v_enc uuid; v_enc2 uuid; v_appt uuid; v_id uuid;
begin
  foreach k in array array['owner','pro','pronoreg','pro2','gestor','fin','recep','estoq','other','patu','patu2'] loop
    insert into public.profiles (auth_user_id, full_name) values (gen_random_uuid(), 'Fulano ' || k) returning id into pid;
    insert into fx values ('prof_' || k, pid);
  end loop;
  insert into public.clinics (name, owner_profile_id) values ('Clínica Fictícia A', pg_temp.f('prof_owner')) returning id into c;
  insert into public.clinics (name, owner_profile_id) values ('Clínica Fictícia B', pg_temp.f('prof_other')) returning id into c2;
  insert into fx values ('c', c), ('c2', c2);
  insert into public.professionals (profile_id, clinic_id, clinic_role, type) values (pg_temp.f('prof_owner'), c, 'admin', 'other') returning id into pro; insert into fx values ('pro_owner', pro);
  insert into public.professionals (profile_id, clinic_id, type, registry_number, specialty) values (pg_temp.f('prof_pro'), c, 'nutritionist', 'CRN-3 000001', 'Nutrição clínica') returning id into pro; insert into fx values ('pro_pro', pro);
  insert into public.professionals (profile_id, clinic_id, type, registry_number) values (pg_temp.f('prof_pronoreg'), c, 'nutritionist', null) returning id into pro; insert into fx values ('pro_pronoreg', pro);
  insert into public.professionals (profile_id, clinic_id, type, registry_number) values (pg_temp.f('prof_pro2'), c, 'physician', 'CRM-SP 000002') returning id into pro; insert into fx values ('pro_pro2', pro);
  foreach k in array array['gestor','fin','recep','estoq'] loop
    insert into public.professionals (profile_id, clinic_id, type) values (pg_temp.f('prof_' || k), c, 'other') returning id into pro; insert into fx values ('pro_' || k, pro);
  end loop;
  insert into public.professionals (profile_id, clinic_id, clinic_role, type) values (pg_temp.f('prof_other'), c2, 'admin', 'other');
  insert into public.clinic_staff_roles (clinic_id, professional_id, role) values
    (c, pg_temp.f('pro_gestor'), 'gestor'), (c, pg_temp.f('pro_fin'), 'financeiro'), (c, pg_temp.f('pro_recep'), 'recepcao'), (c, pg_temp.f('pro_estoq'), 'estoquista');
  -- pacientes: pat e pat2 da clínica A (pro e pronoreg atendem pat; pro2 atende pat2), patb da clínica B; patu = conta do paciente 'pat'
  insert into public.patients (profile_id, clinic_id, birth_date) values (pg_temp.f('prof_patu'), c, date '1990-05-17') returning id into v_pat; insert into fx values ('pat', v_pat);
  insert into public.patients (profile_id, clinic_id, birth_date) values (pg_temp.f('prof_patu2'), c, date '1985-01-02') returning id into v_pat2; insert into fx values ('pat2', v_pat2);
  insert into public.profiles (full_name) values ('Paciente B') returning id into pid;
  insert into public.patients (profile_id, clinic_id) values (pid, c2) returning id into v_patb; insert into fx values ('patb', v_patb);
  insert into public.care_team values (v_pat, pg_temp.f('prof_pro')), (v_pat, pg_temp.f('prof_pronoreg')), (v_pat2, pg_temp.f('prof_pro2'));
  -- atendimento clínico (consulta) e atendimento do financeiro
  insert into public.clinical_encounters (clinic_id, patient_id, professional_id) values (c, v_pat, pg_temp.f('pro_pro')) returning id into v_enc; insert into fx values ('enc', v_enc);
  insert into public.clinical_encounters (clinic_id, patient_id, professional_id) values (c, v_pat2, pg_temp.f('pro_pro2')) returning id into v_enc2; insert into fx values ('enc2', v_enc2);
  select id into v_unit from public.clinic_units where clinic_id = c and is_primary;
  insert into public.fin_services (clinic_id, name, category, default_price_cents) values (c, 'Consulta', 'consulta', 10000) returning id into v_svc;
  insert into public.fin_appointments (clinic_id, unit_id, patient_id, service_id, service_name, performed_on, encounter_id) values (c, v_unit, v_pat, v_svc, 'Consulta', current_date, v_enc) returning id into v_appt; insert into fx values ('appt', v_appt);
  -- estoque da clínica (para a sugestão): medicamento, material e item de outra clínica
  insert into public.stock_items (clinic_id, name, category, item_type, purchase_unit, stock_unit, consumption_unit, lot_control) values (c, 'Semaglutida', 'caneta', 'medication', 'un', 'caneta', 'dose', true) returning id into v_id; insert into fx values ('it_sema', v_id);
  insert into public.stock_items (clinic_id, name, category, item_type, purchase_unit, stock_unit, consumption_unit) values (c, 'Dipirona gotas', 'mat', 'consumable', 'un', 'un', 'un') returning id into v_id; insert into fx values ('it_dip', v_id);
  insert into public.stock_items (clinic_id, name, category, item_type, purchase_unit, stock_unit, consumption_unit, lot_control) values (c2, 'Tirzepatida', 'caneta', 'medication', 'un', 'un', 'un', true);
end $t$;

create function pg_temp.blk(p_title text, p_just text default 'Paciente em acompanhamento clínico para avaliação do risco cardiometabólico.') returns jsonb language sql as $$
  select jsonb_build_object('template_id', null, 'title', p_title, 'requests', 'Solicito ' || p_title || '.', 'justification', p_just,
    'cids', jsonb_build_array(jsonb_build_object('code', 'Z13.6', 'label', 'Rastreamento cardiovascular')), 'orientations', jsonb_build_array('Jejum de 8 horas.', 'Levar exames anteriores.')) $$;
grant execute on function pg_temp.blk(text, text) to public;

-- ---------- A. Semente e leitura ----------
do $t$
declare n int; v_bad int; v_ok boolean;
begin
  perform pg_temp.as_user('pro');
  select count(*) into n from public.exam_template_list(false) where origin = 'plataforma';
  perform pg_temp.chk('A1 profissional vê os modelos Vertexa da semente (11)', n = 11, n::text);
  select count(*) into v_bad from public.exam_template_list(false) l
   where (l.title || l.requests || l.base_justification || l.cids::text || l.orientations::text) ~* '(djeimyson|soares|santiago|272043|10\.664|6\.211|CRM[ -:]*[0-9])';
  perform pg_temp.chk('A2 semente sem nome de paciente nem registro profissional', v_bad = 0, v_bad::text);
  select bool_and(not can_edit) into v_ok from public.exam_template_list(false) where origin = 'plataforma';
  perform pg_temp.chk('A3 modelo Vertexa é só leitura (can_edit falso)', v_ok, null);
  select count(*) into n from public.exam_template_list(false) l where l.title = 'MAPA de 24 horas' and jsonb_array_length(l.cids) = 2 and jsonb_array_length(l.orientations) = 8 and l.base_justification <> '';
  perform pg_temp.chk('A4 MAPA vem com 2 CIDs, 8 orientações e justificativa base', n = 1, n::text);
  perform pg_temp.as_user('recep'); select count(*) into n from public.exam_template_list(false); perform pg_temp.chk('A5 Recepção não lê modelos', n = 0, n::text);
  perform pg_temp.as_user('fin'); select count(*) into n from public.exam_template_list(false); perform pg_temp.chk('A6 Financeiro não lê modelos', n = 0, n::text);
  perform pg_temp.as_user('estoq'); select count(*) into n from public.exam_template_list(false); perform pg_temp.chk('A7 Estoque não lê modelos', n = 0, n::text);
  perform pg_temp.as_user('recep'); select count(*) into n from public.exam_request_templates; perform pg_temp.chk('A8 Recepção sem leitura direta da tabela (RLS)', n = 0, n::text);
  perform pg_temp.su();
end $t$;

-- ---------- B. Criar, editar, arquivar, restaurar ----------
do $t$
declare v_id uuid; v_id2 uuid; v_inst uuid; v_dup uuid; n int; r record; v_c uuid := pg_temp.f('c');
begin
  perform pg_temp.as_user('pro');
  v_id := public.exam_template_save(null, 'personal', 'Holter 24 horas', 'Eletrocardiograma ambulatorial de 24 horas (Holter).', 'Ritmo ao longo do dia', 'Paciente em investigação de arritmias.',
            '[{"code":"r00.2","label":"Palpitações"}]'::jsonb, '["Não molhar o aparelho.","  ","Não molhar o aparelho."]'::jsonb);
  select * into r from public.exam_template_list(false) where id = v_id;
  perform pg_temp.chk('B1 profissional cria modelo pessoal; CID em maiúscula e orientação repetida/vazia some', r.origin = 'pessoal' and r.cids -> 0 ->> 'code' = 'R00.2' and jsonb_array_length(r.orientations) = 1 and r.can_edit and r.version = 1, r::text);
  v_id2 := public.exam_template_save(v_id, 'personal', 'Holter 24 horas', 'Eletrocardiograma ambulatorial de 24 horas (Holter).', 'Ritmo ao longo do dia', 'Paciente com palpitações em investigação.', '[{"code":"R00.2","label":"Palpitações"}]'::jsonb, '["Não molhar o aparelho."]'::jsonb);
  select * into r from public.exam_template_list(false) where id = v_id;
  perform pg_temp.chk('B2 editar muda a justificativa base e sobe a versão', v_id2 = v_id and r.version = 2 and r.base_justification like 'Paciente com palpitações%', r::text);
  perform pg_temp.chk('B3 salvar sem mudar nada não sobe a versão', public.exam_template_save(v_id, 'personal', 'Holter 24 horas', 'Eletrocardiograma ambulatorial de 24 horas (Holter).', 'Ritmo ao longo do dia', 'Paciente com palpitações em investigação.', '[{"code":"R00.2","label":"Palpitações"}]'::jsonb, '["Não molhar o aparelho."]'::jsonb) = v_id
    and (select version from public.exam_template_list(false) where id = v_id) = 2, null);
  perform pg_temp.expect('B4 título repetido no mesmo dono é recusado', '23505', format($q$ select public.exam_template_save(null, 'personal', 'holter 24 HORAS', 'x', null, '', '[]', '[]') $q$));
  perform pg_temp.expect('B5 CID fora do formato é recusado', '22023', $q$ select public.exam_template_save(null, 'personal', 'Teste CID', 'x', null, '', '[{"code":"abc"}]', '[]') $q$, 'INVALID_CIDS');
  perform pg_temp.expect('B6 título vazio é recusado', '22023', $q$ select public.exam_template_save(null, 'personal', '  ', 'x', null, '', '[]', '[]') $q$, 'INVALID_TITLE');
  perform pg_temp.expect('B7 profissional comum não cria modelo da clínica', '42501', $q$ select public.exam_template_save(null, 'institutional', 'Da clínica', 'x', null, '', '[]', '[]') $q$);
  select id into v_dup from public.exam_template_list(false) where origin = 'plataforma' and title = 'MAPA de 24 horas';
  perform pg_temp.expect('B8 modelo Vertexa não se edita', '42501', format($q$ select public.exam_template_save(%L, 'institutional', 'MAPA', 'x', null, '', '[]', '[]') $q$, v_dup), 'PLATFORM_READONLY');
  perform pg_temp.expect('B9 modelo Vertexa não se arquiva', '42501', format($q$ select public.exam_template_archive(%L) $q$, v_dup), 'PLATFORM_READONLY');
  v_id2 := public.exam_template_duplicate(v_dup, 'personal');
  select * into r from public.exam_template_list(false) where id = v_id2;
  perform pg_temp.chk('B10 copiar o MAPA Vertexa para si: cópia editável com o mesmo conteúdo', r.origin = 'pessoal' and r.title = 'Cópia de MAPA de 24 horas' and r.can_edit and jsonb_array_length(r.cids) = 2, r::text);
  -- outro profissional não vê o pessoal
  perform pg_temp.as_user('pro2'); select count(*) into n from public.exam_template_list(true) where id in (v_id, v_id2);
  perform pg_temp.chk('B11 modelo pessoal só aparece para o dono', n = 0, n::text);
  perform pg_temp.expect('B12 outro profissional não edita o pessoal', 'P0002', format($q$ select public.exam_template_save(%L, 'personal', 'x', 'x', null, '', '[]', '[]') $q$, v_id));
  -- clínica: admin cria; todos clínicos leem; profissional não edita
  perform pg_temp.as_user('owner');
  v_inst := public.exam_template_save(null, 'institutional', 'Cintilografia miocárdica', 'Cintilografia de perfusão miocárdica.', null, 'Avaliação de isquemia.', '[]', '[]');
  perform pg_temp.chk('B13 admin cria modelo da clínica', exists (select 1 from public.exam_template_list(false) where id = v_inst and origin = 'clinica' and can_edit), null);
  perform pg_temp.as_user('pro2');
  perform pg_temp.chk('B14 profissional lê o modelo da clínica, sem poder editar', exists (select 1 from public.exam_template_list(false) where id = v_inst and not can_edit), null);
  perform pg_temp.expect('B15 profissional não edita o modelo da clínica', '42501', format($q$ select public.exam_template_save(%L, 'institutional', 'x', 'x', null, '', '[]', '[]') $q$, v_inst));
  perform pg_temp.as_user('gestor');
  perform pg_temp.chk('B16 Gestor lê e edita o modelo da clínica (configuração, sem dado de paciente)', exists (select 1 from public.exam_template_list(false) where id = v_inst and can_edit), null);
  -- clínica B não vê a clínica A
  perform pg_temp.as_user('other'); select count(*) into n from public.exam_template_list(true) where origin <> 'plataforma';
  perform pg_temp.chk('B17 outra clínica não vê modelos da clínica A', n = 0, n::text);
  -- arquivar e restaurar
  perform pg_temp.as_user('pro');
  perform public.exam_template_archive(v_id);
  perform pg_temp.chk('B18 arquivado some da lista normal e aparece em "mostrar arquivados"', not exists (select 1 from public.exam_template_list(false) where id = v_id) and exists (select 1 from public.exam_template_list(true) where id = v_id and archived_at is not null), null);
  perform pg_temp.expect('B19 modelo arquivado não se edita', '22023', format($q$ select public.exam_template_save(%L, 'personal', 'Holter 24 horas', 'y', null, '', '[]', '[]') $q$, v_id), 'TEMPLATE_ARCHIVED');
  perform public.exam_template_archive(v_id, false);
  perform pg_temp.chk('B20 restaurar devolve à lista', exists (select 1 from public.exam_template_list(false) where id = v_id and archived_at is null), null);
  perform pg_temp.as_user('recep');
  perform pg_temp.expect('B22 Recepção não salva modelo', '42501', $q$ select public.exam_template_save(null, 'personal', 'Recep', 'x', null, '', '[]', '[]') $q$);
  perform pg_temp.as_user('fin');
  perform pg_temp.expect('B23 Financeiro não salva modelo', '42501', $q$ select public.exam_template_save(null, 'personal', 'Fin', 'x', null, '', '[]', '[]') $q$);
  perform pg_temp.su();
end $t$;

-- ---------- C. Emitir o pedido ----------
do $t$
declare j jsonb; j2 jsonb; v_doc uuid; v_req uuid := gen_random_uuid(); n int; d record; o record; blocks jsonb; v_pat uuid := pg_temp.f('pat'); v_tpl uuid;
begin
  perform pg_temp.as_user('pro');
  select id into v_tpl from public.exam_template_list(false) where origin = 'plataforma' and title = 'MAPA de 24 horas';
  j := public.exam_request_issue(v_pat, pg_temp.f('enc'),
        jsonb_build_array(jsonb_set(pg_temp.blk('MAPA de 24 horas', 'Paciente com queixa de cansaço, em acompanhamento para controle de peso.'), '{template_id}', to_jsonb(v_tpl::text)), pg_temp.blk('Ecocardiograma')), current_date + 30, v_req);
  v_doc := (j ->> 'document_id')::uuid;
  perform pg_temp.su();
  select * into d from public.clinical_documents where id = v_doc;
  perform pg_temp.chk('C1 emitir cria documento clínico do tipo exames, do paciente e do atendimento, sem assinatura de provedor', d.doc_type = 'exames' and d.patient_id = v_pat and d.encounter_id = pg_temp.f('enc') and d.provider = 'demo' and d.items = '[{"name":"MAPA de 24 horas","dose":"","posology":"","quantity":""},{"name":"Ecocardiograma","dose":"","posology":"","quantity":""}]'::jsonb and d.title = 'Pedido de exames (2 exames)', d::text);
  perform pg_temp.chk('C2 o texto para copiar traz justificativa, CID e orientações de cada exame', d.content like '1. MAPA de 24 horas%Justificativa clínica: Paciente com queixa de cansaço%CID-10: Z13.6 — Rastreamento cardiovascular%• Jejum de 8 horas.%2. Ecocardiograma%', d.content);
  select * into o from public.exam_orders where id = (j ->> 'order_id')::uuid;
  select count(*) into n from public.exam_order_items where order_id = o.id and status = 'pending';
  perform pg_temp.chk('C3 o pedido entra na fila da Secretária com os 2 exames pendentes e o prazo, ligado ao documento', o.document_id = v_doc and n = 2 and o.due_on = current_date + 30 and o.title like 'Pedido de exames de %', o::text);
  perform pg_temp.chk('C4 os blocos guardam o texto final e o modelo de origem', (select count(*) from public.clinical_document_exam_blocks where document_id = v_doc) = 2 and (select template_id from public.clinical_document_exam_blocks where document_id = v_doc and position = 1) = v_tpl, null);
  perform pg_temp.as_user('pro');
  blocks := public.doc_exam_blocks(v_doc);
  perform pg_temp.chk('C5 doc_exam_blocks devolve os exames na ordem', jsonb_array_length(blocks) = 2 and blocks -> 0 ->> 'title' = 'MAPA de 24 horas' and blocks -> 1 ->> 'title' = 'Ecocardiograma', blocks::text);
  perform pg_temp.chk('C6 o documento aparece na lista de documentos do paciente', exists (select 1 from jsonb_array_elements(public.doc_list(pg_temp.f('c'), v_pat)) x where x ->> 'id' = v_doc::text and x ->> 'doc_type' = 'exames'), null);
  -- repetir o mesmo clique
  j2 := public.exam_request_issue(v_pat, pg_temp.f('enc'), jsonb_build_array(pg_temp.blk('MAPA de 24 horas')), null, v_req);
  perform pg_temp.su();
  select count(*) into n from public.clinical_documents where patient_id = v_pat and doc_type = 'exames';
  perform pg_temp.chk('C7 repetir o mesmo clique devolve o mesmo documento e pedido, sem duplicar', (j2 ->> 'already')::boolean and j2 ->> 'document_id' = v_doc::text and j2 ->> 'order_id' = j ->> 'order_id' and n = 1, j2::text);
  -- um exame só: título do documento e do pedido = o exame
  perform pg_temp.as_user('pro');
  j := public.exam_request_issue(v_pat, null, jsonb_build_array(pg_temp.blk('Teste ergométrico')));
  perform pg_temp.su();
  perform pg_temp.chk('C8 pedido de um exame usa o nome do exame; sem atendimento também emite', (select title from public.clinical_documents where id = (j ->> 'document_id')::uuid) = 'Teste ergométrico' and (select title from public.exam_orders where id = (j ->> 'order_id')::uuid) = 'Teste ergométrico', null);
end $t$;

-- ---------- D. Quem não emite e entradas inválidas ----------
do $t$
declare v_pat uuid := pg_temp.f('pat'); n0 int; n1 int; o0 int; o1 int; s0 int; s1 int; k text;
begin
  select count(*) into n0 from public.clinical_documents; select count(*) into o0 from public.exam_orders; select count(*) into s0 from public.clinical_document_sessions;
  foreach k in array array['pronoreg','recep','fin','estoq','gestor','patu','other','owner'] loop
    perform pg_temp.as_user(k);
    perform pg_temp.expect('D1 ' || k || ' não emite pedido', case when k in ('pronoreg', 'owner') then '42501' else '42501' end, format($q$ select public.exam_request_issue(%L, null, jsonb_build_array(pg_temp.blk('Exame')), null) $q$, v_pat));
  end loop;
  perform pg_temp.as_user('pro2');
  perform pg_temp.expect('D2 profissional sem vínculo com o paciente não emite', '42501', format($q$ select public.exam_request_issue(%L, null, jsonb_build_array(pg_temp.blk('Exame')), null) $q$, v_pat));
  perform pg_temp.as_user('pro');
  perform pg_temp.expect('D3 lista vazia é recusada', '22023', format($q$ select public.exam_request_issue(%L, null, '[]'::jsonb, null) $q$, v_pat), 'INVALID_BLOCKS');
  perform pg_temp.expect('D4 justificativa vazia é recusada', '22023', format($q$ select public.exam_request_issue(%L, null, jsonb_build_array(pg_temp.blk('Exame', '  ')), null) $q$, v_pat), 'INVALID_BLOCKS');
  perform pg_temp.expect('D5 mesmo exame duas vezes é recusado', '22023', format($q$ select public.exam_request_issue(%L, null, jsonb_build_array(pg_temp.blk('Exame'), pg_temp.blk('EXAME')), null) $q$, v_pat), 'INVALID_BLOCKS');
  perform pg_temp.expect('D6 mais de 15 exames é recusado', '22023', format($q$ select public.exam_request_issue(%L, null, (select jsonb_agg(pg_temp.blk('Exame ' || g)) from generate_series(1, 16) g), null) $q$, v_pat), 'INVALID_BLOCKS');
  perform pg_temp.expect('D7 CID inválido no bloco é recusado', '22023', format($q$ select public.exam_request_issue(%L, null, jsonb_build_array(jsonb_set(pg_temp.blk('Exame'), '{cids}', '[{"code":"xx"}]')), null) $q$, v_pat), 'INVALID_CIDS');
  perform pg_temp.expect('D8 prazo fora do limite é recusado', '22023', format($q$ select public.exam_request_issue(%L, null, jsonb_build_array(pg_temp.blk('Exame')), current_date + 99999) $q$, v_pat), 'INVALID_DATE');
  perform pg_temp.expect('D9 atendimento de outro paciente é recusado', '22023', format($q$ select public.exam_request_issue(%L, %L, jsonb_build_array(pg_temp.blk('Exame')), null) $q$, v_pat, pg_temp.f('enc2')), 'ENCOUNTER_INVALID');
  perform pg_temp.su();
  select count(*) into n1 from public.clinical_documents; select count(*) into o1 from public.exam_orders; select count(*) into s1 from public.clinical_document_sessions;
  perform pg_temp.chk('D10 pedido recusado não deixa documento, pedido nem sessão pela metade', n0 = n1 and o0 = o1 and s0 = s1, format('%s/%s %s/%s %s/%s', n0, n1, o0, o1, s0, s1));
end $t$;

-- ---------- E. Leitura do documento, imutabilidade e isolamento ----------
do $t$
declare v_doc uuid; n int; v_pat uuid := pg_temp.f('pat');
begin
  select id into v_doc from public.clinical_documents where doc_type = 'exames' and title like 'Pedido de exames (2%' limit 1;
  perform pg_temp.as_user('recep'); select count(*) into n from public.clinical_document_exam_blocks;
  perform pg_temp.chk('E1 Recepção não lê o texto dos exames (RLS)', n = 0, n::text);
  perform pg_temp.expect('E2 Recepção não lê doc_exam_blocks', '42501', format($q$ select public.doc_exam_blocks(%L) $q$, v_doc));
  perform pg_temp.as_user('fin'); perform pg_temp.expect('E3 Financeiro não lê doc_exam_blocks', '42501', format($q$ select public.doc_exam_blocks(%L) $q$, v_doc));
  perform pg_temp.as_user('other'); perform pg_temp.expect('E4 admin de outra clínica não lê', '42501', format($q$ select public.doc_exam_blocks(%L) $q$, v_doc));
  perform pg_temp.as_user('pro2'); perform pg_temp.expect('E5 profissional sem vínculo com o paciente não lê', '42501', format($q$ select public.doc_exam_blocks(%L) $q$, v_doc));
  perform pg_temp.as_user('pro'); select count(*) into n from public.clinical_document_exam_blocks where document_id = v_doc;
  perform pg_temp.chk('E6 profissional vinculado lê os 2 blocos', n = 2, n::text);
  perform pg_temp.expect('E7 não há escrita direta nos blocos', '42501', format($q$ insert into public.clinical_document_exam_blocks (document_id, clinic_id, patient_id, position, title, requests, justification) values (%L, %L, %L, 9, 'x', 'x', 'x') $q$, v_doc, pg_temp.f('c'), v_pat));
  perform pg_temp.expect('E8 não há escrita direta nos modelos', '42501', $q$ update public.exam_request_templates set title = 'x' $q$);
  perform pg_temp.su();
  perform pg_temp.expect('E9 bloco emitido não se altera', '55000', format($q$ update public.clinical_document_exam_blocks set justification = 'outra' where document_id = %L $q$, v_doc));
  perform pg_temp.expect('E10 bloco emitido não se apaga', '55000', format($q$ delete from public.clinical_document_exam_blocks where document_id = %L $q$, v_doc));
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
