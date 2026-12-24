-- Quadro #3428 · Entrega 10 · C22: unificar serviços repetidos e importar o histórico de consultas por planilha.
-- NÃO APLICADA. Depois de 20261224230000.
-- O que muda:
--   1. O administrador junta dois serviços: as consultas passam para o que fica (o valor de cada uma é preservado), o outro
--      é desativado e tudo fica guardado para desfazer. Lançamentos do Financeiro não mudam. Nada é unificado ao aplicar.
--   2. O administrador importa consultas passadas de uma planilha, com prévia (novo, repetido, problema) e desfazer por lote.
--      Consulta importada (origin 'importacao') não gera mensagem, lembrete nem cobrança; paciente criado pela planilha e
--      ainda sem app fica fora das campanhas e da régua, e os passos contados da consulta ignoram consulta importada.
-- Reversão: desfazer antes as unificações e os lotes (ag_service_merge_undo, ag_history_import_undo);
--   drop function public.ag_service_tools(uuid), public.ag_service_merge(uuid,uuid,uuid,boolean), public.ag_service_merge_undo(uuid,uuid),
--     public.ag_history_list(uuid), public.ag_history_import(uuid,jsonb,uuid,text,boolean), public.ag_history_import_undo(uuid,uuid), private.ag_norm(text);
--   recriar private.doctoralia_automation_blocked de 20261219120000 e private.followup_plan de 20261224210000;
--   drop table public.ag_history_import_items, public.ag_history_imports, public.ag_service_merge_items, public.ag_service_merges;
--   delete from public.schema_migration_log where version = '20261224231000';

create table if not exists public.ag_service_merges (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  from_id uuid not null references public.fin_services(id) on delete cascade,
  to_id uuid not null references public.fin_services(id) on delete cascade,
  appointments int not null default 0,
  from_was_active boolean not null,
  actor_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
create index if not exists ag_service_merges_clinic_idx on public.ag_service_merges (clinic_id, created_at desc);
create table if not exists public.ag_service_merge_items (
  merge_id uuid not null references public.ag_service_merges(id) on delete cascade,
  kind text not null check (kind in ('appointment', 'request')),
  target_id uuid not null,
  price_before int,
  price_set int,
  primary key (merge_id, kind, target_id)
);
create table if not exists public.ag_history_imports (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  filename text not null,
  appointments int not null default 0,
  patients int not null default 0,
  actor_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
create index if not exists ag_history_imports_clinic_idx on public.ag_history_imports (clinic_id, created_at desc);
create table if not exists public.ag_history_import_items (
  import_id uuid not null references public.ag_history_imports(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  kind text not null check (kind in ('patient', 'appointment')),
  target_id uuid not null,
  situation text,
  primary key (import_id, kind, target_id)
);
create index if not exists ag_history_import_items_target_idx on public.ag_history_import_items (kind, target_id);
alter table public.ag_service_merges enable row level security;
alter table public.ag_service_merge_items enable row level security;
alter table public.ag_history_imports enable row level security;
alter table public.ag_history_import_items enable row level security;
revoke all on public.ag_service_merges, public.ag_service_merge_items, public.ag_history_imports, public.ag_history_import_items from public, anon, authenticated;
create index if not exists appointments_clinic_patient_starts_idx on public.appointments (clinic_id, patient_id, starts_at) where patient_id is not null;
create index if not exists appointments_clinic_service_idx on public.appointments (clinic_id, service_id) where service_id is not null;

-- ───────────────────────── Unificar serviços
create or replace function public.ag_service_tools(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_clinic_admin(p_clinic) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return jsonb_build_object(
    'services', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'active', s.is_active, 'appointments', coalesce(n.n, 0)) order by s.name, s.id)
        from public.fin_services s
        left join (select a.service_id, count(*) as n from public.appointments a where a.clinic_id = p_clinic and a.service_id is not null group by 1) n on n.service_id = s.id
       where s.clinic_id = p_clinic), '[]'::jsonb),
    'merges', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'from_name', f.name, 'to_name', t.name, 'appointments', m.appointments, 'created_at', m.created_at, 'undone_at', m.undone_at) order by m.created_at desc)
        from public.ag_service_merges m join public.fin_services f on f.id = m.from_id join public.fin_services t on t.id = m.to_id
       where m.clinic_id = p_clinic), '[]'::jsonb));
end $$;

