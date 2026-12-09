-- =====================================================================================
-- Quadro #2695 · Fase 1.5 — Sugestão de exercícios pelo nome do treino (regra, não IA).
--   · public.muscle_keywords: palavra (sem acento, minúscula; pode ter 2-3 palavras: 'posterior de coxa') → grupos PT. Leitura para authenticated; escrita só por migration ou
--     service_role (sem tela de edição nesta fase). Entra sem deploy: basta um INSERT.
--   · exercise_library ganha swap_pattern (padrão de movimento do PDF p.8, base do 'Trocar') e suggest_rank (ordem do padrão Vertexa; menor = primeiro). Decisão: NÃO mexi na coluna
--     movement_pattern (lista fechada de 13 valores usada pela classificação do #2055 e pelo mapa); o enum do PDF é mais fino (flexão de cotovelo ≠ extensão de joelho) e entra em coluna própria.
--   · public.workout_suggest_history(p_groups text[]): o que o profissional mais usou nos últimos 90 dias (exercícios dos planos que ele salvou + trocas feitas na sugestão),
--     SECURITY DEFINER, search_path '', só para quem tem a disciplina de treino. Índice em workout_plans(professional_id, created_at).
--   · public.workout_suggestion_events + RPC workout_suggestion_event: uso da sugestão (added, added_all, swapped, shown) e tempo de montagem (saved, em ms). Insert só do próprio
--     profissional; leitura da própria clínica.
-- Limite conhecido: salvar o plano substitui o anterior do paciente (save_workout_plan apaga o plano antigo), então o histórico é o dos planos ATUAIS de cada paciente + as trocas.
-- ADITIVA e IDEMPOTENTE. NÃO APLICAR sem ordem.
-- Reversão: drop function public.workout_suggest_history(text[]), public.workout_suggestion_event(uuid,text,text,text,int,int); drop table public.workout_suggestion_events, public.muscle_keywords;
--   drop index workout_plans_professional_idx; alter table public.exercise_library drop column swap_pattern, suggest_rank.
-- =====================================================================================

create table if not exists public.muscle_keywords (
  keyword text primary key check (keyword = lower(btrim(keyword)) and keyword ~ '^[a-z]+( [a-z]+){0,2}$'),
  groups text[] not null check (cardinality(groups) between 1 and 4 and groups <@ array['Peito','Costas','Ombro','Bíceps','Tríceps','Quadríceps','Posterior','Glúteo','Panturrilha','Core','Mobilidade']::text[])
);
alter table public.muscle_keywords enable row level security;
revoke all on public.muscle_keywords from public, anon, authenticated;
grant select on public.muscle_keywords to authenticated;
drop policy if exists muscle_keywords_read on public.muscle_keywords;
create policy muscle_keywords_read on public.muscle_keywords for select to authenticated using (true);

insert into public.muscle_keywords (keyword, groups) values
  ('peito', array['Peito']::text[]),
  ('peitoral', array['Peito']::text[]),
  ('supino', array['Peito']::text[]),
  ('costas', array['Costas']::text[]),
  ('dorsal', array['Costas']::text[]),
  ('dorsais', array['Costas']::text[]),
  ('remada', array['Costas']::text[]),
  ('puxada', array['Costas']::text[]),
  ('ombro', array['Ombro']::text[]),
  ('ombros', array['Ombro']::text[]),
  ('deltoide', array['Ombro']::text[]),
  ('deltoides', array['Ombro']::text[]),
  ('biceps', array['Bíceps']::text[]),
  ('triceps', array['Tríceps']::text[]),
  ('braco', array['Bíceps','Tríceps']::text[]),
  ('bracos', array['Bíceps','Tríceps']::text[]),
  ('perna', array['Quadríceps','Posterior','Glúteo']::text[]),
  ('pernas', array['Quadríceps','Posterior','Glúteo']::text[]),
  ('inferiores', array['Quadríceps','Posterior','Glúteo']::text[]),
  ('quadriceps', array['Quadríceps']::text[]),
  ('coxa', array['Quadríceps']::text[]),
  ('coxas', array['Quadríceps']::text[]),
  ('posterior', array['Posterior']::text[]),
  ('posteriores', array['Posterior']::text[]),
  ('posterior de coxa', array['Posterior']::text[]),
  ('posterior de perna', array['Posterior']::text[]),
  ('gluteo', array['Glúteo']::text[]),
  ('gluteos', array['Glúteo']::text[]),
  ('panturrilha', array['Panturrilha']::text[]),
  ('panturrilhas', array['Panturrilha']::text[]),
  ('gemeos', array['Panturrilha']::text[]),
  ('superiores', array['Peito','Costas','Ombro']::text[]),
  ('core', array['Core']::text[]),
  ('abdomen', array['Core']::text[]),
  ('abdominal', array['Core']::text[]),
  ('abdominais', array['Core']::text[]),
  ('mobilidade', array['Mobilidade']::text[])
on conflict (keyword) do nothing;

alter table public.exercise_library add column if not exists swap_pattern text, add column if not exists suggest_rank int;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'exercise_library_swap_pattern_chk') then
    alter table public.exercise_library add constraint exercise_library_swap_pattern_chk check (swap_pattern is null or swap_pattern in ('empurrar_horizontal','empurrar_inclinado','empurrar_vertical','puxar_horizontal','puxar_vertical','agachar','dobrar_quadril','extensao_quadril','flexao_joelho','extensao_joelho','flexao_cotovelo','extensao_cotovelo','abducao_ombro','abducao_horizontal_ombro','aducao_ombro','abducao_quadril','flexao_plantar','core','mobilidade','cardio','equilibrio'));
  end if;
