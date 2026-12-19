-- Quadro #2570 · Entrega 1 — Importar a exportação da Doctoralia (pacientes, consultas antigas, notas clínicas e anexos).
-- NÃO APLICADA na clínica real por quem escreveu: aplicar pelo fluxo normal de migração do projeto. Aditiva e idempotente.
--
-- O que muda:
--   1. appointments.origin aceita 'importacao'. Consulta importada NUNCA dispara aviso: os 4 gatilhos que enviam ou criam coisas
--      (pre_consulta, zz_msg, tele_room, ag_after) passam a sair quando origin = 'importacao' e a consulta já passou.
--      (Se alguém depois remarcar a consulta importada para o futuro, os gatilhos voltam a valer, como em qualquer consulta.)
--   2. public.doctoralia_import_runs / doctoralia_import_items: marca de origem (id da Doctoralia -> id no Vertexa). A chave
--      única (clinic_id, kind, source_id) é o que impede importar duas vezes. Só admin da clínica lê; ninguém grava direto.
--   3. RPCs (só admin da clínica, uma importação por vez por clínica, atômicas por lote):
--        doctoralia_import_patients / _appointments / _notes / _files / _map / _undo.
--      Pacientes passam por public.import_patients (duplicados por e-mail, CPF, telefone, nome+nascimento; sem conta de acesso,
--      sem convite). Notas viram atendimento finalizado + prontuário (aparecem no Histórico do paciente como "Consulta em ...").
--      Anexos viram patient_documents no bucket privado patient-documents (caminho <patient_id>/...).
--   4. doctoralia_import_undo: apaga só o que a importação criou e ainda não tem uso (consulta sem financeiro/pré-consulta,
--      nota, anexo, paciente via delete_unused_patient_registration). Devolve os caminhos de arquivo para o script limpar o storage.
--   5. Cadastro importado que ainda não entrou no app (profile sem auth_user_id) fica FORA das campanhas e do reengajamento
--      automáticos (private.run_campaigns / run_reengagement): até a pessoa entrar de verdade, nada é enviado a ela.
--   6. clinical_encounter_guard deixa apagar o atendimento finalizado SÓ no desfazer da importação (sessão marcada + item registrado).
--
-- Rollback (nesta ordem; só desfaz a estrutura, os dados importados antes se desfazem com doctoralia_import_undo):
--   drop function public.doctoralia_import_undo(uuid, uuid), public.doctoralia_import_map(uuid, text),
--     public.doctoralia_import_files(uuid, uuid, uuid, jsonb), public.doctoralia_import_notes(uuid, uuid, uuid, jsonb),
--     public.doctoralia_import_appointments(uuid, uuid, uuid, jsonb), public.doctoralia_import_patients(uuid, uuid, jsonb);
--   recriar private.tg_appointments_tele_room / ag_after / pre_consulta / zz_msg, private.clinical_encounter_guard,
--     private.run_campaigns e private.run_reengagement sem as linhas marcadas "-- C2570" (migrations anteriores);
--   drop function private.doctoralia_automation_blocked(uuid), private.doctoralia_admin_gate(uuid);
--   drop table public.doctoralia_import_items, public.doctoralia_import_runs;
--   alter table public.appointments drop constraint appointments_origin_check,
--     add constraint appointments_origin_check check (origin in ('painel','paciente','pedido','pagina_publica'));

