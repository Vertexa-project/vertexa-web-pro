-- Semente da prova da E6 (depois da migration A3, ANTES da E6): um paciente com dados da A3 para provar a cópia para o modelo novo.
insert into public.profiles (id, auth_user_id, full_name) values ('00000000-0000-0000-0000-00000000a3c1', gen_random_uuid(), 'Dona A3'), ('00000000-0000-0000-0000-00000000a3c2', gen_random_uuid(), 'Paciente A3');
insert into public.clinics (id, name, owner_profile_id) values ('00000000-0000-0000-0000-00000000a3ca', 'Clínica A3', '00000000-0000-0000-0000-00000000a3c1');
insert into public.patients (id, profile_id, clinic_id) values ('00000000-0000-0000-0000-00000000a3d1', '00000000-0000-0000-0000-00000000a3c2', '00000000-0000-0000-0000-00000000a3ca');
insert into public.patient_med_treatments (id, patient_id, clinic_id, medication, started_on, dose_mg, weekday, applied_where, created_by, status, ended_on)
values ('00000000-0000-0000-0000-00000000a301', '00000000-0000-0000-0000-00000000a3d1', '00000000-0000-0000-0000-00000000a3ca', 'Tirzepatida', current_date - 30, 5, 2, 'home', '00000000-0000-0000-0000-00000000a3c1', 'active', null),
       ('00000000-0000-0000-0000-00000000a302', '00000000-0000-0000-0000-00000000a3d1', '00000000-0000-0000-0000-00000000a3ca', 'Ozempic', current_date - 90, 1, 3, 'home', '00000000-0000-0000-0000-00000000a3c1', 'ended', current_date - 40);
insert into public.patient_med_doses (treatment_id, patient_id, clinic_id, dose_mg, effective_on, note, created_by) values
 ('00000000-0000-0000-0000-00000000a301', '00000000-0000-0000-0000-00000000a3d1', '00000000-0000-0000-0000-00000000a3ca', 2.5, current_date - 30, 'Dose inicial', '00000000-0000-0000-0000-00000000a3c1'),
 ('00000000-0000-0000-0000-00000000a301', '00000000-0000-0000-0000-00000000a3d1', '00000000-0000-0000-0000-00000000a3ca', 5, current_date - 14, 'Subiu', '00000000-0000-0000-0000-00000000a3c1');
insert into public.patient_med_applications (treatment_id, patient_id, clinic_id, applied_on, dose_mg, place, source, applied_by_name, created_by) values
 ('00000000-0000-0000-0000-00000000a301', '00000000-0000-0000-0000-00000000a3d1', '00000000-0000-0000-0000-00000000a3ca', current_date - 28, 2.5, 'home', 'patient', 'Paciente A3', '00000000-0000-0000-0000-00000000a3c2'),
 ('00000000-0000-0000-0000-00000000a301', '00000000-0000-0000-0000-00000000a3d1', '00000000-0000-0000-0000-00000000a3ca', current_date - 14, 5, 'clinic', 'professional', 'Dona A3', '00000000-0000-0000-0000-00000000a3c1');
insert into public.patient_med_deliveries (id, treatment_id, patient_id, clinic_id, delivered_on, quantity, note, created_by) values
 ('00000000-0000-0000-0000-00000000a3e1', '00000000-0000-0000-0000-00000000a301', '00000000-0000-0000-0000-00000000a3d1', '00000000-0000-0000-0000-00000000a3ca', current_date - 20, 2, 'caixa com 2', '00000000-0000-0000-0000-00000000a3c1'),
 ('00000000-0000-0000-0000-00000000a3e2', '00000000-0000-0000-0000-00000000a301', '00000000-0000-0000-0000-00000000a3d1', '00000000-0000-0000-0000-00000000a3ca', current_date - 5, 1, null, '00000000-0000-0000-0000-00000000a3c1'),
 ('00000000-0000-0000-0000-00000000a3e3', '00000000-0000-0000-0000-00000000a302', '00000000-0000-0000-0000-00000000a3d1', '00000000-0000-0000-0000-00000000a3ca', current_date - 80, 3, 'ciclo antigo', '00000000-0000-0000-0000-00000000a3c1');
