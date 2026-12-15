-- =====================================================================================
-- Quadro #3118 (entrega 1 do #3017) + #3119 — Registro do treino feito pelo paciente.
--
-- O QUE FAZ
--   1) public.workout_session_progress: o PONTO do treino em andamento no servidor (1 por paciente), para o paciente
--      retomar em outro aparelho (#3119). Sem policy: só as RPCs workout_progress_get / _save / _clear (security definer).
--      Vale 12 h (igual ao localStorage do app); estado até 64 KB.
--   2) public.workout_exercise_notes: nota do paciente por exercício da sessão (1..1000 caracteres). Leitura igual à de
--      workout_set_logs (can_access_patient via session_log_patient); sem gravação direta (só record_workout_session).
--   3) public.record_workout_session(...): grava, numa transação, 1 workout_session_logs + N workout_set_logs (só as séries
--      FEITAS: carga e repetições feitas) + notas, limpa o ponto do paciente e devolve o id da sessão. IDEMPOTENTE por
--      p_client_id (workout_session_logs.client_id, único): repetir a chamada devolve a mesma sessão, sem duplicar.
--      Contrato com o mapa muscular (c2055 E3) e a semana (E2) intocado: 1 linha de workout_set_logs por série feita, nome do
--      exercício como snapshot (a biblioteca é ligada pelo trigger workout_set_logs_library_ref), sessão com completed_at.
--   4) public.patient_workout_history(p_patient, p_days): para a equipe CLÍNICA (mesma regra do mapa muscular), as sessões dos
--      últimos N dias com, por exercício, o PRESCRITO (workout_exercises de hoje, se ainda existir) e o FEITO, mais a nota.
--      Um único SELECT com CTEs, sem N+1, por índice (workout_session_logs_patient_performed_idx, workout_set_logs_session_idx,
--      workout_exercise_notes_session_idx).
--
-- ADITIVA: só tabelas/colunas/funções novas; não altera linhas existentes. Nada de UPDATE/DELETE nas tabelas de log.
-- Erros: 42501 (não é paciente / clínica suspensa / treino de outro paciente), 22023 (dado inválido, com hint).
--
-- Reversão:
--   drop function if exists public.patient_workout_history(uuid, int);
--   drop function if exists public.record_workout_session(uuid, text, date, timestamptz, timestamptz, jsonb, jsonb, uuid);
--   drop function if exists public.workout_progress_clear(); drop function if exists public.workout_progress_save(uuid, jsonb);
--   drop function if exists public.workout_progress_get();
--   drop table if exists public.workout_exercise_notes; drop table if exists public.workout_session_progress;
--   drop index if exists public.workout_session_logs_client_id_key; alter table public.workout_session_logs drop column if exists client_id;
-- =====================================================================================

-- ───────────────────────── 1) Ponto do treino em andamento (servidor)
create table if not exists public.workout_session_progress (
  patient_id uuid primary key references public.patients(id) on delete cascade,
  workout_id uuid references public.workouts(id) on delete set null,
  state jsonb not null,
  updated_at timestamptz not null default now(),
  constraint workout_session_progress_state_object check (jsonb_typeof(state) = 'object')
);
alter table public.workout_session_progress enable row level security;
revoke all on public.workout_session_progress from anon, authenticated, public;

-- ───────────────────────── 2) Chave de idempotência da sessão e nota por exercício
alter table public.workout_session_logs add column if not exists client_id uuid;
create unique index if not exists workout_session_logs_client_id_key on public.workout_session_logs (client_id);

