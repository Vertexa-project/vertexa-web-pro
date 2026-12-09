-- Prova SQL do cartão #2684: exames laboratoriais favoritos por profissional + grupos como modelo pessoal. Dados 100% sintéticos.
-- Uso: scripts/c2684-sql-proof.sh (cria o cluster/banco local, aplica tudo, roda este arquivo e apaga tudo).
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
declare c uuid; c2 uuid; k text; pid uuid; pro uuid;
begin
  foreach k in array array['owner','pro','pro2','gestor','fin','recep','estoq','other'] loop
    insert into public.profiles (auth_user_id, full_name) values (gen_random_uuid(), 'Fulano ' || k) returning id into pid;
    insert into fx values ('prof_' || k, pid);
  end loop;
  insert into public.clinics (name, owner_profile_id) values ('Clínica Fictícia A', pg_temp.f('prof_owner')) returning id into c;
  insert into public.clinics (name, owner_profile_id) values ('Clínica Fictícia B', pg_temp.f('prof_other')) returning id into c2;
  insert into fx values ('c', c), ('c2', c2);
  insert into public.professionals (profile_id, clinic_id, clinic_role, type) values (pg_temp.f('prof_owner'), c, 'admin', 'other') returning id into pro; insert into fx values ('pro_owner', pro);
  insert into public.professionals (profile_id, clinic_id, type, registry_number) values (pg_temp.f('prof_pro'), c, 'physician', 'CRM-SP 000001') returning id into pro; insert into fx values ('pro_pro', pro);
  insert into public.professionals (profile_id, clinic_id, type, registry_number) values (pg_temp.f('prof_pro2'), c, 'physician', 'CRM-SP 000002') returning id into pro; insert into fx values ('pro_pro2', pro);
  foreach k in array array['gestor','fin','recep','estoq'] loop
    insert into public.professionals (profile_id, clinic_id, type) values (pg_temp.f('prof_' || k), c, 'other') returning id into pro; insert into fx values ('pro_' || k, pro);
  end loop;
  insert into public.professionals (profile_id, clinic_id, clinic_role, type) values (pg_temp.f('prof_other'), c2, 'admin', 'other') returning id into pro; insert into fx values ('pro_other', pro);
  insert into public.clinic_staff_roles (clinic_id, professional_id, role) values
    (c, pg_temp.f('pro_gestor'), 'gestor'), (c, pg_temp.f('pro_fin'), 'financeiro'), (c, pg_temp.f('pro_recep'), 'recepcao'), (c, pg_temp.f('pro_estoq'), 'estoquista');
end $t$;

-- ---------- A. Favoritar, ordem, desfavoritar ----------
do $t$
declare r boolean; n int;
begin
  perform pg_temp.as_user('pro');
  r := public.exam_lab_favorite_toggle('TSH'); perform pg_temp.chk('A1 primeiro toque favorita (true)', r = true);
  perform public.exam_lab_favorite_toggle('Cálcio total'); perform public.exam_lab_favorite_toggle('  T4   livre ');
  perform pg_temp.chk('A2 lista na ordem em que favoritou, com espaços normalizados',
    (select string_agg(exam_name, '|' order by "position") from public.exam_lab_favorites_list()) = 'TSH|Cálcio total|T4 livre');
  r := public.exam_lab_favorite_toggle('tsh'); perform pg_temp.chk('A3 mesmo exame com outra caixa desfavorita (false)', r = false);
  perform pg_temp.chk('A4 sobraram 2', (select count(*) from public.exam_lab_favorites_list()) = 2);
  r := public.exam_lab_favorite_toggle('TSH');
  perform pg_temp.chk('A5 favoritar de novo vai para o fim', (select string_agg(exam_name, '|' order by "position") from public.exam_lab_favorites_list()) = 'Cálcio total|T4 livre|TSH');
  perform pg_temp.expect('A6 nome vazio é recusado', '22023', $q$ select public.exam_lab_favorite_toggle('   ') $q$, 'INVALID_EXAM');
  perform pg_temp.expect('A7 nome com mais de 80 letras é recusado', '22023', format($q$ select public.exam_lab_favorite_toggle(%L) $q$, repeat('x', 81)), 'INVALID_EXAM');
  perform pg_temp.su();
  select count(*) into n from public.exam_lab_favorites where professional_id = pg_temp.f('pro_pro');
  perform pg_temp.chk('A8 clinic_id gravado é o da clínica do profissional', (select count(*) from public.exam_lab_favorites where professional_id = pg_temp.f('pro_pro') and clinic_id = pg_temp.f('c')) = n and n = 3);
end $t$;

