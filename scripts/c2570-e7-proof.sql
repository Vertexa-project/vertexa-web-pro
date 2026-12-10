-- Prova SQL do cartão #2570 E7: modelos de documento ao paciente, declaração de comparecimento, cabeçalho da profissional, emissão imutável. Dados 100% sintéticos.
-- Uso: scripts/c2570-e7-sql-proof.sh (cria o cluster/banco local descartável, aplica tudo 2x, roda este arquivo e apaga tudo).
-- Também roda direto contra um banco de teste que já tenha a migration 20261210110000: tudo dentro de begin ... rollback; nada fica.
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
grant execute on function pg_temp.chk(text, boolean, text), pg_temp.f(text), pg_temp.as_user(text), pg_temp.su(), pg_temp.expect(text, text, text, text) to public;

-- ---------- Fixture (nomes e dados fictícios) ----------
do $t$
declare c uuid; c2 uuid; k text; pid uuid; pro uuid; v_pat uuid; v_pat2 uuid; v_enc uuid; v_ap uuid;
begin
  foreach k in array array['owner','pro','pronoreg','pro2','gestor','fin','recep','estoq','other','patu','patu2'] loop
    insert into public.profiles (auth_user_id, full_name) values (gen_random_uuid(), 'Fulano ' || k) returning id into pid;
    insert into fx values ('prof_' || k, pid);
  end loop;
  insert into public.clinics (name, owner_profile_id) values ('Clínica Fictícia A', pg_temp.f('prof_owner')) returning id into c;
  insert into public.clinics (name, owner_profile_id) values ('Clínica Fictícia B', pg_temp.f('prof_other')) returning id into c2;
  insert into fx values ('c', c), ('c2', c2);
  insert into public.professionals (profile_id, clinic_id, clinic_role, type) values (pg_temp.f('prof_owner'), c, 'admin', 'other') returning id into pro; insert into fx values ('pro_owner', pro);
  insert into public.professionals (profile_id, clinic_id, type, registry_number, specialty) values (pg_temp.f('prof_pro'), c, 'physician', 'CRM-SP 000001', 'Clínica médica') returning id into pro; insert into fx values ('pro_pro', pro);
  insert into public.professionals (profile_id, clinic_id, type, registry_number) values (pg_temp.f('prof_pronoreg'), c, 'nutritionist', null) returning id into pro; insert into fx values ('pro_pronoreg', pro);
  insert into public.professionals (profile_id, clinic_id, type, registry_number) values (pg_temp.f('prof_pro2'), c, 'physician', 'CRM-SP 000002') returning id into pro; insert into fx values ('pro_pro2', pro);
  foreach k in array array['gestor','fin','recep','estoq'] loop
    insert into public.professionals (profile_id, clinic_id, type) values (pg_temp.f('prof_' || k), c, 'other') returning id into pro; insert into fx values ('pro_' || k, pro);
  end loop;
  insert into public.professionals (profile_id, clinic_id, clinic_role, type) values (pg_temp.f('prof_other'), c2, 'admin', 'other');
  insert into public.clinic_staff_roles (clinic_id, professional_id, role) values
    (c, pg_temp.f('pro_gestor'), 'gestor'), (c, pg_temp.f('pro_fin'), 'financeiro'), (c, pg_temp.f('pro_recep'), 'recepcao'), (c, pg_temp.f('pro_estoq'), 'estoquista');
  -- pat: atendido por pro e pronoreg; pat2: atendido por pro2
  insert into public.patients (profile_id, clinic_id, birth_date) values (pg_temp.f('prof_patu'), c, date '1990-05-17') returning id into v_pat; insert into fx values ('pat', v_pat);
  insert into public.patients (profile_id, clinic_id, birth_date) values (pg_temp.f('prof_patu2'), c, date '1985-01-02') returning id into v_pat2; insert into fx values ('pat2', v_pat2);
  insert into public.care_team values (v_pat, pg_temp.f('prof_pro')), (v_pat, pg_temp.f('prof_pronoreg')), (v_pat2, pg_temp.f('prof_pro2'));
  insert into public.clinical_encounters (clinic_id, patient_id, professional_id, started_at, ended_at) values (c, v_pat, pg_temp.f('pro_pro'), timestamptz '2026-12-01 14:00-03', timestamptz '2026-12-01 14:50-03') returning id into v_enc; insert into fx values ('enc', v_enc);
  -- consultas da agenda: uma do pat (14h às 15h30, horário de Brasília) e uma do pat2
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at) values (c, v_pat, pg_temp.f('pro_pro'), 'Consulta', timestamptz '2026-12-03 09:15-03', timestamptz '2026-12-03 10:00-03') returning id into v_ap; insert into fx values ('ap', v_ap);
  insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at) values (c, v_pat2, pg_temp.f('pro_pro2'), 'Retorno', timestamptz '2026-12-03 11:00-03', timestamptz '2026-12-03 11:30-03') returning id into v_ap; insert into fx values ('ap2', v_ap);
