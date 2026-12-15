-- Complemento MÍNIMO da prova SQL do cartão #3118 (registro do treino) num Postgres LOCAL descartável. NÃO vai para produção.
-- Vem DEPOIS de c2055_e1_stub/c2055_e2_stub, das migrations da biblioteca, de 20260702240000 (logs de execução), E1-E3 do 2055 e do helper session_log_patient.
-- Aqui: colunas do plano que o histórico lê e as policies reais de produção de workout_session_logs/workout_set_logs (20260712091000).
alter table public.workout_exercises add column if not exists reps int, add column if not exists load_kg numeric, add column if not exists order_index int;
drop policy if exists sprint_workout_session_read on public.workout_session_logs;
drop policy if exists sprint_workout_session_write on public.workout_session_logs;
drop policy if exists sprint_workout_set_read on public.workout_set_logs;
drop policy if exists sprint_workout_set_write on public.workout_set_logs;
create policy wsl_select on public.workout_session_logs for select to authenticated using ( private.can_access_patient(patient_id) );
create policy wsl_insert_self on public.workout_session_logs for insert to authenticated with check ( private.is_self_patient(patient_id) );
revoke update on public.workout_session_logs from authenticated, anon;
create policy wset_select on public.workout_set_logs for select to authenticated using ( private.can_access_patient(private.session_log_patient(session_log_id)) );
create policy wset_insert_self on public.workout_set_logs for insert to authenticated with check ( private.is_self_patient(private.session_log_patient(session_log_id)) );
revoke update on public.workout_set_logs from authenticated, anon;
-- Produção (Supabase) dá grant padrão às tabelas de public; o local não. RLS é quem decide.
grant select, insert on public.workout_session_logs, public.workout_set_logs to authenticated;
grant select on public.workouts, public.workout_exercises, public.workout_plans to authenticated;
