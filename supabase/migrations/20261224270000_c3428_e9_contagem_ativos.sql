-- Quadro #3428, E9: a régua conta só pacientes ativos, igual à lista de acompanhamento.
do $m$
declare d text := pg_get_functiondef('public.followup_config_get(uuid)'::regprocedure);
  a text := 'from private.followup_consent(p_clinic) c where c.granted)';
  b text := '(select count(*) from public.patients p where p.clinic_id = p_clinic)';
  ativo text := 'left join public.profiles pf on pf.id = p.profile_id where p.clinic_id = p_clinic and coalesce(pf.status, ''active'') <> ''inactive''';
begin
  if position('pf.status' in d) > 0 then return; end if; -- já aplicada
  if position(a in d) = 0 or position(b in d) = 0 then raise exception 'followup_config_get mudou: revisar 20261224270000'; end if;
  d := replace(d, a, 'from private.followup_consent(p_clinic) c join public.patients p on p.id = c.patient_id ' || ativo || ' and c.granted)');
  d := replace(d, b, '(select count(*) from public.patients p ' || ativo || ')');
  execute d;
end $m$;
