-- Prova SQL da Entrega 6 do cartão 2055 (conciliação de medicamentos e aplicações). Roda em begin..rollback; a última consulta devolve "<n>|<falhas>".
-- Uso: scripts/c2055-e6-sql-proof.sh
begin;
create temp table tr (n serial, name text, ok boolean, detail text);
create temp table fx (k text primary key, v uuid);
grant all on tr, fx to authenticated, service_role; grant usage, select on sequence tr_n_seq to authenticated, service_role;
create function pg_temp.chk(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$ insert into tr(name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.f(p_k text) returns uuid language sql as $$ select v from fx where k = p_k $$;
create function pg_temp.as_user(p_k text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from public.profiles where id = pg_temp.f('prof_' || p_k)), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.su() returns void language plpgsql as $$ begin execute 'reset role'; perform set_config('request.jwt.claims', '{}', true); end $$;
create function pg_temp.expect(p_name text, p_state text, p_sql text, p_msg text default null) returns void language plpgsql as $$
declare v_state text; v_msg text;
begin
  execute p_sql;
  insert into tr(name, ok, detail) values (p_name, p_state is null, case when p_state is null then 'ok' else 'passou sem erro' end);
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
  insert into tr(name, ok, detail) values (p_name, coalesce(v_state = p_state and (p_msg is null or v_msg like '%' || p_msg || '%'), false), v_state || ' ' || v_msg);
end $$;
grant execute on function pg_temp.chk(text, boolean, text), pg_temp.f(text), pg_temp.as_user(text), pg_temp.su(), pg_temp.expect(text, text, text, text) to public;
create function pg_temp.today() returns date language sql as $$ select private.brt_date(now()) $$;
create function pg_temp.bal() returns numeric language sql security definer as $$ select qty_on_hand from public.stock_balances where item_id = pg_temp.f('item') and unit_id = pg_temp.f('u1') $$;
create function pg_temp.movs() returns bigint language sql security definer as $$ select count(*) from public.stock_movements where patient_id = pg_temp.f('pat') $$;
create function pg_temp.ov() returns jsonb language sql as $$ select public.med_overview(pg_temp.f('pat')) $$;
create function pg_temp.item(p_name text) returns uuid language sql security definer as $$ select id from public.med_items where patient_id = pg_temp.f('pat') and name = p_name $$;
create function pg_temp.planned(p_item uuid) returns bigint language sql security definer as $$ select count(*) from public.med_applications where item_id = p_item and status = 'planned' $$;
grant execute on function pg_temp.today(), pg_temp.bal(), pg_temp.movs(), pg_temp.ov(), pg_temp.item(text), pg_temp.planned(uuid) to public;

-- ---------- Fixture ----------
do $t$
declare c uuid; c2 uuid; k text; pid uuid; pro uuid; v_pat uuid; v_pat2 uuid; v_pat3 uuid; v_pat_b uuid; v_id uuid; u1 uuid; o uuid;
begin
  foreach k in array array['owner','medico','nutri','edu','recep','fin','gestor','estoq','other','pac','pac2','pacb'] loop
    insert into public.profiles (auth_user_id, full_name) values (gen_random_uuid(), 'U ' || k) returning id into pid;
    insert into fx values ('prof_' || k, pid);
  end loop;
  update public.profiles set full_name = 'Mariana Teste' where id = pg_temp.f('prof_pac');
  insert into public.clinics (name, owner_profile_id) values ('Clínica A', pg_temp.f('prof_owner')) returning id into c;
  insert into public.clinics (name, owner_profile_id) values ('Clínica B', pg_temp.f('prof_other')) returning id into c2;
  insert into fx values ('c', c), ('c2', c2);
  foreach k in array array['owner','medico','nutri','edu','recep','fin','gestor','estoq'] loop
    insert into public.professionals (profile_id, clinic_id, clinic_role) values (pg_temp.f('prof_' || k), c, case when k = 'owner' then 'admin' end) returning id into pro;
    insert into fx values ('pro_' || k, pro);
  end loop;
  insert into public.professionals (profile_id, clinic_id, clinic_role) values (pg_temp.f('prof_other'), c2, 'admin') returning id into pro; insert into fx values ('pro_other', pro);
  -- Recepção, Financeiro e Gestor têm até disciplina clínica E vínculo com a paciente: o papel administrativo tem que vencer
  insert into public.professional_disciplines values (pg_temp.f('pro_medico'), 'medico'), (pg_temp.f('pro_nutri'), 'nutricionista'), (pg_temp.f('pro_edu'), 'educador_fisico'),
    (pg_temp.f('pro_recep'), 'medico'), (pg_temp.f('pro_fin'), 'medico'), (pg_temp.f('pro_gestor'), 'nutricionista');
  insert into public.clinic_staff_roles (clinic_id, professional_id, role) values (c, pg_temp.f('pro_recep'), 'recepcao'), (c, pg_temp.f('pro_fin'), 'financeiro'),
    (c, pg_temp.f('pro_gestor'), 'gestor'), (c, pg_temp.f('pro_estoq'), 'estoquista');
  select id into u1 from public.clinic_units where clinic_id = c and is_primary; insert into fx values ('u1', u1);
  insert into public.patients (profile_id, clinic_id) values (pg_temp.f('prof_pac'), c) returning id into v_pat; insert into fx values ('pat', v_pat);
  insert into public.patients (profile_id, clinic_id) values (pg_temp.f('prof_pac2'), c) returning id into v_pat2; insert into fx values ('pat2', v_pat2);
  insert into public.patients (profile_id, clinic_id) values (null, c) returning id into v_pat3; insert into fx values ('pat3', v_pat3);   -- sem conta no app
  insert into public.patients (profile_id, clinic_id) values (pg_temp.f('prof_pacb'), c2) returning id into v_pat_b; insert into fx values ('patb', v_pat_b);
  insert into public.professional_patient_links (professional_id, patient_id)
    select pg_temp.f('pro_' || kk), pp from unnest(array['medico','nutri','edu','recep','fin','gestor','estoq']) kk, unnest(array[v_pat, v_pat3]) pp;
  insert into public.professional_patient_links (professional_id, patient_id) values (pg_temp.f('pro_medico'), v_pat2);
  insert into public.stock_items (clinic_id, name, category, item_type, purchase_unit, stock_unit, consumption_unit, lot_control) values (c, 'Tirzepatida caneta', 'med', 'medication', 'cx', 'caneta', 'caneta', true) returning id into v_id; insert into fx values ('item', v_id);
  insert into public.stock_items (clinic_id, name, category, item_type, purchase_unit, stock_unit, consumption_unit, lot_control) values (c2, 'Item B', 'med', 'medication', 'cx', 'un', 'un', true) returning id into v_id; insert into fx values ('item_b', v_id);
  insert into public.exam_orders (clinic_id, patient_id, title) values (c, v_pat, 'Pedido QA') returning id into o; insert into fx values ('ord', o);
  insert into public.exam_order_items (order_id, clinic_id, patient_id, name) values (o, c, v_pat, 'Hemograma') returning id into v_id; insert into fx values ('ex1', v_id);
  insert into public.exam_orders (clinic_id, patient_id, title) values (c, v_pat2, 'Pedido 2') returning id into o;
  insert into public.exam_order_items (order_id, clinic_id, patient_id, name) values (o, c, v_pat2, 'Glicemia') returning id into v_id; insert into fx values ('ex_other', v_id);
end $t$;

-- saldo: lote válido L-OK (3 canetas) e lote que vai vencer L-EXP (2 canetas), como dona da clínica
select pg_temp.as_user('owner');
select public.fin_stock_entry(pg_temp.f('c'), pg_temp.f('u1'), jsonb_build_object('entry_type', 'initial_balance', 'supplier_new', jsonb_build_object('name', 'Forn')),
  jsonb_build_array(jsonb_build_object('item_id', pg_temp.f('item'), 'quantity', 3, 'unit_cost_cents', 90000, 'lot_code', 'L-OK', 'expiry_date', (current_date + 200)::text),
                    jsonb_build_object('item_id', pg_temp.f('item'), 'quantity', 2, 'unit_cost_cents', 90000, 'lot_code', 'L-EXP', 'expiry_date', (current_date + 30)::text)));
select pg_temp.su();
update public.stock_lots set expiry_date = current_date - 5 where lot_code = 'L-EXP';          -- agora está vencido
insert into fx select 'lot_ok', id from public.stock_lots where lot_code = 'L-OK';
insert into fx select 'lot_exp', id from public.stock_lots where lot_code = 'L-EXP';

-- ---------- A. Acesso ----------
select pg_temp.as_user('medico');
select pg_temp.expect('A1 Médico registra relato de receita', null, format($q$select public.med_add_statement(%L, 'Tirzepatida', 'medication', 2.5, 'mg', 'subcutânea', '1x por semana', null, null, 'receita')$q$, pg_temp.f('pat')));
select pg_temp.su();
select pg_temp.as_user('nutri');
select pg_temp.expect('A2 Nutricionista registra relato de anamnese', null, format($q$select public.med_add_statement(%L, 'Vitamina D', 'supplement', 2000, 'UI', null, '1x ao dia', null, null, 'anamnese')$q$, pg_temp.f('pat')));
select pg_temp.su();
select pg_temp.as_user('edu');
select pg_temp.expect('A3 Educador físico não registra', '42501', format($q$select public.med_add_statement(%L, 'X', 'medication', null, null, null, null, null, null, 'profissional')$q$, pg_temp.f('pat')));
select pg_temp.expect('A3b Educador físico com vínculo LÊ a conciliação (equipe clínica lê)', null, format($q$select public.med_overview(%L)$q$, pg_temp.f('pat')));
select pg_temp.su();
do $t$ declare k text; begin
  foreach k in array array['recep','fin','gestor','estoq'] loop
    perform pg_temp.as_user(k);
    perform pg_temp.expect('A4 ' || k || ' não registra (mesmo com vínculo e disciplina)', '42501', format($q$select public.med_add_statement(%L, 'X', 'medication', null, null, null, null, null, null, 'profissional')$q$, pg_temp.f('pat')));
    perform pg_temp.expect('A4 ' || k || ' não lê a conciliação', '42501', format($q$select public.med_overview(%L)$q$, pg_temp.f('pat')));
    perform pg_temp.chk('A4 ' || k || ' não lê as tabelas (RLS)', (select count(*) from public.med_statements) = 0 and (select count(*) from public.med_audit) = 0);
    perform pg_temp.su();
  end loop;
end $t$;
select pg_temp.as_user('owner');
select pg_temp.expect('A5 Admin sem disciplina lê a ficha', null, format($q$select public.med_overview(%L)$q$, pg_temp.f('pat')));
select pg_temp.expect('A5b Admin sem disciplina de médico não prescreve nem registra', '42501', format($q$select public.med_add_statement(%L, 'X', 'medication', null, null, null, null, null, null, 'profissional')$q$, pg_temp.f('pat')));
select pg_temp.su();
select pg_temp.as_user('other');
select pg_temp.expect('A6 Outra clínica não lê', '42501', format($q$select public.med_overview(%L)$q$, pg_temp.f('pat')));
select pg_temp.chk('A6b Outra clínica não vê linhas', (select count(*) from public.med_statements) = 0);
select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.expect('A7 Paciente não lê a visão da equipe', '42501', format($q$select public.med_overview(%L)$q$, pg_temp.f('pat')));
select pg_temp.expect('A7b Paciente não registra pela porta da equipe', '42501', format($q$select public.med_add_statement(%L, 'X', 'medication', null, null, null, null, null, null, 'profissional')$q$, pg_temp.f('pat')));
select pg_temp.chk('A7c Paciente não lê as tabelas direto', (select count(*) from public.med_statements) = 0);
select pg_temp.su();

-- ---------- B. Relato x prescrição ----------
select pg_temp.as_user('pac');
select pg_temp.expect('B1 Paciente relata o que usa', null, $q$select public.my_report_medication('Ozempic', 'medication', null, null, null, null, 'tomo toda sexta')$q$);
select pg_temp.expect('B2 Relato repetido pendente não duplica', '23505', $q$select public.my_report_medication('  ozempic ', 'medication', null, null, null, null, null)$q$, 'STATEMENT_EXISTS');
select pg_temp.expect('B3 Dose sem unidade é recusada (unidade nunca é inferida)', '22023', $q$select public.my_report_medication('Metformina', 'medication', 500, null, null, null, null)$q$, 'UNIT_REQUIRED');
select pg_temp.su();
select pg_temp.chk('B1b Relato do paciente é relato: fonte paciente, pendente, sem medicamento nem prescrição',
  (select count(*) = 1 and min(source) = 'patient' and min(status) = 'pending' and min(dose) is null from public.med_statements where name = 'Ozempic')
  and (select count(*) from public.med_items where patient_id = pg_temp.f('pat')) = 0 and (select count(*) from public.med_prescription_versions where patient_id = pg_temp.f('pat')) = 0);
select pg_temp.as_user('medico');
select pg_temp.chk('B1c Equipe vê o relato com a fonte', (select (pg_temp.ov() -> 'statements') @> '[{"name":"Ozempic","source":"patient"}]'::jsonb));
select pg_temp.su();
select pg_temp.as_user('nutri');
select pg_temp.expect('B4 Nutricionista não prescreve medicamento (só médico)', '42501', format($q$select public.med_reconcile(%L, 'start')$q$, (select id from public.med_statements where name = 'Tirzepatida')));
select pg_temp.expect('B4b Nutricionista não recusa nem mantém sem ser médica? (descartar é permitido a quem registra)', null, format($q$select public.med_reconcile(%L, 'discard', null, 'duplicado')$q$, (select id from public.med_statements where name = 'Vitamina D')));
select pg_temp.su();
select pg_temp.su();
insert into fx select 'st_tirz', id from public.med_statements where name = 'Tirzepatida';
select pg_temp.as_user('pac');
select pg_temp.expect('B5 Paciente não concilia', '42501', format($q$select public.med_reconcile(%L, 'start')$q$, pg_temp.f('st_tirz')));
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.expect('B6 Médico concilia: inicia a Tirzepatida', null, format($q$select public.med_reconcile(%L, 'start')$q$, (select id from public.med_statements where name = 'Tirzepatida')));
select pg_temp.expect('B7 Inicia o Ozempic a partir do relato SEM dose: vazio fica vazio', null, format($q$select public.med_reconcile(%L, 'start')$q$, (select id from public.med_statements where name = 'Ozempic')));
select pg_temp.su();
select pg_temp.chk('B6b Versão 1 da Tirzepatida: dose, unidade, via, frequência e fonte', (select count(*) = 1 and min(version) = 1 and min(dose) = 2.5 and min(unit) = 'mg' and min(route) = 'subcutânea' and min(frequency) = '1x por semana'
  and min(prescribed_by_discipline) = 'medico' and min(action) = 'start' from public.med_prescription_versions where item_id = pg_temp.item('Tirzepatida')));
select pg_temp.chk('B7b Ozempic: dose e unidade vazias (não inferidas)', (select dose is null and unit is null and route is null from public.med_prescription_versions where item_id = pg_temp.item('Ozempic')));
select pg_temp.chk('B6c Relato conciliado, ligado ao medicamento', (select status = 'reconciled' and resolution = 'start' and item_id = pg_temp.item('Tirzepatida') from public.med_statements where name = 'Tirzepatida'));
-- nova receita do MESMO medicamento (nome com outra caixa e espaços): vira novo relato ligado ao item, e só a conciliação cria a versão 2
select pg_temp.as_user('medico');
select public.med_add_statement(pg_temp.f('pat'), '  TIRZEPATIDA ', 'medication', 5, 'mg', 'subcutânea', '1x por semana', null, null, 'receita', 'nova receita');
select pg_temp.su();
select pg_temp.chk('B8 Nova receita ainda não muda o tratamento (só relato pendente ligado ao item)',
  (select count(*) = 1 from public.med_prescription_versions where item_id = pg_temp.item('Tirzepatida'))
  and (select item_id = pg_temp.item('Tirzepatida') and status = 'pending' from public.med_statements where name = 'TIRZEPATIDA'));
select pg_temp.as_user('medico');
select pg_temp.expect('B9 Iniciar de novo um medicamento já ativo é recusado (não duplica)', '23505', format($q$select public.med_reconcile(%L, 'start')$q$, (select id from public.med_statements where name = 'TIRZEPATIDA')), 'ITEM_EXISTS');
select pg_temp.expect('B10 Alterar cria a versão 2', null, format($q$select public.med_reconcile(%L, 'change', null, 'dose subiu')$q$, (select id from public.med_statements where name = 'TIRZEPATIDA')));
select pg_temp.su();
select pg_temp.chk('B10b Continua UM medicamento Tirzepatida e agora com 2 versões, a atual é a 2 (5 mg)',
  (select count(*) = 1 from public.med_items where patient_id = pg_temp.f('pat') and name_key = 'tirzepatida')
  and (select count(*) = 2 from public.med_prescription_versions where item_id = pg_temp.item('Tirzepatida'))
  and (select v.version = 2 and v.dose = 5 from public.med_items i join public.med_prescription_versions v on v.id = i.current_version_id where i.id = pg_temp.item('Tirzepatida')));
select pg_temp.expect('B11 Versão não se edita', '42501', format($q$update public.med_prescription_versions set dose = 99 where item_id = %L$q$, pg_temp.item('Tirzepatida')), 'MED_IMMUTABLE');
select pg_temp.expect('B11b Versão não se apaga', '42501', format($q$delete from public.med_prescription_versions where item_id = %L$q$, pg_temp.item('Tirzepatida')), 'MED_IMMUTABLE');
select pg_temp.expect('B11c O relato original não se edita', '42501', $q$update public.med_statements set dose = 99 where name = 'Ozempic'$q$, 'MED_IMMUTABLE');
select pg_temp.as_user('medico');
select public.med_add_statement(pg_temp.f('pat'), 'Tirzepatida', 'medication', 5, 'mg', 'subcutânea', '1x por semana', null, null, 'documento');
select pg_temp.expect('B12 Alterar com os mesmos valores é recusado (sem versão repetida)', '22023', format($q$select public.med_reconcile(%L, 'change')$q$, (select id from public.med_statements where source = 'documento' and name = 'Tirzepatida')), 'NO_CHANGE');
select pg_temp.expect('B13 Manter registra a conciliação sem nova versão', null, format($q$select public.med_reconcile(%L, 'keep')$q$, (select id from public.med_statements where source = 'documento' and name = 'Tirzepatida')));
select pg_temp.su();
select pg_temp.chk('B13b Manter não criou versão', (select count(*) = 2 from public.med_prescription_versions where item_id = pg_temp.item('Tirzepatida')));
select pg_temp.as_user('medico');
select public.med_add_statement(pg_temp.f('pat'), 'Ômega 3', 'supplement', null, null, null, null, null, null, 'anamnese');
select pg_temp.expect('B14 Médico não prescreve suplemento (só nutricionista)', '42501', format($q$select public.med_reconcile(%L, 'start')$q$, (select id from public.med_statements where name = 'Ômega 3')));
select pg_temp.su();
select pg_temp.as_user('nutri');
select pg_temp.expect('B14b Nutricionista inicia o suplemento', null, format($q$select public.med_reconcile(%L, 'start')$q$, (select id from public.med_statements where name = 'Ômega 3')));
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.expect('B15 Período invertido é recusado', '22023', format($q$select public.med_add_statement(%L, 'Y', 'medication', null, null, null, null, current_date, current_date - 3, 'receita')$q$, pg_temp.f('pat')), 'INVALID_PERIOD');
select pg_temp.su();

-- ---------- C. Agenda ----------
select pg_temp.as_user('nutri');
select pg_temp.expect('C1 Nutricionista não agenda medicamento (prescrição é do médico)', '42501', format($q$select public.med_save_schedule(%L, 'weekly', 1, pg_temp.today() + 3, 'clinic')$q$, pg_temp.item('Tirzepatida')));
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.expect('C2 Médico agenda a Tirzepatida semanal', null, format($q$select public.med_save_schedule(%L, 'weekly', 1, pg_temp.today() + 3, 'clinic', 0, 7)$q$, pg_temp.item('Tirzepatida')));
select pg_temp.expect('C3 Já existe agenda ativa', '23505', format($q$select public.med_save_schedule(%L, 'weekly', 1, pg_temp.today() + 3, 'clinic')$q$, pg_temp.item('Tirzepatida')), 'SCHEDULE_EXISTS');
select pg_temp.expect('C4 Intervalo inválido', '22023', format($q$select public.med_save_schedule(%L, 'every_n_days', 0, pg_temp.today() + 3, 'clinic')$q$, pg_temp.item('Ozempic')), 'INVALID_INTERVAL');
select pg_temp.expect('C5 A cada N dias (10)', null, format($q$select public.med_save_schedule(%L, 'every_n_days', 10, pg_temp.today() + 20, 'home')$q$, pg_temp.item('Ozempic')));
select pg_temp.su();
select pg_temp.as_user('nutri');
select pg_temp.expect('C6 Suplemento mensal (nutricionista)', null, format($q$select public.med_save_schedule(%L, 'monthly', 1, date '2027-01-31', 'home')$q$, pg_temp.item('Ômega 3')));
select pg_temp.su();
select pg_temp.chk('C2b Semanal: previstas de 7 em 7 dias, todas "prevista" (nada realizada)',
  (select count(*) between 20 and 30 and min(scheduled_on) = pg_temp.today() + 3 and bool_and(status = 'planned' and done_on is null and dose is null)
     and (select bool_and(d = 7) from (select scheduled_on - lag(scheduled_on) over (order by scheduled_on) d from public.med_applications where item_id = pg_temp.item('Tirzepatida')) z where d is not null)
   from public.med_applications where item_id = pg_temp.item('Tirzepatida')));
select pg_temp.chk('C5b A cada 10 dias', (select bool_and(d = 10) from (select scheduled_on - lag(scheduled_on) over (order by scheduled_on) d from public.med_applications where item_id = pg_temp.item('Ozempic')) z where d is not null));
select pg_temp.chk('C6b Mensal: dia 31 vira fim do mês, sem pular mês', (select array_agg(scheduled_on order by scheduled_on) from (select scheduled_on from public.med_applications where item_id = pg_temp.item('Ômega 3') order by scheduled_on limit 3) z) = array[date '2027-01-31', date '2027-02-28', date '2027-03-31']);
select pg_temp.chk('C2c Cada aplicação nasce com aviso ao paciente e tarefa do profissional', (select count(*) = 0 from public.med_applications a where a.item_id = pg_temp.item('Tirzepatida')
  and (select count(*) from public.med_reminders r where r.application_id = a.id) <> 2));
select pg_temp.chk('C2d Tarefa do profissional com 7 dias de antecedência (padrão)', (select bool_and(r.due_on = a.scheduled_on - 7) from public.med_reminders r join public.med_applications a on a.id = r.application_id
  where a.item_id = pg_temp.item('Tirzepatida') and r.audience = 'professional'));
select pg_temp.chk('C7 Prevista não baixa estoque: nenhum movimento, saldo intacto (5)', pg_temp.movs() = 0 and pg_temp.bal() = 5);

-- atrasada é CALCULADA: a primeira prevista passa a ter data de 4 dias atrás
create temp table late1 as select id from public.med_applications where item_id = pg_temp.item('Tirzepatida') order by scheduled_on limit 1;
grant select on late1 to authenticated;
update public.med_applications set scheduled_on = pg_temp.today() - 4 where id = (select id from late1);
select pg_temp.as_user('medico');
select pg_temp.chk('C8 Atrasada é calculada (prevista com data passada): estado late, 4 dias', (select (x ->> 'state') = 'late' and (x ->> 'days_late')::int = 4 and (x ->> 'status') = 'planned'
  from jsonb_array_elements(pg_temp.ov() -> 'next') x where (x ->> 'id')::uuid = (select id from late1)));
select pg_temp.su();

-- ---------- D. Relato do paciente "apliquei", confirmação e estoque ----------
select pg_temp.as_user('pac');
select pg_temp.expect('D1 Com o lembrete desligado na clínica o paciente não informa', '42501', $q$select public.my_report_application()$q$);
select pg_temp.su();
select pg_temp.as_user('owner');
select public.med_set_settings(pg_temp.f('c'), true);
select pg_temp.su();
select pg_temp.as_user('pac2');
select pg_temp.expect('D2 Sem aplicação devida não há o que informar', '22023', $q$select public.my_report_application()$q$, 'NOTHING_DUE');
select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.chk('D3 Cartão de hoje mostra a atrasada', (select public.med_patient_today() ->> 'state') = 'overdue');
select pg_temp.expect('D4 "Já apliquei" (A3) agora é relato', null, $q$select public.med_patient_confirm(null)$q$);
select pg_temp.su();
select pg_temp.chk('D4b Relato do paciente NÃO vira realizada: continua prevista, sem data real, sem dose, sem estoque',
  (select status = 'planned' and done_on is null and dose is null and report_status = 'pending' and report_on = pg_temp.today() and confirmed_by_profile_id is null from public.med_applications where id = (select id from late1))
  and pg_temp.movs() = 0 and pg_temp.bal() = 5);
select pg_temp.chk('D4c Auditoria do relato (autor paciente)', (select count(*) = 1 from public.med_audit where application_id = (select id from late1) and action = 'patient_reported' and actor_name = 'Mariana Teste'));
select pg_temp.as_user('pac');
select pg_temp.chk('D5 Paciente vê o seu relato como "aguardando a equipe"', (select (public.my_medications() -> 'upcoming') @> format('[{"id":"%s","reported":true}]', (select id from late1))::jsonb));
select pg_temp.chk('D5b Paciente vê só os dele (nada de pac2/pac3)', (select jsonb_array_length(public.my_medications() -> 'items') = 3));
select pg_temp.su();
select pg_temp.as_user('recep');
select pg_temp.expect('D6 Recepção não confirma', '42501', format($q$select public.med_confirm_application(%L, pg_temp.today(), 2.5, 'mg', 'home')$q$, (select id from late1)));
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.expect('D7 Sem dose não confirma (dose nunca é inferida)', '22023', format($q$select public.med_confirm_application(%L, pg_temp.today() - 4, null, 'mg', 'home')$q$, (select id from late1)), 'DOSE_REQUIRED');
select pg_temp.expect('D7b Sem unidade não confirma', '22023', format($q$select public.med_confirm_application(%L, pg_temp.today() - 4, 5, '  ', 'home')$q$, (select id from late1)), 'UNIT_REQUIRED');
select pg_temp.expect('D7c Data futura não confirma', '22023', format($q$select public.med_confirm_application(%L, pg_temp.today() + 1, 5, 'mg', 'home')$q$, (select id from late1)), 'INVALID_DATE');
select pg_temp.expect('D8 Em casa não baixa estoque', '22023', format($q$select public.med_confirm_application(%L, pg_temp.today() - 4, 5, 'mg', 'home', null, null, jsonb_build_object('authorized', true, 'item_id', %L, 'unit_id', %L, 'lot_id', %L, 'qty', 1))$q$,
  (select id from late1), pg_temp.f('item'), pg_temp.f('u1'), pg_temp.f('lot_ok')), 'STOCK_ONLY_CLINIC');
select pg_temp.expect('D9 Confirma o relato do paciente (em casa, sem baixa)', null, format($q$select public.med_confirm_application(%L, pg_temp.today() - 4, 5, 'mg', 'home', null, 'confirmado com a paciente')$q$, (select id from late1)));
select pg_temp.su();
select pg_temp.chk('D9b Só agora é realizada: data real, dose, unidade, responsável, autor; relato validado; estoque intacto',
  (select status = 'done' and done_on = pg_temp.today() - 4 and dose = 5 and unit = 'mg' and performed_by_name = 'U medico' and confirmed_by_profile_id = pg_temp.f('prof_medico') and report_status = 'validated' from public.med_applications where id = (select id from late1))
  and pg_temp.movs() = 0 and pg_temp.bal() = 5);

-- baixa na clínica: a próxima prevista
create temp table app2 as select id from public.med_applications where item_id = pg_temp.item('Tirzepatida') and status = 'planned' order by scheduled_on limit 1;
grant select on app2 to authenticated;
select pg_temp.as_user('medico');
select pg_temp.expect('D10 Baixa sem autorização é recusada', '22023', format($q$select public.med_confirm_application(%L, pg_temp.today(), 5, 'mg', 'clinic', null, null, jsonb_build_object('item_id', %L, 'unit_id', %L, 'lot_id', %L, 'qty', 1))$q$,
  (select id from app2), pg_temp.f('item'), pg_temp.f('u1'), pg_temp.f('lot_ok')), 'STOCK_NOT_AUTHORIZED');
select pg_temp.expect('D11 Baixa sem lote é recusada', '22023', format($q$select public.med_confirm_application(%L, pg_temp.today(), 5, 'mg', 'clinic', null, null, jsonb_build_object('authorized', true, 'item_id', %L, 'unit_id', %L, 'qty', 1))$q$,
  (select id from app2), pg_temp.f('item'), pg_temp.f('u1')), 'STOCK_LOT_REQUIRED');
select pg_temp.expect('D12 Lote VENCIDO bloqueia', '22023', format($q$select public.med_confirm_application(%L, pg_temp.today(), 5, 'mg', 'clinic', null, null, jsonb_build_object('authorized', true, 'item_id', %L, 'unit_id', %L, 'lot_id', %L, 'qty', 1))$q$,
  (select id from app2), pg_temp.f('item'), pg_temp.f('u1'), pg_temp.f('lot_exp')), 'LOT_EXPIRED');
select pg_temp.expect('D13 Saldo insuficiente bloqueia e desfaz tudo', '22023', format($q$select public.med_confirm_application(%L, pg_temp.today(), 5, 'mg', 'clinic', null, null, jsonb_build_object('authorized', true, 'item_id', %L, 'unit_id', %L, 'lot_id', %L, 'qty', 99))$q$,
  (select id from app2), pg_temp.f('item'), pg_temp.f('u1'), pg_temp.f('lot_ok')), 'INSUFFICIENT_STOCK');
select pg_temp.expect('D13b Item de outra clínica é recusado', '22023', format($q$select public.med_confirm_application(%L, pg_temp.today(), 5, 'mg', 'clinic', null, null, jsonb_build_object('authorized', true, 'item_id', %L, 'unit_id', %L, 'lot_id', %L, 'qty', 1))$q$,
  (select id from app2), pg_temp.f('item_b'), pg_temp.f('u1'), pg_temp.f('lot_ok')), 'INVALID_ITEM');
select pg_temp.chk('D14 Nenhuma tentativa bloqueada mexeu em nada: continua prevista, saldo 5, zero movimentos', (select status = 'planned' and stock_movement_ids = '{}' from public.med_applications where id = (select id from app2)) and pg_temp.bal() = 5 and pg_temp.movs() = 0);
select pg_temp.chk('D15 Lista de lotes marca o vencido', (select bool_or(lot_code = 'L-EXP' and expired) and bool_or(lot_code = 'L-OK' and not expired) from public.med_stock_lots(pg_temp.f('pat'), pg_temp.f('item'), pg_temp.f('u1'))));
select pg_temp.expect('D16 Confirma na clínica com lote válido, quantidade e autorização', null, format($q$select public.med_confirm_application(%L, pg_temp.today(), 5, 'mg', 'clinic', 'Enf. Ana', 'sem intercorrência', jsonb_build_object('authorized', true, 'item_id', %L, 'unit_id', %L, 'lot_id', %L, 'qty', 1))$q$,
  (select id from app2), pg_temp.f('item'), pg_temp.f('u1'), pg_temp.f('lot_ok')));
select pg_temp.su();
select pg_temp.chk('D16b Baixa vinculada: saldo 4, 1 movimento do lote L-OK, do paciente; aplicação guarda lote e quantidade',
  pg_temp.bal() = 4 and pg_temp.movs() = 1
  and (select count(*) = 1 from public.stock_movements m join public.stock_lots l on l.id = m.lot_id where m.patient_id = pg_temp.f('pat') and l.lot_code = 'L-OK' and m.qty = -1 and m.id in (select unnest(stock_movement_ids) from public.med_applications where id = (select id from app2)))
  and (select stock_lot_code = 'L-OK' and stock_qty = 1 and performed_by_name = 'Enf. Ana' and status = 'done' from public.med_applications where id = (select id from app2)));
select pg_temp.chk('D16c Auditoria da baixa (autorizada) e da confirmação', (select count(*) = 1 from public.med_audit where application_id = (select id from app2) and action = 'stock_out' and (detail ->> 'authorized')::boolean)
  and (select count(*) = 1 from public.med_audit where application_id = (select id from app2) and action = 'confirmed'));
select pg_temp.as_user('medico');
select pg_temp.expect('D17 Aplicação já realizada não confirma de novo', '22023', format($q$select public.med_confirm_application(%L, pg_temp.today(), 5, 'mg', 'home')$q$, (select id from app2)), 'NOT_PLANNED');
select pg_temp.su();

-- ---------- E. Mudança de intervalo ----------
create temp table before_done as select id, done_on, dose, scheduled_on from public.med_applications where item_id = pg_temp.item('Tirzepatida') and status = 'done';
update public.med_applications set scheduled_on = pg_temp.today() - 9 where id = (select id from public.med_applications where item_id = pg_temp.item('Tirzepatida') and status = 'planned' order by scheduled_on limit 1);   -- uma atrasada de 9 dias
create temp table past_planned as select id, scheduled_on from public.med_applications where item_id = pg_temp.item('Tirzepatida') and status = 'planned' and scheduled_on < pg_temp.today();
create temp table before_cnt as select count(*) n from public.med_applications where item_id = pg_temp.item('Tirzepatida');
select pg_temp.as_user('medico');
select pg_temp.expect('E1 Sem confirmação não muda o intervalo', '22023', format($q$select public.med_change_schedule(%L, 'every_n_days', 14, pg_temp.today() + 5, 'clinic', 0, 7, false)$q$, pg_temp.item('Tirzepatida')), 'CONFIRM_REQUIRED');
create temp table prev as select public.med_preview_schedule_change(pg_temp.item('Tirzepatida'), 'every_n_days', 14, pg_temp.today() + 5) j;
select pg_temp.su();
select pg_temp.chk('E1b Nada mudou sem confirmação, e a prévia não gravou', (select n from before_cnt) = (select count(*) from public.med_applications where item_id = pg_temp.item('Tirzepatida'))
  and (select (j ->> 'kept')::int >= 3 and jsonb_array_length(j -> 'cancelled_dates') > 10 and jsonb_array_length(j -> 'new_dates') = 12 from prev));
select pg_temp.as_user('medico');
select pg_temp.expect('E2 Confirma a mudança para a cada 14 dias', null, format($q$select public.med_change_schedule(%L, 'every_n_days', 14, pg_temp.today() + 5, 'clinic', 0, 7, true)$q$, pg_temp.item('Tirzepatida')));
select pg_temp.su();
select pg_temp.chk('E3 Passado preservado: realizadas intactas (mesmos ids, datas e doses)', (select count(*) = (select count(*) from before_done) from public.med_applications a join before_done b on b.id = a.id
  where a.status = 'done' and a.done_on = b.done_on and a.dose = b.dose and a.scheduled_on = b.scheduled_on));
select pg_temp.chk('E3b Atrasadas (passado) continuam como estavam', (select count(*) = (select count(*) from past_planned) from public.med_applications a join past_planned p on p.id = a.id where a.status = 'planned' and a.scheduled_on = p.scheduled_on));
select pg_temp.chk('E3c Futuras recalculadas: a cada 14 dias a partir de hoje+5', (select min(scheduled_on) = pg_temp.today() + 5 and count(*) >= 12 and bool_and(d = 14) from
  (select scheduled_on, scheduled_on - lag(scheduled_on) over (order by scheduled_on) d from public.med_applications where item_id = pg_temp.item('Tirzepatida') and status = 'planned' and scheduled_on >= pg_temp.today()) z where d is not null or true));
select pg_temp.chk('E3d As previstas antigas viraram canceladas com o motivo; nenhuma sumiu', (select count(*) > 10 from public.med_applications where item_id = pg_temp.item('Tirzepatida') and status = 'cancelled' and cancel_reason = 'Intervalo alterado'));
select pg_temp.chk('E3e Sem previstas duplicadas no mesmo dia', (select count(*) = count(distinct scheduled_on) from public.med_applications where item_id = pg_temp.item('Tirzepatida') and status in ('planned','done')));
select pg_temp.chk('E3f Auditoria da mudança de intervalo', (select count(*) = 1 from public.med_audit where item_id = pg_temp.item('Tirzepatida') and action = 'schedule_changed' and detail ->> 'to_kind' = 'every_n_days'));
select pg_temp.chk('E3g Os avisos das canceladas foram cancelados e as novas têm avisos', (select count(*) = 0 from public.med_reminders r join public.med_applications a on a.id = r.application_id
    where a.item_id = pg_temp.item('Tirzepatida') and a.status = 'cancelled' and r.status in ('scheduled','failed'))
  and (select count(*) = 0 from public.med_applications a where a.item_id = pg_temp.item('Tirzepatida') and a.status = 'planned' and a.scheduled_on >= pg_temp.today() and (select count(*) from public.med_reminders r where r.application_id = a.id and r.status = 'scheduled') <> 2));

-- ---------- F. Reagendar e cancelar ----------
create temp table fut as select id, scheduled_on, row_number() over (order by scheduled_on) rn from public.med_applications where item_id = pg_temp.item('Tirzepatida') and status = 'planned' and scheduled_on >= pg_temp.today();
grant select on fut to authenticated;
select pg_temp.as_user('medico');
select pg_temp.expect('F1 Reagenda uma aplicação (só ela)', null, format($q$select public.med_reschedule_application(%L, (select scheduled_on + 2 from fut where rn = 2), 'paciente viaja')$q$, (select id from fut where rn = 2)));
select pg_temp.su();
select pg_temp.chk('F1b A antiga fica "reagendada" apontando para a nova; seguintes não mexeram',
  (select status = 'rescheduled' and rescheduled_to_id is not null from public.med_applications where id = (select id from fut where rn = 2))
  and (select status = 'planned' and scheduled_on = (select scheduled_on + 2 from fut where rn = 2) and rescheduled_from_id = (select id from fut where rn = 2) from public.med_applications where id = (select rescheduled_to_id from public.med_applications where id = (select id from fut where rn = 2)))
  and (select scheduled_on = (select scheduled_on from fut where rn = 3) from public.med_applications where id = (select id from fut where rn = 3) and status = 'planned'));
select pg_temp.chk('F1c Aviso da antiga cancelado, aviso da nova criado', (select count(*) = 0 from public.med_reminders where application_id = (select id from fut where rn = 2) and status = 'scheduled')
  and (select count(*) = 2 from public.med_reminders where application_id = (select rescheduled_to_id from public.med_applications where id = (select id from fut where rn = 2)) and status = 'scheduled'));
select pg_temp.as_user('medico');
select pg_temp.expect('F2 Reagendar para dia já ocupado é recusado', '23505', format($q$select public.med_reschedule_application(%L, (select scheduled_on from fut where rn = 4), 'x')$q$, (select id from fut where rn = 3)), 'APPLICATION_EXISTS');
select pg_temp.expect('F3 Recalcula as seguintes só quando confirmado na tela (flag)', null, format($q$select public.med_reschedule_application(%L, (select scheduled_on + 3 from fut where rn = 3), 'recalcular', true)$q$, (select id from fut where rn = 3)));
select pg_temp.su();
select pg_temp.chk('F3b As seguintes andaram 3 dias; as anteriores não', (select count(*) = (select count(*) from fut where rn >= 4) from public.med_applications a join fut f on f.rn >= 4 and a.scheduled_on = f.scheduled_on + 3 and a.item_id = pg_temp.item('Tirzepatida') and a.status = 'planned')
  and (select count(*) = 1 from public.med_applications where item_id = pg_temp.item('Tirzepatida') and status = 'planned' and scheduled_on = (select scheduled_on from fut where rn = 1)));
select pg_temp.as_user('medico');
select pg_temp.expect('F4 Cancelar exige motivo', '22023', format($q$select public.med_cancel_application(%L, ' ')$q$, (select id from public.med_applications where item_id = pg_temp.item('Tirzepatida') and status = 'planned' order by scheduled_on desc limit 1)), 'REASON_REQUIRED');
select pg_temp.expect('F5 Cancela uma aplicação com motivo', null, format($q$select public.med_cancel_application(%L, 'paciente em viagem')$q$, (select id from public.med_applications where item_id = pg_temp.item('Tirzepatida') and status = 'planned' order by scheduled_on desc limit 1)));
select pg_temp.expect('F6 Reagendar realizada é recusado', '22023', format($q$select public.med_reschedule_application(%L, pg_temp.today() + 40, 'x')$q$, (select id from app2)), 'NOT_PLANNED');
select pg_temp.su();
select pg_temp.chk('F5b Cancelada com motivo, sem aviso futuro', (select count(*) = 1 from public.med_applications where item_id = pg_temp.item('Tirzepatida') and status = 'cancelled' and cancel_reason = 'paciente em viagem')
  and (select count(*) = 0 from public.med_reminders r join public.med_applications a on a.id = r.application_id where a.status = 'cancelled' and a.cancel_reason = 'paciente em viagem' and r.status = 'scheduled'));

-- ---------- G. Exame: só aviso ----------
select pg_temp.as_user('medico');
create temp table app3 as select id from public.med_applications where item_id = pg_temp.item('Tirzepatida') and status = 'planned' and scheduled_on >= pg_temp.today() order by scheduled_on limit 1;
grant select on app3 to authenticated;
select pg_temp.expect('G1 Vincula o exame pendente à aplicação', null, format($q$select public.med_link_exam(%L, %L)$q$, (select id from app3), pg_temp.f('ex1')));
select pg_temp.expect('G2 Exame de outro paciente é recusado', '22023', format($q$select public.med_link_exam(%L, %L)$q$, (select id from app3), pg_temp.f('ex_other')), 'INVALID_EXAM');
select pg_temp.chk('G3 Ficha avisa 1 exame pendente na aplicação', (select (x ->> 'pending_exams')::int = 1 from jsonb_array_elements(pg_temp.ov() -> 'next') x where (x ->> 'id')::uuid = (select id from app3)));
select pg_temp.su();
update public.exam_order_items set status = 'received' where id = pg_temp.f('ex1');
select pg_temp.chk('G4 Receber o exame NÃO libera dose: a aplicação segue prevista, sem dose, sem estoque, sem autoria',
  (select status = 'planned' and dose is null and unit is null and confirmed_by_profile_id is null and stock_movement_ids = '{}' from public.med_applications where id = (select id from app3)) and pg_temp.bal() = 4);
select pg_temp.as_user('medico');
select pg_temp.chk('G4b Com o exame recebido o aviso some (0 pendentes), a confirmação continua dependendo do profissional', (select (x ->> 'pending_exams')::int = 0 from jsonb_array_elements(pg_temp.ov() -> 'next') x where (x ->> 'id')::uuid = (select id from app3)));
select pg_temp.su();
update public.exam_order_items set status = 'pending' where id = pg_temp.f('ex1');
select pg_temp.as_user('medico');
select pg_temp.expect('G5 Exame pendente NÃO bloqueia a confirmação (é só aviso)', null, format($q$select public.med_confirm_application(%L, pg_temp.today(), 5, 'mg', 'home')$q$, (select id from app3)));
select pg_temp.expect('G6 Desvincula', null, format($q$select public.med_unlink_exam(%L, %L)$q$, (select id from app3), pg_temp.f('ex1')));
select pg_temp.su();
select pg_temp.as_user('recep');
select pg_temp.expect('G7 Recepção não vincula exame', '42501', format($q$select public.med_link_exam(%L, %L)$q$, (select id from app3), pg_temp.f('ex1')));
select pg_temp.su();

-- ---------- H. Avisos ----------
-- H1: aviso ao paciente na data (uma vez só); tarefa ao profissional com antecedência
select pg_temp.as_user('medico');
select public.med_add_statement(pg_temp.f('pat'), 'Insulina', 'medication', 10, 'UI', null, null, null, null, 'profissional');
select public.med_reconcile((select id from public.med_statements where name = 'Insulina'), 'start');
select public.med_save_schedule(pg_temp.item('Insulina'), 'once', 1, pg_temp.today(), 'clinic', 0, 7);
select pg_temp.su();
select pg_temp.as_user('owner');
select pg_temp.expect('H1 Clínica dispara os avisos vencidos da própria clínica', null, format($q$select public.med_dispatch_reminders(%L)$q$, pg_temp.f('c')));
select pg_temp.su();
select pg_temp.chk('H1b Aviso ao paciente na data: notificação no app, log "sent" e aviso marcado enviado',
  (select count(*) >= 1 from public.notifications where patient_id = pg_temp.f('pat') and type = 'reminder' and body like '%Insulina%')
  and (select count(*) = 1 from public.communication_log where patient_id = pg_temp.f('pat') and source = 'reminder' and status = 'sent' and channel = 'app')
  and (select r.status = 'sent' and r.sent_at is not null from public.med_reminders r join public.med_applications a on a.id = r.application_id where a.item_id = pg_temp.item('Insulina') and r.audience = 'patient'));
select pg_temp.as_user('owner');
select pg_temp.chk('H1c Segunda rodada não envia de novo', (select (public.med_dispatch_reminders(pg_temp.f('c')) ->> 'sent')::int = 0));
select pg_temp.su();
select pg_temp.as_user('other');
select pg_temp.expect('H2 Outra clínica não dispara a nossa', '42501', format($q$select public.med_dispatch_reminders(%L)$q$, pg_temp.f('c')));
select pg_temp.su();
select pg_temp.as_user('pac');
select pg_temp.expect('H2b Paciente não dispara', '42501', format($q$select public.med_dispatch_reminders(%L)$q$, pg_temp.f('c')));
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.chk('H3 Tarefa ao profissional: antecedência padrão de 7 dias já venceu para a aplicação de hoje', (select count(*) >= 1 from public.med_review_tasks(100) t where t.item_name = 'Insulina'));
select pg_temp.chk('H3b Tarefa aparece também na ficha', (select jsonb_array_length(pg_temp.ov() -> 'tasks') >= 1));
select pg_temp.su();
select pg_temp.as_user('recep');
select pg_temp.chk('H3c Recepção não recebe tarefa clínica', (select count(*) = 0 from public.med_review_tasks(100)));
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.expect('H4 Conclui a revisão', null, format($q$select public.med_complete_review(%L)$q$, (select reminder_id from public.med_review_tasks(100) t where t.item_name = 'Insulina' limit 1)));
select pg_temp.chk('H4b Concluída some da lista', (select count(*) = 0 from public.med_review_tasks(100) t where t.item_name = 'Insulina'));
-- antecedência configurável: 3 dias, aplicação em 5 dias → tarefa só daqui a 2 dias
select public.med_add_statement(pg_temp.f('pat'), 'Semaglutida', 'medication', 1, 'mg', null, null, null, null, 'profissional');
select public.med_reconcile((select id from public.med_statements where name = 'Semaglutida'), 'start');
select public.med_save_schedule(pg_temp.item('Semaglutida'), 'once', 1, pg_temp.today() + 5, 'clinic', 0, 3);
select pg_temp.chk('H5 Antecedência configurável: com 3 dias e aplicação em 5 dias ainda não há tarefa', (select count(*) = 0 from public.med_review_tasks(100) t where t.item_name = 'Semaglutida'));
select pg_temp.su();
select pg_temp.chk('H5b O vencimento da tarefa é aplicação − 3 dias', (select r.due_on = a.scheduled_on - 3 from public.med_reminders r join public.med_applications a on a.id = r.application_id where a.item_id = pg_temp.item('Semaglutida') and r.audience = 'professional'));

-- H6: falha de envio fica registrada (paciente sem conta no app); tenta até 3 vezes
select pg_temp.as_user('medico');
select public.med_add_statement(pg_temp.f('pat3'), 'Insulina', 'medication', 10, 'UI', null, null, null, null, 'profissional');
select public.med_reconcile((select id from public.med_statements where patient_id = pg_temp.f('pat3')), 'start');
select public.med_save_schedule((select id from public.med_items where patient_id = pg_temp.f('pat3')), 'once', 1, pg_temp.today(), 'clinic', 0, 7);
select pg_temp.su();
select pg_temp.as_user('owner');
select public.med_dispatch_reminders(pg_temp.f('c'));
select pg_temp.su();
select pg_temp.chk('H6 Falha de envio registrada: aviso "failed" com o motivo e 1 tentativa; log do canal com erro',
  (select status = 'failed' and attempts = 1 and last_error like '%sem conta no app%' from public.med_reminders where patient_id = pg_temp.f('pat3') and audience = 'patient')
  and (select count(*) = 1 from public.communication_log where patient_id = pg_temp.f('pat3') and status = 'failed' and error like '%sem conta%'));
select pg_temp.as_user('owner');
select public.med_dispatch_reminders(pg_temp.f('c')); select public.med_dispatch_reminders(pg_temp.f('c')); select public.med_dispatch_reminders(pg_temp.f('c'));
select pg_temp.su();
select pg_temp.chk('H6b Para depois de 3 tentativas (sem laço)', (select attempts = 3 and status = 'failed' from public.med_reminders where patient_id = pg_temp.f('pat3') and audience = 'patient'));
select pg_temp.as_user('medico');
select pg_temp.chk('H6c A falha aparece na ficha da equipe', (select (x -> 'reminder_patient' ->> 'status') = 'failed' and (x -> 'reminder_patient' ->> 'error') like '%sem conta%'
  from jsonb_array_elements(public.med_overview(pg_temp.f('pat3')) -> 'next') x limit 1));
select pg_temp.su();
-- H7: lembrete desligado na clínica não envia
select pg_temp.as_user('owner'); select public.med_set_settings(pg_temp.f('c'), false); select pg_temp.su();
update public.med_reminders set status = 'scheduled', attempts = 0 where patient_id = pg_temp.f('pat3') and audience = 'patient';
select pg_temp.as_user('owner');
select pg_temp.chk('H7 Com o aviso desligado na clínica nada é enviado', (select (public.med_dispatch_reminders(pg_temp.f('c')) ->> 'failed')::int = 0 and (public.med_dispatch_reminders(pg_temp.f('c')) ->> 'sent')::int = 0));
select public.med_set_settings(pg_temp.f('c'), true);
select pg_temp.su();

-- ---------- I. Suspensão ----------
create temp table pre_susp as select count(*) done_n from public.med_applications where item_id = pg_temp.item('Tirzepatida') and status = 'done';
select pg_temp.as_user('nutri');
select pg_temp.expect('I1 Nutricionista não suspende medicamento', '42501', format($q$select public.med_suspend(%L, 'efeito colateral')$q$, pg_temp.item('Tirzepatida')));
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.expect('I2 Suspender exige motivo', '22023', format($q$select public.med_suspend(%L, ' ')$q$, pg_temp.item('Tirzepatida')), 'REASON_REQUIRED');
select pg_temp.chk('I2b Há previstas e avisos futuros antes de suspender', pg_temp.planned(pg_temp.item('Tirzepatida')) > 5);
select pg_temp.expect('I3 Médico suspende com motivo', null, format($q$select public.med_suspend(%L, 'náusea intensa')$q$, pg_temp.item('Tirzepatida')));
select pg_temp.su();
select pg_temp.chk('I3b Suspensa: motivo, autor e data gravados', (select status = 'suspended' and suspended_reason = 'náusea intensa' and suspended_by_profile_id = pg_temp.f('prof_medico') and suspended_at is not null from public.med_items where id = pg_temp.item('Tirzepatida')));
select pg_temp.chk('I3c Suspensão cancela as aplicações futuras (nenhuma prevista, de hoje em diante)', (select count(*) = 0 from public.med_applications where item_id = pg_temp.item('Tirzepatida') and status = 'planned' and scheduled_on >= pg_temp.today()));
select pg_temp.chk('I3d Suspensão cancela os avisos futuros (paciente e profissional)', (select count(*) = 0 from public.med_reminders r join public.med_applications a on a.id = r.application_id where a.item_id = pg_temp.item('Tirzepatida') and r.status in ('scheduled','failed','sent') and a.status = 'cancelled' and r.status <> 'sent'));
select pg_temp.chk('I3e Sem aviso agendado para o medicamento suspenso', (select count(*) = 0 from public.med_reminders r join public.med_applications a on a.id = r.application_id where a.item_id = pg_temp.item('Tirzepatida') and r.status = 'scheduled'));
select pg_temp.chk('I3f O que já foi realizado fica (histórico preservado)', (select count(*) = (select done_n from pre_susp) from public.med_applications where item_id = pg_temp.item('Tirzepatida') and status = 'done'));
select pg_temp.chk('I3g Agenda encerrada e auditoria da suspensão', (select count(*) = 0 from public.med_schedules where item_id = pg_temp.item('Tirzepatida') and status = 'active')
  and (select count(*) = 1 from public.med_audit where item_id = pg_temp.item('Tirzepatida') and action = 'suspended' and actor_name = 'U medico' and detail ->> 'reason' = 'náusea intensa'));
select pg_temp.as_user('owner');
select public.med_dispatch_reminders(pg_temp.f('c'));
select pg_temp.su();
select pg_temp.chk('I4 Depois de suspenso nenhum aviso sai para ele', (select count(*) = 0 from public.notifications where patient_id = pg_temp.f('pat') and body like '%Tirzepatida%'));
select pg_temp.as_user('pac');
select pg_temp.chk('I5 Paciente vê o medicamento suspenso e nenhuma próxima aplicação dele', (select (public.my_medications() -> 'items') @> '[{"name":"Tirzepatida","status":"suspended"}]'::jsonb)
  and (select count(*) = 0 from jsonb_array_elements(public.my_medications() -> 'upcoming') x where x ->> 'name' = 'Tirzepatida'));
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.expect('I6 Aplicação de medicamento suspenso não confirma', '22023', format($q$select public.med_confirm_application(%L, pg_temp.today(), 5, 'mg', 'home')$q$, (select id from late1)), 'NOT_PLANNED');
select public.med_add_statement(pg_temp.f('pat'), 'Tirzepatida', 'medication', 7.5, 'mg', 'subcutânea', '1x por semana', null, null, 'receita');
select pg_temp.expect('I7 Nova receita de medicamento suspenso reativa por conciliação (não duplica)', null, format($q$select public.med_reconcile(%L, 'change', null, 'retomada')$q$, (select id from public.med_statements where name = 'Tirzepatida' and status = 'pending')));
select pg_temp.su();
select pg_temp.chk('I7b Reativado com a versão 3, motivo limpo; auditoria da suspensão permanece', (select status = 'active' and suspended_reason is null from public.med_items where id = pg_temp.item('Tirzepatida'))
  and (select count(*) = 3 from public.med_prescription_versions where item_id = pg_temp.item('Tirzepatida')) and (select count(*) = 1 from public.med_items where patient_id = pg_temp.f('pat') and name_key = 'tirzepatida')
  and (select count(*) >= 1 from public.med_audit where item_id = pg_temp.item('Tirzepatida') and action = 'suspended'));
select pg_temp.as_user('medico');
select pg_temp.expect('I8 Encerrar tratamento (Ozempic) cancela futuras', null, format($q$select public.med_suspend(%L, 'tratamento concluído', true)$q$, pg_temp.item('Ozempic')));
select pg_temp.su();
select pg_temp.chk('I8b Ozempic encerrado e sem previstas', (select status = 'ended' from public.med_items where id = pg_temp.item('Ozempic')) and pg_temp.planned(pg_temp.item('Ozempic')) = 0);
insert into fx select 'app_omega', id from public.med_applications where item_id = pg_temp.item('Ômega 3') limit 1;
select pg_temp.as_user('other');
select pg_temp.expect('I9 Outra clínica não suspende', '42501', format($q$select public.med_suspend(%L, 'teste')$q$, pg_temp.item('Ômega 3')));
select pg_temp.expect('I9b Outra clínica não confirma', '42501', format($q$select public.med_confirm_application(%L, pg_temp.today(), 5, 'mg', 'home')$q$, pg_temp.f('app_omega')));
select pg_temp.su();

-- ---------- J. Histórico auditável ----------
select pg_temp.expect('J1 Auditoria não se edita', '42501', $q$update public.med_audit set action = 'x'$q$, 'MED_IMMUTABLE');
select pg_temp.expect('J1b Auditoria não se apaga', '42501', $q$delete from public.med_audit$q$, 'MED_IMMUTABLE');
select pg_temp.chk('J2 Cada ato deixou rastro com autor', (select count(distinct action) >= 12 and bool_and(actor_name is not null) from public.med_audit where patient_id = pg_temp.f('pat')),
  (select string_agg(distinct action, ',') from public.med_audit where patient_id = pg_temp.f('pat')));
select pg_temp.as_user('medico');
select pg_temp.chk('J3 Equipe lê o histórico na ficha', (select jsonb_array_length(pg_temp.ov() -> 'audit') >= 10));
select pg_temp.su();

-- ---------- K. Cópia da A3 (semente aplicada antes da migration) ----------
select pg_temp.chk('K1 Tratamento ativo da A3 virou medicamento, com as 2 doses como versões e agenda semanal', (select count(*) = 1 from public.med_items i where i.legacy_treatment_id = '00000000-0000-0000-0000-00000000a301' and i.status = 'active')
  and (select count(*) = 2 and max(dose) = 5 and min(dose) = 2.5 and bool_and(unit = 'mg') from public.med_prescription_versions where item_id = (select id from public.med_items where legacy_treatment_id = '00000000-0000-0000-0000-00000000a301'))
  and (select count(*) = 1 and min(interval_kind) = 'weekly' from public.med_schedules where item_id = (select id from public.med_items where legacy_treatment_id = '00000000-0000-0000-0000-00000000a301') and status = 'active'));
select pg_temp.chk('K2 Aplicações da A3 viraram realizadas (histórico); previstas futuras geradas', (select count(*) = 2 from public.med_applications where item_id = (select id from public.med_items where legacy_treatment_id = '00000000-0000-0000-0000-00000000a301') and status = 'done')
  and (select count(*) > 10 from public.med_applications where item_id = (select id from public.med_items where legacy_treatment_id = '00000000-0000-0000-0000-00000000a301') and status = 'planned'));
select pg_temp.chk('K3 Tratamento encerrado da A3 virou encerrado; as tabelas da A3 ficaram intactas', (select status = 'ended' from public.med_items where legacy_treatment_id = '00000000-0000-0000-0000-00000000a302')
  and (select count(*) = 2 from public.patient_med_treatments where id in ('00000000-0000-0000-0000-00000000a301','00000000-0000-0000-0000-00000000a302')) and (select count(*) = 2 from public.patient_med_applications where treatment_id = '00000000-0000-0000-0000-00000000a301'));

select pg_temp.chk('K4 Entregas da A3 copiadas uma vez (3), ligadas ao medicamento certo, com data, quantidade e observação',
  (select count(*) = 3 from public.med_deliveries where legacy_delivery_id is not null)
  and (select count(*) = 2 and sum(quantity) = 3 from public.med_deliveries where item_id = (select id from public.med_items where legacy_treatment_id = '00000000-0000-0000-0000-00000000a301'))
  and (select count(*) = 1 and min(quantity) = 3 and min(note) = 'ciclo antigo' from public.med_deliveries where item_id = (select id from public.med_items where legacy_treatment_id = '00000000-0000-0000-0000-00000000a302'))
  and (select count(*) = 3 from public.patient_med_deliveries where id::text like '00000000-0000-0000-0000-00000000a3e%'));

-- ---------- L. Entregas de canetas/doses (A3 devolvida) ----------
create function pg_temp.valid() returns numeric language sql security definer as $$ select coalesce(sum(qty_on_hand), 0) from public.stock_lots where item_id = pg_temp.f('item') and unit_id = pg_temp.f('u1') and (expiry_date is null or expiry_date >= current_date) $$;
create function pg_temp.dels(p_item uuid) returns bigint language sql security definer as $$ select count(*) from public.med_deliveries where item_id = p_item and legacy_delivery_id is null $$;
create function pg_temp.revs() returns bigint language sql security definer as $$ select count(*) from public.stock_movements where movement_type = 'reversal' and patient_id = pg_temp.f('pat') $$;
grant execute on function pg_temp.valid(), pg_temp.dels(uuid), pg_temp.revs() to public;
create temp table l0 (bal numeric, movs bigint, valid numeric, revs bigint); grant all on l0 to authenticated;
insert into l0 select pg_temp.bal(), pg_temp.movs(), pg_temp.valid(), pg_temp.revs();
select pg_temp.as_user('medico');
select pg_temp.expect('L1 Médico registra entrega sem item de estoque (só registra)', null, format($q$select public.med_register_delivery(%L, pg_temp.today() - 1, 2, '  caixa   com 2 ')$q$, pg_temp.item('Tirzepatida')));
select pg_temp.expect('L2 Quantidade 0 é recusada', '22023', format($q$select public.med_register_delivery(%L, pg_temp.today(), 0)$q$, pg_temp.item('Tirzepatida')), 'INVALID_QUANTITY');
select pg_temp.expect('L2b Quantidade 100 é recusada', '22023', format($q$select public.med_register_delivery(%L, pg_temp.today(), 100)$q$, pg_temp.item('Tirzepatida')), 'INVALID_QUANTITY');
select pg_temp.expect('L2c Data futura é recusada', '22023', format($q$select public.med_register_delivery(%L, pg_temp.today() + 1, 1)$q$, pg_temp.item('Tirzepatida')), 'INVALID_DATE');
select pg_temp.expect('L2d Medicamento encerrado não recebe entrega', '22023', format($q$select public.med_register_delivery(%L, pg_temp.today(), 1)$q$, pg_temp.item('Ozempic')), 'ITEM_NOT_ACTIVE');
select pg_temp.expect('L2e Item de estoque sem unidade é recusado', '22023', format($q$select public.med_register_delivery(%L, pg_temp.today(), 1, null, %L, null)$q$, pg_temp.item('Tirzepatida'), pg_temp.f('item')), 'STOCK_LINK_INCOMPLETE');
select pg_temp.expect('L2f Item de outra clínica é recusado', '22023', format($q$select public.med_register_delivery(%L, pg_temp.today(), 1, null, %L, %L)$q$, pg_temp.item('Tirzepatida'), pg_temp.f('item_b'), pg_temp.f('u1')), 'INVALID_ITEM');
select pg_temp.su();
select pg_temp.chk('L3 A entrega sem item gravou (data, quantidade, observação limpa, autor) e NÃO mexeu no estoque; as tentativas recusadas não gravaram nada',
  (select count(*) = 1 and min(quantity) = 2 and min(delivered_on) = pg_temp.today() - 1 and min(note) = 'caixa com 2' and bool_and(stock_item_id is null and stock_movement_ids = '{}' and created_by_profile_id = pg_temp.f('prof_medico'))
     from public.med_deliveries where item_id = pg_temp.item('Tirzepatida') and legacy_delivery_id is null)
  and pg_temp.bal() = (select bal from l0) and pg_temp.movs() = (select movs from l0));
select pg_temp.as_user('medico');
select pg_temp.expect('L4 Entrega com item de estoque e unidade (qty 1)', null, format($q$select public.med_register_delivery(%L, pg_temp.today(), 1, 'repôs', %L, %L)$q$, pg_temp.item('Tirzepatida'), pg_temp.f('item'), pg_temp.f('u1')));
select pg_temp.su();
select pg_temp.chk('L4b Baixa só com item escolhido: saldo -1, 1 movimento do paciente, guardado na entrega, com o item',
  pg_temp.bal() = (select bal from l0) - 1 and pg_temp.movs() = (select movs from l0) + 1
  and (select count(*) = 1 and bool_and(stock_item_id = pg_temp.f('item') and cardinality(stock_movement_ids) = 1 and quantity = 1) from public.med_deliveries where item_id = pg_temp.item('Tirzepatida') and note = 'repôs'));
select pg_temp.as_user('medico');
select pg_temp.expect('L5 Entrega maior que o saldo válido bloqueia (lote vencido não completa)', '22023', format($q$select public.med_register_delivery(%L, pg_temp.today(), %s, null, %L, %L)$q$, pg_temp.item('Tirzepatida'), (select valid + 1 from l0)::int, pg_temp.f('item'), pg_temp.f('u1')), 'LOT_EXPIRED');
select pg_temp.expect('L5b Saldo insuficiente bloqueia', '22023', format($q$select public.med_register_delivery(%L, pg_temp.today(), 99, null, %L, %L)$q$, pg_temp.item('Tirzepatida'), pg_temp.f('item'), pg_temp.f('u1')));
select pg_temp.su();
select pg_temp.chk('L5c Os bloqueios não gravaram entrega nem baixa', pg_temp.dels(pg_temp.item('Tirzepatida')) = 2 and pg_temp.bal() = (select bal from l0) - 1 and pg_temp.movs() = (select movs from l0) + 1);
select pg_temp.chk('L5d Nenhuma baixa saiu do lote vencido', (select count(*) = 0 from public.stock_movements m join public.stock_lots l on l.id = m.lot_id where l.lot_code = 'L-EXP' and m.patient_id = pg_temp.f('pat') and m.qty < 0));
select pg_temp.as_user('nutri');
select pg_temp.expect('L6 Nutricionista com vínculo também registra (mesma regra da aplicação)', null, format($q$select public.med_register_delivery(%L, pg_temp.today(), 1)$q$, pg_temp.item('Tirzepatida')));
select pg_temp.su();
select pg_temp.as_user('medico');
select pg_temp.chk('L7 A ficha traz as entregas com quantidade, observação, baixa e autor', (select (pg_temp.ov() -> 'deliveries') @> '[{"quantity":2,"note":"caixa com 2","stock":false,"by":"U medico"},{"quantity":1,"note":"repôs","stock":true}]'::jsonb
  and jsonb_array_length(pg_temp.ov() -> 'deliveries') = 3));
select pg_temp.chk('L7b Seletor de estoque lista o item para quem registra', (select count(*) >= 1 from public.med_stock_options(pg_temp.f('pat'))));
select pg_temp.su();
-- acesso negado
create temp table dany as select id from public.med_deliveries where item_id = pg_temp.item('Tirzepatida') limit 1;
grant select on dany to authenticated;
do $t$ declare k text; begin
  foreach k in array array['recep','fin','gestor','estoq','edu','pac','other'] loop
    perform pg_temp.as_user(k);
    perform pg_temp.expect('L8 ' || k || ' não registra entrega', '42501', format($q$select public.med_register_delivery(%L, pg_temp.today(), 1)$q$, pg_temp.item('Tirzepatida')));
    perform pg_temp.expect('L8 ' || k || ' não apaga entrega', '42501', format($q$select public.med_delete_delivery(%L)$q$, (select id from dany)));
    perform pg_temp.expect('L8 ' || k || ' não lista o estoque do seletor', '42501', format($q$select * from public.med_stock_options(%L)$q$, pg_temp.f('pat')));
    perform pg_temp.chk('L8 ' || k || case when k = 'edu' then ' (equipe clínica) lê as entregas' else ' não lê as entregas (RLS)' end, ((select count(*) from public.med_deliveries) > 0) = (k = 'edu'));
    perform pg_temp.su();
  end loop;
end $t$;
select pg_temp.chk('L8b Nada disso gravou nem apagou', pg_temp.dels(pg_temp.item('Tirzepatida')) = 3);
select pg_temp.as_user('medico');
select pg_temp.expect('L9 As portas antigas da A3 estão fechadas (gravariam na tabela velha)', '42501', format($q$select public.med_record_delivery(%L, pg_temp.today(), 1)$q$, pg_temp.f('tr')));
select pg_temp.su();
-- apagar
create temp table dsel as select (select id from public.med_deliveries where item_id = pg_temp.item('Tirzepatida') and note = 'repôs') as with_stock, (select id from public.med_deliveries where item_id = pg_temp.item('Tirzepatida') and note = 'caixa com 2') as no_stock;
grant select on dsel to authenticated;
select pg_temp.as_user('medico');
select pg_temp.expect('L10 Apagar entrega sem baixa não mexe no estoque', null, format($q$select public.med_delete_delivery(%L)$q$, (select no_stock from dsel)));
select pg_temp.su();
select pg_temp.chk('L10b Linha some; estoque e estornos iguais; auditoria registra', (select count(*) = 0 from public.med_deliveries where id = (select no_stock from dsel))
  and pg_temp.bal() = (select bal from l0) - 1 and pg_temp.revs() = (select revs from l0)
  and (select count(*) = 1 from public.med_audit where action = 'delivery_removed' and (detail ->> 'delivery_id')::uuid = (select no_stock from dsel)));
select pg_temp.as_user('medico');
select pg_temp.expect('L11 Apagar entrega com baixa', null, format($q$select public.med_delete_delivery(%L)$q$, (select with_stock from dsel)));
select pg_temp.expect('L11b Apagar de novo não acha', 'P0002', format($q$select public.med_delete_delivery(%L)$q$, (select with_stock from dsel)), 'NOT_FOUND');
select pg_temp.su();
select pg_temp.chk('L11c A baixa foi ESTORNADA (saldo volta, 1 estorno no kardex, nada apagado do kardex) e a auditoria tem o ato com o movimento estornado',
  pg_temp.bal() = (select bal from l0) and pg_temp.revs() = (select revs from l0) + 1 and pg_temp.movs() = (select movs from l0) + 2
  and (select count(*) = 1 and bool_and(jsonb_array_length(detail -> 'reversed_movement_ids') = 1) from public.med_audit where action = 'delivery_removed' and (detail ->> 'delivery_id')::uuid = (select with_stock from dsel)));
select pg_temp.chk('L11d Auditoria do lançamento da entrega tem autor', (select count(*) = 3 and bool_and(actor_name is not null) from public.med_audit where action = 'delivery_recorded' and item_id = pg_temp.item('Tirzepatida')));
select pg_temp.as_user('nutri');
select pg_temp.expect('L12 Nutricionista apaga a entrega que registrou', null, format($q$select public.med_delete_delivery(%L)$q$, (select id from public.med_deliveries where item_id = pg_temp.item('Tirzepatida') and legacy_delivery_id is null and created_by_profile_id = pg_temp.f('prof_nutri'))));
select pg_temp.su();
select pg_temp.chk('L12d As 3 copiadas da A3 seguem (as deste teste não as tocam) e a tabela velha segue intacta', (select count(*) = 3 from public.med_deliveries where legacy_delivery_id is not null) and (select count(*) = 3 from public.patient_med_deliveries where id::text like '00000000-0000-0000-0000-00000000a3e%'));

select name || ' => ' || coalesce(detail, '') as "FALHA" from tr where ok is not true;
select count(*), count(*) filter (where ok is not true) from tr;
rollback;
