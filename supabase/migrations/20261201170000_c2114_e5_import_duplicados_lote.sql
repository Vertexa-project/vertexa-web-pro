-- Quadro #2114 · Entrega 5 — Importar base de pacientes: CPF, duplicados com escolha (pular/atualizar) e "Desfazer este lote".
-- NÃO APLICADA por quem escreveu (a entrega é só código): aplicar pelo fluxo normal de migração do projeto.
--
-- O que muda (tudo sobre as tabelas/funções da parte 4 do redesign, 20261120100000):
--   1. patient_import_origin  + cpf_key (só dígitos), + created (false = cadastro que já existia e foi apenas completado pelo lote)
--      patient_import_batches + updated_count, undone_at, undone_by, undone_count
--   2. private.cpf_is_valid(text), private.import_dup_matches(...) — duplicado por e-mail, CPF, telefone ou nome+nascimento,
--      devolvendo também o paciente da clínica com que bateu
--   3. public.patient_import_dedupe_keys  — passa a devolver patient_id e cpf_key (campos novos; os antigos continuam)
--   4. public.import_patients (mesma assinatura) — CPF; linha com update_patient_id COMPLETA o cadastro existente
--      (só campos vazios; nunca troca o que já está preenchido, nunca mexe em e-mail/peso); CPF e e-mail repetidos nunca viram cadastro novo
--   5. public.undo_patient_import_batch(p_clinic, p_batch) — apaga SÓ os pacientes que aquele lote criou e que ainda não têm uso,
--      reaproveitando public.delete_unused_patient_registration (WP-PATIENT-DIAG-DELETE-01: identidade AND movimentação,
--      recalculada sob lock, auditoria própria). Quem tem atividade fica e é listado. Não apaga paciente apenas atualizado.
--
-- Rollback: drop function public.undo_patient_import_batch(uuid, uuid); recriar import_patients/patient_import_dedupe_keys da
--   migration 20261120100000; drop function private.import_dup_matches(uuid, text, text, text, text, date), private.cpf_is_valid(text);
--   alter table public.patient_import_origin drop column cpf_key, drop column created;
--   alter table public.patient_import_batches drop column updated_count, drop column undone_at, drop column undone_by, drop column undone_count;

-- ---------------------------------------------------------------------------------------------------------------------
-- 1. Colunas novas (aditivas)
-- ---------------------------------------------------------------------------------------------------------------------
alter table public.patient_import_origin
  add column if not exists cpf_key text check (cpf_key is null or cpf_key ~ '^[0-9]{11}$'),
  add column if not exists created boolean not null default true;
create index if not exists patient_import_origin_cpf_idx on public.patient_import_origin (clinic_id, cpf_key) where cpf_key is not null;

alter table public.patient_import_batches
  add column if not exists updated_count integer not null default 0 check (updated_count >= 0),
  add column if not exists undone_at timestamptz,
  add column if not exists undone_by uuid references public.profiles(id) on delete set null,
  add column if not exists undone_count integer not null default 0 check (undone_count >= 0);

comment on column public.patient_import_origin.created is
  'true = o lote CRIOU este paciente (o "Desfazer este lote" pode apagá-lo se ainda sem uso); false = cadastro que já existia, só completado.';

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. Funções internas
-- ---------------------------------------------------------------------------------------------------------------------
-- CPF: 11 dígitos, não repetidos, dois dígitos verificadores.
create or replace function private.cpf_is_valid(p_cpf text)
returns boolean language plpgsql immutable set search_path = '' as $$
declare n integer; i integer; s integer; r integer;
begin
  if p_cpf is null or p_cpf !~ '^[0-9]{11}$' or p_cpf ~ '^([0-9])\1{10}$' then return false; end if;
  for n in 9..10 loop
    s := 0;
    for i in 1..n loop s := s + substr(p_cpf, i, 1)::integer * (n + 2 - i); end loop;
    r := (s * 10) % 11;
    if r = 10 then r := 0; end if;
    if r <> substr(p_cpf, n + 1, 1)::integer then return false; end if;
  end loop;
  return true;
