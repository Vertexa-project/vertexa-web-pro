-- =====================================================================================
-- Quadro #2114 · Entrega 7 — Cronograma individual desde o cadastro (D0, D15, D30, D45, D60), pausa/alta e
-- lembrete que some com a entrega do exame.  NÃO APLICADA: arquivo para revisão/aplicação posterior.
--
-- REAPROVEITADO (nada duplicado): exam_orders/exam_order_items e set_exam_item_status (E6), secretary_queue (E6, ganha a fila
-- "Cronograma" e deixa de cobrar retorno de quem está em pausa/alta), helpers private.* da E6 (secretary_can_see_patient,
-- secretary_clinical), patient_reminders (A2) intocada.
--
-- NOVO (RLS por clínica; escrita só por RPC SECURITY DEFINER, search_path = ''):
--   care_template_steps  — modelo padrão EDITÁVEL da clínica (dia, título, tipo, exames sugeridos). Sem linhas = modelo de fábrica D0/15/30/45/60.
--   care_schedules       — um cronograma por ciclo do paciente (active | paused | discharged); só um não-encerrado por paciente.
--   care_milestones      — marcos do paciente (planned | done | skipped | cancelled); o modelo é COPIADO, editar o marco nunca muda o modelo.
--   RPCs: care_template_get/save, create_care_schedule, care_schedule_get, pause/resume/discharge_care_schedule,
--         set_care_milestone_status, reschedule_care_milestone, care_milestone_exam_order.
--   Alterados (create or replace): set_exam_item_status (conclui/reabre o marco ligado ao pedido) e secretary_queue (+ 'care').
--
-- Regras:
--   • Pausa congela: marcos futuros somem das filas; retomar desloca por (hoje − dia da pausa) os marcos planejados com data >= dia da pausa.
--   • Alta encerra: marcos planejados viram 'cancelled'; paciente em pausa ou com alta sai das filas de retorno da Secretária.
--   • Marco 'exams' liga a um pedido de exames (cria com os exames do modelo/digitados, ou liga um pedido aberto do paciente). Quando não resta item
--     pendente (Recebido/Dispensado), o marco vira feito sozinho (auto_done) e sai da fila; reabrir um item devolve o marco.
--   • Cadastro/cronograma com start_date no passado: marcos mais de 7 dias antes de hoje nascem 'skipped' (histórico), sem inundar a fila.
--   • Permissão: criar/ver/marcar feito = equipe da clínica que enxerga o paciente (recepção inclusive; sem dado clínico: nomes de exame só
--     para quem tem acesso clínico). Pausar/retomar/alta, gerar pedido de exames e concluir marco de exames = acesso clínico (can_prescribe_for_patient).
--     Editar o modelo = admin da clínica.
--
-- Reversão (somente objetos novos + volta às versões da E6 de set_exam_item_status e secretary_queue):
--   drop function public.care_template_get(uuid), public.care_template_save(uuid,jsonb), public.create_care_schedule(uuid,date),
--     public.care_schedule_get(uuid), public.pause_care_schedule(uuid), public.resume_care_schedule(uuid), public.discharge_care_schedule(uuid),
--     public.set_care_milestone_status(uuid,text), public.reschedule_care_milestone(uuid,date), public.care_milestone_exam_order(uuid,text[],uuid),
--     private.care_blocks_returns(uuid), private.care_steps(uuid), private.care_default_steps();
--   drop table public.care_milestones, public.care_schedules, public.care_template_steps;
--   e reaplicar set_exam_item_status e secretary_queue da migration 20261201180000.
-- =====================================================================================

