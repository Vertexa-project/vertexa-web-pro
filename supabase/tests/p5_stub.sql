-- Stub MÍNIMO para a prova SQL da Entrega 5 (Quadro #2114) num Postgres LOCAL descartável. NÃO vai para produção.
-- patient_registration_events é a tabela real (simplificada); delete_unused_patient_registration é um SUBSTITUTO: o real
-- (WP-PATIENT-DIAG-DELETE-01) depende de auth.*, chat e dezenas de tabelas e já está provado em produção. Aqui ele só reproduz o
-- contrato que o "Desfazer lote" usa: admin da clínica, apaga paciente+profile sem uso, e levanta 55000 com hint quando há movimentação.
create table public.patient_registration_events (id uuid primary key default gen_random_uuid(), patient_id uuid not null, profile_id uuid not null,
  clinic_id uuid not null, actor_profile_id uuid not null, changed_fields text[] not null, email_changed boolean not null default false, created_at timestamptz not null default now());
create function public.delete_unused_patient_registration(p_patient_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; v_profile uuid;
begin
  select clinic_id, profile_id into v_clinic, v_profile from public.patients where id = p_patient_id;
  if v_clinic is null then raise exception 'patient not found' using errcode = 'P0002', hint = 'PATIENT_NOT_FOUND'; end if;
  if not private.is_clinic_admin(v_clinic) then raise exception 'forbidden' using errcode = '42501', hint = 'PATIENT_DELETE_NOT_ADMIN'; end if;
  if exists (select 1 from public.weight_logs where patient_id = p_patient_id) then
    raise exception 'not deletable' using errcode = '55000', hint = 'PATIENT_DELETE_HAS_CLINICAL_DATA'; end if;
  delete from public.professional_patient_links where patient_id = p_patient_id;
  delete from public.patients where id = p_patient_id;
  delete from public.profiles where id = v_profile;
  return jsonb_build_object('deleted', true);
end $$;
