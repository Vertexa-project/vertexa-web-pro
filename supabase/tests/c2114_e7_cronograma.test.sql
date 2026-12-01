-- Prova SQL da Entrega 7 (Quadro #2114): cronograma individual, pausa/alta, lembrete que some com o exame. Postgres LOCAL descartável. Uso: scripts/c2114-e7-sql-proof.sh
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
  ca uuid := '00000000-0000-0000-0000-00000000ca01'; cb uuid := '00000000-0000-0000-0000-00000000cb01';
  admin uuid := '00000000-0000-0000-0000-0000000000a1'; edu uuid := '00000000-0000-0000-0000-0000000000a2';
  recep uuid := '00000000-0000-0000-0000-0000000000a4'; medico uuid := '00000000-0000-0000-0000-0000000000a5';
  admb uuid := '00000000-0000-0000-0000-0000000000b1';
  mar uuid := '00000000-0000-0000-0000-0000000000f1'; pau uuid := '00000000-0000-0000-0000-0000000000f2'; zel uuid := '00000000-0000-0000-0000-0000000000f3';
  today date := private.brt_date(now()); s1 uuid; s2 uuid; s3 uuid; q jsonb; g jsonb; r jsonb; n int; d int;
  m0 uuid; m15 uuid; m30 uuid; m45 uuid; m60 uuid; o1 uuid; o2 uuid; ids uuid[]; ex jsonb; dd date[];
begin
  ---------------------------------------------------------------- A) geração a partir da data de início
  perform pg_temp.as_user(edu);
  s1 := public.create_care_schedule(mar, today);
  perform pg_temp.su();
  select array_agg(due_on order by position) into dd from public.care_milestones where schedule_id = s1;
  perform pg_temp.chk('A1 cronograma nasce com 5 marcos D0/D15/D30/D45/D60 nas datas certas',
    dd = array[today, today + 15, today + 30, today + 45, today + 60]
    and (select array_agg(kind order by position) from public.care_milestones where schedule_id = s1) = array['contact','contact','exams','contact','consult'], dd::text);
  perform pg_temp.chk('A2 só o D0 (hoje) fica planejado como hoje; todos planejados', (select count(*) from public.care_milestones where schedule_id = s1 and status = 'planned') = 5, null);
  perform pg_temp.as_user(edu);
  perform pg_temp.chk('A3 criar de novo é idempotente (mesmo id, sem duplicar marcos)', public.create_care_schedule(mar, today + 3) = s1, null);
  perform pg_temp.su();
  perform pg_temp.chk('A4 continua com 5 marcos', (select count(*) from public.care_milestones where schedule_id = s1) = 5, null);
  -- recepção cria para quem enxerga (clínica toda)
  perform pg_temp.as_user(recep);
  s2 := public.create_care_schedule(pau, today - 40);
  perform pg_temp.su();
  perform pg_temp.chk('A5 recepção cria cronograma; marcos com mais de 7 dias de atraso na criação nascem pulados (D0, D15, D30), D45 e D60 planejados',
    (select array_agg(status order by position) from public.care_milestones where schedule_id = s2) = array['skipped','skipped','skipped','planned','planned'], null);
  perform pg_temp.as_user(admb);
  perform pg_temp.expect('A6 admin de outra clínica não cria cronograma para paciente da clínica A', '42501', format('select public.create_care_schedule(%L, null)', mar));
  perform pg_temp.su();
  perform pg_temp.as_user(admb);
  perform pg_temp.expect('A7 data de início absurda é recusada', '22023', format('select public.create_care_schedule(%L, %L)', zel, '2000-01-01'));
  perform pg_temp.su();

  select id into m0 from public.care_milestones where schedule_id = s1 and day_offset = 0;
  select id into m15 from public.care_milestones where schedule_id = s1 and day_offset = 15;
  select id into m30 from public.care_milestones where schedule_id = s1 and day_offset = 30;
  select id into m45 from public.care_milestones where schedule_id = s1 and day_offset = 45;
  select id into m60 from public.care_milestones where schedule_id = s1 and day_offset = 60;

  ---------------------------------------------------------------- B) fila Cronograma e marcar feito
  perform pg_temp.as_user(recep);
  q := public.secretary_queue(ca);
  perform pg_temp.chk('B1 fila Cronograma traz só o marco de hoje (D0 da Mariana)', jsonb_array_length(q->'care') = 1 and q->'care'->0->>'id' = m0::text and q->'care'->0->>'patient_name' is not null, (q->'care')::text);
  perform pg_temp.chk('B2 recepção não recebe nome de exame nem dado clínico na fila', not (q->'care'->0 ? 'exam_names') and not (q->>'clinical')::boolean, (q->'care'->0)::text);
  perform public.set_care_milestone_status(m0, 'done');
  q := public.secretary_queue(ca);
  perform pg_temp.chk('B3 recepção marca contato feito: sai da fila', jsonb_array_length(q->'care') = 0, null);
  perform pg_temp.su();
  perform pg_temp.chk('B4 feito registra quem e quando', (select status = 'done' and done_at is not null and done_by_profile_id = recep and not auto_done from public.care_milestones where id = m0), null);
  -- atrasado entra
  update public.care_milestones set due_on = today - 4 where id = m15;
  perform pg_temp.as_user(edu);
  q := public.secretary_queue(ca);
  perform pg_temp.chk('B5 marco atrasado aparece na fila', exists (select 1 from jsonb_array_elements(q->'care') c where c->>'id' = m15::text and (c->>'due_on')::date = today - 4), (q->'care')::text);
  perform public.set_care_milestone_status(m15, 'skipped');
  perform public.set_care_milestone_status(m15, 'planned');
  perform pg_temp.chk('B6 pular e reabrir funcionam', (select status from public.care_milestones where id = m15) = 'planned', null);
  perform public.reschedule_care_milestone(m15, today + 2);
  q := public.secretary_queue(ca);
  perform pg_temp.chk('B7 nova data tira da fila do dia sem mexer na data original', not exists (select 1 from jsonb_array_elements(q->'care') c where c->>'id' = m15::text)
    and (select original_due_on = today + 15 and due_on = today + 2 from public.care_milestones where id = m15), null);
  perform pg_temp.expect('B8 data fora do limite é recusada', '22023', format('select public.reschedule_care_milestone(%L, %L)', m15, '2100-01-01'));
  perform pg_temp.expect('B9 status inválido', '22023', format('select public.set_care_milestone_status(%L, ''cancelled'')', m15));
  perform pg_temp.su();
  -- paciente que a pessoa não acompanha
  select id into m45 from public.care_milestones where schedule_id = s2 and day_offset = 45;   -- (do Paulo; m45 da Mariana é relido logo abaixo)
  perform pg_temp.as_user(medico);
  perform pg_temp.expect('B10 médico não vinculado ao Paulo não mexe no marco dele', '42501', format('select public.set_care_milestone_status(%L, ''done'')', m45));
  perform pg_temp.expect('B11 nem lê o cronograma dele', '42501', format('select public.care_schedule_get(%L)', pau));
  perform pg_temp.su();
  perform pg_temp.as_user(recep);
  select count(*) into n from public.care_milestones; perform pg_temp.chk('B12 recepção não lê marcos direto na tabela (só pela RPC)', n = 0, n::text);
  select count(*) into n from public.care_schedules; perform pg_temp.chk('B13 nem cronogramas', n = 0, n::text);
  g := public.care_schedule_get(mar);
  perform pg_temp.chk('B14 pela RPC a recepção vê os 5 marcos e o status, sem nomes de exame', jsonb_array_length(g->'milestones') = 5 and g->'schedule'->>'status' = 'active'
    and not exists (select 1 from jsonb_array_elements(g->'milestones') x where jsonb_array_length(x->'exam_names') > 0), null);
  perform pg_temp.su();

  ---------------------------------------------------------------- C) pausa e retomada deslocam as datas
  select id into m45 from public.care_milestones where schedule_id = s1 and day_offset = 45;
  update public.care_milestones set due_on = today - 12 where id = m15;      -- atrasado ANTES da pausa (que começou há 10 dias)
  update public.care_milestones set due_on = today + 3 where id = m30;
  update public.care_milestones set due_on = today + 20 where id = m45;
  perform pg_temp.as_user(recep);
  perform pg_temp.expect('C1 recepção não pausa (acesso clínico)', '42501', format('select public.pause_care_schedule(%L)', mar));
  perform pg_temp.su();
  perform pg_temp.as_user(medico);
  perform pg_temp.expect('C1b médico não vinculado não pausa o Paulo', '42501', format('select public.pause_care_schedule(%L)', pau));
  perform pg_temp.su();
  perform pg_temp.as_user(edu);
  perform public.pause_care_schedule(mar);
  q := public.secretary_queue(ca);
  perform pg_temp.chk('C2 pausa: marcos somem da fila (inclusive o atrasado)', jsonb_array_length(q->'care') = 0, (q->'care')::text);
  perform pg_temp.expect('C3 pausar de novo é recusado', '22023', format('select public.pause_care_schedule(%L)', mar));
  perform pg_temp.expect('C4 durante a pausa não marca feito', '22023', format('select public.set_care_milestone_status(%L, ''done'')', m15));
  perform pg_temp.su();
  update public.care_schedules set paused_on = today - 10 where id = s1;      -- simula 10 dias de pausa
  perform pg_temp.as_user(edu);
  d := public.resume_care_schedule(mar);
  perform pg_temp.su();
  perform pg_temp.chk('C5 retomar devolve 10 dias deslocados', d = 10, d::text);
  perform pg_temp.chk('C6 datas futuras deslocam +10 (D30 e D45); data original preservada',
    (select due_on from public.care_milestones where id = m30) = today + 13 and (select due_on from public.care_milestones where id = m45) = today + 30
    and (select original_due_on from public.care_milestones where id = m45) = today + 45, null);
  perform pg_temp.chk('C7 marco anterior à pausa (atrasado) não desloca', (select due_on from public.care_milestones where id = m15) = today - 12, null);
  perform pg_temp.chk('C8 cronograma volta a active, total pausado = 10', (select status = 'active' and paused_on is null and paused_days_total = 10 from public.care_schedules where id = s1), null);
  perform pg_temp.as_user(edu);
  q := public.secretary_queue(ca);
  perform pg_temp.chk('C9 depois de retomar o atrasado volta à fila', exists (select 1 from jsonb_array_elements(q->'care') c where c->>'id' = m15::text), null);
  perform pg_temp.expect('C10 retomar sem pausa é recusado', '22023', format('select public.resume_care_schedule(%L)', mar));
  perform pg_temp.su();

  ---------------------------------------------------------------- D) marco de exames liga ao pedido; entrega fecha o marco
  update public.care_milestones set due_on = today where id = m30;
  perform pg_temp.as_user(recep);
  q := public.secretary_queue(ca);
  perform pg_temp.chk('D1 marco de exames do dia aparece para a recepção sem pedido ainda', exists (select 1 from jsonb_array_elements(q->'care') c where c->>'id' = m30::text and c->'exam_order_id' = 'null'::jsonb), null);
  perform pg_temp.expect('D2 recepção não gera pedido de exames', '42501', format('select public.care_milestone_exam_order(%L, array[''TSH''], null)', m30));
  perform pg_temp.expect('D3 recepção não conclui marco de exames à mão', '42501', format('select public.set_care_milestone_status(%L, ''done'')', m30));
  perform pg_temp.su();
  perform pg_temp.as_user(edu);
  perform pg_temp.expect('D4 sem exames no modelo nem digitados: 22023', '22023', format('select public.care_milestone_exam_order(%L, null, null)', m30));
  o1 := public.care_milestone_exam_order(m30, array['Hemograma','TSH','Glicemia']);
  perform pg_temp.chk('D5 cria o pedido com 3 itens e liga ao marco; chamar de novo devolve o mesmo', public.care_milestone_exam_order(m30, array['X']) = o1
    and (select count(*) from public.exam_order_items where order_id = o1) = 3 and (select exam_order_id from public.care_milestones where id = m30) = o1, null);
  q := public.secretary_queue(ca);
  perform pg_temp.chk('D6 fila mostra o marco com 0 de 3', exists (select 1 from jsonb_array_elements(q->'care') c where c->>'id' = m30::text and (c->>'exam_total')::int = 3 and (c->>'exam_delivered')::int = 0), null);
  select array_agg(id order by name) into ids from public.exam_order_items where order_id = o1;
  r := public.set_exam_item_status(ids[1], 'received'); r := public.set_exam_item_status(ids[2], 'received');
  q := public.secretary_queue(ca);
  perform pg_temp.chk('D7 2 de 3 recebidos: marco continua na fila (anexo/parcial não encerra)', exists (select 1 from jsonb_array_elements(q->'care') c where c->>'id' = m30::text and (c->>'exam_delivered')::int = 2)
    and (select status from public.care_milestones where id = m30) = 'planned', null);
  r := public.set_exam_item_status(ids[3], 'received');
  q := public.secretary_queue(ca);
  perform pg_temp.chk('D8 chegou o último: marco fica feito sozinho (auto_done) e sai da fila; pedido sai da fila de exames',
    (select status = 'done' and auto_done and done_at is not null from public.care_milestones where id = m30)
    and not exists (select 1 from jsonb_array_elements(q->'care') c where c->>'id' = m30::text)
    and not exists (select 1 from jsonb_array_elements(q->'exams') c where c->>'order_id' = o1::text), r::text);
  r := public.set_exam_item_status(ids[3], 'pending');
  perform pg_temp.chk('D9 reabrir um item devolve o marco ao planejado', (select status = 'planned' and not auto_done and done_at is null from public.care_milestones where id = m30), null);
  r := public.set_exam_item_status(ids[3], 'dismissed');
  perform pg_temp.chk('D10 item dispensado também fecha o marco (nenhum pendente)', (select status = 'done' and auto_done from public.care_milestones where id = m30), null);
  perform pg_temp.su();
  -- marco feito à mão não volta com a reabertura
  perform pg_temp.as_user(edu);
  perform public.set_care_milestone_status(m30, 'planned');
  perform public.set_care_milestone_status(m30, 'done');
  r := public.set_exam_item_status(ids[3], 'pending');
  perform pg_temp.chk('D11 marco concluído à mão (não automático) não é reaberto pelo exame', (select status = 'done' and not auto_done from public.care_milestones where id = m30), null);
  -- ligar a pedido existente
  perform public.set_care_milestone_status(m30, 'planned');
  perform pg_temp.su();
  update public.care_milestones set exam_order_id = null where id = m30;
  perform pg_temp.as_user(edu);
  o2 := public.create_exam_order(pau, 'Outro', null, array['A']);
  perform pg_temp.expect('D12 não liga pedido de outro paciente', '22023', format('select public.care_milestone_exam_order(%L, null, %L)', m30, o2));
  perform pg_temp.chk('D13 liga a um pedido aberto do próprio paciente', public.care_milestone_exam_order(m30, null, o1) = o1 and (select status from public.care_milestones where id = m30) = 'planned', null);
  perform pg_temp.expect('D14 marco de contato não aceita pedido de exames', '22023', format('select public.care_milestone_exam_order(%L, array[''X''], null)', m60));
  perform pg_temp.su();
  perform pg_temp.as_user(edu);
  perform public.delete_exam_order(o1);
  perform pg_temp.su();
  perform pg_temp.chk('D15 apagar o pedido não apaga o marco (solta o vínculo)', (select exam_order_id is null and status = 'planned' from public.care_milestones where id = m30), null);

  ---------------------------------------------------------------- E) alta
  update public.care_milestones set due_on = today where id = m60;
  perform pg_temp.su();
  insert into public.patient_reminders (patient_id, clinic_id, kind, due_on) values (mar, ca, 'return', today);
  perform pg_temp.as_user(edu);
  q := public.secretary_queue(ca);
  perform pg_temp.chk('E1 antes da alta: Mariana tem retorno na fila', exists (select 1 from jsonb_array_elements(q->'returns') e where e->>'patient_id' = mar::text), null);
  perform pg_temp.su();
  perform pg_temp.as_user(recep);
  perform pg_temp.expect('E2 recepção não dá alta', '42501', format('select public.discharge_care_schedule(%L)', mar));
  perform pg_temp.su();
  perform pg_temp.as_user(edu);
  n := public.discharge_care_schedule(mar);
  q := public.secretary_queue(ca);
  perform pg_temp.chk('E3 alta cancela os marcos planejados e Mariana sai das filas de retorno e do cronograma',
    n >= 1 and not exists (select 1 from public.care_milestones where schedule_id = s1 and status = 'planned')
    and (select count(*) from public.care_milestones where schedule_id = s1 and status = 'cancelled') = n
    and not exists (select 1 from jsonb_array_elements(q->'returns') e where e->>'patient_id' = mar::text)
    and not exists (select 1 from jsonb_array_elements(q->'care') c where c->>'patient_id' = mar::text), (q->'returns')::text);
  perform pg_temp.chk('E4 histórico preservado: marcos feitos continuam feitos', (select count(*) from public.care_milestones where schedule_id = s1 and status = 'done') >= 1, null);
  perform pg_temp.expect('E5 marco cancelado não muda', '22023', format('select public.set_care_milestone_status(%L, ''done'')', m60));
  perform pg_temp.expect('E6 alta duas vezes é recusada', '22023', format('select public.discharge_care_schedule(%L)', mar));
  g := public.care_schedule_get(mar);
  perform pg_temp.chk('E7 ficha mostra cronograma encerrado', g->'schedule'->>'status' = 'discharged' and g->'schedule'->>'discharged_on' = today::text, null);
  -- novo ciclo depois da alta
  s3 := public.create_care_schedule(mar, today);
  perform pg_temp.chk('E8 depois da alta dá para abrir um novo cronograma (novo ciclo); o antigo fica no histórico',
    s3 <> s1 and (select count(*) from public.care_schedules where patient_id = mar) = 2 and not private.care_blocks_returns(mar), null);
  perform pg_temp.su();

  ---------------------------------------------------------------- F) pausa tira da fila de retorno
  insert into public.patient_reminders (patient_id, clinic_id, kind, due_on) values (pau, ca, 'return', today);
  perform pg_temp.as_user(edu);
  q := public.secretary_queue(ca);
  perform pg_temp.chk('F1 Paulo (cronograma ativo) tem retorno na fila', exists (select 1 from jsonb_array_elements(q->'returns') e where e->>'patient_id' = pau::text), null);
  perform public.pause_care_schedule(pau);
  q := public.secretary_queue(ca);
  perform pg_temp.chk('F2 em pausa sai da fila de retorno', not exists (select 1 from jsonb_array_elements(q->'returns') e where e->>'patient_id' = pau::text), null);
  perform pg_temp.su();

  ---------------------------------------------------------------- G) modelo da clínica
  perform pg_temp.as_user(edu);
  perform pg_temp.expect('G1 profissional comum não edita o modelo', '42501', format('select public.care_template_save(%L, ''[]''::jsonb)', ca));
  perform pg_temp.su();
  perform pg_temp.as_user(recep);
  perform pg_temp.chk('G2 recepção lê o modelo (padrão de fábrica = 5 passos)', jsonb_array_length(public.care_template_get(ca)->'steps') = 5 and not (public.care_template_get(ca)->>'custom')::boolean, null);
  perform pg_temp.su();
  perform pg_temp.as_user(admin);
  perform public.care_template_save(ca, '[{"day":7,"title":"Primeira checagem","kind":"contact"},{"day":30,"title":"Exames de controle","kind":"exams","exams":["Hemograma"," hemograma ","Ferritina"]}]');
  perform pg_temp.chk('G3 admin salva modelo próprio (2 passos, exames sem duplicar)', jsonb_array_length(public.care_template_get(ca)->'steps') = 2
    and (public.care_template_get(ca)->>'custom')::boolean and (select array_length(exam_names, 1) from public.care_template_steps where clinic_id = ca and day_offset = 30) = 2, null);
  perform pg_temp.expect('G4 passo inválido (dia 400) é recusado e nada muda', '22023', format('select public.care_template_save(%L, ''[{"day":400,"title":"x","kind":"contact"}]''::jsonb)', ca));
  perform pg_temp.expect('G5 tipo inválido recusado', '22023', format('select public.care_template_save(%L, ''[{"day":1,"title":"x","kind":"zzz"}]''::jsonb)', ca));
  perform pg_temp.chk('G6 recusa não apagou o modelo', jsonb_array_length(public.care_template_get(ca)->'steps') = 2, null);
  perform pg_temp.su();
  perform pg_temp.as_user(admb);
  perform pg_temp.expect('G7 admin de outra clínica não edita nem lê o modelo da A', '42501', format('select public.care_template_save(%L, ''[]''::jsonb)', ca));
  perform pg_temp.expect('G7b nem lê', '42501', format('select public.care_template_get(%L)', ca));
  perform pg_temp.su();
  -- novo cronograma usa o modelo novo, e o cronograma antigo não mudou
  perform pg_temp.as_user(admin);
  perform public.discharge_care_schedule(pau);
  s2 := public.create_care_schedule(pau, today);
  perform pg_temp.su();
  perform pg_temp.chk('G8 novo cronograma segue o modelo editado (D7 e D30 com exame sugerido); o do ciclo anterior ficou como estava',
    (select array_agg(day_offset order by position) from public.care_milestones where schedule_id = s2) = array[7, 30]
    and (select exam_names from public.care_milestones where schedule_id = s2 and day_offset = 30) = array['Ferritina','Hemograma']
    and (select count(*) from public.care_milestones where schedule_id = s1) = 5, null);
  perform pg_temp.as_user(admin);
  perform public.care_template_save(ca, '[]');
  perform pg_temp.chk('G9 lista vazia restaura o modelo de fábrica', not (public.care_template_get(ca)->>'custom')::boolean and jsonb_array_length(public.care_template_get(ca)->'steps') = 5, null);
  perform pg_temp.su();
  -- editar marco não altera modelo
  perform pg_temp.chk('G10 editar marco não altera o modelo da clínica', (select count(*) from public.care_template_steps where clinic_id = ca) = 0, null);

  ---------------------------------------------------------------- H) isolamento e estrutura
  perform pg_temp.as_user(admb);
  perform pg_temp.expect('H1 admin de outra clínica não vê a fila Cronograma da A', '42501', format('select public.secretary_queue(%L)', ca));
  perform pg_temp.expect('H2 nem pausa', '42501', format('select public.pause_care_schedule(%L)', mar));
  perform pg_temp.expect('H3 nem gera pedido pelo marco', '42501', format('select public.care_milestone_exam_order(%L, array[''X''])', m30));
  perform pg_temp.su();
  perform pg_temp.chk('H4 toda RPC nova é SECURITY DEFINER com search_path vazio', (
    select count(*) = 12 and bool_and(p.prosecdef) and bool_and(coalesce(p.proconfig, '{}') @> array['search_path=""'])
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where (n.nspname = 'public' and p.proname in ('care_template_get','care_template_save','create_care_schedule','care_schedule_get','pause_care_schedule','resume_care_schedule',
              'discharge_care_schedule','set_care_milestone_status','reschedule_care_milestone','care_milestone_exam_order','set_exam_item_status','secretary_queue'))), null);
  perform pg_temp.chk('H5 RLS ligada nas 3 tabelas novas', (select count(*) = 3 and bool_and(c.relrowsecurity) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname in ('care_template_steps','care_schedules','care_milestones')), null);
  perform pg_temp.chk('H6 anon não executa; authenticated não escreve direto', (
    not has_function_privilege('anon', 'public.create_care_schedule(uuid,date)', 'execute') and not has_function_privilege('anon', 'public.care_schedule_get(uuid)', 'execute')
    and not has_table_privilege('authenticated', 'public.care_milestones', 'update') and not has_table_privilege('authenticated', 'public.care_schedules', 'insert')
    and not has_table_privilege('authenticated', 'public.care_template_steps', 'insert')), null);
  perform pg_temp.chk('H7 só um cronograma em aberto por paciente (índice único)', exists (select 1 from pg_indexes where indexname = 'care_schedules_one_open'), null);
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