end $t$;

-- ---------- A. Semente e leitura ----------
do $t$
declare n int; r record; v_bad int;
begin
  perform pg_temp.as_user('pro');
  select * into r from public.pdoc_template_list(false) where origin = 'plataforma' and title = 'Declaração de comparecimento';
  perform pg_temp.chk('A1 profissional vê a «Declaração de comparecimento» da Vertexa, só leitura', r.id is not null and not r.can_edit and r.body like '%{{paciente_nome}}%{{consulta_data}}%{{consulta_inicio}}%{{consulta_fim}}%{{local}}%', r::text);
  select count(*) into v_bad from public.pdoc_template_list(false) l where l.body ~* '(djeimyson|santiago|CRM[ -:]*[0-9])';
  perform pg_temp.chk('A2 semente sem nome de paciente nem registro profissional', v_bad = 0, v_bad::text);
  perform pg_temp.as_user('recep'); select count(*) into n from public.pdoc_template_list(false); perform pg_temp.chk('A3 Recepção não lê modelos', n = 0, n::text);
  perform pg_temp.as_user('fin'); select count(*) into n from public.pdoc_template_list(false); perform pg_temp.chk('A4 Financeiro não lê modelos', n = 0, n::text);
  perform pg_temp.as_user('estoq'); select count(*) into n from public.pdoc_template_list(false); perform pg_temp.chk('A5 Estoque não lê modelos', n = 0, n::text);
  perform pg_temp.as_user('recep'); select count(*) into n from public.patient_doc_templates; perform pg_temp.chk('A6 Recepção sem leitura direta da tabela (RLS)', n = 0, n::text);
  perform pg_temp.su();
end $t$;

