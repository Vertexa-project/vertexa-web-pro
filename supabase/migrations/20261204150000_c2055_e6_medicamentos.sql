-- =====================================================================================
-- Quadro #2055 · Entrega 6 — Conciliação de medicamentos e agenda de aplicações (injetáveis).  NÃO APLICADA: arquivo para revisão/aplicação posterior.
--
-- Especificação V2: "MedicationStatement e PrescriptionVersion distinguem relato e ordem. Campos dose, unidade, via, frequência, vigência, status e fonte.
-- Aplicação planejada não é realizada; registro real exige autor e data." · TRT-01 (agenda por data ou intervalo; prevista, realizada, atrasada, cancelada,
-- reagendada; paciente informa, profissional valida) · TRT-02 (aviso ao paciente na data; tarefa ao profissional com antecedência configurável; exame pendente
-- vinculado à aplicação sem autorizar dose; mudança de data recalcula só após confirmação) · Estoque (baixa só ao confirmar aplicação na clínica, com lote e
-- quantidade, autorização e auditoria; lote vencido bloqueia; aplicação prevista nunca baixa).
--
-- EVOLUI A A3 (20261124130000), sem duplicar:
--   • os tratamentos, doses e aplicações da A3 são COPIADOS uma vez para o modelo novo (idempotente, chave legacy_treatment_id) e as tabelas da A3 ficam intactas (histórico);
--   • med_patient_today / med_patient_confirm (cartão "Já apliquei" do app) passam a ler/gravar no modelo novo: o "apliquei" do paciente vira RELATO, nunca "realizada";
--   • reaproveita o liga/desliga clinic_med_settings, private.stock_exit (E3: FEFO, lote vencido bloqueia, saldo insuficiente bloqueia), notifications e communication_log (E8).
--
-- NOVO (RLS: lê quem tem acesso clínico ao paciente; escrita só por RPC SECURITY DEFINER, search_path = ''):
--   med_items                — o medicamento do paciente (UM por nome+tipo: nunca duplica) com status ativo/suspenso/encerrado, motivo e autor da suspensão
--   med_statements           — RELATO (o que o paciente ou a equipe diz que ele usa), com fonte: paciente | anamnese | documento | receita | profissional
--   med_prescription_versions— ORDEM do profissional, versionada e imutável (dose, unidade, via, frequência, vigência); nova versão só por "Conciliar"
--   med_schedules            — agenda por data (única) ou intervalo (semanal, mensal, a cada N dias), com aviso ao paciente e antecedência da tarefa do profissional
--   med_applications         — cada aplicação: prevista | realizada | cancelada | reagendada (atrasada é CALCULADA na leitura, America/Sao_Paulo)
--   med_application_exams    — exame pendente vinculado à aplicação (só aviso; nunca bloqueia nem libera dose)
--   med_reminders            — aviso ao paciente (agendado/enviado/falhou/cancelado) e tarefa de revisão do profissional (agendada/feita/cancelada)
--   med_audit                — histórico imutável de cada ato (quem, quando, o quê)
--   med_deliveries           — ENTREGA de canetas/doses ao paciente (data, quantidade inteira, observação, item de estoque opcional com baixa), ligada ao medicamento novo;
--                              devolve o 'Registrar entrega' e o histórico 'Entregas' do cartão da A3. As entregas da A3 são copiadas (idempotente, chave legacy_delivery_id).
--   RPCs: med_overview, med_add_statement, med_reconcile, med_suspend, med_save_schedule, med_preview_schedule_change, med_change_schedule,
--         med_reschedule_application, med_cancel_application, med_confirm_application, med_dismiss_report, med_link_exam, med_unlink_exam, med_stock_lots,
--         med_review_tasks, med_complete_review, med_dispatch_reminders (+ private.med_dispatch_all no pg_cron), my_medications, my_report_medication,
--         my_report_application, med_register_delivery, med_delete_delivery (apaga e ESTORNA a baixa); med_stock_options passa a exigir a mesma regra da E6; med_patient_today e med_patient_confirm (A3) redefinidas sobre o modelo novo.
--
-- Regras de acesso: lê (e o paciente lê o dele) quem passa em private.clinical_can_access_patient (E5: Recepção, Financeiro, Estoque e Gestor ficam de fora; admin mantém);
--   grava relato/aplicação = médico ou nutricionista com vínculo; PRESCRIÇÃO = só quem pode prescrever o tipo (medicamento: médico; suplemento: nutricionista — mesmo mapa
--   de supplements). O paciente só grava relato (medicamento e "apliquei"). Dose e unidade NUNCA são inferidas: vazio fica vazio.
--
-- Reversão (só objetos novos + 2 funções da A3 redefinidas):
--   drop das funções public.med_* desta entrega e public.my_*medication*/my_report_application, private.med_*; drop table med_deliveries, med_audit, med_reminders, med_application_exams,
--   med_applications, med_schedules, med_prescription_versions, med_statements, med_items; recriar med_patient_today/confirm com o texto da 20261124130000.
-- =====================================================================================

-- ───────────────────────── 1) Tabelas
create table if not exists public.med_items (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  name_key text generated always as (lower(btrim(regexp_replace(name, '\s+', ' ', 'g')))) stored,
  kind text not null default 'medication' check (kind in ('medication','supplement')),
  status text not null default 'active' check (status in ('active','suspended','ended')),
  current_version_id uuid,
  suspended_reason text check (suspended_reason is null or char_length(btrim(suspended_reason)) between 3 and 300),
  suspended_by_profile_id uuid references public.profiles(id) on delete set null,
  suspended_at timestamptz,
  legacy_treatment_id uuid unique,
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint med_items_one_per_name unique (patient_id, kind, name_key),
  constraint med_items_suspension_has_reason check (status = 'active' or suspended_reason is not null)
);
create index if not exists med_items_patient_idx on public.med_items (patient_id);
create index if not exists med_items_clinic_idx on public.med_items (clinic_id);

