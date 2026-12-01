-- =====================================================================================
-- Quadro #2114 · Entrega 6 — Secretária inteligente no Hoje (fila de exames, retornos e tarefas;
-- tarefa por frase; exames parciais "3 de 5").  NÃO APLICADA: arquivo para revisão/aplicação posterior.
--
-- O que já existia e é REAPROVEITADO (nada duplicado):
--   • patient_reminders (A2, P6): lembrete de exame (1 nome) e de retorno. A fila "Exames pendentes" lista também os
--     lembretes de exame abertos (como "0 de 1"); a fila "Retornos a marcar" lista os lembretes de retorno abertos.
--   • appointments: quem tem consulta passada e nenhuma futura há mais de N dias entra em "Retornos a marcar".
--
-- O que é NOVO (todas as tabelas com RLS por clínica; escrita só por RPC SECURITY DEFINER, search_path = ''):
--   1) exam_orders + exam_order_items   — pedido de exame com vários itens (pending | received | dismissed). O pedido só
--      sai da fila quando NÃO resta item pending; "X de N" = recebidos de (itens − dispensados). Anexo NÃO encerra item:
--      só o profissional marca (set_exam_item_status), como pede a especificação.
--   2) secretary_tasks                  — tarefa da clínica (opcionalmente de um paciente) com prazo; `phrase` guarda a frase digitada.
--   3) RPCs: secretary_queue (as 3 filas numa chamada), secretary_patient_candidates (busca por nome para a frase),
--      create_exam_order, set_exam_item_status, delete_exam_order, create_secretary_task, complete_secretary_task,
--      secretary_mark_return_done.
--
-- Permissão:
--   • Toda RPC exige membro ATIVO da clínica (private.is_clinic_staff). Paciente/anônimo: 42501.
--   • Criar pedido de exame e marcar item recebido = acesso clínico ao paciente (can_prescribe_for_patient: profissional
--     vinculado ou admin) — a recepção NÃO altera pedido de exame nem lê as tabelas de exame (RLS = can_access_patient_internal).
--   • Recepção/Financeiro/Estoquista (papel só não clínico) leem a fila PELA RPC, que devolve apenas: nome, o que falta
--     (nome do exame), contagem "X de N", prazo. Nunca resultado, anexo ou documento do paciente (a RPC nem toca patient_documents).
--   • Profissional não admin vê só pacientes que acompanha (can_access_patient_internal); recepção vê a clínica toda.
--
-- Reversão (somente objetos novos):
--   drop function public.secretary_queue(uuid,int), public.secretary_patient_candidates(uuid,text),
--     public.create_exam_order(uuid,text,date,text[]), public.set_exam_item_status(uuid,text), public.delete_exam_order(uuid),
--     public.create_secretary_task(uuid,text,uuid,date,text), public.complete_secretary_task(uuid,boolean),
--     public.secretary_mark_return_done(uuid), private.secretary_clinical(uuid), private.secretary_can_see_patient(uuid);
--   drop table public.exam_order_items, public.exam_orders, public.secretary_tasks;
-- =====================================================================================

