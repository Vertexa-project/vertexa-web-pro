-- Prova SQL da Entrega 5 do cartão 2055 (Quadro #2055): modelos de prontuário — institucional e pessoal, por especialidade e tipo, campos estruturados, versão preservada
-- (editar o modelo não muda o prontuário feito), padrão por especialidade/tipo, arquivar em vez de apagar o usado, retorno que reaproveita SÓ relato marcado (nunca achado, hipótese,
-- plano/conduta), isolamento entre clínicas e Recepção/Financeiro/Gestor sem prontuário. Postgres LOCAL descartável.
-- Uso: scripts/c2055-e5-sql-proof.sh. Fixture: local_stub.sql + c2055_e5_stub.sql (clínica A: admin QA, Financeiro, Recepção, Bia (médica), Gestor, nutricionista; Mariana; clínica B: admin B).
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
  execute 'reset role';
end $$;
-- consulta como dono do banco (vê tudo)
create function pg_temp.q(p_sql text) returns text language plpgsql security definer as $$ declare r text; begin execute p_sql into r; return r; end $$;
-- executa como o usuário e devolve o resultado (1 coluna) como texto; volta a ser dono depois
create function pg_temp.as_q(p_prof uuid, p_sql text) returns text language plpgsql as $$
declare r text;
begin perform pg_temp.as_user(p_prof); execute p_sql into r; perform pg_temp.su(); return r; end $$;
grant execute on function pg_temp.chk(text, boolean, text), pg_temp.as_user(uuid), pg_temp.su(), pg_temp.expect(text, text, text), pg_temp.q(text), pg_temp.as_q(uuid, text) to public;

-- salvar modelo como o usuário (p_id nulo = criar)
create function pg_temp.sv(p_prof uuid, p_id uuid, p_scope text, p_name text, p_kind text, p_disc text, p_sections jsonb) returns uuid language plpgsql as $$
declare r uuid; begin perform pg_temp.as_user(p_prof); r := public.clinical_template_save(p_id, p_scope, p_name, null, p_disc, p_kind, p_sections); perform pg_temp.su(); return r; end $$;
create function pg_temp.start(p_prof uuid, p_pat uuid, p_tpl uuid default null, p_kind text default null, p_blank boolean default false, p_reuse boolean default false) returns uuid language plpgsql as $$
declare r uuid; begin perform pg_temp.as_user(p_prof); r := public.clinical_start_encounter(p_pat, p_tpl, p_kind, p_blank, p_reuse); perform pg_temp.su(); return r; end $$;
create function pg_temp.opts(p_prof uuid, p_pat uuid) returns jsonb language plpgsql as $$
declare r jsonb; begin perform pg_temp.as_user(p_prof); r := public.clinical_start_options(p_pat); perform pg_temp.su(); return r; end $$;
create function pg_temp.tplcount(p_prof uuid, p_id uuid) returns bigint language plpgsql as $$
declare r bigint; begin perform pg_temp.as_user(p_prof); select count(*) into r from public.clinical_template_list(true) l where l.id = p_id; perform pg_temp.su(); return r; end $$;
create function pg_temp.dup(p_prof uuid, p_id uuid, p_scope text, p_name text default null) returns uuid language plpgsql as $$
declare r uuid; begin perform pg_temp.as_user(p_prof); r := public.clinical_template_duplicate(p_id, p_scope, p_name); perform pg_temp.su(); return r; end $$;
create function pg_temp.rec(p_enc uuid) returns jsonb language sql as $$ select fields from public.clinical_records where encounter_id = p_enc $$;
create function pg_temp.keys(p_enc uuid) returns text language sql as $$ select coalesce(string_agg(k, ',' order by k), '') from public.clinical_records r, jsonb_object_keys(r.fields) k where r.encounter_id = p_enc $$;
grant execute on function pg_temp.sv(uuid, uuid, text, text, text, text, jsonb), pg_temp.start(uuid, uuid, uuid, text, boolean, boolean), pg_temp.opts(uuid, uuid), pg_temp.tplcount(uuid, uuid),
  pg_temp.rec(uuid), pg_temp.keys(uuid), pg_temp.dup(uuid, uuid, text, text) to public;

do $t$ declare
  adm uuid := 'b6f0fb90-7e8b-4116-a9c0-fdf7b33f6e8e'; fin uuid := '00000000-0000-0000-0000-0000000000a3'; rcp uuid := '00000000-0000-0000-0000-0000000000a4';
  bia uuid := '00000000-0000-0000-0000-0000000000a5'; ges uuid := '00000000-0000-0000-0000-0000000000a6'; nut uuid := '00000000-0000-0000-0000-0000000000a7';
  admb uuid := '00000000-0000-0000-0000-0000000000a2'; mar uuid := '00000000-0000-0000-0000-0000000000a1';
  pat uuid := 'cc2a636b-aec9-4132-afe7-475d293d67de'; patb uuid := '00000000-0000-0000-0000-0000000000e3';
  p2 uuid := '00000000-0000-0000-0000-0000000000e4'; p3 uuid := '00000000-0000-0000-0000-0000000000e5';
  clinic uuid := '0772a4aa-bf03-482b-8512-ea6557f06a04';
  s1 jsonb := $j$[{"id":"historia","title":"Histórico","fields":[
      {"id":"doencas","label":"Doenças","type":"text","nature":"relato","reuse":true},
      {"id":"medicacoes","label":"Medicações em uso","type":"text","nature":"relato","reuse":true},
      {"id":"queixa","label":"Queixa de hoje","type":"text","nature":"relato","reuse":false}]},
    {"id":"exame","title":"Exame","fields":[
      {"id":"peso","label":"Peso","type":"number","unit":"kg","nature":"achado"},
      {"id":"fuma","label":"Fuma?","type":"yesno","nature":"relato"},
      {"id":"tipo","label":"Tipo","type":"choice","options":["A","B"],"nature":"relato"}]},
    {"id":"conduta","title":"Conduta","fields":[{"id":"plano","label":"Plano","nature":"plano"}]}]$j$;
  i1 uuid; i2 uuid; ib uuid; p1 uuid; p1b uuid; pb2 uuid; p3t uuid; dup uuid; dup2 uuid; dup3 uuid; tx uuid; ty uuid;
  e1 uuid; e2 uuid; e3 uuid; e4 uuid; e5 uuid; e6 uuid; ef uuid; eb uuid; eold uuid; epd uuid; ex1 uuid;
  r jsonb; r2 jsonb; n int; n2 int; ms numeric; t0 timestamptz; v_txt text; fa timestamptz;
begin
  insert into public.patients (id, profile_id, clinic_id) values (p2, null, clinic), (p3, null, clinic);
  insert into public.professional_patient_links (professional_id, patient_id) values
    ('00000000-0000-0000-0000-0000000000f7', p2), ('8bed7723-e1b3-4188-b3a4-575911fea3fa', p2), ('00000000-0000-0000-0000-0000000000f7', p3), ('8bed7723-e1b3-4188-b3a4-575911fea3fa', p3);
  -- ═════════ A. Sementes: o padrão de 13/11 virou o institucional "Padrão Vertexa" + um Retorno padrão
  perform pg_temp.chk('A1 há um padrão da Vertexa para consulta inicial e um para retorno (clínica nula, institucional)',
    (select count(*) from public.clinical_templates where clinic_id is null and is_default and archived_at is null and scope = 'institutional') = 2
    and (select count(*) from public.clinical_templates where clinic_id is null and is_default and kind = 'inicial') = 1
    and (select count(*) from public.clinical_templates where clinic_id is null and is_default and kind = 'retorno') = 1, null);
  perform pg_temp.chk('A2 o modelo do 13/11 segue com as 16 seções e a seção de sistema; o antigo v1 foi arquivado e nunca é padrão',
    (select jsonb_array_length(sections) from public.clinical_templates where clinic_id is null and version = 2 and name like 'Prontuário padrão Vertexa%') = 16
    and (select archived_at is not null and not is_default from public.clinical_templates where clinic_id is null and version = 1 and name like 'Consulta de emagrecimento%'), null);
  perform pg_temp.chk('A3 retorno semente: peso é número em kg e é achado; doenças e medicações em uso são reaproveitáveis',
    (select (f ->> 'type') = 'number' and (f ->> 'unit') = 'kg' and (f ->> 'nature') = 'achado' and (f -> 'reuse') = 'false'::jsonb
       from public.clinical_templates t, jsonb_array_elements(t.sections) s, jsonb_array_elements(s -> 'fields') f
      where t.clinic_id is null and t.kind = 'retorno' and (s ->> 'id') = 'exame_fisico' and (f ->> 'id') = 'peso')
    and (select count(*) from public.clinical_templates t, jsonb_array_elements(t.sections) s, jsonb_array_elements(s -> 'fields') f
          where t.clinic_id is null and t.kind = 'retorno' and (f -> 'reuse') = 'true'::jsonb and (s ->> 'id') in ('antecedentes_pessoais', 'medicacoes')) = 6, null);
  perform pg_temp.chk('A4 no retorno semente nenhum achado, hipótese ou plano é reaproveitável',
    (select count(*) from public.clinical_templates t, jsonb_array_elements(t.sections) s, jsonb_array_elements(s -> 'fields') f
      where t.clinic_id is null and (f -> 'reuse') = 'true'::jsonb and (f ->> 'nature') <> 'relato') = 0
    and (select count(*) from public.clinical_templates t, jsonb_array_elements(t.sections) s, jsonb_array_elements(s -> 'fields') f
          where t.clinic_id is null and t.kind = 'retorno' and (s ->> 'id') in ('exame_fisico', 'exames_trazidos', 'avaliacao', 'conduta', 'combinados', 'retorno') and (f -> 'reuse') = 'true'::jsonb) = 0, null);
  perform pg_temp.chk('A5 toda versão atual de modelo tem a linha na tabela de versões',
    not exists (select 1 from public.clinical_templates t where not exists (select 1 from public.clinical_template_versions v where v.template_id = t.id and v.version = t.version)), null);
  perform pg_temp.expect('A6 dois padrões no mesmo lugar (Vertexa, inicial, sem especialidade) são recusados pelo banco', '23505',
    $$insert into public.clinical_templates (clinic_id, scope, name, kind, is_default, sections) values (null, 'institutional', 'Outro padrão', 'inicial', true, '[]')$$);

  -- ═════════ B. Quem vê modelo: Recepção/Financeiro/paciente nada; Gestor e equipe clínica veem o institucional
  perform pg_temp.chk('B1 admin da clínica vê os 2 padrões da Vertexa e o v1 arquivado só quando pedido',
    pg_temp.as_q(adm, 'select count(*)::text from public.clinical_template_list(false)')::int = 2
    and pg_temp.as_q(adm, 'select count(*)::text from public.clinical_template_list(true)')::int = 3, null);
  perform pg_temp.chk('B2 Recepção e Financeiro não veem nenhum modelo (lista e tabela)',
    pg_temp.as_q(rcp, 'select count(*)::text from public.clinical_template_list(true)')::int = 0 and pg_temp.as_q(fin, 'select count(*)::text from public.clinical_template_list(true)')::int = 0
    and pg_temp.as_q(rcp, 'select count(*)::text from public.clinical_templates')::int = 0 and pg_temp.as_q(fin, 'select count(*)::text from public.clinical_templates')::int = 0, null);
  perform pg_temp.chk('B3 a própria paciente também não vê modelo',
    pg_temp.as_q(mar, 'select count(*)::text from public.clinical_templates')::int = 0 and pg_temp.as_q(mar, 'select count(*)::text from public.clinical_template_list(true)')::int = 0, null);
  perform pg_temp.chk('B4 Gestor, médica e nutricionista veem os padrões da Vertexa',
    pg_temp.as_q(ges, 'select count(*)::text from public.clinical_template_list(false)')::int = 2 and pg_temp.as_q(bia, 'select count(*)::text from public.clinical_template_list(false)')::int = 2
    and pg_temp.as_q(nut, 'select count(*)::text from public.clinical_template_list(false)')::int = 2, null);

  -- ═════════ C. Criar: institucional = admin e Gestor; pessoal = só o profissional clínico
  i1 := pg_temp.sv(adm, null, 'institutional', 'Consulta inicial da clínica', 'inicial', null, s1);
  i2 := pg_temp.sv(ges, null, 'institutional', 'Retorno da nutrição', 'retorno', 'nutricionista', s1);
  perform pg_temp.chk('C1 admin e Gestor criam modelo institucional (versão 1, não padrão)',
    (select version = 1 and not is_default and scope = 'institutional' and clinic_id = clinic and owner_professional_id is null from public.clinical_templates where id = i1)
    and (select scope = 'institutional' and discipline = 'nutricionista' and kind = 'retorno' from public.clinical_templates where id = i2), null);
  perform pg_temp.expect('C2 médica comum não cria institucional', '42501', format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L)', bia, 'institutional', 'X', 'inicial', s1));
  perform pg_temp.expect('C3 nutricionista comum não cria institucional', '42501', format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L)', nut, 'institutional', 'X', 'inicial', s1));
  perform pg_temp.expect('C4 Recepção não cria institucional', '42501', format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L)', rcp, 'institutional', 'X', 'inicial', s1));
  perform pg_temp.expect('C5 Recepção não cria pessoal', '42501', format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L)', rcp, 'personal', 'X', 'inicial', s1));
  perform pg_temp.expect('C6 Financeiro não cria institucional', '42501', format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L)', fin, 'institutional', 'X', 'inicial', s1));
  perform pg_temp.expect('C7 Financeiro não cria pessoal', '42501', format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L)', fin, 'personal', 'X', 'inicial', s1));
  perform pg_temp.expect('C8 Gestor não cria pessoal (não é profissional clínico)', '42501', format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L)', ges, 'personal', 'X', 'inicial', s1));
  perform pg_temp.expect('C9 paciente não cria modelo', '42501', format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L)', mar, 'personal', 'X', 'inicial', s1));
  p1 := pg_temp.sv(nut, null, 'personal', 'Minha primeira consulta', 'inicial', 'nutricionista', s1);
  pb2 := pg_temp.sv(bia, null, 'personal', 'Primeira consulta da Bia', 'inicial', 'medico', s1);
  ib := pg_temp.sv(admb, null, 'institutional', 'Modelo da clínica B', 'inicial', null, s1);
  perform pg_temp.chk('C10 nutricionista e médica criam modelo pessoal (dono = o próprio profissional)',
    (select owner_professional_id = '00000000-0000-0000-0000-0000000000f7' and scope = 'personal' and clinic_id = clinic from public.clinical_templates where id = p1)
    and (select owner_professional_id = '8bed7723-e1b3-4188-b3a4-575911fea3fa' from public.clinical_templates where id = pb2), null);
  perform pg_temp.chk('C11 pessoal só o dono vê: nem o admin, nem o Gestor, nem a outra profissional, nem outra clínica',
    pg_temp.tplcount(nut, p1) = 1 and pg_temp.tplcount(adm, p1) = 0 and pg_temp.tplcount(ges, p1) = 0 and pg_temp.tplcount(bia, p1) = 0 and pg_temp.tplcount(admb, p1) = 0
    and pg_temp.tplcount(rcp, p1) = 0 and pg_temp.tplcount(fin, p1) = 0, null);
  perform pg_temp.chk('C12 o mesmo na tabela direta (RLS): admin e Gestor leem 0 linhas do pessoal; o dono lê 1',
    pg_temp.as_q(adm, format('select count(*)::text from public.clinical_templates where id = %L', p1))::int = 0
    and pg_temp.as_q(ges, format('select count(*)::text from public.clinical_templates where id = %L', p1))::int = 0
    and pg_temp.as_q(nut, format('select count(*)::text from public.clinical_templates where id = %L', p1))::int = 1, null);
  perform pg_temp.chk('C13 institucional: admin, Gestor, nutricionista e médica veem; Recepção/Financeiro não; clínica B não',
    pg_temp.tplcount(adm, i1) = 1 and pg_temp.tplcount(ges, i1) = 1 and pg_temp.tplcount(nut, i1) = 1 and pg_temp.tplcount(bia, i1) = 1
    and pg_temp.tplcount(rcp, i1) = 0 and pg_temp.tplcount(fin, i1) = 0 and pg_temp.tplcount(admb, i1) = 0 and pg_temp.tplcount(adm, ib) = 0 and pg_temp.tplcount(admb, ib) = 1
    and pg_temp.as_q(admb, format('select count(*)::text from public.clinical_templates where id = %L', i1))::int = 0
    and pg_temp.as_q(adm, format('select count(*)::text from public.clinical_templates where id = %L', ib))::int = 0
    and pg_temp.as_q(rcp, format('select count(*)::text from public.clinical_templates where id = %L', i1))::int = 0, null);
  perform pg_temp.chk('C14 pode editar: admin e Gestor no institucional sim; médica não',
    pg_temp.as_q(adm, format('select can_edit::text from public.clinical_template_list(true) where id = %L', i1)) = 'true'
    and pg_temp.as_q(ges, format('select can_edit::text from public.clinical_template_list(true) where id = %L', i1)) = 'true'
    and pg_temp.as_q(bia, format('select can_edit::text from public.clinical_template_list(true) where id = %L', i1)) = 'false'
    and pg_temp.as_q(rcp, format('select count(*)::text from public.clinical_template_list(true) where id = %L', i1)) = '0', null);
  perform pg_temp.chk('C15 Padrão Vertexa não é editável por ninguém (can_edit falso para admin)',
    pg_temp.as_q(adm, $$select count(*)::text from public.clinical_template_list(true) where origin = 'plataforma' and can_edit$$)::int = 0, null);

  -- ═════════ D. Campos: tipos, natureza, "reaproveitar" só para relato; nada que o navegador mande passa sem validar
  perform pg_temp.chk('D1 o conteúdo salvo é normalizado: tipo, unidade, opções, natureza; propriedade estranha some; plano sem natureza vira plano',
    (select (f ->> 'unit') = 'kg' and (f ->> 'type') = 'number' from public.clinical_templates t, jsonb_array_elements(t.sections) s, jsonb_array_elements(s -> 'fields') f where t.id = p1 and (f ->> 'id') = 'peso')
    and (select jsonb_array_length(f -> 'options') = 2 from public.clinical_templates t, jsonb_array_elements(t.sections) s, jsonb_array_elements(s -> 'fields') f where t.id = p1 and (f ->> 'id') = 'tipo')
    and (select (f ->> 'nature') = 'plano' and (f -> 'reuse') = 'false'::jsonb from public.clinical_templates t, jsonb_array_elements(t.sections) s, jsonb_array_elements(s -> 'fields') f where t.id = p1 and (f ->> 'id') = 'plano'), null);
  perform pg_temp.expect('D2 achado marcado como reaproveitável é recusado', '22023/REUSE_ONLY_RELATO',
    format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L::jsonb)', nut, 'personal', 'X', 'retorno', '[{"id":"a","title":"A","fields":[{"id":"b","label":"B","nature":"achado","reuse":true}]}]'));
  perform pg_temp.expect('D3 plano/conduta marcado como reaproveitável é recusado', '22023/REUSE_ONLY_RELATO',
    format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L::jsonb)', nut, 'personal', 'X', 'retorno', '[{"id":"conduta","title":"A","fields":[{"id":"b","label":"B","reuse":true}]}]'));
  perform pg_temp.expect('D4 hipótese marcada como reaproveitável é recusada', '22023/REUSE_ONLY_RELATO',
    format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L::jsonb)', nut, 'personal', 'X', 'retorno', '[{"id":"a","title":"A","fields":[{"id":"b","label":"B","nature":"hipotese","reuse":true}]}]'));
  perform pg_temp.expect('D5 seção repetida', '22023/SECTION_DUP',
    format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L::jsonb)', nut, 'personal', 'X', 'inicial', '[{"id":"a","title":"A","fields":[{"id":"b","label":"B"}]},{"id":"a","title":"B","fields":[{"id":"b","label":"B"}]}]'));
  perform pg_temp.expect('D6 campo repetido', '22023/FIELD_DUP',
    format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L::jsonb)', nut, 'personal', 'X', 'inicial', '[{"id":"a","title":"A","fields":[{"id":"b","label":"B"},{"id":"b","label":"C"}]}]'));
  perform pg_temp.expect('D7 escolha com uma opção só', '22023/FIELD_OPTIONS',
    format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L::jsonb)', nut, 'personal', 'X', 'inicial', '[{"id":"a","title":"A","fields":[{"id":"b","label":"B","type":"choice","options":["so"]}]}]'));
  perform pg_temp.expect('D8 unidade em campo que não é número', '22023/FIELD_UNIT',
    format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L::jsonb)', nut, 'personal', 'X', 'inicial', '[{"id":"a","title":"A","fields":[{"id":"b","label":"B","type":"text","unit":"kg"}]}]'));
  perform pg_temp.expect('D9 seção de sistema não pode ser criada por usuário', '22023/SECTION_SYSTEM',
    format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L::jsonb)', nut, 'personal', 'X', 'inicial', '[{"id":"a","title":"A","system":true,"fields":[{"id":"b","label":"B"}]}]'));
  perform pg_temp.expect('D10 identificador inválido', '22023/SECTION_ID',
    format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L::jsonb)', nut, 'personal', 'X', 'inicial', '[{"id":"Bad Id","title":"A","fields":[{"id":"b","label":"B"}]}]'));
  perform pg_temp.expect('D11 tipo de campo desconhecido', '22023/FIELD_TYPE',
    format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L::jsonb)', nut, 'personal', 'X', 'inicial', '[{"id":"a","title":"A","fields":[{"id":"b","label":"B","type":"arquivo"}]}]'));
  perform pg_temp.expect('D12 sem seções', '22023/SECTIONS_COUNT', format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L::jsonb)', nut, 'personal', 'X', 'inicial', '[]'));
  perform pg_temp.expect('D13 nome vazio', '22023', format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L::jsonb)', nut, 'personal', '  ', 'inicial', s1));
  perform pg_temp.expect('D14 tipo de consulta inválido', '22023', format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L::jsonb)', nut, 'personal', 'X', 'urgencia', s1));
  perform pg_temp.expect('D15 especialidade que não existe', '22023', format('select pg_temp.sv(%L, null, %L, %L, %L, %L, %L::jsonb)', nut, 'personal', 'X', 'inicial', 'astrologia', s1));
  perform pg_temp.expect('D16 escopo inválido', '22023', format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L::jsonb)', nut, 'publico', 'X', 'inicial', s1));
  perform pg_temp.expect('D17 opções em campo de texto', '22023/FIELD_OPTIONS',
    format('select pg_temp.sv(%L, null, %L, %L, %L, null, %L::jsonb)', nut, 'personal', 'X', 'inicial', '[{"id":"a","title":"A","fields":[{"id":"b","label":"B","type":"text","options":["x","y"]}]}]'));

  -- ═════════ E. Versão preservada: editar o modelo NÃO muda o prontuário já feito
  e1 := pg_temp.start(nut, pat, p1);
  perform pg_temp.chk('E1 o atendimento guarda o modelo usado e a versão (inicial, v1, conteúdo inteiro)',
    (select template_version = 1 and kind = 'inicial' and template_snapshot ->> 'name' = 'Minha primeira consulta' and (template_snapshot ->> 'version') = '1' and template_id = p1
       and jsonb_array_length(template_snapshot -> 'sections') = 3 from public.clinical_encounters where id = e1), null);
  p1 := pg_temp.sv(nut, p1, 'personal', 'Minha primeira consulta (revista)', 'inicial', 'nutricionista',
        (select jsonb_set(s1, '{0,fields}', (s1 -> 0 -> 'fields') || '[{"id":"novo","label":"Campo novo","type":"text","nature":"relato"}]'::jsonb)));
  perform pg_temp.chk('E2 editar sobe a versão para 2 e guarda as duas versões',
    (select version = 2 and name = 'Minha primeira consulta (revista)' from public.clinical_templates where id = p1)
    and (select count(*) from public.clinical_template_versions where template_id = p1) = 2
    and (select name from public.clinical_template_versions where template_id = p1 and version = 1) = 'Minha primeira consulta'
    and (select jsonb_array_length(sections -> 0 -> 'fields') from public.clinical_template_versions where template_id = p1 and version = 1) = 3
    and (select jsonb_array_length(sections -> 0 -> 'fields') from public.clinical_template_versions where template_id = p1 and version = 2) = 4, null);
  perform pg_temp.chk('E3 o prontuário já aberto continua na versão 1: nome, versão e campos intactos (sem o campo novo)',
    (select template_version = 1 and template_snapshot ->> 'name' = 'Minha primeira consulta' and jsonb_array_length(template_snapshot -> 'sections' -> 0 -> 'fields') = 3 from public.clinical_encounters where id = e1), null);
  perform pg_temp.expect('E4 e o campo novo não existe nele: gravar é recusado', '22023',
    format('select pg_temp.as_q(%L, %L)', nut, format('select public.clinical_save_field(%L, %L, %L)::text', e1, 'historia.novo', 'x')));
  e2 := pg_temp.start(nut, pat, p1);
  perform pg_temp.chk('E5 o próximo atendimento já nasce na versão 2, com o campo novo',
    (select template_version = 2 and jsonb_array_length(template_snapshot -> 'sections' -> 0 -> 'fields') = 4 from public.clinical_encounters where id = e2), null);
  perform pg_temp.chk('E6 salvar sem mudar nada não cria versão',
    pg_temp.sv(nut, p1, 'personal', 'Minha primeira consulta (revista)', 'inicial', 'nutricionista', (select sections from public.clinical_templates where id = p1)) = p1
    and (select version from public.clinical_templates where id = p1) = 2 and (select count(*) from public.clinical_template_versions where template_id = p1) = 2, null);
  perform pg_temp.chk('E7 histórico de versões lido pelo dono (2) e vazio para quem não vê o modelo',
    pg_temp.as_q(nut, format('select count(*)::text from public.clinical_template_versions(%L)', p1))::int = 2
    and pg_temp.as_q(bia, format('select count(*)::text from public.clinical_template_versions(%L)', p1))::int = 0
    and pg_temp.as_q(adm, format('select count(*)::text from public.clinical_template_versions(%L)', p1))::int = 0
    and pg_temp.as_q(rcp, format('select count(*)::text from public.clinical_template_versions(%L)', i1))::int = 0, null);
  perform pg_temp.expect('E8 médica não edita o modelo pessoal de outra pessoa', 'P0002', format('select pg_temp.sv(%L, %L, %L, %L, %L, null, %L)', bia, p1, 'personal', 'Roubado', 'inicial', s1));
  perform pg_temp.expect('E9 admin não edita o pessoal de outra pessoa', 'P0002', format('select pg_temp.sv(%L, %L, %L, %L, %L, null, %L)', adm, p1, 'personal', 'Roubado', 'inicial', s1));
  perform pg_temp.expect('E10 médica comum não edita o institucional', '42501', format('select pg_temp.sv(%L, %L, %L, %L, %L, null, %L)', bia, i1, 'institutional', 'Roubado', 'inicial', s1));
  perform pg_temp.expect('E11 Recepção não edita o institucional (nem enxerga: modelo não encontrado)', 'P0002', format('select pg_temp.sv(%L, %L, %L, %L, %L, null, %L)', rcp, i1, 'institutional', 'Roubado', 'inicial', s1));
  perform pg_temp.expect('E12 Padrão Vertexa é só leitura (admin recebe PLATFORM_READONLY)', '42501', format('select pg_temp.sv(%L, %L, %L, %L, %L, null, %L)', adm,
    (select id from public.clinical_templates where clinic_id is null and kind = 'inicial' and is_default), 'institutional', 'Mexido', 'inicial', s1));
  perform pg_temp.expect('E13 Gestor edita o institucional (a versão sobe para 2)', null, format('select pg_temp.sv(%L, %L, %L, %L, %L, null, %L)', ges, i1, 'institutional', 'Consulta inicial da clínica v2', 'inicial', s1));
  perform pg_temp.chk('E14 Gestor mudou o institucional: versão 2 e a admin vê o mesmo conteúdo', (select version = 2 and name = 'Consulta inicial da clínica v2' from public.clinical_templates where id = i1), null);

  -- ═════════ F. Duplicar (copia o modelo; não copia a seção de sistema; campo antigo sem natureza ganha a da seção)
  dup := pg_temp.dup(nut, (select id from public.clinical_templates where clinic_id is null and kind = 'inicial' and is_default), 'personal');
  perform pg_temp.chk('F1 duplicar o Padrão Vertexa vira modelo pessoal (versão 1, não é padrão, sem a seção de sistema, exame físico continua achado e não reaproveitável)',
    (select scope = 'personal' and version = 1 and not is_default and name like 'Cópia de Prontuário padrão Vertexa%' and jsonb_array_length(sections) = 15
        and not exists (select 1 from jsonb_array_elements(sections) s where s ? 'system')
        and (select (f ->> 'nature') = 'achado' and (f -> 'reuse') = 'false'::jsonb from jsonb_array_elements(sections) s, jsonb_array_elements(s -> 'fields') f where (s ->> 'id') = 'exame_fisico' and (f ->> 'id') = 'peso')
       from public.clinical_templates where id = dup)
    and (select count(*) from public.clinical_template_versions where template_id = dup) = 1, null);
  dup2 := pg_temp.dup(adm, (select id from public.clinical_templates where clinic_id is null and kind = 'retorno'), 'institutional', 'Retorno da clínica');
  perform pg_temp.chk('F2 admin duplica o Retorno da Vertexa para a clínica: institucional, retorno, doenças reaproveitáveis, peso em kg',
    (select scope = 'institutional' and clinic_id = clinic and kind = 'retorno' and name = 'Retorno da clínica'
        and (select (f -> 'reuse') = 'true'::jsonb from jsonb_array_elements(sections) s, jsonb_array_elements(s -> 'fields') f where (s ->> 'id') = 'antecedentes_pessoais' and (f ->> 'id') = 'doencas')
        and (select (f ->> 'unit') = 'kg' from jsonb_array_elements(sections) s, jsonb_array_elements(s -> 'fields') f where (s ->> 'id') = 'exame_fisico' and (f ->> 'id') = 'peso')
       from public.clinical_templates where id = dup2), null);
  perform pg_temp.expect('F3 médica não duplica o pessoal de outra pessoa', 'P0002', format('select pg_temp.dup(%L, %L, %L)', bia, p1, 'personal'));
  perform pg_temp.expect('F4 médica comum não duplica como institucional', '42501', format('select pg_temp.dup(%L, %L, %L)', bia, (select id from public.clinical_templates where clinic_id is null and kind = 'inicial' and is_default), 'institutional'));
  perform pg_temp.expect('F5 Recepção não duplica nada (não vê o Padrão)', 'P0002', format('select pg_temp.dup(%L, %L, %L)', rcp, (select id from public.clinical_templates where clinic_id is null and kind = 'inicial' and is_default), 'personal'));
  perform pg_temp.expect('F6 Financeiro não duplica nada', 'P0002', format('select pg_temp.dup(%L, %L, %L)', fin, (select id from public.clinical_templates where clinic_id is null and kind = 'inicial' and is_default), 'personal'));
  perform pg_temp.expect('F7 Gestor não duplica para pessoal (não é profissional clínico)', '42501', format('select pg_temp.dup(%L, %L, %L)', ges, (select id from public.clinical_templates where clinic_id is null and kind = 'inicial' and is_default), 'personal'));
  perform pg_temp.expect('F8 modelo da clínica B não duplica na clínica A', 'P0002', format('select pg_temp.dup(%L, %L, %L)', adm, ib, 'institutional'));

  -- ═════════ G. Padrão por especialidade e tipo: pessoal > clínica > Vertexa; a especialidade do profissional antes da geral
  perform pg_temp.as_q(adm, format('select public.clinical_template_set_default(%L)::text', i1));
  r := pg_temp.opts(nut, pat)  -> 'defaults';
  perform pg_temp.chk('G1 o padrão da clínica (consulta inicial) vale para a equipe: nutricionista e médica recebem o da clínica; a clínica B segue no Padrão Vertexa',
    (r ->> 'inicial')::uuid = i1 and (pg_temp.opts(bia, pat) -> 'defaults' ->> 'inicial')::uuid = i1
    and (pg_temp.opts(admb, patb) -> 'defaults' ->> 'inicial')::uuid = (select id from public.clinical_templates where clinic_id is null and kind = 'inicial' and is_default), null);
  perform pg_temp.as_q(nut, format('select public.clinical_template_set_default(%L)::text', p1));
  perform pg_temp.chk('G2 o padrão pessoal vence o da clínica só para o dono',
    (pg_temp.opts(nut, pat) -> 'defaults' ->> 'inicial')::uuid = p1 and (pg_temp.opts(bia, pat) -> 'defaults' ->> 'inicial')::uuid = i1, null);
  p1b := pg_temp.sv(nut, null, 'personal', 'Outra primeira consulta', 'inicial', 'nutricionista', s1);
  perform pg_temp.as_q(nut, format('select public.clinical_template_set_default(%L)::text', p1b));
  perform pg_temp.chk('G3 definir outro padrão no mesmo lugar tira o anterior (só um por dono, especialidade e tipo)',
    (select is_default from public.clinical_templates where id = p1b) and not (select is_default from public.clinical_templates where id = p1)
    and (select count(*) from public.clinical_templates where owner_professional_id = '00000000-0000-0000-0000-0000000000f7' and is_default) = 1, null);
  perform pg_temp.expect('G4 médica comum não define o padrão da clínica', '42501', format('select pg_temp.as_q(%L, %L)', bia, format('select public.clinical_template_set_default(%L)::text', i1)));
  perform pg_temp.expect('G5 admin não define o padrão do modelo pessoal de outra pessoa', 'P0002', format('select pg_temp.as_q(%L, %L)', adm, format('select public.clinical_template_set_default(%L)::text', p1)));
  perform pg_temp.expect('G6 ninguém muda o padrão da Vertexa', '42501', format('select pg_temp.as_q(%L, %L)', adm, format('select public.clinical_template_set_default(%L)::text', (select id from public.clinical_templates where clinic_id is null and kind = 'retorno'))));
  perform pg_temp.expect('G7 Recepção não define padrão', 'P0002', format('select pg_temp.as_q(%L, %L)', rcp, format('select public.clinical_template_set_default(%L)::text', i1)));
  perform pg_temp.as_q(ges, format('select public.clinical_template_set_default(%L)::text', i2));
  perform pg_temp.chk('G8 Gestor define o padrão do retorno da nutrição; vale só para quem tem essa especialidade (a médica segue no Padrão Vertexa de retorno)',
    (pg_temp.opts(nut, pat) -> 'defaults' ->> 'retorno')::uuid = i2
    and (pg_temp.opts(bia, pat) -> 'defaults' ->> 'retorno')::uuid = (select id from public.clinical_templates where clinic_id is null and kind = 'retorno'), null);
  perform pg_temp.sv(adm, i1, 'institutional', 'Consulta inicial da clínica v2', 'inicial', 'medico', s1);
  perform pg_temp.chk('G9 mudar a especialidade de um modelo padrão tira o padrão (e a médica passa a ficar sem o da clínica até definir de novo)',
    not (select is_default from public.clinical_templates where id = i1)
    and (pg_temp.opts(bia, pat) -> 'defaults' ->> 'inicial')::uuid = (select id from public.clinical_templates where clinic_id is null and kind = 'inicial' and is_default), null);
  perform pg_temp.as_q(adm, format('select public.clinical_template_set_default(%L)::text', i1));
  perform pg_temp.chk('G10 padrão da clínica por especialidade (médico) vale para a médica e não para a nutricionista (que segue no pessoal)',
    (pg_temp.opts(bia, pat) -> 'defaults' ->> 'inicial')::uuid = i1 and (pg_temp.opts(nut, pat) -> 'defaults' ->> 'inicial')::uuid = p1b, null);
  perform pg_temp.as_q(nut, format('select public.clinical_template_archive(%L)::text', p1b));
  perform pg_temp.chk('G11 arquivar o padrão tira o padrão; a nutricionista cai no Padrão Vertexa (o da clínica é de outra especialidade)',
    not (select is_default from public.clinical_templates where id = p1b) and (select archived_at is not null from public.clinical_templates where id = p1b)
    and (pg_temp.opts(nut, pat) -> 'defaults' ->> 'inicial')::uuid = (select id from public.clinical_templates where clinic_id is null and kind = 'inicial' and is_default), null);
  ex1 := pg_temp.start(nut, p3);
  perform pg_temp.chk('G12 abrir sem escolher modelo usa o padrão resolvido (aqui o Padrão Vertexa da consulta inicial, versão 2)',
    (select template_snapshot ->> 'name' like 'Prontuário padrão Vertexa%' and template_version = 2 and kind = 'inicial' from public.clinical_encounters where id = ex1), null);

  -- ═════════ H. Arquivar em vez de apagar o que já foi usado
  p3t := pg_temp.sv(nut, null, 'personal', 'Rascunho de modelo', 'inicial', null, s1);
  perform pg_temp.as_q(nut, format('select public.clinical_template_delete(%L)::text', p3t));
  perform pg_temp.chk('H1 modelo nunca usado pode ser apagado (e leva as versões junto)',
    not exists (select 1 from public.clinical_templates where id = p3t) and not exists (select 1 from public.clinical_template_versions where template_id = p3t), null);
  perform pg_temp.expect('H2 modelo já usado não é apagado pela RPC (TEMPLATE_IN_USE: arquive)', '22023/USE_ARCHIVE', format('select pg_temp.as_q(%L, %L)', nut, format('select public.clinical_template_delete(%L)::text', p1)));
  perform pg_temp.expect('H3 nem por comando direto no banco (gatilho)', '22023/USE_ARCHIVE', format('delete from public.clinical_templates where id = %L', p1));
  perform pg_temp.chk('H4 o modelo usado e o prontuário continuam lá', exists (select 1 from public.clinical_templates where id = p1) and exists (select 1 from public.clinical_encounters where id = e1 and template_id = p1), null);
  perform pg_temp.as_q(nut, format('select public.clinical_template_archive(%L)::text', p1));
  perform pg_temp.chk('H5 arquivar: some da lista normal, aparece com "arquivados", e o prontuário feito com ele segue com o modelo guardado',
    pg_temp.as_q(nut, format('select count(*)::text from public.clinical_template_list(false) where id = %L', p1))::int = 0 and pg_temp.tplcount(nut, p1) = 1
    and (select template_snapshot ->> 'name' from public.clinical_encounters where id = e1) = 'Minha primeira consulta', null);
  perform pg_temp.expect('H6 modelo arquivado não abre atendimento novo', 'P0002', format('select pg_temp.start(%L, %L, %L)', nut, pat, p1));
  perform pg_temp.expect('H7 modelo arquivado não é editado', '22023', format('select pg_temp.sv(%L, %L, %L, %L, %L, null, %L)', nut, p1, 'personal', 'Mexido', 'inicial', s1));
  perform pg_temp.expect('H8 modelo arquivado não vira padrão', '22023', format('select pg_temp.as_q(%L, %L)', nut, format('select public.clinical_template_set_default(%L)::text', p1)));
  perform pg_temp.as_q(nut, format('select public.clinical_template_archive(%L, false)::text', p1));
  perform pg_temp.chk('H9 desarquivar devolve o modelo à lista', pg_temp.as_q(nut, format('select count(*)::text from public.clinical_template_list(false) where id = %L', p1))::int = 1, null);
  perform pg_temp.expect('H10 médica comum não apaga o institucional', '42501', format('select pg_temp.as_q(%L, %L)', bia, format('select public.clinical_template_delete(%L)::text', dup2)));
  perform pg_temp.expect('H11 Recepção não apaga nem arquiva', 'P0002', format('select pg_temp.as_q(%L, %L)', rcp, format('select public.clinical_template_archive(%L)::text', dup2)));
  perform pg_temp.expect('H12 ninguém apaga o Padrão Vertexa', '42501', format('select pg_temp.as_q(%L, %L)', adm, format('select public.clinical_template_delete(%L)::text', (select id from public.clinical_templates where clinic_id is null and kind = 'retorno'))));
  perform pg_temp.expect('H11b médica comum não arquiva o institucional', '42501', format('select pg_temp.as_q(%L, %L)', bia, format('select public.clinical_template_archive(%L)::text', dup2)));
  perform pg_temp.as_q(ges, format('select public.clinical_template_delete(%L)::text', dup2));
  perform pg_temp.chk('H13 Gestor apaga institucional que ninguém usou', not exists (select 1 from public.clinical_templates where id = dup2), null);
  perform pg_temp.as_q(adm, format('select public.clinical_template_archive(%L)::text', i2));
  perform pg_temp.chk('H14 institucional arquivado deixa de ser oferecido ao abrir atendimento',
    not exists (select 1 from jsonb_array_elements(pg_temp.opts(nut, pat) -> 'templates') x where (x ->> 'id')::uuid = i2), null);

  -- ═════════ I. Abrir atendimento: tipo, começar vazio, campos estruturados
  eb := pg_temp.start(bia, pat, null, null, true);
  perform pg_temp.chk('I1 começar vazio: sem modelo, um campo de texto livre, tipo inicial (ainda não há consulta finalizada)',
    (select template_id is null and started_blank and kind = 'inicial' and template_snapshot ->> 'scope' = 'blank' and jsonb_array_length(template_snapshot -> 'sections' -> 0 -> 'fields') = 1 from public.clinical_encounters where id = eb)
    and pg_temp.as_q(bia, format('select (public.clinical_save_field(%L, %L, %L) ->> %L)', eb, 'livre.texto', 'Anotei tudo aqui', 'value')) = 'Anotei tudo aqui', null);
  perform pg_temp.expect('I2 reaproveitar só no retorno (consulta inicial recusa)', '22023/REUSE_ONLY_RETURN', format('select pg_temp.start(%L, %L, %L, %L, false, true)', nut, pat, p1, 'inicial'));
  perform pg_temp.expect('I3 reaproveitar não combina com começar vazio', '22023/REUSE_ONLY_RETURN', format('select pg_temp.start(%L, %L, null, %L, true, true)', nut, pat, 'retorno'));
  perform pg_temp.expect('I4 tipo inválido', '22023', format('select pg_temp.start(%L, %L, %L, %L)', nut, pat, p1, 'urgencia'));
  perform pg_temp.expect('I5 modelo de outra clínica não abre atendimento', 'P0002', format('select pg_temp.start(%L, %L, %L)', nut, pat, ib));
  perform pg_temp.expect('I6 modelo pessoal de outra pessoa não abre atendimento', 'P0002', format('select pg_temp.start(%L, %L, %L)', nut, pat, pb2));
  perform pg_temp.as_q(nut, format('select public.clinical_save_field(%L, %L, %L)::text', e1, 'exame.peso', '72,5'));
  perform pg_temp.chk('I7 número com unidade aceita vírgula e guarda o valor digitado', pg_temp.rec(e1) -> 'exame.peso' ->> 'value' = '72,5', null);
  perform pg_temp.expect('I8 número recusa texto', '22023/NUMBER', format('select pg_temp.as_q(%L, %L)', nut, format('select public.clinical_save_field(%L, %L, %L)::text', e1, 'exame.peso', 'abc')));
  perform pg_temp.expect('I9 sim/não recusa outro valor', '22023/YESNO', format('select pg_temp.as_q(%L, %L)', nut, format('select public.clinical_save_field(%L, %L, %L)::text', e1, 'exame.fuma', 'Talvez')));
  perform pg_temp.expect('I10 escolha recusa opção que não existe', '22023/CHOICE', format('select pg_temp.as_q(%L, %L)', nut, format('select public.clinical_save_field(%L, %L, %L)::text', e1, 'exame.tipo', 'C')));
  perform pg_temp.expect('I11 sim/não e escolha aceitam o valor certo', null, format('select pg_temp.as_q(%L, %L), pg_temp.as_q(%L, %L)', nut, format('select public.clinical_save_field(%L, %L, %L)::text', e1, 'exame.fuma', 'Sim'), nut, format('select public.clinical_save_field(%L, %L, %L)::text', e1, 'exame.tipo', 'B')));
  perform pg_temp.expect('I12 número vazio apaga o valor', null, format('select pg_temp.as_q(%L, %L)', nut, format('select public.clinical_save_field(%L, %L, %L)::text', e1, 'exame.peso', '')));
  v_txt := pg_temp.as_q(adm, format('select public.clinical_start_encounter(%L)::text', pat));
  perform pg_temp.chk('I13 a chamada antiga com só o paciente continua funcionando (abre no padrão)', v_txt is not null and (select template_version is not null from public.clinical_encounters where id = v_txt::uuid), v_txt);

  -- ═════════ J. Retorno: reaproveitar SÓ relato marcado; achados, hipótese e conduta nunca; o que veio fica marcado
  perform pg_temp.as_q(nut, format('select public.clinical_save_field(%L, %L, %L)::text', e1, 'historia.doencas', 'Hipertensão'));
  perform pg_temp.as_q(nut, format('select public.clinical_save_field(%L, %L, %L)::text', e1, 'historia.medicacoes', 'Losartana 50 mg'));
  perform pg_temp.as_q(nut, format('select public.clinical_save_field(%L, %L, %L)::text', e1, 'historia.queixa', 'dor de cabeça'));
  perform pg_temp.as_q(nut, format('select public.clinical_save_field(%L, %L, %L)::text', e1, 'exame.peso', '72'));
  perform pg_temp.as_q(nut, format('select public.clinical_save_field(%L, %L, %L)::text', e1, 'conduta.plano', 'dieta A'));
  perform pg_temp.as_q(nut, format('select public.clinical_finalize(%L)::text', e1));
  -- a prova roda numa transação só (now() fixo): a primeira consulta passa a ser de 2 dias atrás, como seria na vida real
  alter table public.clinical_encounters disable trigger clinical_encounter_guard;
  update public.clinical_encounters set finalized_at = now() - interval '2 days' where id = e1;
  alter table public.clinical_encounters enable trigger clinical_encounter_guard;
  perform pg_temp.chk('J1 sem consulta anterior o tipo sugerido é inicial; depois de finalizar vira retorno e mostra a última consulta',
    (pg_temp.opts(nut, p3) ->> 'suggested_kind') = 'inicial' and (pg_temp.opts(nut, p3) -> 'last') = 'null'::jsonb
    and (pg_temp.opts(nut, pat) ->> 'suggested_kind') = 'retorno' and (pg_temp.opts(nut, pat) -> 'last' ->> 'id')::uuid = e1, null);
  e3 := pg_temp.start(nut, pat, p1, null, false, true);
  perform pg_temp.chk('J2 retorno reaproveita só os campos marcados (doenças e medicações): nada de queixa de hoje, peso (achado) nem conduta',
    pg_temp.keys(e3) = 'historia.doencas,historia.medicacoes' and (select kind = 'retorno' and reused_from_encounter_id = e1 from public.clinical_encounters where id = e3), pg_temp.keys(e3));
  perform pg_temp.chk('J3 o que veio fica marcado: de quem (consulta anterior) e a data; valor igual ao anterior',
    (pg_temp.rec(e3) -> 'historia.doencas' ->> 'by') = 'carried' and (pg_temp.rec(e3) -> 'historia.doencas' ->> 'value') = 'Hipertensão'
    and (pg_temp.rec(e3) -> 'historia.doencas' -> 'carried_from' ->> 'encounter_id')::uuid = e1
    and ((pg_temp.rec(e3) -> 'historia.doencas' -> 'carried_from' ->> 'date')::timestamptz) = (select finalized_at from public.clinical_encounters where id = e1), null);
  perform pg_temp.chk('J4 o histórico do prontuário registra o reaproveitamento',
    (select count(*) from public.clinical_record_versions where encounter_id = e3 and action = 'carry' and (after_value ->> 'from_encounter')::uuid = e1) = 1, null);
  e4 := pg_temp.start(nut, pat, p1, 'retorno', false, false);
  perform pg_temp.chk('J5 sem marcar "reaproveitar" nada é trazido', pg_temp.keys(e4) = '' and (select reused_from_encounter_id is null from public.clinical_encounters where id = e4), pg_temp.keys(e4));
  perform pg_temp.as_q(nut, format('select public.clinical_save_field(%L, %L, %L)::text', e3, 'historia.doencas', 'Hipertensão e diabetes'));
  perform pg_temp.chk('J6 editar o que veio tira a marca de "trazido" (vira texto da consulta atual); o outro segue marcado',
    (pg_temp.rec(e3) -> 'historia.doencas' ->> 'by') = 'manual' and not (pg_temp.rec(e3) -> 'historia.doencas' ? 'carried_from')
    and (pg_temp.rec(e3) -> 'historia.medicacoes' ->> 'by') = 'carried', null);
  perform pg_temp.as_q(nut, format('select public.clinical_save_field(%L, %L, %L)::text', e3, 'exame.peso', '70'));
  perform pg_temp.as_q(nut, format('select public.clinical_finalize(%L)::text', e3));
  perform pg_temp.chk('J7 o prontuário finalizado guarda a marca do que foi trazido',
    (select final_fields -> 'historia.medicacoes' -> 'carried_from' ->> 'encounter_id' from public.clinical_encounters where id = e3) = e1::text, null);
  e5 := pg_temp.start(nut, pat, p1, 'retorno', false, true);
  perform pg_temp.chk('J8 o retorno seguinte traz da consulta mais recente; a origem da medicação intacta continua apontando a consulta em que foi dita; o peso (achado) nunca vai',
    pg_temp.keys(e5) = 'historia.doencas,historia.medicacoes'
    and (pg_temp.rec(e5) -> 'historia.doencas' -> 'carried_from' ->> 'encounter_id')::uuid = e3
    and (pg_temp.rec(e5) -> 'historia.medicacoes' -> 'carried_from' ->> 'encounter_id')::uuid = e1
    and (pg_temp.rec(e5) -> 'historia.doencas' ->> 'value') = 'Hipertensão e diabetes', pg_temp.keys(e5));
  perform pg_temp.chk('J9 reaproveitar sem consulta anterior não traz nada e não dá erro (outro paciente)', pg_temp.keys(pg_temp.start(nut, p3, p1, 'retorno', false, true)) = '', null);
  tx := pg_temp.sv(nut, null, 'personal', 'Modelo que marca peso como relato', 'retorno', null,
    $j$[{"id":"historia","title":"H","fields":[{"id":"doencas","label":"D","reuse":true}]},{"id":"exame","title":"Ex","fields":[{"id":"peso","label":"Peso","type":"number","unit":"kg","nature":"relato","reuse":true}]}]$j$::jsonb);
  e6 := pg_temp.start(nut, pat, tx, 'retorno', false, true);
  perform pg_temp.chk('J10 mesmo que o modelo novo marque o peso como relato, se na consulta anterior ele era achado, não volta',
    pg_temp.keys(e6) = 'historia.doencas', pg_temp.keys(e6));
  -- consulta antiga (modelo padrão de 13/11, sem natureza nos campos): exame físico, hipótese e conduta continuam sendo tratados como achado/hipótese/plano
  ef := pg_temp.start(adm, p2, (select id from public.clinical_templates where clinic_id is null and kind = 'inicial' and is_default));
  perform pg_temp.as_q(adm, format('select public.clinical_save_field(%L, %L, %L)::text', ef, 'antecedentes_pessoais.doencas', 'Diabetes tipo 2'));
  perform pg_temp.as_q(adm, format('select public.clinical_save_field(%L, %L, %L)::text', ef, 'medicacoes.uso_atual', 'Metformina 850 mg'));
  perform pg_temp.as_q(adm, format('select public.clinical_save_field(%L, %L, %L)::text', ef, 'exame_fisico.peso', '80'));
  perform pg_temp.as_q(adm, format('select public.clinical_save_field(%L, %L, %L)::text', ef, 'avaliacao.impressao_clinica', 'Obesidade grau 1'));
  perform pg_temp.as_q(adm, format('select public.clinical_save_field(%L, %L, %L)::text', ef, 'conduta.orientacoes', 'Dieta hipocalórica'));
  perform pg_temp.as_q(adm, format('select public.clinical_finalize(%L)::text', ef));
  ty := pg_temp.sv(bia, null, 'personal', 'Retorno da Bia', 'retorno', 'medico',
    $j$[{"id":"antecedentes_pessoais","title":"A","fields":[{"id":"doencas","label":"D","reuse":true}]},{"id":"exame_fisico","title":"E","fields":[{"id":"peso","label":"P","nature":"relato","reuse":true}]}]$j$::jsonb);
  perform pg_temp.chk('J11 consulta antiga sem "natureza" gravada: exame físico é achado por padrão da seção, então o peso não volta mesmo marcado no modelo novo',
    pg_temp.keys(pg_temp.start(bia, p2, ty, 'retorno', false, true)) = 'antecedentes_pessoais.doencas', null);
  e6 := pg_temp.start(bia, p2, null, null, false, true);
  perform pg_temp.chk('J12 Retorno padrão Vertexa: traz doenças e medicações em uso e NADA de exame físico, avaliação ou conduta (nem o texto)',
    pg_temp.keys(e6) = 'antecedentes_pessoais.doencas,medicacoes.uso_atual' and (select template_snapshot ->> 'name' = 'Retorno padrão Vertexa' and kind = 'retorno' from public.clinical_encounters where id = e6)
    and pg_temp.rec(e6)::text not like '%Obesidade%' and pg_temp.rec(e6)::text not like '%hipocalórica%' and pg_temp.rec(e6)::text not like '%"80"%', pg_temp.keys(e6));
  r := (select x -> 'reusable_labels' from jsonb_array_elements(pg_temp.opts(bia, p2) -> 'templates') x where x ->> 'name' = 'Retorno padrão Vertexa');
  perform pg_temp.chk('J13 a tela de início mostra o que vai ser trazido (10 campos de relato; sem peso nem impressão clínica)',
    jsonb_array_length(r) = 10 and r ? 'Doenças (atuais e prévias)' and not (r ? 'Peso') and not (r ? 'Impressão clínica'), r::text);
  -- consulta de demonstração não conta como "última consulta"
  epd := pg_temp.start(adm, p3, (select id from public.clinical_templates where clinic_id is null and kind = 'inicial' and is_default));
  perform pg_temp.as_q(adm, format('select public.clinical_save_field(%L, %L, %L)::text', epd, 'antecedentes_pessoais.doencas', 'Texto de demonstração'));
  update public.clinical_encounters set is_demo = true where id = epd;
  perform pg_temp.as_q(adm, format('select public.clinical_finalize(%L)::text', epd));
  perform pg_temp.chk('J14 consulta de demonstração não vira "última consulta": tipo continua inicial e nada é trazido',
    (pg_temp.opts(adm, p3) ->> 'suggested_kind') = 'inicial' and pg_temp.keys(pg_temp.start(adm, p3, null, 'retorno', false, true)) = '', null);

  -- ═════════ K. Quem acessa o prontuário: Recepção, Financeiro e Gestor não (nem com vínculo); paciente e outra clínica não
  perform pg_temp.expect('K1 Recepção (com vínculo) não abre atendimento', '42501', format('select pg_temp.start(%L, %L)', rcp, pat));
  perform pg_temp.expect('K2 Financeiro (com vínculo) não abre atendimento', '42501', format('select pg_temp.start(%L, %L)', fin, pat));
  perform pg_temp.expect('K3 Gestor (com vínculo) não abre atendimento: não recebe prontuário', '42501', format('select pg_temp.start(%L, %L)', ges, pat));
  perform pg_temp.expect('K4 a própria paciente não abre atendimento', '42501', format('select pg_temp.start(%L, %L)', mar, pat));
  perform pg_temp.expect('K5 admin de outra clínica não abre atendimento', '42501', format('select pg_temp.start(%L, %L)', admb, pat));
  perform pg_temp.expect('K6 Recepção não vê as opções de início', '42501', format('select pg_temp.opts(%L, %L)', rcp, pat));
  perform pg_temp.expect('K7 Gestor não vê as opções de início', '42501', format('select pg_temp.opts(%L, %L)', ges, pat));
  perform pg_temp.chk('K8 Recepção, Financeiro e Gestor leem 0 atendimentos, 0 registros e 0 linhas na lista do paciente',
    pg_temp.as_q(rcp, 'select count(*)::text from public.clinical_encounters')::int = 0 and pg_temp.as_q(fin, 'select count(*)::text from public.clinical_encounters')::int = 0
    and pg_temp.as_q(ges, 'select count(*)::text from public.clinical_encounters')::int = 0 and pg_temp.as_q(ges, 'select count(*)::text from public.clinical_records')::int = 0
    and pg_temp.as_q(rcp, format('select count(*)::text from public.clinical_list_encounters(%L)', pat))::int = 0 and pg_temp.as_q(ges, format('select count(*)::text from public.clinical_list_encounters(%L)', pat))::int = 0, null);
  perform pg_temp.chk('K9 nutricionista, médica (com vínculo) e admin leem o prontuário da Mariana; a outra clínica não',
    pg_temp.as_q(nut, format('select count(*)::text from public.clinical_encounters where patient_id = %L', pat))::int > 0
    and pg_temp.as_q(bia, format('select count(*)::text from public.clinical_encounters where patient_id = %L', pat))::int > 0
    and pg_temp.as_q(adm, format('select count(*)::text from public.clinical_encounters where patient_id = %L', pat))::int > 0
    and pg_temp.as_q(admb, format('select count(*)::text from public.clinical_encounters where patient_id = %L', pat))::int = 0, null);
  perform pg_temp.chk('K10 a regra do banco: acesso clínico só admin ou vínculo, e nunca papel administrativo',
    pg_temp.as_q(nut, format('select private.clinical_can_access_patient(%L)::text', pat)) = 'true' and pg_temp.as_q(adm, format('select private.clinical_can_access_patient(%L)::text', pat)) = 'true'
    and pg_temp.as_q(rcp, format('select private.clinical_can_access_patient(%L)::text', pat)) = 'false' and pg_temp.as_q(fin, format('select private.clinical_can_access_patient(%L)::text', pat)) = 'false'
    and pg_temp.as_q(ges, format('select private.clinical_can_access_patient(%L)::text', pat)) = 'false' and pg_temp.as_q(mar, format('select private.clinical_can_access_patient(%L)::text', pat)) = 'false', null);
  perform pg_temp.expect('K11 Recepção não grava campo de prontuário existente', '42501', format('select pg_temp.as_q(%L, %L)', rcp, format('select public.clinical_save_field(%L, %L, %L)::text', e5, 'historia.queixa', 'x')));
  perform pg_temp.expect('K12 Gestor não grava campo de prontuário existente', '42501', format('select pg_temp.as_q(%L, %L)', ges, format('select public.clinical_save_field(%L, %L, %L)::text', e5, 'historia.queixa', 'x')));

  -- ═════════ L. Higiene: funções, grants e escrita direta
  perform pg_temp.chk('L1 as 9 RPCs novas ou refeitas: SECURITY DEFINER, search_path vazio, anon sem execução',
    (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
        and p.proname in ('clinical_template_list', 'clinical_template_save', 'clinical_template_duplicate', 'clinical_template_archive', 'clinical_template_delete', 'clinical_template_set_default',
                          'clinical_template_versions', 'clinical_start_encounter', 'clinical_start_options', 'clinical_save_field', 'clinical_list_encounters')
        and p.prosecdef and coalesce(p.proconfig, '{}') @> array['search_path=""']
        and not has_function_privilege('anon', p.oid, 'execute') and has_function_privilege('authenticated', p.oid, 'execute')) = 11, null);
  perform pg_temp.chk('L2 o reaproveitamento (função interna) não é executável pelo usuário',
    not has_function_privilege('authenticated', 'private.tpl_carry_fields(jsonb, public.clinical_encounters)', 'execute'), null);
  perform pg_temp.expect('L3 escrita direta em clinical_templates recusada (só pela RPC)', '42501', format('select pg_temp.as_q(%L, %L)', nut, format('update public.clinical_templates set name = %L where id = %L returning id::text', 'x', p1)));
  perform pg_temp.expect('L4 insert direto em clinical_templates recusado', '42501', format('select pg_temp.as_q(%L, %L)', nut, $q$insert into public.clinical_templates (clinic_id, scope, name, sections) values (null, 'institutional', 'x', '[]') returning id::text$q$));
  perform pg_temp.expect('L5 delete direto em clinical_templates recusado', '42501', format('select pg_temp.as_q(%L, %L)', nut, format('delete from public.clinical_templates where id = %L returning id::text', p1)));
  perform pg_temp.expect('L6 as versões gravadas não se alteram (nem pelo dono do modelo)', '42501', format('select pg_temp.as_q(%L, %L)', nut, format('update public.clinical_template_versions set name = %L where template_id = %L returning template_id::text', 'x', p1)));
  perform pg_temp.expect('L7 não se insere versão à mão', '42501', format('select pg_temp.as_q(%L, %L)', nut, format('insert into public.clinical_template_versions (template_id, version, name, kind, sections) values (%L, 99, %L, %L, %L) returning template_id::text', p1, 'x', 'inicial', '[]')));

  perform pg_temp.chk('L8 versões do modelo: leitura direta só de quem vê o modelo (Recepção, Gestor e a outra médica leem 0 do pessoal; o dono lê 2)',
    pg_temp.as_q(rcp, 'select count(*)::text from public.clinical_template_versions')::int = 0
    and pg_temp.as_q(ges, format('select count(*)::text from public.clinical_template_versions where template_id = %L', p1))::int = 0
    and pg_temp.as_q(bia, format('select count(*)::text from public.clinical_template_versions where template_id = %L', p1))::int = 0
    and pg_temp.as_q(nut, format('select count(*)::text from public.clinical_template_versions where template_id = %L', p1))::int = 2, null);

  -- ═════════ M. Consultas existentes e consulta assistida seguem funcionando; desempenho
  insert into public.clinical_encounters (id, clinic_id, patient_id, professional_id, template_snapshot) values
    (gen_random_uuid(), clinic, pat, '00000000-0000-0000-0000-0000000000f7',
     '{"name":"Antigo","version":1,"sections":[{"id":"queixa","title":"Q","fields":[{"id":"queixa_principal","label":"Q"}]}]}') returning id into eold;
  insert into public.clinical_records (encounter_id, clinic_id) values (eold, clinic);
  perform pg_temp.chk('M1 atendimento antigo (modelo sem tipo/natureza): grava, finaliza e aparece na lista como consulta inicial com o nome do modelo',
    pg_temp.as_q(nut, format('select (public.clinical_save_field(%L, %L, %L) ->> %L)', eold, 'queixa.queixa_principal', 'dor', 'value')) = 'dor'
    and pg_temp.as_q(nut, format('select public.clinical_finalize(%L)::text', eold)) is not distinct from '' 
    and (select kind = 'inicial' and template_snapshot ->> 'name' = 'Antigo' from public.clinical_encounters where id = eold)
    and pg_temp.as_q(nut, format('select template_name from public.clinical_list_encounters(%L) where id = %L', pat, eold)) = 'Antigo', null);
  perform pg_temp.chk('M2 a consulta assistida (rascunho da IA, service_role) continua aplicando campos e respeita o campo editado',
    (public.clinical_apply_ai_fields(e5, '{"historia.queixa":{"value":"da IA"}}'::jsonb, null, false) ->> 'applied') = '1'
    and (pg_temp.rec(e5) -> 'historia.queixa' ->> 'by') = 'ai', null);
  insert into public.clinical_templates (clinic_id, scope, owner_professional_id, name, kind, sections)
    select clinic, 'personal', '8bed7723-e1b3-4188-b3a4-575911fea3fa', 'Modelo ' || g, 'inicial', s1 from generate_series(1, 200) g;
  t0 := clock_timestamp(); n := pg_temp.as_q(bia, 'select count(*)::text from public.clinical_template_list(false)')::int; ms := extract(epoch from clock_timestamp() - t0) * 1000;
  perform pg_temp.chk('M3 lista com 200 modelos pessoais abre em uma chamada e bem abaixo de 1 s (' || round(ms) || ' ms)', ms < 1000 and n >= 200, ms::text);
  t0 := clock_timestamp(); r := pg_temp.opts(bia, pat); ms := extract(epoch from clock_timestamp() - t0) * 1000;
  perform pg_temp.chk('M4 opções de início com 200 modelos abrem bem abaixo de 1 s (' || round(ms) || ' ms)', ms < 1000 and jsonb_array_length(r -> 'templates') >= 200, ms::text);
end $t$;

select n, case when ok then 'OK ' else 'FALHA' end as resultado, name, case when ok then '' else detail end as detalhe from tr order by n;
select count(*) filter (where ok) as passaram, count(*) filter (where not ok) as falharam from tr;
rollback;