create table if not exists public.med_statements (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  item_id uuid references public.med_items(id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  name_key text generated always as (lower(btrim(regexp_replace(name, '\s+', ' ', 'g')))) stored,
  kind text not null default 'medication' check (kind in ('medication','supplement')),
  dose numeric(12,3) check (dose is null or dose > 0),
  unit text check (unit is null or char_length(btrim(unit)) between 1 and 20),
  route text check (route is null or char_length(btrim(route)) between 1 and 40),
  frequency text check (frequency is null or char_length(btrim(frequency)) between 1 and 80),
  valid_from date,
  valid_to date,
  source text not null check (source in ('patient','anamnese','documento','receita','profissional')),
  note text check (note is null or char_length(note) <= 300),
  reported_by_profile_id uuid references public.profiles(id) on delete set null,
  status text not null default 'pending' check (status in ('pending','reconciled','discarded')),
  resolution text check (resolution is null or resolution in ('start','keep','change','suspend','discard')),
  resolved_by_profile_id uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  resolution_note text check (resolution_note is null or char_length(resolution_note) <= 300),
  created_at timestamptz not null default now(),
  check (dose is null or unit is not null),            -- dose sem unidade não existe: a unidade nunca é inferida
  check (valid_to is null or valid_from is null or valid_to >= valid_from)
);
create unique index if not exists med_statements_one_pending on public.med_statements (patient_id, kind, name_key) where status = 'pending';
create index if not exists med_statements_patient_idx on public.med_statements (patient_id, created_at desc);

create table if not exists public.med_prescription_versions (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  item_id uuid not null references public.med_items(id) on delete cascade,
  version int not null check (version >= 1),
  dose numeric(12,3) check (dose is null or dose > 0),
  unit text check (unit is null or char_length(btrim(unit)) between 1 and 20),
  route text check (route is null or char_length(btrim(route)) between 1 and 40),
  frequency text check (frequency is null or char_length(btrim(frequency)) between 1 and 80),
  valid_from date,
  valid_to date,
  action text not null check (action in ('start','change','import')),
  statement_id uuid references public.med_statements(id) on delete set null,
  note text check (note is null or char_length(note) <= 300),
  prescribed_by_profile_id uuid references public.profiles(id) on delete set null,
  prescribed_by_discipline text,
  created_at timestamptz not null default now(),
  unique (item_id, version),
  check (dose is null or unit is not null),
  check (valid_to is null or valid_from is null or valid_to >= valid_from)
);
create index if not exists med_versions_patient_idx on public.med_prescription_versions (patient_id);
alter table public.med_items drop constraint if exists med_items_current_version_fk;
alter table public.med_items add constraint med_items_current_version_fk foreign key (current_version_id) references public.med_prescription_versions(id) on delete set null;

create table if not exists public.med_schedules (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  item_id uuid not null references public.med_items(id) on delete cascade,
  status text not null default 'active' check (status in ('active','ended')),
  interval_kind text not null check (interval_kind in ('once','weekly','monthly','every_n_days')),
  interval_n int not null default 1 check (interval_n between 1 and 365),
  anchor_on date not null,
  generated_until date,
  place text not null default 'clinic' check (place in ('clinic','home')),
  patient_notice_days int not null default 0 check (patient_notice_days between 0 and 30),
  pro_notice_days int not null default 7 check (pro_notice_days between 0 and 90),
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists med_schedules_one_active on public.med_schedules (item_id) where status = 'active';
create index if not exists med_schedules_patient_idx on public.med_schedules (patient_id);

create table if not exists public.med_applications (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  item_id uuid not null references public.med_items(id) on delete cascade,
  schedule_id uuid references public.med_schedules(id) on delete set null,
  scheduled_on date not null,
  status text not null default 'planned' check (status in ('planned','done','cancelled','rescheduled')),
  place text not null default 'clinic' check (place in ('clinic','home')),
  -- realizada: dose, unidade, data real e responsável explícitos (nada inferido)
  done_on date,
  dose numeric(12,3) check (dose is null or dose > 0),
  unit text check (unit is null or char_length(btrim(unit)) between 1 and 20),
  performed_by_name text check (performed_by_name is null or char_length(btrim(performed_by_name)) between 1 and 120),
  confirmed_by_profile_id uuid references public.profiles(id) on delete set null,
  confirmed_at timestamptz,
  done_note text check (done_note is null or char_length(done_note) <= 300),
  -- cancelada / reagendada
  cancel_reason text check (cancel_reason is null or char_length(btrim(cancel_reason)) between 3 and 300),
  rescheduled_to_id uuid references public.med_applications(id) on delete set null,
  rescheduled_from_id uuid references public.med_applications(id) on delete set null,
  -- relato do paciente ("apliquei"): fica como relato até o profissional validar ou recusar
  report_status text not null default 'none' check (report_status in ('none','pending','validated','dismissed')),
  report_on date,
  report_at timestamptz,
  report_note text check (report_note is null or char_length(report_note) <= 300),
  report_resolved_by_profile_id uuid references public.profiles(id) on delete set null,
  -- estoque (só quando confirmada na clínica com baixa autorizada)
  stock_item_id uuid references public.stock_items(id) on delete set null,
  stock_lot_code text,
  stock_lot_expiry date,
  stock_qty numeric(14,3),
  stock_movement_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'done' or (done_on is not null and dose is not null and unit is not null and confirmed_by_profile_id is not null)),
  check (status <> 'cancelled' or cancel_reason is not null)
);
create unique index if not exists med_applications_one_per_day on public.med_applications (item_id, scheduled_on) where status in ('planned','done');
create index if not exists med_applications_patient_idx on public.med_applications (patient_id, scheduled_on);
create index if not exists med_applications_open_idx on public.med_applications (clinic_id, scheduled_on) where status = 'planned';

create table if not exists public.med_application_exams (
  application_id uuid not null references public.med_applications(id) on delete cascade,
  exam_item_id uuid not null references public.exam_order_items(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  linked_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (application_id, exam_item_id)
);

create table if not exists public.med_reminders (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  application_id uuid not null references public.med_applications(id) on delete cascade,
  audience text not null check (audience in ('patient','professional')),
  due_on date not null,
  status text not null default 'scheduled' check (status in ('scheduled','sent','failed','cancelled','done')),
  attempts int not null default 0,
  last_error text check (last_error is null or char_length(last_error) <= 300),
  sent_at timestamptz,
  done_by_profile_id uuid references public.profiles(id) on delete set null,
  done_at timestamptz,
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (application_id, audience)
);
create index if not exists med_reminders_due_idx on public.med_reminders (clinic_id, due_on) where status in ('scheduled','failed');
create index if not exists med_reminders_patient_idx on public.med_reminders (patient_id);

create table if not exists public.med_audit (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  item_id uuid,
  application_id uuid,
  action text not null,
  actor_profile_id uuid,
  actor_name text,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists med_audit_patient_idx on public.med_audit (patient_id, created_at desc);

-- Entregas de canetas/doses ao paciente (A3 devolvida na E6). A baixa de estoque, quando há, guarda os movimentos para o estorno ao apagar.
create table if not exists public.med_deliveries (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  item_id uuid not null references public.med_items(id) on delete cascade,
  delivered_on date not null,
  quantity integer not null check (quantity between 1 and 99),
  note text check (note is null or char_length(note) <= 300),
  stock_item_id uuid references public.stock_items(id) on delete set null,
  stock_movement_ids uuid[] not null default '{}',
  legacy_delivery_id uuid unique,
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists med_deliveries_patient_idx on public.med_deliveries (patient_id, delivered_on desc);
create index if not exists med_deliveries_item_idx on public.med_deliveries (item_id);

-- versões e histórico nunca se editam nem se apagam (corrigir = nova versão / novo ato); a exclusão em cascata (apagar o paciente) passa
create or replace function private.med_immutable() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'MED_IMMUTABLE: % não se edita nem se apaga', tg_table_name using errcode = '42501';
end $$;
drop trigger if exists med_versions_immutable on public.med_prescription_versions;
create trigger med_versions_immutable before update or delete on public.med_prescription_versions for each row execute function private.med_immutable();
drop trigger if exists med_audit_immutable on public.med_audit;
create trigger med_audit_immutable before update or delete on public.med_audit for each row execute function private.med_immutable();

-- relato: o texto original não muda; só o status de resolução
create or replace function private.med_statement_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.name, new.kind, new.dose, new.unit, new.route, new.frequency, new.valid_from, new.valid_to, new.source, new.patient_id, new.note)
     is distinct from (old.name, old.kind, old.dose, old.unit, old.route, old.frequency, old.valid_from, old.valid_to, old.source, old.patient_id, old.note) then
    raise exception 'MED_IMMUTABLE: o relato original não se edita' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists med_statements_guard on public.med_statements;
create trigger med_statements_guard before update on public.med_statements for each row execute function private.med_statement_guard();

-- ───────────────────────── 2) RLS (leitura só com acesso clínico; escrita só pelas RPCs)
do $$
declare t text;
begin
  foreach t in array array['med_items','med_statements','med_prescription_versions','med_schedules','med_applications','med_application_exams','med_reminders','med_audit','med_deliveries'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using ( private.clinical_can_access_patient(patient_id) )', t || '_select', t);
  end loop;
end $$;

-- ───────────────────────── 3) Helpers privados
-- Quem grava relato/aplicação: médico ou nutricionista com vínculo (ou admin com a disciplina) E acesso clínico. Prescrever: o tipo manda (mesmo mapa de supplements).
create or replace function private.med_require(p_patient uuid, p_disciplines text[]) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.current_profile_id() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if not (private.clinical_can_access_patient(p_patient) and coalesce(private.can_write_discipline(p_patient, p_disciplines), false)) then
    raise exception 'forbidden: clinical access required' using errcode = '42501';
  end if;
end $$;

create or replace function private.med_require_read(p_patient uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.current_profile_id() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if not private.clinical_can_access_patient(p_patient) then raise exception 'forbidden: clinical access required' using errcode = '42501'; end if;
end $$;

create or replace function private.med_prescriber_disc(p_kind text) returns text[]
language sql immutable set search_path = '' as $$ select case when p_kind = 'supplement' then array['nutricionista'] else array['medico'] end $$;

create or replace function private.med_my_name() returns text
language sql stable security definer set search_path = '' as $$ select full_name from public.profiles where id = private.current_profile_id() $$;

create or replace function private.med_my_discipline(p_clinic uuid, p_disciplines text[]) returns text
language sql stable security definer set search_path = '' as $$
  select pd.discipline from public.professional_disciplines pd join public.professionals pr on pr.id = pd.professional_id
   where pr.profile_id = private.current_profile_id() and pr.clinic_id = p_clinic and pd.discipline = any(p_disciplines) order by pd.discipline limit 1 $$;

create or replace function private.med_log(p_clinic uuid, p_patient uuid, p_item uuid, p_app uuid, p_action text, p_detail jsonb default '{}'::jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.med_audit (clinic_id, patient_id, item_id, application_id, action, actor_profile_id, actor_name, detail)
  values (p_clinic, p_patient, p_item, p_app, p_action, private.current_profile_id(), private.med_my_name(), coalesce(p_detail, '{}'::jsonb)) $$;

create or replace function private.med_clean(p_text text, p_max int) returns text
language sql immutable set search_path = '' as $$ select left(nullif(btrim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')), ''), p_max) $$;

-- datas de uma agenda: a partir do âncora, passo conforme o intervalo; só as que caem em (p_after, p_until] e >= p_from; no máximo p_cap
create or replace function private.med_dates(p_kind text, p_n int, p_anchor date, p_from date, p_after date, p_until date, p_cap int)
returns setof date language plpgsql immutable set search_path = '' as $$
declare k int := 0; d date; c int := 0;
begin
  loop
    d := case p_kind when 'once' then p_anchor when 'weekly' then p_anchor + 7 * p_n * k when 'every_n_days' then p_anchor + p_n * k
                     when 'monthly' then (p_anchor + make_interval(months => p_n * k))::date else null end;
    exit when d is null or d > p_until or c >= p_cap or k > 4000;
    if d >= p_from and (p_after is null or d > p_after) then c := c + 1; return next d; end if;
    exit when p_kind = 'once';
    k := k + 1;
  end loop;
end $$;

-- avisos de UMA aplicação (paciente na data − antecedência; profissional com a antecedência configurada)
create or replace function private.med_make_reminders(p_app uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.med_applications; s public.med_schedules;
begin
  select * into a from public.med_applications where id = p_app;
  select * into s from public.med_schedules where id = a.schedule_id;
  if a.id is null or a.status <> 'planned' then return; end if;
  insert into public.med_reminders (clinic_id, patient_id, application_id, audience, due_on)
  values (a.clinic_id, a.patient_id, a.id, 'patient', a.scheduled_on - coalesce(s.patient_notice_days, 0)),
         (a.clinic_id, a.patient_id, a.id, 'professional', a.scheduled_on - coalesce(s.pro_notice_days, 7))
  on conflict (application_id, audience) do nothing;
end $$;

create or replace function private.med_cancel_reminders(p_app uuid, p_reason text) returns void
language sql security definer set search_path = '' as $$
  update public.med_reminders set status = 'cancelled', cancel_reason = p_reason, updated_at = now()
   where application_id = p_app and status in ('scheduled','failed') $$;

-- gera as aplicações previstas da agenda (horizonte de 180 dias, no máximo 60 por vez); nunca recria o que já passou por aqui (generated_until)
create or replace function private.med_generate(p_schedule uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare s public.med_schedules; v_today date := private.brt_date(now()); v_until date := private.brt_date(now()) + 180; d date; v_n int := 0; v_seen int := 0; v_last date; v_id uuid;
begin
  select * into s from public.med_schedules where id = p_schedule and status = 'active' for update;
  if s.id is null then return 0; end if;
  for d in select * from private.med_dates(s.interval_kind, s.interval_n, s.anchor_on, v_today, s.generated_until, v_until, 60) loop
    v_seen := v_seen + 1; v_last := d;
    insert into public.med_applications (clinic_id, patient_id, item_id, schedule_id, scheduled_on, place)
    values (s.clinic_id, s.patient_id, s.item_id, s.id, d, s.place)
    on conflict (item_id, scheduled_on) where status in ('planned','done') do nothing
    returning id into v_id;
    if v_id is not null then perform private.med_make_reminders(v_id); v_n := v_n + 1; end if;
    v_id := null;
  end loop;
  update public.med_schedules set generated_until = case when s.interval_kind = 'once' then s.anchor_on when v_seen >= 60 then v_last else v_until end, updated_at = now() where id = s.id;
  return v_n;
end $$;

-- cancela aplicações previstas (e avisos) de um medicamento; devolve quantas
create or replace function private.med_cancel_planned(p_item uuid, p_reason text, p_from date, p_keep_reported boolean) returns int
language plpgsql security definer set search_path = '' as $$
declare r record; v_n int := 0;
begin
  for r in select id from public.med_applications where item_id = p_item and status = 'planned' and scheduled_on >= coalesce(p_from, '-infinity'::date)
              and (not p_keep_reported or report_status <> 'pending') for update loop
    update public.med_applications set status = 'cancelled', cancel_reason = p_reason, updated_at = now() where id = r.id;
    perform private.med_cancel_reminders(r.id, p_reason);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- nova versão da prescrição (item travado pelo chamador)
create or replace function private.med_add_version(p_item public.med_items, p_action text, p_dose numeric, p_unit text, p_route text, p_freq text, p_from date, p_to date, p_statement uuid, p_note text)
returns public.med_prescription_versions language plpgsql security definer set search_path = '' as $$
declare v public.med_prescription_versions; v_next int;
begin
  select coalesce(max(version), 0) + 1 into v_next from public.med_prescription_versions where item_id = p_item.id;
  insert into public.med_prescription_versions (clinic_id, patient_id, item_id, version, dose, unit, route, frequency, valid_from, valid_to, action, statement_id, note,
                                                prescribed_by_profile_id, prescribed_by_discipline)
  values (p_item.clinic_id, p_item.patient_id, p_item.id, v_next, p_dose, p_unit, p_route, p_freq, p_from, p_to, p_action, p_statement, p_note,
          private.current_profile_id(), private.med_my_discipline(p_item.clinic_id, private.med_prescriber_disc(p_item.kind)))
  returning * into v;
  update public.med_items set current_version_id = v.id, updated_at = now() where id = p_item.id;
  return v;
end $$;

create or replace function private.med_version_json(v public.med_prescription_versions) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when v.id is null then null else jsonb_build_object('id', v.id, 'version', v.version, 'dose', v.dose, 'unit', v.unit, 'route', v.route, 'frequency', v.frequency,
    'valid_from', v.valid_from, 'valid_to', v.valid_to, 'action', v.action, 'note', v.note, 'created_at', v.created_at,
    'prescribed_by', (select full_name from public.profiles where id = v.prescribed_by_profile_id), 'discipline', v.prescribed_by_discipline) end $$;

-- ───────────────────────── 4) Relato: entra pela equipe (anamnese, documento, receita) ou pelo paciente; nunca vira ordem sozinho
create or replace function private.med_insert_statement(p_patient uuid, p_name text, p_kind text, p_dose numeric, p_unit text, p_route text, p_freq text,
                                                        p_from date, p_to date, p_source text, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid := private.patient_clinic(p_patient); v_name text := private.med_clean(p_name, 120); v_unit text := private.med_clean(p_unit, 20);
        v_id uuid; v_item uuid; v_key text;
begin
  if v_name is null then raise exception 'INVALID_NAME' using errcode = '22023'; end if;
  if p_kind not in ('medication','supplement') then raise exception 'INVALID_KIND' using errcode = '22023'; end if;
  if p_dose is not null and (p_dose <= 0 or p_dose > 100000) then raise exception 'INVALID_DOSE' using errcode = '22023'; end if;
  if p_dose is not null and v_unit is null then raise exception 'UNIT_REQUIRED' using errcode = '22023'; end if;
  if p_to is not null and p_from is not null and p_to < p_from then raise exception 'INVALID_PERIOD' using errcode = '22023'; end if;
  v_key := lower(btrim(regexp_replace(v_name, '\s+', ' ', 'g')));
  if exists (select 1 from public.med_statements s where s.patient_id = p_patient and s.kind = p_kind and s.name_key = v_key and s.status = 'pending') then
    raise exception 'STATEMENT_EXISTS' using errcode = '23505';
  end if;
  select i.id into v_item from public.med_items i where i.patient_id = p_patient and i.kind = p_kind and i.name_key = v_key;
  insert into public.med_statements (clinic_id, patient_id, item_id, name, kind, dose, unit, route, frequency, valid_from, valid_to, source, note, reported_by_profile_id)
  values (v_clinic, p_patient, v_item, v_name, p_kind, p_dose, v_unit, private.med_clean(p_route, 40), private.med_clean(p_freq, 80), p_from, p_to, p_source,
          private.med_clean(p_note, 300), private.current_profile_id())
  returning id into v_id;
  perform private.med_log(v_clinic, p_patient, v_item, null, 'statement_added', jsonb_build_object('statement_id', v_id, 'name', v_name, 'source', p_source));
  return v_id;
end $$;

create or replace function public.med_add_statement(p_patient uuid, p_name text, p_kind text, p_dose numeric, p_unit text, p_route text, p_frequency text,
                                                    p_valid_from date, p_valid_to date, p_source text, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  perform private.med_require(p_patient, array['medico','nutricionista']);
  if p_source is null or p_source not in ('anamnese','documento','receita','profissional') then raise exception 'INVALID_SOURCE' using errcode = '22023'; end if;
  return private.med_insert_statement(p_patient, p_name, coalesce(p_kind, 'medication'), p_dose, p_unit, p_route, p_frequency, p_valid_from, p_valid_to, p_source, p_note);
end $$;

-- O PACIENTE conta o que usa: relato com fonte "paciente"
create or replace function public.my_report_medication(p_name text, p_kind text default 'medication', p_dose numeric default null, p_unit text default null,
                                                       p_route text default null, p_frequency text default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_patient uuid;
begin
  select pt.id into v_patient from public.patients pt where pt.profile_id = private.current_profile_id() limit 1;
  if v_patient is null or not private.clinic_is_operational(private.patient_clinic(v_patient)) then raise exception 'forbidden' using errcode = '42501'; end if;
  return private.med_insert_statement(v_patient, p_name, coalesce(p_kind, 'medication'), p_dose, p_unit, p_route, p_frequency, null, null, 'patient', p_note);
end $$;

-- ───────────────────────── 5) Conciliar: manter | iniciar | alterar | suspender | descartar (cria nova VERSÃO; nunca duplica o medicamento)
create or replace function public.med_reconcile(p_statement uuid, p_action text, p_fields jsonb default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare st public.med_statements; it public.med_items; cur public.med_prescription_versions; v public.med_prescription_versions;
        f jsonb; v_dose numeric; v_unit text; v_route text; v_freq text; v_from date; v_to date; v_note text := private.med_clean(p_note, 300); v_cancelled int := 0;
begin
  select * into st from public.med_statements where id = p_statement for update;
  if st.id is null then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  if st.status <> 'pending' then raise exception 'ALREADY_RESOLVED' using errcode = '22023'; end if;
  if p_action not in ('start','keep','change','suspend','discard') then raise exception 'INVALID_ACTION' using errcode = '22023'; end if;
  if p_action in ('keep','discard') then perform private.med_require(st.patient_id, array['medico','nutricionista']);
  else perform private.med_require(st.patient_id, private.med_prescriber_disc(st.kind)); end if;

  select * into it from public.med_items where patient_id = st.patient_id and kind = st.kind and name_key = st.name_key for update;
  if p_action = 'discard' then
    update public.med_statements set status = 'discarded', resolution = 'discard', resolved_by_profile_id = private.current_profile_id(), resolved_at = now(), resolution_note = v_note where id = st.id;
    perform private.med_log(st.clinic_id, st.patient_id, it.id, null, 'reconciled_discard', jsonb_build_object('statement_id', st.id, 'name', st.name, 'note', v_note));
    return jsonb_build_object('item_id', it.id, 'version_id', null);
  end if;

  f := coalesce(p_fields, jsonb_build_object('dose', st.dose, 'unit', st.unit, 'route', st.route, 'frequency', st.frequency, 'valid_from', st.valid_from, 'valid_to', st.valid_to));
  v_dose := nullif(f ->> 'dose', '')::numeric; v_unit := private.med_clean(f ->> 'unit', 20); v_route := private.med_clean(f ->> 'route', 40);
  v_freq := private.med_clean(f ->> 'frequency', 80); v_from := nullif(f ->> 'valid_from', '')::date; v_to := nullif(f ->> 'valid_to', '')::date;
  if v_dose is not null and (v_dose <= 0 or v_dose > 100000) then raise exception 'INVALID_DOSE' using errcode = '22023'; end if;
  if v_dose is not null and v_unit is null then raise exception 'UNIT_REQUIRED' using errcode = '22023'; end if;
  if v_from is not null and v_to is not null and v_to < v_from then raise exception 'INVALID_PERIOD' using errcode = '22023'; end if;

  if p_action = 'start' then
    if it.id is not null and it.status = 'active' then raise exception 'ITEM_EXISTS' using errcode = '23505'; end if;   -- já existe: use manter ou alterar
    if it.id is null then
      insert into public.med_items (clinic_id, patient_id, name, kind, created_by_profile_id) values (st.clinic_id, st.patient_id, st.name, st.kind, private.current_profile_id()) returning * into it;
    else
      update public.med_items set status = 'active', suspended_reason = null, suspended_by_profile_id = null, suspended_at = null, updated_at = now() where id = it.id returning * into it;
    end if;
    v := private.med_add_version(it, 'start', v_dose, v_unit, v_route, v_freq, v_from, v_to, st.id, v_note);
  elsif p_action = 'keep' then
    if it.id is null or it.status <> 'active' then raise exception 'ITEM_NOT_ACTIVE' using errcode = '22023'; end if;
    select * into v from public.med_prescription_versions where id = it.current_version_id;
  elsif p_action = 'change' then
    if it.id is null or it.status = 'ended' then raise exception 'ITEM_NOT_ACTIVE' using errcode = '22023'; end if;
    select * into cur from public.med_prescription_versions where id = it.current_version_id;
    if it.status = 'active' and cur.id is not null and (cur.dose, cur.unit, cur.route, cur.frequency, cur.valid_from, cur.valid_to)
         is not distinct from (v_dose, v_unit, v_route, v_freq, v_from, v_to) then raise exception 'NO_CHANGE' using errcode = '22023'; end if;
    if it.status = 'suspended' then
      update public.med_items set status = 'active', suspended_reason = null, suspended_by_profile_id = null, suspended_at = null, updated_at = now() where id = it.id returning * into it;
    end if;
    v := private.med_add_version(it, 'change', v_dose, v_unit, v_route, v_freq, v_from, v_to, st.id, v_note);
  else -- suspend
    if it.id is null or it.status <> 'active' then raise exception 'ITEM_NOT_ACTIVE' using errcode = '22023'; end if;
    if v_note is null or char_length(v_note) < 3 then raise exception 'REASON_REQUIRED' using errcode = '22023'; end if;
    update public.med_items set status = 'suspended', suspended_reason = v_note, suspended_by_profile_id = private.current_profile_id(), suspended_at = now(), updated_at = now() where id = it.id returning * into it;
    v_cancelled := private.med_cancel_planned(it.id, 'Medicamento suspenso: ' || v_note, null, true);
    update public.med_schedules set status = 'ended', updated_at = now() where item_id = it.id and status = 'active';
  end if;
  update public.med_statements set status = 'reconciled', resolution = p_action, item_id = it.id, resolved_by_profile_id = private.current_profile_id(), resolved_at = now(), resolution_note = v_note where id = st.id;
  perform private.med_log(st.clinic_id, st.patient_id, it.id, null, 'reconciled_' || p_action,
    jsonb_build_object('statement_id', st.id, 'name', it.name, 'version', v.version, 'dose', v.dose, 'unit', v.unit, 'cancelled_applications', v_cancelled, 'note', v_note));
  return jsonb_build_object('item_id', it.id, 'version_id', v.id, 'version', v.version, 'cancelled', v_cancelled);
end $$;

-- Suspender (ou encerrar) direto na lista: motivo e autor ficam; aplicações e avisos futuros são cancelados
create or replace function public.med_suspend(p_item uuid, p_reason text, p_end boolean default false)
returns int language plpgsql security definer set search_path = '' as $$
declare it public.med_items; v_reason text := private.med_clean(p_reason, 300); v_n int;
begin
  select * into it from public.med_items where id = p_item for update;
  if it.id is null then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  perform private.med_require(it.patient_id, private.med_prescriber_disc(it.kind));
  if it.status <> 'active' then raise exception 'ITEM_NOT_ACTIVE' using errcode = '22023'; end if;
  if v_reason is null or char_length(v_reason) < 3 then raise exception 'REASON_REQUIRED' using errcode = '22023'; end if;
  update public.med_items set status = case when coalesce(p_end, false) then 'ended' else 'suspended' end, suspended_reason = v_reason,
         suspended_by_profile_id = private.current_profile_id(), suspended_at = now(), updated_at = now() where id = it.id;
  v_n := private.med_cancel_planned(it.id, case when coalesce(p_end, false) then 'Tratamento encerrado: ' else 'Medicamento suspenso: ' end || v_reason, null, true);
  update public.med_schedules set status = 'ended', updated_at = now() where item_id = it.id and status = 'active';
  perform private.med_log(it.clinic_id, it.patient_id, it.id, null, case when coalesce(p_end, false) then 'ended' else 'suspended' end,
    jsonb_build_object('name', it.name, 'reason', v_reason, 'cancelled_applications', v_n));
  return v_n;
end $$;

-- ───────────────────────── 6) Agenda de aplicações
create or replace function public.med_save_schedule(p_item uuid, p_kind text, p_n int, p_first_on date, p_place text, p_patient_notice int default 0, p_pro_notice int default 7)
returns uuid language plpgsql security definer set search_path = '' as $$
declare it public.med_items; v_id uuid; v_today date := private.brt_date(now());
begin
  select * into it from public.med_items where id = p_item for update;
  if it.id is null then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  perform private.med_require(it.patient_id, private.med_prescriber_disc(it.kind));
  if it.status <> 'active' then raise exception 'ITEM_NOT_ACTIVE' using errcode = '22023'; end if;
  if p_kind is null or p_kind not in ('once','weekly','monthly','every_n_days') then raise exception 'INVALID_INTERVAL' using errcode = '22023'; end if;
  if coalesce(p_n, 1) not between 1 and 365 or (p_kind in ('weekly','monthly') and coalesce(p_n, 1) > 12) then raise exception 'INVALID_INTERVAL' using errcode = '22023'; end if;
  if p_first_on is null or p_first_on < v_today - 30 or p_first_on > v_today + 730 then raise exception 'INVALID_DATE' using errcode = '22023'; end if;
  if p_place is null or p_place not in ('clinic','home') then raise exception 'INVALID_PLACE' using errcode = '22023'; end if;
  if coalesce(p_patient_notice, 0) not between 0 and 30 or coalesce(p_pro_notice, 7) not between 0 and 90 then raise exception 'INVALID_NOTICE' using errcode = '22023'; end if;
  if exists (select 1 from public.med_schedules where item_id = it.id and status = 'active') then raise exception 'SCHEDULE_EXISTS' using errcode = '23505'; end if;
  insert into public.med_schedules (clinic_id, patient_id, item_id, interval_kind, interval_n, anchor_on, place, patient_notice_days, pro_notice_days, created_by_profile_id)
  values (it.clinic_id, it.patient_id, it.id, p_kind, case when p_kind = 'once' then 1 else coalesce(p_n, 1) end, p_first_on, p_place, coalesce(p_patient_notice, 0), coalesce(p_pro_notice, 7), private.current_profile_id())
  returning id into v_id;
  perform private.med_generate(v_id);
  perform private.med_log(it.clinic_id, it.patient_id, it.id, null, 'schedule_saved', jsonb_build_object('kind', p_kind, 'n', p_n, 'first_on', p_first_on, 'place', p_place));
  return v_id;
end $$;

-- Prévia da mudança de intervalo: NADA é gravado. Mostra o que fica (passado), o que sai (previstas futuras) e as novas datas.
create or replace function public.med_preview_schedule_change(p_item uuid, p_kind text, p_n int, p_next_on date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare it public.med_items; v_today date := private.brt_date(now());
begin
  select * into it from public.med_items where id = p_item;
  if it.id is null then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  perform private.med_require(it.patient_id, private.med_prescriber_disc(it.kind));
  if p_kind is null or p_kind not in ('once','weekly','monthly','every_n_days') or p_next_on is null or p_next_on < v_today then raise exception 'INVALID_INTERVAL' using errcode = '22023'; end if;
  return jsonb_build_object(
    'kept', (select count(*) from public.med_applications a where a.item_id = it.id and (a.status <> 'planned' or a.scheduled_on < v_today or a.report_status = 'pending')),
    'cancelled_dates', coalesce((select jsonb_agg(a.scheduled_on order by a.scheduled_on) from public.med_applications a
                                  where a.item_id = it.id and a.status = 'planned' and a.scheduled_on >= v_today and a.report_status <> 'pending'), '[]'::jsonb),
    'new_dates', coalesce((select jsonb_agg(d order by d) from (select * from private.med_dates(p_kind, case when p_kind = 'once' then 1 else coalesce(p_n, 1) end, p_next_on, v_today, null, v_today + 180, 12) d) x), '[]'::jsonb));
end $$;

-- Aplica a mudança SÓ com confirmação: preserva realizadas, canceladas, reagendadas e atrasadas (passado); recalcula só as futuras.
create or replace function public.med_change_schedule(p_item uuid, p_kind text, p_n int, p_next_on date, p_place text, p_patient_notice int, p_pro_notice int, p_confirm boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare it public.med_items; s public.med_schedules; v_today date := private.brt_date(now()); v_cancel int; v_new int; v_id uuid;
begin
  select * into it from public.med_items where id = p_item for update;
  if it.id is null then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  perform private.med_require(it.patient_id, private.med_prescriber_disc(it.kind));
  if not coalesce(p_confirm, false) then raise exception 'CONFIRM_REQUIRED' using errcode = '22023'; end if;
  if it.status <> 'active' then raise exception 'ITEM_NOT_ACTIVE' using errcode = '22023'; end if;
  if p_kind is null or p_kind not in ('once','weekly','monthly','every_n_days') then raise exception 'INVALID_INTERVAL' using errcode = '22023'; end if;
  if coalesce(p_n, 1) not between 1 and 365 or (p_kind in ('weekly','monthly') and coalesce(p_n, 1) > 12) then raise exception 'INVALID_INTERVAL' using errcode = '22023'; end if;
  if p_next_on is null or p_next_on < v_today or p_next_on > v_today + 730 then raise exception 'INVALID_DATE' using errcode = '22023'; end if;
  if p_place is null or p_place not in ('clinic','home') then raise exception 'INVALID_PLACE' using errcode = '22023'; end if;
  if coalesce(p_patient_notice, 0) not between 0 and 30 or coalesce(p_pro_notice, 7) not between 0 and 90 then raise exception 'INVALID_NOTICE' using errcode = '22023'; end if;
  select * into s from public.med_schedules where item_id = it.id and status = 'active' for update;
  v_cancel := private.med_cancel_planned(it.id, 'Intervalo alterado', v_today, true);       -- só as previstas de hoje em diante (e sem relato do paciente pendente)
  update public.med_schedules set status = 'ended', updated_at = now() where item_id = it.id and status = 'active';
  insert into public.med_schedules (clinic_id, patient_id, item_id, interval_kind, interval_n, anchor_on, place, patient_notice_days, pro_notice_days, created_by_profile_id)
  values (it.clinic_id, it.patient_id, it.id, p_kind, case when p_kind = 'once' then 1 else coalesce(p_n, 1) end, p_next_on, p_place, coalesce(p_patient_notice, 0), coalesce(p_pro_notice, 7), private.current_profile_id())
  returning id into v_id;
  v_new := private.med_generate(v_id);
  perform private.med_log(it.clinic_id, it.patient_id, it.id, null, 'schedule_changed',
    jsonb_build_object('from_kind', s.interval_kind, 'from_n', s.interval_n, 'to_kind', p_kind, 'to_n', p_n, 'next_on', p_next_on, 'cancelled', v_cancel, 'created', v_new));
  return jsonb_build_object('schedule_id', v_id, 'cancelled', v_cancel, 'created', v_new);
end $$;

-- move UMA aplicação prevista para outra data: a antiga fica "reagendada" (aponta para a nova)
create or replace function private.med_move(p_app uuid, p_new_on date, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare a public.med_applications; n_id uuid;
begin
  select * into a from public.med_applications where id = p_app for update;
  update public.med_applications set status = 'rescheduled', cancel_reason = p_reason, updated_at = now() where id = a.id;
  perform private.med_cancel_reminders(a.id, 'Reagendada');
  insert into public.med_applications (clinic_id, patient_id, item_id, schedule_id, scheduled_on, place, rescheduled_from_id, report_status, report_on, report_at, report_note)
  values (a.clinic_id, a.patient_id, a.item_id, a.schedule_id, p_new_on, a.place, a.id, a.report_status, a.report_on, a.report_at, a.report_note) returning id into n_id;
  update public.med_applications set rescheduled_to_id = n_id where id = a.id;
  perform private.med_make_reminders(n_id);
  insert into public.med_application_exams (application_id, exam_item_id, patient_id, clinic_id, linked_by_profile_id)
    select n_id, e.exam_item_id, e.patient_id, e.clinic_id, e.linked_by_profile_id from public.med_application_exams e where e.application_id = a.id;
  return n_id;
end $$;

-- p_recalc_following = true só depois que a equipe confirmou na tela: as seguintes andam o mesmo número de dias (e a agenda acompanha)
create or replace function public.med_reschedule_application(p_app uuid, p_new_on date, p_reason text default null, p_recalc_following boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare a public.med_applications; it public.med_items; v_today date := private.brt_date(now()); v_new uuid; v_delta int; r record; v_moved int := 0;
begin
  select * into a from public.med_applications where id = p_app for update;
  if a.id is null then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  select * into it from public.med_items where id = a.item_id;
  perform private.med_require(a.patient_id, array['medico','nutricionista']);
  if a.status <> 'planned' then raise exception 'NOT_PLANNED' using errcode = '22023'; end if;
  if it.status <> 'active' then raise exception 'ITEM_NOT_ACTIVE' using errcode = '22023'; end if;
  if p_new_on is null or p_new_on < v_today or p_new_on > v_today + 730 or p_new_on = a.scheduled_on then raise exception 'INVALID_DATE' using errcode = '22023'; end if;
  if exists (select 1 from public.med_applications x where x.item_id = a.item_id and x.scheduled_on = p_new_on and x.status in ('planned','done')) then raise exception 'APPLICATION_EXISTS' using errcode = '23505'; end if;
  v_delta := p_new_on - a.scheduled_on;
  v_new := private.med_move(a.id, p_new_on, private.med_clean(p_reason, 300));
  if coalesce(p_recalc_following, false) then
    for r in select id, scheduled_on from public.med_applications where item_id = a.item_id and status = 'planned' and scheduled_on > a.scheduled_on and id <> v_new
              order by case when v_delta > 0 then -(scheduled_on - date '2000-01-01') else (scheduled_on - date '2000-01-01') end loop
      perform private.med_move(r.id, r.scheduled_on + v_delta, 'Agenda recalculada após mudança de data');
      v_moved := v_moved + 1;
    end loop;
    update public.med_schedules set anchor_on = anchor_on + v_delta, generated_until = generated_until + v_delta, updated_at = now() where id = a.schedule_id and status = 'active';
  end if;
  perform private.med_log(a.clinic_id, a.patient_id, a.item_id, v_new, 'rescheduled',
    jsonb_build_object('from', a.scheduled_on, 'to', p_new_on, 'reason', private.med_clean(p_reason, 300), 'following_moved', v_moved));
  return v_new;
end $$;

create or replace function public.med_cancel_application(p_app uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.med_applications; v_reason text := private.med_clean(p_reason, 300);
begin
  select * into a from public.med_applications where id = p_app for update;
  if a.id is null then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  perform private.med_require(a.patient_id, array['medico','nutricionista']);
  if a.status <> 'planned' then raise exception 'NOT_PLANNED' using errcode = '22023'; end if;
  if v_reason is null or char_length(v_reason) < 3 then raise exception 'REASON_REQUIRED' using errcode = '22023'; end if;
  update public.med_applications set status = 'cancelled', cancel_reason = v_reason, updated_at = now() where id = a.id;
  perform private.med_cancel_reminders(a.id, v_reason);
  perform private.med_log(a.clinic_id, a.patient_id, a.item_id, a.id, 'cancelled', jsonb_build_object('scheduled_on', a.scheduled_on, 'reason', v_reason));
end $$;

-- ───────────────────────── 7) Confirmar aplicação REALIZADA (única porta para "realizada"): dose, unidade, data real e responsável explícitos
-- p_stock = {item_id, unit_id, lot_id, qty, authorized:true}: baixa do estoque só aqui, só na clínica, com lote e quantidade; lote vencido bloqueia; tudo numa transação.
create or replace function public.med_confirm_application(p_app uuid, p_done_on date, p_dose numeric, p_unit text, p_place text, p_performed_by text default null,
                                                          p_note text default null, p_stock jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.med_applications; it public.med_items; v_today date := private.brt_date(now()); v_unit text := private.med_clean(p_unit, 20); v_by text;
        v_mov uuid[] := '{}'; v_item uuid; v_unit_id uuid; v_lot uuid; v_qty numeric; l public.stock_lots; r jsonb;
begin
  select * into a from public.med_applications where id = p_app for update;
  if a.id is null then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  select * into it from public.med_items where id = a.item_id;
  perform private.med_require(a.patient_id, array['medico','nutricionista']);
  if a.status <> 'planned' then raise exception 'NOT_PLANNED' using errcode = '22023'; end if;
  if it.status <> 'active' then raise exception 'ITEM_NOT_ACTIVE' using errcode = '22023'; end if;
  if p_done_on is null or p_done_on > v_today or p_done_on < v_today - 365 then raise exception 'INVALID_DATE' using errcode = '22023'; end if;
  if p_dose is null or p_dose <= 0 or p_dose > 100000 then raise exception 'DOSE_REQUIRED' using errcode = '22023'; end if;
  if v_unit is null then raise exception 'UNIT_REQUIRED' using errcode = '22023'; end if;
  if p_place is null or p_place not in ('clinic','home') then raise exception 'INVALID_PLACE' using errcode = '22023'; end if;
  v_by := coalesce(private.med_clean(p_performed_by, 120), private.med_my_name());
  if v_by is null then raise exception 'PERFORMER_REQUIRED' using errcode = '22023'; end if;

  if p_stock is not null and p_stock <> 'null'::jsonb then
    if p_place <> 'clinic' then raise exception 'STOCK_ONLY_CLINIC' using errcode = '22023'; end if;
    if not coalesce((p_stock ->> 'authorized')::boolean, false) then raise exception 'STOCK_NOT_AUTHORIZED' using errcode = '22023'; end if;
    v_item := nullif(p_stock ->> 'item_id', '')::uuid; v_unit_id := nullif(p_stock ->> 'unit_id', '')::uuid; v_lot := nullif(p_stock ->> 'lot_id', '')::uuid; v_qty := nullif(p_stock ->> 'qty', '')::numeric;
    if v_item is null or v_unit_id is null or v_lot is null or v_qty is null or v_qty <= 0 then raise exception 'STOCK_LOT_REQUIRED' using errcode = '22023'; end if;
    if not exists (select 1 from public.stock_items i where i.id = v_item and i.clinic_id = a.clinic_id and i.is_active) then raise exception 'INVALID_ITEM' using errcode = '22023'; end if;
    if not exists (select 1 from public.clinic_units u where u.id = v_unit_id and u.clinic_id = a.clinic_id and u.is_active) then raise exception 'INVALID_UNITS' using errcode = '22023'; end if;
    select * into l from public.stock_lots x where x.id = v_lot and x.item_id = v_item and x.unit_id = v_unit_id and x.clinic_id = a.clinic_id;
    if l.id is null then raise exception 'INVALID_LOT' using errcode = '22023'; end if;
    if l.expiry_date is not null and l.expiry_date < v_today then raise exception 'LOT_EXPIRED' using errcode = '22023'; end if;
    r := private.stock_exit(a.clinic_id, v_unit_id, v_item, 'appointment', v_qty,
           jsonb_build_object('patient_id', a.patient_id, 'occurred_on', p_done_on, 'lot_id', v_lot,
                              'reason', left('Aplicação de ' || it.name || ' na clínica (lote ' || l.lot_code || ')', 300)));
    v_mov := array(select jsonb_array_elements_text(r -> 'movement_ids')::uuid);
  end if;

  update public.med_applications set status = 'done', done_on = p_done_on, dose = round(p_dose, 3), unit = v_unit, place = p_place, performed_by_name = v_by,
         confirmed_by_profile_id = private.current_profile_id(), confirmed_at = now(), done_note = private.med_clean(p_note, 300),
         report_status = case when report_status = 'pending' then 'validated' else report_status end,
         report_resolved_by_profile_id = case when report_status = 'pending' then private.current_profile_id() else report_resolved_by_profile_id end,
         stock_item_id = v_item, stock_lot_code = l.lot_code, stock_lot_expiry = l.expiry_date, stock_qty = v_qty, stock_movement_ids = v_mov, updated_at = now()
   where id = a.id;
  perform private.med_cancel_reminders(a.id, 'Aplicação realizada');
  perform private.med_log(a.clinic_id, a.patient_id, a.item_id, a.id, 'confirmed',
    jsonb_build_object('scheduled_on', a.scheduled_on, 'done_on', p_done_on, 'dose', round(p_dose, 3), 'unit', v_unit, 'place', p_place, 'performed_by', v_by,
                       'validated_patient_report', a.report_status = 'pending'));
  if cardinality(v_mov) > 0 then
    perform private.med_log(a.clinic_id, a.patient_id, a.item_id, a.id, 'stock_out',
      jsonb_build_object('stock_item_id', v_item, 'lot', l.lot_code, 'lot_expiry', l.expiry_date, 'qty', v_qty, 'movement_ids', to_jsonb(v_mov), 'authorized', true));
  end if;
  -- mantém a agenda cheia (sem cron): gera as próximas quando restam poucas previstas
  if a.schedule_id is not null and (select count(*) from public.med_applications x where x.schedule_id = a.schedule_id and x.status = 'planned') < 12 then
    perform private.med_generate(a.schedule_id);
  end if;
  return jsonb_build_object('application_id', a.id, 'movement_ids', to_jsonb(v_mov));
end $$;

create or replace function public.med_dismiss_report(p_app uuid, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.med_applications;
begin
  select * into a from public.med_applications where id = p_app for update;
  if a.id is null then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  perform private.med_require(a.patient_id, array['medico','nutricionista']);
  if a.report_status <> 'pending' then raise exception 'NO_REPORT' using errcode = '22023'; end if;
  update public.med_applications set report_status = 'dismissed', report_resolved_by_profile_id = private.current_profile_id(), updated_at = now() where id = a.id;
  perform private.med_log(a.clinic_id, a.patient_id, a.item_id, a.id, 'report_dismissed', jsonb_build_object('note', private.med_clean(p_note, 300), 'report_on', a.report_on));
end $$;

-- O PACIENTE avisa "apliquei": vira RELATO na aplicação prevista (a mais antiga já vencida ou de hoje). Não muda o estado, não baixa estoque.
create or replace function public.my_report_application(p_app uuid default null, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_patient uuid; v_clinic uuid; a public.med_applications; v_today date := private.brt_date(now());
begin
  select pt.id, pt.clinic_id into v_patient, v_clinic from public.patients pt where pt.profile_id = private.current_profile_id() limit 1;
  if v_patient is null or not private.clinic_is_operational(v_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not coalesce((select s.patient_reminder_enabled from public.clinic_med_settings s where s.clinic_id = v_clinic), false) then
    raise exception 'forbidden: reminder is off for this clinic' using errcode = '42501';
  end if;
  select x.* into a from public.med_applications x join public.med_items i on i.id = x.item_id
   where x.patient_id = v_patient and x.status = 'planned' and x.scheduled_on <= v_today and i.status = 'active' and (p_app is null or x.id = p_app)
   order by (x.report_status = 'pending'), x.scheduled_on limit 1 for update of x;
  if a.id is null then raise exception 'NOTHING_DUE' using errcode = '22023'; end if;
  update public.med_applications set report_status = 'pending', report_on = v_today, report_at = now(), report_note = private.med_clean(p_note, 300), updated_at = now() where id = a.id;
  insert into public.med_audit (clinic_id, patient_id, item_id, application_id, action, actor_profile_id, actor_name, detail)
  values (a.clinic_id, v_patient, a.item_id, a.id, 'patient_reported', private.current_profile_id(), private.med_my_name(), jsonb_build_object('scheduled_on', a.scheduled_on, 'report_on', v_today));
  return a.id;
end $$;

-- ───────────────────────── 8) Exame pendente vinculado à aplicação: só AVISO (não bloqueia, não libera dose)
create or replace function public.med_link_exam(p_app uuid, p_exam_item uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.med_applications; e public.exam_order_items;
begin
  select * into a from public.med_applications where id = p_app;
  if a.id is null then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  perform private.med_require(a.patient_id, array['medico','nutricionista']);
  select * into e from public.exam_order_items where id = p_exam_item;
  if e.id is null or e.patient_id <> a.patient_id or e.clinic_id <> a.clinic_id then raise exception 'INVALID_EXAM' using errcode = '22023'; end if;
  insert into public.med_application_exams (application_id, exam_item_id, patient_id, clinic_id, linked_by_profile_id)
  values (a.id, e.id, a.patient_id, a.clinic_id, private.current_profile_id()) on conflict do nothing;
  perform private.med_log(a.clinic_id, a.patient_id, a.item_id, a.id, 'exam_linked', jsonb_build_object('exam', e.name, 'exam_status', e.status));
end $$;

create or replace function public.med_unlink_exam(p_app uuid, p_exam_item uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.med_applications;
begin
  select * into a from public.med_applications where id = p_app;
  if a.id is null then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  perform private.med_require(a.patient_id, array['medico','nutricionista']);
  delete from public.med_application_exams where application_id = a.id and exam_item_id = p_exam_item;
  perform private.med_log(a.clinic_id, a.patient_id, a.item_id, a.id, 'exam_unlinked', jsonb_build_object('exam_item_id', p_exam_item));
end $$;

-- Lotes de um item (para a baixa): o profissional não lê o estoque direto. Vencido aparece marcado e não pode ser escolhido.
create or replace function public.med_stock_lots(p_patient uuid, p_item uuid, p_unit uuid)
returns table (lot_id uuid, lot_code text, expiry_date date, qty_on_hand numeric, expired boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_clinic uuid := private.patient_clinic(p_patient);
begin
  perform private.med_require(p_patient, array['medico','nutricionista']);
  return query
    select l.id, l.lot_code, l.expiry_date, l.qty_on_hand, (l.expiry_date is not null and l.expiry_date < private.brt_date(now()))
      from public.stock_lots l join public.stock_items i on i.id = l.item_id
     where l.clinic_id = v_clinic and l.item_id = p_item and l.unit_id = p_unit and i.clinic_id = v_clinic and l.qty_on_hand > 0
     order by l.expiry_date nulls last, l.lot_code;
end $$;

-- Itens de estoque para o seletor (aplicação e entrega). Mesma regra da E6: só médico/nutricionista com acesso clínico (a A3 só olhava a disciplina).
create or replace function public.med_stock_options(p_patient uuid)
returns table (item_id uuid, item_name text, unit_id uuid, unit_name text, qty_on_hand numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.med_require(p_patient, array['medico','nutricionista']);
  return query
    select i.id, i.name, u.id, u.name, b.qty_on_hand
      from public.stock_items i
      join public.stock_balances b on b.item_id = i.id
      join public.clinic_units u on u.id = b.unit_id and u.is_active
     where i.clinic_id = private.patient_clinic(p_patient) and i.is_active and i.item_type = 'medication'
     order by i.name, u.is_primary desc, u.name;
end $$;

-- Entrega de canetas/doses ao paciente (como na A3): data, quantidade inteira (1 a 99), observação e, opcional, item de estoque com baixa da MESMA quantidade
-- (FEFO da E3: lote vencido e saldo insuficiente bloqueiam e nada é gravado). Sem item escolhido, só registra. Vale para medicamento em uso.
create or replace function public.med_register_delivery(p_item uuid, p_delivered_on date, p_quantity int, p_note text default null,
                                                       p_stock_item uuid default null, p_stock_unit uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare it public.med_items; v_today date := private.brt_date(now()); v_mov uuid[] := '{}'; v_id uuid;
begin
  select * into it from public.med_items where id = p_item for update;
  if it.id is null then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  perform private.med_require(it.patient_id, array['medico','nutricionista']);
  if it.status <> 'active' then raise exception 'ITEM_NOT_ACTIVE' using errcode = '22023'; end if;
  if p_quantity is null or p_quantity not between 1 and 99 then raise exception 'INVALID_QUANTITY' using errcode = '22023'; end if;
  if p_delivered_on is null or p_delivered_on > v_today or p_delivered_on < v_today - 365 then raise exception 'INVALID_DATE' using errcode = '22023'; end if;
  if p_stock_item is not null then
    if p_stock_unit is null then raise exception 'STOCK_LINK_INCOMPLETE' using errcode = '22023'; end if;
    v_mov := private.med_stock_out(it.clinic_id, it.patient_id, p_stock_item, p_stock_unit, p_quantity, p_delivered_on,
                                   'Entrega de ' || p_quantity::text || ' un. de ' || it.name || ' ao paciente');
  end if;
  insert into public.med_deliveries (clinic_id, patient_id, item_id, delivered_on, quantity, note, stock_item_id, stock_movement_ids, created_by_profile_id)
  values (it.clinic_id, it.patient_id, it.id, p_delivered_on, p_quantity, private.med_clean(p_note, 300), p_stock_item, v_mov, private.current_profile_id())
  returning id into v_id;
  perform private.med_log(it.clinic_id, it.patient_id, it.id, null, 'delivery_recorded',
    jsonb_build_object('delivery_id', v_id, 'delivered_on', p_delivered_on, 'quantity', p_quantity, 'stock_item_id', p_stock_item, 'movement_ids', to_jsonb(v_mov)));
  return v_id;
end $$;

-- Apagar uma entrega lançada errada. A baixa de estoque, se houve, é ESTORNADA (nada é apagado do kardex); o ato fica na auditoria.
create or replace function public.med_delete_delivery(p_delivery uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.med_deliveries; m uuid;
begin
  select * into d from public.med_deliveries where id = p_delivery for update;
  if d.id is null then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  perform private.med_require(d.patient_id, array['medico','nutricionista']);
  foreach m in array coalesce(d.stock_movement_ids, '{}') loop
    perform private.stock_reverse_one(m, 'Entrega de medicação desfeita', false);
  end loop;
  delete from public.med_deliveries where id = d.id;
  perform private.med_log(d.clinic_id, d.patient_id, d.item_id, null, 'delivery_removed',
    jsonb_build_object('delivery_id', d.id, 'delivered_on', d.delivered_on, 'quantity', d.quantity, 'stock_item_id', d.stock_item_id, 'reversed_movement_ids', to_jsonb(d.stock_movement_ids)));
end $$;

-- ───────────────────────── 9) Avisos: tarefa do profissional e envio ao paciente
create or replace function public.med_review_tasks(p_limit int default 100)
returns table (reminder_id uuid, patient_id uuid, patient_name text, application_id uuid, item_name text, scheduled_on date, due_on date, pending_exams int)
language plpgsql stable security definer set search_path = '' as $$
declare v_today date := private.brt_date(now());
begin
  if private.current_profile_id() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  return query
    select r.id, r.patient_id, pr.full_name, a.id, i.name, a.scheduled_on, r.due_on,
           (select count(*)::int from public.med_application_exams e join public.exam_order_items x on x.id = e.exam_item_id where e.application_id = a.id and x.status = 'pending')
      from public.med_reminders r
      join public.med_applications a on a.id = r.application_id and a.status = 'planned'
      join public.med_items i on i.id = a.item_id
      join public.patients pt on pt.id = r.patient_id
      left join public.profiles pr on pr.id = pt.profile_id
     where r.audience = 'professional' and r.status = 'scheduled' and r.due_on <= v_today
       and private.clinical_can_access_patient(r.patient_id) and coalesce(private.can_write_discipline(r.patient_id, array['medico','nutricionista']), false)
     order by a.scheduled_on, pr.full_name
     limit least(greatest(coalesce(p_limit, 100), 1), 300);
end $$;

create or replace function public.med_complete_review(p_reminder uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.med_reminders;
begin
  select * into r from public.med_reminders where id = p_reminder and audience = 'professional' for update;
  if r.id is null then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  perform private.med_require(r.patient_id, array['medico','nutricionista']);
  if r.status <> 'scheduled' then raise exception 'ALREADY_RESOLVED' using errcode = '22023'; end if;
  update public.med_reminders set status = 'done', done_by_profile_id = private.current_profile_id(), done_at = now(), updated_at = now() where id = r.id;
  perform private.med_log(r.clinic_id, r.patient_id, null, r.application_id, 'review_done', '{}'::jsonb);
end $$;

-- Envia os avisos ao paciente que venceram (in-app: notifications + communication_log; sem WhatsApp/e-mail real). Falha fica registrada e é tentada de novo (até 3).
create or replace function private.med_dispatch(p_clinic uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_today date := private.brt_date(now()); v_sent int := 0; v_failed int := 0; v_expired int := 0; v_msg text; v_title text; v_err text; v_clinic_name text;
begin
  for r in
    select m.id as rid, m.clinic_id, m.patient_id, m.attempts, a.scheduled_on, a.id as app_id, i.name as item_name, pt.profile_id, pr.full_name
      from public.med_reminders m
      join public.med_applications a on a.id = m.application_id
      join public.med_items i on i.id = a.item_id
      join public.patients pt on pt.id = m.patient_id
      left join public.profiles pr on pr.id = pt.profile_id
     where m.audience = 'patient' and m.status in ('scheduled','failed') and m.due_on <= v_today and m.attempts < 3
       and (p_clinic is null or m.clinic_id = p_clinic)
       and coalesce((select s.patient_reminder_enabled from public.clinic_med_settings s where s.clinic_id = m.clinic_id), false)
     order by m.due_on, m.id for update of m skip locked
  loop
    if r.scheduled_on < v_today - 3 or not exists (select 1 from public.med_applications x where x.id = r.app_id and x.status = 'planned') then
      update public.med_reminders set status = 'cancelled', cancel_reason = 'Expirado', updated_at = now() where id = r.rid; v_expired := v_expired + 1; continue;
    end if;
    select name into v_clinic_name from public.clinics where id = r.clinic_id;
    v_title := 'Lembrete de aplicação';
    v_msg := format('Olá, %s! A aplicação de %s está prevista para %s. Se já aplicou, avise pelo app em Meus medicamentos.',
      coalesce(nullif(split_part(btrim(coalesce(r.full_name, '')), ' ', 1), ''), 'paciente'), r.item_name,
      case when r.scheduled_on = v_today then 'hoje' else 'o dia ' || to_char(r.scheduled_on, 'DD/MM') end);
    begin
      if r.profile_id is null then raise exception 'Paciente sem conta no app'; end if;
      insert into public.notifications (patient_id, type, title, body) values (r.patient_id, 'reminder', v_title, left(v_msg, 1000));
      insert into public.communication_log (clinic_id, patient_id, channel, source, ref_id, subject, body, status, administrative, finished_at)
      values (r.clinic_id, r.patient_id, 'app', 'reminder', r.app_id, v_title, v_msg, 'sent', false, now());
      update public.med_reminders set status = 'sent', attempts = attempts + 1, sent_at = now(), last_error = null, updated_at = now() where id = r.rid;
      v_sent := v_sent + 1;
    exception when others then
      get stacked diagnostics v_err = message_text;
      update public.med_reminders set status = 'failed', attempts = attempts + 1, last_error = left(v_err, 300), updated_at = now() where id = r.rid;
      begin
        insert into public.communication_log (clinic_id, patient_id, channel, source, ref_id, subject, body, status, error, administrative, finished_at)
        values (r.clinic_id, r.patient_id, 'app', 'reminder', r.app_id, v_title, v_msg, 'failed', left(v_err, 300), false, now());
      exception when others then null; end;
      v_failed := v_failed + 1;
    end;
  end loop;
  return jsonb_build_object('sent', v_sent, 'failed', v_failed, 'expired', v_expired);
end $$;

create or replace function public.med_dispatch_reminders(p_clinic uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  -- a Edge/cron roda como service_role (sem perfil); a equipe clínica só dispara a própria clínica
  if private.current_profile_id() is not null then
    if p_clinic is null or not private.is_clinic_staff(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  elsif coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') <> 'service_role' and session_user not in ('postgres','supabase_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return private.med_dispatch(p_clinic);
end $$;

create or replace function private.med_dispatch_all() returns void
language plpgsql security definer set search_path = '' as $$
declare s record;
begin
  for s in select id from public.med_schedules where status = 'active' and (select count(*) from public.med_applications x where x.schedule_id = med_schedules.id and x.status = 'planned') < 12 loop
    perform private.med_generate(s.id);
  end loop;
  perform private.med_dispatch(null);
end $$;

-- ───────────────────────── 10) Leitura da ficha (uma chamada)
create or replace function public.med_overview(p_patient uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_today date := private.brt_date(now()); v_items jsonb; v_stmts jsonb; v_next jsonb; v_hist jsonb; v_tasks jsonb; v_audit jsonb; v_dels jsonb;
begin
  perform private.med_require_read(p_patient);
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'name', i.name, 'kind', i.kind, 'status', i.status, 'suspended_reason', i.suspended_reason, 'suspended_at', i.suspended_at,
      'suspended_by', (select full_name from public.profiles where id = i.suspended_by_profile_id),
      'current', (select private.med_version_json(v) from public.med_prescription_versions v where v.id = i.current_version_id),
      'versions', coalesce((select jsonb_agg(private.med_version_json(v) order by v.version desc) from public.med_prescription_versions v where v.item_id = i.id), '[]'::jsonb),
      'schedule', (select jsonb_build_object('id', s.id, 'interval_kind', s.interval_kind, 'interval_n', s.interval_n, 'anchor_on', s.anchor_on, 'place', s.place,
                     'patient_notice_days', s.patient_notice_days, 'pro_notice_days', s.pro_notice_days) from public.med_schedules s where s.item_id = i.id and s.status = 'active')
    ) order by (i.status = 'active') desc, i.name), '[]'::jsonb) into v_items
    from public.med_items i where i.patient_id = p_patient;
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'kind', s.kind, 'dose', s.dose, 'unit', s.unit, 'route', s.route, 'frequency', s.frequency,
      'valid_from', s.valid_from, 'valid_to', s.valid_to, 'source', s.source, 'note', s.note, 'created_at', s.created_at, 'item_id', i.id, 'item_status', i.status,
      'reported_by', (select full_name from public.profiles where id = s.reported_by_profile_id)) order by s.created_at), '[]'::jsonb) into v_stmts
    from public.med_statements s left join public.med_items i on i.patient_id = s.patient_id and i.kind = s.kind and i.name_key = s.name_key
   where s.patient_id = p_patient and s.status = 'pending';
  with apps as (
    select a.scheduled_on, a.created_at, a.status,
           jsonb_build_object('id', a.id, 'item_id', a.item_id, 'item_name', i.name, 'scheduled_on', a.scheduled_on, 'place', a.place,
             'status', a.status, 'state', case when a.status = 'planned' and a.scheduled_on < v_today then 'late' else a.status end,
             'days_late', case when a.status = 'planned' and a.scheduled_on < v_today then v_today - a.scheduled_on else 0 end,
             'done_on', a.done_on, 'dose', a.dose, 'unit', a.unit, 'performed_by', a.performed_by_name, 'note', a.done_note, 'cancel_reason', a.cancel_reason,
             'moved_to', (select jsonb_build_object('id', n.id, 'scheduled_on', n.scheduled_on) from public.med_applications n where n.id = a.rescheduled_to_id),
             'report', case when a.report_status = 'none' then null else jsonb_build_object('status', a.report_status, 'on', a.report_on, 'at', a.report_at, 'note', a.report_note) end,
             'exams', ex.exams, 'pending_exams', ex.pending,
             'stock', case when a.stock_item_id is null then null else jsonb_build_object('lot', a.stock_lot_code, 'expiry', a.stock_lot_expiry, 'qty', a.stock_qty) end,
             'reminder_patient', (select jsonb_build_object('status', r.status, 'due_on', r.due_on, 'error', r.last_error, 'attempts', r.attempts) from public.med_reminders r where r.application_id = a.id and r.audience = 'patient'),
             'reminder_pro', (select jsonb_build_object('status', r.status, 'due_on', r.due_on) from public.med_reminders r where r.application_id = a.id and r.audience = 'professional')) as j
      from public.med_applications a join public.med_items i on i.id = a.item_id
      cross join lateral (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'status', x.status) order by x.name), '[]'::jsonb) as exams,
                                 count(*) filter (where x.status = 'pending')::int as pending
                            from public.med_application_exams e join public.exam_order_items x on x.id = e.exam_item_id where e.application_id = a.id) ex
     where a.patient_id = p_patient)
  select
    coalesce((select jsonb_agg(x.j order by x.scheduled_on) from (select * from apps where status = 'planned' order by scheduled_on limit 40) x), '[]'::jsonb),
    coalesce((select jsonb_agg(x.j order by x.scheduled_on desc, x.created_at desc) from (select * from apps where status <> 'planned' order by scheduled_on desc, created_at desc limit 60) x), '[]'::jsonb)
    into v_next, v_hist;
  select coalesce(jsonb_agg(jsonb_build_object('reminder_id', t.reminder_id, 'application_id', t.application_id, 'item_name', t.item_name, 'scheduled_on', t.scheduled_on, 'due_on', t.due_on, 'pending_exams', t.pending_exams)), '[]'::jsonb)
    into v_tasks from public.med_review_tasks(300) t where t.patient_id = p_patient;
  select coalesce(jsonb_agg(jsonb_build_object('at', z.created_at, 'action', z.action, 'actor', z.actor_name, 'detail', z.detail) order by z.created_at desc), '[]'::jsonb) into v_audit
    from (select * from public.med_audit where patient_id = p_patient order by created_at desc limit 60) z;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'item_id', x.item_id, 'delivered_on', x.delivered_on, 'quantity', x.quantity, 'note', x.note,
           'stock', x.stock_item_id is not null, 'by', (select full_name from public.profiles where id = x.created_by_profile_id), 'at', x.created_at)
           order by x.delivered_on desc, x.created_at desc), '[]'::jsonb) into v_dels
    from (select * from public.med_deliveries where patient_id = p_patient order by delivered_on desc, created_at desc limit 200) x;
  return jsonb_build_object('today', v_today, 'items', v_items, 'statements', v_stmts, 'next', v_next, 'history', v_hist, 'tasks', v_tasks, 'audit', v_audit, 'deliveries', v_dels,
    'patient_reminder_enabled', coalesce((select s.patient_reminder_enabled from public.clinic_med_settings s where s.clinic_id = private.patient_clinic(p_patient)), false),
    'can_prescribe_medication', coalesce(private.can_write_discipline(p_patient, array['medico']), false),
    'can_prescribe_supplement', coalesce(private.can_write_discipline(p_patient, array['nutricionista']), false),
    'can_apply', coalesce(private.can_write_discipline(p_patient, array['medico','nutricionista']), false));
end $$;

-- ───────────────────────── 11) App do paciente
create or replace function public.my_medications() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_patient uuid; v_clinic uuid; v_today date := private.brt_date(now()); v_enabled boolean;
begin
  select pt.id, pt.clinic_id into v_patient, v_clinic from public.patients pt where pt.profile_id = private.current_profile_id() limit 1;
  if v_patient is null or not private.clinic_is_operational(v_clinic) then return jsonb_build_object('enabled', false, 'items', '[]'::jsonb, 'reports', '[]'::jsonb, 'upcoming', '[]'::jsonb, 'recent', '[]'::jsonb); end if;
  v_enabled := coalesce((select s.patient_reminder_enabled from public.clinic_med_settings s where s.clinic_id = v_clinic), false);
  return jsonb_build_object('enabled', v_enabled, 'today', v_today,
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'kind', i.kind, 'status', i.status, 'dose', v.dose, 'unit', v.unit, 'route', v.route, 'frequency', v.frequency,
         'valid_from', v.valid_from, 'valid_to', v.valid_to, 'suspended_reason', i.suspended_reason) order by (i.status = 'active') desc, i.name)
         from public.med_items i left join public.med_prescription_versions v on v.id = i.current_version_id where i.patient_id = v_patient and i.status <> 'ended'), '[]'::jsonb),
    'reports', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'dose', s.dose, 'unit', s.unit, 'frequency', s.frequency, 'created_at', s.created_at) order by s.created_at desc)
         from public.med_statements s where s.patient_id = v_patient and s.status = 'pending' and s.source = 'patient'), '[]'::jsonb),
    'upcoming', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'scheduled_on', x.scheduled_on, 'place', x.place, 'late', x.scheduled_on < v_today,
         'days_late', greatest(v_today - x.scheduled_on, 0), 'reported', x.report_status = 'pending', 'reported_on', x.report_on) order by x.scheduled_on)
         from (select a.*, i.name from public.med_applications a join public.med_items i on i.id = a.item_id
                where a.patient_id = v_patient and a.status = 'planned' and i.status = 'active' order by a.scheduled_on limit 6) x), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'done_on', x.done_on, 'dose', x.dose, 'unit', x.unit) order by x.done_on desc)
         from (select a.id, i.name, a.done_on, a.dose, a.unit from public.med_applications a join public.med_items i on i.id = a.item_id
                where a.patient_id = v_patient and a.status = 'done' order by a.done_on desc limit 5) x), '[]'::jsonb));
