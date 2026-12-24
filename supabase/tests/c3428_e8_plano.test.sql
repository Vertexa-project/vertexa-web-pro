-- Prova SQL do plano de consulta e retorno (#3428 C15). Uso: scripts/c3428-e8-sql-proof.sh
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
create function pg_temp.expect(p_name text, p_like text, p_sql text) returns void language plpgsql as $$
declare v_msg text;
begin
  execute p_sql;
  insert into tr(name, ok, detail) values (p_name, false, 'passou sem erro');
exception when others then
  get stacked diagnostics v_msg = message_text;
  insert into tr(name, ok, detail) values (p_name, v_msg like p_like, v_msg);
end $$;
grant execute on function pg_temp.chk(text, boolean, text), pg_temp.as_user(uuid), pg_temp.su(), pg_temp.expect(text, text, text) to public;

do $t$
declare
  edu uuid := '00000000-0000-0000-0000-0000000000a2'; recep uuid := '00000000-0000-0000-0000-0000000000a4';
  medico uuid := '00000000-0000-0000-0000-0000000000a5'; mar uuid := '00000000-0000-0000-0000-0000000000f1';
  today date := private.brt_date(now()); enc uuid := '00000000-0000-0000-0000-0000000000e1';
  rid uuid; doc uuid; res jsonb; g jsonb; ms jsonb; n int;
  plan jsonb := '{"version":2,"modules":{},"printed":[{"key":"prioridades","title":"Prioridades","lines":["Dormir melhor"]}]}';
  bad jsonb;
begin
  insert into public.clinical_encounters (id, patient_id, final_fields)
    values (enc, mar, '{"avaliacao.impressao":{"value":"Síndrome do Ovário Policístico. Outra frase"},"plano.conduta":{"value":"Caminhar"}}');
  insert into public.clinical_encounter_items (encounter_id, kind, position, text, patient_visible)
    values (enc, 'hipotese', 1, 'Resistência à insulina', false), (enc, 'hipotese', 2, 'Deficiência de ferro', true);

  perform pg_temp.as_user(medico);
  -- hipótese oculta: recusada em qualquer lugar do conteúdo, sem diferença de acento ou caixa
  bad := jsonb_set(plan, '{printed,0,lines}', '["Investigar RESISTENCIA a insulina"]');
  rid := public.return_report_save(mar, null, bad, '[]'::jsonb);
  perform pg_temp.expect('H1 a conferência recusa hipótese oculta no que vai no PDF', '%hidden hypothesis%', format('select public.return_report_check(%L)', rid));
  perform public.return_report_save(mar, null, plan || '{"modules":{"pele":{"on":false,"text":"síndrome do ovário policístico"}}}'::jsonb, '[]'::jsonb);
  perform pg_temp.expect('H2 também recusa a do prontuário guardada em módulo desligado', '%hidden hypothesis%', format('select public.return_report_check(%L)', rid));
  insert into public.patient_documents (patient_id, uploaded_by_role, uploaded_by_professional_id, kind, title, file_path, mime_type, file_size_bytes)
    select mar, 'professional', p.id, 'report', 'Plano', mar || '/plano.pdf', 'application/pdf', 10 from public.professionals p where p.profile_id = medico returning id into doc;
  perform pg_temp.expect('H3 a aprovação confere de novo', '%hidden hypothesis%', format('select public.return_report_issue(%L, %L)', rid, doc));
  perform public.return_report_save(mar, null, jsonb_set(plan, '{printed,0,lines}', '["Hipótese em avaliação: Deficiência de ferro"]'), '[]'::jsonb);
  perform pg_temp.chk('H4 hipótese marcada como visível passa', (public.return_report_check(rid)->>'already')::boolean = false);

  -- versão 1 com data escolhida
  perform pg_temp.expect('D1 marco com data passada é recusado', '%past milestone%',
    format('select public.return_report_save(%L, null, %L::jsonb, %L::jsonb), public.return_report_check(%L)', mar, plan, jsonb_build_array(jsonb_build_object('kind','consult','weeks',1,'on',(today - 1)::text)), rid));
  ms := jsonb_build_array(jsonb_build_object('kind','consult','weeks',4,'on',(today + 33)::text), jsonb_build_object('kind','exams','weeks',6));
  perform public.return_report_save(mar, null, plan, ms);
  res := public.return_report_issue(rid, doc);
  perform pg_temp.chk('V1 aprova como versão 1 com dois marcos', res->>'version' = '1' and res->>'milestones' = '2', res::text);
  perform pg_temp.su();
  perform pg_temp.chk('V2 o marco cai na data escolhida e o outro nas semanas',
    (select array_agg(due_on order by due_on) from public.care_milestones where patient_id = mar and status = 'planned') = array[today + 33, today + 42]);
  perform pg_temp.chk('V3 guarda nome e data de quem aprovou', (select approved_by_name is not null and issued_at is not null from public.return_reports where id = rid));
  perform pg_temp.as_user(medico);
  res := public.return_report_issue(rid, doc);
  perform pg_temp.chk('I1 repetir a aprovação não duplica', (res->>'already')::boolean and res->>'milestones' = '2', res::text);
  g := public.return_report_get(mar);
  perform pg_temp.chk('G1 a última versão volta para o próximo rascunho', g->'last_content'->'printed' is not null and g->'draft' = 'null'::jsonb, g::text);

  -- o mesmo plano salvo de novo (outra aba) não vira versão
  rid := public.return_report_save(mar, null, plan, ms);
  perform pg_temp.chk('I2 plano igual ao aprovado hoje: a conferência diz que já foi', (public.return_report_check(rid)->>'already')::boolean);
  rid := public.return_report_save(mar, null, plan, jsonb_build_array(jsonb_build_object('kind','exams','weeks',6,'on',(today + 42)::text), ms->0));
  perform pg_temp.chk('I6 a data sugerida escolhida à mão é o mesmo plano', (public.return_report_check(rid)->>'already')::boolean);
  rid := public.return_report_save(mar, null, plan, jsonb_build_array(ms->0, jsonb_build_object('kind','exams','weeks',6,'on',(today + 43)::text)));
  perform pg_temp.chk('I7 um dia de diferença é plano novo', not (public.return_report_check(rid)->>'already')::boolean);
  perform public.return_report_save(mar, null, plan, ms);
  perform public.return_report_check(rid);
  perform pg_temp.su();
  select count(*) into n from public.return_reports where patient_id = mar;
  perform pg_temp.chk('I3 nada de versão nova nem rascunho sobrando', n = 1, n::text);
  perform pg_temp.chk('I4 um aviso por marco, sem repetição', (select count(*) from public.patient_reminders where patient_id = mar and done_at is null) = 2);
  perform pg_temp.chk('I5 um envio só', (select count(*) from public.patient_deliveries where patient_id = mar) = 1);

  -- versão 2 substitui as datas ainda planejadas
  perform pg_temp.as_user(medico);
  rid := public.return_report_save(mar, null, jsonb_set(plan, '{printed,0,lines}', '["Dormir melhor","Beber água"]'), jsonb_build_array(jsonb_build_object('kind','contact','weeks',2)));
  insert into public.patient_documents (patient_id, uploaded_by_role, uploaded_by_professional_id, kind, title, file_path, mime_type, file_size_bytes)
    select mar, 'professional', p.id, 'report', 'Plano 2', mar || '/plano2.pdf', 'application/pdf', 10 from public.professionals p where p.profile_id = medico returning id into doc;
  res := public.return_report_issue(rid, doc);
  perform pg_temp.su();
  perform pg_temp.chk('V7 o documento leva o número da versão', (select title like '% · versão 2' from public.patient_documents where id = doc));
  perform pg_temp.chk('V4 versão 2', res->>'version' = '2', res::text);
  perform pg_temp.chk('V5 só a data da versão 2 segue planejada', (select count(*) from public.care_milestones where patient_id = mar and status = 'planned') = 1);
  perform pg_temp.chk('V6 e só o aviso dela fica aberto', (select count(*) from public.patient_reminders where patient_id = mar and done_at is null) = 1);

  perform pg_temp.as_user(recep);
  perform pg_temp.expect('A1 Recepção não confere o plano', '%forbidden%', format('select public.return_report_check(%L)', rid));
  perform pg_temp.su();
  perform pg_temp.chk('A2 anon não executa as funções', not has_function_privilege('anon', 'public.return_report_check(uuid)', 'execute') and not has_function_privilege('authenticated', 'private.care_plan_hidden_hit(uuid,jsonb)', 'execute'));
end $t$;
select name, detail from tr where not ok order by n;
select case when ok then 'OK' else 'FALHA' end, name from tr where not ok;
select count(*) filter (where ok), count(*) filter (where not ok) from tr;
rollback;