-- ---------- B. Isolamento entre profissionais e clínicas ----------
do $t$
begin
  perform pg_temp.as_user('pro2');
  perform pg_temp.chk('B1 outro médico da mesma clínica não vê os favoritos do colega', (select count(*) from public.exam_lab_favorites_list()) = 0);
  perform pg_temp.chk('B2 nem pela tabela (RLS)', (select count(*) from public.exam_lab_favorites) = 0);
  perform public.exam_lab_favorite_toggle('TSH');
  perform pg_temp.chk('B3 o mesmo exame é favorito dele, separado do colega', (select count(*) from public.exam_lab_favorites_list()) = 1);
  perform pg_temp.expect('B4 não escreve direto na tabela', '42501', format($q$ insert into public.exam_lab_favorites (clinic_id, professional_id, exam_name) values (%L, %L, 'Hack') $q$, pg_temp.f('c'), pg_temp.f('pro_pro2')));
  perform pg_temp.expect('B5 não apaga direto na tabela', '42501', $q$ delete from public.exam_lab_favorites $q$);
  perform pg_temp.as_user('pro');
  perform pg_temp.chk('B6 o primeiro continua com os 3 dele', (select count(*) from public.exam_lab_favorites_list()) = 3);
  perform pg_temp.as_user('other');
  perform pg_temp.chk('B7 admin de outra clínica não vê nada', (select count(*) from public.exam_lab_favorites) = 0 and (select count(*) from public.exam_lab_favorites_list()) = 0);
  perform pg_temp.as_user('owner');
  perform pg_temp.chk('B8 admin da própria clínica também só vê os dele (zero)', (select count(*) from public.exam_lab_favorites) = 0);
  perform public.exam_lab_favorite_toggle('Ureia');
  perform pg_temp.chk('B9 admin favorita o dele', (select count(*) from public.exam_lab_favorites_list()) = 1);
  perform pg_temp.su();
end $t$;

-- ---------- C. Perfis sem acesso clínico ----------
do $t$
declare k text;
begin
  foreach k in array array['recep','fin','estoq','gestor'] loop
    perform pg_temp.as_user(k);
    perform pg_temp.expect('C ' || k || ' não favorita', '42501', $q$ select public.exam_lab_favorite_toggle('TSH') $q$, 'FORBIDDEN');
    perform pg_temp.chk('C ' || k || ' lista vazia e tabela vazia', (select count(*) from public.exam_lab_favorites_list()) = 0 and (select count(*) from public.exam_lab_favorites) = 0);
  end loop;
  perform pg_temp.su();
  set local role anon;
  perform pg_temp.expect('C5 anônimo não executa', '42501', $q$ select * from public.exam_lab_favorites_list() $q$);
  perform pg_temp.su();
end $t$;

-- ---------- D. Limite e remoção em cascata ----------
do $t$
declare i int;
begin
  perform pg_temp.as_user('pro2');
  for i in 1..199 loop perform public.exam_lab_favorite_toggle('Exame ' || i); end loop;
  perform pg_temp.chk('D1 chega a 200', (select count(*) from public.exam_lab_favorites_list()) = 200);
  perform pg_temp.expect('D2 o 201º é recusado', '22023', $q$ select public.exam_lab_favorite_toggle('Exame 201') $q$, 'FAVORITES_LIMIT');
  perform pg_temp.chk('D3 desfavoritar com 200 continua funcionando', public.exam_lab_favorite_toggle('Exame 5') = false);
  perform pg_temp.su();
  delete from public.professionals where id = pg_temp.f('pro_pro2');
  perform pg_temp.chk('D4 sair da equipe leva os favoritos junto (cascata)', (select count(*) from public.exam_lab_favorites where professional_id = pg_temp.f('pro_pro2')) = 0);
end $t$;

-- ---------- E. Grupo = modelo pessoal (RPC que já existe), só o dono vê ----------
do $t$
declare v_id uuid;
begin
  perform pg_temp.as_user('pro');
  v_id := public.exam_template_save(null, 'personal', 'Meu protocolo tireoide', 'TSH; T4 livre; Cálcio total', 'Grupo de exames laboratoriais', 'Avaliação laboratorial para acompanhamento clínico.', '[]'::jsonb, '[]'::jsonb);
  perform pg_temp.chk('E1 grupo salvo como modelo pessoal com os exames em requests',
    (select requests from public.exam_request_templates where id = v_id) = 'TSH; T4 livre; Cálcio total' and (select scope from public.exam_request_templates where id = v_id) = 'personal');
  perform pg_temp.chk('E2 o dono vê o grupo na lista de modelos', exists (select 1 from public.exam_template_list(false) where id = v_id and origin = 'pessoal' and can_edit));
  perform pg_temp.as_user('owner');
  perform pg_temp.chk('E3 outro profissional (até o admin) não vê o grupo pessoal', not exists (select 1 from public.exam_template_list(false) where id = v_id));
  perform pg_temp.su();
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