-- ---------- B. Criar, editar, duplicar, arquivar, restaurar ----------
do $t$
declare v_id uuid; v_id2 uuid; v_inst uuid; v_dup uuid; n int; r record;
begin
  perform pg_temp.as_user('pro');
  v_id := public.pdoc_template_save(null, 'personal', 'Declaração de acompanhamento', 'Declaro que {{paciente_nome}} está em acompanhamento com {{profissional_nome}}, {{ profissional_registro }}, desde {{data_hoje}}.');
  select * into r from public.pdoc_template_list(false) where id = v_id;
  perform pg_temp.chk('B1 profissional cria modelo pessoal com campos válidos (com espaços dentro das chaves)', r.origin = 'pessoal' and r.can_edit and r.version = 1, r::text);
  perform pg_temp.expect('B2 campo desconhecido é recusado', '22023', $q$ select public.pdoc_template_save(null, 'personal', 'Com campo errado', 'Declaro que {{nome_do_paciente}} esteve aqui hoje.') $q$, 'INVALID_FIELD');
  perform pg_temp.expect('B3 chave solta é recusada', '22023', $q$ select public.pdoc_template_save(null, 'personal', 'Chave solta', 'Declaro que {{paciente_nome esteve aqui hoje.') $q$, 'INVALID_FIELD');
  perform pg_temp.expect('B4 texto curto demais é recusado', '22023', $q$ select public.pdoc_template_save(null, 'personal', 'Curto', 'oi') $q$, 'INVALID_BODY');
  perform pg_temp.expect('B5 título vazio é recusado', '22023', $q$ select public.pdoc_template_save(null, 'personal', '  ', 'Texto de modelo com tamanho suficiente.') $q$, 'INVALID_TITLE');
  perform pg_temp.expect('B6 título repetido do mesmo dono é recusado', '23505', $q$ select public.pdoc_template_save(null, 'personal', 'declaração de ACOMPANHAMENTO', 'Texto de modelo com tamanho suficiente.') $q$);
  perform public.pdoc_template_save(v_id, 'personal', 'Declaração de acompanhamento', 'Declaro que {{paciente_nome}} está em acompanhamento comigo, {{profissional_nome}}.');
  select * into r from public.pdoc_template_list(false) where id = v_id;
  perform pg_temp.chk('B7 editar muda o texto e sobe a versão', r.version = 2 and r.body like '%comigo%', r::text);
  perform pg_temp.chk('B8 salvar sem mudar não sobe a versão', public.pdoc_template_save(v_id, 'personal', 'Declaração de acompanhamento', r.body) = v_id and (select version from public.pdoc_template_list(false) where id = v_id) = 2, null);
  perform pg_temp.expect('B9 profissional comum não cria modelo da clínica', '42501', $q$ select public.pdoc_template_save(null, 'institutional', 'Da clínica', 'Texto de modelo com tamanho suficiente.') $q$);
  select id into v_dup from public.pdoc_template_list(false) where origin = 'plataforma';
  perform pg_temp.expect('B10 modelo Vertexa não se edita', '42501', format($q$ select public.pdoc_template_save(%L, 'personal', 'x', 'Texto de modelo com tamanho suficiente.') $q$, v_dup), 'PLATFORM_READONLY');
  perform pg_temp.expect('B11 modelo Vertexa não se arquiva', '42501', format($q$ select public.pdoc_template_archive(%L) $q$, v_dup), 'PLATFORM_READONLY');
  v_id2 := public.pdoc_template_duplicate(v_dup, 'personal');
  select * into r from public.pdoc_template_list(false) where id = v_id2;
  perform pg_temp.chk('B12 copiar o modelo Vertexa: cópia editável com o mesmo texto', r.origin = 'pessoal' and r.title = 'Cópia de Declaração de comparecimento' and r.can_edit and r.body like '%{{consulta_data}}%', r::text);
  perform pg_temp.as_user('pro2'); select count(*) into n from public.pdoc_template_list(true) where id in (v_id, v_id2);
  perform pg_temp.chk('B13 modelo pessoal só aparece para o dono', n = 0, n::text);
  perform pg_temp.expect('B14 outro profissional não edita o pessoal', 'P0002', format($q$ select public.pdoc_template_save(%L, 'personal', 'x', 'Texto de modelo com tamanho suficiente.') $q$, v_id));
  perform pg_temp.as_user('owner');
  v_inst := public.pdoc_template_save(null, 'institutional', 'Declaração de horário', 'Declaro que {{paciente_nome}} foi atendido(a) em {{clinica_nome}} no dia {{consulta_data}}.');
  perform pg_temp.chk('B15 admin cria modelo da clínica', exists (select 1 from public.pdoc_template_list(false) where id = v_inst and origin = 'clinica' and can_edit), null);
  perform pg_temp.as_user('pro2');
  perform pg_temp.chk('B16 profissional lê o modelo da clínica, sem editar', exists (select 1 from public.pdoc_template_list(false) where id = v_inst and not can_edit), null);
  perform pg_temp.expect('B17 profissional não edita o modelo da clínica', '42501', format($q$ select public.pdoc_template_save(%L, 'institutional', 'x', 'Texto de modelo com tamanho suficiente.') $q$, v_inst));
  perform pg_temp.as_user('gestor');
  perform pg_temp.chk('B18 Gestor edita o modelo da clínica (é configuração, sem dado de paciente)', exists (select 1 from public.pdoc_template_list(false) where id = v_inst and can_edit), null);
  perform pg_temp.as_user('other'); select count(*) into n from public.pdoc_template_list(true) where origin <> 'plataforma';
  perform pg_temp.chk('B19 outra clínica não vê modelos da clínica A', n = 0, n::text);
  perform pg_temp.as_user('pro');
  perform public.pdoc_template_archive(v_id);
  perform pg_temp.chk('B20 arquivado some da lista normal e aparece em «mostrar arquivados»', not exists (select 1 from public.pdoc_template_list(false) where id = v_id) and exists (select 1 from public.pdoc_template_list(true) where id = v_id and archived_at is not null), null);
  perform pg_temp.expect('B21 modelo arquivado não se edita', '22023', format($q$ select public.pdoc_template_save(%L, 'personal', 'Declaração de acompanhamento', 'Texto novo com tamanho suficiente.') $q$, v_id), 'TEMPLATE_ARCHIVED');
  perform public.pdoc_template_archive(v_id, false);
  perform pg_temp.chk('B22 restaurar devolve à lista', exists (select 1 from public.pdoc_template_list(false) where id = v_id and archived_at is null), null);
  perform pg_temp.as_user('recep');
  perform pg_temp.expect('B23 Recepção não salva modelo', '42501', $q$ select public.pdoc_template_save(null, 'personal', 'Recep', 'Texto de modelo com tamanho suficiente.') $q$);
  perform pg_temp.as_user('fin');
  perform pg_temp.expect('B24 Financeiro não salva modelo', '42501', $q$ select public.pdoc_template_save(null, 'personal', 'Fin', 'Texto de modelo com tamanho suficiente.') $q$);
  perform pg_temp.as_user('pro');
  perform pg_temp.expect('B25 não há escrita direta nos modelos', '42501', $q$ update public.patient_doc_templates set title = 'x' $q$);
  perform pg_temp.su();