create table if not exists public.workout_exercise_notes (
  id uuid primary key default gen_random_uuid(),
  session_log_id uuid not null references public.workout_session_logs(id) on delete cascade,
  workout_exercise_id uuid references public.workout_exercises(id) on delete set null,
  exercise_name text not null check (char_length(exercise_name) between 1 and 120),
  note text not null check (char_length(note) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists workout_exercise_notes_session_idx on public.workout_exercise_notes (session_log_id);
alter table public.workout_exercise_notes enable row level security;
revoke all on public.workout_exercise_notes from anon, authenticated, public;
grant select on public.workout_exercise_notes to authenticated;
drop policy if exists wnote_select on public.workout_exercise_notes;
create policy wnote_select on public.workout_exercise_notes for select to authenticated
  using ( private.can_access_patient(private.session_log_patient(session_log_id)) );

-- ───────────────────────── Paciente logado e clínica operacional (mesma regra do INSERT atual de workout_session_logs)
create or replace function private.workout_self_patient() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_pat uuid := private.current_patient_id();
begin
  if v_pat is null then raise exception 'only patients use this' using errcode = '42501', hint = 'NOT_PATIENT'; end if;
  if not private.clinic_is_operational(private.patient_clinic(v_pat)) then
    raise exception 'clinic is not operational' using errcode = '42501', hint = 'CLINIC_NOT_OPERATIONAL'; end if;
  return v_pat;
end $$;

-- ───────────────────────── RPCs do ponto do treino
create or replace function public.workout_progress_get() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_pat uuid := private.workout_self_patient(); r public.workout_session_progress;
begin
  select * into r from public.workout_session_progress p where p.patient_id = v_pat and p.updated_at > now() - interval '12 hours';
  if not found then return null; end if;
  return jsonb_build_object('workout_id', r.workout_id, 'state', r.state, 'updated_at', r.updated_at);
end $$;

create or replace function public.workout_progress_save(p_workout uuid, p_state jsonb) returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_pat uuid := private.workout_self_patient(); v_cid text; v_at timestamptz;
begin
  if p_state is null or jsonb_typeof(p_state) <> 'object' then
    raise exception 'state must be a json object' using errcode = '22023', hint = 'STATE_INVALID'; end if;
  if octet_length(p_state::text) > 65536 then
    raise exception 'state is larger than 64 KB' using errcode = '22023', hint = 'STATE_TOO_LARGE'; end if;
  if p_workout is not null and not exists (
       select 1 from public.workouts w join public.workout_plans pl on pl.id = w.workout_plan_id where w.id = p_workout and pl.patient_id = v_pat) then
    raise exception 'workout is not from this patient' using errcode = '42501', hint = 'NOT_YOUR_WORKOUT'; end if;
  -- treino já concluído (clientId já gravado): um envio atrasado não pode ressuscitar o ponto
  v_cid := p_state->>'clientId';
  if v_cid ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and exists (select 1 from public.workout_session_logs l where l.client_id = v_cid::uuid and l.patient_id = v_pat) then
    return null; end if;
  insert into public.workout_session_progress as p (patient_id, workout_id, state, updated_at)
  values (v_pat, p_workout, p_state, now())
  on conflict (patient_id) do update set workout_id = excluded.workout_id, state = excluded.state, updated_at = excluded.updated_at
  returning p.updated_at into v_at;
  return v_at;
end $$;

create or replace function public.workout_progress_clear() returns void language plpgsql security definer set search_path = '' as $$
declare v_pat uuid := private.workout_self_patient();
begin
  delete from public.workout_session_progress where patient_id = v_pat;
end $$;

-- ───────────────────────── Gravar a sessão feita (idempotente por p_client_id)
-- p_sets:  [{"workout_exercise_id": uuid|null, "exercise_name": text, "set_index": 1..30, "weight_kg": >=0, "reps_done": 0..200, "rest_seconds": 0..3600|null}]
-- p_notes: [{"workout_exercise_id": uuid|null, "exercise_name": text, "note": 1..1000}]
create or replace function public.record_workout_session(
  p_workout uuid, p_workout_name text, p_performed_on date, p_started_at timestamptz, p_completed_at timestamptz,
  p_sets jsonb, p_notes jsonb, p_client_id uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_pat uuid := private.workout_self_patient();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_id uuid; v_dur int; v_bad int;
begin
  if p_client_id is null then raise exception 'client id is required' using errcode = '22023', hint = 'CLIENT_ID_REQUIRED'; end if;
  -- repetição da mesma chamada: devolve a sessão já gravada (de outro paciente, nunca)
  select l.id into v_id from public.workout_session_logs l where l.client_id = p_client_id and l.patient_id = v_pat;
  if v_id is not null then
    delete from public.workout_session_progress where patient_id = v_pat;
    return v_id; end if;
  if exists (select 1 from public.workout_session_logs l where l.client_id = p_client_id) then
    raise exception 'client id already used' using errcode = '42501', hint = 'CLIENT_ID_TAKEN'; end if;

  if p_workout is null or not exists (
       select 1 from public.workouts w join public.workout_plans pl on pl.id = w.workout_plan_id where w.id = p_workout and pl.patient_id = v_pat) then
    raise exception 'workout is not from this patient' using errcode = '42501', hint = 'NOT_YOUR_WORKOUT'; end if;
  if p_performed_on is null or p_performed_on > v_today + 1 or p_performed_on < v_today - 7 then
    raise exception 'performed_on out of range' using errcode = '22023', hint = 'DATE_INVALID'; end if;
  if p_started_at is not null and p_completed_at is not null and p_completed_at < p_started_at then
    raise exception 'completed_at before started_at' using errcode = '22023', hint = 'TIME_INVALID'; end if;
  if p_completed_at is null or p_completed_at > now() + interval '10 minutes' then
    raise exception 'completed_at is required and cannot be in the future' using errcode = '22023', hint = 'TIME_INVALID'; end if;
  if p_sets is null or jsonb_typeof(p_sets) <> 'array' or jsonb_array_length(p_sets) > 300 then
    raise exception 'sets must be an array of up to 300 items' using errcode = '22023', hint = 'SETS_INVALID'; end if;
  if p_notes is null then p_notes := '[]'::jsonb; end if;
  if jsonb_typeof(p_notes) <> 'array' or jsonb_array_length(p_notes) > 50 then
    raise exception 'notes must be an array of up to 50 items' using errcode = '22023', hint = 'NOTES_INVALID'; end if;

  select count(*) into v_bad from jsonb_to_recordset(p_sets) as s(exercise_name text, set_index int, weight_kg numeric, reps_done int, rest_seconds int)
   where s.exercise_name is null or char_length(btrim(s.exercise_name)) not between 1 and 120
      or s.set_index is null or s.set_index not between 1 and 30
      or s.weight_kg is null or s.weight_kg < 0 or s.weight_kg > 9999.99
      or s.reps_done is null or s.reps_done not between 0 and 200
      or (s.rest_seconds is not null and s.rest_seconds not between 0 and 3600);
  if v_bad > 0 then raise exception 'invalid set (name, set_index 1..30, weight_kg >= 0, reps_done 0..200)' using errcode = '22023', hint = 'SETS_INVALID'; end if;
  select count(*) into v_bad from jsonb_to_recordset(p_notes) as n(exercise_name text, note text)
   where n.exercise_name is null or char_length(btrim(n.exercise_name)) not between 1 and 120
      or n.note is null or char_length(btrim(n.note)) not between 1 and 1000;
  if v_bad > 0 then raise exception 'invalid note (1..1000 characters)' using errcode = '22023', hint = 'NOTES_INVALID'; end if;

  v_dur := case when p_started_at is not null then greatest(1, round(extract(epoch from (p_completed_at - p_started_at)) / 60)::int) end;
  insert into public.workout_session_logs (patient_id, workout_id, workout_name, performed_on, started_at, completed_at, total_duration_min, source, client_id)
  values (v_pat, p_workout, nullif(left(btrim(coalesce(p_workout_name, '')), 120), ''), p_performed_on, p_started_at, p_completed_at, v_dur, 'app', p_client_id)
  on conflict (client_id) do nothing returning id into v_id;
  if v_id is null then      -- outra chamada igual gravou entre a checagem e agora
    select l.id into v_id from public.workout_session_logs l where l.client_id = p_client_id and l.patient_id = v_pat;
    if v_id is null then raise exception 'client id already used' using errcode = '42501', hint = 'CLIENT_ID_TAKEN'; end if;
    delete from public.workout_session_progress where patient_id = v_pat;
    return v_id;
  end if;

  -- exercício que não é do treino (ou sumiu do plano) fica sem vínculo; o nome da série é o snapshot
  insert into public.workout_set_logs (session_log_id, workout_exercise_id, exercise_name, set_index, weight_kg, reps_done, rest_seconds)
  select v_id, we.id, btrim(s.exercise_name), s.set_index, round(s.weight_kg, 2), s.reps_done, s.rest_seconds
    from jsonb_to_recordset(p_sets) as s(workout_exercise_id uuid, exercise_name text, set_index int, weight_kg numeric, reps_done int, rest_seconds int)
    left join public.workout_exercises we on we.id = s.workout_exercise_id and we.workout_id = p_workout;
  insert into public.workout_exercise_notes (session_log_id, workout_exercise_id, exercise_name, note)
  select v_id, we.id, btrim(n.exercise_name), btrim(n.note)
    from jsonb_to_recordset(p_notes) as n(workout_exercise_id uuid, exercise_name text, note text)
    left join public.workout_exercises we on we.id = n.workout_exercise_id and we.workout_id = p_workout;

  delete from public.workout_session_progress where patient_id = v_pat;
  return v_id;
end $$;

-- ───────────────────────── Histórico para a equipe: prescrito × feito, com a nota do paciente
create or replace function public.patient_workout_history(p_patient uuid, p_days int default 30) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_days int := least(greatest(coalesce(p_days, 30), 1), 365);
  v_from date := (now() at time zone 'America/Sao_Paulo')::date - least(greatest(coalesce(p_days, 30), 1), 365);
begin
  if p_patient is null or not private.can_access_patient(p_patient) or not private.library_clinical_staff(private.patient_clinic(p_patient)) then
    raise exception 'not allowed to read this patient' using errcode = '42501', hint = 'NOT_ALLOWED'; end if;
  return (
    with ses as (
      select l.id, l.workout_id, l.workout_name, l.performed_on, l.started_at, l.completed_at, l.total_duration_min
        from public.workout_session_logs l
       where l.patient_id = p_patient and l.performed_on >= v_from and l.completed_at is not null
       order by l.performed_on desc, l.completed_at desc limit 100),
    done as (
      select s.session_log_id, coalesce(s.workout_exercise_id::text, 'n:' || s.exercise_name) as k, s.workout_exercise_id, max(s.exercise_name) as exercise_name,
             jsonb_agg(jsonb_build_object('set_index', s.set_index, 'weight_kg', s.weight_kg, 'reps_done', s.reps_done) order by s.set_index, s.created_at) as sets,
             min(s.created_at) as first_at
        from public.workout_set_logs s where s.session_log_id in (select id from ses)
       group by s.session_log_id, 2, s.workout_exercise_id),
    nts as (
      select n.session_log_id, coalesce(n.workout_exercise_id::text, 'n:' || n.exercise_name) as k, n.workout_exercise_id, max(n.exercise_name) as exercise_name,
             string_agg(n.note, E'\n' order by n.created_at) as note, min(n.created_at) as first_at
        from public.workout_exercise_notes n where n.session_log_id in (select id from ses)
       group by n.session_log_id, 2, n.workout_exercise_id),
    ex as (
      select coalesce(d.session_log_id, t.session_log_id) as session_log_id, coalesce(d.k, t.k) as k,
             coalesce(d.workout_exercise_id, t.workout_exercise_id) as workout_exercise_id, coalesce(d.exercise_name, t.exercise_name) as exercise_name,
             coalesce(d.sets, '[]'::jsonb) as sets, t.note, least(d.first_at, t.first_at) as first_at
        from done d full join nts t on t.session_log_id = d.session_log_id and t.k = d.k),
    ex_p as (
      select e.*, we.id as we_id, we.sets as p_sets, we.reps as p_reps, we.load_kg as p_load, we.order_index as p_order
        from ex e left join public.workout_exercises we on we.id = e.workout_exercise_id)
    select jsonb_build_object('days', v_days, 'sessions', coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'workout_id', s.workout_id, 'workout_name', s.workout_name, 'performed_on', s.performed_on,
      'started_at', s.started_at, 'completed_at', s.completed_at, 'duration_min', s.total_duration_min,
      'exercises', coalesce((select jsonb_agg(jsonb_build_object(
          'workout_exercise_id', x.workout_exercise_id, 'exercise_name', x.exercise_name,
          'prescribed', case when x.we_id is null then null else jsonb_build_object('sets', x.p_sets, 'reps', x.p_reps, 'load_kg', x.p_load) end,
          'done', x.sets, 'note', x.note) order by x.p_order nulls last, x.first_at)
        from ex_p x where x.session_log_id = s.id), '[]'::jsonb)
    ) order by s.performed_on desc, s.completed_at desc), '[]'::jsonb))
    from ses s);
end $$;

-- ───────────────────────── Permissões
revoke all on function private.workout_self_patient() from public, anon, authenticated;
revoke all on function public.workout_progress_get(), public.workout_progress_save(uuid, jsonb), public.workout_progress_clear(),
  public.record_workout_session(uuid, text, date, timestamptz, timestamptz, jsonb, jsonb, uuid), public.patient_workout_history(uuid, int) from public, anon;
grant execute on function public.workout_progress_get(), public.workout_progress_save(uuid, jsonb), public.workout_progress_clear(),
  public.record_workout_session(uuid, text, date, timestamptz, timestamptz, jsonb, jsonb, uuid), public.patient_workout_history(uuid, int) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261215140000', '20261215140000_c3118_treino_registro.sql', 'C3118: registro do treino feito (carga e repetições por série, séries extras, nota por exercício), ponto do treino no servidor e histórico prescrito x feito para a equipe.', 'C3118')
on conflict (version) do nothing;