-- ───────────────────────── 1) Tabelas
create table if not exists public.exam_orders (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  title text check (title is null or char_length(btrim(title)) between 1 and 80),
  due_on date,
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists exam_orders_clinic_idx on public.exam_orders (clinic_id, created_at desc);
create index if not exists exam_orders_patient_idx on public.exam_orders (patient_id);

create table if not exists public.exam_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.exam_orders(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  status text not null default 'pending' check (status in ('pending','received','dismissed')),
  position int not null default 0,
  received_at timestamptz,
  received_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists exam_order_items_unique_name on public.exam_order_items (order_id, lower(btrim(name)));
create index if not exists exam_order_items_order_idx on public.exam_order_items (order_id);
create index if not exists exam_order_items_pending_idx on public.exam_order_items (clinic_id, order_id) where status = 'pending';

create table if not exists public.secretary_tasks (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid references public.patients(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 140),
  due_on date,
  phrase text check (phrase is null or char_length(phrase) <= 300),
  done_at timestamptz,
  done_by_profile_id uuid references public.profiles(id) on delete set null,
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists secretary_tasks_open_idx on public.secretary_tasks (clinic_id, due_on) where done_at is null;
create index if not exists secretary_tasks_patient_idx on public.secretary_tasks (patient_id) where patient_id is not null;

-- ───────────────────────── 2) Helpers (private)
-- Mesma regra do front (hasClinicalAccess): admin → sim; sem papel → sim; só Recepção/Financeiro/Estoquista → não.
create or replace function private.secretary_clinical(p_clinic uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_clinic_admin(p_clinic)
      or not exists (select 1 from public.clinic_staff_roles r join public.professionals pr on pr.id = r.professional_id
                      where r.clinic_id = p_clinic and pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id()
                        and coalesce(pr.status, 'active') = 'active')
      or exists (select 1 from public.clinic_staff_roles r join public.professionals pr on pr.id = r.professional_id
                  where r.clinic_id = p_clinic and pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id()
                    and coalesce(pr.status, 'active') = 'active' and r.role not in ('recepcao','financeiro','estoquista'))
$$;

-- Equipe da clínica do paciente E (acompanha o paciente OU não tem acesso clínico — a recepção vê a clínica toda, só pela RPC).
create or replace function private.secretary_can_see_patient(p_patient uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select private.is_clinic_staff(pt.clinic_id)
                          and (private.can_access_patient_internal(pt.id) or not private.secretary_clinical(pt.clinic_id))
                     from public.patients pt where pt.id = p_patient), false)
$$;
revoke all on function private.secretary_clinical(uuid), private.secretary_can_see_patient(uuid) from public, anon;
grant execute on function private.secretary_clinical(uuid), private.secretary_can_see_patient(uuid) to authenticated;

-- ───────────────────────── 3) RLS (leitura direta só com acesso clínico; escrita só pelas RPCs)
alter table public.exam_orders enable row level security;
alter table public.exam_order_items enable row level security;
alter table public.secretary_tasks enable row level security;
revoke all on public.exam_orders, public.exam_order_items, public.secretary_tasks from anon, authenticated;
grant select on public.exam_orders, public.exam_order_items, public.secretary_tasks to authenticated;

drop policy if exists exam_orders_select on public.exam_orders;
create policy exam_orders_select on public.exam_orders for select to authenticated
  using ( private.can_access_patient_internal(patient_id) );
drop policy if exists exam_order_items_select on public.exam_order_items;
create policy exam_order_items_select on public.exam_order_items for select to authenticated
  using ( private.can_access_patient_internal(patient_id) );
drop policy if exists secretary_tasks_select on public.secretary_tasks;
create policy secretary_tasks_select on public.secretary_tasks for select to authenticated
  using ( private.is_clinic_staff(clinic_id) and (patient_id is null or private.can_access_patient_internal(patient_id)) );

-- ───────────────────────── 4) Pedido de exame com itens (parcial)
create or replace function public.create_exam_order(p_patient uuid, p_title text, p_due_on date, p_items text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_clinic uuid; v_title text := nullif(btrim(coalesce(p_title,'')), ''); v_today date := private.brt_date(now());
        v_item text; v_pos int := 0; v_seen text[] := '{}';
begin
  if private.current_profile_id() is null then raise exception 'create_exam_order: not authenticated' using errcode = '42501'; end if;
  if not private.can_prescribe_for_patient(p_patient) then raise exception 'forbidden: clinical access required' using errcode = '42501'; end if;
  v_clinic := private.patient_clinic(p_patient);
  if p_due_on is not null and (p_due_on < v_today - 365 or p_due_on > v_today + 3650) then
    raise exception 'create_exam_order: invalid date' using errcode = '22023';
  end if;
  if v_title is not null and char_length(v_title) > 80 then raise exception 'create_exam_order: title too long' using errcode = '22023'; end if;
  if p_items is null or coalesce(array_length(p_items, 1), 0) not between 1 and 30 then
    raise exception 'create_exam_order: 1 to 30 items required' using errcode = '22023';
  end if;
  insert into public.exam_orders (clinic_id, patient_id, title, due_on, created_by_profile_id)
  values (v_clinic, p_patient, v_title, p_due_on, private.current_profile_id()) returning id into v_id;
  foreach v_item in array p_items loop
    v_item := btrim(coalesce(v_item, ''));
    if v_item = '' then continue; end if;
    if char_length(v_item) > 80 then raise exception 'create_exam_order: item name too long' using errcode = '22023'; end if;
    if lower(v_item) = any (v_seen) then continue; end if;
    v_seen := v_seen || lower(v_item);
    v_pos := v_pos + 1;
    insert into public.exam_order_items (order_id, clinic_id, patient_id, name, position) values (v_id, v_clinic, p_patient, v_item, v_pos);
  end loop;
  if v_pos = 0 then raise exception 'create_exam_order: 1 to 30 items required' using errcode = '22023'; end if;
  return v_id;
end $$;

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
  return jsonb_build_object('order_id', v_order, 'total', v_total, 'delivered', v_delivered, 'pending', v_pending, 'complete', v_pending = 0);
end $$;

create or replace function public.delete_exam_order(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_patient uuid;
begin
  select patient_id into v_patient from public.exam_orders where id = p_id;
  if v_patient is null then return; end if;
  if not private.can_prescribe_for_patient(v_patient) then raise exception 'forbidden: clinical access required' using errcode = '42501'; end if;
  delete from public.exam_orders where id = p_id;
end $$;

-- ───────────────────────── 5) Tarefas
create or replace function public.create_secretary_task(p_clinic uuid, p_title text, p_patient uuid default null, p_due_on date default null, p_phrase text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_title text := nullif(btrim(coalesce(p_title,'')), ''); v_today date := private.brt_date(now());
begin
  if private.current_profile_id() is null then raise exception 'create_secretary_task: not authenticated' using errcode = '42501'; end if;
  if not private.is_clinic_staff(p_clinic) then raise exception 'forbidden: clinic member required' using errcode = '42501'; end if;
  if v_title is null or char_length(v_title) > 140 then raise exception 'create_secretary_task: invalid title' using errcode = '22023'; end if;
  if p_due_on is not null and (p_due_on < v_today - 365 or p_due_on > v_today + 3650) then
    raise exception 'create_secretary_task: invalid date' using errcode = '22023';
  end if;
  if p_patient is not null then
    if private.patient_clinic(p_patient) is distinct from p_clinic or not private.secretary_can_see_patient(p_patient) then
      raise exception 'forbidden: patient not available' using errcode = '42501';
    end if;
  end if;
  insert into public.secretary_tasks (clinic_id, patient_id, title, due_on, phrase, created_by_profile_id)
  values (p_clinic, p_patient, v_title, p_due_on, nullif(left(btrim(coalesce(p_phrase,'')), 300), ''), private.current_profile_id())
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.complete_secretary_task(p_id uuid, p_done boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; v_patient uuid;
begin
  if private.current_profile_id() is null then raise exception 'complete_secretary_task: not authenticated' using errcode = '42501'; end if;
  select clinic_id, patient_id into v_clinic, v_patient from public.secretary_tasks where id = p_id;
  if v_clinic is null then raise exception 'complete_secretary_task: not found' using errcode = 'P0002'; end if;
  if not private.is_clinic_staff(v_clinic) or (v_patient is not null and not private.secretary_can_see_patient(v_patient)) then
    raise exception 'forbidden: clinic member required' using errcode = '42501';
  end if;
  update public.secretary_tasks
     set done_at = case when p_done then now() else null end,
         done_by_profile_id = case when p_done then private.current_profile_id() else null end, updated_at = now()
   where id = p_id;
end $$;

-- "Retorno a marcar" resolvido sem consulta nova: fecha o lembrete de retorno aberto OU registra um retorno já feito (some da fila por N dias).
create or replace function public.secretary_mark_return_done(p_patient uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; v_updated int;
begin
  if private.current_profile_id() is null then raise exception 'secretary_mark_return_done: not authenticated' using errcode = '42501'; end if;
  if not private.secretary_can_see_patient(p_patient) then raise exception 'forbidden: patient not available' using errcode = '42501'; end if;
  v_clinic := private.patient_clinic(p_patient);
  update public.patient_reminders set done_at = now(), updated_at = now(), updated_by_profile_id = private.current_profile_id()
   where patient_id = p_patient and kind = 'return' and done_at is null;
  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    insert into public.patient_reminders (patient_id, clinic_id, kind, due_on, notify_patient, done_at, created_by_profile_id, updated_by_profile_id)
    values (p_patient, v_clinic, 'return', private.brt_date(now()), false, now(), private.current_profile_id(), private.current_profile_id());
  end if;
end $$;

-- ───────────────────────── 6) Busca de paciente por nome (para a tarefa por frase; sem acento, só pacientes visíveis à pessoa)
create or replace function public.secretary_patient_candidates(p_clinic uuid, p_query text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_q text := lower(translate(btrim(coalesce(p_query,'')), 'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ', 'aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn')); v_out jsonb;
begin
  if private.current_profile_id() is null then raise exception 'secretary_patient_candidates: not authenticated' using errcode = '42501'; end if;
  if not private.is_clinic_staff(p_clinic) then raise exception 'forbidden: clinic member required' using errcode = '42501'; end if;
  if char_length(v_q) < 2 then return '[]'::jsonb; end if;
  v_q := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'full_name', x.full_name) order by x.full_name), '[]'::jsonb) into v_out
    from (select pt.id, pr.full_name
            from public.patients pt join public.profiles pr on pr.id = pt.profile_id
           where pt.clinic_id = p_clinic
             and lower(translate(pr.full_name, 'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ', 'aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn')) like '%' || v_q || '%'
             and private.secretary_can_see_patient(pt.id)
           order by pr.full_name limit 8) x;
  return v_out;
end $$;

-- ───────────────────────── 7) As três filas do Hoje numa chamada
create or replace function public.secretary_queue(p_clinic uuid, p_return_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_today date := private.brt_date(now()); v_days int := least(greatest(coalesce(p_return_days, 30), 7), 365);
        v_exams jsonb; v_returns jsonb; v_tasks jsonb;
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
       and private.secretary_can_see_patient(l.patient_id)
     limit 200) x;

  -- Tarefas abertas.
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'due_on', t.due_on, 'patient_id', t.patient_id,
           'patient_name', pr.full_name, 'created_at', t.created_at) order by (t.due_on is null), t.due_on, t.created_at), '[]'::jsonb) into v_tasks
    from (select * from public.secretary_tasks st where st.clinic_id = p_clinic and st.done_at is null
             and (st.patient_id is null or private.secretary_can_see_patient(st.patient_id))
           order by (st.due_on is null), st.due_on, st.created_at limit 200) t
    left join public.patients pt on pt.id = t.patient_id left join public.profiles pr on pr.id = pt.profile_id;

  return jsonb_build_object('clinical', private.secretary_clinical(p_clinic), 'today', v_today, 'return_days', v_days,
                            'exams', v_exams, 'returns', v_returns, 'tasks', v_tasks);
