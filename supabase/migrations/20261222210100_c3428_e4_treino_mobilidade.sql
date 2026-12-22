-- =====================================================================================
-- Quadro #3428 · Entrega 4 (C08) — tabela fixa músculo → 2 mobilidades (nunca da IA) e a revisão da médica.
-- A semente é uma PROPOSTA feita a partir de exercise_library.mobility_regions; vale como "não revisada" até a médica aprovar
-- (revisão por clínica, com quem e quando; se a tabela do músculo mudar, a revisão deixa de valer).
-- ADITIVA e IDEMPOTENTE (a semente não sobrescreve o que já foi ajustado). Escrita da revisão só pela RPC.
-- Reversão: drop function public.mobility_map_review(text[]); drop table public.muscle_mobility_reviews, public.muscle_mobility_map.
-- =====================================================================================
create table if not exists public.muscle_mobility_map (
  muscle text not null check (muscle in ('Peito','Costas','Ombro','Bíceps','Tríceps','Quadríceps','Posterior','Glúteo','Panturrilha','Core')),
  position int not null check (position in (1, 2)),
  library_id text not null references public.exercise_library(id) on delete cascade,
  primary key (muscle, position)
);
create table if not exists public.muscle_mobility_reviews (
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  muscle text not null,
  library_ids text[] not null,
  reviewed_by uuid not null references public.profiles(id),
  reviewed_by_name text not null,
  reviewed_at timestamptz not null default now(),
  primary key (clinic_id, muscle)
);
alter table public.muscle_mobility_map enable row level security;
alter table public.muscle_mobility_reviews enable row level security;
revoke all on public.muscle_mobility_map, public.muscle_mobility_reviews from public, anon, authenticated;
grant select on public.muscle_mobility_map, public.muscle_mobility_reviews to authenticated;
grant select, insert, update, delete on public.muscle_mobility_map, public.muscle_mobility_reviews to service_role;

drop policy if exists muscle_mobility_map_read on public.muscle_mobility_map;
create policy muscle_mobility_map_read on public.muscle_mobility_map for select to authenticated using (true);
create or replace function private.mobility_review_visible(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.professionals pr where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id()) $$;
revoke all on function private.mobility_review_visible(uuid) from public, anon;
grant execute on function private.mobility_review_visible(uuid) to authenticated;
drop policy if exists muscle_mobility_reviews_read on public.muscle_mobility_reviews;
create policy muscle_mobility_reviews_read on public.muscle_mobility_reviews for select to authenticated using (private.mobility_review_visible(clinic_id));

-- Só quem tem a disciplina médica na clínica marca como revisada.
create or replace function public.mobility_map_review(p_muscles text[])
returns int language plpgsql security definer set search_path = '' as $$
declare v_profile uuid := private.current_profile_id(); v_clinic uuid; v_name text; v_n int;
begin
  select pr.clinic_id into v_clinic from public.professionals pr
    join public.professional_disciplines pd on pd.professional_id = pr.id and pd.discipline = 'medico'
   where pr.profile_id = v_profile and pr.clinic_id is not null limit 1;
  if v_clinic is null then raise exception 'forbidden: requires medico discipline' using errcode = '42501'; end if;
  select coalesce(nullif(btrim(p.full_name), ''), 'médico(a)') into v_name from public.profiles p where p.id = v_profile;
  insert into public.muscle_mobility_reviews (clinic_id, muscle, library_ids, reviewed_by, reviewed_by_name, reviewed_at)
  select v_clinic, m.muscle, array_agg(m.library_id order by m.position), v_profile, v_name, now()
    from public.muscle_mobility_map m where m.muscle = any (p_muscles) group by m.muscle
  on conflict (clinic_id, muscle) do update set library_ids = excluded.library_ids, reviewed_by = excluded.reviewed_by,
    reviewed_by_name = excluded.reviewed_by_name, reviewed_at = excluded.reviewed_at;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.mobility_map_review(text[]) from public, anon;
grant execute on function public.mobility_map_review(text[]) to authenticated;

insert into public.muscle_mobility_map (muscle, position, library_id)
select v.muscle, v.position, v.library_id from (values
  ('Peito', 1, 'mobilidade_alongamento-peitoral-porta'),
  ('Peito', 2, 'mobilidade_extensao-toracica-no-rolo'),
  ('Costas', 1, 'mobilidade_alongamento-de-dorsais-no-banco'),
  ('Costas', 2, 'mobilidade_rotacao-toracica'),
  ('Ombro', 1, 'mobilidade_wall-slide'),
  ('Ombro', 2, 'mobilidade_mobilidade-de-ombro-com-bastao'),
  ('Bíceps', 1, 'mobilidade_alongamento-dos-flexores-do-punho'),
  ('Bíceps', 2, 'mobilidade_alongamento-peitoral-porta'),
  ('Tríceps', 1, 'mobilidade_alongamento-de-triceps-acima-da-cabeca'),
  ('Tríceps', 2, 'mobilidade_alongamento-de-ombro-cruzado'),
  ('Quadríceps', 1, 'mobilidade_alongamento-de-quadriceps-em-pe'),
  ('Quadríceps', 2, 'mobilidade_tornozelo-parede'),
  ('Posterior', 1, 'mobilidade_isquiotibiais'),
  ('Posterior', 2, 'mobilidade_flexor-quadril'),
  ('Glúteo', 1, 'mobilidade_alongamento-de-gluteo-deitado-figura-4'),
  ('Glúteo', 2, 'mobilidade_quadril-90-90'),
  ('Panturrilha', 1, 'mobilidade_alongamento-de-panturrilha-na-parede'),
  ('Panturrilha', 2, 'mobilidade_alongamento-de-soleo-na-parede'),
  ('Core', 1, 'mobilidade_gato-camelo'),
  ('Core', 2, 'mobilidade_postura-da-crianca')
) as v(muscle, position, library_id)
where exists (select 1 from public.exercise_library l where l.id = v.library_id and l.media_gif is not null)
on conflict (muscle, position) do nothing;

insert into public.schema_migration_log (version, filename, description, session)
select '20261222210100', '20261222210100_c3428_e4_treino_mobilidade.sql',
       'Quadro #3428 E4 (C08): tabela fixa músculo → mobilidade (proposta) e revisão da médica por clínica (RPC mobility_map_review).', 'C3428'
 where not exists (select 1 from public.schema_migration_log l where l.version = '20261222210100');
