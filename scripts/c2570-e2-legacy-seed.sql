-- Dados "antigos" (como na produção antes da E2): aplicados ANTES da migração do cartão 2570 E2, para provar que nada se perde na migração do status.
-- Só roda no Postgres local descartável da prova (scripts/c2570-e2-sql-proof.sh). Nunca em produção.
do $$
declare p uuid; c uuid; pr uuid; pt uuid; ppt uuid;
begin
  insert into public.profiles (auth_user_id, full_name) values (gen_random_uuid(), 'Dona Legado') returning id into p;
  insert into public.profiles (auth_user_id, full_name) values (gen_random_uuid(), 'Paciente Legado') returning id into ppt;
  insert into public.clinics (name, owner_profile_id) values ('Clínica Legada', p) returning id into c;
  insert into public.professionals (profile_id, clinic_id, clinic_role) values (p, c, 'admin') returning id into pr;
  insert into public.patients (profile_id, clinic_id) values (ppt, c) returning id into pt;
  insert into public.appointments (id, clinic_id, patient_id, professional_id, title, starts_at, ends_at, type, status) values
    ('00000000-0000-0000-0000-00000000a001', c, pt, pr, 'Legado confirmado', now() + interval '10 days', now() + interval '10 days 1 hour', 'consulta', 'confirmado'),
    ('00000000-0000-0000-0000-00000000a002', c, pt, pr, 'Legado pendente', now() + interval '11 days', now() + interval '11 days 1 hour', 'retorno', 'pendente'),
    ('00000000-0000-0000-0000-00000000a003', c, pt, pr, 'Legado desmarcado equipe', now() + interval '12 days', now() + interval '12 days 1 hour', 'consulta', 'desmarcado'),
    ('00000000-0000-0000-0000-00000000a004', c, pt, pr, 'Legado desmarcado paciente', now() + interval '13 days', now() + interval '13 days 1 hour', 'consulta', 'desmarcado');
  update public.appointments set canceled_by = 'paciente' where id = '00000000-0000-0000-0000-00000000a004';
  update public.appointments set canceled_by = null where id = '00000000-0000-0000-0000-00000000a003';  -- como as linhas antigas, de antes da E7
end $$;