-- ───────────────────────── 1) Tabelas
create table if not exists public.care_template_steps (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  position int not null,
  day_offset int not null check (day_offset between 0 and 365),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  kind text not null check (kind in ('contact','consult','exams','assessment')),
  exam_names text[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (clinic_id, position)
);

create table if not exists public.care_schedules (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  start_date date not null,
  status text not null default 'active' check (status in ('active','paused','discharged')),
  paused_on date,
  paused_days_total int not null default 0,
  discharged_on date,
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default now()
);
create unique index if not exists care_schedules_one_open on public.care_schedules (patient_id) where status <> 'discharged';
create index if not exists care_schedules_patient_idx on public.care_schedules (patient_id, created_at desc);
create index if not exists care_schedules_clinic_idx on public.care_schedules (clinic_id);

create table if not exists public.care_milestones (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.care_schedules(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  position int not null,
  day_offset int not null check (day_offset between 0 and 365),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  kind text not null check (kind in ('contact','consult','exams','assessment')),
  exam_names text[] not null default '{}',
  due_on date not null,
  original_due_on date not null,
  status text not null default 'planned' check (status in ('planned','done','skipped','cancelled')),
  done_at timestamptz,
  done_by_profile_id uuid references public.profiles(id) on delete set null,
  auto_done boolean not null default false,
  exam_order_id uuid references public.exam_orders(id) on delete set null,
  note text check (note is null or char_length(note) <= 140),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists care_milestones_due_idx on public.care_milestones (clinic_id, due_on) where status = 'planned';
create index if not exists care_milestones_schedule_idx on public.care_milestones (schedule_id, position);
create index if not exists care_milestones_patient_idx on public.care_milestones (patient_id);
create index if not exists care_milestones_order_idx on public.care_milestones (exam_order_id) where exam_order_id is not null;

-- ───────────────────────── 2) RLS (leitura direta só com acesso clínico; recepção lê pela RPC; escrita só pelas RPCs)
alter table public.care_template_steps enable row level security;
alter table public.care_schedules enable row level security;
alter table public.care_milestones enable row level security;
revoke all on public.care_template_steps, public.care_schedules, public.care_milestones from anon, authenticated;
grant select on public.care_template_steps, public.care_schedules, public.care_milestones to authenticated;

drop policy if exists care_template_steps_select on public.care_template_steps;
create policy care_template_steps_select on public.care_template_steps for select to authenticated using ( private.is_clinic_staff(clinic_id) );
drop policy if exists care_schedules_select on public.care_schedules;
create policy care_schedules_select on public.care_schedules for select to authenticated using ( private.can_access_patient_internal(patient_id) );
drop policy if exists care_milestones_select on public.care_milestones;
create policy care_milestones_select on public.care_milestones for select to authenticated using ( private.can_access_patient_internal(patient_id) );

-- ───────────────────────── 3) Helpers (private)
create or replace function private.care_default_steps()
returns jsonb language sql immutable set search_path = '' as $$
  select '[{"day":0,"title":"Início do acompanhamento","kind":"contact","exams":[]},
           {"day":15,"title":"Checagem dos 15 dias","kind":"contact","exams":[]},
           {"day":30,"title":"Reavaliação e exames","kind":"exams","exams":[]},
           {"day":45,"title":"Checagem dos 45 dias","kind":"contact","exams":[]},
           {"day":60,"title":"Consulta de retorno","kind":"consult","exams":[]}]'::jsonb
$$;

create or replace function private.care_steps(p_clinic uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_agg(jsonb_build_object('day', s.day_offset, 'title', s.title, 'kind', s.kind, 'exams', to_jsonb(s.exam_names))
                                    order by s.day_offset, s.position)
                     from public.care_template_steps s where s.clinic_id = p_clinic),
                  private.care_default_steps())
$$;

-- Paciente fora das filas de retorno: o cronograma mais recente está pausado ou encerrado (alta).
create or replace function private.care_blocks_returns(p_patient uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select s.status in ('paused','discharged') from public.care_schedules s
                    where s.patient_id = p_patient order by s.created_at desc limit 1), false)
$$;
revoke all on function private.care_default_steps(), private.care_steps(uuid), private.care_blocks_returns(uuid) from public, anon;
grant execute on function private.care_default_steps(), private.care_steps(uuid), private.care_blocks_returns(uuid) to authenticated;