end $$;

-- A3: cartão "Hoje" do app, agora sobre o modelo novo (mesmo formato de resposta)
create or replace function public.med_patient_today() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_patient uuid; v_clinic uuid; v_today date := private.brt_date(now()); a record;
begin
  select pt.id, pt.clinic_id into v_patient, v_clinic from public.patients pt where pt.profile_id = private.current_profile_id() limit 1;
  if v_patient is null or not private.clinic_is_operational(v_clinic) then return jsonb_build_object('enabled', false); end if;
  if not coalesce((select s.patient_reminder_enabled from public.clinic_med_settings s where s.clinic_id = v_clinic), false) then return jsonb_build_object('enabled', false); end if;
  select x.id, x.scheduled_on, x.item_id, x.report_status, i.name, v.dose, v.unit into a
    from public.med_applications x join public.med_items i on i.id = x.item_id left join public.med_prescription_versions v on v.id = i.current_version_id
   where x.patient_id = v_patient and x.status = 'planned' and i.status = 'active' and x.scheduled_on <= v_today
   order by x.scheduled_on limit 1;
  if a.id is null then return jsonb_build_object('enabled', true, 'state', 'none'); end if;
  return jsonb_build_object('enabled', true, 'state', case when a.report_status = 'pending' then 'ok' when a.scheduled_on = v_today then 'today' else 'overdue' end,
    'due_on', a.scheduled_on, 'days_late', v_today - a.scheduled_on, 'treatment_id', a.id, 'medication', a.name,
    'dose_mg', case when lower(coalesce(a.unit, '')) = 'mg' then a.dose end, 'weekday', extract(dow from a.scheduled_on)::int);
