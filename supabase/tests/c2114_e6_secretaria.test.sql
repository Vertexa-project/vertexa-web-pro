-- Prova SQL da Entrega 6 (Quadro #2114): Secretária no Hoje. Postgres LOCAL descartável. Uso: scripts/c2114-e6-sql-proof.sh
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
  admb uuid := '00000000-0000-0000-0000-0000000000b1'; pac uuid := '00000000-0000-0000-0000-0000000000c1';
  mar uuid := '00000000-0000-0000-0000-0000000000f1'; pau uuid := '00000000-0000-0000-0000-0000000000f2'; zel uuid := '00000000-0000-0000-0000-0000000000f3';
  o1 uuid; q jsonb; row_ jsonb; it jsonb; ids uuid[]; r jsonb; t1 uuid; t2 uuid; t3 uuid; n int; ap uuid;
begin
  ---------------------------------------------------------------- A) exames parciais
  perform pg_temp.as_user(edu);
  o1 := public.create_exam_order(mar, 'Check-up', current_date + 5, array['Hemograma','Glicemia','TSH','Vitamina D','Colesterol',' hemograma ','']);
  q := public.secretary_queue(ca);
  row_ := (select e from jsonb_array_elements(q->'exams') e where e->>'order_id' = o1::text);
  perform pg_temp.chk('A1 pedido com 5 itens (duplicado e vazio ignorados) entra na fila como 0 de 5',
    (row_->>'total')::int = 5 and (row_->>'delivered')::int = 0 and jsonb_array_length(row_->'pending') = 5, row_::text);
  select array_agg((x->>'id')::uuid order by x->>'name') into ids from jsonb_array_elements(row_->'pending') x;
  r := public.set_exam_item_status(ids[1], 'received'); r := public.set_exam_item_status(ids[2], 'received'); r := public.set_exam_item_status(ids[3], 'received');
  q := public.secretary_queue(ca);
  row_ := (select e from jsonb_array_elements(q->'exams') e where e->>'order_id' = o1::text);
  perform pg_temp.chk('A2 3 de 5 entregues: continua na fila, 2 pendentes, contador 3 de 5',
    (r->>'delivered')::int = 3 and (r->>'total')::int = 5 and not (r->>'complete')::boolean
    and (row_->>'delivered')::int = 3 and (row_->>'total')::int = 5 and jsonb_array_length(row_->'pending') = 2, row_::text);
  r := public.set_exam_item_status(ids[4], 'dismissed');
  q := public.secretary_queue(ca);
  row_ := (select e from jsonb_array_elements(q->'exams') e where e->>'order_id' = o1::text);
  perform pg_temp.chk('A3 item dispensado sai do total (3 de 4) e o pedido segue na fila',
    (row_->>'delivered')::int = 3 and (row_->>'total')::int = 4 and jsonb_array_length(row_->'pending') = 1, row_::text);
  r := public.set_exam_item_status(ids[5], 'received');
  q := public.secretary_queue(ca);
  perform pg_temp.chk('A4 chegou o último: pedido sai da fila', (r->>'complete')::boolean and not exists (select 1 from jsonb_array_elements(q->'exams') e where e->>'order_id' = o1::text), r::text);
  r := public.set_exam_item_status(ids[5], 'pending');
  q := public.secretary_queue(ca);
  perform pg_temp.chk('A5 reabrir item devolve o pedido à fila (3 de 4)', exists (select 1 from jsonb_array_elements(q->'exams') e where e->>'order_id' = o1::text and (e->>'delivered')::int = 3), null);
  perform pg_temp.su();

  -- escrita: quem pode e quem não pode
  perform pg_temp.as_user(recep);
  perform pg_temp.expect('B1 recepção não cria pedido de exame', '42501', format('select public.create_exam_order(%L, null, null, array[''X''])', mar));
  perform pg_temp.expect('B2 recepção não marca item recebido', '42501', format('select public.set_exam_item_status(%L, ''received'')', ids[5]));
  perform pg_temp.expect('B3 recepção não apaga pedido', '42501', format('select public.delete_exam_order(%L)', o1));
  select count(*) into n from public.exam_order_items; perform pg_temp.chk('B4 recepção não lê itens de exame direto na tabela (RLS)', n = 0, n::text);
  select count(*) into n from public.exam_orders; perform pg_temp.chk('B5 recepção não lê pedidos direto na tabela (RLS)', n = 0, n::text);
  perform pg_temp.su();
  perform pg_temp.as_user(medico);
  perform pg_temp.expect('B6 médico não vinculado ao Paulo não cria pedido para ele', '42501', format('select public.create_exam_order(%L, null, null, array[''X''])', pau));
  perform pg_temp.su();
  perform pg_temp.as_user(admb);
  perform pg_temp.expect('B7 admin de outra clínica não marca item', '42501', format('select public.set_exam_item_status(%L, ''received'')', ids[5]));
  perform pg_temp.expect('B8 admin de outra clínica não lê a fila da clínica A', '42501', format('select public.secretary_queue(%L)', ca));
  perform pg_temp.su();
  perform pg_temp.as_user(edu);
  perform pg_temp.expect('B9 pedido sem item é recusado', '22023', format('select public.create_exam_order(%L, null, null, array[]::text[])', mar));
  perform pg_temp.expect('B10 status inválido é recusado', '22023', format('select public.set_exam_item_status(%L, ''revisado'')', ids[1]));
  perform pg_temp.su();
  perform pg_temp.as_user(pac);
  perform pg_temp.expect('B11 paciente não lê a fila da secretária', '42501', format('select public.secretary_queue(%L)', ca));
  perform pg_temp.expect('B12 paciente não cria tarefa', '42501', format('select public.create_secretary_task(%L, ''x'')', ca));
  perform pg_temp.su();

  ---------------------------------------------------------------- C) visibilidade por papel
  perform pg_temp.as_user(edu);
  perform public.create_exam_order(pau, null, current_date - 2, array['Ultrassom']);
  perform pg_temp.su();
  perform pg_temp.as_user(medico);
  q := public.secretary_queue(ca);
  perform pg_temp.chk('C1 médico só vê quem acompanha: Mariana sim, Paulo não',
    exists (select 1 from jsonb_array_elements(q->'exams') e where e->>'patient_id' = mar::text)
    and not exists (select 1 from jsonb_array_elements(q->'exams') e where e->>'patient_id' = pau::text) and (q->>'clinical')::boolean, null);
  perform pg_temp.su();
  perform pg_temp.as_user(recep);
  q := public.secretary_queue(ca);
  perform pg_temp.chk('C2 recepção vê a clínica toda (Mariana e Paulo) e clinical=false',
    exists (select 1 from jsonb_array_elements(q->'exams') e where e->>'patient_id' = mar::text)
    and exists (select 1 from jsonb_array_elements(q->'exams') e where e->>'patient_id' = pau::text) and not (q->>'clinical')::boolean, null);
  perform pg_temp.chk('C3 recepção: linha de exame só tem nome, o que falta, contagem e prazo (sem resultado/anexo/documento)',
    not exists (select 1 from jsonb_array_elements(q->'exams') e, jsonb_object_keys(e) k
                 where k not in ('key','source','order_id','reminder_id','patient_id','patient_name','title','due_on','total','delivered','pending')), (q->'exams'->0)::text);
  perform pg_temp.su();
  perform pg_temp.as_user(admin);
  q := public.secretary_queue(ca);
  perform pg_temp.chk('C4 ordenação: atrasado (Paulo, 2 dias atrás) antes do prazo futuro (Mariana)',
    (q->'exams'->0->>'patient_id') = pau::text and (q->'exams'->1->>'patient_id') = mar::text, (q->'exams')::text);
  perform pg_temp.su();

  ---------------------------------------------------------------- D) lembrete de exame legado = 0 de 1
  insert into public.patient_reminders (patient_id, clinic_id, kind, title, due_on) values (mar, ca, 'exam', 'Raio-X', current_date + 1);
  perform pg_temp.as_user(edu);
  q := public.secretary_queue(ca);
  perform pg_temp.chk('D1 lembrete de exame (A2) aparece como 0 de 1 (reaproveitado, não duplicado)',
    exists (select 1 from jsonb_array_elements(q->'exams') e where e->>'source' = 'reminder' and (e->>'total')::int = 1 and (e->>'delivered')::int = 0 and e->'pending'->0->>'name' = 'Raio-X'), null);
  perform pg_temp.su();

  ---------------------------------------------------------------- E) tarefas
  perform pg_temp.as_user(recep);
  t1 := public.create_secretary_task(ca, 'Ligar para o Paulo', pau, current_date + 1, 'ligar para paulo amanhã');
  t2 := public.create_secretary_task(ca, 'Cobrar exame da Mariana', mar, current_date - 3, null);
  t3 := public.create_secretary_task(ca, 'Comprar toner', null, null, null);
  q := public.secretary_queue(ca);
  perform pg_temp.chk('E1 tarefas: atrasada primeiro, depois por prazo, sem prazo por último',
    (q->'tasks'->0->>'id') = t2::text and (q->'tasks'->1->>'id') = t1::text and (q->'tasks'->2->>'id') = t3::text and jsonb_array_length(q->'tasks') = 3, (q->'tasks')::text);
  perform pg_temp.expect('E2 recepção não cria tarefa com paciente de outra clínica', '42501', format('select public.create_secretary_task(%L, ''x'', %L)', ca, zel));
  perform pg_temp.expect('E3 título vazio recusado', '22023', format('select public.create_secretary_task(%L, ''   '')', ca));
  perform public.complete_secretary_task(t2);
  q := public.secretary_queue(ca);
  perform pg_temp.chk('E4 marcar feito tira da fila', jsonb_array_length(q->'tasks') = 2 and not exists (select 1 from jsonb_array_elements(q->'tasks') e where e->>'id' = t2::text), null);
  perform pg_temp.su();
  perform pg_temp.as_user(admb);
  perform pg_temp.expect('E5 outra clínica não cria tarefa na clínica A', '42501', format('select public.create_secretary_task(%L, ''x'')', ca));
  perform pg_temp.expect('E6 outra clínica não conclui tarefa da clínica A', '42501', format('select public.complete_secretary_task(%L)', t1));
  select count(*) into n from public.secretary_tasks; perform pg_temp.chk('E7 outra clínica não lê tarefas da A (RLS)', n = 0, n::text);
  perform pg_temp.su();
  perform pg_temp.as_user(medico);
  perform pg_temp.expect('E8 médico não vinculado não conclui tarefa de paciente que não acompanha', '42501', format('select public.complete_secretary_task(%L)', t1));
  perform pg_temp.su();

  ---------------------------------------------------------------- F) busca de paciente (tarefa por frase)
  perform pg_temp.as_user(admin);
  perform pg_temp.chk('F1 "mari" acha Mariana na clínica; "zelia" não acha paciente de outra clínica',
    jsonb_array_length(public.secretary_patient_candidates(ca, 'mari')) = 1 and jsonb_array_length(public.secretary_patient_candidates(ca, 'zelia')) = 0, null);
  perform pg_temp.chk('F2 curinga % não vira "todos"', jsonb_array_length(public.secretary_patient_candidates(ca, '%%')) = 0, null);
  perform pg_temp.su();
  perform pg_temp.as_user(admb);
  perform pg_temp.chk('F3 sem acento: "zelia" acha Zélia na clínica B', jsonb_array_length(public.secretary_patient_candidates(cb, 'zelia')) = 1, null);
  perform pg_temp.expect('F4 não busca na clínica alheia', '42501', format('select public.secretary_patient_candidates(%L, ''ma'')', ca));
  perform pg_temp.su();
  perform pg_temp.as_user(medico);
  perform pg_temp.chk('F5 médico não vinculado ao Paulo não o encontra', jsonb_array_length(public.secretary_patient_candidates(ca, 'paulo')) = 0, null);
  perform pg_temp.su();
  perform pg_temp.as_user(recep);
  perform pg_temp.chk('F6 recepção encontra Paulo', jsonb_array_length(public.secretary_patient_candidates(ca, 'paulo')) = 1, null);
  perform pg_temp.su();

  ---------------------------------------------------------------- G) retornos a marcar
  insert into public.appointments (clinic_id, patient_id, starts_at) values (ca, mar, now() - interval '45 days');
  insert into public.appointments (clinic_id, patient_id, starts_at) values (ca, pau, now() - interval '45 days');
  insert into public.appointments (clinic_id, patient_id, starts_at) values (ca, pau, now() + interval '3 days') returning id into ap;
  perform pg_temp.as_user(edu);
  q := public.secretary_queue(ca, 30);
  perform pg_temp.chk('G1 Mariana (última consulta há 45 dias, nada marcado) entra em Retornos a marcar; Paulo (tem consulta futura) não',
    exists (select 1 from jsonb_array_elements(q->'returns') e where e->>'patient_id' = mar::text and e->>'source' = 'gap')
    and not exists (select 1 from jsonb_array_elements(q->'returns') e where e->>'patient_id' = pau::text), (q->'returns')::text);
  q := public.secretary_queue(ca, 60);
  perform pg_temp.chk('G2 com intervalo de 60 dias a Mariana ainda não está atrasada para retorno', not exists (select 1 from jsonb_array_elements(q->'returns') e where e->>'patient_id' = mar::text), null);
  perform pg_temp.su();
  update public.appointments set status = 'desmarcado' where id = ap;
  insert into public.patient_reminders (patient_id, clinic_id, kind, due_on) values (pau, ca, 'return', current_date + 3);
  perform pg_temp.as_user(edu);
  q := public.secretary_queue(ca, 30);
  perform pg_temp.chk('G3 consulta futura desmarcada não conta; lembrete de retorno aberto aparece uma vez (sem duplicar com a lacuna)',
    (select count(*) from jsonb_array_elements(q->'returns') e where e->>'patient_id' = pau::text) = 1
    and exists (select 1 from jsonb_array_elements(q->'returns') e where e->>'patient_id' = pau::text and e->>'source' = 'reminder'), (q->'returns')::text);
  perform pg_temp.su();
  perform pg_temp.as_user(recep);
  perform public.secretary_mark_return_done(mar);
  perform public.secretary_mark_return_done(pau);
  q := public.secretary_queue(ca, 30);
  perform pg_temp.chk('G4 marcar feito tira Mariana (registra retorno feito) e Paulo (fecha o lembrete) da fila', jsonb_array_length(q->'returns') = 0, (q->'returns')::text);
  perform pg_temp.su();
  perform pg_temp.chk('G5 o lembrete de Paulo foi fechado, não duplicado', (select count(*) from public.patient_reminders where patient_id = pau and kind = 'return') = 1
    and (select done_at is not null from public.patient_reminders where patient_id = pau and kind = 'return'), null);
  perform pg_temp.as_user(admb);
  perform pg_temp.expect('G6 outra clínica não marca retorno', '42501', format('select public.secretary_mark_return_done(%L)', mar));
  perform pg_temp.su();

  ---------------------------------------------------------------- H) estrutura
  perform pg_temp.chk('H1 toda RPC nova é SECURITY DEFINER com search_path vazio', (
    select count(*) = 8 and bool_and(p.prosecdef) and bool_and(coalesce(p.proconfig, '{}') @> array['search_path=""'])
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('secretary_queue','secretary_patient_candidates','create_exam_order','set_exam_item_status','delete_exam_order','create_secretary_task','complete_secretary_task','secretary_mark_return_done')), null);
  perform pg_temp.chk('H2 RLS ligada nas 3 tabelas novas', (select count(*) = 3 and bool_and(c.relrowsecurity) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname in ('exam_orders','exam_order_items','secretary_tasks')), null);
  perform pg_temp.chk('H3 anon não executa as RPCs; authenticated não escreve direto nas tabelas', (
    not has_function_privilege('anon', 'public.secretary_queue(uuid,int)', 'execute') and not has_function_privilege('anon', 'public.create_secretary_task(uuid,text,uuid,date,text)', 'execute')
    and not has_table_privilege('authenticated', 'public.exam_order_items', 'insert') and not has_table_privilege('authenticated', 'public.secretary_tasks', 'update')), null);
  perform pg_temp.as_user(edu);
  perform public.delete_exam_order(o1);
  perform pg_temp.chk('H4 profissional vinculado apaga pedido e itens vão junto', not exists (select 1 from public.exam_order_items where order_id = o1), null);
  perform pg_temp.su();
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
