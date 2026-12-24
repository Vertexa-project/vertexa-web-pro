-- =====================================================================================
-- Quadro #3428 · Entrega 11 · C25: biblioteca de cartilhas e documentos com a marca de cada clínica.
--   clinic_booklet_profile   profissional, registro, contatos e QR que saem na última página da cartilha e na capa dos documentos (nada fixo da Dra.).
--   clinic_library_docs      documentos da própria clínica (orientações, protocolos, termos) em PDF; arquivo no bucket privado clinic-library.
--   guide_library_customize  a clínica muda o TEXTO da cartilha: vira versão nova, marcada, com as mesmas seções e referências. A anterior fica no histórico.
-- As cartilhas continuam só nas clínicas que já as têm: liberar para outras depende da decisão comercial. Nada é enviado a ninguém.
-- Quem muda: administrador e gestor. Quem usa: equipe clínica. Recepção, Financeiro e Estoque não veem.
-- Depende de 20261217150000 (guide_*) e 20261204100000 (private.library_clinical_staff).
-- Reversão: drop das funções booklet_*, clinic_library_*, guide_library_customize/restore, private.booklet_*, private.guide_text_ok; drop das 2 tabelas;
--   esvaziar e apagar o bucket; update guide_library_models set active = (version = 'ic-coracao-em-equilibrio-v1').
-- =====================================================================================
create or replace function private.booklet_manager(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_clinic is not null and private.current_profile_id() is not null and (
    exists (select 1 from public.clinics c where c.id = p_clinic and c.owner_profile_id = private.current_profile_id())
    or private.is_clinic_admin(p_clinic)
    or private.fin_has_role(p_clinic, array['gestor']))
$$;
create or replace function private.booklet_reader(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.library_clinical_staff(p_clinic) or private.booklet_manager(p_clinic)
$$;
revoke all on function private.booklet_manager(uuid), private.booklet_reader(uuid) from public, anon;
grant execute on function private.booklet_manager(uuid), private.booklet_reader(uuid) to authenticated;

-- ───────────── Dados da clínica que saem nos documentos
create table if not exists public.clinic_booklet_profile (
  clinic_id uuid primary key references public.clinics(id) on delete cascade,
  professional text check (char_length(professional) <= 160),
  registry text check (char_length(registry) <= 160),
  specialties text check (char_length(specialties) <= 160),
  contact text check (char_length(contact) <= 240),
  site text check (char_length(site) <= 160),
  instagram text check (char_length(instagram) <= 80),
  qr_link text check (qr_link is null or (qr_link ~ '^https://[^\s]+\.[^\s]+$' and char_length(qr_link) <= 200)),
  qr_caption text check (char_length(qr_caption) <= 120),
  updated_by_profile_id uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.clinic_booklet_profile enable row level security;
revoke all on public.clinic_booklet_profile from anon, authenticated;
grant select on public.clinic_booklet_profile to authenticated;
drop policy if exists clinic_booklet_profile_select on public.clinic_booklet_profile;
create policy clinic_booklet_profile_select on public.clinic_booklet_profile for select to authenticated using (private.booklet_reader(clinic_id));

create or replace function public.booklet_profile_save(p_clinic uuid, p_data jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare f text[]; k text; v text;
begin
  if not private.booklet_manager(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  foreach k in array array['professional','registry','specialties','contact','site','instagram','qr_link','qr_caption'] loop
    v := nullif(btrim(regexp_replace(coalesce(p_data ->> k, ''), '\s+', ' ', 'g')), '');
    f := f || v;
  end loop;
  insert into public.clinic_booklet_profile as t (clinic_id, professional, registry, specialties, contact, site, instagram, qr_link, qr_caption, updated_by_profile_id)
  values (p_clinic, f[1], f[2], f[3], f[4], f[5], f[6], f[7], f[8], private.current_profile_id())
  on conflict (clinic_id) do update set professional = excluded.professional, registry = excluded.registry, specialties = excluded.specialties, contact = excluded.contact,
    site = excluded.site, instagram = excluded.instagram, qr_link = excluded.qr_link, qr_caption = excluded.qr_caption,
    updated_by_profile_id = excluded.updated_by_profile_id, updated_at = now();
end $$;
revoke all on function public.booklet_profile_save(uuid, jsonb) from public, anon;
grant execute on function public.booklet_profile_save(uuid, jsonb) to authenticated;

-- a clínica da autora mantém o que já saía na última página; as outras começam em branco
insert into public.clinic_booklet_profile (clinic_id, professional, registry, specialties, site, instagram, qr_link, qr_caption)
select c.id, 'Dra. Juliana Marialva Santiago', 'CRM-SP 272.043 · CRM-AM 10.664 · RQE 6.211', 'Cardiologia · Clínica Médica · Medicina do Esporte',
       'www.medjulianasantiago.com.br', '@drajuliana.santiago', 'https://instagram.com/drajuliana.santiago', 'Acompanhe mais orientações de saúde.'
  from public.clinics c where c.id = 'bb9c8385-e259-4a5d-b853-47ea9baab2c5'
on conflict (clinic_id) do nothing;

-- ───────────── Documentos da clínica
create table if not exists public.clinic_library_docs (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 120),
  category text not null check (category in ('orientacao', 'protocolo', 'termo', 'cartilha', 'outro')),
  file_path text not null unique check (split_part(file_path, '/', 1) = clinic_id::text),
  file_size_bytes bigint not null check (file_size_bytes between 1 and 15728640),
  pages integer not null check (pages between 1 and 60),
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index if not exists clinic_library_docs_clinic_idx on public.clinic_library_docs (clinic_id, created_at desc) where archived_at is null;
alter table public.clinic_library_docs enable row level security;
revoke all on public.clinic_library_docs from anon, authenticated;
grant select on public.clinic_library_docs to authenticated;
drop policy if exists clinic_library_docs_select on public.clinic_library_docs;
create policy clinic_library_docs_select on public.clinic_library_docs for select to authenticated using (private.booklet_reader(clinic_id));

create or replace function public.clinic_library_doc_add(p_clinic uuid, p_title text, p_category text, p_path text, p_pages integer) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_size bigint;
begin
  if not private.booklet_manager(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  select (o.metadata ->> 'size')::bigint into v_size from storage.objects o where o.bucket_id = 'clinic-library' and o.name = p_path;
  if v_size is null then raise exception 'FILE_NOT_FOUND' using errcode = '22023'; end if;
  insert into public.clinic_library_docs (clinic_id, title, category, file_path, file_size_bytes, pages, created_by_profile_id)
  values (p_clinic, btrim(p_title), p_category, p_path, v_size, p_pages, private.current_profile_id()) returning id into v_id;
  return v_id;
end $$;
create or replace function public.clinic_library_doc_archive(p_id uuid, p_archived boolean) returns void language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid;
begin
  select clinic_id into v_clinic from public.clinic_library_docs where id = p_id;
  if v_clinic is null or not private.booklet_manager(v_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.clinic_library_docs set archived_at = case when p_archived then coalesce(archived_at, now()) end, updated_at = now() where id = p_id;
end $$;
revoke all on function public.clinic_library_doc_add(uuid, text, text, text, integer), public.clinic_library_doc_archive(uuid, boolean) from public, anon;
grant execute on function public.clinic_library_doc_add(uuid, text, text, text, integer), public.clinic_library_doc_archive(uuid, boolean) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('clinic-library', 'clinic-library', false, 15728640, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create or replace function private.booklet_path_clinic(p_name text) returns uuid language sql immutable set search_path = '' as $$
  select case when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f-]{36}\.pdf$' then split_part(p_name, '/', 1)::uuid end
$$;
revoke all on function private.booklet_path_clinic(text) from public, anon;
grant execute on function private.booklet_path_clinic(text) to authenticated;
drop policy if exists clinic_library_read on storage.objects;
create policy clinic_library_read on storage.objects for select to authenticated using (bucket_id = 'clinic-library' and private.booklet_reader(private.booklet_path_clinic(name)));
drop policy if exists clinic_library_insert on storage.objects;
create policy clinic_library_insert on storage.objects for insert to authenticated with check (bucket_id = 'clinic-library' and private.booklet_manager(private.booklet_path_clinic(name)));

-- ───────────── Texto da cartilha personalizado pela clínica
-- mesma estrutura; só muda texto de leitura, sem ficar vazio nem crescer a ponto de sair da página. Referências, ícones e campos do plano ficam como estão.
create or replace function private.guide_text_ok(n jsonb, o jsonb, k text default '') returns boolean language plpgsql immutable set search_path = '' as $$
declare t text := jsonb_typeof(o); a text; b text; key text; i int;
begin
  if jsonb_typeof(n) is distinct from t then return false; end if;
  if t = 'object' then
    if (select array_agg(x order by x) from jsonb_object_keys(n) x) is distinct from (select array_agg(x order by x) from jsonb_object_keys(o) x) then return false; end if;
    for key in select jsonb_object_keys(o) loop if not private.guide_text_ok(n -> key, o -> key, key) then return false; end if; end loop;
    return true;
  elsif t = 'array' then
    if jsonb_array_length(n) <> jsonb_array_length(o) then return false; end if;
    for i in 0 .. jsonb_array_length(o) - 1 loop if not private.guide_text_ok(n -> i, o -> i, k) then return false; end if; end loop;
    return true;
  elsif t = 'string' and k = any (array['titulo','subtitulo','texto','texto2','intro','destaque','rodape','itens','passos','legendas','antes','depois','aviso','nota','checklist','faixa','essenciais_titulo','conforme_titulo']) then
    a := n #>> '{}'; b := o #>> '{}';
    if b = '' then return a = ''; end if;
    return btrim(a) <> '' and char_length(a) <= greatest(ceil(char_length(b) * 1.3)::int, char_length(b) + 30);
  end if;
  return n = o;
end $$;
revoke all on function private.guide_text_ok(jsonb, jsonb, text) from public, anon, authenticated;

create or replace function public.guide_library_customize(p_clinic uuid, p_model_key text, p_sections jsonb) returns text language plpgsql security definer set search_path = '' as $$
declare v_base public.guide_library_models%rowtype; v_n int; v_ver text; v_name text;
begin
  if not private.booklet_manager(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('guide_library:' || p_clinic::text || p_model_key));
  -- compara sempre com o texto original, para o limite não crescer a cada edição
  select * into v_base from public.guide_library_models where clinic_id = p_clinic and model_key = p_model_key and not (content ? 'personalizado') order by created_at desc limit 1;
  if not found then raise exception 'model_unavailable' using errcode = 'P0002'; end if;
  if not private.guide_text_ok(p_sections, v_base.content -> 'secoes') then raise exception 'GUIDE_TEXT_INVALID' using errcode = '22023'; end if;
  select count(*) + 1 into v_n from public.guide_library_models where clinic_id = p_clinic and model_key = p_model_key and content ? 'personalizado';
  select full_name into v_name from public.profiles where id = private.current_profile_id();
  v_ver := left(v_base.version, 60) || '-clinica-' || v_n;
  update public.guide_library_models set active = false, updated_at = now() where clinic_id = p_clinic and model_key = p_model_key and active;
  insert into public.guide_library_models (clinic_id, model_key, condition_key, name, version, content)
  values (p_clinic, p_model_key, v_base.condition_key, v_base.name, v_ver,
          v_base.content || jsonb_build_object('versao', v_ver, 'secoes', p_sections, 'personalizado', jsonb_build_object('em', now(), 'por', v_name, 'base', v_base.version)));
  return v_ver;
end $$;
create or replace function public.guide_library_restore(p_clinic uuid, p_model_key text) returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not private.booklet_manager(p_clinic) then raise exception 'forbidden' using errcode = '42501'; end if;
  select id into v_id from public.guide_library_models where clinic_id = p_clinic and model_key = p_model_key and not (content ? 'personalizado') order by created_at desc limit 1;
  if v_id is null then raise exception 'model_unavailable' using errcode = 'P0002'; end if;
  update public.guide_library_models set active = (id = v_id), updated_at = now() where clinic_id = p_clinic and model_key = p_model_key;
end $$;
revoke all on function public.guide_library_customize(uuid, text, jsonb), public.guide_library_restore(uuid, text) from public, anon;
grant execute on function public.guide_library_customize(uuid, text, jsonb), public.guide_library_restore(uuid, text) to authenticated;
-- o gestor sem vínculo clínico também abre a biblioteca para personalizar
drop policy if exists guide_library_models_select on public.guide_library_models;
create policy guide_library_models_select on public.guide_library_models for select to authenticated using (private.booklet_reader(clinic_id));

insert into public.schema_migration_log (version, filename, description, session)
values ('20261224260000', '20261224260000_c3428_e11_biblioteca_cartilhas.sql', 'Quadro #3428 E11 C25: dados da clínica na cartilha, documentos da clínica e texto personalizado da cartilha.', 'C3428-E11')
on conflict (version) do nothing;