end $$;

-- A3: "Já apliquei" agora é RELATO (a equipe valida); p_treatment é o id da aplicação prevista
create or replace function public.med_patient_confirm(p_treatment uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  return public.my_report_application(p_treatment, null);
end $$;

-- ───────────────────────── 12) Cópia única da A3 para o modelo novo (idempotente; A3 intacta)
do $$
declare t record; d record; it public.med_items; s uuid; v_first date; v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_ver uuid; v_n int := 0;
begin
  for t in select * from public.patient_med_treatments tr where not exists (select 1 from public.med_items i where i.legacy_treatment_id = tr.id) loop
    if exists (select 1 from public.med_items i where i.patient_id = t.patient_id and i.kind = 'medication' and i.name_key = lower(btrim(regexp_replace(t.medication, '\s+', ' ', 'g')))) then continue; end if;
    insert into public.med_items (clinic_id, patient_id, name, kind, status, suspended_reason, suspended_at, legacy_treatment_id, created_by_profile_id, created_at)
    values (t.clinic_id, t.patient_id, t.medication, 'medication', case when t.status = 'active' then 'active' else 'ended' end,
            case when t.status = 'ended' then 'Tratamento encerrado (importado da A3)' end, case when t.status = 'ended' then t.ended_on::timestamptz end, t.id, t.created_by, t.created_at)
    returning * into it;
    for d in select * from public.patient_med_doses x where x.treatment_id = t.id order by x.effective_on, x.created_at loop
      insert into public.med_prescription_versions (clinic_id, patient_id, item_id, version, dose, unit, valid_from, action, note, prescribed_by_profile_id, created_at)
      values (t.clinic_id, t.patient_id, it.id, coalesce((select max(version) from public.med_prescription_versions where item_id = it.id), 0) + 1, d.dose_mg, 'mg', d.effective_on, 'import',
              'Importado da A3' || coalesce(' · ' || d.note, ''), d.created_by, d.created_at) returning id into v_ver;
      update public.med_items set current_version_id = v_ver where id = it.id;
    end loop;
    insert into public.med_applications (clinic_id, patient_id, item_id, scheduled_on, status, place, done_on, dose, unit, performed_by_name, confirmed_by_profile_id, confirmed_at, done_note, created_at)
      select a.clinic_id, a.patient_id, it.id, a.applied_on, 'done', a.place, a.applied_on, a.dose_mg, 'mg', coalesce(a.applied_by_name, 'Importado'), coalesce(a.created_by, t.created_by, it.created_by_profile_id),
             a.created_at, 'Importado da A3' || case when a.source = 'patient' then ' (informado pelo paciente)' else '' end, a.created_at
        from public.patient_med_applications a where a.treatment_id = t.id and (coalesce(a.created_by, t.created_by, it.created_by_profile_id)) is not null
      on conflict do nothing;
    if t.status = 'active' then
      v_first := v_today + ((t.weekday - extract(dow from v_today)::int + 7) % 7);
      insert into public.med_schedules (clinic_id, patient_id, item_id, interval_kind, interval_n, anchor_on, place, created_by_profile_id)
      values (t.clinic_id, t.patient_id, it.id, 'weekly', 1, v_first, t.applied_where, t.created_by) returning id into s;
      perform private.med_generate(s);
    end if;
    v_n := v_n + 1;
  end loop;
