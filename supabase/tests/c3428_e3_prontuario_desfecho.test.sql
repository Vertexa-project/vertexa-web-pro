-- Prova SQL do Quadro #3428 · Entrega 3 (Postgres LOCAL descartável). Uso: scripts/c3428-e3-sql-proof.sh
\set QUIET on
create temp table tr (n serial, name text, ok boolean, detail text);
grant all on tr to authenticated; grant usage, select on sequence tr_n_seq to authenticated;
create function pg_temp.chk(p_name text, p_ok boolean, p_detail text default null) returns void language sql as
$$ insert into tr(name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
-- roda p_sql como o usuário; p_err = trecho esperado do erro (null = tem de passar)
create function pg_temp.run(p_name text, p_prof uuid, p_sql text, p_err text default null) returns void language plpgsql as $$
declare v_msg text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from public.profiles where id = p_prof), 'role', 'authenticated')::text, true);
  begin
    execute 'set local role authenticated';
    execute p_sql;
    execute 'reset role';
    perform pg_temp.chk(p_name, p_err is null, case when p_err is not null then 'passou sem erro' end);
  exception when others then
    get stacked diagnostics v_msg = message_text;
    execute 'reset role';
    perform pg_temp.chk(p_name, p_err is not null and v_msg ilike '%' || p_err || '%', v_msg);
  end;
end $$;
create function pg_temp.val(p_prof uuid, p_sql text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from public.profiles where id = p_prof), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated'; execute p_sql into r; execute 'reset role'; return r;
end $$;

do $t$
declare
  admin uuid := 'b6f0fb90-7e8b-4116-a9c0-fdf7b33f6e8e'; adm_prof uuid := '90df80ab-7162-4151-82a4-fbf5b033b396';
  bia uuid := '00000000-0000-0000-0000-0000000000a5'; bia_prof uuid := '8bed7723-e1b3-4188-b3a4-575911fea3fa';
  recep uuid := '00000000-0000-0000-0000-0000000000a4'; outra uuid := '00000000-0000-0000-0000-0000000000a2'; pac uuid := '00000000-0000-0000-0000-0000000000a1';
  qa uuid := '0772a4aa-bf03-482b-8512-ea6557f06a04'; mar uuid := 'cc2a636b-aec9-4132-afe7-475d293d67de';
  e0 uuid; e1 uuid; e2 uuid; e3 uuid; doc uuid; a1 uuid; a2 uuid; a3 uuid; a4 uuid; a5 uuid; a6 uuid; j jsonb; n int; before text; after text;
  yesterday timestamptz := now() - interval '1 day'; closing jsonb;
