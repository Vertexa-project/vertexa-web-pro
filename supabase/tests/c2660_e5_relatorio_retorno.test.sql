-- Prova SQL da Entrega 5 (Quadro #2660): relatório de retorno, marcos "daqui a X semanas", aviso ao paciente, entrega do PDF. Postgres LOCAL descartável. Uso: scripts/c2660-e5-sql-proof.sh
-- Fixture vem do p6_stub: Admin A (a1), Edu A (a2, acompanha Mariana f1 e Paulo f2), Nutri A (a3, idem), Recepção A (a4, papel recepcao),
-- Médico A (a5, acompanha só Mariana), Admin B (b1); pacientes Mariana f1 (c1), Paulo f2 (c2), Zélia f3 (c3, clínica B).
begin;
create temp table tr (n serial, name text, ok boolean, detail text);
grant all on tr to authenticated; grant usage, select on sequence tr_n_seq to authenticated;
create function pg_temp.chk(p_name text, p_ok boolean, p_detail text default null) returns void language sql as
$$ insert into tr(name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.as_user(p_prof uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from public.profiles where id = p_prof), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.su() returns void language plpgsql as $$ begin execute 'reset role'; end $$;
create function pg_temp.expect(p_name text, p_state text, p_sql text) returns void language plpgsql as $$
declare v_state text; v_msg text;
begin
  execute p_sql;
  insert into tr(name, ok, detail) values (p_name, p_state is null, case when p_state is null then 'ok' else 'passou sem erro' end);
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
  insert into tr(name, ok, detail) values (p_name, v_state = p_state, v_state || ' ' || v_msg);
end $$;
grant execute on function pg_temp.chk(text, boolean, text), pg_temp.as_user(uuid), pg_temp.su(), pg_temp.expect(text, text, text) to public;


do $t$
declare
  admin uuid := '00000000-0000-0000-0000-0000000000a1'; edu uuid := '00000000-0000-0000-0000-0000000000a2';
  recep uuid := '00000000-0000-0000-0000-0000000000a4'; medico uuid := '00000000-0000-0000-0000-0000000000a5';
  admb uuid := '00000000-0000-0000-0000-0000000000b1'; pacmar uuid := '00000000-0000-0000-0000-0000000000c1';
  mar uuid := '00000000-0000-0000-0000-0000000000f1'; pau uuid := '00000000-0000-0000-0000-0000000000f2'; zel uuid := '00000000-0000-0000-0000-0000000000f3';
  today date := private.brt_date(now()); rid uuid; rid2 uuid; doc uuid; doc2 uuid; docpac uuid; res jsonb; res2 jsonb; g jsonb; n int; ms jsonb; q jsonb;
  m_ret uuid; m_exm uuid;
begin
  insert into public.clinical_encounters (id, patient_id) values ('00000000-0000-0000-0000-0000000000e9', pau);
  ---------------------------------------------------------------- A) rascunho: só equipe clínica com acesso ao paciente
  perform pg_temp.as_user(medico);
  rid := public.return_report_save(mar, null, '{"sections":[{"key":"conduta","title":"O que foi decidido","paragraphs":["Texto da conduta de Mariana Teste"]}]}'::jsonb,
                                   '[{"kind":"consult","weeks":4},{"kind":"exams","weeks":6}]'::jsonb);
  perform pg_temp.chk('A1 médico que acompanha a paciente salva o rascunho', rid is not null, null);
  perform pg_temp.chk('A2 salvar de novo atualiza o MESMO rascunho (um por paciente)', public.return_report_save(mar, null, '{"sections":[]}'::jsonb, '[{"kind":"consult","weeks":4}]'::jsonb) = rid, null);
  g := public.return_report_get(mar);
  perform pg_temp.chk('A3 ler o rascunho devolve conteúdo e marcos salvos por último', (g->'draft'->>'id')::uuid = rid and jsonb_array_length(g->'draft'->'milestones') = 1 and g->>'last_issued_on' is null, g::text);
  perform pg_temp.expect('A4 médico sem vínculo com o paciente não salva', '42501', format('select public.return_report_save(%L, null, ''{}''::jsonb, ''[]''::jsonb)', pau));
  perform pg_temp.su();
  perform pg_temp.as_user(recep);
  perform pg_temp.expect('A5 Recepção não lê o relatório', '42501', format('select public.return_report_get(%L)', mar));
  perform pg_temp.expect('A6 Recepção não salva relatório', '42501', format('select public.return_report_save(%L, null, ''{}''::jsonb, ''[]''::jsonb)', mar));
  perform pg_temp.chk('A7 Recepção não lê a tabela direto (RLS)', (select count(*) from public.return_reports) = 0, null);
  perform pg_temp.su();
  perform pg_temp.as_user(admb);
  perform pg_temp.expect('A8 admin de outra clínica não lê nem salva', '42501', format('select public.return_report_get(%L)', mar));
  perform pg_temp.su();
  perform pg_temp.as_user(pacmar);
  perform pg_temp.chk('A9 o paciente não lê o rascunho (nem relatório nenhum) pela tabela', (select count(*) from public.return_reports) = 0, null);
  perform pg_temp.su();
  perform pg_temp.as_user(medico);
  perform pg_temp.expect('A10 semanas fora de 1..52 recusadas', '22023', format('select public.return_report_save(%L, null, ''{}''::jsonb, ''[{"kind":"consult","weeks":0}]''::jsonb)', mar));
  perform pg_temp.expect('A11 tipo de marco inválido recusado', '22023', format('select public.return_report_save(%L, null, ''{}''::jsonb, ''[{"kind":"x","weeks":3}]''::jsonb)', mar));
  perform pg_temp.expect('A12 mais de 8 marcos recusados', '22023', format('select public.return_report_save(%L, null, ''{}''::jsonb, %L::jsonb)', mar,
    (select jsonb_agg(jsonb_build_object('kind','contact','weeks',2)) from generate_series(1,9))));
  perform pg_temp.expect('A13 atendimento de outro paciente recusado', '22023', format('select public.return_report_save(%L, %L, ''{}''::jsonb, ''[]''::jsonb)', mar,
    '00000000-0000-0000-0000-0000000000e9'));
  perform pg_temp.su();

  ---------------------------------------------------------------- B) emitir: entrega + marcos + avisos
  insert into public.patient_documents (patient_id, uploaded_by_role, uploaded_by_professional_id, kind, title, file_path, mime_type, file_size_bytes)
  values (pau, 'professional', '00000000-0000-0000-0000-0000000000e2', 'report', 'outro.pdf', pau || '/rr2.pdf', 'application/pdf', 5000) returning id into doc2;
  perform pg_temp.as_user(medico);
  perform public.return_report_save(mar, null, '{"sections":[{"key":"conduta","title":"O que foi decidido","paragraphs":["x"]}]}'::jsonb,
                                    '[{"kind":"consult","weeks":4},{"kind":"exams","weeks":6},{"kind":"contact","weeks":2}]'::jsonb);
  insert into public.patient_documents (patient_id, uploaded_by_role, uploaded_by_professional_id, kind, title, file_path, mime_type, file_size_bytes)
  values (mar, 'professional', '00000000-0000-0000-0000-0000000000e5', 'report', 'relatorio-retorno.pdf', mar || '/rr1.pdf', 'application/pdf', 5000) returning id into doc;
  perform pg_temp.expect('B1 documento de OUTRO paciente não serve para emitir', '22023', format('select public.return_report_issue(%L, %L)', rid, doc2));
  perform pg_temp.su();
  perform pg_temp.as_user(recep);
  perform pg_temp.expect('B2 Recepção não emite', '42501', format('select public.return_report_issue(%L, %L)', rid, doc));
  perform pg_temp.su();
  perform pg_temp.as_user(medico);
  res := public.return_report_issue(rid, doc);
  perform pg_temp.su();
  perform pg_temp.chk('B3 emitir devolve 3 marcos criados', (res->>'milestones')::int = 3 and (res->>'already')::boolean = false, res::text);
  perform pg_temp.chk('B4 relatório fica emitido com a data de hoje e o documento', (select status = 'issued' and issued_on = today and document_id = doc from public.return_reports where id = rid), null);
  perform pg_temp.chk('B5 o PDF foi entregue ao paciente como relatório (uma entrega)', (select count(*) = 1 and bool_and(kind = 'relatorio') from public.patient_deliveries where document_id = doc), null);
  perform pg_temp.chk('B6 paciente recebeu notificação do documento', (select count(*) = 1 from public.notifications where patient_id = mar and title = 'Novo documento da clínica'), null);
  perform pg_temp.chk('B7 marcos nascem com data = hoje + semanas×7 (planejados, do relatório)',
    (select array_agg(due_on order by day_offset) from public.care_milestones where report_id = rid) = array[today + 14, today + 28, today + 42]
    and (select bool_and(status = 'planned') from public.care_milestones where report_id = rid), null);
  perform pg_temp.chk('B8 nomes dos marcos vêm do catálogo (sem texto livre)',
    (select array_agg(title order by day_offset) from public.care_milestones where report_id = rid) = array['Conversa de acompanhamento','Consulta de retorno','Reavaliar exames'], null);
  perform pg_temp.chk('B9 cronograma vazio foi criado só com os marcos do relatório (sem D0/D15…)', (select count(*) = 3 from public.care_milestones where patient_id = mar), null);
  perform pg_temp.chk('B10 um aviso do paciente por marco, com a mesma data', (select count(*) = 3 and bool_and(r.due_on = m.due_on and r.notify_patient and r.kind = 'return' and r.done_at is null)
      from public.patient_reminders r join public.care_milestones m on m.id = r.care_milestone_id where m.report_id = rid), null);
  -- idempotência
  perform pg_temp.as_user(medico);
  res2 := public.return_report_issue(rid, doc);
  perform pg_temp.su();
  perform pg_temp.chk('B11 emitir de novo o mesmo relatório não duplica marcos, avisos nem entrega',
    (res2->>'already')::boolean and (select count(*) from public.care_milestones where patient_id = mar) = 3
    and (select count(*) from public.patient_reminders where patient_id = mar) = 3 and (select count(*) from public.patient_deliveries where patient_id = mar) = 1, res2::text);
  perform pg_temp.as_user(medico);
  perform pg_temp.expect('B12 emitir o mesmo relatório com outro documento é recusado', '22023', format('select public.return_report_issue(%L, %L)', rid, doc2));
  perform pg_temp.su();

  perform pg_temp.as_user(medico);
  g := public.return_report_get(mar);
  perform pg_temp.chk('B13 depois de emitir não há rascunho e o período recomeça na data da emissão', g->'draft' = 'null'::jsonb and (g->>'last_issued_on')::date = today, g::text);
  perform pg_temp.su();

  ---------------------------------------------------------------- C) o que cada papel enxerga
  perform pg_temp.as_user(recep);
  q := public.care_schedule_get(mar);
  perform pg_temp.chk('C1 Recepção vê marco (nome + data) pelo cronograma, sem nome de exame',
    jsonb_array_length(q->'milestones') = 3 and (q->'clinical')::text = 'false'
    and (select bool_and(m->'exam_names' = '[]'::jsonb) from jsonb_array_elements(q->'milestones') m), q::text);
  perform pg_temp.chk('C2 Recepção continua sem ler o conteúdo do relatório', (select count(*) from public.return_reports) = 0, null);
  perform pg_temp.su();
  perform pg_temp.as_user(pacmar);
  perform pg_temp.chk('C3 paciente vê os 3 avisos dele e a entrega, mas não a tabela do relatório',
    (select count(*) from public.patient_reminders) = 3 and (select count(*) from public.patient_deliveries) = 1 and (select count(*) from public.return_reports) = 0
    and (select count(*) from public.care_milestones) = 3, null);
  perform pg_temp.su();

  ---------------------------------------------------------------- D) marco ↔ aviso
  select id into m_ret from public.care_milestones where report_id = rid and kind = 'consult';
  select id into m_exm from public.care_milestones where report_id = rid and kind = 'exams';
  perform pg_temp.as_user(recep);
  perform public.set_care_milestone_status(m_ret, 'done');
  perform pg_temp.su();
  perform pg_temp.chk('D1 marcar o marco como feito fecha o aviso do paciente', (select done_at is not null from public.patient_reminders where care_milestone_id = m_ret), null);
  perform pg_temp.as_user(recep);
  perform public.set_care_milestone_status(m_ret, 'planned');
  perform pg_temp.su();
  perform pg_temp.chk('D2 reabrir o marco reabre o aviso', (select done_at is null from public.patient_reminders where care_milestone_id = m_ret), null);
  perform pg_temp.as_user(recep);
  perform public.reschedule_care_milestone(m_exm, today + 50);
  perform pg_temp.su();
  perform pg_temp.chk('D3 remarcar o marco move a data do aviso', (select due_on = today + 50 from public.patient_reminders where care_milestone_id = m_exm), null);

  ---------------------------------------------------------------- E) um segundo relatório convive com o primeiro; retorno antigo não bloqueia
  perform pg_temp.as_user(edu);
  rid2 := public.return_report_save(mar, null, '{"sections":[]}'::jsonb, '[{"kind":"consult","weeks":8}]'::jsonb);
  insert into public.patient_documents (patient_id, uploaded_by_role, uploaded_by_professional_id, kind, title, file_path, mime_type, file_size_bytes)
  values (mar, 'professional', '00000000-0000-0000-0000-0000000000e2', 'report', 'relatorio-retorno-2.pdf', mar || '/rr3.pdf', 'application/pdf', 5000) returning id into docpac;
  res := public.return_report_issue(rid2, docpac);
  perform pg_temp.su();
  perform pg_temp.chk('E1 segundo relatório cria o marco no MESMO cronograma e mais um aviso (avisos de marco não disputam o "um retorno aberto")',
    (res->>'milestones')::int = 1 and (select count(distinct schedule_id) = 1 from public.care_milestones where patient_id = mar)
    and (select count(*) = 4 from public.patient_reminders where patient_id = mar and kind = 'return' and done_at is null), null);
  perform pg_temp.as_user(edu);
  perform public.upsert_patient_reminder(mar, 'return', null, today + 90);
  perform pg_temp.su();
  perform pg_temp.chk('E2 o lembrete de retorno manual (A2) cria a SUA linha e não adota nenhum aviso de marco', (select count(*) = 5 from public.patient_reminders where patient_id = mar)
    and (select count(*) = 1 from public.patient_reminders where patient_id = mar and care_milestone_id is null)
    and (select count(*) = 4 from public.patient_reminders r join public.care_milestones m on m.id = r.care_milestone_id where r.patient_id = mar and r.due_on = m.due_on), null);
  perform pg_temp.as_user(edu);
  perform public.return_report_discard(gen_random_uuid());
  perform pg_temp.chk('E3 descartar rascunho inexistente não dá erro', true, null);
  perform pg_temp.su();

  ---------------------------------------------------------------- F) descartar e estrutura
  perform pg_temp.as_user(edu);
  rid := public.return_report_save(pau, null, '{"sections":[]}'::jsonb, '[]'::jsonb);
  perform public.return_report_discard(rid);
  perform pg_temp.su();
  perform pg_temp.chk('F1 descartar remove o rascunho', not exists (select 1 from public.return_reports where id = rid), null);
  perform pg_temp.chk('F2 funções novas são security definer com search_path vazio', (
    select count(*) = 4 and bool_and(p.prosecdef) and bool_and(coalesce(p.proconfig, '{}') @> array['search_path=""'])
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('return_report_get','return_report_save','return_report_discard','return_report_issue')), null);
  perform pg_temp.chk('F3 anon não executa; authenticated não escreve direto', (
    not has_function_privilege('anon', 'public.return_report_issue(uuid,uuid)', 'execute') and not has_function_privilege('anon', 'public.return_report_get(uuid)', 'execute')
    and not has_table_privilege('authenticated', 'public.return_reports', 'insert') and not has_table_privilege('authenticated', 'public.return_reports', 'update')), null);
  perform pg_temp.chk('F4 RLS ligada em return_reports', (select relrowsecurity from pg_class where oid = 'public.return_reports'::regclass), null);
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
