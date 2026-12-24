-- =====================================================================================
-- Quadro #3428 · Entrega 11 · C24: a página pública mostra a marca da clínica, os profissionais e o link de avaliação.
-- O que muda: pb_get devolve também logo_path, color, review_url e professionals (nome, tipo e registro de quem atende online).
-- Só vale para clínica com a página pública LIGADA (private.pb_clinic); nada é ligado nem enviado. Não sai e-mail, telefone nem id.
-- Depende de 20261210180000 (pb_get) e 20261224130000 (ag_msg_settings.review_url).
-- Reversão: recriar public.pb_get de 20261210180000_c2570_d196_ajustes.sql e drop function private.pb_brand(uuid).
-- =====================================================================================
create or replace function private.pb_brand(p_clinic uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'clinic', jsonb_build_object('name', cl.name, 'logo_path', cl.logo_path, 'color', cl.brand_color),
    'review_url', (select s.review_url from public.ag_msg_settings s where s.clinic_id = cl.id),
    'professionals', coalesce((
      select jsonb_agg(jsonb_build_object('name', pf.full_name, 'type', pr.type::text, 'registry', nullif(btrim(pr.registry_number), '')) order by pf.full_name)
        from public.professionals pr join public.profiles pf on pf.id = pr.profile_id
       where private.ag_pro_clinic(pr.id) = cl.id and private.ag_is_clinical(pr.id) and nullif(btrim(pf.full_name), '') is not null
         and exists (select 1 from public.ag_service_professionals sp
                       join public.ag_services a on a.service_id = sp.service_id and a.online_enabled
                       join public.fin_services s on s.id = sp.service_id and s.clinic_id = cl.id and s.is_active
                      where sp.professional_id = pr.id)
         and exists (select 1 from public.ag_availability b where b.professional_id = pr.id and b.clinic_id = cl.id and b.is_active)), '[]'::jsonb))
    from public.clinics cl where cl.id = p_clinic
$$;
revoke all on function private.pb_brand(uuid) from public, anon, authenticated;

-- troca só o trecho da clínica na função que já está no ar; falha se o trecho não existir
do $$
declare d text := pg_catalog.pg_get_functiondef('public.pb_get(text)'::regprocedure);
  a constant text := $q$return jsonb_build_object('available', true,$q$;
  c constant text := $q$'clinic', (select jsonb_build_object('name', cl.name) from public.clinics cl where cl.id = v_clinic),$q$;
begin
  if position('private.pb_brand' in d) > 0 then return; end if;
  if position(a in d) = 0 or position(c in d) = 0 then raise exception 'trecho da clínica não encontrado em pb_get'; end if;
  execute replace(replace(d, c, ''), a, $q$return private.pb_brand(v_clinic) || jsonb_build_object('available', true,$q$);
end $$;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261224250000', '20261224250000_c3428_e11_pagina_publica_marca.sql', 'Quadro #3428 E11 C24: marca, profissionais e link de avaliação na página pública de agendamento.', 'C3428-E11')
on conflict (version) do nothing;