end $$;
create index if not exists exercise_library_suggest_idx on public.exercise_library (muscle_primary_pt, suggest_rank) where active and clinic_id is null;

-- padrão de movimento e ordem do padrão Vertexa (multiarticular primeiro, depois os isolados; mais comuns antes)
update public.exercise_library l set swap_pattern = v.pat, suggest_rank = v.rk
from (values
  ('abdutores_cadeira-abdutora', 'abducao_quadril', 10),
  ('biceps_rosca-alternada', 'flexao_cotovelo', 7),
  ('biceps_rosca-concentrada', 'flexao_cotovelo', 8),
  ('biceps_rosca-direta-com-barra', 'flexao_cotovelo', 1),
  ('biceps_rosca-direta-com-barra-w', 'flexao_cotovelo', 2),
  ('biceps_rosca-inclinada-com-halteres', 'flexao_cotovelo', 4),
  ('biceps_rosca-martelo-com-halteres', 'flexao_cotovelo', 3),
  ('biceps_rosca-martelo-na-corda', 'flexao_cotovelo', 6),
  ('biceps_rosca-na-maquina', 'flexao_cotovelo', 5),
  ('biceps_rosca-polia', 'flexao_cotovelo', 9),
  ('biceps_rosca-scott', 'flexao_cotovelo', 10),
  ('cardio_bicicleta', 'cardio', null::int),
  ('cardio_burpee', 'cardio', null::int),
  ('cardio_caminhada-esteira', 'cardio', null::int),
  ('cardio_eliptico', 'cardio', null::int),
  ('cardio_escalador', 'cardio', null::int),
  ('cardio_marcha-estacionaria', 'cardio', null::int),
  ('cardio_polichinelo', 'cardio', null::int),
  ('cardio_remo-ergometro', 'cardio', null::int),
  ('core_abdominal-bicicleta', 'core', 3),
  ('core_abdominal-crunch', 'core', 7),
  ('core_abdominal-na-maquina', 'core', 2),
  ('core_abdominal-obliquo-na-polia-lenhador', 'core', 4),
  ('core_crunch-polia', 'core', 8),
  ('core_dead-bug', 'core', 9),
  ('core_elevacao-de-pernas-suspenso', 'core', 1),
  ('core_elevacao-pernas', 'core', 10),
  ('core_pallof-press', 'core', 11),
  ('core_perdigueiro', 'core', 12),
  ('core_prancha-frontal', 'core', 13),
  ('core_prancha-lateral', 'core', 14),
  ('core_prancha-toque-ombro', 'core', 15),
  ('core_roda-abdominal', 'core', 6),
  ('core_russian-twist', 'core', 5),
  ('costas_barra-fixa-assistida', 'puxar_vertical', 8),
  ('costas_barra-fixa-pronada', 'puxar_vertical', 9),
  ('costas_barra-fixa-supinada', 'puxar_vertical', 10),
  ('costas_encolhimento-com-halteres', 'puxar_vertical', 19),
  ('costas_hiperextensao-45', 'dobrar_quadril', 20),
  ('costas_levantamento-terra', 'dobrar_quadril', 11),
  ('costas_pulldown-bracos-estendidos', 'puxar_vertical', 21),
  ('costas_pulldown-com-corda-na-polia', 'puxar_vertical', 18),
  ('costas_puxada-com-triangulo-na-polia', 'puxar_vertical', 2),
  ('costas_puxada-frontal-aberta-na-polia', 'puxar_vertical', 1),
  ('costas_puxada-neutra', 'puxar_vertical', 12),
  ('costas_puxada-supinada-na-polia', 'puxar_vertical', 3),
  ('costas_remada-articulada-na-maquina', 'puxar_horizontal', 6),
  ('costas_remada-baixa-polia', 'puxar_horizontal', 13),
  ('costas_remada-cavalinho', 'puxar_horizontal', 14),
  ('costas_remada-curvada-com-barra', 'puxar_horizontal', 4),
  ('costas_remada-maquina', 'puxar_horizontal', 15),
  ('costas_remada-no-smith', 'puxar_horizontal', 7),
  ('costas_remada-unilateral-com-halter', 'puxar_horizontal', 5),
  ('costas_terra-sumo', 'dobrar_quadril', 16),
  ('elastico_caminhada-lateral', 'abducao_quadril', 11),
  ('elastico_remada', 'puxar_horizontal', 17),
  ('elastico_rosca', 'flexao_cotovelo', 11),
  ('equilibrio_apoio-unipodal', 'equilibrio', 6),
  ('equilibrio_caminhada-calcanhar-ponta', 'equilibrio', 18),
  ('funcional_kettlebell-swing', 'extensao_quadril', 4),
  ('gluteo_abducao-de-quadril-na-polia', 'abducao_quadril', 8),
  ('gluteo_abducao-deitado', 'abducao_quadril', 12),
  ('gluteo_elevacao-pelvica-barra', 'extensao_quadril', 5),
  ('gluteo_elevacao-pelvica-na-maquina', 'extensao_quadril', 3),
  ('gluteo_elevacao-pelvica-no-banco', 'extensao_quadril', 1),
  ('gluteo_elevacao-pelvica-unilateral', 'extensao_quadril', 2),
  ('gluteo_extensao-de-quadril-na-maquina', 'extensao_quadril', 7),
  ('gluteo_gluteo-na-polia-coice', 'extensao_quadril', 6),
  ('gluteo_ponte-de-gluteo-com-elastico', 'extensao_quadril', 9),
  ('mobilidade_agachamento-profundo', 'mobilidade', 15),
  ('mobilidade_alongamento-de-gluteo-deitado-figura-4', 'mobilidade', 4),
  ('mobilidade_alongamento-de-panturrilha-na-parede', 'mobilidade', 2),
  ('mobilidade_alongamento-de-quadriceps-em-pe', 'mobilidade', 1),
  ('mobilidade_alongamento-peitoral-porta', 'mobilidade', 14),
  ('mobilidade_circulos-ombro', 'mobilidade', 17),
  ('mobilidade_extensao-toracica-no-rolo', 'mobilidade', 5),
  ('mobilidade_flexor-quadril', 'mobilidade', 7),
  ('mobilidade_gato-camelo', 'mobilidade', 8),
  ('mobilidade_isquiotibiais', 'mobilidade', 9),
  ('mobilidade_mobilidade-de-ombro-com-bastao', 'mobilidade', 3),
  ('mobilidade_quadril-90-90', 'mobilidade', 10),
  ('mobilidade_rotacao-toracica', 'mobilidade', 11),
  ('mobilidade_rotacao-tronco-deitado', 'mobilidade', 16),
  ('mobilidade_tornozelo-parede', 'mobilidade', 12),
  ('mobilidade_wall-slide', 'mobilidade', 13),
  ('ombro_crucifixo-inverso', 'abducao_horizontal_ombro', 11),
  ('ombro_crucifixo-inverso-na-maquina', 'abducao_horizontal_ombro', 9),
  ('ombro_desenvolvimento-arnold', 'empurrar_vertical', 2),
  ('ombro_desenvolvimento-com-halteres', 'empurrar_vertical', 1),
  ('ombro_desenvolvimento-maquina', 'empurrar_vertical', 4),
  ('ombro_desenvolvimento-militar', 'empurrar_vertical', 5),
  ('ombro_elevacao-frontal-com-halteres', 'abducao_ombro', 8),
  ('ombro_elevacao-lateral-com-halteres', 'abducao_ombro', 6),
  ('ombro_elevacao-lateral-na-polia', 'abducao_ombro', 7),
  ('ombro_face-pull-na-polia', 'abducao_horizontal_ombro', 10),
  ('ombro_remada-alta-com-barra', 'puxar_vertical', 3),
  ('panturrilha_panturrilha-em-degrau', 'flexao_plantar', 6),
  ('panturrilha_panturrilha-em-pe-na-maquina', 'flexao_plantar', 1),
  ('panturrilha_panturrilha-no-leg-press', 'flexao_plantar', 3),
  ('panturrilha_panturrilha-no-smith', 'flexao_plantar', 4),
  ('panturrilha_panturrilha-sentado-na-maquina', 'flexao_plantar', 2),
  ('panturrilha_panturrilha-unilateral-com-halter', 'flexao_plantar', 5),
  ('peito_crossover-na-polia-alta', 'aducao_ombro', 11),
  ('peito_crossover-na-polia-baixa', 'aducao_ombro', 12),
  ('peito_crucifixo-halteres', 'aducao_ombro', 13),
  ('peito_crucifixo-inclinado-com-halteres', 'aducao_ombro', 10),
  ('peito_flexao-de-bracos', 'empurrar_horizontal', 5),
  ('peito_flexao-inclinada', 'empurrar_horizontal', 6),
  ('peito_peck-deck', 'aducao_ombro', 14),
  ('peito_supino-declinado', 'empurrar_horizontal', 7),
  ('peito_supino-inclinado-com-barra', 'empurrar_inclinado', 2),
  ('peito_supino-inclinado-com-halteres', 'empurrar_inclinado', 3),
  ('peito_supino-inclinado-no-smith', 'empurrar_inclinado', 4),
  ('peito_supino-maquina', 'empurrar_horizontal', 8),
  ('peito_supino-reto-com-barra', 'empurrar_horizontal', 1),
  ('peito_supino-reto-halteres', 'empurrar_horizontal', 9),
  ('posterior_cadeira-flexora', 'flexao_joelho', 7),
  ('posterior_flexao-nordica', 'flexao_joelho', 9),
  ('posterior_flexora-em-pe-na-maquina', 'flexao_joelho', 8),
  ('posterior_good-morning', 'dobrar_quadril', 5),
  ('posterior_levantamento-terra-romeno-com-barra', 'dobrar_quadril', 3),
  ('posterior_mesa-flexora', 'flexao_joelho', 10),
  ('posterior_stiff-com-barra', 'dobrar_quadril', 1),
  ('posterior_stiff-com-halteres', 'dobrar_quadril', 2),
  ('posterior_terra-romeno-halteres', 'dobrar_quadril', 6),
  ('posterior_terra-unilateral-com-halter', 'dobrar_quadril', 4),
  ('quadriceps_afundo-com-halteres', 'agachar', 3),
  ('quadriceps_agachamento-bulgaro', 'agachar', 7),
  ('quadriceps_agachamento-com-peso-corporal', 'agachar', 4),
  ('quadriceps_agachamento-frontal', 'agachar', 8),
  ('quadriceps_agachamento-goblet', 'agachar', 9),
  ('quadriceps_agachamento-livre-com-barra', 'agachar', 1),
  ('quadriceps_agachamento-smith', 'agachar', 10),
  ('quadriceps_agachamento-sumo', 'agachar', 11),
  ('quadriceps_avanco-no-smith', 'agachar', 6),
  ('quadriceps_cadeira-extensora', 'extensao_joelho', 17),
  ('quadriceps_hack', 'agachar', 12),
  ('quadriceps_leg-press-45', 'agachar', 2),
  ('quadriceps_leg-press-horizontal', 'agachar', 13),
  ('quadriceps_leg-press-unilateral', 'agachar', 5),
  ('quadriceps_passada-caminhando', 'agachar', 14),
  ('quadriceps_sentar-levantar', 'agachar', 15),
  ('quadriceps_step-up', 'agachar', 16),
  ('triceps_coice-halter', 'extensao_cotovelo', 8),
  ('triceps_corda-polia', 'extensao_cotovelo', 9),
  ('triceps_flexao-diamante', 'extensao_cotovelo', 2),
  ('triceps_frances-halter', 'extensao_cotovelo', 10),
  ('triceps_mergulho-banco', 'extensao_cotovelo', 11),
  ('triceps_paralelas', 'extensao_cotovelo', 3),
  ('triceps_supino-fechado', 'empurrar_horizontal', 1),
  ('triceps_triceps-coice-na-polia', 'extensao_cotovelo', 7),
  ('triceps_triceps-na-maquina', 'extensao_cotovelo', 6),
  ('triceps_triceps-na-polia-com-barra-reta', 'extensao_cotovelo', 5),
  ('triceps_triceps-testa-com-barra-w', 'extensao_cotovelo', 4)
) as v(id, pat, rk) where l.id = v.id;

