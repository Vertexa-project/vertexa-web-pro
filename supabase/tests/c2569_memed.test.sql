-- Prova SQL do cartao 2569 (Memed como provedor real de documentos clinicos). Fixture sintetica (copia da E9), Postgres local descartavel; nenhum dado real.
-- Uso: scripts/c2569-sql-proof.sh. Roda dentro de begin..rollback; a ultima consulta lista as asserções.
begin;
-- o stub local de profiles não tem e-mail (existe em produção: Profile.email)
alter table public.profiles add column if not exists email text;
alter table public.patients add column if not exists sex text; -- idem (patients.sex)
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

-- ---------- M. Memed como provedor real ----------
do $t$
declare c uuid := pg_temp.f('c'); j jsonb; s uuid; r jsonb; r2 jsonb; d uuid; n integer;
begin
  perform pg_temp.chk('M1 provedores prontos: demo e memed sim; nexodata não', private.doc_provider_ready('demo') and private.doc_provider_ready('memed') and not private.doc_provider_ready('nexodata'), null);
  perform pg_temp.as_user('owner');
  perform public.doc_set_provider(c, 'memed', 'prova 2569');
  perform pg_temp.as_user('pro');
  j := public.doc_my_access(c);
  perform pg_temp.chk('M2 clínica em memed: acesso mostra provider memed, pronto, emite, sem faixa de demonstração', j->>'provider' = 'memed' and (j->>'provider_ready')::boolean and (j->>'can_emit')::boolean and not (j->>'is_demo')::boolean, j::text);

  -- contexto da edge function
  j := public.memed_prescriber_context(pg_temp.f('pat'));
  perform pg_temp.chk('M3 contexto do prescritor: registro, e-mail do profissional, paciente e clínica; CPF ainda vazio', j#>>'{professional,registry_number}' = 'CRN-3 000001' and j#>>'{professional,cpf}' is null
    and (j#>>'{professional,id}')::uuid = pg_temp.f('pro_pro') and j#>>'{patient,name}' = 'Fulano patu' and j#>>'{clinic,name}' = 'Clínica Fictícia A', j::text);
  perform pg_temp.expect('M4 profissional fora da equipe do paciente não recebe contexto', '42501', format($q$select public.memed_prescriber_context(%L)$q$, pg_temp.f('pat2')));
  perform pg_temp.expect('M5 paciente de outra clínica: bloqueado', '42501', format($q$select public.memed_prescriber_context(%L)$q$, pg_temp.f('patb')));
  perform pg_temp.as_user('pronoreg');
  perform pg_temp.expect('M6 profissional sem registro/conselho: REGISTRY_REQUIRED', '42501', format($q$select public.memed_prescriber_context(%L)$q$, pg_temp.f('pat')), null);
  perform pg_temp.as_user('recep');
  perform pg_temp.expect('M7 Recepção não recebe contexto de prescritor', '42501', format($q$select public.memed_prescriber_context(%L)$q$, pg_temp.f('pat')));
  perform pg_temp.as_user('patu');
  perform pg_temp.expect('M7b o próprio paciente não recebe contexto', '42501', format($q$select public.memed_prescriber_context(%L)$q$, pg_temp.f('pat')));

  -- perfil do prescritor
  perform pg_temp.as_user('pro');
  perform pg_temp.expect('M8 CPF inválido recusado', '22023', $q$select public.memed_profile_save('11111111111', date '1980-01-01', 'SP')$q$, 'CPF_INVALID');
  perform pg_temp.expect('M8b UF inválida recusada', '22023', $q$select public.memed_profile_save('52998224725', date '1980-01-01', 'XX')$q$, 'UF_INVALID');
  perform pg_temp.expect('M8c nascimento no futuro recusado', '22023', $q$select public.memed_profile_save('52998224725', current_date + 1, 'SP')$q$, 'BIRTH_INVALID');
  r := public.memed_profile_save('529.982.247-25', date '1980-02-03', 'sp');
  perform pg_temp.chk('M9 perfil salvo (CPF só dígitos, UF maiúscula)', r->>'cpf' = '52998224725' and r->>'birth_date' = '1980-02-03' and r->>'council_uf' = 'SP', r::text);
  j := public.memed_prescriber_context(pg_temp.f('pat'));
  perform pg_temp.chk('M10 contexto passa a trazer CPF, nascimento e UF', j#>>'{professional,cpf}' = '52998224725' and j#>>'{professional,council_uf}' = 'SP', j::text);
  perform pg_temp.as_user('pro2');
  perform pg_temp.chk('M11 cada profissional enxerga só o próprio perfil', public.memed_profile_get()->>'cpf' is null, null);
  perform pg_temp.expect('M12 tabela de perfil não é lida direto pelo navegador', '42501', $q$select * from public.professional_memed_profile$q$);
  perform pg_temp.su();
  perform pg_temp.chk('M13 anon sem execução nas RPCs novas', not has_function_privilege('anon', 'public.memed_prescriber_context(uuid)', 'execute') and not has_function_privilege('anon', 'public.memed_profile_save(text,date,text)', 'execute')
    and not has_function_privilege('anon', 'public.memed_invalidate_prescription(text,text)', 'execute') and not has_function_privilege('authenticated', 'private.memed_my_professional()', 'execute'), null);

end $t$;

-- ---------- N. Emitir (sessão pelo usuário + ingestão pela service_role) e excluir (prescricaoExcluida) ----------
do $t$
declare c uuid := pg_temp.f('c'); s uuid; r jsonb; r2 jsonb; r3 jsonb; d public.clinical_documents; n integer; j jsonb;
begin
  perform pg_temp.as_user('pro');
  s := pg_temp.open('receita');
  perform pg_temp.su();
  execute 'set local role service_role';
  r := public.doc_ingest_signed(s, 'memed', '9876543', 'Receita Memed 9876543', 'Prescrição emitida pela Memed (nº 9876543).',
    '[{"name":"Dipirona 500 mg","dose":"500 mg","posology":"1 comprimido de 6 em 6 horas","quantity":"1 caixa"}]'::jsonb, '2026-12-17T15:00:00Z', null, 'c/p/9876543.pdf');
  r2 := public.doc_ingest_signed(s, 'memed', '9876543', 'Receita Memed 9876543', 'x', '[{"name":"x","dose":"x","posology":"x","quantity":"x"}]'::jsonb, now(), null, null);
  perform pg_temp.su();
  select * into d from public.clinical_documents where provider = 'memed' and external_id = '9876543';
  select count(*) into n from public.clinical_documents where provider = 'memed';
  perform pg_temp.chk('N1 documento da Memed gravado: provedor memed, não é demo, id externo, PDF no bucket, signed_at da Memed, emitente = profissional da sessão',
    d.id is not null and not d.is_demo and d.doc_type = 'receita' and d.provider_pdf_path = 'c/p/9876543.pdf' and d.signed_at = '2026-12-17T15:00:00Z'::timestamptz and d.professional_id = pg_temp.f('pro_pro'), row_to_json(d)::text);
  perform pg_temp.chk('N2 mesmo id externo emitido de novo não duplica', (r2->>'duplicate')::boolean and r2->>'document_id' = r->>'document_id' and n = 1, r2::text);
  perform pg_temp.as_user('pro');
  j := public.doc_list(c, pg_temp.f('pat'));
  perform pg_temp.chk('N3 aparece na lista do paciente com provider memed', jsonb_array_length(j) = 1 and j->0->>'provider' = 'memed' and not (j->0->>'is_demo')::boolean and not (j->0->>'invalidated')::boolean, j::text);
  perform pg_temp.as_user('pro2');
  perform pg_temp.chk('N4 excluir sem acesso ao paciente: não encontra e não invalida', (public.memed_invalidate_prescription('9876543')->>'found')::boolean is false, null);
  perform pg_temp.as_user('recep');
  perform pg_temp.chk('N4b Recepção também não invalida', (public.memed_invalidate_prescription('9876543')->>'found')::boolean is false, null);
  perform pg_temp.as_user('pro');
  perform pg_temp.chk('N5 id desconhecido: found=false', (public.memed_invalidate_prescription('0000')->>'found')::boolean is false, null);
  r3 := public.memed_invalidate_prescription('9876543', 'Excluída na Memed');
  perform pg_temp.chk('N6 prescricaoExcluida invalida o documento (não apaga)', (r3->>'found')::boolean and not (r3->>'already')::boolean
    and (select count(*) from public.clinical_document_marks where document_id = d.id and kind = 'invalidated' and reason = 'Excluída na Memed') = 1
    and (select count(*) from public.clinical_documents where id = d.id) = 1, r3::text);
  r3 := public.memed_invalidate_prescription('9876543');
  perform pg_temp.chk('N7 excluir duas vezes é idempotente', (r3->>'found')::boolean and (r3->>'already')::boolean, r3::text);
  j := public.doc_list(c, pg_temp.f('pat'));
  perform pg_temp.chk('N8 a lista mostra o documento como invalidado', (j->0->>'invalidated')::boolean, j::text);
  perform pg_temp.expect('N9 reenviar documento invalidado é recusado', '22023', format($q$select public.doc_resend(%L)$q$, d.id), 'DOCUMENT_INVALIDATED');
  perform pg_temp.expect('N10 id externo vazio recusado', '22023', $q$select public.memed_invalidate_prescription('  ')$q$, 'EXTERNAL_ID_REQUIRED');
  perform pg_temp.su();
end $t$;

-- ---------- O. O demo continua igual ----------
do $t$
declare c uuid := pg_temp.f('c'); s uuid; r jsonb; p text;
begin
  perform pg_temp.as_user('owner');
  perform public.doc_set_provider(c, 'demo', 'volta ao padrão');
  perform pg_temp.as_user('pro');
  s := pg_temp.open('atestado');
  r := public.doc_sign_demo(s, 'Atestado', 'Repouso por 2 dias.', '[]'::jsonb, '{}'::jsonb);
  perform pg_temp.chk('O1 clínica em demo: abre sessão e assina como antes, marcado como demonstração', (r->>'document_id') is not null
    and (select is_demo and provider = 'demo' from public.clinical_documents where id = (r->>'document_id')::uuid), r::text);
  perform pg_temp.expect('O2 com a clínica em demo, o contexto da Memed é recusado (PROVIDER_NOT_MEMED)', '22023', format($q$select public.memed_prescriber_context(%L)$q$, pg_temp.f('pat')), 'PROVIDER_NOT_MEMED');
  perform pg_temp.su();
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