end $$;

-- Entregas da A3 (patient_med_deliveries) para med_deliveries, ligadas ao medicamento novo (pelo tratamento copiado; na falta, pelo mesmo nome). Idempotente: legacy_delivery_id é único.
insert into public.med_deliveries (clinic_id, patient_id, item_id, delivered_on, quantity, note, stock_item_id, stock_movement_ids, legacy_delivery_id, created_by_profile_id, created_at)
select d.clinic_id, d.patient_id, i.id, d.delivered_on, d.quantity, d.note, d.stock_item_id, d.stock_movement_ids, d.id, d.created_by, d.created_at
  from public.patient_med_deliveries d
  join public.patient_med_treatments tr on tr.id = d.treatment_id
  join lateral (select x.id from public.med_items x
                 where x.patient_id = tr.patient_id and x.kind = 'medication'
                   and (x.legacy_treatment_id = tr.id or x.name_key = lower(btrim(regexp_replace(tr.medication, '\s+', ' ', 'g'))))
                 order by (x.legacy_treatment_id = tr.id) desc nulls last limit 1) i on true
 where not exists (select 1 from public.med_deliveries n where n.legacy_delivery_id = d.id)
on conflict (legacy_delivery_id) do nothing;

-- ───────────────────────── 13) pg_cron diário (06:30 America/Sao_Paulo): completa a agenda e envia os avisos vencidos
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('c2055-med-reminders-daily', '30 9 * * *', $cron$select private.med_dispatch_all();$cron$);
  end if;