end $t$;

-- ---------- C. Dados do cabeçalho da profissional ----------
do $t$
declare j jsonb;
begin
  perform pg_temp.as_user('pro');
  j := public.pdoc_profile_save(null, '  ', 'Rua Fictícia 100, Sala 2 — São José do Rio Preto/SP', '(17) 3000-0000');
  perform pg_temp.chk('C1 profissional grava endereço e telefone; registro em branco não muda o que já existe', j ->> 'registry_number' = 'CRM-SP 000001' and j ->> 'address' like 'Rua Fictícia 100%' and j ->> 'phone' = '(17) 3000-0000', j::text);
  j := public.pdoc_profile_save(null, 'CRM-SP 123456', 'Rua Fictícia 100, Sala 2 — São José do Rio Preto/SP', '(17) 3000-0000');
  perform pg_temp.chk('C2 profissional atualiza o registro', j ->> 'registry_number' = 'CRM-SP 123456' and public.pdoc_profile_get(null) ->> 'registry_number' = 'CRM-SP 123456', j::text);
  perform pg_temp.expect('C3 telefone inválido é recusado', '22023', $q$ select public.pdoc_profile_save(null, null, 'Rua', 'abc') $q$, 'INVALID_PHONE');
  perform pg_temp.expect('C4 registro curto demais é recusado', '22023', $q$ select public.pdoc_profile_save(null, 'ab', 'Rua', null) $q$, 'INVALID_REGISTRY');
  perform pg_temp.as_user('pro2');
  perform pg_temp.expect('C5 outro profissional não grava o cabeçalho de quem não é ele', '42501', format($q$ select public.pdoc_profile_save(%L, null, 'Rua', null) $q$, pg_temp.f('pro_pro')));
  perform pg_temp.expect('C6 nem lê', '42501', format($q$ select public.pdoc_profile_get(%L) $q$, pg_temp.f('pro_pro')));
  perform pg_temp.as_user('owner');
  j := public.pdoc_profile_save(pg_temp.f('pro_pronoreg'), 'CRN-3 000009', null, '(11) 99999-0000');
  perform pg_temp.chk('C7 admin da clínica grava o cabeçalho e o registro de um profissional da clínica', j ->> 'registry_number' = 'CRN-3 000009' and j ->> 'phone' = '(11) 99999-0000', j::text);
  perform pg_temp.su();
  update public.professionals set registry_number = null where id = pg_temp.f('pro_pronoreg');
  perform pg_temp.as_user('other');
  perform pg_temp.expect('C8 admin de outra clínica não grava', '42501', format($q$ select public.pdoc_profile_save(%L, null, 'Rua', null) $q$, pg_temp.f('pro_pro')));
  perform pg_temp.as_user('recep');
  perform pg_temp.expect('C9 Recepção não tem tela de profissional clínico: não lê cabeçalho de outro', '42501', format($q$ select public.pdoc_profile_get(%L) $q$, pg_temp.f('pro_pro')));
  perform pg_temp.su();
