-- Prova SQL do cartão #2576 (resumo por IA guardado). Postgres LOCAL descartável. Uso: scripts/c2576-sql-proof.sh
-- Usuários (p6_stub): a1 admin A, a2 educador (vinculado a Mariana), a3 nutri (vinculada a Mariana e Paulo), a4 Recepção, b1 admin B, c1 a própria Mariana (paciente).
begin;
create temp table tr (n serial, name text, ok boolean, detail text);
grant all on tr to authenticated, service_role; grant usage, select on sequence tr_n_seq to authenticated, service_role;
create function pg_temp.chk(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$ insert into tr(name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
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
  insert into tr(name, ok, detail) values (p_name, v_state = split_part(p_state, '/', 1) and (position('/' in p_state) = 0 or coalesce(v_hint, '') = split_part(p_state, '/', 2)), v_state || ' ' || coalesce(v_hint, '') || ' ' || v_msg);
  execute 'reset role';
end $$;
create function pg_temp.get(p_prof uuid, p_pat uuid) returns jsonb language plpgsql as $$
declare r jsonb; begin perform pg_temp.as_user(p_prof); r := public.get_patient_ai_summaries(p_pat); perform pg_temp.su(); return r; end $$;
create function pg_temp.save(p_pat uuid, p_kind text, p_pc uuid, p_prof uuid, p_mode text, p_model text, p_content jsonb default '{"bullets":[{"topic":"Objetivo","text":"Emagrecer","date":null,"sources":["pre"]}],"notes":[]}') returns jsonb language plpgsql as $$
declare r jsonb; begin execute 'set local role service_role'; r := public.save_patient_ai_summary(p_pat, p_kind, p_pc, p_prof, p_mode, p_model, p_content, '[{"id":"pre","kind":"pre_consulta","label":"Respostas","date":null}]'); execute 'reset role'; return r; end $$;
grant execute on function pg_temp.chk(text, boolean, text), pg_temp.as_user(uuid), pg_temp.su(), pg_temp.expect(text, text, text), pg_temp.get(uuid, uuid), pg_temp.save(uuid, text, uuid, uuid, text, text, jsonb) to public;

do $t$ declare
  a1 uuid := '00000000-0000-0000-0000-0000000000a1'; a2 uuid := '00000000-0000-0000-0000-0000000000a2'; a3 uuid := '00000000-0000-0000-0000-0000000000a3';
  a4 uuid := '00000000-0000-0000-0000-0000000000a4'; b1 uuid := '00000000-0000-0000-0000-0000000000b1'; c1 uuid := '00000000-0000-0000-0000-0000000000c1';
  mari uuid := '00000000-0000-0000-0000-0000000000f1'; paulo uuid := '00000000-0000-0000-0000-0000000000f2'; zelia uuid := '00000000-0000-0000-0000-0000000000f3';
  ca uuid := '00000000-0000-0000-0000-00000000ca01'; pc uuid; pc2 uuid; pcp uuid; r jsonb; n int; t0 timestamptz;
begin
  insert into public.pre_consultas (clinic_id, patient_id, status, answers, answered_at) values (ca, mari, 'respondida', '{"objetivo":"Emagrecer"}', '2026-12-01') returning id into pc;
  insert into public.pre_consultas (clinic_id, patient_id, status) values (ca, mari, 'enviada') returning id into pc2;
  insert into public.pre_consultas (clinic_id, patient_id, status) values (ca, paulo, 'enviada') returning id into pcp;

  -- estrutura: RLS ligada e nada direto para o navegador
  perform pg_temp.chk('RLS ligada na tabela', (select relrowsecurity from pg_class where oid = 'public.patient_ai_summaries'::regclass));
  perform pg_temp.chk('navegador (authenticated/anon) sem acesso direto à tabela', not has_table_privilege('authenticated', 'public.patient_ai_summaries', 'select') and not has_table_privilege('anon', 'public.patient_ai_summaries', 'select')
    and not has_table_privilege('authenticated', 'public.patient_ai_summaries', 'insert'));
  perform pg_temp.chk('só o service_role grava (RPC de gravação)', has_function_privilege('service_role', 'public.save_patient_ai_summary(uuid,text,uuid,uuid,text,text,jsonb,jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.save_patient_ai_summary(uuid,text,uuid,uuid,text,text,jsonb,jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.save_patient_ai_summary(uuid,text,uuid,uuid,text,text,jsonb,jsonb)', 'execute'));
  perform pg_temp.chk('leitura: anon não executa', not has_function_privilege('anon', 'public.get_patient_ai_summaries(uuid)', 'execute') and has_function_privilege('authenticated', 'public.get_patient_ai_summaries(uuid)', 'execute'));
  perform pg_temp.chk('RPCs com search_path vazio e security definer', (select count(*) from pg_proc where proname in ('get_patient_ai_summaries', 'save_patient_ai_summary') and prosecdef and proconfig @> array['search_path=""']) = 2);

  -- sem resumo ainda: lista vazia
  perform pg_temp.chk('sem resumo: lista vazia', pg_temp.get(a3, mari) = '[]'::jsonb);

  -- gravar (pré-consulta, modo demo) e ler como nutri vinculada
  r := pg_temp.save(mari, 'pre_consulta', pc, a3, 'demo', null);
  perform pg_temp.chk('gravar devolve id', r ? 'id');
  r := pg_temp.get(a3, mari);
  perform pg_temp.chk('nutri vinculada lê o resumo, com quem gerou e modo', jsonb_array_length(r) = 1 and r -> 0 ->> 'kind' = 'pre_consulta' and r -> 0 ->> 'generated_by_name' = 'Nutri A' and r -> 0 ->> 'mode' = 'demo'
    and r -> 0 -> 'content' -> 'bullets' -> 0 ->> 'text' = 'Emagrecer' and r -> 0 -> 'sources' -> 0 ->> 'id' = 'pre');
  perform pg_temp.chk('modelo é nulo no modo demonstração', r -> 0 -> 'model' = 'null'::jsonb);
  perform pg_temp.chk('admin da clínica lê', jsonb_array_length(pg_temp.get(a1, mari)) = 1);

  -- acesso negado
  perform pg_temp.expect('Recepção não lê', '42501', format('select pg_temp.get(%L, %L)', a4, mari));
  perform pg_temp.expect('o próprio paciente não lê', '42501', format('select pg_temp.get(%L, %L)', c1, mari));
  perform pg_temp.expect('admin de outra clínica não lê', '42501', format('select pg_temp.get(%L, %L)', b1, mari));
  perform pg_temp.expect('profissional de outra clínica não lê paciente de fora', '42501', format('select pg_temp.get(%L, %L)', a3, zelia));
  perform pg_temp.expect('paciente nulo', '42501', format('select pg_temp.get(%L, null)', a3));
  perform pg_temp.expect('navegador não grava direto', '42501', format('select pg_temp.as_user(%L); insert into public.patient_ai_summaries (clinic_id, patient_id, kind, mode, content) values (%L, %L, ''retorno'', ''demo'', ''{"bullets":[]}'')', a3, ca, mari));
  perform pg_temp.expect('navegador não chama a gravação', '42501', format('select pg_temp.as_user(%L); select public.save_patient_ai_summary(%L, ''retorno'', null, null, ''demo'', null, ''{"bullets":[]}'', ''[]'')', a3, mari));

  -- regravar = atualizar (um por pedido), troca para openai guarda o modelo
  update public.patient_ai_summaries set generated_at = '2026-12-02';
  r := pg_temp.save(mari, 'pre_consulta', pc, a1, 'openai', 'gpt-4.1-mini');
  r := pg_temp.get(a1, mari);
  perform pg_temp.chk('regravar atualiza a mesma linha (um por pedido)', jsonb_array_length(r) = 1 and r -> 0 ->> 'mode' = 'openai' and r -> 0 ->> 'model' = 'gpt-4.1-mini' and r -> 0 ->> 'generated_by_name' = 'Admin A'
    and (r -> 0 ->> 'generated_at')::timestamptz > '2026-12-02'::timestamptz);
  -- outro pedido do mesmo paciente = outra linha; retorno = outra linha
  perform pg_temp.save(mari, 'pre_consulta', pc2, a3, 'demo', null);
  perform pg_temp.save(mari, 'retorno', null, a3, 'demo', null);
  perform pg_temp.save(mari, 'retorno', null, a3, 'demo', null);
  perform pg_temp.chk('um por pedido de pré-consulta e um de retorno por paciente', (select count(*) from public.patient_ai_summaries where patient_id = mari) = 3
    and jsonb_array_length(pg_temp.get(a3, mari)) = 3);
  perform pg_temp.chk('resumo de um paciente não aparece para outro', pg_temp.get(a3, paulo) = '[]'::jsonb);

  -- validações da gravação
  perform pg_temp.expect('pré-consulta exige o id do pedido', '22023/PRE_CONSULTA', format('select pg_temp.save(%L, ''pre_consulta'', null, %L, ''demo'', null)', mari, a3));
  perform pg_temp.expect('retorno não leva id de pedido', '22023/PRE_CONSULTA', format('select pg_temp.save(%L, ''retorno'', %L, %L, ''demo'', null)', mari, pc, a3));
  perform pg_temp.expect('pedido de outro paciente é recusado', '22023/PRE_CONSULTA', format('select pg_temp.save(%L, ''pre_consulta'', %L, %L, ''demo'', null)', mari, pcp, a3));
  perform pg_temp.expect('modo inválido', '22023', format('select pg_temp.save(%L, ''retorno'', null, %L, ''outro'', null)', mari, a3));
  perform pg_temp.expect('conteúdo sem tópicos', '22023/CONTENT', format('select pg_temp.save(%L, ''retorno'', null, %L, ''demo'', null, ''{"x":1}'')', mari, a3));
  perform pg_temp.expect('paciente que não existe', 'P0002', format('select pg_temp.save(%L, ''retorno'', null, %L, ''demo'', null)', gen_random_uuid(), a3));

  -- desatualizado (stale)
  update public.patient_ai_summaries set generated_at = '2026-12-05';
  update public.pre_consultas set answered_at = '2026-12-01', draft_saved_at = null where id = pc;
  update public.pre_consultas set sent_at = '2026-12-01' where id in (pc2, pcp);
  r := pg_temp.get(a3, mari);
  perform pg_temp.chk('sem novidade: nada desatualizado', not exists (select 1 from jsonb_array_elements(r) e where (e ->> 'stale')::boolean));
  update public.pre_consultas set answered_at = '2026-12-06' where id = pc;
  r := pg_temp.get(a3, mari);
  perform pg_temp.chk('paciente respondeu depois: o resumo da pré-consulta fica desatualizado (e só ele)',
    (select (e ->> 'stale')::boolean from jsonb_array_elements(r) e where e ->> 'pre_consulta_id' = pc::text)
    and not exists (select 1 from jsonb_array_elements(r) e where (e ->> 'stale')::boolean and e ->> 'pre_consulta_id' is distinct from pc::text));
  update public.pre_consultas set answered_at = '2026-12-01' where id = pc;
  insert into public.patient_documents (id, patient_id, uploaded_by_role, title, file_path) values ('00000000-0000-0000-0000-0000000000d9', mari, 'patient', 'Hemograma', 'x/y.pdf');
  insert into public.pre_consulta_files (pre_consulta_id, patient_id, document_id, created_at) values (pc2, mari, '00000000-0000-0000-0000-0000000000d9', '2026-12-07');
  r := pg_temp.get(a3, mari);
  perform pg_temp.chk('exame anexado depois deixa desatualizado', (select (e ->> 'stale')::boolean from jsonb_array_elements(r) e where e ->> 'pre_consulta_id' = pc2::text));
  -- retorno: atendimento finalizado depois (real) marca; demonstração, rascunho e anterior não
  insert into public.clinical_encounters (clinic_id, patient_id, status, is_demo, finalized_at) values
    (ca, mari, 'finalizado', true, '2026-12-08'), (ca, mari, 'rascunho', false, null), (ca, mari, 'finalizado', false, '2026-12-04');
  r := pg_temp.get(a3, mari);
  perform pg_temp.chk('retorno: demonstração, rascunho e atendimento anterior não desatualizam', not (select (e ->> 'stale')::boolean from jsonb_array_elements(r) e where e ->> 'kind' = 'retorno'));
  insert into public.clinical_encounters (clinic_id, patient_id, status, is_demo, finalized_at) values (ca, mari, 'finalizado', false, '2026-12-09');
  r := pg_temp.get(a3, mari);
  perform pg_temp.chk('retorno: atendimento real finalizado depois desatualiza', (select (e ->> 'stale')::boolean from jsonb_array_elements(r) e where e ->> 'kind' = 'retorno'));
  perform pg_temp.save(mari, 'retorno', null, a3, 'demo', null);
  update public.patient_ai_summaries set generated_at = '2026-12-10' where kind = 'retorno';
  perform pg_temp.chk('regerar tira o aviso', not (select (pg_temp.get(a3, mari) -> 0 ->> 'stale')::boolean));

  -- cascata: apagar o pedido leva o resumo dele
  delete from public.pre_consulta_files where pre_consulta_id = pc2;
  delete from public.pre_consultas where id = pc2;
  perform pg_temp.chk('apagar a pré-consulta apaga o resumo dela', not exists (select 1 from public.patient_ai_summaries where pre_consulta_id = pc2));
  -- índice único de leitura por paciente existe
  perform pg_temp.chk('índice único por paciente/tipo/pedido', exists (select 1 from pg_indexes where indexname = 'patient_ai_summaries_one'));
end $t$;

select n || '|' || case when ok then 'ok' else 'FALHA' end || '|' || name || coalesce('|' || detail, '') from tr where not ok or true order by n;
select count(*) || '|' || count(*) filter (where not ok) from tr;
rollback;
