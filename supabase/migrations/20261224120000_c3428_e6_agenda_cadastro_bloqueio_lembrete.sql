-- Quadro #3428 (entrega 6, C17): telefone do paciente, cadastro rápido pela agenda, bloqueio com repetição e lembrete no calendário.
-- Só aditiva: colunas novas (nulas), funções e gatilhos novos. create_patient, ag_add_block e a secretaria seguem como estão.
--
-- Reversão:
--   drop trigger if exists trg_patient_phone_from_import on public.patient_import_origin;
--   drop trigger if exists trg_patient_phone_from_request on public.ag_public_requests;
--   drop trigger if exists trg_patient_contact_erase on public.profiles;
--   drop function private.tg_patient_phone_from_import(), private.tg_patient_phone_from_request(), private.tg_patient_contact_erase(),
--     public.ag_quick_patient(uuid,text,text,text,date,text,text,text,uuid,boolean), public.ag_search_patients(uuid,text),
--     public.ag_add_block_series(uuid,uuid,jsonb,text,text), public.ag_remove_block_series(uuid), public.ag_calendar_extras(uuid,timestamptz,timestamptz),
--     public.ag_save_reminder(uuid,uuid,text,timestamptz,uuid,uuid), public.ag_delete_reminder(uuid), private.ag_can_schedule(uuid);
--   recriar public.my_data_export() de 20261103090000 (antes de tirar as colunas);
--   alter table public.patients drop column phone, drop column phone_key, drop column cpf, drop column postal_code, drop column address;
--   alter table public.ag_blocks drop column series_id;
--   alter table public.secretary_tasks drop column starts_at, drop column professional_id;
--   (apagar as colunas perde o que foi digitado depois da aplicação.)

-- ───────────────────────── 1) Colunas
alter table public.patients add column if not exists phone text check (phone is null or char_length(phone) <= 30);
alter table public.patients add column if not exists phone_key text check (phone_key is null or phone_key ~ '^[0-9]{10,11}$');
alter table public.patients add column if not exists cpf text check (cpf is null or cpf ~ '^[0-9]{11}$');
alter table public.patients add column if not exists postal_code text check (postal_code is null or postal_code ~ '^[0-9]{8}$');
alter table public.patients add column if not exists address text check (address is null or char_length(address) <= 240);
create index if not exists patients_phone_idx on public.patients (clinic_id, phone_key) where phone_key is not null;

alter table public.ag_blocks add column if not exists series_id uuid;
create index if not exists ag_blocks_series_idx on public.ag_blocks (series_id) where series_id is not null;

alter table public.secretary_tasks add column if not exists starts_at timestamptz;
alter table public.secretary_tasks add column if not exists professional_id uuid references public.professionals(id) on delete set null;
create index if not exists secretary_tasks_agenda_idx on public.secretary_tasks (clinic_id, starts_at) where starts_at is not null and done_at is null;

-- ───────────────────────── 2) Telefone dos pacientes antigos (importação primeiro; depois a página pública)
update public.patients pt set phone = coalesce(o.phone, o.phone_key), phone_key = o.phone_key
  from public.patient_import_origin o, public.profiles pr
 where o.patient_id = pt.id and o.clinic_id = pt.clinic_id and pr.id = pt.profile_id and coalesce(pr.status, '') <> 'inactive'
   and pt.phone_key is null and o.phone_key ~ '^[0-9]{10,11}$';

-- Só pedido conferido pela equipe ou que não foi ligado sozinho por e-mail a um cadastro que já existia (telefone não verificado).
update public.patients pt set phone = r.phone, phone_key = r.key
  from (select distinct on (q.patient_id) q.patient_id, q.clinic_id, q.phone, private.import_phone_key(q.phone) as key
          from public.ag_public_requests q
         where q.patient_id is not null and q.status <> 'descartado' and (q.handled_by_profile_id is not null or not q.linked_existing)
           and private.import_phone_key(q.phone) is not null
         order by q.patient_id, q.created_at desc) r, public.profiles pr
 where r.patient_id = pt.id and r.clinic_id = pt.clinic_id and pr.id = pt.profile_id and coalesce(pr.status, '') <> 'inactive'
   and pt.phone_key is null;