end $t$;

-- ---------- D. Campos para preencher ----------
do $t$
declare j jsonb; v_pat uuid := pg_temp.f('pat');
begin
  perform pg_temp.as_user('pro');
  j := public.pdoc_context(v_pat, pg_temp.f('ap'), null);
  perform pg_temp.chk('D1 contexto da consulta da agenda: paciente, profissional com registro, endereço e horário', j -> 'patient' ->> 'name' = 'Fulano patu' and j -> 'patient' ->> 'birth_date' = '1990-05-17' and j -> 'professional' ->> 'registry_number' = 'CRM-SP 123456'
    and j -> 'professional' ->> 'address' like 'Rua Fictícia%' and (j -> 'event' ->> 'start')::timestamptz = timestamptz '2026-12-03 09:15-03' and (j -> 'event' ->> 'end')::timestamptz = timestamptz '2026-12-03 10:00-03'
    and j ->> 'default_place' like 'Clínica Fictícia A — Rua Fictícia%' and (j ->> 'can_emit')::boolean, j::text);
  j := public.pdoc_context(v_pat, null, pg_temp.f('enc'));
  perform pg_temp.chk('D2 contexto do atendimento: início e fim do atendimento', j -> 'event' ->> 'source' = 'encounter' and (j -> 'event' ->> 'start')::timestamptz = timestamptz '2026-12-01 14:00-03' and (j -> 'event' ->> 'end')::timestamptz = timestamptz '2026-12-01 14:50-03', j::text);
  j := public.pdoc_context(v_pat);
  perform pg_temp.chk('D3 contexto da ficha: sem evento, com as consultas recentes para escolher', j -> 'event' = 'null'::jsonb and jsonb_array_length(j -> 'recent_appointments') = 1 and j -> 'recent_appointments' -> 0 ->> 'id' = pg_temp.f('ap')::text, j::text);
  perform pg_temp.expect('D4 consulta de outro paciente é recusada', '22023', format($q$ select public.pdoc_context(%L, %L, null) $q$, v_pat, pg_temp.f('ap2')), 'APPOINTMENT_INVALID');
  perform pg_temp.as_user('pronoreg');
  j := public.pdoc_context(v_pat);
  perform pg_temp.chk('D5 sem registro: abre o contexto mas avisa que não pode emitir', not (j ->> 'can_emit')::boolean, j::text);
  perform pg_temp.as_user('pro2');
  perform pg_temp.expect('D6 profissional sem vínculo com o paciente não abre', '42501', format($q$ select public.pdoc_context(%L) $q$, v_pat));
  foreach v_pat in array array[pg_temp.f('pat')] loop null; end loop;
  perform pg_temp.as_user('recep'); perform pg_temp.expect('D7 Recepção não abre o contexto', '42501', format($q$ select public.pdoc_context(%L) $q$, pg_temp.f('pat')));
  perform pg_temp.as_user('fin'); perform pg_temp.expect('D8 Financeiro não abre o contexto', '42501', format($q$ select public.pdoc_context(%L) $q$, pg_temp.f('pat')));
  perform pg_temp.as_user('estoq'); perform pg_temp.expect('D9 Estoque não abre o contexto', '42501', format($q$ select public.pdoc_context(%L) $q$, pg_temp.f('pat')));
  perform pg_temp.as_user('patu'); perform pg_temp.expect('D10 o próprio paciente não gera documento', '42501', format($q$ select public.pdoc_context(%L) $q$, pg_temp.f('pat')));
  perform pg_temp.su();
end $t$;

