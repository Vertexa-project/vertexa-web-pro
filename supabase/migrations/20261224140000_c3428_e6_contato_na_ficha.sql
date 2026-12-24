-- Quadro #3428 (entrega 6): telefone, CPF, CEP e endereço na ficha do paciente; a importação passa a comparar com eles.
-- Só aditiva. update_patient_registration não muda: a função nova a chama e grava o contato na mesma transação.
--
-- Reversão:
--   recriar private.import_dup_matches e public.patient_import_dedupe_keys de 20261201170000;
--   recriar private.tg_patient_phone_from_import e seu gatilho de 20261224120000;
--   drop function public.save_patient_registration(uuid,text,text,date,text,numeric,text,numeric,numeric,date,text,text,text,text);
--   (o CPF preenchido a partir da importação continua também em patient_import_origin.)

-- 1) CPF que veio da importação: os antigos agora, os próximos pelo mesmo gatilho do telefone. Nunca troca o que já está na ficha.
update public.patients pt set cpf = o.cpf_key
  from public.patient_import_origin o, public.profiles pr
 where o.patient_id = pt.id and o.clinic_id = pt.clinic_id and pr.id = pt.profile_id and coalesce(pr.status, '') <> 'inactive'
   and pt.cpf is null and o.cpf_key ~ '^[0-9]{11}$';

create or replace function private.tg_patient_phone_from_import() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.phone_key ~ '^[0-9]{10,11}$' then
    update public.patients set phone = left(coalesce(new.phone, new.phone_key), 30), phone_key = new.phone_key
     where id = new.patient_id and clinic_id = new.clinic_id and phone_key is null;
  end if;
  if new.cpf_key ~ '^[0-9]{11}$' then
    update public.patients set cpf = new.cpf_key where id = new.patient_id and clinic_id = new.clinic_id and cpf is null;
  end if;
  return new;
end $$;
revoke all on function private.tg_patient_phone_from_import() from public, anon, authenticated;
drop trigger if exists trg_patient_phone_from_import on public.patient_import_origin;
create trigger trg_patient_phone_from_import after insert or update of phone_key, cpf_key on public.patient_import_origin
  for each row execute function private.tg_patient_phone_from_import();

-- 2) Importação: telefone e CPF da ficha valem; sem eles, os da importação anterior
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
      select 'cpf'::text, pt.id
        from public.patients pt
        join public.profiles pr on pr.id = pt.profile_id
        left join public.patient_import_origin o on o.patient_id = pt.id
       where pt.clinic_id = p_clinic and coalesce(pt.cpf, o.cpf_key) = p_cpf_key and coalesce(pr.status, '') <> 'inactive';
  end if;
  if p_phone_key is not null then
    return query
      select 'telefone'::text, pt.id
        from public.patients pt
        join public.profiles pr on pr.id = pt.profile_id
        left join public.patient_import_origin o on o.patient_id = pt.id
       where pt.clinic_id = p_clinic and coalesce(pt.phone_key, o.phone_key) = p_phone_key and coalesce(pr.status, '') <> 'inactive';
  end if;
  if p_birth is not null and p_name is not null then
    return query
      select 'nome_nascimento'::text, pt.id
        from public.patients pt join public.profiles pr on pr.id = pt.profile_id
       where pt.clinic_id = p_clinic and pt.birth_date = p_birth and coalesce(pr.status, '') <> 'inactive'
         and lower(btrim(pr.full_name)) = lower(btrim(p_name));
  end if;
end $$;
revoke all on function private.import_dup_matches(uuid, text, text, text, text, date) from public, anon, authenticated;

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
             'phone_key', coalesce(pt.phone_key, o.phone_key),
             'cpf_key', coalesce(pt.cpf, o.cpf_key)))
      from public.patients pt
      join public.profiles pr on pr.id = pt.profile_id
      left join public.patient_import_origin o on o.patient_id = pt.id
     where pt.clinic_id = p_clinic and coalesce(pr.status, '') <> 'inactive'), '[]'::jsonb);
end $$;
revoke all on function public.patient_import_dedupe_keys(uuid) from public, anon;
grant execute on function public.patient_import_dedupe_keys(uuid) to authenticated;

-- 3) Salvar cadastro e contato juntos. A autorização e a trava são as de update_patient_registration (administrador da clínica).
create or replace function public.save_patient_registration(p_patient_id uuid, p_full_name text, p_email text default null, p_birth_date date default null,
  p_sex text default null, p_height_cm numeric default null, p_goal text default null, p_start_weight numeric default null, p_target_weight numeric default null,
  p_start_date date default null, p_phone text default null, p_cpf text default null, p_postal_code text default null, p_address text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; v public.patients%rowtype; v_changed text[] := '{}';
  v_phone text := nullif(btrim(coalesce(p_phone, '')), ''); v_key text := private.import_phone_key(p_phone);
  v_cpf text := nullif(regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'), ''); v_cep text := nullif(regexp_replace(coalesce(p_postal_code, ''), '\D', '', 'g'), '');
  v_address text := nullif(btrim(coalesce(p_address, '')), '');
begin
  r := public.update_patient_registration(p_patient_id, p_full_name, p_email, p_birth_date, p_sex, p_height_cm, p_goal, p_start_weight, p_target_weight, p_start_date);
  if v_phone is not null and (v_key is null or char_length(v_phone) > 30) then
    raise exception 'invalid phone' using errcode = '22023', hint = 'PATIENT_PHONE_INVALID';
  end if;
  if v_cpf is not null and not private.cpf_is_valid(v_cpf) then raise exception 'invalid cpf' using errcode = '22023', hint = 'PATIENT_CPF_INVALID'; end if;
  if v_cep is not null and char_length(v_cep) <> 8 then raise exception 'invalid postal code' using errcode = '22023', hint = 'PATIENT_POSTAL_CODE_INVALID'; end if;
  if char_length(v_address) > 240 then raise exception 'invalid address' using errcode = '22023', hint = 'PATIENT_ADDRESS_INVALID'; end if;

  select * into v from public.patients where id = p_patient_id for update;
  if v_phone is distinct from v.phone then v_changed := v_changed || 'phone'::text; end if;
  if v_cpf is distinct from v.cpf then v_changed := v_changed || 'cpf'::text; end if;
  if v_cep is distinct from v.postal_code then v_changed := v_changed || 'postal_code'::text; end if;
  if v_address is distinct from v.address then v_changed := v_changed || 'address'::text; end if;
  if cardinality(v_changed) = 0 then return r; end if;
  update public.patients set phone = v_phone, phone_key = v_key, cpf = v_cpf, postal_code = v_cep, address = v_address where id = p_patient_id;
  insert into public.patient_registration_events (patient_id, profile_id, clinic_id, actor_profile_id, changed_fields, email_changed)
  values (p_patient_id, v.profile_id, v.clinic_id, private.current_profile_id(), v_changed, false);
  return r || jsonb_build_object('changed_fields', (r->'changed_fields') || to_jsonb(v_changed));
end $$;
revoke all on function public.save_patient_registration(uuid,text,text,date,text,numeric,text,numeric,numeric,date,text,text,text,text) from public, anon;
grant execute on function public.save_patient_registration(uuid,text,text,date,text,numeric,text,numeric,numeric,date,text,text,text,text) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261224140000', '20261224140000_c3428_e6_contato_na_ficha.sql', 'Quadro #3428 E6: contato do paciente na ficha e comparado na importacao.', 'C3428-E6')
on conflict (version) do nothing;