-- daqui para a frente: importação e pedido conferido preenchem o telefone vazio
create or replace function private.tg_patient_phone_from_import() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.phone_key ~ '^[0-9]{10,11}$' then
    update public.patients set phone = coalesce(new.phone, new.phone_key), phone_key = new.phone_key
     where id = new.patient_id and clinic_id = new.clinic_id and phone_key is null;
  end if;
  return new;
end $$;
drop trigger if exists trg_patient_phone_from_import on public.patient_import_origin;
create trigger trg_patient_phone_from_import after insert or update of phone_key on public.patient_import_origin for each row execute function private.tg_patient_phone_from_import();

create or replace function private.tg_patient_phone_from_request() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.patient_id is not null and new.handled_by_profile_id is not null and new.status <> 'descartado' and private.import_phone_key(new.phone) is not null then
    update public.patients set phone = new.phone, phone_key = private.import_phone_key(new.phone)
     where id = new.patient_id and clinic_id = new.clinic_id and phone_key is null;
  end if;
  return new;
end $$;
drop trigger if exists trg_patient_phone_from_request on public.ag_public_requests;
create trigger trg_patient_phone_from_request after update of patient_id, handled_by_profile_id on public.ag_public_requests for each row execute function private.tg_patient_phone_from_request();

-- LGPD: a anonimização da conta apaga também os dados de contato novos
create or replace function private.tg_patient_contact_erase() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'inactive' and new.full_name = 'Paciente removido' then
    update public.patients set phone = null, phone_key = null, cpf = null, postal_code = null, address = null where profile_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists trg_patient_contact_erase on public.profiles;
create trigger trg_patient_contact_erase after update of status, full_name on public.profiles for each row execute function private.tg_patient_contact_erase();

