-- Quadro #3428 · E7 (D314): cada consulta fechada gravava um novo "Consulta de retorno" e o anterior ficava aberto para sempre.
-- Agora o retorno do novo fechamento substitui o retorno ainda planejado de fechamentos anteriores do MESMO profissional.
-- Retorno de outro profissional, marcos do cronograma e datas do plano não mudam. Nada é apagado: a situação vira "cancelado"
-- e o lembrete ligado acompanha (gatilho care_milestones_sync_reminder). Vale para fechamentos novos; o passado não é alterado.
-- Reversão: drop trigger care_milestones_replace_return on public.care_milestones; drop function private.tg_replace_return();
create or replace function private.tg_replace_return() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.care_milestones m set status = 'cancelled', updated_at = now()
    from public.clinical_encounters o, public.clinical_encounters n
   where n.id = new.encounter_id and o.id = m.encounter_id and o.professional_id is not distinct from n.professional_id
     and m.patient_id = new.patient_id and m.id <> new.id and m.kind = 'consult' and m.status = 'planned';
  return null;
end $$;
revoke all on function private.tg_replace_return() from public, anon, authenticated;
drop trigger if exists care_milestones_replace_return on public.care_milestones;
create trigger care_milestones_replace_return after insert on public.care_milestones
  for each row when (new.encounter_id is not null and new.kind = 'consult') execute function private.tg_replace_return();

insert into public.schema_migration_log (version, filename, description, session)
values ('20261224195000', '20261224195000_c3428_e7_retorno_unico.sql', 'Quadro #3428 E7: o retorno de um novo fechamento substitui o anterior do mesmo profissional.', 'C3428-E7')
on conflict (version) do nothing;
