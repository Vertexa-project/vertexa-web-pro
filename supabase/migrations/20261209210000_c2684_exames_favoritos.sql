-- =====================================================================================
-- VERTEXA — Quadro #2684: exames laboratoriais favoritos por profissional (pedido de exames).
--
-- O que a Dra. pediu: ter a aba de favoritos dela nos exames laboratoriais (cálcio, TSH, T4, TGP…) e ir só clicando, sem escrever.
-- Os grupos/protocolos dela usam os modelos pessoais que já existem (exam_template_save, scope 'personal'): nada novo para eles aqui.
--
-- O que muda (tudo aditivo):
--  * exam_lab_favorites: um exame favorito por linha (clinic_id, professional_id, exam_name, position). Único por profissional + exame
--    (sem diferença de maiúscula/espaços). RLS: cada profissional clínico lê só os seus; Recepção, Financeiro, Estoque e Gestor puros não
--    têm profissional clínico (private.tpl_my_prof) e não leem nada. A escrita é só pelas RPCs abaixo (sem grant de escrita à tabela).
--  * exam_lab_favorites_list(): os favoritos de quem chama, na ordem em que favoritou.
--  * exam_lab_favorite_toggle(p_exam): favorita ou tira dos favoritos (devolve true se ficou favorito). Máximo de 200 por profissional.
--  Funções security definer com search_path vazio, sem execute para public/anon.
--
-- Rollback: drop function public.exam_lab_favorite_toggle(text), public.exam_lab_favorites_list(); drop table public.exam_lab_favorites;
-- =====================================================================================

create table if not exists public.exam_lab_favorites (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  professional_id uuid not null references public.professionals(id) on delete cascade,
  exam_name text not null check (char_length(btrim(exam_name)) between 1 and 80),
  position int not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists exam_lab_favorites_uq on public.exam_lab_favorites (professional_id, lower(btrim(exam_name)));
create index if not exists exam_lab_favorites_clinic_idx on public.exam_lab_favorites (clinic_id);

alter table public.exam_lab_favorites enable row level security;
revoke all on public.exam_lab_favorites from public, anon, authenticated;
grant select on public.exam_lab_favorites to authenticated;
grant select, insert, update, delete on public.exam_lab_favorites to service_role;

drop policy if exists exam_lab_favorites_select on public.exam_lab_favorites;
create policy exam_lab_favorites_select on public.exam_lab_favorites for select to authenticated
  using (professional_id = private.tpl_my_prof(clinic_id));

create or replace function public.exam_lab_favorites_list()
returns table (exam_name text, "position" int)
language sql stable security definer set search_path = '' as $$
  select f.exam_name, f."position"
    from public.exam_lab_favorites f
   where f.professional_id = private.tpl_my_prof(private.tpl_my_clinic())
   order by f."position", f.created_at, f.id
$$;

create or replace function public.exam_lab_favorite_toggle(p_exam text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid := private.tpl_my_clinic(); v_prof uuid; v_name text := btrim(regexp_replace(coalesce(p_exam, ''), '\s+', ' ', 'g')); v_id uuid; v_count int;
begin
  v_prof := private.tpl_my_prof(v_clinic);
  if v_clinic is null or v_prof is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if char_length(v_name) not between 1 and 80 then raise exception 'INVALID_EXAM' using errcode = '22023'; end if;
  -- trava por profissional: dois cliques ao mesmo tempo não furam o limite nem a ordem
  perform pg_advisory_xact_lock(hashtextextended('exam_lab_favorites:' || v_prof::text, 0));
  select f.id into v_id from public.exam_lab_favorites f where f.professional_id = v_prof and lower(btrim(f.exam_name)) = lower(v_name);
  if v_id is not null then
    delete from public.exam_lab_favorites where id = v_id;
    return false;
  end if;
  select count(*) into v_count from public.exam_lab_favorites f where f.professional_id = v_prof;
  if v_count >= 200 then raise exception 'FAVORITES_LIMIT' using errcode = '22023'; end if;
  insert into public.exam_lab_favorites (clinic_id, professional_id, exam_name, "position")
  values (v_clinic, v_prof, v_name, coalesce((select max(f."position") + 1 from public.exam_lab_favorites f where f.professional_id = v_prof), 0));
  return true;
end $$;

do $$
declare f text;
begin
  foreach f in array array['exam_lab_favorites_list()', 'exam_lab_favorite_toggle(text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

insert into public.schema_migration_log (version, filename, description, session)
select '20261209210000', '20261209210000_c2684_exames_favoritos.sql',
       'Quadro #2684: exames laboratoriais favoritos por profissional (tabela com RLS e RPCs de listar e favoritar/desfavoritar).',
       'C2684'
 where not exists (select 1 from public.schema_migration_log l where l.version = '20261209210000');