end $$;

revoke all on function public.create_exam_order(uuid, text, date, text[]), public.set_exam_item_status(uuid, text), public.delete_exam_order(uuid),
  public.create_secretary_task(uuid, text, uuid, date, text), public.complete_secretary_task(uuid, boolean), public.secretary_mark_return_done(uuid),
  public.secretary_patient_candidates(uuid, text), public.secretary_queue(uuid, int) from public, anon;
grant execute on function public.create_exam_order(uuid, text, date, text[]), public.set_exam_item_status(uuid, text), public.delete_exam_order(uuid),
  public.create_secretary_task(uuid, text, uuid, date, text), public.complete_secretary_task(uuid, boolean), public.secretary_mark_return_done(uuid),
  public.secretary_patient_candidates(uuid, text), public.secretary_queue(uuid, int) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261201180000', '20261201180000_c2114_e6_secretaria_hoje.sql',
  'Quadro #2114 E6: exam_orders/exam_order_items (exames parciais X de N), secretary_tasks, secretary_queue (3 filas do Hoje; recepcao so dado nao clinico), '
  'secretary_patient_candidates (tarefa por frase), create_exam_order/set_exam_item_status/delete_exam_order, create/complete_secretary_task, secretary_mark_return_done. '
  'So objetos novos; RLS por clinica; RPCs SECURITY DEFINER search_path vazio com checagem de membro.',
  'C2114-E6')
on conflict (version) do nothing;
