-- =====================================================================================
-- VERTEXA — Quadro #3428, Entrega 4 (C09): blocos de exames salvos.
--
-- O que a Dra. pediu (22/12): pedir um exame só ou vários em bloco, à escolha, com os modelos dela.
-- Pedir um só ou vários já existia; aqui entra GUARDAR o conjunto para marcar tudo com um toque.
--
-- O que muda (aditivo):
--  * exam_request_packs: nome + itens. Item = {kind:'modelo',template_id} | {kind:'lab',name} | {kind:'avulso',name}.
--    Só diz QUAIS exames entram: nunca justificativa, CID nem dado de paciente. Pessoal ou da clínica, mesmas regras dos modelos.
--  * exam_pack_list(), exam_pack_save(...), exam_pack_archive(...). Escrita só por RPC. Arquivar e restaurar; nunca apagar.
--
-- Rollback: drop function public.exam_pack_archive(uuid,boolean), public.exam_pack_save(uuid,text,text,jsonb), public.exam_pack_list();
--   drop table public.exam_request_packs; drop function private.exampack_normalize(jsonb,text);
-- =====================================================================================
create table if not exists public.exam_request_packs (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  scope text not null default 'personal',
  owner_professional_id uuid references public.professionals(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 80),
  archived_at timestamptz,
  created_by uuid references public.professionals(id) on delete set null,
  updated_by uuid references public.professionals(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint exam_request_packs_scope_chk check (
    (scope = 'institutional' and owner_professional_id is null) or (scope = 'personal' and owner_professional_id is not null))
);
create unique index if not exists exam_request_packs_title_uq on public.exam_request_packs
  (clinic_id, scope, coalesce(owner_professional_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(title))) where archived_at is null;

alter table public.exam_request_packs enable row level security;
revoke all on public.exam_request_packs from public, anon, authenticated;
grant select on public.exam_request_packs to authenticated;
grant select, insert, update, delete on public.exam_request_packs to service_role;
drop policy if exists exam_request_packs_select on public.exam_request_packs;
create policy exam_request_packs_select on public.exam_request_packs for select to authenticated
  using (private.tpl_can_read(clinic_id, scope, owner_professional_id));

-- só kind + template_id/name passam; modelo precisa ser visível a quem salva (e, no bloco da clínica, à clínica toda)
create or replace function private.exampack_normalize(p jsonb, p_scope text) returns jsonb language plpgsql stable set search_path = '' as $$
declare e jsonb; v_out jsonb := '[]'::jsonb; v_kind text; v_name text; v_key text; v_seen text[] := '{}'; v_blocks int := 0; v_lab boolean := false; v_id uuid;
begin
  if p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) not between 1 and 80 then raise exception 'INVALID_PACK' using errcode = '22023', hint = 'PACK_COUNT'; end if;
  for e in select value from jsonb_array_elements(p) loop
    v_kind := coalesce(e ->> 'kind', '');
    if v_kind = 'modelo' then
      if coalesce(e ->> 'template_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'INVALID_PACK' using errcode = '22023', hint = 'PACK_ITEM'; end if;
      v_id := (e ->> 'template_id')::uuid; v_key := 'm:' || v_id;
      if not exists (select 1 from public.exam_request_templates t where t.id = v_id and t.archived_at is null
                       and (t.clinic_id is null or t.clinic_id = private.tpl_my_clinic())
                       and private.tpl_can_read(t.clinic_id, t.scope, t.owner_professional_id)) then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
      if p_scope = 'institutional' and exists (select 1 from public.exam_request_templates t where t.id = v_id and t.scope = 'personal') then
        raise exception 'INVALID_PACK' using errcode = '22023', hint = 'PACK_PERSONAL_TEMPLATE'; end if;
      e := jsonb_build_object('kind', v_kind, 'template_id', v_id);
    elsif v_kind in ('lab', 'avulso') then
      v_name := btrim(regexp_replace(coalesce(e ->> 'name', ''), '\s+', ' ', 'g'));
      if char_length(v_name) not between 1 and 80 then raise exception 'INVALID_PACK' using errcode = '22023', hint = 'PACK_ITEM'; end if;
      v_key := v_kind || ':' || lower(v_name);
      e := jsonb_build_object('kind', v_kind, 'name', v_name);
    else raise exception 'INVALID_PACK' using errcode = '22023', hint = 'PACK_ITEM'; end if;
    if v_key = any (v_seen) then continue; end if;
    v_seen := v_seen || v_key; v_out := v_out || jsonb_build_array(e);
    if v_kind = 'lab' then v_lab := true; else v_blocks := v_blocks + 1; end if;
  end loop;
  if v_blocks + (case when v_lab then 1 else 0 end) > 15 then raise exception 'INVALID_PACK' using errcode = '22023', hint = 'PACK_COUNT'; end if;
  return v_out;
end $$;

create or replace function public.exam_pack_list()
returns table (id uuid, scope text, title text, items jsonb, can_edit boolean)
language sql stable security definer set search_path = '' as $$
  select k.id, k.scope, k.title, k.items, private.tpl_can_write(k.clinic_id, k.scope, k.owner_professional_id)
    from public.exam_request_packs k
   where k.archived_at is null and k.clinic_id = private.tpl_my_clinic() and private.tpl_can_read(k.clinic_id, k.scope, k.owner_professional_id)
   order by case when k.scope = 'personal' then 0 else 1 end, lower(k.title), k.id
$$;

create or replace function public.exam_pack_save(p_id uuid, p_scope text, p_title text, p_items jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid := private.tpl_my_clinic(); v_prof uuid; k public.exam_request_packs; v_id uuid; v_title text := btrim(coalesce(p_title, ''));
begin
  if v_clinic is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  v_prof := private.tpl_my_prof(v_clinic);
  if char_length(v_title) not between 1 and 80 then raise exception 'INVALID_TITLE' using errcode = '22023'; end if;
  if p_id is null then
    if p_scope = 'institutional' then
      if not private.tpl_is_manager(v_clinic) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
    elsif p_scope = 'personal' then
      if v_prof is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
    else raise exception 'INVALID_SCOPE' using errcode = '22023'; end if;
    insert into public.exam_request_packs (clinic_id, scope, owner_professional_id, title, items, created_by, updated_by)
    values (v_clinic, p_scope, case when p_scope = 'personal' then v_prof end, v_title, private.exampack_normalize(p_items, p_scope), v_prof, v_prof) returning id into v_id;
    return v_id;
  end if;
  select * into k from public.exam_request_packs x where x.id = p_id for update;
  if not found or not private.tpl_can_read(k.clinic_id, k.scope, k.owner_professional_id) then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  if not private.tpl_can_write(k.clinic_id, k.scope, k.owner_professional_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  update public.exam_request_packs set title = v_title, items = private.exampack_normalize(p_items, k.scope), updated_by = v_prof, updated_at = now() where id = k.id;
  return k.id;
end $$;

create or replace function public.exam_pack_archive(p_id uuid, p_archived boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare k public.exam_request_packs;
begin
  select * into k from public.exam_request_packs x where x.id = p_id for update;
  if not found or not private.tpl_can_read(k.clinic_id, k.scope, k.owner_professional_id) then raise exception 'NOT_FOUND' using errcode = 'P0002'; end if;
  if not private.tpl_can_write(k.clinic_id, k.scope, k.owner_professional_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  update public.exam_request_packs set archived_at = case when coalesce(p_archived, true) then coalesce(archived_at, now()) end, updated_at = now() where id = k.id;
end $$;

revoke all on function private.exampack_normalize(jsonb, text) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['exam_pack_list()', 'exam_pack_save(uuid, text, text, jsonb)', 'exam_pack_archive(uuid, boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

insert into public.schema_migration_log (version, filename, description, session)
select '20261222190000', '20261222190000_c3428_e4_pedido_em_bloco.sql', 'Quadro #3428 E4 (C09): blocos de exames salvos (quais exames entram, sem dado de paciente).', 'C3428'
 where not exists (select 1 from public.schema_migration_log l where l.version = '20261222190000');
