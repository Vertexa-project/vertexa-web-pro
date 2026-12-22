\set QUIET on
-- guia do paciente de verdade (stub do #3183): a função nova não devolve hipótese nenhuma
update public.clinical_encounters set status = 'cancelado' where false;
insert into public.clinical_encounters (clinic_id, patient_id, status, finalized_at, template_snapshot, final_fields)
select clinic_id, id, 'finalizado', now(), '{"sections":[]}',
  '{"avaliacao.hipoteses_diagnosticas":{"value":"HIPOTESE-SECRETA"},"avaliacao.impressao_clinica":{"value":"IMPRESSAO-SECRETA"},"conduta.orientacoes":{"value":"CONDUTA-OK"}}'
  from public.patients where id = '00000000-0000-0000-0000-0000000000f1' or profile_id = '00000000-0000-0000-0000-0000000000e1' limit 1;
select set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'), 'role', 'authenticated')::text, false);
select case when r like '%CONDUTA-OK%' and r not like '%SECRETA%' then 'GUIA OK' else 'GUIA FALHA ' || r end
  from (select public.guide_patient_facts(patient_id)::text as r from public.clinical_encounters where final_fields::text like '%CONDUTA-OK%' limit 1) x;