-- ───────────────────────── 3) Quem pode agendar: quem opera a agenda ou profissional que atende
create or replace function private.ag_can_schedule(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_clinic is not null and private.clinic_is_operational(p_clinic)
     and (private.ag_can_manage(p_clinic) or exists (select 1 from public.professionals pr
           where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and private.ag_is_clinical(pr.id)))
$$;
revoke all on function private.ag_can_schedule(uuid) from public, anon, authenticated;

-- ───────────────────────── 4) Cadastro rápido (nome e telefone). Não cria acesso nem liga conta existente.
create or replace function public.ag_quick_patient(p_clinic uuid, p_name text, p_phone text, p_email text default null, p_birth_date date default null,
  p_cpf text default null, p_postal_code text default null, p_address text default null, p_professional uuid default null, p_allow_duplicate boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_name text := btrim(coalesce(p_name, '')); v_key text := private.import_phone_key(p_phone); v_email text := lower(nullif(btrim(coalesce(p_email, '')), ''));
  v_cpf text := nullif(regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'), ''); v_cep text := nullif(regexp_replace(coalesce(p_postal_code, ''), '\D', '', 'g'), '');
  v_dups jsonb; v_profile uuid; v_id uuid;
begin
  if private.current_profile_id() is null or not private.ag_can_schedule(p_clinic) or not private.billing_clinical_product_permitted(p_clinic) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(v_name) not between 2 and 120 then raise exception 'INVALID_NAME' using errcode = '22023'; end if;
  if v_key is null then raise exception 'INVALID_PHONE' using errcode = '22023'; end if;
  if v_email is not null and (char_length(v_email) > 120 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'INVALID_EMAIL' using errcode = '22023'; end if;
  if p_birth_date is not null and (p_birth_date < date '1900-01-01' or p_birth_date > private.brt_date(now())) then raise exception 'INVALID_BIRTH_DATE' using errcode = '22023'; end if;
  if v_cpf is not null and not private.cpf_is_valid(v_cpf) then raise exception 'INVALID_CPF' using errcode = '22023'; end if;
  if v_cep is not null and char_length(v_cep) <> 8 then raise exception 'INVALID_POSTAL_CODE' using errcode = '22023'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vertexa:quick-patient:' || p_clinic::text || ':' || v_key, 0));
  -- nome só de quem a pessoa já pode ver; dos demais, só o aviso
  select jsonb_agg(jsonb_build_object('id', case when private.secretary_can_see_patient(pt.id) then pt.id end,
                                      'name', case when private.secretary_can_see_patient(pt.id) then pr.full_name end))
    into v_dups
    from public.patients pt join public.profiles pr on pr.id = pt.profile_id
   where pt.clinic_id = p_clinic and pt.phone_key = v_key and coalesce(pr.status, '') <> 'inactive';
  if v_dups is not null and not coalesce(p_allow_duplicate, false) then
    return jsonb_build_object('created', false, 'id', null, 'duplicates', v_dups);
  end if;

  perform private.identity_email_lock(v_email);
  if v_email is not null and exists (select 1 from public.profiles p where lower(btrim(p.email)) = v_email) then
    raise exception 'EMAIL_IN_USE' using errcode = '23505';
  end if;
  insert into public.profiles (role, full_name, email, status) values ('patient', v_name, v_email, 'active') returning id into v_profile;
  insert into public.patients (profile_id, clinic_id, birth_date, start_date, phone, phone_key, cpf, postal_code, address)
  values (v_profile, p_clinic, p_birth_date, private.brt_date(now()), left(btrim(p_phone), 30), v_key, v_cpf, v_cep, private.ag_clean(p_address, 240))
  returning id into v_id;

  -- vínculo: quem cadastrou, se atende; e o profissional da consulta, quando quem cadastra opera a agenda
  insert into public.professional_patient_links (professional_id, patient_id, is_external, status)
  select pr.id, v_id, false, 'active' from public.professionals pr
   where pr.clinic_id = p_clinic and private.ag_is_clinical(pr.id)
     and (pr.profile_id = private.current_profile_id() or (pr.id = p_professional and private.ag_can_manage(p_clinic)));
  return jsonb_build_object('created', true, 'id', v_id, 'duplicates', coalesce(v_dups, '[]'::jsonb));
end $$;

-- busca por nome (sem acento) ou telefone, só entre os pacientes que a pessoa já pode ver pela secretaria
create or replace function public.ag_search_patients(p_clinic uuid, p_query text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := translate(lower(btrim(coalesce(p_query, ''))), 'áàâãäéêëíïóôõöúüç', 'aaaaaeeeiioooouuc'); v_digits text;
begin
  if not private.ag_can_schedule(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(v_q) < 2 then return '[]'::jsonb; end if;
  v_digits := case when v_q ~ '^[0-9\s()+.-]+$' then regexp_replace(v_q, '\D', '', 'g') else '' end;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.full_name, 'phone', x.phone) order by x.full_name)
    from (select m.id, m.full_name, m.phone
            from (select pt.id, pr.full_name, pt.phone
                    from public.patients pt join public.profiles pr on pr.id = pt.profile_id
                   where pt.clinic_id = p_clinic and coalesce(pr.status, '') <> 'inactive'
                     and case when char_length(v_digits) >= 4 then coalesce(pt.phone_key, '') like '%' || v_digits || '%'
                              else (select bool_and(strpos(translate(lower(pr.full_name), 'áàâãäéêëíïóôõöúüç', 'aaaaaeeeiioooouuc'), w) > 0)
                                      from regexp_split_to_table(v_q, '\s+') w) end
                  offset 0) m
           where private.secretary_can_see_patient(m.id)
           order by m.full_name limit 8) x), '[]'::jsonb);
end $$;

-- ───────────────────────── 5) Bloqueio com repetição (a permissão e a validação são as de ag_add_block)
create or replace function public.ag_add_block_series(p_clinic uuid, p_professional uuid, p_periods jsonb, p_kind text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p jsonb; r jsonb; v_n int; v_series uuid; v_conf int := 0;
begin
  v_n := case when jsonb_typeof(p_periods) = 'array' then jsonb_array_length(p_periods) else 0 end;
  if v_n < 1 or v_n > 60 then raise exception 'INVALID_BLOCK' using errcode = '22023'; end if;
  if v_n > 1 then v_series := gen_random_uuid(); end if;
  for p in select * from jsonb_array_elements(p_periods) loop
    r := public.ag_add_block(p_clinic, p_professional, (p->>'starts_at')::timestamptz, (p->>'ends_at')::timestamptz, p_kind, p_note);
    if v_series is not null then update public.ag_blocks set series_id = v_series where id = (r->>'id')::uuid; end if;
    v_conf := v_conf + (r->>'conflicts')::int;
  end loop;
  return jsonb_build_object('created', v_n, 'conflicts', v_conf);
end $$;

-- apaga este bloqueio e os seguintes da mesma repetição
create or replace function public.ag_remove_block_series(p_id uuid) returns integer language plpgsql security definer set search_path = '' as $$
declare k public.ag_blocks; v_id uuid; v_n int := 0;
begin
  select * into k from public.ag_blocks where id = p_id;
  if k.id is null then raise exception 'BLOCK_NOT_FOUND' using errcode = 'P0002'; end if;
  for v_id in select b.id from public.ag_blocks b
               where b.id = k.id or (b.series_id = k.series_id and b.clinic_id = k.clinic_id and b.starts_at >= k.starts_at) loop
    perform public.ag_remove_block(v_id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- ───────────────────────── 6) Bloqueios e lembretes no calendário (só equipe; o motivo nunca sai para paciente)
create or replace function public.ag_calendar_extras(p_clinic uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_mgr boolean;
begin
  if not private.ag_can_schedule(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  v_mgr := private.ag_can_manage(p_clinic);
  return jsonb_build_object(
    'blocks', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'professional_id', b.professional_id, 'kind', b.kind, 'starts_at', b.starts_at, 'ends_at', b.ends_at,
          'note', b.note, 'series_id', b.series_id, 'can_edit', case when b.professional_id is null then v_mgr else private.ag_can_config(b.professional_id) end) order by b.starts_at)
        from public.ag_blocks b
       where b.clinic_id = p_clinic and b.starts_at < p_to and b.ends_at > p_from
         and (v_mgr or b.professional_id is null or private.owns_professional(b.professional_id))), '[]'::jsonb),
    'reminders', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'starts_at', t.starts_at, 'due_on', t.due_on, 'patient_id', t.patient_id,
          'patient_name', pr.full_name, 'professional_id', t.professional_id) order by t.starts_at, t.due_on)
        from public.secretary_tasks t
        left join public.patients pt on pt.id = t.patient_id and pt.clinic_id = t.clinic_id
        left join public.profiles pr on pr.id = pt.profile_id
       where t.clinic_id = p_clinic and t.done_at is null
         and ((t.starts_at >= p_from and t.starts_at < p_to)
           or (t.starts_at is null and t.due_on >= private.brt_date(p_from) and t.due_on <= private.brt_date(p_to - interval '1 second')))
         and (t.patient_id is null or private.secretary_can_see_patient(t.patient_id))), '[]'::jsonb));