-- ───────────────────────── 4) Modelo padrão da clínica
create or replace function public.care_template_get(p_clinic uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if private.current_profile_id() is null then raise exception 'care_template_get: not authenticated' using errcode = '42501'; end if;
  if not private.is_clinic_staff(p_clinic) then raise exception 'forbidden: clinic member required' using errcode = '42501'; end if;
  return jsonb_build_object('custom', exists (select 1 from public.care_template_steps where clinic_id = p_clinic),
                            'steps', private.care_steps(p_clinic));
end $$;

-- Salva o modelo (admin). Lista vazia = volta ao modelo de fábrica. Cronogramas já criados NÃO mudam.
create or replace function public.care_template_save(p_clinic uuid, p_steps jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_pos int := 0; v_day int; v_title text; v_kind text; v_exams text[];
begin
  if private.current_profile_id() is null then raise exception 'care_template_save: not authenticated' using errcode = '42501'; end if;
  if not private.is_clinic_admin(p_clinic) then raise exception 'forbidden: clinic admin required' using errcode = '42501'; end if;
  if p_steps is null or jsonb_typeof(p_steps) <> 'array' or jsonb_array_length(p_steps) > 12 then
    raise exception 'care_template_save: 0 to 12 steps required' using errcode = '22023';
  end if;
  delete from public.care_template_steps where clinic_id = p_clinic;
  for v in select value from jsonb_array_elements(p_steps) loop
    begin v_day := (v->>'day')::int; exception when others then raise exception 'care_template_save: invalid day' using errcode = '22023'; end;
    v_title := nullif(btrim(coalesce(v->>'title','')), '');
    v_kind := coalesce(v->>'kind', 'contact');
    if v_day is null or v_day not between 0 and 365 then raise exception 'care_template_save: invalid day' using errcode = '22023'; end if;
    if v_title is null or char_length(v_title) > 80 then raise exception 'care_template_save: invalid title' using errcode = '22023'; end if;
    if v_kind not in ('contact','consult','exams','assessment') then raise exception 'care_template_save: invalid kind' using errcode = '22023'; end if;
    v_exams := '{}';
    if jsonb_typeof(v->'exams') = 'array' then
      select coalesce(array_agg(x), '{}') into v_exams from (select distinct on (lower(btrim(e))) btrim(e) as x from jsonb_array_elements_text(v->'exams') e
                                                              where btrim(e) <> '' order by lower(btrim(e))) q;
      if coalesce(array_length(v_exams, 1), 0) > 30 or exists (select 1 from unnest(v_exams) n where char_length(n) > 80) then
        raise exception 'care_template_save: invalid exam list' using errcode = '22023';
      end if;
    end if;
    v_pos := v_pos + 1;
    insert into public.care_template_steps (clinic_id, position, day_offset, title, kind, exam_names) values (p_clinic, v_pos, v_day, v_title, v_kind, v_exams);
  end loop;
end $$;

-- ───────────────────────── 5) Criar o cronograma (cadastro ou botão na ficha)
create or replace function public.create_care_schedule(p_patient uuid, p_start date default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; v_today date := private.brt_date(now()); v_start date; v_id uuid; v_step jsonb; v_pos int := 0; v_due date;
        v_exams text[]; v_old boolean;
begin
  if private.current_profile_id() is null then raise exception 'create_care_schedule: not authenticated' using errcode = '42501'; end if;
  if not private.secretary_can_see_patient(p_patient) then raise exception 'forbidden: patient not available' using errcode = '42501'; end if;
  v_clinic := private.patient_clinic(p_patient);
  select id into v_id from public.care_schedules where patient_id = p_patient and status <> 'discharged';
  if v_id is not null then return v_id; end if;   -- idempotente: já existe cronograma em andamento
  v_start := coalesce(p_start, (select pt.start_date from public.patients pt where pt.id = p_patient), v_today);
  if v_start < v_today - 3650 or v_start > v_today + 365 then raise exception 'create_care_schedule: invalid start date' using errcode = '22023'; end if;
  insert into public.care_schedules (clinic_id, patient_id, start_date, created_by_profile_id)
  values (v_clinic, p_patient, v_start, private.current_profile_id()) returning id into v_id;
  for v_step in select value from jsonb_array_elements(private.care_steps(v_clinic)) loop
    v_pos := v_pos + 1;
    v_due := v_start + (v_step->>'day')::int;
    v_old := v_due < v_today - 7;
    select coalesce(array_agg(e), '{}') into v_exams from jsonb_array_elements_text(coalesce(v_step->'exams', '[]'::jsonb)) e;
    insert into public.care_milestones (schedule_id, clinic_id, patient_id, position, day_offset, title, kind, exam_names, due_on, original_due_on, status, note)
    values (v_id, v_clinic, p_patient, v_pos, (v_step->>'day')::int, v_step->>'title', v_step->>'kind', v_exams, v_due, v_due,
            case when v_old then 'skipped' else 'planned' end, case when v_old then 'Anterior à criação do cronograma' else null end);
  end loop;
  return v_id;
end $$;

-- ───────────────────────── 6) Leitura do cronograma na ficha (recepção: sem nome de exame)
create or replace function public.care_schedule_get(p_patient uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_today date := private.brt_date(now()); v_s public.care_schedules; v_clin boolean; v_ms jsonb;
begin
  if private.current_profile_id() is null then raise exception 'care_schedule_get: not authenticated' using errcode = '42501'; end if;
  if not private.secretary_can_see_patient(p_patient) then raise exception 'forbidden: patient not available' using errcode = '42501'; end if;
  v_clin := private.secretary_clinical(private.patient_clinic(p_patient));
  select * into v_s from public.care_schedules where patient_id = p_patient order by created_at desc limit 1;
  if v_s.id is null then return jsonb_build_object('clinical', v_clin, 'today', v_today, 'schedule', null, 'milestones', '[]'::jsonb); end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'day_offset', m.day_offset, 'title', m.title, 'kind', m.kind, 'due_on', m.due_on,
           'original_due_on', m.original_due_on, 'status', m.status, 'done_at', m.done_at, 'auto_done', m.auto_done, 'note', m.note,
           'exam_order_id', m.exam_order_id, 'exam_total', x.total, 'exam_delivered', x.delivered,
           'exam_names', case when v_clin then to_jsonb(m.exam_names) else '[]'::jsonb end) order by m.position), '[]'::jsonb) into v_ms
    from public.care_milestones m
    left join lateral (select count(*) filter (where i.status <> 'dismissed') as total, count(*) filter (where i.status = 'received') as delivered
                         from public.exam_order_items i where i.order_id = m.exam_order_id) x on true
   where m.schedule_id = v_s.id;
  return jsonb_build_object('clinical', v_clin, 'today', v_today, 'milestones', v_ms,
    'schedule', jsonb_build_object('id', v_s.id, 'status', v_s.status, 'start_date', v_s.start_date, 'paused_on', v_s.paused_on,
                                   'paused_days_total', v_s.paused_days_total, 'discharged_on', v_s.discharged_on));
