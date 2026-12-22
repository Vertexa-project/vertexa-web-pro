-- Stub MÍNIMO da prova SQL do cartão 3428 num Postgres LOCAL descartável. NÃO vai para produção. Vem depois dos stubs do 3429.
alter table public.patients add column if not exists birth_date date, add column if not exists sex text, add column if not exists goal text;
alter table public.profiles add column if not exists email text, add column if not exists avatar_url text, add column if not exists avatar_path text;
create table if not exists public.progress_photos (id uuid primary key default gen_random_uuid(), patient_id uuid references public.patients(id) on delete cascade,
  photo_url text, captured_in_app boolean default true, taken_at timestamptz default now(), storage_path text, pose text, uploaded_by_profile_id uuid references public.profiles(id) on delete set null);
alter table public.progress_photos enable row level security;
grant select on public.progress_photos to authenticated;
-- execute_account_deletion lê estas tabelas
create table if not exists public.account_deletion_requests (id uuid primary key default gen_random_uuid(), patient_id uuid references public.patients(id) on delete cascade, clinic_id uuid,
  status text default 'open', resolved_at timestamptz, resolved_by uuid, pending_files jsonb default '[]');
create table if not exists public.patient_documents (patient_id uuid, file_path text);
create table if not exists public.media_pieces (patient_id uuid);
create table if not exists public.media_consents (patient_id uuid);
create table if not exists public.weekly_team_notes (patient_id uuid);
create table if not exists auth.users (id uuid primary key, banned_until timestamptz, email text, phone text, raw_user_meta_data jsonb);
create or replace function private.can_access_patient_internal(p_patient uuid) returns boolean language sql stable security definer set search_path = '' as $$ select private.can_access_patient(p_patient) $$;
grant execute on function private.can_access_patient_internal(uuid) to authenticated;
-- a produção já tem um toque por (paciente, refeição, dia)
alter table public.meal_logs add constraint meal_logs_day_key unique (patient_id, meal_id, consumed_on);
-- relatório (export_patient_report, seções identity e photos)
alter table public.patients add column if not exists height_cm numeric, add column if not exists start_date date, add column if not exists start_weight numeric,
  add column if not exists current_weight numeric, add column if not exists target_weight numeric;
create table if not exists public.report_exports (id uuid primary key default gen_random_uuid(), exported_by_profile_id uuid, patient_id uuid, clinic_id uuid, period_from date, period_to date,
  sections text[], record_count int, surface text, batch_id uuid);
-- só a checagem de documentos de patient_deletion_assessment (a migration acrescenta a lixeira de fotos)
create or replace function private.patient_deletion_assessment(p_patient_id uuid) returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return false
    or exists (select 1 from public.progress_photos x where x.patient_id = p_patient_id);
end $$;
