-- Prova SQL do cartão #3017 E4: avisos da clínica (clinic_announcements) para a aba Novidades do app. Postgres LOCAL descartável: scripts/c3017-e4-sql-proof.sh.
-- Fixture (stubs E1..E4 do 2280): clínica QA (aa04): d1 admin, d2 clínico, d3 Recepção, d4 Financeiro, d5 Gestor; Ana c1 e Bia c2 pacientes · clínica B (cb01): Zé c3, sem equipe · clínica C (cc01): d6 clínico, Cris c4 e Dani d7 pacientes.
begin;
create temp table tr (n serial, name text, ok boolean, detail text);
grant all on tr to authenticated, anon; grant usage, select on sequence tr_n_seq to authenticated, anon;
create function pg_temp.chk(p_name text, p_ok boolean, p_detail text default null) returns void language sql as
$$ insert into tr(name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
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
  insert into tr(name, ok, detail) values (p_name, v_state = split_part(p_state, '/', 1) and (position('/' in p_state) = 0 or coalesce(v_hint, '') = split_part(p_state, '/', 2)),
    v_state || ' ' || coalesce(v_hint, '') || ' ' || v_msg);
end $$;
-- consulta como dono (paciente com RLS não enxerga o que o teste quer conferir)

create function pg_temp.q(p_sql text) returns text language plpgsql security definer as $$ declare r text; begin execute p_sql into r; return r; end $$;
create function pg_temp.as_q(p_prof uuid, p_sql text) returns text language plpgsql as $$
declare r text;
begin perform pg_temp.as_user(p_prof); execute p_sql into r; perform pg_temp.su(); return r; end $$;
grant execute on function pg_temp.q(text), pg_temp.as_q(uuid, text) to public;

do $t$
declare
  qa uuid := '0772a4aa-bf03-482b-8512-ea6557f06a04'; cb uuid := '00000000-0000-0000-0000-00000000cb01'; cc uuid := '00000000-0000-0000-0000-00000000cc01';
  ana uuid := '00000000-0000-0000-0000-0000000000c1'; ze uuid := '00000000-0000-0000-0000-0000000000c3'; cris uuid := '00000000-0000-0000-0000-0000000000c4';
  adm uuid := '00000000-0000-0000-0000-0000000000d1'; pro uuid := '00000000-0000-0000-0000-0000000000d2'; rec uuid := '00000000-0000-0000-0000-0000000000d3';
  fin uuid := '00000000-0000-0000-0000-0000000000d4'; ges uuid := '00000000-0000-0000-0000-0000000000d5'; proc uuid := '00000000-0000-0000-0000-0000000000d6'; dani uuid := '00000000-0000-0000-0000-0000000000d7';
  a_adm uuid; a_pro uuid; a_ges uuid; a_c uuid; a_old uuid; a_fut uuid; a_arq uuid; n int; autor uuid;
begin
  -- A. quem publica
  perform pg_temp.as_user(adm); insert into public.clinic_announcements (clinic_id, title, body, pinned) values (qa, '  Horário de Natal  ', 'Atendemos até 23/12.', true) returning id into a_adm; perform pg_temp.su();
  perform pg_temp.chk('A1 admin da clínica publica aviso (título e texto sem espaços nas pontas, autor = ele)', (select title = 'Horário de Natal' and author_profile_id = adm from public.clinic_announcements where id = a_adm), null);
  perform pg_temp.as_user(pro); insert into public.clinic_announcements (clinic_id, title, body) values (qa, 'Aula aberta', 'Sábado, 9h.') returning id into a_pro; perform pg_temp.su();
  perform pg_temp.chk('A2 profissional clínico publica', a_pro is not null, null);
  perform pg_temp.as_user(ges); insert into public.clinic_announcements (clinic_id, title, body) values (qa, 'Novo ciclo de metas', 'Começa segunda.') returning id into a_ges; perform pg_temp.su();
  perform pg_temp.chk('A3 gestor publica', a_ges is not null, null);
  perform pg_temp.as_user(rec); perform pg_temp.expect('A4 Recepção NÃO publica (mesmo padrão da moderação do mural)', '42501', format('insert into public.clinic_announcements (clinic_id, title, body) values (%L, ''x'', ''y'')', qa)); perform pg_temp.su();
  perform pg_temp.as_user(fin); perform pg_temp.expect('A5 Financeiro NÃO publica', '42501', format('insert into public.clinic_announcements (clinic_id, title, body) values (%L, ''x'', ''y'')', qa)); perform pg_temp.su();
  perform pg_temp.as_user(ana); perform pg_temp.expect('A6 paciente NÃO publica', '42501', format('insert into public.clinic_announcements (clinic_id, title, body) values (%L, ''x'', ''y'')', qa)); perform pg_temp.su();
  perform pg_temp.as_user(proc); perform pg_temp.expect('A7 profissional de OUTRA clínica (C) não publica na QA', '42501', format('insert into public.clinic_announcements (clinic_id, title, body) values (%L, ''x'', ''y'')', qa));
  insert into public.clinic_announcements (clinic_id, title, body) values (cc, 'Aviso da C', 'Só da clínica C.') returning id into a_c; perform pg_temp.su();
  perform pg_temp.chk('A8 profissional da C publica na própria C', a_c is not null, null);
  perform pg_temp.as_user(adm); perform pg_temp.expect('A9 admin da QA não publica na C', '42501', format('insert into public.clinic_announcements (clinic_id, title, body) values (%L, ''x'', ''y'')', cc)); perform pg_temp.su();
  perform pg_temp.as_user(adm);
  perform pg_temp.expect('A10 não dá para publicar como outro autor (coluna fora do grant)', '42501', format('insert into public.clinic_announcements (clinic_id, title, body, author_profile_id) values (%L, ''x'', ''y'', %L)', qa, pro));
  perform pg_temp.su();

  -- B. validações do banco
  perform pg_temp.as_user(adm);
  perform pg_temp.expect('B1 título vazio recusado', '23514', format('insert into public.clinic_announcements (clinic_id, title, body) values (%L, ''   '', ''y'')', qa));
  perform pg_temp.expect('B2 título de 121 letras recusado', '23514', format('insert into public.clinic_announcements (clinic_id, title, body) values (%L, repeat(''a'', 121), ''y'')', qa));
  perform pg_temp.expect('B3 título de 120 letras aceito', null, format('insert into public.clinic_announcements (clinic_id, title, body) values (%L, repeat(''a'', 120), ''y'')', qa));
  perform pg_temp.expect('B4 texto de 2001 letras recusado', '23514', format('insert into public.clinic_announcements (clinic_id, title, body) values (%L, ''t'', repeat(''a'', 2001))', qa));
  perform pg_temp.expect('B5 texto de 2000 letras aceito', null, format('insert into public.clinic_announcements (clinic_id, title, body) values (%L, ''t'', repeat(''a'', 2000))', qa));
  perform pg_temp.expect('B6 texto vazio recusado', '23514', format('insert into public.clinic_announcements (clinic_id, title, body) values (%L, ''t'', '''')', qa));
  perform pg_temp.su();
  delete from public.clinic_announcements where clinic_id = qa and (title = repeat('a', 120) or title = 't');

  -- C. quem lê
  perform pg_temp.as_user(ana);
  perform pg_temp.chk('C1 paciente da QA lê os 3 avisos da QA', (select count(*) from public.clinic_announcements) = 3, (select count(*)::text from public.clinic_announcements));
  perform pg_temp.chk('C2 paciente da QA não lê o aviso da C', not exists (select 1 from public.clinic_announcements where id = a_c), null);
  perform pg_temp.chk('C3 só avisos da própria clínica', (select count(*) from public.clinic_announcements where clinic_id <> qa) = 0, null);
  perform pg_temp.su();
  perform pg_temp.as_user(cris);
  perform pg_temp.chk('C4 paciente da C lê só o da C', (select count(*) from public.clinic_announcements) = 1 and exists (select 1 from public.clinic_announcements where id = a_c), null);
  perform pg_temp.su();
  perform pg_temp.as_user(ze);
  perform pg_temp.chk('C5 paciente da clínica B (sem avisos) lê 0', (select count(*) from public.clinic_announcements) = 0, null);
  perform pg_temp.su();
  perform pg_temp.as_user(adm);
  perform pg_temp.chk('C6 equipe da QA lê os da QA e nenhum da C', (select count(*) from public.clinic_announcements where clinic_id = qa) = 3 and (select count(*) from public.clinic_announcements where clinic_id = cc) = 0, null);
  perform pg_temp.su();
  perform pg_temp.as_user(rec);
  perform pg_temp.chk('C7 Recepção não lê a tabela pelo painel (não gerencia)', (select count(*) from public.clinic_announcements) = 0, null);
  perform pg_temp.su();
  perform pg_temp.as_user(proc);
  perform pg_temp.chk('C8 equipe da C lê só o da C', (select count(*) from public.clinic_announcements) = 1, null);
  perform pg_temp.su();
  perform pg_temp.as_user(dani);
  perform pg_temp.chk('C9 sem JWT de paciente da QA: outra paciente da C também só lê o da C', (select count(*) from public.clinic_announcements) = 1, null);
  perform pg_temp.su();
  -- sem login
  perform set_config('request.jwt.claims', '', true);
  perform pg_temp.expect('C10 anônimo não lê', '42501', 'set local role anon; select count(*) from public.clinic_announcements');
  perform pg_temp.su();

  -- D. agendado e arquivado somem para o paciente, a equipe segue vendo
  perform pg_temp.as_user(adm);
  insert into public.clinic_announcements (clinic_id, title, body, published_at) values (qa, 'Agendado', 'Amanhã.', now() + interval '1 day') returning id into a_fut;
  update public.clinic_announcements set archived_at = now() where id = a_pro;
  perform pg_temp.su();
  perform pg_temp.as_user(ana);
  perform pg_temp.chk('D1 paciente não vê aviso agendado para o futuro', not exists (select 1 from public.clinic_announcements where id = a_fut), null);
  perform pg_temp.chk('D2 paciente não vê aviso arquivado', not exists (select 1 from public.clinic_announcements where id = a_pro), null);
  perform pg_temp.chk('D3 restam 2 para a paciente', (select count(*) from public.clinic_announcements) = 2, (select count(*)::text from public.clinic_announcements));
  perform pg_temp.su();
  perform pg_temp.as_user(adm);
  perform pg_temp.chk('D4 equipe vê os arquivados e agendados', (select count(*) from public.clinic_announcements where clinic_id = qa and (archived_at is not null or published_at > now())) = 2, null);
  perform pg_temp.su();

  -- E. editar, fixar, arquivar e desarquivar
  perform pg_temp.as_user(ges);
  update public.clinic_announcements set title = 'Novo ciclo de metas!', pinned = true where id = a_ges;
  perform pg_temp.chk('E1 gestor edita e fixa (autor continua o original)', (select title = 'Novo ciclo de metas!' and pinned and author_profile_id = ges from public.clinic_announcements where id = a_ges), null);
  update public.clinic_announcements set archived_at = null where id = a_pro;
  perform pg_temp.chk('E2 desarquivar traz de volta', (select archived_at is null from public.clinic_announcements where id = a_pro), null);
  perform pg_temp.expect('E3 não troca a clínica do aviso', '42501', format('update public.clinic_announcements set clinic_id = %L where id = %L', cc, a_ges));
  perform pg_temp.expect('E4 não reescreve o autor (coluna fora do grant)', '42501', format('update public.clinic_announcements set author_profile_id = %L where id = %L', pro, a_ges));
  perform pg_temp.expect('E5 equipe não apaga (arquivar é o caminho)', '42501', format('delete from public.clinic_announcements where id = %L', a_ges));
  perform pg_temp.as_user(ges); perform pg_temp.expect('E6 título de 121 letras recusado também na edição', '23514', format('update public.clinic_announcements set title = repeat(''a'', 121) where id = %L', a_ges)); perform pg_temp.su();
  perform pg_temp.su();
  perform pg_temp.as_user(proc);
  update public.clinic_announcements set title = 'invadiu' where id = a_adm;
  get diagnostics n = row_count;
  perform pg_temp.chk('E7 profissional da C não edita aviso da QA (0 linhas)', n = 0, n::text);
  perform pg_temp.su();
  perform pg_temp.as_user(rec);
  update public.clinic_announcements set archived_at = now() where id = a_adm;
  get diagnostics n = row_count;
  perform pg_temp.chk('E8 Recepção não arquiva (0 linhas)', n = 0, n::text);
  perform pg_temp.su();
  perform pg_temp.as_user(ana);
  update public.clinic_announcements set archived_at = now() where id = a_adm;
  get diagnostics n = row_count;
  perform pg_temp.chk('E9 paciente não arquiva nem edita (0 linhas)', n = 0, n::text);
  perform pg_temp.su();
  perform pg_temp.chk('E10 nada mudou nos avisos da QA pelos intrusos', (select title = 'Horário de Natal' and archived_at is null from public.clinic_announcements where id = a_adm), null);

  -- F. clínica suspensa: o paciente deixa de ler
  update public.clinics set status = 'suspended' where id = qa;
  perform pg_temp.as_user(ana);
  perform pg_temp.chk('F1 clínica suspensa: paciente não lê avisos', (select count(*) from public.clinic_announcements) = 0, null);
  perform pg_temp.su();
  update public.clinics set status = 'active' where id = qa;

  -- G. ordem e índice
  perform pg_temp.chk('G1 índice (clinic_id, published_at desc) existe', exists (select 1 from pg_indexes where tablename = 'clinic_announcements' and indexdef ilike '%(clinic_id, published_at desc)%'), null);
  perform pg_temp.chk('G2 RLS ligada e anon sem acesso', (select relrowsecurity from pg_class where oid = 'public.clinic_announcements'::regclass) and not has_table_privilege('anon', 'public.clinic_announcements', 'select'), null);
  perform pg_temp.as_user(ana);
  perform pg_temp.chk('G3 fixados primeiro, depois mais novos', (select array_agg(pinned order by pinned desc, published_at desc, id) from public.clinic_announcements) = array[true, true, false] and (select title from public.clinic_announcements order by pinned desc, published_at desc, id offset 2 limit 1) = 'Aula aberta', null);
  perform pg_temp.su();
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