begin
  -- A) opção desligada: tudo como hoje
  perform pg_temp.chk('A0 a migração não liga nada', (select count(*) from public.clinic_features) = 0);
  e0 := pg_temp.val(bia, format('select public.clinical_start_encounter(%L)', mar));
  perform pg_temp.run('A1 opção desligada: não salva fechamento', bia, format('select public.clinical_closing_save(%L, ''{}'')', e0), 'FEATURE_OFF');
  perform pg_temp.run('A2 opção desligada: finaliza sem retorno nem exames', bia, format('select public.clinical_finalize(%L)', e0));
  perform pg_temp.chk('A3 opção desligada: nenhum marco', (select count(*) from public.care_milestones) = 0 and (select count(*) from public.care_schedules) = 0);
  perform pg_temp.chk('A4 desligada: Hoje sem pendências', (pg_temp.val(bia, format('select public.agenda_pending_outcomes(%L)', qa))::jsonb ->> 'enabled') = 'false');

  -- B) quem liga
  perform pg_temp.run('B1 médica (não admin) não liga', bia, format('select public.clinic_feature_set(%L, ''structured_closing'', true)', qa), 'FORBIDDEN');
  perform pg_temp.run('B2 recepção não liga', recep, format('select public.clinic_feature_set(%L, ''structured_closing'', true)', qa), 'FORBIDDEN');
  perform pg_temp.run('B3 admin de outra clínica não liga', outra, format('select public.clinic_feature_set(%L, ''structured_closing'', true)', qa), 'FORBIDDEN');
  perform pg_temp.run('B4 admin liga', admin, format('select public.clinic_feature_set(%L, ''structured_closing'', true)', qa));
  perform pg_temp.chk('B5 fica quem e quando', exists (select 1 from public.clinic_features where clinic_id = qa and enabled and updated_by_profile_id = admin and updated_at is not null));
  perform pg_temp.chk('B6 a própria clínica lê', pg_temp.val(bia, 'select count(*) from public.clinic_features')::int = 1);
  perform pg_temp.chk('B7 outra clínica não lê', pg_temp.val(outra, 'select count(*) from public.clinic_features')::int = 0);
  perform pg_temp.run('B8 ninguém escreve direto na tabela', admin, 'update public.clinic_features set enabled = false', 'permission denied');

  -- C) fechamento
  e1 := pg_temp.val(bia, format('select public.clinical_start_encounter(%L)', mar));
  perform pg_temp.run('C1 não fecha sem prazo de retorno', bia, format('select public.clinical_finalize(%L)', e1), 'RETURN_REQUIRED');
  closing := '{"diagnoses":[{"text":"Sobrepeso","cid":"e66.3"},{"text":"  "}],"hypotheses":[{"text":"Resistência à insulina"},{"text":"Hipotireoidismo","visible":true}],"conducts":[{"text":"Caminhar"}],"no_exams":false,"return_in_days":30}';
  perform pg_temp.run('C2 salva o fechamento', bia, format('select public.clinical_closing_save(%L, %L)', e1, closing));
  perform pg_temp.chk('C3 CID é o digitado; linha vazia não entra', (select string_agg(text || '|' || coalesce(cid, '-'), ';') from public.clinical_encounter_items where encounter_id = e1 and kind = 'diagnostico') = 'Sobrepeso|E66.3');
  perform pg_temp.chk('C4 hipótese nasce oculta; visível só quando marcada', (select string_agg(patient_visible::text, ',' order by position) from public.clinical_encounter_items where encounter_id = e1 and kind = 'hipotese') = 'false,true');
  perform pg_temp.run('C5 com retorno, não fecha sem exames nem "nenhum exame"', bia, format('select public.clinical_finalize(%L)', e1), 'EXAMS_REQUIRED');
  perform pg_temp.run('C6 prazo fora de 30/60/90 recusado', bia, format('select public.clinical_closing_save(%L, ''{"return_in_days":45}'')', e1), 'INVALID_RETURN');
  perform pg_temp.run('C7 data no passado recusada', bia, format('select public.clinical_closing_save(%L, ''{"return_on":"2020-01-01"}'')', e1), 'INVALID_RETURN');
  perform pg_temp.run('C8 recepção não salva', recep, format('select public.clinical_closing_save(%L, %L)', e1, closing), 'FORBIDDEN');
  perform pg_temp.run('C9 outra clínica não salva', outra, format('select public.clinical_closing_save(%L, %L)', e1, closing), 'FORBIDDEN');
  perform pg_temp.run('C10 outra clínica não fecha', outra, format('select public.clinical_finalize(%L)', e1), 'FORBIDDEN');
  perform pg_temp.chk('C11 recepção não lê itens', pg_temp.val(recep, 'select count(*) from public.clinical_encounter_items')::int = 0);
  perform pg_temp.chk('C12 outra clínica não lê itens', pg_temp.val(outra, 'select count(*) from public.clinical_encounter_items')::int = 0);
  perform pg_temp.chk('C13 paciente não lê itens', pg_temp.val(pac, 'select count(*) from public.clinical_encounter_items')::int = 0);
  perform pg_temp.chk('C14 médica lê itens', pg_temp.val(bia, 'select count(*) from public.clinical_encounter_items')::int = 4);
  perform pg_temp.run('C15 fecha com "nenhum exame"', bia, format('select public.clinical_closing_save(%L, %L)', e1, closing || '{"no_exams":true}'));
  perform pg_temp.run('C16 finaliza', bia, format('select public.clinical_finalize(%L)', e1));
  perform pg_temp.chk('C17 marco de retorno interno em 30 dias', (select count(*) from public.care_milestones where encounter_id = e1 and kind = 'consult' and status = 'planned' and due_on = (now() at time zone 'America/Sao_Paulo')::date + 30) = 1);
  perform pg_temp.chk('C18 nenhuma mensagem ao paciente', (select count(*) from public.notifications) = 0);
  perform pg_temp.run('C19 finalizado não muda', bia, format('select public.clinical_closing_save(%L, %L)', e1, closing), 'ENCOUNTER_NOT_EDITABLE');
  begin update public.clinical_encounter_items set patient_visible = true where encounter_id = e1; perform pg_temp.chk('C20 gatilho protege itens do finalizado', false);
  exception when others then perform pg_temp.chk('C20 gatilho protege itens do finalizado', sqlerrm like '%ENCOUNTER_FINALIZED%', sqlerrm); end;

  e2 := pg_temp.val(bia, format('select public.clinical_start_encounter(%L)', mar));
  perform pg_temp.val(bia, format('select public.clinical_closing_save(%L, ''{"return_on":"%s"}'')', e2, (now() at time zone 'America/Sao_Paulo')::date + 75));
  insert into public.clinical_documents (patient_id, encounter_id, doc_type) values (mar, e2, 'exames') returning id into doc;
  insert into public.clinical_document_marks values (doc, 'invalidated');
  perform pg_temp.run('C21 pedido anulado não conta', bia, format('select public.clinical_finalize(%L)', e2), 'EXAMS_REQUIRED');
  insert into public.clinical_documents (patient_id, encounter_id, doc_type) values (mar, e2, 'exames');
  perform pg_temp.run('C22 fecha com pedido de exames emitido e data escolhida', bia, format('select public.clinical_finalize(%L)', e2));
  perform pg_temp.chk('C23 segundo marco no mesmo cronograma', (select count(*) from public.care_schedules) = 1 and (select count(*) from public.care_milestones) = 2);

  -- D) desfecho
  insert into public.appointments (clinic_id, patient_id, professional_id, starts_at, situation) values (qa, mar, bia_prof, yesterday, 'agendada') returning id into a1;
  insert into public.appointments (clinic_id, patient_id, professional_id, starts_at, situation, origin) values (qa, mar, bia_prof, yesterday, 'agendada', 'importacao');
  insert into public.appointments (clinic_id, patient_id, professional_id, starts_at) values (qa, mar, bia_prof, now() - interval '30 days');
  insert into public.appointments (clinic_id, patient_id, professional_id, starts_at) values (qa, mar, bia_prof, now() + interval '2 days');
  insert into public.appointments (clinic_id, patient_id, professional_id, starts_at) values (qa, mar, adm_prof, yesterday) returning id into a5;
  insert into public.appointments (clinic_id, patient_id, professional_id, starts_at, situation) values (qa, mar, bia_prof, yesterday - interval '1 hour', 'realizada') returning id into a2;
  perform pg_temp.chk('D0 corte configurado na migração', private.outcome_since() = date '2026-12-22');
  execute format('create or replace function private.outcome_since() returns date language sql immutable set search_path = '''' as $f$ select date %L $f$', ((now() - interval '10 days') at time zone 'America/Sao_Paulo')::date);
  before := (select string_agg(id || situation, ',' order by id) from public.appointments);
  j := pg_temp.val(bia, format('select public.agenda_pending_outcomes(%L)', qa))::jsonb;
  perform pg_temp.chk('D1 só a consulta própria, passada, não importada e depois do corte', jsonb_array_length(j -> 'outcomes') = 1 and j -> 'outcomes' -> 0 ->> 'id' = a1::text, j::text);
  perform pg_temp.chk('D2 realizada sem prontuário vira pendência', jsonb_array_length(j -> 'records') = 1 and j -> 'records' -> 0 ->> 'id' = a2::text, j::text);
  perform pg_temp.chk('D3 a lista não altera consulta', before = (select string_agg(id || situation, ',' order by id) from public.appointments));
  perform pg_temp.run('D4 recepção não vê a lista', recep, format('select public.agenda_pending_outcomes(%L)', qa), 'FORBIDDEN');
  perform pg_temp.run('D5 outra clínica não vê', outra, format('select public.agenda_pending_outcomes(%L)', qa), 'FORBIDDEN');

  -- E) atendimento ligado à consulta
  insert into public.appointments (clinic_id, patient_id, professional_id, starts_at, situation) values (qa, mar, bia_prof, now(), 'confirmada') returning id into a6;
  e3 := pg_temp.val(bia, format('select public.clinical_start_encounter(%L)', mar));
  perform pg_temp.chk('E1 atendimento de hoje liga na consulta de hoje', (select appointment_id from public.clinical_encounters where id = e3) = a6);
  perform pg_temp.run('E2 liga a pendência antiga', bia, format('select public.clinical_link_appointment(%L, %L)', e3, a2));
  perform pg_temp.chk('E3 ligado', (select appointment_id from public.clinical_encounters where id = e3) = a2);
  perform pg_temp.run('E4 outra clínica não liga', outra, format('select public.clinical_link_appointment(%L, %L)', e3, a1), 'FORBIDDEN');
  j := pg_temp.val(bia, format('select public.agenda_pending_outcomes(%L)', qa))::jsonb;
  perform pg_temp.chk('E5 rascunho ligado aparece para continuar', j -> 'records' -> 0 ->> 'encounter_id' = e3::text, j::text);
  perform pg_temp.val(bia, format('select public.clinical_closing_save(%L, ''{"no_exams":true,"return_in_days":60}'')', e3));
  perform pg_temp.val(bia, format('select public.clinical_finalize(%L)', e3));
  j := pg_temp.val(bia, format('select public.agenda_pending_outcomes(%L)', qa))::jsonb;
  perform pg_temp.chk('E6 finalizado, a pendência some', jsonb_array_length(j -> 'records') = 0, j::text);

  -- F) hipótese fora do texto que vai ao paciente
  j := private.clinical_patient_fields('{"sections":[{"id":"meu","fields":[{"id":"x","nature":"hipotese"},{"id":"y","label":"Minhas hipóteses"},{"id":"z","label":"Queixa"}]}]}',
        '{"avaliacao.impressao_clinica":{"value":"A"},"avaliacao.hipoteses_diagnosticas":{"value":"B"},"meu.x":{"value":"C"},"meu.y":{"value":"D"},"meu.z":{"value":"E"}}');
  perform pg_temp.chk('F1 só o que não é hipótese passa', j = '{"meu.z":{"value":"E"}}'::jsonb, j::text);
  perform pg_temp.chk('F2 guia do paciente usa o filtro', pg_get_functiondef('public.guide_patient_facts(uuid)'::regprocedure) like '%clinical_patient_fields%');
end $t$;

select case when ok then 'OK   ' else 'FALHA' end || ' ' || name || case when ok then '' else ' | ' || coalesce(detail, '') end from tr order by n;
select count(*) || '|' || count(*) filter (where not ok) from tr;
