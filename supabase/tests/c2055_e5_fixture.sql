-- Fixture da prova da Entrega 5 (depois de local_stub.sql e c2055_e5_stub.sql): Gestor, nutricionista, Bia como médica, papéis administrativos e vínculos.
-- equipe da clínica A: Gestor (g), nutricionista (n), Bia vira médica; Financeiro e Recepção ganham o papel
insert into public.profiles (id, auth_user_id, full_name) values
  ('00000000-0000-0000-0000-0000000000a6', gen_random_uuid(), 'Gestor QA'),
  ('00000000-0000-0000-0000-0000000000a7', gen_random_uuid(), 'Nutri QA'),
  ('00000000-0000-0000-0000-0000000000b8', gen_random_uuid(), 'Paciente B');
insert into public.professionals (id, profile_id, clinic_id, type, clinic_role) values
  ('00000000-0000-0000-0000-0000000000f6', '00000000-0000-0000-0000-0000000000a6', '0772a4aa-bf03-482b-8512-ea6557f06a04', 'other', 'member'),
  ('00000000-0000-0000-0000-0000000000f7', '00000000-0000-0000-0000-0000000000a7', '0772a4aa-bf03-482b-8512-ea6557f06a04', 'other', 'member');
insert into public.professional_disciplines values ('00000000-0000-0000-0000-0000000000f7', 'nutricionista'), ('8bed7723-e1b3-4188-b3a4-575911fea3fa', 'medico'), ('90df80ab-7162-4151-82a4-fbf5b033b396', 'medico');
insert into public.clinic_staff_roles (clinic_id, professional_id, role) values
  ('0772a4aa-bf03-482b-8512-ea6557f06a04', '97140e40-e98c-4a3d-98aa-0972b79d093e', 'financeiro'),
  ('0772a4aa-bf03-482b-8512-ea6557f06a04', '15cfe4b9-033a-4e55-a263-8a4795ec843a', 'recepcao'),
  ('0772a4aa-bf03-482b-8512-ea6557f06a04', '00000000-0000-0000-0000-0000000000f6', 'gestor');
insert into public.patients (id, profile_id, clinic_id) values ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000b8', '7d5ed85e-7b61-4f27-ac06-62caf577af9b');
-- vínculos com a Mariana: nutricionista, médica (Bia) e também Recepção, Financeiro e Gestor (o papel administrativo tem que vencer o vínculo)
insert into public.professional_patient_links (professional_id, patient_id) values
  ('00000000-0000-0000-0000-0000000000f7', 'cc2a636b-aec9-4132-afe7-475d293d67de'),
  ('8bed7723-e1b3-4188-b3a4-575911fea3fa', 'cc2a636b-aec9-4132-afe7-475d293d67de'),
  ('15cfe4b9-033a-4e55-a263-8a4795ec843a', 'cc2a636b-aec9-4132-afe7-475d293d67de'),
  ('97140e40-e98c-4a3d-98aa-0972b79d093e', 'cc2a636b-aec9-4132-afe7-475d293d67de'),
  ('00000000-0000-0000-0000-0000000000f6', 'cc2a636b-aec9-4132-afe7-475d293d67de');