end $$;

-- ───────────────────────── 7) Pausa, retomada e alta (acesso clínico)
create or replace function public.pause_care_schedule(p_patient uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if private.current_profile_id() is null then raise exception 'pause_care_schedule: not authenticated' using errcode = '42501'; end if;
  if not private.can_prescribe_for_patient(p_patient) then raise exception 'forbidden: clinical access required' using errcode = '42501'; end if;
  update public.care_schedules set status = 'paused', paused_on = private.brt_date(now()), updated_at = now()
   where patient_id = p_patient and status = 'active' returning id into v_id;
  if v_id is null then raise exception 'pause_care_schedule: no active schedule' using errcode = '22023'; end if;
end $$;

-- Retoma e desloca os marcos planejados com data >= dia da pausa pelo tempo pausado; devolve os dias deslocados.
create or replace function public.resume_care_schedule(p_patient uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare v_s public.care_schedules; v_days int;
begin
  if private.current_profile_id() is null then raise exception 'resume_care_schedule: not authenticated' using errcode = '42501'; end if;
  if not private.can_prescribe_for_patient(p_patient) then raise exception 'forbidden: clinical access required' using errcode = '42501'; end if;
  select * into v_s from public.care_schedules where patient_id = p_patient and status = 'paused' for update;
  if v_s.id is null then raise exception 'resume_care_schedule: no paused schedule' using errcode = '22023'; end if;
  v_days := greatest(private.brt_date(now()) - v_s.paused_on, 0);
  update public.care_milestones set due_on = due_on + v_days, updated_at = now()
   where schedule_id = v_s.id and status = 'planned' and due_on >= v_s.paused_on;
  update public.care_schedules set status = 'active', paused_on = null, paused_days_total = paused_days_total + v_days, updated_at = now() where id = v_s.id;
  return v_days;
end $$;

create or replace function public.discharge_care_schedule(p_patient uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare v_s public.care_schedules; v_n int;
begin
  if private.current_profile_id() is null then raise exception 'discharge_care_schedule: not authenticated' using errcode = '42501'; end if;
  if not private.can_prescribe_for_patient(p_patient) then raise exception 'forbidden: clinical access required' using errcode = '42501'; end if;
  select * into v_s from public.care_schedules where patient_id = p_patient and status <> 'discharged' for update;
  if v_s.id is null then raise exception 'discharge_care_schedule: no open schedule' using errcode = '22023'; end if;
  update public.care_milestones set status = 'cancelled', updated_at = now() where schedule_id = v_s.id and status = 'planned';
  get diagnostics v_n = row_count;
  update public.care_schedules set status = 'discharged', discharged_on = private.brt_date(now()), paused_on = null, updated_at = now() where id = v_s.id;
  return v_n;
end $$;

-- ───────────────────────── 8) Marcos: feito / pulado / reabrir, nova data
create or replace function public.set_care_milestone_status(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_m public.care_milestones; v_sst text;
begin
  if private.current_profile_id() is null then raise exception 'set_care_milestone_status: not authenticated' using errcode = '42501'; end if;
  if p_status not in ('done','skipped','planned') then raise exception 'set_care_milestone_status: invalid status' using errcode = '22023'; end if;
  select * into v_m from public.care_milestones where id = p_id;
  if v_m.id is null then raise exception 'set_care_milestone_status: not found' using errcode = 'P0002'; end if;
  if not private.secretary_can_see_patient(v_m.patient_id) then raise exception 'forbidden: patient not available' using errcode = '42501'; end if;
  if v_m.kind = 'exams' and p_status = 'done' and not private.can_prescribe_for_patient(v_m.patient_id) then
    raise exception 'forbidden: clinical access required' using errcode = '42501';
  end if;
  select status into v_sst from public.care_schedules where id = v_m.schedule_id;
  if v_sst <> 'active' or v_m.status = 'cancelled' then raise exception 'set_care_milestone_status: schedule not active' using errcode = '22023'; end if;
  update public.care_milestones
     set status = p_status, updated_at = now(), auto_done = false,
         done_at = case when p_status = 'done' then now() else null end,
         done_by_profile_id = case when p_status = 'done' then private.current_profile_id() else null end
   where id = p_id;
end $$;

create or replace function public.reschedule_care_milestone(p_id uuid, p_due_on date)
returns void language plpgsql security definer set search_path = '' as $$
declare v_m public.care_milestones; v_today date := private.brt_date(now()); v_sst text;
begin
  if private.current_profile_id() is null then raise exception 'reschedule_care_milestone: not authenticated' using errcode = '42501'; end if;
  select * into v_m from public.care_milestones where id = p_id;
  if v_m.id is null then raise exception 'reschedule_care_milestone: not found' using errcode = 'P0002'; end if;
  if not private.secretary_can_see_patient(v_m.patient_id) then raise exception 'forbidden: patient not available' using errcode = '42501'; end if;
  if p_due_on is null or p_due_on < v_today - 365 or p_due_on > v_today + 3650 then raise exception 'reschedule_care_milestone: invalid date' using errcode = '22023'; end if;
  select status into v_sst from public.care_schedules where id = v_m.schedule_id;
  if v_sst <> 'active' or v_m.status <> 'planned' then raise exception 'reschedule_care_milestone: milestone not editable' using errcode = '22023'; end if;
  update public.care_milestones set due_on = p_due_on, updated_at = now() where id = p_id;
end $$;

-- ───────────────────────── 9) Marco de exames ↔ pedido de exames
-- Cria o pedido (itens = p_items ou os exames do modelo) OU liga um pedido do mesmo paciente (p_order). Se o pedido já estiver completo, o marco fecha.
create or replace function public.care_milestone_exam_order(p_id uuid, p_items text[] default null, p_order uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_m public.care_milestones; v_sst text; v_order uuid; v_items text[]; v_pending int;
begin
  if private.current_profile_id() is null then raise exception 'care_milestone_exam_order: not authenticated' using errcode = '42501'; end if;
  select * into v_m from public.care_milestones where id = p_id;
  if v_m.id is null then raise exception 'care_milestone_exam_order: not found' using errcode = 'P0002'; end if;
  if not private.can_prescribe_for_patient(v_m.patient_id) then raise exception 'forbidden: clinical access required' using errcode = '42501'; end if;
  select status into v_sst from public.care_schedules where id = v_m.schedule_id;
  if v_m.kind <> 'exams' or v_m.status <> 'planned' or v_sst <> 'active' then raise exception 'care_milestone_exam_order: milestone not editable' using errcode = '22023'; end if;
  if v_m.exam_order_id is not null then return v_m.exam_order_id; end if;
  if p_order is not null then
    select id into v_order from public.exam_orders where id = p_order and patient_id = v_m.patient_id;
    if v_order is null then raise exception 'care_milestone_exam_order: order not found for patient' using errcode = '22023'; end if;
    if exists (select 1 from public.care_milestones x where x.exam_order_id = v_order and x.id <> p_id and x.status <> 'cancelled') then
      raise exception 'care_milestone_exam_order: order already linked' using errcode = '22023';
    end if;
  else
    v_items := coalesce(p_items, v_m.exam_names);
    if coalesce(array_length(v_items, 1), 0) = 0 then raise exception 'care_milestone_exam_order: items required' using errcode = '22023'; end if;
    v_order := public.create_exam_order(v_m.patient_id, left(v_m.title, 80), v_m.due_on, v_items);
  end if;
  update public.care_milestones set exam_order_id = v_order, updated_at = now() where id = p_id;
  select count(*) into v_pending from public.exam_order_items where order_id = v_order and status = 'pending';
  if v_pending = 0 then
    update public.care_milestones set status = 'done', done_at = now(), auto_done = true, updated_at = now() where id = p_id;
  end if;
  return v_order;
end $$;


-- ───────────────────────── 10) Funções da E6 reescritas (mesma assinatura, mesmas permissões)
create or replace function public.set_exam_item_status(p_item uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_order uuid; v_patient uuid; v_total int; v_delivered int; v_pending int;
begin
  if private.current_profile_id() is null then raise exception 'set_exam_item_status: not authenticated' using errcode = '42501'; end if;
  if p_status not in ('pending','received','dismissed') then raise exception 'set_exam_item_status: invalid status' using errcode = '22023'; end if;
  select order_id, patient_id into v_order, v_patient from public.exam_order_items where id = p_item;
  if v_order is null then raise exception 'set_exam_item_status: item not found' using errcode = 'P0002'; end if;
  if not private.can_prescribe_for_patient(v_patient) then raise exception 'forbidden: clinical access required' using errcode = '42501'; end if;
  update public.exam_order_items
     set status = p_status, updated_at = now(),
         received_at = case when p_status = 'received' then now() else null end,
         received_by_profile_id = case when p_status = 'received' then private.current_profile_id() else null end
   where id = p_item;
  update public.exam_orders set updated_at = now() where id = v_order;
  select count(*) filter (where status <> 'dismissed'), count(*) filter (where status = 'received'), count(*) filter (where status = 'pending')
    into v_total, v_delivered, v_pending from public.exam_order_items where order_id = v_order;
  -- E7: o marco do cronograma ligado a este pedido fecha sozinho quando não resta item pendente (e volta se um item for reaberto).
  if v_pending = 0 then
    update public.care_milestones m set status = 'done', done_at = now(), auto_done = true, updated_at = now()
     where m.exam_order_id = v_order and m.status = 'planned';
  else
    update public.care_milestones m set status = 'planned', done_at = null, auto_done = false, updated_at = now()
      from public.care_schedules s
     where m.exam_order_id = v_order and m.status = 'done' and m.auto_done and s.id = m.schedule_id and s.status <> 'discharged';
  end if;
  return jsonb_build_object('order_id', v_order, 'total', v_total, 'delivered', v_delivered, 'pending', v_pending, 'complete', v_pending = 0);
end $$;

create or replace function public.secretary_queue(p_clinic uuid, p_return_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_today date := private.brt_date(now()); v_days int := least(greatest(coalesce(p_return_days, 30), 7), 365);
        v_exams jsonb; v_returns jsonb; v_tasks jsonb; v_care jsonb;
begin
  if private.current_profile_id() is null then raise exception 'secretary_queue: not authenticated' using errcode = '42501'; end if;
  if not private.is_clinic_staff(p_clinic) then raise exception 'forbidden: clinic member required' using errcode = '42501'; end if;

  -- Exames: pedidos com item pendente (+ lembretes de exame abertos, que são "0 de 1").
  select coalesce(jsonb_agg(e.j order by (e.due is null), e.due, e.pname), '[]'::jsonb) into v_exams from (
    select o.due_on as due, pr.full_name as pname,
           jsonb_build_object('key', 'order:' || o.id, 'source', 'order', 'order_id', o.id, 'patient_id', o.patient_id, 'patient_name', pr.full_name,
             'title', o.title, 'due_on', o.due_on, 'total', s.total, 'delivered', s.delivered, 'pending', s.pending_items) as j
      from public.exam_orders o
      join public.patients pt on pt.id = o.patient_id join public.profiles pr on pr.id = pt.profile_id
      join lateral (select count(*) filter (where i.status <> 'dismissed') as total, count(*) filter (where i.status = 'received') as delivered,
                           count(*) filter (where i.status = 'pending') as npend,
                           coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name) order by i.position, i.created_at) filter (where i.status = 'pending'), '[]'::jsonb) as pending_items
                      from public.exam_order_items i where i.order_id = o.id) s on s.npend > 0
     where o.clinic_id = p_clinic and private.secretary_can_see_patient(o.patient_id)
    union all
    select r.due_on, pr.full_name,
           jsonb_build_object('key', 'reminder:' || r.id, 'source', 'reminder', 'reminder_id', r.id, 'patient_id', r.patient_id, 'patient_name', pr.full_name,
             'title', null, 'due_on', r.due_on, 'total', 1, 'delivered', 0, 'pending', jsonb_build_array(jsonb_build_object('id', r.id, 'name', r.title)))
      from public.patient_reminders r
      join public.patients pt on pt.id = r.patient_id join public.profiles pr on pr.id = pt.profile_id
     where r.clinic_id = p_clinic and r.kind = 'exam' and r.done_at is null and private.secretary_can_see_patient(r.patient_id)
     limit 200) e;

  -- Retornos: lembrete de retorno aberto na janela de aviso + paciente sem próxima consulta além do intervalo (sem consulta futura).
  select coalesce(jsonb_agg(x.j order by x.due, x.pname), '[]'::jsonb) into v_returns from (
    select r.due_on as due, pr.full_name as pname,
           jsonb_build_object('key', 'reminder:' || r.id, 'source', 'reminder', 'reminder_id', r.id, 'patient_id', r.patient_id,
             'patient_name', pr.full_name, 'due_on', r.due_on, 'last_visit_on', null) as j
      from public.patient_reminders r
      join public.patients pt on pt.id = r.patient_id join public.profiles pr on pr.id = pt.profile_id
     where r.clinic_id = p_clinic and r.kind = 'return' and r.done_at is null
       and r.due_on <= v_today + r.pro_notify_days_before
       and not exists (select 1 from public.appointments a where a.patient_id = r.patient_id and a.status <> 'desmarcado' and a.starts_at >= now())
       and not private.care_blocks_returns(r.patient_id)
       and private.secretary_can_see_patient(r.patient_id)
    union all
    select private.brt_date(l.last_at) + v_days, pr.full_name,
           jsonb_build_object('key', 'gap:' || l.patient_id, 'source', 'gap', 'reminder_id', null, 'patient_id', l.patient_id,
             'patient_name', pr.full_name, 'due_on', private.brt_date(l.last_at) + v_days, 'last_visit_on', private.brt_date(l.last_at))
      from (select a.patient_id, max(a.starts_at) as last_at
              from public.appointments a
             where a.clinic_id = p_clinic and a.patient_id is not null and a.status <> 'desmarcado'
             group by a.patient_id
            having max(a.starts_at) < now() and max(a.starts_at) >= now() - interval '365 days'
               and private.brt_date(max(a.starts_at)) + v_days <= v_today) l
      join public.patients pt on pt.id = l.patient_id join public.profiles pr on pr.id = pt.profile_id
     where not exists (select 1 from public.patient_reminders r where r.patient_id = l.patient_id and r.kind = 'return'
                          and (r.done_at is null or r.done_at >= now() - make_interval(days => v_days)))
       and not private.care_blocks_returns(l.patient_id)
       and private.secretary_can_see_patient(l.patient_id)
     limit 200) x;

  -- Tarefas abertas.
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'due_on', t.due_on, 'patient_id', t.patient_id,
           'patient_name', pr.full_name, 'created_at', t.created_at) order by (t.due_on is null), t.due_on, t.created_at), '[]'::jsonb) into v_tasks
    from (select * from public.secretary_tasks st where st.clinic_id = p_clinic and st.done_at is null
             and (st.patient_id is null or private.secretary_can_see_patient(st.patient_id))
           order by (st.due_on is null), st.due_on, st.created_at limit 200) t
    left join public.patients pt on pt.id = t.patient_id left join public.profiles pr on pr.id = pt.profile_id;

  -- Cronograma (E7): marcos planejados de cronograma ativo, do dia e atrasados. Só nome do paciente, título do marco, tipo, prazo e contagem do pedido.
  select coalesce(jsonb_agg(c.j order by c.due, c.pname), '[]'::jsonb) into v_care from (
    select m.due_on as due, pr.full_name as pname,
           jsonb_build_object('id', m.id, 'patient_id', m.patient_id, 'patient_name', pr.full_name, 'title', m.title, 'kind', m.kind,
             'day_offset', m.day_offset, 'due_on', m.due_on, 'exam_order_id', m.exam_order_id,
             'exam_total', x.total, 'exam_delivered', x.delivered) as j
      from public.care_milestones m
      join public.care_schedules s on s.id = m.schedule_id and s.status = 'active'
      join public.patients pt on pt.id = m.patient_id join public.profiles pr on pr.id = pt.profile_id
      left join lateral (select count(*) filter (where i.status <> 'dismissed') as total, count(*) filter (where i.status = 'received') as delivered
                           from public.exam_order_items i where i.order_id = m.exam_order_id) x on true
     where m.clinic_id = p_clinic and m.status = 'planned' and m.due_on <= v_today and private.secretary_can_see_patient(m.patient_id)
     limit 200) c;

  return jsonb_build_object('clinical', private.secretary_clinical(p_clinic), 'today', v_today, 'return_days', v_days,
                            'exams', v_exams, 'returns', v_returns, 'tasks', v_tasks, 'care', v_care);