-- índice para o histórico por profissional
create index if not exists workout_plans_professional_idx on public.workout_plans (professional_id, created_at desc);

-- ───────────────────────── Eventos de uso da sugestão
create table if not exists public.workout_suggestion_events (
  id bigint generated always as identity primary key,
  professional_id uuid not null references public.professionals(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  library_id text references public.exercise_library(id) on delete set null,
  from_library_id text references public.exercise_library(id) on delete set null,
  kind text not null check (kind in ('added','added_all','swapped','shown','saved')),
  ms int check (ms is null or ms between 0 and 86400000),
  n int check (n is null or n between 0 and 1000),
  created_at timestamptz not null default now(),
  constraint workout_suggestion_events_saved_ms check (kind <> 'saved' or ms is not null)
);
create index if not exists workout_suggestion_events_clinic_idx on public.workout_suggestion_events (clinic_id, created_at desc);
create index if not exists workout_suggestion_events_prof_idx on public.workout_suggestion_events (professional_id, kind, created_at desc);
alter table public.workout_suggestion_events enable row level security;
revoke all on public.workout_suggestion_events from public, anon, authenticated;
grant select, insert on public.workout_suggestion_events to authenticated;

create or replace function private.my_professional_ids() returns setof uuid language sql stable security definer set search_path = '' as $$
  select pr.id from public.professionals pr where pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active'
$$;
revoke all on function private.my_professional_ids() from public, anon;
grant execute on function private.my_professional_ids() to authenticated;

drop policy if exists workout_suggestion_events_insert on public.workout_suggestion_events;
create policy workout_suggestion_events_insert on public.workout_suggestion_events for insert to authenticated
  with check (exists (select 1 from public.professionals pr where pr.id = professional_id and pr.clinic_id = workout_suggestion_events.clinic_id
                        and pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active'));
drop policy if exists workout_suggestion_events_select on public.workout_suggestion_events;
create policy workout_suggestion_events_select on public.workout_suggestion_events for select to authenticated
  using (exists (select 1 from public.professionals pr where pr.clinic_id = workout_suggestion_events.clinic_id
                   and pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active'));

-- grava um evento para o profissional logado, na clínica do paciente em edição (só quem prescreve treino para ele)
create or replace function public.workout_suggestion_event(
  p_patient_id uuid, p_kind text, p_library_id text default null, p_from_library_id text default null, p_ms int default null, p_n int default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_prof uuid; v_clinic uuid;
begin
  if not private.can_write_discipline(p_patient_id, array['educador_fisico','fisioterapeuta']) then
    raise exception 'forbidden: requires educador_fisico or fisioterapeuta discipline' using errcode = '42501';
  end if;
  v_clinic := private.patient_clinic(p_patient_id);
  select pr.id into v_prof from public.professionals pr
   where pr.profile_id = private.current_profile_id() and pr.clinic_id = v_clinic and coalesce(pr.status, 'active') = 'active' limit 1;
  if v_prof is null then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.workout_suggestion_events (professional_id, clinic_id, library_id, from_library_id, kind, ms, n)
  values (v_prof, v_clinic, (select l.id from public.exercise_library l where l.id = p_library_id), (select l.id from public.exercise_library l where l.id = p_from_library_id), p_kind,
          p_ms, p_n);
end $$;
revoke all on function public.workout_suggestion_event(uuid, text, text, text, int, int) from public, anon;
grant execute on function public.workout_suggestion_event(uuid, text, text, text, int, int) to authenticated;

-- ───────────────────────── Histórico do profissional (90 dias), por grupo
create or replace function public.workout_suggest_history(p_groups text[] default null)
returns table (library_id text, uses bigint) language plpgsql stable security definer set search_path = '' as $$
declare v_ids uuid[];
begin
  if private.current_profile_id() is null then raise exception 'unauthenticated' using errcode = '42501'; end if;
  select array_agg(pr.id) into v_ids from public.professionals pr
   where pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active'
     and exists (select 1 from public.professional_disciplines pd where pd.professional_id = pr.id and pd.discipline in ('educador_fisico','fisioterapeuta'));
  if v_ids is null then raise exception 'forbidden: requires educador_fisico or fisioterapeuta discipline' using errcode = '42501'; end if;
  return query
    select u.lib, sum(u.n)::bigint
      from (
        select e.library_id as lib, 1 as n
          from public.workout_plans wp
          join public.workouts w on w.workout_plan_id = wp.id
          join public.workout_exercises e on e.workout_id = w.id
         where wp.professional_id = any (v_ids) and wp.created_at >= now() - interval '90 days' and e.library_id is not null and coalesce(e.kind, 'forca') = 'forca'
        union all
        select ev.library_id, 1
          from public.workout_suggestion_events ev
         where ev.professional_id = any (v_ids) and ev.kind = 'swapped' and ev.created_at >= now() - interval '90 days' and ev.library_id is not null
      ) u
      join public.exercise_library l on l.id = u.lib and l.active
     where p_groups is null or cardinality(p_groups) = 0 or l.muscle_primary_pt = any (p_groups)
     group by u.lib
     order by sum(u.n) desc, u.lib
     limit 200;
end $$;
revoke all on function public.workout_suggest_history(text[]) from public, anon;
grant execute on function public.workout_suggest_history(text[]) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261209236000', '20261209236000_c2695_sugestao.sql',
  'Quadro #2695 F1.5: sugestão de exercícios pelo nome do treino. muscle_keywords (palavra → grupos PT), exercise_library.swap_pattern e suggest_rank, RPC workout_suggest_history (90 dias), workout_suggestion_events e RPC workout_suggestion_event. Aditiva.',
  'C2695')
on conflict (version) do nothing;
