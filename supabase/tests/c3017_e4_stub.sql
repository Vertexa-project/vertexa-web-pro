-- Complemento MÍNIMO da prova SQL do cartão #3017 E4 num Postgres LOCAL descartável. NÃO vai para produção.
-- No banco real private.clinic_is_operational vem da migration 20260903090000 (PLATFORM-02); aqui só o essencial: clínica ativa.
alter table public.clinics add column if not exists status text not null default 'active';
create or replace function private.clinic_is_operational(p_clinic_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.clinics c where c.id = p_clinic_id and coalesce(c.status, 'active') = 'active') $$;
grant execute on function private.clinic_is_operational(uuid) to authenticated;