-- ---------- E. Emitir ----------
do $t$
declare j jsonb; j2 jsonb; v_doc uuid; v_req uuid := gen_random_uuid(); n int; d record; i record; v_pat uuid := pg_temp.f('pat'); v_tpl uuid; h jsonb;
        v_body text := 'Declaro, para os devidos fins, que Fulano patu, nascido(a) em 17/05/1990, CPF 529.982.247-25, esteve em consulta no dia 03/12/2026, das 09:15 às 10:00, em Clínica Fictícia A.';
begin
  perform pg_temp.as_user('pro');
  select id into v_tpl from public.pdoc_template_list(false) where origin = 'plataforma';
  j := public.pdoc_issue(v_pat, v_tpl, 'Declaração de comparecimento', v_body, timestamptz '2026-12-03 09:15-03', timestamptz '2026-12-03 10:00-03', 'Clínica Fictícia A — Rua Fictícia 100', pg_temp.f('ap'), null, '{"cpf":"52998224725"}'::jsonb, v_req);
  v_doc := (j ->> 'document_id')::uuid;
  perform pg_temp.su();
  select * into d from public.clinical_documents where id = v_doc;
  perform pg_temp.chk('E1 emitir cria documento clínico imutável do tipo declaração, do paciente, com o texto revisado, sem faixa de demonstração', d.doc_type = 'declaracao' and d.provider = 'vertexa' and not d.is_demo and d.patient_id = v_pat and d.content = v_body
    and d.title = 'Declaração de comparecimento' and d.items = '[]'::jsonb and d.patient_snapshot ->> 'cpf' = '52998224725' and d.professional_snapshot ->> 'registry_number' = 'CRM-SP 123456' and d.clinic_name = 'Clínica Fictícia A', d::text);
  select * into i from public.patient_document_issues where document_id = v_doc;
  perform pg_temp.chk('E2 guarda o cabeçalho, o local, o horário, o modelo e a consulta de origem', i.professional_address like 'Rua Fictícia 100%' and i.professional_phone = '(17) 3000-0000' and i.place like 'Clínica Fictícia A%' and i.event_start = timestamptz '2026-12-03 09:15-03'
    and i.event_end = timestamptz '2026-12-03 10:00-03' and i.template_id = v_tpl and i.template_title = 'Declaração de comparecimento' and i.agenda_appointment_id = pg_temp.f('ap'), i::text);
  perform pg_temp.as_user('pro');
  perform pg_temp.chk('E3 aparece na lista de documentos do paciente', exists (select 1 from jsonb_array_elements(public.doc_list(pg_temp.f('c'), v_pat)) x where x ->> 'id' = v_doc::text and x ->> 'doc_type' = 'declaracao' and not (x ->> 'is_demo')::boolean), null);
  perform pg_temp.chk('E4 doc_get devolve o documento completo', public.doc_get(v_doc) ->> 'content' = v_body, null);
  h := public.pdoc_header(v_doc);
  perform pg_temp.chk('E5 pdoc_header devolve o cabeçalho para o PDF', h ->> 'professional_phone' = '(17) 3000-0000' and h ->> 'place' like 'Clínica Fictícia A%' and h ->> 'template_title' = 'Declaração de comparecimento', h::text);
  j2 := public.pdoc_issue(v_pat, v_tpl, 'Declaração de comparecimento', v_body, null, null, null, null, null, '{}'::jsonb, v_req);
  perform pg_temp.su();
  select count(*) into n from public.clinical_documents where patient_id = v_pat and doc_type = 'declaracao';
  perform pg_temp.chk('E6 repetir o mesmo clique devolve o mesmo documento, sem duplicar', (j2 ->> 'already')::boolean and j2 ->> 'document_id' = v_doc::text and n = 1, j2::text);
  perform pg_temp.chk('E7 a emissão entra no log e na linha do tempo do paciente', exists (select 1 from public.fin_audit_log a where a.entity = 'clinical_document' and a.entity_id = v_doc)
    and exists (select 1 from public.activity_events e where e.patient_id = v_pat and e.type = 'document_signed' and e.payload ->> 'document_id' = v_doc::text), null);
  perform pg_temp.expect('E8 documento emitido não se altera', '55000', format($q$ update public.clinical_documents set content = 'outro' where id = %L $q$, v_doc));
  perform pg_temp.expect('E9 documento emitido não se apaga', '55000', format($q$ delete from public.clinical_documents where id = %L $q$, v_doc));
  perform pg_temp.expect('E10 cabeçalho emitido não se altera', '55000', format($q$ update public.patient_document_issues set place = 'outro' where document_id = %L $q$, v_doc));
  perform pg_temp.expect('E11 cabeçalho emitido não se apaga', '55000', format($q$ delete from public.patient_document_issues where document_id = %L $q$, v_doc));
  -- depois de emitido, mudar o modelo e o cabeçalho da profissional não muda o documento
  perform pg_temp.as_user('pro');
  perform public.pdoc_profile_save(null, null, 'Outro endereço, 999', '(17) 3111-1111');
  h := public.pdoc_header(v_doc);
  perform pg_temp.chk('E12 mudar o endereço depois não muda o documento já emitido', h ->> 'professional_address' like 'Rua Fictícia 100%', h::text);
  -- entradas inválidas
  perform pg_temp.expect('E13 campo sem preencher ({{...}}) não emite', '22023', format($q$ select public.pdoc_issue(%L, null, 'Declaração', 'Declaro que {{paciente_nome}} esteve aqui.', null, null, null) $q$, v_pat), 'FIELDS_PENDING');
  perform pg_temp.expect('E14 texto curto não emite', '22023', format($q$ select public.pdoc_issue(%L, null, 'Declaração', 'curto', null, null, null) $q$, v_pat), 'CONTENT_REQUIRED');
  perform pg_temp.expect('E15 título vazio não emite', '22023', format($q$ select public.pdoc_issue(%L, null, ' ', 'Texto da declaração com tamanho suficiente.', null, null, null) $q$, v_pat), 'TITLE_REQUIRED');
  perform pg_temp.expect('E16 fim antes do início não emite', '22023', format($q$ select public.pdoc_issue(%L, null, 'Declaração', 'Texto da declaração com tamanho suficiente.', timestamptz '2026-12-03 10:00-03', timestamptz '2026-12-03 09:00-03', null) $q$, v_pat), 'EVENT_INVALID');
  perform pg_temp.expect('E17 CPF inválido não emite', '22023', format($q$ select public.pdoc_issue(%L, null, 'Declaração', 'Texto da declaração com tamanho suficiente.', null, null, null, null, null, '{"cpf":"11111111111"}'::jsonb) $q$, v_pat), 'CPF_INVALID');
  perform pg_temp.expect('E18 consulta de outro paciente não emite', '22023', format($q$ select public.pdoc_issue(%L, null, 'Declaração', 'Texto da declaração com tamanho suficiente.', null, null, null, %L) $q$, v_pat, pg_temp.f('ap2')), 'APPOINTMENT_INVALID');
  insert into fx select 'tpl_personal', id from public.patient_doc_templates where title = 'Declaração de acompanhamento';
  perform pg_temp.as_user('pro2');
  perform pg_temp.expect('E19 modelo pessoal de outro profissional não pode ser usado', 'P0002', format($q$ select public.pdoc_issue(%L, %L, 'Declaração', 'Texto da declaração com tamanho suficiente.', null, null, null) $q$, pg_temp.f('pat2'), pg_temp.f('tpl_personal')));
  perform pg_temp.su();