-- ---------------------------------------------------------------------------------------------------------------------
-- 1. Origem 'importacao'
-- ---------------------------------------------------------------------------------------------------------------------
alter table public.appointments drop constraint if exists appointments_origin_check;
alter table public.appointments add constraint appointments_origin_check
  check (origin = any (array['painel'::text, 'paciente'::text, 'pedido'::text, 'pagina_publica'::text, 'importacao'::text]));

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. Marca de origem
-- ---------------------------------------------------------------------------------------------------------------------
create table if not exists public.doctoralia_import_runs (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  actor_profile_id uuid references public.profiles(id) on delete set null,
  label text not null default 'doctoralia' check (char_length(label) between 1 and 200),
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
create index if not exists doctoralia_import_runs_clinic_idx on public.doctoralia_import_runs (clinic_id, created_at desc);

create table if not exists public.doctoralia_import_items (
  id bigint generated always as identity primary key,
  run_id uuid not null references public.doctoralia_import_runs(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  kind text not null check (kind in ('patient', 'appointment', 'note', 'file')),
  source_id text not null check (char_length(source_id) between 1 and 400),
  target_id uuid not null,
  created boolean not null default true,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (clinic_id, kind, source_id)
);
create index if not exists doctoralia_import_items_run_idx on public.doctoralia_import_items (run_id, kind);
create index if not exists doctoralia_import_items_target_idx on public.doctoralia_import_items (kind, target_id);

alter table public.doctoralia_import_runs enable row level security;
alter table public.doctoralia_import_items enable row level security;
revoke all on public.doctoralia_import_runs, public.doctoralia_import_items from public, anon, authenticated;
grant select on public.doctoralia_import_runs, public.doctoralia_import_items to authenticated;
drop policy if exists doctoralia_import_runs_select on public.doctoralia_import_runs;
create policy doctoralia_import_runs_select on public.doctoralia_import_runs for select to authenticated using (private.is_clinic_admin(clinic_id));
drop policy if exists doctoralia_import_items_select on public.doctoralia_import_items;
create policy doctoralia_import_items_select on public.doctoralia_import_items for select to authenticated using (private.is_clinic_admin(clinic_id));

-- ---------------------------------------------------------------------------------------------------------------------
-- 3. Funções internas
-- ---------------------------------------------------------------------------------------------------------------------
-- Porta comum das RPCs: autenticado, clínica operacional, admin, trava de uma importação por vez (a mesma do import_patients).
create or replace function private.doctoralia_admin_gate(p_clinic uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := private.current_profile_id();
begin
  if v_actor is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_clinic is null then raise exception 'clinic_id required' using errcode = '22023'; end if;
  if not private.clinic_is_operational(p_clinic) then
    raise exception 'forbidden: clinic not operational' using errcode = '42501', hint = 'CLINIC_NOT_OPERATIONAL';
  end if;
  if not private.is_clinic_admin(p_clinic) then
    raise exception 'forbidden: PATIENT_IMPORT_ADMIN_REQUIRED' using errcode = '42501', hint = 'PATIENT_IMPORT_ADMIN_REQUIRED';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vertexa:patient-import:' || p_clinic::text, 0));
  return v_actor;
end $$;
revoke all on function private.doctoralia_admin_gate(uuid) from public, anon, authenticated;

-- Paciente que a Doctoralia criou e que ainda não entrou no app: fora de campanha e reengajamento automáticos.
create or replace function private.doctoralia_automation_blocked(p_patient uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.doctoralia_import_items i
      join public.patients pt on pt.id = i.target_id
      join public.profiles pr on pr.id = pt.profile_id
     where i.kind = 'patient' and i.target_id = p_patient and i.created and pr.auth_user_id is null)
$$;
revoke all on function private.doctoralia_automation_blocked(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 4. Gatilhos da agenda: consulta importada (origin 'importacao') que já passou não envia nem cria nada  -- C2570
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function private.tg_appointments_tele_room()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.origin = 'importacao' and new.starts_at <= now() then return new; end if;   -- C2570
  if new.unit_id is not null and new.situation not in ('cancelada_profissional', 'cancelada_paciente')
     and exists (select 1 from public.clinic_units u where u.id = new.unit_id and u.clinic_id = new.clinic_id and u.is_telemedicine) then
    insert into public.appointment_tele_rooms (appointment_id, clinic_id, room, origin) values (new.id, new.clinic_id, private.tele_room_name(), 'auto')
    on conflict (appointment_id) do nothing;
  end if;
  return new;
end $$;

create or replace function private.tg_appointments_ag_after()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.origin = 'importacao' and new.starts_at <= now() then return new; end if;   -- C2570
  begin
    perform private.ag_sync_reminder(new);
  exception when others then
    raise warning 'ag lembrete trigger ignorado: %', sqlerrm;
  end;
  return new;
end $$;

create or replace function private.tg_appointments_zz_msg()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_q boolean := false; v_canc text[] := array['cancelada_profissional','cancelada_paciente']; v_act text[] := array['agendada','confirmada'];
begin
  if new.origin = 'importacao' and new.starts_at <= now() then return new; end if;   -- C2570
  begin
    if new.type in ('consulta','retorno') and new.starts_at > now() then
      if tg_op = 'INSERT' then
        if new.situation = any (v_act) then v_q := private.ag_msg_enqueue(new, 'confirmacao'); end if;
      elsif new.situation = any (v_canc) and not (old.situation = any (v_canc)) then
        v_q := private.ag_msg_enqueue(new, 'cancelamento');
      elsif old.situation = any (v_canc) and new.situation = any (v_act) then
        v_q := private.ag_msg_enqueue(new, 'confirmacao');
      elsif new.starts_at is distinct from old.starts_at and new.situation = any (v_act) and old.starts_at > now() then
        v_q := private.ag_msg_enqueue(new, 'remarcacao');
      end if;
      if v_q then perform private.ag_dispatch(new.clinic_id, new.id); end if;
    end if;
  exception when others then
    raise warning 'ag mensagens automáticas ignoradas: %', sqlerrm;
  end;
  return new;
end $$;

create or replace function private.tg_appointments_pre_consulta()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_auto boolean;
begin
  begin
    if tg_op = 'DELETE' then
      update public.pre_consultas set status = 'cancelada', canceled_at = now()
       where appointment_id = old.id and status in ('enviada','rascunho');
      return old;
    end if;
    if new.origin = 'importacao' and new.starts_at <= now() then return new; end if;   -- C2570
    select coalesce(s.auto_send, false) into v_auto from (select 1) x left join public.pre_consulta_settings s on s.clinic_id = new.clinic_id;
    if tg_op = 'INSERT' then
      if v_auto and new.type = 'consulta' and new.patient_id is not null and new.status <> 'desmarcado' and new.starts_at > now() then
        perform private.pre_consulta_open(new.patient_id, new.id, new.starts_at, 'auto', null);
      end if;
    else
      if new.status = 'desmarcado' or new.type <> 'consulta' or new.patient_id is distinct from old.patient_id then
        update public.pre_consultas set status = 'cancelada', canceled_at = now()
         where appointment_id = new.id and status in ('enviada','rascunho');
      elsif new.starts_at is distinct from old.starts_at then
        update public.pre_consultas set appointment_starts_at = new.starts_at where appointment_id = new.id and status <> 'cancelada';
      end if;
      if v_auto and new.type = 'consulta' and new.patient_id is not null and new.status <> 'desmarcado' and new.starts_at > now()
         and (old.status = 'desmarcado' or old.type <> 'consulta' or old.patient_id is distinct from new.patient_id) then
        perform private.pre_consulta_open(new.patient_id, new.id, new.starts_at, 'auto', null);
      end if;
    end if;
  exception when others then
    raise warning 'pre_consulta trigger ignorado: %', sqlerrm;
  end;
  return coalesce(new, old);
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 5. Atendimento finalizado só some no desfazer da importação                                    -- C2570
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function private.clinical_encounter_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'finalizado' then
      if coalesce(current_setting('vertexa.doctoralia_undo', true), '') = '1'
         and exists (select 1 from public.doctoralia_import_items i where i.kind = 'note' and i.target_id = old.id and i.created) then
        return old;   -- C2570
      end if;
      raise exception 'ENCOUNTER_FINALIZED' using errcode = '22023';
    end if;
    return old;
  end if;
  if old.status = 'finalizado' then
    if new.status is distinct from old.status
       or new.finalized_at is distinct from old.finalized_at
       or new.final_fields is distinct from old.final_fields
       or new.template_snapshot is distinct from old.template_snapshot
       or new.patient_id is distinct from old.patient_id
       or new.professional_id is distinct from old.professional_id
       or new.consent_given_at is distinct from old.consent_given_at then
      raise exception 'ENCOUNTER_FINALIZED' using errcode = '22023';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 6. Campanhas e reengajamento: cadastro importado ainda sem app fica de fora                    -- C2570
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function private.run_campaigns(p_clinic uuid default null::uuid, p_today date default null::date)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  c record; r record; v_today date := coalesce(p_today, private.brt_date(now()));
  v_sent integer := 0; v_key text; v_ok boolean; v_n integer; v_age integer; v_idle integer; v_id uuid;
  v_type text;
begin
  for c in select * from public.campaigns
            where is_active and trigger is not null and clinic_id is not null
              and (p_clinic is null or clinic_id = p_clinic)
              and private.clinic_is_operational(clinic_id)
            order by created_at
  loop
    v_type := case c.trigger when 'welcome' then 'professional' when 'reactivation' then 'retention'
                             when 'birthday' then 'motivation' else 'reminder' end;
    for r in select pt.id as patient_id, pt.birth_date, pr.full_name, private.brt_date(pr.created_at) as join_day
               from public.patients pt join public.profiles pr on pr.id = pt.profile_id
              where pt.clinic_id = c.clinic_id and pr.status = 'active'
                and not private.doctoralia_automation_blocked(pt.id)   -- C2570
    loop
      v_ok := false; v_key := null;
      v_age := v_today - r.join_day;
      if c.trigger = 'welcome' then
        v_ok := v_age between 0 and 7; v_key := 'once';
      elsif c.trigger in ('checkin','return') then
        v_n := coalesce(c.days_threshold, case c.trigger when 'checkin' then 15 else 30 end);
        v_ok := v_age >= v_n and (v_age % v_n) <= 2; v_key := (v_age / v_n)::text;
      elsif c.trigger = 'reactivation' then
        v_n := coalesce(c.days_threshold, 7);
        v_idle := v_today - private.patient_last_activity_day(r.patient_id);
        v_ok := v_idle >= v_n; v_key := (v_today - v_idle)::text;
      elsif c.trigger = 'birthday' then
        v_ok := r.birth_date is not null
                and extract(month from r.birth_date) = extract(month from v_today)
                and extract(day from r.birth_date) = extract(day from v_today);
        v_key := extract(year from v_today)::text;
      end if;
      continue when not v_ok;
      insert into public.campaign_sends (campaign_id, patient_id, period_key) values (c.id, r.patient_id, v_key)
        on conflict do nothing returning id into v_id;
      continue when v_id is null;
      insert into public.notifications (patient_id, type, title, body)
        values (r.patient_id, v_type, private.campaign_render(coalesce(c.title, c.name), r.full_name),
                private.campaign_render(coalesce(c.message_template, ''), r.full_name));
      v_sent := v_sent + 1;
    end loop;
  end loop;
  return v_sent;
end $$;

create or replace function private.run_reengagement(p_clinic uuid default null::uuid, p_today date default null::date, p_sim boolean default false)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  s public.reengagement_settings; r record; v_today date := coalesce(p_today, private.brt_date(now()));
  v_sent integer := 0; v_anchor date; v_idle integer; v_last_step integer; v_last_on date; v_next integer; v_need integer;
begin
  for s in select * from public.reengagement_settings
            where is_active and (p_clinic is null or clinic_id = p_clinic) and private.clinic_is_operational(clinic_id)
            order by clinic_id
  loop
    for r in select pt.id as patient_id, pr.full_name
               from public.patients pt join public.profiles pr on pr.id = pt.profile_id
              where pt.clinic_id = s.clinic_id and pr.status = 'active'
                and not private.doctoralia_automation_blocked(pt.id)   -- C2570
    loop
      v_anchor := private.brt_date(private.patient_last_interaction_at(r.patient_id));
      v_idle := v_today - v_anchor;
      continue when v_idle < s.day_1;
      select x.step, x.sent_on into v_last_step, v_last_on from public.reengagement_sends x
       where x.patient_id = r.patient_id and x.anchor_day = v_anchor order by x.step desc limit 1;
      v_next := coalesce(v_last_step, 0) + 1;
      continue when v_next > 3;
      v_need := case v_next when 1 then s.day_1 when 2 then s.day_2 else s.day_3 end;
      continue when v_idle < v_need;
      continue when v_last_on is not null and v_last_on >= v_today;   -- no máximo uma etapa por dia
      if private.reengagement_deliver(s, r.patient_id, r.full_name, v_next, v_anchor, v_today, p_sim) then v_sent := v_sent + 1; end if;
    end loop;
  end loop;
  return v_sent;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 7. RPC: pacientes
-- p_rows: [{line, source_id, name, email, phone, birth_date 'YYYY-MM-DD', cpf, sex, force}]  (máx. 500)
--   force=true (só para telefone repetido com OUTRA pessoa, decidido pelo script) cria cadastro próprio; e-mail e CPF repetidos nunca criam.
-- Devolve {results:[{line, source_id, status: importado|existente|ja_importado|erro, reason, patient_id}]}
--   existente = a linha bate com paciente que a clínica já tinha (ou com outra linha do arquivo): só liga, não cria nem altera.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.doctoralia_import_patients(p_clinic uuid, p_run uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid; r jsonb; v_todo jsonb := '[]'::jsonb; v_res jsonb; x jsonb; v_out jsonb := '[]'::jsonb;
  v_src text; v_cpf text; v_line integer; v_pid uuid; v_match uuid; v_status text; v_by_line jsonb := '{}'::jsonb;
  v_email text; v_phone text; v_name text; v_birth date;
begin
  v_actor := private.doctoralia_admin_gate(p_clinic);
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 500 then
    raise exception 'rows must be an array of 1..500' using errcode = '22023';
  end if;
  insert into public.doctoralia_import_runs (id, clinic_id, actor_profile_id) values (p_run, p_clinic, v_actor) on conflict (id) do nothing;
  if not exists (select 1 from public.doctoralia_import_runs where id = p_run and clinic_id = p_clinic) then
    raise exception 'run belongs to another clinic' using errcode = '42501';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_src := nullif(btrim(r ->> 'source_id'), '');
    v_line := coalesce((r ->> 'line')::integer, 0);
    v_by_line := v_by_line || jsonb_build_object(v_line::text, v_src);
    if v_src is null then
      v_out := v_out || jsonb_build_object('line', v_line, 'status', 'erro', 'reason', 'sem_id');
    elsif exists (select 1 from public.doctoralia_import_items where clinic_id = p_clinic and kind = 'patient' and source_id = v_src) then
      v_out := v_out || jsonb_build_object('line', v_line, 'source_id', v_src, 'status', 'ja_importado',
        'patient_id', (select target_id from public.doctoralia_import_items where clinic_id = p_clinic and kind = 'patient' and source_id = v_src));
    else
      v_cpf := nullif(regexp_replace(coalesce(r ->> 'cpf', ''), '\D', '', 'g'), '');
      if v_cpf is not null and not private.cpf_is_valid(v_cpf) then v_cpf := null; end if;   -- CPF inválido não derruba o cadastro
      v_todo := v_todo || (r - 'source_id' - 'cpf' || jsonb_build_object('line', v_line, 'cpf', v_cpf, 'force', coalesce((r ->> 'force')::boolean, false)));
    end if;
  end loop;

  if jsonb_array_length(v_todo) > 0 then
    v_res := public.import_patients(p_clinic, 'doctoralia:' || p_run::text, v_todo);
    for x in select * from jsonb_array_elements(v_res -> 'results') loop
      v_line := (x ->> 'line')::integer; v_src := v_by_line ->> v_line::text;
      v_status := x ->> 'status';
      if v_status = 'importado' then
        v_pid := (x ->> 'patient_id')::uuid;
        insert into public.doctoralia_import_items (run_id, clinic_id, kind, source_id, target_id, created) values (p_run, p_clinic, 'patient', v_src, v_pid, true);
        v_out := v_out || jsonb_build_object('line', v_line, 'source_id', v_src, 'status', 'importado', 'patient_id', v_pid);
      elsif v_status = 'duplicado' then
        -- liga ao cadastro que já existe (da clínica ou de outra linha deste arquivo), sem criar nem mudar nada
        select e.value into r from jsonb_array_elements(v_todo) e where (e.value ->> 'line')::integer = v_line;
        v_name := r ->> 'name'; v_email := lower(nullif(btrim(coalesce(r ->> 'email', '')), '')); v_phone := r ->> 'phone';
        v_birth := nullif(r ->> 'birth_date', '')::date; v_cpf := nullif(regexp_replace(coalesce(r ->> 'cpf', ''), '\D', '', 'g'), '');
        select m.patient_id into v_match from private.import_dup_matches(p_clinic, v_email, v_cpf, private.import_phone_key(v_phone), v_name, v_birth) m
         where m.patient_id is not null order by array_position(array['email', 'cpf', 'telefone', 'nome_nascimento'], m.reason) limit 1;
        if v_match is null then
          v_out := v_out || jsonb_build_object('line', v_line, 'source_id', v_src, 'status', 'erro', 'reason', 'duplicado_sem_paciente_na_clinica:' || coalesce(x ->> 'reason', ''));
        else
          insert into public.doctoralia_import_items (run_id, clinic_id, kind, source_id, target_id, created, meta)
          values (p_run, p_clinic, 'patient', v_src, v_match, false, jsonb_build_object('reason', x ->> 'reason'));
          v_out := v_out || jsonb_build_object('line', v_line, 'source_id', v_src, 'status', 'existente', 'reason', x ->> 'reason', 'patient_id', v_match);
        end if;
      else
        v_out := v_out || jsonb_build_object('line', v_line, 'source_id', v_src, 'status', 'erro', 'reason', x ->> 'reason');
      end if;
    end loop;
  end if;
  return jsonb_build_object('results', v_out);
end $$;
revoke all on function public.doctoralia_import_patients(uuid, uuid, jsonb) from public, anon;
grant execute on function public.doctoralia_import_patients(uuid, uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 8. RPC: consultas históricas (todas no passado; origin 'importacao'; gatilhos de envio ficam quietos)
-- p_rows: [{source_id, patient_source_id, starts_at, ends_at, timezone, unit_id, service_id, situation, type, title, notes}]
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.doctoralia_import_appointments(p_clinic uuid, p_run uuid, p_professional uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r jsonb; v_src text; v_pat uuid; v_id uuid; v_out jsonb := '[]'::jsonb; v_start timestamptz; v_end timestamptz; v_sit text;
begin
  perform private.doctoralia_admin_gate(p_clinic);
  if not exists (select 1 from public.doctoralia_import_runs where id = p_run and clinic_id = p_clinic) then
    raise exception 'run not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.professionals where id = p_professional and clinic_id = p_clinic) then
    raise exception 'professional not in clinic' using errcode = '22023';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'rows must be an array of at most 500' using errcode = '22023'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_src := nullif(btrim(r ->> 'source_id'), '');
    if v_src is null then v_out := v_out || jsonb_build_object('status', 'erro', 'reason', 'sem_id'); continue; end if;
    if exists (select 1 from public.doctoralia_import_items where clinic_id = p_clinic and kind = 'appointment' and source_id = v_src) then
      v_out := v_out || jsonb_build_object('source_id', v_src, 'status', 'ja_importado'); continue;
    end if;
    select target_id into v_pat from public.doctoralia_import_items where clinic_id = p_clinic and kind = 'patient' and source_id = r ->> 'patient_source_id';
    if v_pat is null then v_out := v_out || jsonb_build_object('source_id', v_src, 'status', 'erro', 'reason', 'paciente_fora_da_lista'); continue; end if;
    v_start := (r ->> 'starts_at')::timestamptz; v_end := nullif(r ->> 'ends_at', '')::timestamptz; v_sit := r ->> 'situation';
    if v_start is null or v_start >= now() then v_out := v_out || jsonb_build_object('source_id', v_src, 'status', 'erro', 'reason', 'consulta_futura_ou_sem_data'); continue; end if;
    if v_sit not in ('realizada', 'faltou', 'cancelada_paciente', 'cancelada_profissional') then
      v_out := v_out || jsonb_build_object('source_id', v_src, 'status', 'erro', 'reason', 'situacao_invalida'); continue; end if;
    if (r ->> 'unit_id') is not null and not exists (select 1 from public.clinic_units u where u.id = (r ->> 'unit_id')::uuid and u.clinic_id = p_clinic) then
      v_out := v_out || jsonb_build_object('source_id', v_src, 'status', 'erro', 'reason', 'unidade_invalida'); continue; end if;
    if (r ->> 'service_id') is not null and not exists (select 1 from public.fin_services s where s.id = (r ->> 'service_id')::uuid and s.clinic_id = p_clinic) then
      v_out := v_out || jsonb_build_object('source_id', v_src, 'status', 'erro', 'reason', 'servico_invalido'); continue; end if;
    insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, ends_at, notes, type, origin, service_id, unit_id, timezone, situation)
    values (p_clinic, v_pat, p_professional, left(coalesce(nullif(btrim(r ->> 'title'), ''), 'Consulta'), 200), v_start, v_end,
            nullif(left(btrim(coalesce(r ->> 'notes', '')), 2000), ''), coalesce(r ->> 'type', 'consulta'), 'importacao',
            nullif(r ->> 'service_id', '')::uuid, nullif(r ->> 'unit_id', '')::uuid, coalesce(nullif(r ->> 'timezone', ''), 'America/Sao_Paulo'), v_sit)
    returning id into v_id;
    insert into public.doctoralia_import_items (run_id, clinic_id, kind, source_id, target_id, created) values (p_run, p_clinic, 'appointment', v_src, v_id, true);
    v_out := v_out || jsonb_build_object('source_id', v_src, 'status', 'importado', 'appointment_id', v_id);
  end loop;
  return jsonb_build_object('results', v_out);
end $$;
revoke all on function public.doctoralia_import_appointments(uuid, uuid, uuid, jsonb) from public, anon;
grant execute on function public.doctoralia_import_appointments(uuid, uuid, uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 9. RPC: notas clínicas -> atendimento finalizado + prontuário (texto íntegro, uma seção "Nota clínica (Doctoralia)")
-- p_rows: [{source_id (episódio), patient_source_id, appointment_source_id, at, text}]
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.doctoralia_import_notes(p_clinic uuid, p_run uuid, p_professional uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r jsonb; v_src text; v_pat uuid; v_appt uuid; v_enc uuid; v_at timestamptz; v_text text; v_out jsonb := '[]'::jsonb; v_snap jsonb; v_fields jsonb;
begin
  perform private.doctoralia_admin_gate(p_clinic);
  if not exists (select 1 from public.doctoralia_import_runs where id = p_run and clinic_id = p_clinic) then
    raise exception 'run not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.professionals where id = p_professional and clinic_id = p_clinic) then
    raise exception 'professional not in clinic' using errcode = '22023';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'rows must be an array of at most 500' using errcode = '22023'; end if;
  v_snap := jsonb_build_object('name', 'Nota clínica (Doctoralia)', 'version', 1, 'kind', 'inicial', 'scope', 'blank',
    'sections', jsonb_build_array(jsonb_build_object('id', 'doctoralia', 'title', 'Nota clínica (Doctoralia)',
      'fields', jsonb_build_array(jsonb_build_object('id', 'nota', 'label', 'Nota', 'type', 'text', 'nature', 'relato')))));
  for r in select * from jsonb_array_elements(p_rows) loop
    v_src := nullif(btrim(r ->> 'source_id'), '');
    if v_src is null then v_out := v_out || jsonb_build_object('status', 'erro', 'reason', 'sem_id'); continue; end if;
    if exists (select 1 from public.doctoralia_import_items where clinic_id = p_clinic and kind = 'note' and source_id = v_src) then
      v_out := v_out || jsonb_build_object('source_id', v_src, 'status', 'ja_importado'); continue;
    end if;
    select target_id into v_pat from public.doctoralia_import_items where clinic_id = p_clinic and kind = 'patient' and source_id = r ->> 'patient_source_id';
    if v_pat is null then v_out := v_out || jsonb_build_object('source_id', v_src, 'status', 'erro', 'reason', 'paciente_fora_da_lista'); continue; end if;
    v_text := r ->> 'text';
    if nullif(btrim(coalesce(v_text, '')), '') is null then v_out := v_out || jsonb_build_object('source_id', v_src, 'status', 'erro', 'reason', 'nota_vazia'); continue; end if;
    v_at := (r ->> 'at')::timestamptz;
    if v_at is null or v_at >= now() then v_out := v_out || jsonb_build_object('source_id', v_src, 'status', 'erro', 'reason', 'data_invalida'); continue; end if;
    select target_id into v_appt from public.doctoralia_import_items where clinic_id = p_clinic and kind = 'appointment' and source_id = nullif(r ->> 'appointment_source_id', '');
    if v_appt is not null then select a.starts_at into v_at from public.appointments a where a.id = v_appt; end if;   -- a nota fica no horário da consulta
    v_fields := jsonb_build_object('doctoralia.nota', jsonb_build_object('value', v_text, 'sources', '[]'::jsonb, 'locked', true, 'by', 'manual', 'updated_at', v_at));
    insert into public.clinical_encounters (clinic_id, patient_id, professional_id, template_snapshot, status, started_at, ended_at, finalized_at, finalized_by,
                                            final_fields, is_demo, kind, template_version, started_blank, created_at, updated_at)
    values (p_clinic, v_pat, p_professional, v_snap, 'finalizado', v_at, v_at, v_at, p_professional, v_fields, false, 'inicial', 1, true, v_at, v_at)
    returning id into v_enc;
    insert into public.clinical_records (encounter_id, clinic_id, fields, version, updated_at) values (v_enc, p_clinic, v_fields, 1, v_at);
    insert into public.doctoralia_import_items (run_id, clinic_id, kind, source_id, target_id, created, meta)
    values (p_run, p_clinic, 'note', v_src, v_enc, true, jsonb_build_object('appointment_id', v_appt));
    v_out := v_out || jsonb_build_object('source_id', v_src, 'status', 'importado', 'encounter_id', v_enc, 'appointment_id', v_appt);
  end loop;
  return jsonb_build_object('results', v_out);
end $$;
revoke all on function public.doctoralia_import_notes(uuid, uuid, uuid, jsonb) from public, anon;
grant execute on function public.doctoralia_import_notes(uuid, uuid, uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 10. RPC: anexos -> patient_documents (o arquivo já foi para o bucket privado patient-documents pelo script, em <patient_id>/...)
-- p_rows: [{source_id, patient_source_id, title, file_path, mime_type, size, at}]
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.doctoralia_import_files(p_clinic uuid, p_run uuid, p_professional uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r jsonb; v_src text; v_pat uuid; v_id uuid; v_out jsonb := '[]'::jsonb; v_path text;
begin
  perform private.doctoralia_admin_gate(p_clinic);
  if not exists (select 1 from public.doctoralia_import_runs where id = p_run and clinic_id = p_clinic) then
    raise exception 'run not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.professionals where id = p_professional and clinic_id = p_clinic) then
    raise exception 'professional not in clinic' using errcode = '22023';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'rows must be an array of at most 500' using errcode = '22023'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_src := nullif(btrim(r ->> 'source_id'), '');
    if v_src is null then v_out := v_out || jsonb_build_object('status', 'erro', 'reason', 'sem_id'); continue; end if;
    if exists (select 1 from public.doctoralia_import_items where clinic_id = p_clinic and kind = 'file' and source_id = v_src) then
      v_out := v_out || jsonb_build_object('source_id', v_src, 'status', 'ja_importado'); continue;
    end if;
    select target_id into v_pat from public.doctoralia_import_items where clinic_id = p_clinic and kind = 'patient' and source_id = r ->> 'patient_source_id';
    if v_pat is null then v_out := v_out || jsonb_build_object('source_id', v_src, 'status', 'erro', 'reason', 'paciente_fora_da_lista'); continue; end if;
    v_path := r ->> 'file_path';
    if v_path is null or left(v_path, 37) <> v_pat::text || '/' then v_out := v_out || jsonb_build_object('source_id', v_src, 'status', 'erro', 'reason', 'caminho_fora_da_pasta_do_paciente'); continue; end if;
    insert into public.patient_documents (patient_id, uploaded_by_role, uploaded_by_professional_id, kind, title, file_path, mime_type, file_size_bytes, uploaded_at, created_at)
    values (v_pat, 'professional', p_professional, 'exam', left(coalesce(nullif(btrim(r ->> 'title'), ''), 'Anexo da Doctoralia'), 300), v_path,
            nullif(r ->> 'mime_type', ''), nullif(r ->> 'size', '')::bigint, coalesce(nullif(r ->> 'at', '')::timestamptz, now()), coalesce(nullif(r ->> 'at', '')::timestamptz, now()))
    returning id into v_id;
    insert into public.doctoralia_import_items (run_id, clinic_id, kind, source_id, target_id, created, meta)
    values (p_run, p_clinic, 'file', v_src, v_id, true, jsonb_build_object('file_path', v_path));
    v_out := v_out || jsonb_build_object('source_id', v_src, 'status', 'importado', 'document_id', v_id);
  end loop;
  return jsonb_build_object('results', v_out);
end $$;
revoke all on function public.doctoralia_import_files(uuid, uuid, uuid, jsonb) from public, anon;
grant execute on function public.doctoralia_import_files(uuid, uuid, uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 11. RPC: mapa id da Doctoralia -> id no Vertexa (o script usa para montar o caminho dos anexos)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.doctoralia_import_map(p_clinic uuid, p_kind text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if private.current_profile_id() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if not private.is_clinic_admin(p_clinic) then raise exception 'forbidden: PATIENT_IMPORT_ADMIN_REQUIRED' using errcode = '42501'; end if;
  return coalesce((select jsonb_object_agg(i.source_id, i.target_id) from public.doctoralia_import_items i where i.clinic_id = p_clinic and i.kind = p_kind), '{}'::jsonb);
end $$;
revoke all on function public.doctoralia_import_map(uuid, text) from public, anon;
grant execute on function public.doctoralia_import_map(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 12. RPC: desfazer a importação (p_run nulo = tudo o que a Doctoralia criou na clínica)
-- Ordem: anexos, notas, consultas, pacientes. O que já tem uso fica e é listado. Devolve os caminhos de arquivo para limpar o storage.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.doctoralia_import_undo(p_clinic uuid, p_run uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid; i record; v_files integer := 0; v_notes integer := 0; v_appts integer := 0; v_pats integer := 0; v_links integer := 0;
  v_kept jsonb := '[]'::jsonb; v_paths jsonb := '[]'::jsonb; v_hint text;
begin
  v_actor := private.doctoralia_admin_gate(p_clinic);
  perform set_config('vertexa.doctoralia_undo', '1', true);

  for i in select * from public.doctoralia_import_items where clinic_id = p_clinic and kind = 'file' and created and (p_run is null or run_id = p_run) loop
    v_paths := v_paths || to_jsonb(i.meta ->> 'file_path');
    delete from public.patient_documents where id = i.target_id;
    delete from public.doctoralia_import_items where id = i.id;
    v_files := v_files + 1;
  end loop;

  for i in select * from public.doctoralia_import_items where clinic_id = p_clinic and kind = 'note' and created and (p_run is null or run_id = p_run) loop
    begin
      delete from public.clinical_encounters where id = i.target_id;   -- prontuário vai junto (cascata)
      delete from public.doctoralia_import_items where id = i.id;
      v_notes := v_notes + 1;
    exception when others then
      v_kept := v_kept || jsonb_build_object('kind', 'note', 'source_id', i.source_id, 'reason', sqlerrm);
    end;
  end loop;

  for i in select * from public.doctoralia_import_items where clinic_id = p_clinic and kind = 'appointment' and created and (p_run is null or run_id = p_run) loop
    begin
      if exists (select 1 from public.fin_appointments f where f.agenda_appointment_id = i.target_id) then
        raise exception 'consulta já tem lançamento financeiro';
      end if;
      delete from public.appointments where id = i.target_id;
      delete from public.doctoralia_import_items where id = i.id;
      v_appts := v_appts + 1;
    exception when others then
      v_kept := v_kept || jsonb_build_object('kind', 'appointment', 'source_id', i.source_id, 'reason', sqlerrm);
    end;
  end loop;

  for i in select * from public.doctoralia_import_items where clinic_id = p_clinic and kind = 'patient' and created and (p_run is null or run_id = p_run) loop
    begin
      perform public.delete_unused_patient_registration(i.target_id);
      delete from public.doctoralia_import_items where id = i.id;
      v_pats := v_pats + 1;
    exception when others then
      get stacked diagnostics v_hint = pg_exception_hint;
      v_kept := v_kept || jsonb_build_object('kind', 'patient', 'source_id', i.source_id, 'reason', coalesce(nullif(v_hint, ''), sqlerrm));
    end;
  end loop;

  -- ligações a pacientes que já existiam (created = false) não apagam nada: só saem da lista
  delete from public.doctoralia_import_items where clinic_id = p_clinic and kind = 'patient' and not created and (p_run is null or run_id = p_run);
  get diagnostics v_links = row_count;

  update public.doctoralia_import_runs set undone_at = now()
   where clinic_id = p_clinic and (p_run is null or id = p_run) and jsonb_array_length(v_kept) = 0 and undone_at is null;

  return jsonb_build_object('files', v_files, 'notes', v_notes, 'appointments', v_appts, 'patients', v_pats, 'links_released', v_links,
                            'kept', v_kept, 'storage_paths', v_paths);
end $$;
revoke all on function public.doctoralia_import_undo(uuid, uuid) from public, anon;
grant execute on function public.doctoralia_import_undo(uuid, uuid) to authenticated;