-- p_apply = false só conta (prévia)
create or replace function public.ag_service_merge(p_clinic uuid, p_from uuid, p_to uuid, p_apply boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f public.fin_services; t public.fin_services; v_id uuid; v_n int; v_future int; v_req int;
begin
  if not private.is_clinic_admin(p_clinic) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vertexa:ag-merge:' || p_clinic::text, 0));
  select * into f from public.fin_services s where s.id = p_from and s.clinic_id = p_clinic;
  select * into t from public.fin_services s where s.id = p_to and s.clinic_id = p_clinic;
  if f.id is null or t.id is null then raise exception 'SERVICE_NOT_FOUND' using errcode = '22023'; end if;
  if f.id = t.id then raise exception 'SAME_SERVICE' using errcode = '22023'; end if;
  if not t.is_active then raise exception 'TARGET_INACTIVE' using errcode = '22023'; end if;
  select count(*), count(*) filter (where a.starts_at >= now()) into v_n, v_future from public.appointments a where a.clinic_id = p_clinic and a.service_id = p_from;
  select count(*) into v_req from public.ag_requests q where q.clinic_id = p_clinic and q.service_id = p_from;
  if not coalesce(p_apply, false) then
    return jsonb_build_object('appointments', v_n, 'upcoming', v_future, 'requests', v_req, 'from_name', f.name, 'to_name', t.name,
      'changes_return', (f.name ilike '%retorno%') <> (t.name ilike '%retorno%'));
  end if;
  insert into public.ag_service_merges (clinic_id, from_id, to_id, appointments, from_was_active, actor_profile_id)
  values (p_clinic, p_from, p_to, v_n, f.is_active, private.current_profile_id()) returning id into v_id;
  -- consulta sem valor próprio fica com o valor do serviço antigo: a receita de antes não muda
  insert into public.ag_service_merge_items (merge_id, kind, target_id, price_before, price_set)
  select v_id, 'appointment', a.id, a.price_cents, coalesce(a.price_cents, up.price_cents, f.default_price_cents)
    from public.appointments a left join public.fin_service_unit_prices up on up.service_id = p_from and up.unit_id = a.unit_id
   where a.clinic_id = p_clinic and a.service_id = p_from;
  insert into public.ag_service_merge_items (merge_id, kind, target_id)
  select v_id, 'request', q.id from public.ag_requests q where q.clinic_id = p_clinic and q.service_id = p_from;
  update public.appointments a set service_id = p_to, price_cents = i.price_set
    from public.ag_service_merge_items i where i.merge_id = v_id and i.kind = 'appointment' and i.target_id = a.id and a.clinic_id = p_clinic;
  update public.ag_requests q set service_id = p_to where q.clinic_id = p_clinic and q.service_id = p_from;
  update public.fin_services set is_active = false, updated_at = now() where id = p_from;
  return jsonb_build_object('merge_id', v_id, 'appointments', v_n, 'upcoming', v_future, 'requests', v_req);
end $$;

create or replace function public.ag_service_merge_undo(p_clinic uuid, p_merge uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.ag_service_merges; v_n int;
begin
  if not private.is_clinic_admin(p_clinic) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vertexa:ag-merge:' || p_clinic::text, 0));
  select * into m from public.ag_service_merges x where x.id = p_merge and x.clinic_id = p_clinic for update;
  if m.id is null then raise exception 'MERGE_NOT_FOUND' using errcode = 'P0002'; end if;
  if m.undone_at is not null then raise exception 'ALREADY_UNDONE' using errcode = '55000'; end if;
  -- o que alguém mudou depois (outro serviço) fica como está
  update public.appointments a set service_id = m.from_id,
         price_cents = case when a.price_cents is not distinct from i.price_set then i.price_before else a.price_cents end
    from public.ag_service_merge_items i
   where i.merge_id = m.id and i.kind = 'appointment' and i.target_id = a.id and a.clinic_id = p_clinic and a.service_id = m.to_id;
  get diagnostics v_n = row_count;
  update public.ag_requests q set service_id = m.from_id from public.ag_service_merge_items i
   where i.merge_id = m.id and i.kind = 'request' and i.target_id = q.id and q.clinic_id = p_clinic and q.service_id = m.to_id;
  if m.from_was_active then update public.fin_services set is_active = true, updated_at = now() where id = m.from_id; end if;
  update public.ag_service_merges set undone_at = now() where id = m.id;
  return jsonb_build_object('restored', v_n, 'kept', greatest(m.appointments - v_n, 0));
end $$;

-- ───────────────────────── Importar histórico
create or replace function private.ag_norm(p text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(translate(lower(coalesce(p, '')), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'), '[^a-z0-9]+', ' ', 'g'))
$$;

create or replace function public.ag_history_list(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_clinic_admin(p_clinic) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'filename', i.filename, 'appointments', i.appointments, 'patients', i.patients,
    'created_at', i.created_at, 'undone_at', i.undone_at) order by i.created_at desc) from public.ag_history_imports i where i.clinic_id = p_clinic), '[]'::jsonb);
end $$;

-- p_rows: [{line, date 'AAAA-MM-DD', time 'HH:MM', name, phone, cpf, service, unit, professional, value_cents, payment, situation}]
-- A mesma conta faz a prévia (p_apply = false) e a gravação. Repetido = paciente já tem consulta no dia.
create or replace function public.ag_history_import(p_clinic uuid, p_rows jsonb, p_professional uuid, p_filename text, p_apply boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_res jsonb; v_import uuid; v_new jsonb; v_chunk jsonb; v_out jsonb; x jsonb; v_map jsonb := '{}'::jsonb; v_n int := 0; v_p int := 0; i int;
  v_file text := left(coalesce(nullif(btrim(p_filename), ''), 'planilha'), 180);
begin
  if not private.is_clinic_admin(p_clinic) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'NO_ROWS' using errcode = '22023'; end if;
  if jsonb_array_length(p_rows) > 3000 then raise exception 'TOO_MANY_ROWS' using errcode = '22023'; end if;
  if not exists (select 1 from public.professionals p where p.id = p_professional and p.clinic_id = p_clinic) then raise exception 'PROFESSIONAL_NOT_FOUND' using errcode = '22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vertexa:patient-import:' || p_clinic::text, 0));

  with raw as materialized (
    select (e.v ->> 'line')::int as line, e.ord,
           -- 30/02 não derruba a planilha: a linha vira problema (o dia é conferido antes de converter)
           case when e.v ->> 'date' ~ '^(19|20)\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$' then
             case when right(e.v ->> 'date', 2)::int <= extract(day from (left(e.v ->> 'date', 7) || '-01')::date + interval '1 month - 1 day') then (e.v ->> 'date')::date end end as d,
           case when e.v ->> 'time' ~ '^([01]\d|2[0-3]):[0-5]\d$' then (e.v ->> 'time')::time end as t,
           left(btrim(coalesce(e.v ->> 'name', '')), 200) as name, private.ag_norm(e.v ->> 'name') as nname,
           nullif(regexp_replace(coalesce(e.v ->> 'cpf', ''), '\D', '', 'g'), '') as cpf,
           private.import_phone_key(e.v ->> 'phone') as phone, nullif(btrim(coalesce(e.v ->> 'phone', '')), '') as phone_raw,
           left(btrim(coalesce(e.v ->> 'service', '')), 120) as service, btrim(coalesce(e.v ->> 'unit', '')) as unit, btrim(coalesce(e.v ->> 'professional', '')) as pro,
           case when e.v ->> 'value_cents' ~ '^\d{1,9}$' and (e.v ->> 'value_cents')::bigint <= 100000000 then (e.v ->> 'value_cents')::int end as value_cents,
           nullif(e.v ->> 'payment', '') as payment, coalesce(nullif(e.v ->> 'situation', ''), 'agendada') as situation
      from jsonb_array_elements(p_rows) with ordinality e(v, ord)
  ),
  svc as materialized (select distinct on (private.ag_norm(s.name)) private.ag_norm(s.name) as k, s.id, s.name from public.fin_services s where s.clinic_id = p_clinic order by private.ag_norm(s.name), s.is_active desc, s.id),
  units as materialized (select private.ag_norm(u.name) as k, u.id, u.name from public.clinic_units u where u.clinic_id = p_clinic),
  pros as materialized (select private.ag_norm(pf.full_name) as k, pr.id from public.professionals pr join public.profiles pf on pf.id = pr.profile_id where pr.clinic_id = p_clinic),
  pts as materialized (
    select pt.id, private.ag_norm(pf.full_name) as nname, pt.cpf, pt.phone_key as phone
      from public.patients pt join public.profiles pf on pf.id = pt.profile_id
     where pt.clinic_id = p_clinic and coalesce(pf.status, '') <> 'inactive'),
  -- mesmo nome; CPF ou telefone desempatam homônimos (junções em conjunto, sem uma busca por linha)
  cand as (
    select r.ord, q.id, rank() over (partition by r.ord order by (r.cpf is not null and q.cpf = r.cpf) desc nulls last, (r.phone is not null and q.phone = r.phone) desc nulls last) as rk
      from raw r join pts q on q.nname = r.nname and (r.cpf is null or q.cpf is null or q.cpf = r.cpf)
  ),
  c as (select ord, count(*) as n, (array_agg(id order by id))[1] as id from cand where rk = 1 group by ord),
  cf as (select distinct r.ord from raw r join pts q on q.cpf = r.cpf and q.nname <> r.nname),
  m as (
    select r.*, s.id as service_id, u.id as unit_id, u.name as unit_name, coalesce(p.id, p_professional) as professional_id,
           (r.pro <> '' and p.id is null) as pro_unknown, coalesce(c.n, 0) as cands, c.id as patient_id, cf.ord is not null as cpf_other
      from raw r
      left join svc s on s.k = private.ag_norm(r.service)
      left join lateral (select u.id, u.name from units u where r.unit <> '' and (u.k = private.ag_norm(r.unit) or u.k like '%' || private.ag_norm(r.unit) || '%') order by (u.k = private.ag_norm(r.unit)) desc, u.k limit 1) u on true
      left join lateral (select p.id from pros p where r.pro <> '' and p.k = private.ag_norm(r.pro) limit 1) p on true
      left join c on c.ord = r.ord
      left join cf on cf.ord = r.ord
  ),
  w as (
    select m.*, ((m.d + coalesce(m.t, time '12:00')) at time zone (case when private.ag_norm(m.unit_name) like '%manaus%' then 'America/Manaus' else 'America/Sao_Paulo' end)) as starts_at,
           coalesce(m.patient_id::text, m.nname) as pkey,
           min(m.cpf) over (partition by m.nname) is distinct from max(m.cpf) over (partition by m.nname) as cpf_split,
           m.cpf is not null and min(m.nname) over (partition by m.cpf) is distinct from max(m.nname) over (partition by m.cpf) as cpf_shared
      from m
  ),
  k as (
    select w.*, case
        when w.d is null then 'Data inválida ou vazia'
        when w.nname = '' then 'Sem nome do paciente'
        when w.starts_at >= now() then 'Data no futuro: aqui entra só o histórico'
        when w.situation not in ('realizada', 'faltou', 'cancelada_paciente', 'cancelada_profissional', 'agendada') then 'Situação não reconhecida'
        when w.cands > 1 then 'Há mais de um paciente com este nome: informe CPF ou telefone'
        when w.cands = 0 and w.cpf_split then 'Mesmo nome com CPFs diferentes no arquivo'
        when w.cands = 0 and w.cpf_shared then 'Mesmo CPF com nomes diferentes no arquivo'
        when w.cpf_other then 'CPF já é de um paciente com outro nome'
        when w.cands = 0 and w.cpf is not null and not private.cpf_is_valid(w.cpf) then 'CPF inválido'
      end as problem
      from w
  ),
  o as (
    select k.*,
           row_number() over (partition by (k.problem is null), k.pkey, k.d, k.t order by k.ord) as nth,
           case when k.problem is null and k.patient_id is not null and exists (
             select 1 from public.appointments a
              where a.clinic_id = p_clinic and a.patient_id = k.patient_id and a.type in ('consulta', 'retorno')
                and a.starts_at >= (k.d::timestamp at time zone 'America/Sao_Paulo') and a.starts_at < ((k.d + 1)::timestamp at time zone 'America/Sao_Paulo')
                and (a.situation not in ('cancelada_profissional', 'cancelada_paciente') or k.situation in ('cancelada_profissional', 'cancelada_paciente'))
           ) then true else false end as already
      from k
  )
  select jsonb_agg(jsonb_build_object(
      'line', o.line, 'status', case when o.problem is not null then 'problema' when o.already or o.nth > 1 then 'repetido' else 'novo' end,
      'reason', coalesce(o.problem, case when o.already then 'Este paciente já tem consulta neste dia' when o.nth > 1 then 'Linha repetida no arquivo' end),
      'warnings', to_jsonb(array_remove(array[
         case when o.problem is null and o.service <> '' and o.service_id is null then 'Serviço não cadastrado: entra sem serviço' end,
         case when o.problem is null and o.unit <> '' and o.unit_id is null then 'Local não cadastrado: entra sem local' end,
         case when o.problem is null and o.pro_unknown then 'Profissional não encontrado: usa o escolhido' end], null)),
      'new_patient', o.problem is null and o.patient_id is null,
      'pkey', o.pkey, 'name', o.name, 'cpf', o.cpf, 'phone', o.phone_raw, 'patient_id', o.patient_id, 'starts_at', o.starts_at,
      'service_id', o.service_id, 'service', o.service, 'unit_id', o.unit_id, 'professional_id', o.professional_id, 'value_cents', o.value_cents,
      'payment', case when o.payment in ('pix','cartao','dinheiro','transferencia','convenio','outro') then o.payment end, 'situation', o.situation,
      'timezone', case when private.ag_norm(o.unit_name) like '%manaus%' then 'America/Manaus' else 'America/Sao_Paulo' end) order by o.ord)
    into v_res from o;

  v_out := jsonb_build_object(
    'counts', (select jsonb_build_object('novo', count(*) filter (where e ->> 'status' = 'novo'), 'repetido', count(*) filter (where e ->> 'status' = 'repetido'),
       'problema', count(*) filter (where e ->> 'status' = 'problema'),
       'new_patients', count(distinct e ->> 'pkey') filter (where e ->> 'status' = 'novo' and (e ->> 'new_patient')::boolean)) from jsonb_array_elements(v_res) e),
    'rows', (select jsonb_agg(jsonb_build_object('line', e -> 'line', 'status', e -> 'status', 'reason', e -> 'reason', 'warnings', e -> 'warnings', 'new_patient', e -> 'new_patient')) from jsonb_array_elements(v_res) e));
  if not coalesce(p_apply, false) or (v_out -> 'counts' ->> 'novo')::int = 0 then return v_out; end if;

  insert into public.ag_history_imports (clinic_id, filename, actor_profile_id) values (p_clinic, v_file, private.current_profile_id()) returning id into v_import;

  -- pacientes novos pela mesma porta da importação de pacientes (sem conta de acesso e sem convite), em lotes de 500
  select coalesce(jsonb_agg(q.j || jsonb_build_object('line', q.n) order by q.n), '[]'::jsonb) into v_new from (
    select row_number() over (order by z.pkey) as n, z.j from (
      select distinct on (e ->> 'pkey') e ->> 'pkey' as pkey,
             jsonb_build_object('pkey', e ->> 'pkey', 'name', e ->> 'name', 'cpf', e ->> 'cpf',
               'phone', case when private.import_phone_key(e ->> 'phone') is not null then e ->> 'phone' end, 'force', true) as j
        from jsonb_array_elements(v_res) e where e ->> 'status' = 'novo' and (e ->> 'new_patient')::boolean
       order by e ->> 'pkey', (e ->> 'line')::int) z) q;
  for i in 0 .. (jsonb_array_length(v_new) - 1) / 500 loop
    exit when jsonb_array_length(v_new) = 0;
    select jsonb_agg(e order by (e ->> 'line')::int) into v_chunk from jsonb_array_elements(v_new) e where ((e ->> 'line')::int - 1) / 500 = i;
    for x in select * from jsonb_array_elements(public.import_patients(p_clinic, 'consultas: ' || v_file, v_chunk) -> 'results') loop
      if x ->> 'status' = 'importado' then
        v_map := v_map || jsonb_build_object(v_new -> ((x ->> 'line')::int - 1) ->> 'pkey', x ->> 'patient_id');
        insert into public.ag_history_import_items (import_id, clinic_id, kind, target_id) values (v_import, p_clinic, 'patient', (x ->> 'patient_id')::uuid);
        v_p := v_p + 1;
      end if;
    end loop;
  end loop;

  with ins as (
    insert into public.appointments (clinic_id, patient_id, professional_id, title, starts_at, type, origin, service_id, unit_id, timezone, situation, price_cents, payment_method)
    select p_clinic, coalesce(e ->> 'patient_id', v_map ->> (e ->> 'pkey'))::uuid, (e ->> 'professional_id')::uuid,
           left(coalesce(nullif(e ->> 'service', ''), 'Consulta'), 200), (e ->> 'starts_at')::timestamptz,
           case when coalesce(e ->> 'service', '') ilike '%retorno%' then 'retorno' else 'consulta' end, 'importacao',
           (e ->> 'service_id')::uuid, (e ->> 'unit_id')::uuid, e ->> 'timezone', e ->> 'situation', (e ->> 'value_cents')::int, e ->> 'payment'
      from jsonb_array_elements(v_res) e
     where e ->> 'status' = 'novo' and coalesce(e ->> 'patient_id', v_map ->> (e ->> 'pkey')) is not null
    returning id, situation
  )
  insert into public.ag_history_import_items (import_id, clinic_id, kind, target_id, situation) select v_import, p_clinic, 'appointment', ins.id, ins.situation from ins;
  get diagnostics v_n = row_count;
  -- o cadastro de um paciente novo falhou: desfaz tudo, sem gravar pela metade
  if v_n <> (v_out -> 'counts' ->> 'novo')::int then
    raise exception 'PATIENT_CREATE_FAILED' using errcode = '22023';
  end if;
  update public.ag_history_imports set appointments = v_n, patients = v_p where id = v_import;
  return v_out || jsonb_build_object('import_id', v_import, 'imported', v_n, 'patients_created', v_p);
end $$;

create or replace function public.ag_history_import_undo(p_clinic uuid, p_import uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.ag_history_imports; r record; v_a int := 0; v_p int := 0; v_kept_a int := 0; v_kept_p int := 0;
begin
  if not private.is_clinic_admin(p_clinic) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vertexa:patient-import:' || p_clinic::text, 0));
  select * into m from public.ag_history_imports x where x.id = p_import and x.clinic_id = p_clinic for update;
  if m.id is null then raise exception 'IMPORT_NOT_FOUND' using errcode = 'P0002'; end if;
  if m.undone_at is not null then raise exception 'ALREADY_UNDONE' using errcode = '55000'; end if;
  -- consulta que ganhou lançamento no financeiro ou mudou de situação depois fica
  delete from public.appointments a using public.ag_history_import_items i
   where i.import_id = m.id and i.kind = 'appointment' and i.target_id = a.id and a.clinic_id = p_clinic and a.situation = i.situation
     and not exists (select 1 from public.fin_appointments f where f.agenda_appointment_id = a.id);
  get diagnostics v_a = row_count;
  select count(*) into v_kept_a from public.ag_history_import_items i join public.appointments a on a.id = i.target_id where i.import_id = m.id and i.kind = 'appointment';
  for r in select i.target_id from public.ag_history_import_items i where i.import_id = m.id and i.kind = 'patient' loop
    begin
      perform public.delete_unused_patient_registration(r.target_id);
      v_p := v_p + 1;
      delete from public.ag_history_import_items where import_id = m.id and kind = 'patient' and target_id = r.target_id;
    exception when others then v_kept_p := v_kept_p + 1;   -- já em uso: fica (e continua fora das automações)
    end;
  end loop;
  delete from public.ag_history_import_items where import_id = m.id and kind = 'appointment';
  update public.ag_history_imports set undone_at = now() where id = m.id;
  return jsonb_build_object('appointments', v_a, 'patients', v_p, 'kept_appointments', v_kept_a, 'kept_patients', v_kept_p);
end $$;

-- ───────────────────────── Sem automação para o que veio de planilha
create or replace function private.doctoralia_automation_blocked(p_patient uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.patients pt join public.profiles pr on pr.id = pt.profile_id
     where pt.id = p_patient and pr.auth_user_id is null
       and (exists (select 1 from public.doctoralia_import_items i where i.kind = 'patient' and i.target_id = p_patient and i.created)
         or exists (select 1 from public.ag_history_import_items h where h.kind = 'patient' and h.target_id = p_patient)))
$$;

create or replace function private.followup_plan(p_clinic uuid, p_today date, p_patient uuid default null)
returns table (patient_id uuid, step_key text, audience text, prio int, cycle_on date, data_on date, due_on date)
language sql stable security definer set search_path = '' as $$
  with on_ as (
    select private.brt_date(s.activated_at) as since from public.followup_settings s
     where s.clinic_id = p_clinic and private.clinic_feature_on(p_clinic, 'followup_rules')
  ), cfg as materialized (
    select * from private.followup_step_cfg(p_clinic) where enabled
  ), c as materialized (
    select x.* from on_, private.followup_calc(p_clinic, p_today, p_patient) x
     where not x.closed and x.paused_reason is null and not x.imported_no_login
  ), answered as (
    select f.patient_id, max(private.brt_date(f.answered_at)) as on_day from public.followup_sends f
     where f.clinic_id = p_clinic and f.answered_at is not null group by f.patient_id
  ), workout as (
    select w.patient_id, greatest((select max(l.performed_on) from public.workout_session_logs l where l.patient_id = w.patient_id), private.brt_date(max(w.published_at))) as anchor
      from public.workout_plans w join c on c.patient_id = w.patient_id
     where w.published_at is not null and not coalesce(w.is_draft, false)
     group by w.patient_id
  ), dose as (
    select m.patient_id, max(m.scheduled_on) as anchor from public.med_applications m
     where m.clinic_id = p_clinic and m.status = 'planned' and m.place = 'home' and m.report_status = 'none'
       and m.scheduled_on < p_today and m.scheduled_on >= p_today - 7
     group by m.patient_id
  ), cand as (
    select c.patient_id, k.step_key, k.audience, k.prio,
           case k.anchor when 'visit' then c.last_visit_on when 'exam' then c.exam_ordered_on when 'return' then c.return_on
                         when 'workout' then w.anchor else d.anchor end as cycle_on,
           case k.anchor when 'visit' then c.last_visit_on + k.days
                         when 'exam' then c.exam_ordered_on + k.days
                         when 'return' then case when k.step_key = 'r_7' then c.return_on - k.days else c.return_on + k.days end
                         when 'workout' then w.anchor + k.days else d.anchor + k.days end as due_on
      from c cross join cfg k
      left join workout w on w.patient_id = c.patient_id
      left join dose d on d.patient_id = c.patient_id
     where case k.anchor
             when 'exam' then c.exam_pending > 0
             when 'return' then c.next_appt_at is null
             when 'visit' then k.step_key <> 'r180' or c.next_appt_at is null
             else true end
  )
  select x.patient_id, x.step_key, x.audience, x.prio, x.cycle_on,
         case when x.step_key in ('d7', 'd30', 'd45') or x.step_key like 'r%' and x.step_key <> 'r180' then x.cycle_on end, x.due_on
    from cand x cross join on_
    left join answered a on a.patient_id = x.patient_id
   where x.cycle_on is not null and x.due_on >= greatest(on_.since, p_today - 6)
     -- quem respondeu não recebe mais o acompanhamento daquele ciclo
     and not (x.step_key in ('d7', 'd15', 'd30') and a.on_day is not null and a.on_day >= x.cycle_on)
     and not exists (select 1 from public.followup_sends s where s.patient_id = x.patient_id and s.step_key = x.step_key and s.cycle_on = x.cycle_on)
     -- C3428 E10: consulta importada não gera mensagem: passo contado da consulta não sai se, no dia, só existe consulta importada
     and not (x.step_key in ('d1', 'd15', 'r180')
          and exists (select 1 from public.appointments a where a.clinic_id = p_clinic and a.patient_id = x.patient_id and a.origin = 'importacao' and private.brt_date(a.starts_at) = x.cycle_on)
          and not exists (select 1 from public.appointments a where a.clinic_id = p_clinic and a.patient_id = x.patient_id and a.origin <> 'importacao' and private.brt_date(a.starts_at) = x.cycle_on))
$$;

revoke all on function private.ag_norm(text), private.doctoralia_automation_blocked(uuid), private.followup_plan(uuid, date, uuid) from public, anon, authenticated;
revoke all on function public.ag_service_tools(uuid), public.ag_service_merge(uuid, uuid, uuid, boolean), public.ag_service_merge_undo(uuid, uuid),
  public.ag_history_list(uuid), public.ag_history_import(uuid, jsonb, uuid, text, boolean), public.ag_history_import_undo(uuid, uuid) from public, anon;
grant execute on function public.ag_service_tools(uuid), public.ag_service_merge(uuid, uuid, uuid, boolean), public.ag_service_merge_undo(uuid, uuid),
  public.ag_history_list(uuid), public.ag_history_import(uuid, jsonb, uuid, text, boolean), public.ag_history_import_undo(uuid, uuid) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261224231000', '20261224231000_c3428_e10_unificar_e_importar.sql', 'Quadro #3428 E10 C22: unificar servicos com desfazer e importar historico de consultas sem mensagens.', 'C3428-E10')
on conflict (version) do nothing;