end $$;

-- ───────────────────────── 14) Permissões de execução
revoke all on function
  private.med_immutable(), private.med_statement_guard(), private.med_require(uuid, text[]), private.med_require_read(uuid), private.med_prescriber_disc(text), private.med_my_name(),
  private.med_my_discipline(uuid, text[]), private.med_log(uuid, uuid, uuid, uuid, text, jsonb), private.med_clean(text, int), private.med_dates(text, int, date, date, date, date, int),
  private.med_make_reminders(uuid), private.med_cancel_reminders(uuid, text), private.med_generate(uuid), private.med_cancel_planned(uuid, text, date, boolean),
  private.med_add_version(public.med_items, text, numeric, text, text, text, date, date, uuid, text), private.med_version_json(public.med_prescription_versions),
  private.med_insert_statement(uuid, text, text, numeric, text, text, text, date, date, text, text), private.med_move(uuid, date, text), private.med_dispatch(uuid),
  private.med_dispatch_all()
  from public, anon, authenticated;
grant execute on function private.med_require(uuid, text[]), private.med_require_read(uuid), private.med_prescriber_disc(text), private.med_clean(text, int),
  private.med_version_json(public.med_prescription_versions) to authenticated;

revoke all on function
  public.med_overview(uuid), public.med_add_statement(uuid, text, text, numeric, text, text, text, date, date, text, text), public.med_reconcile(uuid, text, jsonb, text),
  public.med_suspend(uuid, text, boolean), public.med_save_schedule(uuid, text, int, date, text, int, int), public.med_preview_schedule_change(uuid, text, int, date),
  public.med_change_schedule(uuid, text, int, date, text, int, int, boolean), public.med_reschedule_application(uuid, date, text, boolean), public.med_cancel_application(uuid, text),
  public.med_confirm_application(uuid, date, numeric, text, text, text, text, jsonb), public.med_dismiss_report(uuid, text), public.med_link_exam(uuid, uuid), public.med_unlink_exam(uuid, uuid),
  public.med_stock_lots(uuid, uuid, uuid), public.med_stock_options(uuid), public.med_register_delivery(uuid, date, int, text, uuid, uuid), public.med_delete_delivery(uuid), public.med_review_tasks(int), public.med_complete_review(uuid), public.med_dispatch_reminders(uuid),
  public.my_medications(), public.my_report_medication(text, text, numeric, text, text, text, text), public.my_report_application(uuid, text),
  public.med_patient_today(), public.med_patient_confirm(uuid)
  from public, anon;