end $$;

-- ───────────────────────── 7) Lembrete = tarefa da secretaria com hora (e profissional opcional)
create or replace function public.ag_save_reminder(p_clinic uuid, p_id uuid, p_title text, p_starts_at timestamptz, p_patient uuid default null, p_professional uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id; v_title text := nullif(btrim(coalesce(p_title, '')), ''); t public.secretary_tasks;
begin
  if not private.ag_can_schedule(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_starts_at is null or v_title is null or char_length(v_title) > 140 then raise exception 'INVALID_REMINDER' using errcode = '22023'; end if;
  if p_professional is not null and (private.ag_pro_clinic(p_professional) is distinct from p_clinic or not private.ag_is_clinical(p_professional)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_patient is not null and (private.patient_clinic(p_patient) is distinct from p_clinic or not private.secretary_can_see_patient(p_patient)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_id is null then
    v_id := public.create_secretary_task(p_clinic, v_title, p_patient, private.brt_date(p_starts_at));
  else
    select * into t from public.secretary_tasks where id = v_id and clinic_id = p_clinic;
    if t.id is null then raise exception 'REMINDER_NOT_FOUND' using errcode = 'P0002'; end if;
    if t.patient_id is not null and not private.secretary_can_see_patient(t.patient_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  end if;
  update public.secretary_tasks set title = v_title, patient_id = p_patient, due_on = private.brt_date(p_starts_at), starts_at = p_starts_at,
         professional_id = p_professional, updated_at = now() where id = v_id;
  return v_id;
end $$;

create or replace function public.ag_delete_reminder(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare t public.secretary_tasks;
begin
  select * into t from public.secretary_tasks where id = p_id;
  if t.id is null then raise exception 'REMINDER_NOT_FOUND' using errcode = 'P0002'; end if;
  if not private.ag_can_schedule(t.clinic_id) or (t.patient_id is not null and not private.secretary_can_see_patient(t.patient_id)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from public.secretary_tasks where id = p_id;
end $$;

-- LGPD: a cópia dos dados que o próprio paciente baixa traz também o contato novo (mesmo acesso de antes)
create or replace function public.my_data_export()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_pat uuid; v_out jsonb; t text;
  tabs text[] := array['weight_logs','meal_logs','activity_events','activity_sessions','sleep_logs','supplements','supplement_intakes',
    'body_assessments','nutrition_plans','workout_plans','workout_session_logs','rest_days','progress_photos','patient_achievements',
    'notifications','weekly_team_notes','media_consents','patient_documents'];
  rows jsonb;
begin
  select p.id into v_pat from public.patients p where p.profile_id = private.current_profile_id() limit 1;
  if v_pat is null then raise exception 'not a patient' using errcode = '42501'; end if;
  select jsonb_build_object(
      'exportado_em', now(),
      'perfil', (select to_jsonb(x) from (select pr.full_name, pr.email, pr.created_at from public.profiles pr where pr.id = private.current_profile_id()) x),
      'cadastro', (select to_jsonb(x) from (select birth_date, sex, height_cm, goal, start_date, start_weight, current_weight, target_weight, phone, cpf, postal_code, address from public.patients where id = v_pat) x))
    into v_out;
  foreach t in array tabs loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where x.patient_id = $1', t) into rows using v_pat;
    v_out := v_out || jsonb_build_object(t, rows);
  end loop;
  return v_out;
end $$;

-- ───────────────────────── 8) Permissões
revoke all on function private.tg_patient_phone_from_import(), private.tg_patient_phone_from_request(), private.tg_patient_contact_erase() from public, anon, authenticated;
revoke all on function public.ag_quick_patient(uuid,text,text,text,date,text,text,text,uuid,boolean), public.ag_search_patients(uuid,text),
  public.ag_add_block_series(uuid,uuid,jsonb,text,text), public.ag_remove_block_series(uuid), public.ag_calendar_extras(uuid,timestamptz,timestamptz),
  public.ag_save_reminder(uuid,uuid,text,timestamptz,uuid,uuid), public.ag_delete_reminder(uuid) from public, anon;
grant execute on function public.ag_quick_patient(uuid,text,text,text,date,text,text,text,uuid,boolean), public.ag_search_patients(uuid,text),
  public.ag_add_block_series(uuid,uuid,jsonb,text,text), public.ag_remove_block_series(uuid), public.ag_calendar_extras(uuid,timestamptz,timestamptz),
  public.ag_save_reminder(uuid,uuid,text,timestamptz,uuid,uuid), public.ag_delete_reminder(uuid) to authenticated;
