-- Prova SQL do cartão #3183 (guia educativo de IC): biblioteca por clínica, documentos versionados com aprovação, fatos do prontuário e acesso clínico.
-- Uso: scripts/c3183-sql-proof.sh. Fixture: c2055_e1_stub.sql + c3183_stub.sql (clínica A = QA: a1 admin, a2 educador físico, a3 Recepção, a4 nutricionista, a5 Financeiro, a6 gestor; e1 Mariana, e2 Camila; clínica B: b1, e3 Beto; clínica da Dra semeada).
begin;
create temp table tr (n serial, name text, ok boolean, detail text);
grant all on tr to authenticated, anon; grant usage, select on sequence tr_n_seq to authenticated, anon;
create function pg_temp.chk(p_name text, p_ok boolean, p_detail text default null) returns void language sql as
$$ insert into tr(name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.as_user(p_prof uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from public.profiles where id = p_prof), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.su() returns void language plpgsql as $$ begin execute 'reset role'; end $$;
create function pg_temp.expect(p_name text, p_state text, p_sql text) returns void language plpgsql as $$
declare v_state text; v_msg text; v_hint text;
begin
  execute p_sql;
  insert into tr(name, ok, detail) values (p_name, p_state is null, case when p_state is null then 'ok' else 'passou sem erro' end);
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_hint = pg_exception_hint;
  insert into tr(name, ok, detail) values (p_name, v_state = split_part(p_state, '/', 1) and (position('/' in p_state) = 0 or coalesce(v_hint, '') = split_part(p_state, '/', 2)),
    v_state || ' ' || coalesce(v_hint, '') || ' ' || v_msg);
  execute 'reset role';
end $$;
create function pg_temp.q(p_sql text) returns text language plpgsql security definer as $$ declare r text; begin execute p_sql into r; return r; end $$;
create function pg_temp.as_q(p_prof uuid, p_sql text) returns text language plpgsql as $$
declare r text;
begin perform pg_temp.as_user(p_prof); execute p_sql into r; perform pg_temp.su(); return r; end $$;
create function pg_temp.xp(p_prof uuid, p_name text, p_state text, p_sql text) returns void language plpgsql as $$
begin perform pg_temp.as_user(p_prof); perform pg_temp.expect(p_name, p_state, p_sql); perform pg_temp.as_user(p_prof); end $$;
grant execute on function pg_temp.chk(text, boolean, text), pg_temp.as_user(uuid), pg_temp.su(), pg_temp.expect(text, text, text), pg_temp.q(text), pg_temp.as_q(uuid, text), pg_temp.xp(uuid, text, text, text) to public;

-- documento válido a partir da biblioteca da clínica: todas as seções, ilustração padrão, campos conforme parâmetros
create function pg_temp.mkdoc(p_clinic uuid, p_meds jsonb, p_confirm boolean) returns jsonb language plpgsql as $$
declare v_lib jsonb; v_secoes jsonb; v_plano jsonb := '{}'::jsonb; k text;
begin
  select content into v_lib from public.guide_library_models where clinic_id = p_clinic and model_key = 'ic_coracao_em_equilibrio';
  select jsonb_agg(jsonb_build_object('id_biblioteca', s->>'id', 'ilustracao_id', s->'ilustracao_padrao', 'texto_adaptado', null, 'incluir', true)) into v_secoes from jsonb_array_elements(v_lib->'secoes') s;
  foreach k in array array['causa','peso_referencia_kg','limite_alerta_peso','limite_liquidos_ml','sal','atividade','medicamentos','vacinas','retorno','contato_equipe'] loop
    v_plano := v_plano || jsonb_build_object(k, jsonb_build_object('valor', case when k = 'limite_alerta_peso' then '' else 'texto ' || k end, 'confirmar', case when k = 'limite_alerta_peso' then true else p_confirm end, 'falta', null, 'origem', 'ia'));
  end loop;
  return jsonb_build_object('versao', 1, 'modelo', 'ic_coracao_em_equilibrio', 'condicao', 'insuficiencia_cardiaca', 'secoes', v_secoes, 'meu_plano_individual', v_plano,
    'medicamentos_lista', p_meds, 'pendencias', '[]'::jsonb, 'profissional_nome', 'Dra Teste', 'profissional_registro', 'CRM 1');
end $$;

do $t$ declare
  a1 uuid := '00000000-0000-0000-0000-0000000000a1'; a2 uuid := '00000000-0000-0000-0000-0000000000a2'; a3 uuid := '00000000-0000-0000-0000-0000000000a3';
  a4 uuid := '00000000-0000-0000-0000-0000000000a4'; a5 uuid := '00000000-0000-0000-0000-0000000000a5'; a6 uuid := '00000000-0000-0000-0000-0000000000a6';
  b1 uuid := '00000000-0000-0000-0000-0000000000b1'; e1 uuid := '00000000-0000-0000-0000-0000000000e1'; e3 uuid := '00000000-0000-0000-0000-0000000000e3';
  cA uuid := '0772a4aa-bf03-482b-8512-ea6557f06a04'; cB uuid := '00000000-0000-0000-0000-00000000cb01'; cD uuid := 'bb9c8385-e259-4a5d-b853-47ea9baab2c5';
  it1 uuid; it2 uuid; it3 uuid; it4 uuid; v1 uuid; v2 uuid; v3 uuid; v4 uuid; f jsonb; meds jsonb; doc jsonb; id1 uuid; id2 uuid; id3 uuid; r jsonb; n1 int; t0 timestamptz; ms numeric;
begin
  -- ═════════ A. Biblioteca semeada só para as 2 clínicas do cliente
  perform pg_temp.chk('A1 a clínica da Dra e a Clínica Teste Hefesto (QA) recebem o modelo; a clínica B e a suspensa não',
    (select count(*) from public.guide_library_models) = 2 and exists (select 1 from public.guide_library_models where clinic_id = cD) and exists (select 1 from public.guide_library_models where clinic_id = cA)
    and not exists (select 1 from public.guide_library_models where clinic_id in (cB, '00000000-0000-0000-0000-00000000cd01')), null);
  perform pg_temp.chk('A2 a biblioteca tem 17 seções, 16 ilustrações e a versão do prompt/biblioteca identificada',
    (select jsonb_array_length(content->'secoes') = 17 and (select count(*) from jsonb_object_keys(content->'ilustracoes')) = 16 and version = 'ic-coracao-em-equilibrio-v1' from public.guide_library_models where clinic_id = cA), null);
  perform pg_temp.chk('A3 só equipe clínica da própria clínica lê a biblioteca (nutri A sim; Recepção, Financeiro, clínica B não)',
    pg_temp.as_q(a4, 'select count(*) from public.guide_library_models')::int = 1 and pg_temp.as_q(a3, 'select count(*) from public.guide_library_models')::int = 0
    and pg_temp.as_q(a5, 'select count(*) from public.guide_library_models')::int = 0 and pg_temp.as_q(b1, 'select count(*) from public.guide_library_models')::int = 0
    and pg_temp.as_q(a2, 'select count(*) from public.guide_library_models')::int = 1, null);
  perform pg_temp.xp(a1, 'A4 ninguém grava na biblioteca pela API (admin inclusive)', '42501', format('update public.guide_library_models set name = ''x'' where clinic_id = %L', cA));
  perform pg_temp.xp(a1, 'A5 ninguém insere biblioteca pela API', '42501', format('insert into public.guide_library_models (clinic_id, model_key, condition_key, name, version, content) values (%L, ''x_y_z'', ''c'', ''n'', ''v'', ''{}'')', cA));
  perform pg_temp.su();
  perform pg_temp.expect('A6 biblioteca sem seções é barrada pelo banco', '23514', format('insert into public.guide_library_models (clinic_id, model_key, condition_key, name, version, content) values (%L, ''x_y_z'', ''c'', ''n'', ''v'', ''{"modelo":{"id":"a"},"ilustracoes":{},"secoes":[]}'')', cA));

  -- ═════════ B. Dados do prontuário da Mariana (e1, clínica A)
  update public.patients set birth_date = date '1959-03-14', sex = 'masculino', goal = 'Controlar a IC' where id = e1;
  insert into public.patient_import_origin (patient_id, phone, cpf_key) values (e1, '98998765432', '12345678909');
  insert into public.weight_logs (patient_id, weight_kg, measured_at) values (e1, 83.0, now() - interval '30 days'), (e1, 82.4, now() - interval '3 days'), (e1, 5.0, now() - interval '1 day');  -- 5 kg é erro de digitação
  insert into public.body_assessments (patient_id, assessed_at, weight) values (e1, current_date - 60, 90);
  insert into public.med_items (id, clinic_id, patient_id, name, kind, status) values
    (gen_random_uuid(), cA, e1, 'Carvedilol', 'medication', 'active'), (gen_random_uuid(), cA, e1, 'Furosemida', 'medication', 'active'),
    (gen_random_uuid(), cA, e1, 'Espironolactona', 'medication', 'suspended'), (gen_random_uuid(), cA, e1, 'Vitamina D', 'supplement', 'active'),
    (gen_random_uuid(), cA, e1, 'Losartana (só relato)', 'medication', 'active'), (gen_random_uuid(), cA, e1, 'Enalapril (vencido)', 'medication', 'active');
  select id into it1 from public.med_items where name = 'Carvedilol'; select id into it2 from public.med_items where name = 'Furosemida';
  select id into it3 from public.med_items where name = 'Espironolactona'; select id into it4 from public.med_items where name = 'Enalapril (vencido)';
  insert into public.med_prescription_versions (id, item_id, patient_id, dose, unit, route, frequency) values (gen_random_uuid(), it1, e1, 12.5, 'mg', 'oral', '2 vezes ao dia') returning id into v1;
  insert into public.med_prescription_versions (id, item_id, patient_id, dose, unit, route, frequency) values (gen_random_uuid(), it2, e1, 40, 'mg', 'oral', '1 vez ao dia pela manhã') returning id into v2;
  insert into public.med_prescription_versions (id, item_id, patient_id, dose, unit, frequency) values (gen_random_uuid(), it3, e1, 25, 'mg', '1 vez ao dia') returning id into v3;
  insert into public.med_prescription_versions (id, item_id, patient_id, dose, unit, valid_to) values (gen_random_uuid(), it4, e1, 10, 'mg', current_date - 5) returning id into v4;
  insert into public.med_prescription_versions (id, item_id, patient_id, dose, unit, frequency) select gen_random_uuid(), id, e1, 2000, 'UI', '1 vez ao dia' from public.med_items where name = 'Vitamina D';
  update public.med_items set current_version_id = (select id from public.med_prescription_versions where item_id = med_items.id limit 1) where name in ('Vitamina D');
  update public.med_items set current_version_id = v1 where id = it1; update public.med_items set current_version_id = v2 where id = it2;
  update public.med_items set current_version_id = v3 where id = it3; update public.med_items set current_version_id = v4 where id = it4;
  insert into public.appointments (clinic_id, patient_id, title, starts_at, status) values
    (cA, e1, 'Retorno cardiologia', now() + interval '28 days', 'confirmado'), (cA, e1, 'Consulta desmarcada', now() + interval '5 days', 'desmarcado'), (cA, e1, 'Consulta passada', now() - interval '5 days', 'confirmado');
  insert into public.care_milestones (patient_id, title, kind, due_on) values (e1, 'Exames de D45', 'exams', current_date + 10), (e1, 'Avaliação D60', 'assessment', current_date + 60);
  insert into public.wa_connections (clinic_id, display_phone, status) values (cA, '(98) 3000-1234', 'connected'), (cB, '(98) 3999-0000', 'connected');
  insert into public.clinical_encounters (clinic_id, patient_id, status, finalized_at, final_fields) values
    (cA, e1, 'finalizado', now() - interval '3 days', '{"anamnese.queixa": "Cansaço aos esforços.", "conduta.liquidos": {"value": "Restrição hídrica de 1500 ml por dia."}, "conduta.vazio": ""}'::jsonb),
    (cA, e1, 'rascunho', null, '{"conduta.nao_finalizada": "não deve aparecer"}'::jsonb);

  -- ═════════ C. Fatos do prontuário (RPC guide_patient_facts)
  perform pg_temp.as_user(a1); f := public.guide_patient_facts(e1); perform pg_temp.su();
  perform pg_temp.chk('C1 idade e sexo calculados no servidor; identidade vai separada (só para o filtro, nunca ao modelo)',
    (f->'paciente'->>'sexo') = 'm' and (f->'paciente'->>'idade')::int between 66 and 68 and f->'identidade'->>'nome' is not null and f->'identidade'->>'documento' = '12345678909', f::text);
  perform pg_temp.chk('C2 peso de referência = pesagem mais recente VÁLIDA (ignora 5 kg e a avaliação antiga)', (f->'peso'->>'kg')::numeric = 82.4, (f->'peso')::text);
  perform pg_temp.chk('C3 medicamentos só das prescrições vigentes: sem suspenso, sem suplemento, sem relato, sem vencido; dose com vírgula e unidade',
    jsonb_array_length(f->'medicamentos') = 2 and f->'medicamentos'->0 = '{"nome":"Carvedilol","dose":"12,5 mg","via":"oral","frequencia":"2 vezes ao dia"}'::jsonb and f->'medicamentos'->1->>'nome' = 'Furosemida', (f->'medicamentos')::text);
  perform pg_temp.chk('C4 próximo retorno = o mais próximo entre agenda e cronograma, sem desmarcada nem passada (aqui o marco de exames não conta; vence a avaliação ou a consulta futura)',
    f->'retorno'->>'titulo' = 'Retorno cardiologia' and f->'retorno'->>'origem' = 'agenda', (f->'retorno')::text);
  perform pg_temp.chk('C5 contato = WhatsApp conectado da PRÓPRIA clínica (não o da B)', f->'contato'->>'telefone' = '(98) 3000-1234', (f->'contato')::text);
  perform pg_temp.chk('C6 texto clínico: só consulta finalizada, campo vazio some, valor em objeto lido, objetivo incluído',
    (select count(*) from jsonb_array_elements(f->'texto_clinico') e where e->>'tipo' = 'Consulta') = 1 and f->'texto_clinico'->0->>'texto' like '%queixa: Cansaço aos esforços.%'
    and f->'texto_clinico'->0->>'texto' like '%liquidos: Restrição hídrica de 1500 ml por dia.%' and f->'texto_clinico'->0->>'texto' not like '%vazio%' and f::text not like '%não deve aparecer%'
    and (select count(*) from jsonb_array_elements(f->'texto_clinico') e where e->>'tipo' = 'Objetivo') = 1, (f->'texto_clinico')::text);
  update public.wa_connections set status = 'disconnected' where clinic_id = cA;
  perform pg_temp.chk('C5b WhatsApp desconectado não vira contato da equipe', (pg_temp.as_q(a1, format('select public.guide_patient_facts(%L)->''contato''->>''telefone''', e1))) is null, null);
  update public.wa_connections set status = 'connected' where clinic_id = cA;
  perform pg_temp.xp(a3, 'C7 Recepção não lê os fatos clínicos', '42501/GUIDE_FORBIDDEN', format('select public.guide_patient_facts(%L)', e1));
  perform pg_temp.xp(a5, 'C8 Financeiro não lê os fatos clínicos', '42501/GUIDE_FORBIDDEN', format('select public.guide_patient_facts(%L)', e1));
  perform pg_temp.xp(b1, 'C9 clínica B não lê paciente da A', '42501/GUIDE_FORBIDDEN', format('select public.guide_patient_facts(%L)', e1));
  perform pg_temp.xp(a2, 'C10 educador físico da clínica (equipe clínica) lê', null, format('select public.guide_patient_facts(%L)', e1));
  perform pg_temp.su();
  perform pg_temp.chk('C12 anon não executa guide_patient_facts', not has_function_privilege('anon', 'public.guide_patient_facts(uuid)', 'execute'), null);

  -- ═════════ D. Criar (só service role): versões, rascunho anterior substituído, trilha
  meds := f->'medicamentos';
  doc := pg_temp.mkdoc(cA, meds, true);   -- campos ainda por conferir (confirmar = true)
  perform pg_temp.xp(a1, 'D1 usuário não cria documento pela API (só a Edge Function com service_role)', '42501', format('select public.guide_doc_create(%L, %L, ''ic_coracao_em_equilibrio'', %L, ''demo'', null, ''p'', ''ic-coracao-em-equilibrio-v1'')', e1, a1, doc::text));
  perform pg_temp.su();
  r := public.guide_doc_create(e1, a1, 'ic_coracao_em_equilibrio', doc, 'demo', null, 'guia-ic-prompt-v1', 'ic-coracao-em-equilibrio-v1'); id1 := (r->>'id')::uuid;
  perform pg_temp.chk('D2 primeiro documento nasce versão 1, rascunho, com quem gerou, modo, prompt e biblioteca', (select version = 1 and status = 'rascunho' and generated_by = a1 and mode = 'demo' and prompt_version = 'guia-ic-prompt-v1' and library_version = 'ic-coracao-em-equilibrio-v1' and clinic_id = cA from public.patient_guide_docs where id = id1), r::text);
  perform pg_temp.chk('D3 evento "gerado" gravado com modelo de IA, prompt e biblioteca', (select count(*) = 1 from public.patient_guide_doc_events where doc_id = id1 and kind = 'gerado' and actor_profile_id = a1 and detail->>'prompt' = 'guia-ic-prompt-v1'), null);
  r := public.guide_doc_create(e1, a1, 'ic_coracao_em_equilibrio', doc, 'openai', 'gpt-4.1-mini', 'guia-ic-prompt-v1', 'ic-coracao-em-equilibrio-v1'); id2 := (r->>'id')::uuid;
  perform pg_temp.chk('D4 nova geração = versão 2; o rascunho anterior vira "substituido" (nada se perde)', (select version = 2 and ai_model = 'gpt-4.1-mini' and mode = 'openai' from public.patient_guide_docs where id = id2) and (select status from public.patient_guide_docs where id = id1) = 'substituido', null);
  perform pg_temp.expect('D5 documento com seção fora da biblioteca é barrado', '22023/GUIDE_LIBRARY', format('select public.guide_doc_create(%L, %L, ''ic_coracao_em_equilibrio'', jsonb_set(%L::jsonb, ''{secoes,1,id_biblioteca}'', ''"secao_inventada"''), ''demo'', null, ''p'', ''ic-coracao-em-equilibrio-v1'')', e1, a1, doc::text));
  perform pg_temp.expect('D6 documento com ilustração fora da biblioteca é barrado', '22023/GUIDE_LIBRARY', format('select public.guide_doc_create(%L, %L, ''ic_coracao_em_equilibrio'', jsonb_set(%L::jsonb, ''{secoes,0,ilustracao_id}'', ''"ic_inventada"''), ''demo'', null, ''p'', ''ic-coracao-em-equilibrio-v1'')', e1, a1, doc::text));
  perform pg_temp.expect('D7 documento com texto adaptado (fora da biblioteca aprovada) é barrado', '22023/GUIDE_LIBRARY', format('select public.guide_doc_create(%L, %L, ''ic_coracao_em_equilibrio'', jsonb_set(%L::jsonb, ''{secoes,2,texto_adaptado}'', ''"reescrito"''), ''demo'', null, ''p'', ''ic-coracao-em-equilibrio-v1'')', e1, a1, doc::text));
  perform pg_temp.expect('D8 documento sem seção obrigatória (sinais de alerta) é barrado', '22023/GUIDE_LIBRARY', format('select public.guide_doc_create(%L, %L, ''ic_coracao_em_equilibrio'', (select jsonb_set(%L::jsonb, ''{secoes}'', jsonb_agg(case when s->>''id_biblioteca'' = ''sinais_de_alerta'' then jsonb_set(s, ''{incluir}'', ''false'') else s end))  from jsonb_array_elements(%L::jsonb->''secoes'') s), ''demo'', null, ''p'', ''ic-coracao-em-equilibrio-v1'')', e1, a1, doc::text, doc::text));
  perform pg_temp.expect('D9 estrutura inválida (campo do plano sem "confirmar") é barrada', '22023/GUIDE_INVALID', format('select public.guide_doc_create(%L, %L, ''ic_coracao_em_equilibrio'', %L::jsonb #- ''{meu_plano_individual,causa,confirmar}'', ''demo'', null, ''p'', ''ic-coracao-em-equilibrio-v1'')', e1, a1, doc::text));
  perform pg_temp.expect('D10 quem gera precisa ser da equipe da clínica do paciente', '42501/GUIDE_FORBIDDEN', format('select public.guide_doc_create(%L, %L, ''ic_coracao_em_equilibrio'', %L::jsonb, ''demo'', null, ''p'', ''ic-coracao-em-equilibrio-v1'')', e1, b1, doc::text));

  -- ═════════ E. Salvar rascunho
  perform pg_temp.xp(a3, 'E1 Recepção não salva', '42501/GUIDE_FORBIDDEN', format('select public.guide_doc_save(%L, %L::jsonb)', id2, doc::text));
  perform pg_temp.xp(b1, 'E2 clínica B não salva', '42501/GUIDE_FORBIDDEN', format('select public.guide_doc_save(%L, %L::jsonb)', id2, doc::text));
  perform pg_temp.xp(a4, 'E3 equipe clínica salva rascunho válido', null, format('select public.guide_doc_save(%L, %L::jsonb)', id2, doc::text));
  perform pg_temp.su();
  perform pg_temp.chk('E4 primeira edição grava evento "editado" com quem; as seguintes só atualizam', (select count(*) = 1 and bool_and(actor_profile_id = a4) from public.patient_guide_doc_events where doc_id = id2 and kind = 'editado') and (select edited_by = a4 from public.patient_guide_docs where id = id2), null);
  perform pg_temp.xp(a1, 'E5 salvar com seção fora da biblioteca é barrado', '22023/GUIDE_LIBRARY', format('select public.guide_doc_save(%L, jsonb_set(%L::jsonb, ''{secoes,1,id_biblioteca}'', ''"x"''))', id2, doc::text));
  perform pg_temp.xp(a1, 'E6 salvar conteúdo inválido é barrado', '22023/GUIDE_INVALID', format('select public.guide_doc_save(%L, ''{"versao":1}''::jsonb)', id2));
  perform pg_temp.xp(a1, 'E7 versão substituída não se edita', '55000/GUIDE_LOCKED', format('select public.guide_doc_save(%L, %L::jsonb)', id1, doc::text));

  -- ═════════ F. Aprovar
  perform pg_temp.xp(a3, 'F1 Recepção não aprova', '42501/GUIDE_FORBIDDEN', format('select public.guide_doc_approve(%L)', id2));
  perform pg_temp.xp(a1, 'F2 campo com valor ainda não conferido BLOQUEIA a aprovação', '22023/GUIDE_UNCONFIRMED', format('select public.guide_doc_approve(%L)', id2));
  perform pg_temp.su();
  update public.patient_guide_docs set content = pg_temp.mkdoc(cA, meds || '[{"nome":"Digoxina","dose":"0,25 mg","via":"oral","frequencia":"1 vez ao dia"}]'::jsonb, true) where id = id2;
  perform pg_temp.xp(a1, 'F3 medicamento fora da prescrição BLOQUEIA a aprovação', '22023/GUIDE_MEDS_DIFFER', format('select public.guide_doc_approve(%L)', id2));
  perform pg_temp.su();
  update public.patient_guide_docs set content = pg_temp.mkdoc(cA, jsonb_set(meds, '{0,dose}', '"25 mg"'), true) where id = id2;
  perform pg_temp.xp(a1, 'F4 dose diferente da prescrição BLOQUEIA a aprovação', '22023/GUIDE_MEDS_DIFFER', format('select public.guide_doc_approve(%L)', id2));
  perform pg_temp.su();
  update public.patient_guide_docs set content = pg_temp.mkdoc(cA, jsonb_build_array(meds->1, meds->0), false) where id = id2;  -- ordem trocada: igual
  perform pg_temp.chk('F5 antes de aprovar nada está aprovado', (select status = 'rascunho' and approved_at is null from public.patient_guide_docs where id = id2), null);
  perform pg_temp.as_user(a4); r := public.guide_doc_approve(id2); perform pg_temp.su();
  perform pg_temp.chk('F6 com tudo conferido e medicamentos iguais (ordem não importa), aprova: quem e quando ficam gravados', (select status = 'aprovado' and approved_by = a4 and approved_at is not null from public.patient_guide_docs where id = id2)
    and (select count(*) = 1 from public.patient_guide_doc_events where doc_id = id2 and kind = 'aprovado' and actor_profile_id = a4), r::text);
  perform pg_temp.xp(a1, 'F7 aprovado não se edita', '55000/GUIDE_LOCKED', format('select public.guide_doc_save(%L, %L::jsonb)', id2, doc::text));
  perform pg_temp.xp(a1, 'F8 aprovado não se aprova de novo', '55000/GUIDE_LOCKED', format('select public.guide_doc_approve(%L)', id2));
  perform pg_temp.su();
  perform pg_temp.expect('F9 o banco não deixa aprovado sem quem aprovou (check)', '23514', format('update public.patient_guide_docs set approved_by = null where id = %L', id2));

  -- ═════════ G. Nova versão e exportação
  perform pg_temp.xp(a1, 'G1 não se exporta rascunho (só aprovado)', '55000/GUIDE_NOT_APPROVED', format('select public.guide_doc_mark_exported(%L, ''download'')', id1));
  perform pg_temp.su();
  update public.patient_guide_docs set status = 'rascunho', approved_by = null, approved_at = null where id = id1;
  perform pg_temp.xp(a1, 'G2 rascunho recém-reaberto também não exporta', '55000/GUIDE_NOT_APPROVED', format('select public.guide_doc_mark_exported(%L, ''download'')', id1));
  perform pg_temp.su();
  update public.patient_guide_docs set status = 'substituido' where id = id1;
  perform pg_temp.xp(a1, 'G3 canal inválido é barrado', '22023', format('select public.guide_doc_mark_exported(%L, ''email'')', id2));
  perform pg_temp.as_user(a4); r := public.guide_doc_mark_exported(id2, 'whatsapp'); perform pg_temp.su();
  perform pg_temp.chk('G4 aprovado exporta: canal, data e evento "exportado" com quem', (select export_channel = 'whatsapp' and exported_at is not null from public.patient_guide_docs where id = id2)
    and (select count(*) = 1 from public.patient_guide_doc_events where doc_id = id2 and kind = 'exportado' and detail->>'canal' = 'whatsapp'), null);
  perform pg_temp.as_user(a1); r := public.guide_doc_new_version(id2); id3 := (r->>'id')::uuid; perform pg_temp.su();
  perform pg_temp.chk('G5 nova versão a partir do aprovado: versão 3, rascunho, sem aprovação, mesmo conteúdo; o aprovado continua intacto', (select version = 3 and status = 'rascunho' and approved_at is null and content = (select content from public.patient_guide_docs where id = id2) from public.patient_guide_docs where id = id3)
    and (select status = 'aprovado' from public.patient_guide_docs where id = id2), r::text);
  perform pg_temp.as_user(a1); r := public.guide_doc_new_version(id2); perform pg_temp.su();
  perform pg_temp.chk('G6 pedir nova versão de novo devolve o rascunho aberto (não duplica)', (r->>'id')::uuid = id3 and (r->>'reused')::boolean, r::text);
  perform pg_temp.xp(a1, 'G7 nova versão só de documento aprovado', '55000/GUIDE_NOT_APPROVED', format('select public.guide_doc_new_version(%L)', id3));

  -- ═════════ H. Leitura, histórico e trilha
  perform pg_temp.chk('H1 só quem tem acesso clínico lê os documentos (a1 e a2 sim; Recepção, Financeiro e clínica B não)',
    pg_temp.as_q(a1, 'select count(*) from public.patient_guide_docs')::int = 3 and pg_temp.as_q(a2, 'select count(*) from public.patient_guide_docs')::int = 3
    and pg_temp.as_q(a3, 'select count(*) from public.patient_guide_docs')::int = 0 and pg_temp.as_q(a5, 'select count(*) from public.patient_guide_docs')::int = 0 and pg_temp.as_q(b1, 'select count(*) from public.patient_guide_docs')::int = 0, null);
  perform pg_temp.chk('H2 a trilha também só aparece para quem tem acesso', pg_temp.as_q(a3, 'select count(*) from public.patient_guide_doc_events')::int = 0 and pg_temp.as_q(a1, 'select count(*) from public.patient_guide_doc_events')::int >= 6, null);
  perform pg_temp.as_user(a1); r := public.guide_doc_list(e1); perform pg_temp.su();
  perform pg_temp.chk('H3 histórico do paciente: 3 versões, mais nova primeiro, com quem gerou e quem aprovou pelo nome', jsonb_array_length(r) = 3 and (r->0->>'version')::int = 3 and (r->1->>'approved_by_name') = 'Nutri A' and (r->1->>'status') = 'aprovado' and (r->2->>'generated_by_name') = 'Admin A', r::text);
  perform pg_temp.xp(a3, 'H4 Recepção não lista', '42501/GUIDE_FORBIDDEN', format('select public.guide_doc_list(%L)', e1));
  perform pg_temp.xp(a1, 'H5 a trilha é imutável (update)', '42501', format('update public.patient_guide_doc_events set kind = ''gerado'' where doc_id = %L', id2));
  perform pg_temp.su();
  perform pg_temp.expect('H5b a trilha é imutável até para o dono do banco (gatilho)', '42501', format('update public.patient_guide_doc_events set kind = ''gerado'' where doc_id = %L', id2));
  perform pg_temp.xp(a1, 'H6 ninguém insere documento direto pela API', '42501', format('insert into public.patient_guide_docs (clinic_id, patient_id, model_key, version, content, mode, prompt_version, library_version) values (%L, %L, ''m'', 9, ''{}'', ''demo'', ''p'', ''l'')', cA, e1));
  perform pg_temp.xp(a1, 'H7 ninguém edita documento direto pela API (só RPC)', '42501', format('update public.patient_guide_docs set status = ''aprovado'' where id = %L', id3));
  perform pg_temp.xp(a1, 'H8 ninguém apaga documento pela API', '42501', format('delete from public.patient_guide_docs where id = %L', id3));
  perform pg_temp.chk('H9 anon não executa nenhuma RPC do guia', not has_function_privilege('anon', 'public.guide_doc_save(uuid, jsonb)', 'execute') and not has_function_privilege('anon', 'public.guide_doc_approve(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.guide_doc_list(uuid)', 'execute') and not has_function_privilege('authenticated', 'public.guide_doc_create(uuid, uuid, text, jsonb, text, text, text, text)', 'execute'), null);
  perform pg_temp.su();
  perform pg_temp.chk('H10 migration registrada no log', exists (select 1 from public.schema_migration_log where version = '20261217150000'), null);

  -- ═════════ I. Desempenho: fatos e histórico
  t0 := clock_timestamp();
  for n1 in 1..20 loop perform pg_temp.as_q(a1, format('select public.guide_patient_facts(%L)::text', e1)); end loop;
  ms := extract(epoch from clock_timestamp() - t0) * 1000 / 20;
  perform pg_temp.chk('I1 fatos do prontuário abaixo de 150 ms por chamada (' || round(ms, 1) || ' ms)', ms < 150, ms::text);
  t0 := clock_timestamp();
  for n1 in 1..20 loop perform pg_temp.as_q(a1, format('select public.guide_doc_list(%L)::text', e1)); end loop;
  ms := extract(epoch from clock_timestamp() - t0) * 1000 / 20;
  perform pg_temp.chk('I2 histórico abaixo de 100 ms por chamada (' || round(ms, 1) || ' ms)', ms < 100, ms::text);
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
