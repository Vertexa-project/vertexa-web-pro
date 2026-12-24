-- Prova da 20261224260000. Roda num banco local com auth simulada (scripts/c3428-e11-c25-sql-proof.sh) e desfaz tudo.
\set ON_ERROR_STOP 1
create temp table r (ok boolean, t text); grant all on r to public;
create or replace function pg_temp.ck(a boolean, b text) returns void language sql as $$ insert into r values (coalesce(a, false), b) $$;
create or replace function pg_temp.fails(q text, b text) returns void language plpgsql as $$ begin execute q; insert into r values (false, b); exception when others then insert into r values (true, b); end $$;
create or replace function pg_temp.as_(p uuid) returns void language sql as $$ select set_config('test.profile', p::text, true) $$;

insert into storage.objects (bucket_id, name, metadata) values ('clinic-library', '00000000-0000-0000-0000-0000000000a1/11111111-1111-1111-1111-111111111111.pdf', '{"size": 1000}');
set role authenticated;
-- administrador da clínica A
select pg_temp.as_('00000000-0000-0000-0000-0000000000f1');
select public.booklet_profile_save('00000000-0000-0000-0000-0000000000a1', '{"professional":" Dr.  Teste ","registry":"CRM 1","qr_link":"https://a.test/x","site":""}');
select pg_temp.ck((select professional = 'Dr. Teste' and site is null and qr_link = 'https://a.test/x' and registry = 'CRM 1' from public.clinic_booklet_profile), 'dados salvos e limpos, cada um no seu campo');
select pg_temp.fails($$select public.booklet_profile_save('00000000-0000-0000-0000-0000000000a1', '{"qr_link":"javascript:alert(1)"}')$$, 'QR só https');
select pg_temp.fails($$select public.booklet_profile_save('00000000-0000-0000-0000-0000000000b1', '{}')$$, 'não grava em outra clínica');
select public.clinic_library_doc_add('00000000-0000-0000-0000-0000000000a1', 'Orientações', 'orientacao', '00000000-0000-0000-0000-0000000000a1/11111111-1111-1111-1111-111111111111.pdf', 3) as d \gset
select pg_temp.ck((select file_size_bytes = 1000 and pages = 3 from public.clinic_library_docs), 'documento na biblioteca');
select pg_temp.fails($$select public.clinic_library_doc_add('00000000-0000-0000-0000-0000000000a1', 'X falso', 'outro', '00000000-0000-0000-0000-0000000000a1/22222222-2222-2222-2222-222222222222.pdf', 1)$$, 'arquivo que não subiu é recusado');
select pg_temp.fails($$insert into public.clinic_library_docs (clinic_id,title,category,file_path,file_size_bytes,pages) values ('00000000-0000-0000-0000-0000000000a1','xx','outro','00000000-0000-0000-0000-0000000000a1/x',1,1)$$, 'tabela só pela função');
select pg_temp.ck((select count(*) = 1 from storage.objects), 'admin lê o arquivo');
-- cartilha
select content -> 'secoes' as s from public.guide_library_models \gset
select public.guide_library_customize('00000000-0000-0000-0000-0000000000a1', 'ic_coracao_em_equilibrio', jsonb_set(:'s'::jsonb, '{1,dados,intro}', '"Texto da clínica."'));
select pg_temp.ck((select count(*) = 1 and min(content #>> '{secoes,1,dados,intro}') = 'Texto da clínica.' and bool_and(content ? 'personalizado') from public.guide_library_models where active), 'versão personalizada ativa e marcada');
select pg_temp.ck((select count(*) = 2 from public.guide_library_models), 'a original fica');
select public.guide_library_customize('00000000-0000-0000-0000-0000000000a1', 'ic_coracao_em_equilibrio', jsonb_set(:'s'::jsonb, '{1,dados,intro}', '"Segunda."'));
select pg_temp.ck((select count(*) = 3 and count(*) filter (where active) = 1 from public.guide_library_models), 'segunda edição');
select pg_temp.fails(format($$select public.guide_library_customize('00000000-0000-0000-0000-0000000000a1', 'ic_coracao_em_equilibrio', %L)$$, jsonb_set(:'s'::jsonb, '{1,dados,intro}', to_jsonb(repeat('a', 400)))), 'texto longo demais é recusado');
select pg_temp.fails(format($$select public.guide_library_customize('00000000-0000-0000-0000-0000000000a1', 'ic_coracao_em_equilibrio', %L)$$, jsonb_set(:'s'::jsonb, '{1,dados,intro}', '" "')), 'texto em branco é recusado');
select pg_temp.fails(format($$select public.guide_library_customize('00000000-0000-0000-0000-0000000000a1', 'ic_coracao_em_equilibrio', %L)$$, jsonb_set(:'s'::jsonb, '{16,dados,referencias}', '"Outra"')), 'referência não muda');
select pg_temp.fails(format($$select public.guide_library_customize('00000000-0000-0000-0000-0000000000a1', 'ic_coracao_em_equilibrio', %L)$$, (:'s'::jsonb) - 3), 'página não some');
select public.guide_library_restore('00000000-0000-0000-0000-0000000000a1', 'ic_coracao_em_equilibrio');
select pg_temp.ck((select count(*) = 1 and bool_and(not content ? 'personalizado') from public.guide_library_models where active), 'volta ao original');
-- profissional clínico da A: usa, não muda
select pg_temp.as_('00000000-0000-0000-0000-0000000000f2');
select pg_temp.ck((select count(*) = 1 from public.clinic_library_docs) and (select count(*) = 1 from storage.objects) and (select count(*) = 1 from public.clinic_booklet_profile), 'profissional vê a biblioteca');
select pg_temp.fails($$select public.booklet_profile_save('00000000-0000-0000-0000-0000000000a1', '{}')$$, 'profissional não muda os dados');
select pg_temp.fails(format('select public.clinic_library_doc_archive(%L, true)', :'d'), 'profissional não arquiva');
select pg_temp.fails($$select public.guide_library_restore('00000000-0000-0000-0000-0000000000a1', 'ic_coracao_em_equilibrio')$$, 'profissional não muda a cartilha');
select pg_temp.fails($$insert into storage.objects (bucket_id, name) values ('clinic-library', '00000000-0000-0000-0000-0000000000a1/33333333-3333-3333-3333-333333333333.pdf')$$, 'profissional não sobe arquivo');
-- Recepção da A e administrador da B: não veem
select pg_temp.as_('00000000-0000-0000-0000-0000000000f3');
select pg_temp.ck((select count(*) = 0 from public.clinic_library_docs) and (select count(*) = 0 from storage.objects) and (select count(*) = 0 from public.clinic_booklet_profile) and (select count(*) = 0 from public.guide_library_models), 'Recepção não vê');
select pg_temp.as_('00000000-0000-0000-0000-0000000000f4');
select pg_temp.ck((select count(*) = 0 from public.clinic_library_docs) and (select count(*) = 0 from storage.objects) and (select count(*) = 0 from public.clinic_booklet_profile) and (select count(*) = 0 from public.guide_library_models), 'outra clínica não vê');
select pg_temp.fails(format('select public.clinic_library_doc_archive(%L, true)', :'d'), 'outra clínica não arquiva');
select pg_temp.fails($$insert into storage.objects (bucket_id, name) values ('clinic-library', '00000000-0000-0000-0000-0000000000a1/44444444-4444-4444-4444-444444444444.pdf')$$, 'outra clínica não sobe na pasta da A');
insert into storage.objects (bucket_id, name) values ('clinic-library', '00000000-0000-0000-0000-0000000000b1/55555555-5555-5555-5555-555555555555.pdf');
select pg_temp.ck(true, 'administrador da B sobe na pasta da B');
-- arquivar e restaurar
select pg_temp.as_('00000000-0000-0000-0000-0000000000f1');
select public.clinic_library_doc_archive(:'d', true);
select pg_temp.ck((select archived_at is not null from public.clinic_library_docs), 'arquiva');
select public.clinic_library_doc_archive(:'d', false);
select pg_temp.ck((select archived_at is null from public.clinic_library_docs), 'restaura');
reset role;
select pg_temp.ck(not has_function_privilege('anon', 'public.booklet_profile_save(uuid,jsonb)', 'execute') and not has_table_privilege('anon', 'public.clinic_library_docs', 'select') and not (select public from storage.buckets where id = 'clinic-library'), 'nada aberto sem login');
select 'FALHA: ' || t from r where not ok;
select 'FIM|' || count(*) || '|' || count(*) filter (where not ok) from r;