grant execute on function
  public.med_overview(uuid), public.med_add_statement(uuid, text, text, numeric, text, text, text, date, date, text, text), public.med_reconcile(uuid, text, jsonb, text),
  public.med_suspend(uuid, text, boolean), public.med_save_schedule(uuid, text, int, date, text, int, int), public.med_preview_schedule_change(uuid, text, int, date),
  public.med_change_schedule(uuid, text, int, date, text, int, int, boolean), public.med_reschedule_application(uuid, date, text, boolean), public.med_cancel_application(uuid, text),
  public.med_confirm_application(uuid, date, numeric, text, text, text, text, jsonb), public.med_dismiss_report(uuid, text), public.med_link_exam(uuid, uuid), public.med_unlink_exam(uuid, uuid),
  public.med_stock_lots(uuid, uuid, uuid), public.med_stock_options(uuid), public.med_register_delivery(uuid, date, int, text, uuid, uuid), public.med_delete_delivery(uuid), public.med_review_tasks(int), public.med_complete_review(uuid), public.med_dispatch_reminders(uuid),
  public.my_medications(), public.my_report_medication(text, text, numeric, text, text, text, text), public.my_report_application(uuid, text),
  public.med_patient_today(), public.med_patient_confirm(uuid)
  to authenticated;
grant execute on function public.med_dispatch_reminders(uuid) to service_role;
-- as portas antigas de entrega da A3 gravariam na tabela velha (fora da tela): fecham. A tela usa med_register_delivery / med_delete_delivery.
revoke all on function public.med_record_delivery(uuid, date, int, text, uuid, uuid), public.med_remove_entry(text, uuid) from public, anon, authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261204150000', '20261204150000_c2055_e6_medicamentos.sql',
  'Quadro #2055 E6: conciliacao de medicamentos (relato x prescricao versionada, suspensao, nao duplica) e agenda de aplicacoes (data/intervalo, prevista/realizada/atrasada/cancelada/reagendada, '
  'relato "apliquei" do paciente, baixa de estoque com lote ao confirmar na clinica, exame so como aviso, avisos ao paciente e tarefa ao profissional, auditoria). Evolui a A3 (copia idempotente; cartao Ja apliquei vira relato).',
  'C2055-E6')
on conflict (version) do nothing;