end $$;

-- Todos os pacientes da clínica com que o candidato bate (motivo + paciente). Paciente removido (profile 'inactive') não conta.
-- E-mail: mesma regra de import_dup_reason (conta de paciente ou profissional), aqui devolvendo o paciente quando há.
create or replace function private.import_dup_matches(p_clinic uuid, p_email text, p_cpf_key text, p_phone_key text, p_name text, p_birth date)
returns table (reason text, patient_id uuid) language plpgsql stable security definer set search_path = '' as $$
begin
  if p_email is not null then
    return query
      select 'email'::text, pt.id
        from public.profiles pr
        join public.patients pt on pt.profile_id = pr.id and pt.clinic_id = p_clinic
       where pr.email is not null and lower(btrim(pr.email)) = lower(btrim(p_email)) and coalesce(pr.status, '') <> 'inactive';
    -- e-mail de conta de outra clínica ou de profissional: duplicado sem paciente desta clínica (não pode ser "atualizado")
    if not found and exists (
      select 1 from public.profiles pr
       where pr.email is not null and lower(btrim(pr.email)) = lower(btrim(p_email)) and coalesce(pr.status, '') <> 'inactive'
         and (exists (select 1 from public.patients pt where pt.profile_id = pr.id)
              or exists (select 1 from public.professionals po where po.profile_id = pr.id))
    ) then
      return query select 'email'::text, null::uuid;
    end if;
  end if;
  if p_cpf_key is not null then
    return query
      select 'cpf'::text, o.patient_id
        from public.patient_import_origin o
        join public.patients pt on pt.id = o.patient_id
        join public.profiles pr on pr.id = pt.profile_id
       where o.clinic_id = p_clinic and o.cpf_key = p_cpf_key and coalesce(pr.status, '') <> 'inactive';
  end if;
  if p_phone_key is not null then
    return query
      select 'telefone'::text, o.patient_id
        from public.patient_import_origin o
        join public.patients pt on pt.id = o.patient_id
        join public.profiles pr on pr.id = pt.profile_id
       where o.clinic_id = p_clinic and o.phone_key = p_phone_key and coalesce(pr.status, '') <> 'inactive';
  end if;
  if p_birth is not null and p_name is not null then
    return query
      select 'nome_nascimento'::text, pt.id
        from public.patients pt join public.profiles pr on pr.id = pt.profile_id
       where pt.clinic_id = p_clinic and pt.birth_date = p_birth and coalesce(pr.status, '') <> 'inactive'
         and lower(btrim(pr.full_name)) = lower(btrim(p_name));
  end if;
end $$;
revoke all on function private.cpf_is_valid(text), private.import_dup_matches(uuid, text, text, text, text, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 3. Chaves para a prévia: agora com o paciente e o CPF (campos novos; os antigos seguem iguais)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.patient_import_dedupe_keys(p_clinic uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if private.current_profile_id() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if not private.is_clinic_admin(p_clinic) then
    raise exception 'forbidden: PATIENT_IMPORT_ADMIN_REQUIRED' using errcode = '42501', hint = 'PATIENT_IMPORT_ADMIN_REQUIRED';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'patient_id', pt.id,
             'email', nullif(lower(btrim(coalesce(pr.email, ''))), ''),
             'name', btrim(pr.full_name),
             'birth_date', pt.birth_date,
             'phone_key', o.phone_key,
             'cpf_key', o.cpf_key))
      from public.patients pt
      join public.profiles pr on pr.id = pt.profile_id
      left join public.patient_import_origin o on o.patient_id = pt.id
     where pt.clinic_id = p_clinic and coalesce(pr.status, '') <> 'inactive'), '[]'::jsonb);