end $t$;

-- ---------- F. Quem não emite; permissões de leitura do documento ----------
do $t$
declare v_pat uuid := pg_temp.f('pat'); n0 int; n1 int; k text; v_doc uuid; rows int;
begin
  select id into v_doc from public.clinical_documents where doc_type = 'declaracao' and patient_id = v_pat;
  select count(*) into n0 from public.clinical_documents;
  foreach k in array array['pronoreg','recep','fin','estoq','gestor','patu','other','owner','pro2'] loop
    perform pg_temp.as_user(k);
    perform pg_temp.expect('F1 ' || k || ' não emite declaração', '42501', format($q$ select public.pdoc_issue(%L, null, 'Declaração', 'Texto da declaração com tamanho suficiente.', null, null, null) $q$, v_pat));
  end loop;
  perform pg_temp.su();
  select count(*) into n1 from public.clinical_documents;
  perform pg_temp.chk('F2 nenhuma tentativa negada criou documento', n0 = n1, n0 || ' x ' || n1);
  perform pg_temp.as_user('recep');
  perform pg_temp.expect('F3 Recepção não lê o conteúdo do documento', '42501', format($q$ select public.doc_get(%L) $q$, v_doc));
  perform pg_temp.chk('F4 Recepção abre o cabeçalho (só para reenviar o PDF), sem conteúdo clínico', public.pdoc_header(v_doc) ? 'place' and not (public.pdoc_header(v_doc) ? 'content'), null);
  perform pg_temp.as_user('fin');
  perform pg_temp.expect('F5 Financeiro não abre o cabeçalho', '42501', format($q$ select public.pdoc_header(%L) $q$, v_doc));
  perform pg_temp.as_user('pro2');
  perform pg_temp.expect('F6 profissional sem vínculo não abre o cabeçalho', '42501', format($q$ select public.pdoc_header(%L) $q$, v_doc));
  perform pg_temp.as_user('other');
  perform pg_temp.expect('F7 outra clínica não abre o cabeçalho', '42501', format($q$ select public.pdoc_header(%L) $q$, v_doc));
  perform pg_temp.as_user('pro'); select count(*) into rows from public.patient_document_issues; perform pg_temp.chk('F8 profissional vinculado lê o cabeçalho pela RLS', rows = 1, rows::text);
  perform pg_temp.as_user('recep'); select count(*) into rows from public.patient_document_issues; perform pg_temp.chk('F9 Recepção não lê a tabela do cabeçalho diretamente', rows = 0, rows::text);
  perform pg_temp.expect('F10 não há escrita direta no cabeçalho', '42501', format($q$ insert into public.patient_document_issues (document_id, clinic_id, patient_id) values (%L, %L, %L) $q$, v_doc, pg_temp.f('c'), v_pat));
  perform pg_temp.su();
