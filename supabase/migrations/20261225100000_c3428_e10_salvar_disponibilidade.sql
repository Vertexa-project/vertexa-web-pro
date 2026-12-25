-- Quadro #3428 · Entrega 10 (D337): "Salvar disponibilidade" falhava para todos com "DELETE requires a WHERE clause".
-- A API do Supabase recusa DELETE sem WHERE, mesmo em tabela temporária dentro de função. Só muda essa linha.
-- Reversão: recriar public.ag_save_bands de 20261204170000.

create or replace function public.ag_save_bands(p_professional uuid, p_bands jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid := private.ag_pro_clinic(p_professional); b jsonb; v_n int := 0; v_wd int; v_s time; v_e time; v_u uuid;
begin
  if not private.ag_can_config(p_professional) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not private.ag_is_clinical(p_professional) then raise exception 'INVALID_PROFESSIONAL' using errcode = '22023'; end if;
  if p_bands is null or jsonb_typeof(p_bands) <> 'array' or jsonb_array_length(p_bands) > 60 then raise exception 'INVALID_BANDS' using errcode = '22023'; end if;
  create temp table if not exists ag_tmp_bands (wd int, s time, e time, u uuid) on commit drop;
  delete from ag_tmp_bands where true;
  for b in select value from jsonb_array_elements(p_bands) loop
    begin
      v_wd := (b ->> 'weekday')::int; v_s := (b ->> 'start_time')::time; v_e := (b ->> 'end_time')::time; v_u := nullif(b ->> 'unit_id', '')::uuid;
    exception when others then raise exception 'INVALID_BANDS' using errcode = '22023'; end;
    if v_wd not between 1 and 7 or v_s is null or v_e is null or v_e <= v_s then raise exception 'INVALID_BANDS' using errcode = '22023'; end if;
    if v_u is not null and not exists (select 1 from public.clinic_units un where un.id = v_u and un.clinic_id = v_clinic and un.is_active) then raise exception 'INVALID_UNIT' using errcode = '22023'; end if;
    insert into ag_tmp_bands values (v_wd, v_s, v_e, v_u);
  end loop;
  if exists (select 1 from ag_tmp_bands x join ag_tmp_bands y on x.wd = y.wd and coalesce(x.u, '00000000-0000-0000-0000-000000000000') = coalesce(y.u, '00000000-0000-0000-0000-000000000000')
                and (x.s, x.e) <> (y.s, y.e) and x.s < y.e and y.s < x.e) then raise exception 'BANDS_OVERLAP' using errcode = '22023'; end if;
  delete from public.ag_availability where professional_id = p_professional;
  insert into public.ag_availability (clinic_id, professional_id, unit_id, weekday, start_time, end_time) select distinct v_clinic, p_professional, u, wd, s, e from ag_tmp_bands;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke all on function public.ag_save_bands(uuid, jsonb) from public, anon;
grant execute on function public.ag_save_bands(uuid, jsonb) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261225100000', '20261225100000_c3428_e10_salvar_disponibilidade.sql', 'Quadro #3428 E10: salvar disponibilidade volta a gravar.', 'C3428-E10')
on conflict (version) do nothing;