end $$;
revoke all on function public.patient_import_dedupe_keys(uuid) from public, anon;
grant execute on function public.patient_import_dedupe_keys(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 4. Importar (atômico) — agora com CPF e "atualizar o cadastro existente"
-- p_rows: [{line, name, email, phone, birth_date 'YYYY-MM-DD', cpf '11 dígitos', sex, goal, height_cm, weight_kg, force, update_patient_id}]
-- force=true só libera duplicado por telefone ou nome+nascimento; e-mail e CPF repetidos nunca entram como cadastro novo.
-- update_patient_id: o servidor confere que o paciente é desta clínica e que a linha de fato bate com ele; só completa o que está vazio.
-- Devolve {batch_id, imported, updated, duplicates, errors, results:[{line, status: importado|atualizado|duplicado|erro, reason, patient_id}]}.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.import_patients(p_clinic uuid, p_filename text, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c_max constant integer := 500;
  v_actor uuid := private.current_profile_id();
  v_file text := left(btrim(coalesce(p_filename, '')), 200);
  v_batch uuid := gen_random_uuid();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  r jsonb; v_line integer; v_name text; v_email text; v_phone text; v_pkey text; v_cpf text; v_birth date; v_sex text; v_goal text;
  v_height numeric; v_weight numeric; v_force boolean; v_reason text; v_pid uuid; v_upd uuid;
  v_results jsonb := '[]'::jsonb; v_imported integer := 0; v_updated integer := 0; v_dups integer := 0; v_errs integer := 0; v_total integer;
  v_seen_email text[] := '{}'; v_seen_cpf text[] := '{}'; v_seen_phone text[] := '{}'; v_seen_nb text[] := '{}';
  v_nb text; v_file_reason text; v_db_reason text; v_db_pids uuid[]; v_old public.patients%rowtype; v_changed text[];
  v_rank constant text[] := array['email', 'cpf', 'telefone', 'nome_nascimento'];
begin
  if v_actor is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_clinic is null then raise exception 'clinic_id required' using errcode = '22023'; end if;
  if not private.clinic_is_operational(p_clinic) then
    raise exception 'forbidden: clinic not operational' using errcode = '42501', hint = 'CLINIC_NOT_OPERATIONAL';
  end if;
  if not private.is_clinic_admin(p_clinic) then
    raise exception 'forbidden: PATIENT_IMPORT_ADMIN_REQUIRED' using errcode = '42501', hint = 'PATIENT_IMPORT_ADMIN_REQUIRED';
  end if;
  if v_file = '' then raise exception 'filename required' using errcode = '22023', hint = 'PATIENT_IMPORT_FILE_REQUIRED'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception 'rows must be an array' using errcode = '22023'; end if;
  v_total := jsonb_array_length(p_rows);
  if v_total = 0 then raise exception 'no rows' using errcode = '22023', hint = 'PATIENT_IMPORT_EMPTY'; end if;
  if v_total > c_max then
    raise exception 'too many rows (max %)', c_max using errcode = '22023', hint = 'PATIENT_IMPORT_TOO_MANY';
  end if;

  -- Uma importação por vez na clínica (também contra "Desfazer lote"): a rechecagem de duplicado e o insert não correm juntos.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vertexa:patient-import:' || p_clinic::text, 0));

  insert into public.patient_import_batches (id, clinic_id, actor_profile_id, source_filename, total_rows, imported_count, duplicate_count, error_count)
  values (v_batch, p_clinic, v_actor, v_file, v_total, 0, 0, 0);

  for r in select * from jsonb_array_elements(p_rows) loop
    v_line := coalesce((r ->> 'line')::integer, 0);
    v_name := nullif(btrim(coalesce(r ->> 'name', '')), '');
    v_email := lower(nullif(btrim(coalesce(r ->> 'email', '')), ''));
    v_phone := nullif(btrim(coalesce(r ->> 'phone', '')), '');
    v_pkey := private.import_phone_key(v_phone);
    v_cpf := nullif(regexp_replace(coalesce(r ->> 'cpf', ''), '\D', '', 'g'), '');
    v_sex := nullif(btrim(coalesce(r ->> 'sex', '')), '');
    v_goal := nullif(btrim(coalesce(r ->> 'goal', '')), '');
    v_force := coalesce((r ->> 'force')::boolean, false);
    v_upd := null; v_reason := null; v_birth := null; v_height := null; v_weight := null;
    begin
      v_birth := nullif(r ->> 'birth_date', '')::date;
      v_height := nullif(r ->> 'height_cm', '')::numeric;
      v_weight := nullif(r ->> 'weight_kg', '')::numeric;
      v_upd := nullif(btrim(coalesce(r ->> 'update_patient_id', '')), '')::uuid;
    exception when others then v_reason := 'dado_invalido';
    end;
    -- validação (o navegador já mostrou os erros; o servidor não confia nele)
    if v_reason is null then
      if v_name is null or char_length(v_name) > 200 then v_reason := 'nome';
      elsif v_email is not null and v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then v_reason := 'email';
      elsif v_cpf is not null and not private.cpf_is_valid(v_cpf) then v_reason := 'cpf_invalido';
      elsif v_phone is not null and v_pkey is null then v_reason := 'telefone';
      elsif v_birth is not null and (v_birth > v_today or v_birth < date '1900-01-01') then v_reason := 'nascimento';
      elsif v_sex is not null and v_sex not in ('feminino', 'masculino', 'outro') then v_reason := 'sexo';
      elsif v_height is not null and (v_height < 50 or v_height > 260) then v_reason := 'altura';
      elsif v_weight is not null and (v_weight < 20 or v_weight > 700) then v_reason := 'peso';
      end if;
    end if;
    if v_reason is not null then
      v_errs := v_errs + 1;
      v_results := v_results || jsonb_build_object('line', v_line, 'status', 'erro', 'reason', v_reason);
      continue;
    end if;

    -- duplicado: repetido no próprio lote (o primeiro vale) e/ou já na clínica; vale o motivo de maior prioridade
    v_nb := case when v_birth is not null then lower(v_name) || '|' || v_birth::text end;
    v_file_reason := case
      when v_email is not null and v_email = any (v_seen_email) then 'email'
      when v_cpf is not null and v_cpf = any (v_seen_cpf) then 'cpf'
      when v_pkey is not null and v_pkey = any (v_seen_phone) then 'telefone'
      when v_nb is not null and v_nb = any (v_seen_nb) then 'nome_nascimento' end;
    -- e-mail: serializa a decisão de identidade (mesma chave do create_patient) antes de olhar a base
    perform private.identity_email_lock(v_email);
    select m.reason into v_db_reason from private.import_dup_matches(p_clinic, v_email, v_cpf, v_pkey, v_name, v_birth) m
     order by array_position(v_rank, m.reason) limit 1;
    -- todos os pacientes da clínica com que a linha bate (para conferir o "atualizar")
    select coalesce(array_agg(distinct m.patient_id) filter (where m.patient_id is not null), '{}') into v_db_pids
      from private.import_dup_matches(p_clinic, v_email, v_cpf, v_pkey, v_name, v_birth) m;
    if v_db_reason is not null and (v_file_reason is null or array_position(v_rank, v_db_reason) < array_position(v_rank, v_file_reason)) then
      v_reason := v_db_reason;
    else
      v_reason := v_file_reason;
    end if;

    if v_upd is not null then
      -- ATUALIZAR: só se a linha de fato bate com esse paciente desta clínica e não é repetida dentro do arquivo
      if v_file_reason is not null or not (v_upd = any (v_db_pids)) then
        v_errs := v_errs + 1;
        v_results := v_results || jsonb_build_object('line', v_line, 'status', 'erro', 'reason', 'atualizar_sem_correspondencia');
        continue;
      end if;
      select * into v_old from public.patients pt where pt.id = v_upd and pt.clinic_id = p_clinic for update;
      v_changed := '{}';
      if v_old.birth_date is null and v_birth is not null then v_changed := array_append(v_changed, 'birth_date'); end if;
      if v_old.sex is null and v_sex is not null then v_changed := array_append(v_changed, 'sex'); end if;
      if nullif(btrim(coalesce(v_old.goal, '')), '') is null and v_goal is not null then v_changed := array_append(v_changed, 'goal'); end if;
      if v_old.height_cm is null and v_height is not null then v_changed := array_append(v_changed, 'height_cm'); end if;
      update public.patients pt
         set birth_date = coalesce(pt.birth_date, v_birth),
             sex = coalesce(pt.sex, v_sex),
             goal = coalesce(nullif(btrim(coalesce(pt.goal, '')), ''), v_goal),
             height_cm = coalesce(pt.height_cm, v_height)
       where pt.id = v_upd;
      -- telefone e CPF ficam na origem do cadastro (created = false: este lote NÃO criou o paciente, o desfazer não o apaga)
      if v_phone is not null or v_cpf is not null then
        insert into public.patient_import_origin (patient_id, clinic_id, batch_id, source_filename, phone, phone_key, cpf_key, created)
        values (v_upd, p_clinic, v_batch, v_file, v_phone, v_pkey, v_cpf, false)
        on conflict (patient_id) do update
          set phone = coalesce(public.patient_import_origin.phone, excluded.phone),
              phone_key = coalesce(public.patient_import_origin.phone_key, excluded.phone_key),
              cpf_key = coalesce(public.patient_import_origin.cpf_key, excluded.cpf_key);
        if v_phone is not null then v_changed := array_append(v_changed, 'phone'); end if;
        if v_cpf is not null then v_changed := array_append(v_changed, 'cpf'); end if;
      end if;
      if cardinality(v_changed) > 0 then
        insert into public.patient_registration_events (patient_id, profile_id, clinic_id, actor_profile_id, changed_fields, email_changed)
        values (v_upd, v_old.profile_id, p_clinic, v_actor, v_changed, false);
      end if;
      v_updated := v_updated + 1;
      v_results := v_results || jsonb_build_object('line', v_line, 'status', 'atualizado', 'patient_id', v_upd);
      continue;
    end if;

    if v_reason is not null and not (v_force and v_reason in ('telefone', 'nome_nascimento')) then
      v_dups := v_dups + 1;
      v_results := v_results || jsonb_build_object('line', v_line, 'status', 'duplicado', 'reason', v_reason);
      continue;
    end if;

    -- mesma porta do cadastro manual: profiles + patients + vínculo do chamador (create_patient exige admin; erro desfaz o lote)
    v_pid := public.create_patient(
      p_clinic, v_name, v_email, v_birth, v_sex, v_height, v_goal, v_weight, null,
      null, null, null, null, v_today);
    insert into public.patient_import_origin (patient_id, clinic_id, batch_id, source_filename, phone, phone_key, cpf_key, created)
    values (v_pid, p_clinic, v_batch, v_file, v_phone, v_pkey, v_cpf, true);

    if v_email is not null then v_seen_email := v_seen_email || v_email; end if;
    if v_cpf is not null then v_seen_cpf := v_seen_cpf || v_cpf; end if;
    if v_pkey is not null then v_seen_phone := v_seen_phone || v_pkey; end if;
    if v_nb is not null then v_seen_nb := v_seen_nb || v_nb; end if;
    v_imported := v_imported + 1;
    v_results := v_results || jsonb_build_object('line', v_line, 'status', 'importado', 'patient_id', v_pid);
  end loop;

  update public.patient_import_batches
     set imported_count = v_imported, updated_count = v_updated, duplicate_count = v_dups, error_count = v_errs
   where id = v_batch;

  return jsonb_build_object('batch_id', v_batch, 'imported', v_imported, 'updated', v_updated, 'duplicates', v_dups, 'errors', v_errs, 'results', v_results);
end $$;
revoke all on function public.import_patients(uuid, text, jsonb) from public, anon;
grant execute on function public.import_patients(uuid, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 5. Desfazer este lote
-- Para cada paciente que o lote CRIOU (origin.created) e que ainda existe: tenta a exclusão de cadastro NÃO utilizado já provada em
-- produção (delete_unused_patient_registration: sem conta de acesso, sem e-mail em conflito e sem nenhuma movimentação). Quem não passa
-- FICA e volta na lista com o motivo; nada é forçado. Cada paciente roda em sub-transação: um que falha não desfaz os demais.
-- Pode ser repetido enquanto sobrar paciente do lote. Devolve {removed, kept, kept_details:[{patient_id, name, reason}]}.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.undo_patient_import_batch(p_clinic uuid, p_batch uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := private.current_profile_id();
  v_b public.patient_import_batches%rowtype;
  r record; v_removed integer := 0; v_kept integer := 0; v_details jsonb := '[]'::jsonb; v_hint text;
begin
  if v_actor is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_clinic is null or p_batch is null then raise exception 'clinic and batch required' using errcode = '22023'; end if;
  if not private.clinic_is_operational(p_clinic) then
    raise exception 'forbidden: clinic not operational' using errcode = '42501', hint = 'CLINIC_NOT_OPERATIONAL';
  end if;
  if not private.is_clinic_admin(p_clinic) then
    raise exception 'forbidden: PATIENT_IMPORT_ADMIN_REQUIRED' using errcode = '42501', hint = 'PATIENT_IMPORT_ADMIN_REQUIRED';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vertexa:patient-import:' || p_clinic::text, 0));
  select * into v_b from public.patient_import_batches b where b.id = p_batch and b.clinic_id = p_clinic for update;
  if v_b.id is null then
    raise exception 'batch not found' using errcode = 'P0002', hint = 'PATIENT_IMPORT_BATCH_NOT_FOUND';
  end if;
  if v_b.undone_at is not null then
    raise exception 'batch already undone' using errcode = '55000', hint = 'PATIENT_IMPORT_ALREADY_UNDONE';
  end if;

  for r in
    select o.patient_id, pr.full_name
      from public.patient_import_origin o
      join public.patients pt on pt.id = o.patient_id and pt.clinic_id = p_clinic
      join public.profiles pr on pr.id = pt.profile_id
     where o.batch_id = p_batch and o.clinic_id = p_clinic and o.created
     order by o.imported_at, o.patient_id
  loop
    begin
      perform public.delete_unused_patient_registration(r.patient_id);
      v_removed := v_removed + 1;
    exception when others then
      get stacked diagnostics v_hint = pg_exception_hint;
      v_kept := v_kept + 1;
      v_details := v_details || jsonb_build_object('patient_id', r.patient_id, 'name', r.full_name,
                                                   'reason', coalesce(nullif(v_hint, ''), 'PATIENT_DELETE_NOT_ELIGIBLE'));
    end;
  end loop;

  update public.patient_import_batches
     set undone_count = undone_count + v_removed,
         undone_by = v_actor,
         undone_at = case when v_kept = 0 then now() else null end
   where id = p_batch;

  return jsonb_build_object('removed', v_removed, 'kept', v_kept, 'kept_details', v_details);
end $$;
comment on function public.undo_patient_import_batch(uuid, uuid) is
  'Quadro #2114 E5: desfaz um lote de importação apagando só os pacientes que ele criou e que ainda não têm uso (delete_unused_patient_registration). Admin da clínica. Quem tem atividade fica.';
revoke all on function public.undo_patient_import_batch(uuid, uuid) from public, anon;
grant execute on function public.undo_patient_import_batch(uuid, uuid) to authenticated;