end $$;

-- ───────────────────────── 11) Permissões
revoke all on function public.care_template_get(uuid), public.care_template_save(uuid, jsonb), public.create_care_schedule(uuid, date),
  public.care_schedule_get(uuid), public.pause_care_schedule(uuid), public.resume_care_schedule(uuid), public.discharge_care_schedule(uuid),
  public.set_care_milestone_status(uuid, text), public.reschedule_care_milestone(uuid, date), public.care_milestone_exam_order(uuid, text[], uuid) from public, anon;
grant execute on function public.care_template_get(uuid), public.care_template_save(uuid, jsonb), public.create_care_schedule(uuid, date),
  public.care_schedule_get(uuid), public.pause_care_schedule(uuid), public.resume_care_schedule(uuid), public.discharge_care_schedule(uuid),
  public.set_care_milestone_status(uuid, text), public.reschedule_care_milestone(uuid, date), public.care_milestone_exam_order(uuid, text[], uuid) to authenticated;
revoke all on function public.set_exam_item_status(uuid, text), public.secretary_queue(uuid, int) from public, anon;
grant execute on function public.set_exam_item_status(uuid, text), public.secretary_queue(uuid, int) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261201190000', '20261201190000_c2114_e7_cronograma_individual.sql',
  'Quadro #2114 E7: care_template_steps/care_schedules/care_milestones (cronograma D0/15/30/45/60 editavel por clinica), create_care_schedule, care_schedule_get, '
  'pause/resume (desloca datas)/discharge, set_care_milestone_status, reschedule_care_milestone, care_milestone_exam_order (marco de exames liga ao pedido; conclui sozinho quando o exame chega), '
  'secretary_queue com fila Cronograma e sem retorno para quem esta em pausa/alta. RLS por clinica; RPCs SECURITY DEFINER search_path vazio com checagem de membro.',
  'C2114-E7')
on conflict (version) do nothing;
