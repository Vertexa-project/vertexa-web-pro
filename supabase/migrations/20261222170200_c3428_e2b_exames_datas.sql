-- Quadro #3428 · Entrega 2 · C04 — exames por nome, data e status; datas futuras só em pedido e agendamento.
-- · patient_documents.exam_name / exam_date (nulos no que já existe: aparece "Exame sem nome" com a data do envio).
-- · attach_pre_consulta_file aceita nome e data do exame (opcionais: o app no ar segue chamando com 5 argumentos).
-- · Gatilho que recusa data futura SÓ em gravação nova (insert ou troca da própria data): linha antiga não é invalidada.
-- Reversão: drop trigger c3428_no_future on cada tabela abaixo; drop function private.c3428_no_future();
--   drop function public.attach_pre_consulta_file(uuid, text, text, text, bigint, text, date); recriar a de 20261124100000;
--   (as colunas exam_name/exam_date podem ficar); delete from public.schema_migration_log where version = '20261222170200';

alter table public.patient_documents add column if not exists exam_name text, add column if not exists exam_date date;
grant update (exam_name, exam_date) on public.patient_documents to authenticated;

drop function if exists public.attach_pre_consulta_file(uuid, text, text, text, bigint);
create or replace function public.attach_pre_consulta_file(p_id uuid, p_path text, p_name text, p_mime text, p_size bigint,
                                                          p_exam_name text default null, p_exam_date date default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.pre_consultas%rowtype; v_doc uuid; v_n int; v_exam text := left(nullif(btrim(coalesce(p_exam_name,'')), ''), 120);
        v_title text := left(nullif(btrim(coalesce(p_name,'')), ''), 120);
begin
  select * into r from public.pre_consultas where id = p_id for update;
  if r.id is null or not private.is_self_patient(r.patient_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if r.status not in ('enviada','rascunho') then raise exception 'pre_consulta: pedido já respondido ou cancelado' using errcode = '22023'; end if;
  if p_path is null or p_path not like (r.patient_id::text || '/pre-consulta/%') or p_path like '%..%' or char_length(p_path) > 300 then
    raise exception 'pre_consulta: caminho de arquivo inválido' using errcode = '22023';
  end if;
  if p_mime is null or p_mime not in ('application/pdf','image/jpeg','image/png','image/webp') then raise exception 'pre_consulta: tipo de arquivo não aceito' using errcode = '22023'; end if;
  if p_size is null or p_size <= 0 or p_size > 15 * 1024 * 1024 then raise exception 'pre_consulta: arquivo grande demais (máx. 15 MB)' using errcode = '22023'; end if;
  select count(*) into v_n from public.pre_consulta_files where pre_consulta_id = p_id;
  if v_n >= 10 then raise exception 'pre_consulta: no máximo 10 arquivos' using errcode = '22023'; end if;
  insert into public.patient_documents (patient_id, uploaded_by_role, kind, title, file_path, mime_type, file_size_bytes, exam_name, exam_date)
  values (r.patient_id, 'patient', 'exam', coalesce(v_exam, v_title, 'Exame da pré-consulta'), p_path, p_mime, p_size, v_exam, p_exam_date)
  returning id into v_doc;
  insert into public.pre_consulta_files (pre_consulta_id, patient_id, document_id) values (p_id, r.patient_id, v_doc);
  return v_doc;
end $$;
revoke all on function public.attach_pre_consulta_file(uuid, text, text, text, bigint, text, date) from public, anon;
grant execute on function public.attach_pre_consulta_file(uuid, text, text, text, bigint, text, date) to authenticated;

create or replace function private.c3428_no_future() returns trigger language plpgsql set search_path = '' as $$
declare v text := to_jsonb(new)->>tg_argv[0];
begin
  if v is null then return new; end if;
  if tg_op = 'UPDATE' and v is not distinct from (to_jsonb(old)->>tg_argv[0]) then return new; end if;
  if (tg_argv[1] = 'date' and v::date > (now() at time zone 'America/Sao_Paulo')::date)
     or (tg_argv[1] = 'ts' and v::timestamptz > now() + interval '10 minutes') then
    raise exception 'future date is only allowed for orders and appointments (%)', tg_argv[0] using errcode = '22023', hint = 'FUTURE_DATE';
  end if;
  return new;
end $$;

do $$
declare r record;
begin
  for r in select * from (values
      ('weight_logs', 'measured_at', 'ts'), ('body_assessments', 'assessed_at', 'date'), ('workout_session_logs', 'performed_on', 'date'),
      ('meal_logs', 'consumed_on', 'date'), ('supplement_intakes', 'taken_on', 'date'), ('sleep_logs', 'slept_on', 'date'),
      ('activity_sessions', 'performed_at', 'ts'), ('patient_documents', 'exam_date', 'date'), ('progress_photos', 'taken_at', 'ts')
    ) t(tab, col, kind)
  loop
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = r.tab and column_name = r.col) then
      execute format('drop trigger if exists c3428_no_future on public.%I', r.tab);
      execute format('create trigger c3428_no_future before insert or update on public.%I for each row execute function private.c3428_no_future(%L, %L)', r.tab, r.col, r.kind);
    end if;
  end loop;
end $$;

insert into public.schema_migration_log (version, filename, description, session)
select '20261222170200', '20261222170200_c3428_e2b_exames_datas.sql', 'Quadro #3428 E2 C04: nome e data do exame; data futura recusada em registro de resultado, medida ou realização.', 'C3428'
 where not exists (select 1 from public.schema_migration_log where version = '20261222170200');
