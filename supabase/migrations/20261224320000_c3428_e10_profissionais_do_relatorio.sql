-- Quadro #3428 · Entrega 10 (D324): lista de profissionais do filtro dos Relatórios. A tela lia a tabela de cadastros,
-- em que Recepção e Financeiro só enxergam a própria linha, e o filtro ficava só com a própria pessoa.
-- Traz quem atende hoje e quem já saiu mas tem consulta no histórico. Mesma permissão do relatório; só leitura.
-- Reversão: drop function public.ag_report_professionals(uuid).

create or replace function public.ag_report_professionals(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.ag_report_can_view(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'active', x.active) order by x.active desc, x.name)
      from (select pr.id, coalesce(pf.full_name, 'Profissional') as name, private.ag_is_clinical(pr.id) as active
              from public.professionals pr left join public.profiles pf on pf.id = pr.profile_id
             where pr.clinic_id = p_clinic) x
     where x.active or exists (select 1 from public.appointments a where a.professional_id = x.id and a.clinic_id = p_clinic and a.type in ('consulta', 'retorno'))), '[]'::jsonb);
end $$;

revoke all on function public.ag_report_professionals(uuid) from public, anon;
grant execute on function public.ag_report_professionals(uuid) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261224320000', '20261224320000_c3428_e10_profissionais_do_relatorio.sql', 'Quadro #3428 E10: profissionais do filtro dos relatorios da agenda para todos os perfis que veem o relatorio; so leitura.', 'C3428-E10')
on conflict (version) do nothing;
