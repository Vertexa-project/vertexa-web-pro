-- Stub MÍNIMO da prova SQL da Entrega 5 do cartão 2570 (mensagens automáticas) num Postgres LOCAL descartável. NÃO vai para produção.
-- Só o que a E5 lê e que no banco real vem de outras migrations: clinic_comm_settings (E8 do #2114), a política de leitura do paciente em notifications e a
-- política clínica de communication_log (E8). profiles.email e patients.accepts_email vêm do stub E3 e da própria migração.
alter table public.profiles add column if not exists email text;
create table if not exists public.clinic_comm_settings (
  clinic_id uuid primary key references public.clinics(id) on delete cascade,
  email_enabled boolean not null default false, from_name text, from_address text, reply_to text, reminder_template text,
  updated_by_profile_id uuid, updated_at timestamptz not null default now());
alter table public.notifications enable row level security;
revoke all on public.notifications from authenticated; grant select on public.notifications to authenticated;
drop policy if exists notifications_select on public.notifications;
create policy notifications_select on public.notifications for select to authenticated using (private.is_self_patient(patient_id));
alter table public.communication_log enable row level security;
grant select on public.communication_log to authenticated;
drop policy if exists communication_log_select on public.communication_log;
create policy communication_log_select on public.communication_log for select to authenticated using (private.can_access_patient_internal(patient_id));