end $t$;

-- ---------- G. Receita/atestado/exames seguem como antes (regressão da E9) ----------
do $t$
declare s jsonb; j jsonb; v_pat uuid := pg_temp.f('pat'); d record;
begin
  perform pg_temp.as_user('pro');
  s := public.doc_open_session(pg_temp.f('c'), v_pat, 'atestado');
  j := public.doc_sign_demo((s ->> 'session_id')::uuid, 'Atestado', 'Atesto que o paciente está apto às atividades habituais.');
  perform pg_temp.su();
  select * into d from public.clinical_documents where id = (j ->> 'document_id')::uuid;
  perform pg_temp.chk('G1 atestado pelo provedor da clínica continua em demonstração', d.doc_type = 'atestado' and d.provider = 'demo' and d.is_demo, d::text);
  perform pg_temp.expect('G2 declaração por provedor demo não existe (is_demo e provider andam juntos)', '23514', format($q$ insert into public.clinical_documents (clinic_id, patient_id, professional_id, doc_type, title, content, provider, is_demo, signed_at, patient_snapshot, professional_snapshot, clinic_name, content_hash)
    values (%L, %L, %L, 'declaracao', 'x', 'xxxxxxxxxx', 'vertexa', true, now(), '{}', '{}', 'c', 'h') $q$, pg_temp.f('c'), v_pat, pg_temp.f('pro_pro')));
  perform pg_temp.expect('G3 tipo inexistente continua recusado', '23514', format($q$ insert into public.clinical_documents (clinic_id, patient_id, professional_id, doc_type, title, content, provider, is_demo, signed_at, patient_snapshot, professional_snapshot, clinic_name, content_hash)
    values (%L, %L, %L, 'outro', 'x', 'xxxxxxxxxx', 'vertexa', false, now(), '{}', '{}', 'c', 'h') $q$, pg_temp.f('c'), v_pat, pg_temp.f('pro_pro')));
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
