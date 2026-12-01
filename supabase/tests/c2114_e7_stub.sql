-- Stub MÍNIMO para a prova SQL da Entrega 7 (Quadro #2114) num Postgres LOCAL descartável. NÃO vai para produção.
-- patients.start_date existe no banco real (create_patient/update_patient_registration); o stub base só tem id/profile_id/clinic_id.
alter table public.patients add column start_date date;
