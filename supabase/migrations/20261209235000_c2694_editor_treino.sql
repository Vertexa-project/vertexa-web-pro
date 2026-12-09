-- =====================================================================================
-- Quadro #2694 · Fase 1 — Editor de treino em duas colunas com biblioteca clicável.
-- Decisão técnica (Hefesto): ESTENDER o que existe. Nada de tabela nova de biblioteca nem de trocar workout_exercises: o app do paciente, o histórico de execução
-- e o mapa de volume já leem exercise_library / workout_exercises.
--   · exercise_library ganha: clinic_id (null = padrão Vertexa; Fase 2 = exercício da clínica), muscle_primary_pt (os 11 grupos PT dos chips, com check),
--     equipment_pt (os 6 chips, com check), default_sets jsonb, default_rest_s, default_rir, is_compound.
--   · Preenche os 80 existentes (grupo e equipamento PT, multiarticular, padrões), acrescenta sinônimos PT/EN e INSERE 74 exercícios novos (sem mídia): ~154 no total.
--   · RLS: leitura continua para authenticated; linha com clinic_id só para a própria clínica (equipe ou paciente dela). Escrita segue só por RPC.
--   · workout_exercises ganha set_plan jsonb (séries por tipo: [{type: warmup|working|last, count, reps, technique?}]) e rir text. sets/reps continuam preenchidos
--     pelo front (sets = válidas + última; reps = a 1ª válida) para o app atual, o histórico e o mapa de volume.
--   · save_workout_plan_v3 (mesma assinatura) grava set_plan, rir e library_id por posição. NÃO mexe em save_workout_plan_v2 (é do #2693).
-- ADITIVA e IDEMPOTENTE. NÃO APLICAR sem ordem.
-- Reversão: create or replace save_workout_plan_v3 pela definição de 20261209140000; alter table workout_exercises drop column set_plan, rir;
--   delete from exercise_library where id in (select unnest(<ids novos>)) -- os 74 ids estão em docs/biblioteca/exercicios-novos-c2694.md;
--   drop policy exercise_library_read + recriar "using (active)"; drop function private.exercise_library_visible(uuid);
--   alter table exercise_library drop column clinic_id, muscle_primary_pt, equipment_pt, default_sets, default_rest_s, default_rir, is_compound.
-- =====================================================================================

alter table public.exercise_library
  add column if not exists clinic_id uuid references public.clinics(id) on delete cascade,
  add column if not exists muscle_primary_pt text,
  add column if not exists equipment_pt text,
  add column if not exists default_sets jsonb,
  add column if not exists default_rest_s int,
  add column if not exists default_rir text,
  add column if not exists is_compound boolean not null default false;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'exercise_library_muscle_pt_chk') then
    alter table public.exercise_library add constraint exercise_library_muscle_pt_chk check (muscle_primary_pt is null or muscle_primary_pt in ('Peito','Costas','Ombro','Bíceps','Tríceps','Quadríceps','Posterior','Glúteo','Panturrilha','Core','Mobilidade'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'exercise_library_equipment_pt_chk') then
    alter table public.exercise_library add constraint exercise_library_equipment_pt_chk check (equipment_pt is null or equipment_pt in ('Máquina','Halter','Barra','Polia','Peso corporal','Elástico'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'exercise_library_default_sets_chk') then
    alter table public.exercise_library add constraint exercise_library_default_sets_chk check (default_sets is null or (jsonb_typeof(default_sets) = 'array' and jsonb_array_length(default_sets) <= 8));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'exercise_library_default_rest_chk') then
    alter table public.exercise_library add constraint exercise_library_default_rest_chk check (default_rest_s is null or default_rest_s between 0 and 1800);
  end if;
end $$;
create index if not exists exercise_library_clinic_idx on public.exercise_library (clinic_id) where clinic_id is not null;

-- ───────────────────────── RLS: padrão Vertexa (clinic_id nulo) para todos; exercício da clínica só para a equipe e os pacientes dela (Fase 2 usa; a regra já vale)
create or replace function private.exercise_library_visible(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_clinic is null
      or exists (select 1 from public.professionals pr where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active')
      or exists (select 1 from public.patients pt where pt.clinic_id = p_clinic and pt.profile_id = private.current_profile_id())
$$;
revoke all on function private.exercise_library_visible(uuid) from public, anon;
grant execute on function private.exercise_library_visible(uuid) to authenticated;
drop policy if exists exercise_library_read on public.exercise_library;
create policy exercise_library_read on public.exercise_library for select to authenticated
  using (active and (clinic_id is null or private.exercise_library_visible(clinic_id)));


-- ───────────────────────── Os 80 existentes: grupo e equipamento PT, multiarticular, padrões de série (conferidos caso a caso; ver docs/biblioteca)
update public.exercise_library l set muscle_primary_pt = v.g, equipment_pt = v.e, is_compound = v.c, default_sets = v.ds, default_rest_s = v.rest, default_rir = v.rir
from (values
  ('abdutores_cadeira-abdutora', 'Glúteo'::text, 'Máquina'::text, false, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60::int, '1-2'::text),
  ('biceps_rosca-alternada', 'Bíceps'::text, 'Halter'::text, false, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60::int, '1-2'::text),
  ('biceps_rosca-concentrada', 'Bíceps'::text, 'Halter'::text, false, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60::int, '1-2'::text),
  ('biceps_rosca-polia', 'Bíceps'::text, 'Polia'::text, false, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60::int, '1-2'::text),
  ('biceps_rosca-scott', 'Bíceps'::text, 'Barra'::text, false, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60::int, '1-2'::text),
  ('cardio_bicicleta', null::text, null::text, false, null, null::int, null::text),
  ('cardio_burpee', null::text, null::text, false, null, null::int, null::text),
  ('cardio_caminhada-esteira', null::text, null::text, false, null, null::int, null::text),
  ('cardio_eliptico', null::text, null::text, false, null, null::int, null::text),
  ('cardio_escalador', null::text, null::text, false, null, null::int, null::text),
  ('cardio_marcha-estacionaria', null::text, null::text, false, null, null::int, null::text),
  ('cardio_polichinelo', null::text, null::text, false, null, null::int, null::text),
  ('cardio_remo-ergometro', null::text, null::text, false, null, null::int, null::text),
  ('core_abdominal-crunch', 'Core'::text, 'Peso corporal'::text, false, '[{"type":"working","count":3,"reps":"12-20"}]'::jsonb, 60::int, '1-2'::text),
  ('core_crunch-polia', 'Core'::text, 'Polia'::text, false, '[{"type":"working","count":3,"reps":"12-20"}]'::jsonb, 60::int, '1-2'::text),
  ('core_dead-bug', 'Core'::text, 'Peso corporal'::text, false, null, null::int, null::text),
  ('core_elevacao-pernas', 'Core'::text, 'Peso corporal'::text, false, '[{"type":"working","count":3,"reps":"12-20"}]'::jsonb, 60::int, '1-2'::text),
  ('core_pallof-press', 'Core'::text, 'Polia'::text, false, null, null::int, null::text),
  ('core_perdigueiro', 'Core'::text, 'Peso corporal'::text, false, null, null::int, null::text),
  ('core_prancha-frontal', 'Core'::text, 'Peso corporal'::text, false, null, null::int, null::text),
  ('core_prancha-lateral', 'Core'::text, 'Peso corporal'::text, false, null, null::int, null::text),
  ('core_prancha-toque-ombro', 'Core'::text, 'Peso corporal'::text, false, null, null::int, null::text),
  ('costas_barra-fixa-assistida', 'Costas'::text, 'Máquina'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('costas_barra-fixa-pronada', 'Costas'::text, 'Peso corporal'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('costas_barra-fixa-supinada', 'Costas'::text, 'Peso corporal'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('costas_hiperextensao-45', 'Costas'::text, 'Peso corporal'::text, false, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60::int, '1-2'::text),
  ('costas_levantamento-terra', 'Costas'::text, 'Barra'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('costas_pulldown-bracos-estendidos', 'Costas'::text, 'Polia'::text, false, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60::int, '1-2'::text),
  ('costas_puxada-neutra', 'Costas'::text, 'Polia'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('costas_remada-baixa-polia', 'Costas'::text, 'Polia'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('costas_remada-cavalinho', 'Costas'::text, 'Barra'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('costas_remada-maquina', 'Costas'::text, 'Máquina'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('costas_terra-sumo', 'Costas'::text, 'Barra'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('elastico_caminhada-lateral', 'Glúteo'::text, 'Elástico'::text, false, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60::int, '1-2'::text),
  ('elastico_remada', 'Costas'::text, 'Elástico'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('elastico_rosca', 'Bíceps'::text, 'Elástico'::text, false, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60::int, '1-2'::text),
  ('equilibrio_apoio-unipodal', 'Mobilidade'::text, 'Peso corporal'::text, false, null, null::int, null::text),
  ('equilibrio_caminhada-calcanhar-ponta', 'Mobilidade'::text, 'Peso corporal'::text, false, null, null::int, null::text),
  ('funcional_kettlebell-swing', 'Glúteo'::text, 'Halter'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('gluteo_abducao-deitado', 'Glúteo'::text, 'Peso corporal'::text, false, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60::int, '1-2'::text),
  ('gluteo_elevacao-pelvica-barra', 'Glúteo'::text, 'Barra'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('mobilidade_flexor-quadril', 'Mobilidade'::text, 'Peso corporal'::text, false, null, null::int, null::text),
  ('mobilidade_gato-camelo', 'Mobilidade'::text, 'Peso corporal'::text, false, null, null::int, null::text),
  ('mobilidade_isquiotibiais', 'Mobilidade'::text, 'Peso corporal'::text, false, null, null::int, null::text),
  ('mobilidade_quadril-90-90', 'Mobilidade'::text, 'Peso corporal'::text, false, null, null::int, null::text),
  ('mobilidade_rotacao-toracica', 'Mobilidade'::text, 'Peso corporal'::text, false, null, null::int, null::text),
  ('mobilidade_tornozelo-parede', 'Mobilidade'::text, 'Peso corporal'::text, false, null, null::int, null::text),
  ('mobilidade_wall-slide', 'Mobilidade'::text, 'Peso corporal'::text, false, null, null::int, null::text),
  ('mobilidade_alongamento-peitoral-porta', 'Mobilidade'::text, 'Peso corporal'::text, false, null, null::int, null::text),
  ('mobilidade_agachamento-profundo', 'Mobilidade'::text, 'Peso corporal'::text, false, null, null::int, null::text),
  ('mobilidade_rotacao-tronco-deitado', 'Mobilidade'::text, 'Peso corporal'::text, false, null, null::int, null::text),
  ('mobilidade_circulos-ombro', 'Mobilidade'::text, 'Peso corporal'::text, false, null, null::int, null::text),
  ('ombro_crucifixo-inverso', 'Ombro'::text, 'Halter'::text, false, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60::int, '1-2'::text),
  ('ombro_desenvolvimento-maquina', 'Ombro'::text, 'Máquina'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('ombro_desenvolvimento-militar', 'Ombro'::text, 'Barra'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('peito_crucifixo-halteres', 'Peito'::text, 'Halter'::text, false, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60::int, '1-2'::text),
  ('peito_flexao-inclinada', 'Peito'::text, 'Peso corporal'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('peito_peck-deck', 'Peito'::text, 'Máquina'::text, false, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60::int, '1-2'::text),
  ('peito_supino-declinado', 'Peito'::text, 'Barra'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('peito_supino-maquina', 'Peito'::text, 'Máquina'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('peito_supino-reto-halteres', 'Peito'::text, 'Halter'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('posterior_flexao-nordica', 'Posterior'::text, 'Peso corporal'::text, false, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60::int, '1-2'::text),
  ('posterior_good-morning', 'Posterior'::text, 'Barra'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('posterior_mesa-flexora', 'Posterior'::text, 'Máquina'::text, false, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60::int, '1-2'::text),
  ('posterior_terra-romeno-halteres', 'Posterior'::text, 'Halter'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('quadriceps_agachamento-bulgaro', 'Quadríceps'::text, 'Halter'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('quadriceps_agachamento-frontal', 'Quadríceps'::text, 'Barra'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('quadriceps_agachamento-goblet', 'Quadríceps'::text, 'Halter'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('quadriceps_agachamento-smith', 'Quadríceps'::text, 'Máquina'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('quadriceps_agachamento-sumo', 'Quadríceps'::text, 'Halter'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('quadriceps_hack', 'Quadríceps'::text, 'Máquina'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('quadriceps_leg-press-horizontal', 'Quadríceps'::text, 'Máquina'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('quadriceps_passada-caminhando', 'Quadríceps'::text, 'Halter'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('quadriceps_sentar-levantar', 'Quadríceps'::text, 'Peso corporal'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('quadriceps_step-up', 'Quadríceps'::text, 'Peso corporal'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text),
  ('triceps_coice-halter', 'Tríceps'::text, 'Halter'::text, false, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60::int, '1-2'::text),
  ('triceps_corda-polia', 'Tríceps'::text, 'Polia'::text, false, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60::int, '1-2'::text),
  ('triceps_frances-halter', 'Tríceps'::text, 'Halter'::text, false, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60::int, '1-2'::text),
  ('triceps_mergulho-banco', 'Tríceps'::text, 'Peso corporal'::text, false, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60::int, '1-2'::text),
  ('triceps_paralelas', 'Tríceps'::text, 'Peso corporal'::text, true, '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90::int, '1-2'::text)
) as v(id, g, e, c, ds, rest, rir) where l.id = v.id;

-- ───────────────────────── Sinônimos PT/EN nos existentes (soma, sem repetir)
update public.exercise_library l set aliases = (select coalesce(array_agg(distinct a), '{}') from unnest(l.aliases || v.extra) as a)
from (values
  ('quadriceps_leg-press-horizontal', array['leg press','leg','leg press 180']::text[]),
  ('posterior_mesa-flexora', array['leg curl','flexora deitada','flexora']::text[]),
  ('costas_puxada-neutra', array['pulldown','puxada','pulley','puxada triangulo']::text[]),
  ('costas_pulldown-bracos-estendidos', array['straight arm pulldown','pulldown']::text[]),
  ('costas_remada-baixa-polia', array['seated row','remada sentada','remada baixa']::text[]),
  ('costas_remada-maquina', array['seated row machine','remada sentada maquina']::text[]),
  ('costas_levantamento-terra', array['deadlift','terra']::text[]),
  ('costas_terra-sumo', array['sumo deadlift']::text[]),
  ('costas_barra-fixa-pronada', array['pull up','barra fixa']::text[]),
  ('costas_barra-fixa-supinada', array['chin up','barra supinada']::text[]),
  ('costas_barra-fixa-assistida', array['assisted pull up','graviton']::text[]),
  ('costas_hiperextensao-45', array['back extension','extensao lombar']::text[]),
  ('costas_remada-cavalinho', array['t-bar row','t bar']::text[]),
  ('posterior_terra-romeno-halteres', array['stiff','romanian deadlift','rdl']::text[]),
  ('posterior_good-morning', array['bom dia']::text[]),
  ('posterior_flexao-nordica', array['nordic curl']::text[]),
  ('quadriceps_hack', array['hack squat']::text[]),
  ('quadriceps_agachamento-smith', array['smith squat']::text[]),
  ('quadriceps_agachamento-frontal', array['front squat']::text[]),
  ('quadriceps_agachamento-bulgaro', array['bulgarian split squat','split squat']::text[]),
  ('quadriceps_agachamento-goblet', array['goblet squat']::text[]),
  ('quadriceps_passada-caminhando', array['walking lunge','passada','avanco caminhando']::text[]),
  ('quadriceps_step-up', array['subida no banco','step up']::text[]),
  ('peito_supino-reto-halteres', array['dumbbell bench press','supino reto','supino halter']::text[]),
  ('peito_crucifixo-halteres', array['dumbbell fly','fly']::text[]),
  ('peito_peck-deck', array['fly maquina','pec deck']::text[]),
  ('peito_supino-declinado', array['decline bench press']::text[]),
  ('peito_supino-maquina', array['chest press','chest press maquina']::text[]),
  ('peito_flexao-inclinada', array['incline push up']::text[]),
  ('ombro_desenvolvimento-militar', array['overhead press','military press','desenvolvimento barra']::text[]),
  ('ombro_desenvolvimento-maquina', array['shoulder press machine']::text[]),
  ('ombro_crucifixo-inverso', array['reverse fly halter','posterior de ombro']::text[]),
  ('biceps_rosca-scott', array['preacher curl','rosca banco scott']::text[]),
  ('biceps_rosca-alternada', array['alternating curl','rosca halter']::text[]),
  ('biceps_rosca-concentrada', array['concentration curl']::text[]),
  ('biceps_rosca-polia', array['cable curl','rosca cabo']::text[]),
  ('triceps_corda-polia', array['rope pushdown','triceps pulley corda','pulley']::text[]),
  ('triceps_frances-halter', array['overhead triceps extension','triceps frances']::text[]),
  ('triceps_coice-halter', array['kickback','triceps kickback']::text[]),
  ('triceps_mergulho-banco', array['bench dip','triceps banco']::text[]),
  ('triceps_paralelas', array['dips','mergulho']::text[]),
  ('gluteo_elevacao-pelvica-barra', array['hip thrust','hip thrust barra','ponte']::text[]),
  ('gluteo_abducao-deitado', array['side lying hip abduction']::text[]),
  ('abdutores_cadeira-abdutora', array['abduction machine','abdutor']::text[]),
  ('funcional_kettlebell-swing', array['kb swing']::text[]),
  ('core_prancha-frontal', array['plank','prancha']::text[]),
  ('core_prancha-lateral', array['side plank']::text[]),
  ('core_abdominal-crunch', array['crunch','abdominal']::text[]),
  ('core_elevacao-pernas', array['leg raise','abdominal infra']::text[]),
  ('core_dead-bug', array['inseto morto']::text[]),
  ('core_crunch-polia', array['cable crunch']::text[])
) as v(id, extra) where l.id = v.id;

-- ───────────────────────── 74 exercícios novos (sem mídia; miniatura neutra no editor)
insert into public.exercise_library (id, name, group_key, group_label, group_order, sort_order, aliases, media_webp, media_gif, media_mp4,
  modality, primary_muscle, secondary_muscles, equipment, movement_pattern, mobility_regions, muscle_groups,
  muscle_primary_pt, equipment_pt, default_sets, default_rest_s, default_rir, is_compound)
values
  ('peito_supino-reto-com-barra', 'Supino reto com barra', 'peito', 'Peito', 11, 205, array['bench press','supino reto','supino barra']::text[], null, null, null, 'forca', 'chest', array['triceps','shoulders']::text[], 'barra', 'empurrar_horizontal', '{}'::text[], array['chest','triceps','shoulders']::text[], 'Peito', 'Barra', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('peito_supino-inclinado-com-barra', 'Supino inclinado com barra', 'peito', 'Peito', 11, 206, array['incline bench press','supino inclinado']::text[], null, null, null, 'forca', 'chest', array['triceps','shoulders']::text[], 'barra', 'empurrar_horizontal', '{}'::text[], array['chest','triceps','shoulders']::text[], 'Peito', 'Barra', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('peito_supino-inclinado-com-halteres', 'Supino inclinado com halteres', 'peito', 'Peito', 11, 207, array['incline dumbbell press','supino inclinado halter']::text[], null, null, null, 'forca', 'chest', array['triceps','shoulders']::text[], 'halteres', 'empurrar_horizontal', '{}'::text[], array['chest','triceps','shoulders']::text[], 'Peito', 'Halter', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('peito_supino-inclinado-no-smith', 'Supino inclinado no Smith', 'peito', 'Peito', 11, 208, array['incline smith press','supino inclinado smith']::text[], null, null, null, 'forca', 'chest', array['triceps','shoulders']::text[], 'smith', 'empurrar_horizontal', '{}'::text[], array['chest','triceps','shoulders']::text[], 'Peito', 'Máquina', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('peito_crucifixo-inclinado-com-halteres', 'Crucifixo inclinado com halteres', 'peito', 'Peito', 11, 209, array['incline fly','crucifixo inclinado']::text[], null, null, null, 'forca', 'chest', '{}'::text[], 'halteres', 'isolador', '{}'::text[], array['chest']::text[], 'Peito', 'Halter', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('peito_crossover-na-polia-alta', 'Crossover na polia alta', 'peito', 'Peito', 11, 210, array['cross over','crossover','cable fly']::text[], null, null, null, 'forca', 'chest', '{}'::text[], 'polia', 'isolador', '{}'::text[], array['chest']::text[], 'Peito', 'Polia', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('peito_crossover-na-polia-baixa', 'Crossover na polia baixa', 'peito', 'Peito', 11, 211, array['cross over baixo','low cable fly']::text[], null, null, null, 'forca', 'chest', '{}'::text[], 'polia', 'isolador', '{}'::text[], array['chest']::text[], 'Peito', 'Polia', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('peito_flexao-de-bracos', 'Flexão de braços', 'peito', 'Peito', 11, 212, array['push up','flexao no solo','apoio']::text[], null, null, null, 'forca', 'chest', array['triceps','shoulders']::text[], 'peso_corporal', 'empurrar_horizontal', '{}'::text[], array['chest','triceps','shoulders']::text[], 'Peito', 'Peso corporal', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('costas_puxada-frontal-aberta-na-polia', 'Puxada frontal aberta na polia', 'costas', 'Costas', 4, 213, array['lat pulldown','puxada','puxada frente','pulley frente','pulldown']::text[], null, null, null, 'forca', 'lats', array['biceps']::text[], 'polia', 'puxar_vertical', '{}'::text[], array['lats','biceps']::text[], 'Costas', 'Polia', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('costas_puxada-com-triangulo-na-polia', 'Puxada com triângulo na polia', 'costas', 'Costas', 4, 214, array['puxada triangulo','pulldown triangulo']::text[], null, null, null, 'forca', 'lats', array['biceps']::text[], 'polia', 'puxar_vertical', '{}'::text[], array['lats','biceps']::text[], 'Costas', 'Polia', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('costas_puxada-supinada-na-polia', 'Puxada supinada na polia', 'costas', 'Costas', 4, 215, array['puxada fechada','reverse grip pulldown']::text[], null, null, null, 'forca', 'lats', array['biceps']::text[], 'polia', 'puxar_vertical', '{}'::text[], array['lats','biceps']::text[], 'Costas', 'Polia', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('costas_remada-curvada-com-barra', 'Remada curvada com barra', 'costas', 'Costas', 4, 216, array['bent over row','remada curvada']::text[], null, null, null, 'forca', 'lats', array['biceps']::text[], 'barra', 'puxar_horizontal', '{}'::text[], array['lats','biceps']::text[], 'Costas', 'Barra', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('costas_remada-unilateral-com-halter', 'Remada unilateral com halter', 'costas', 'Costas', 4, 217, array['serrote','remada serrote','one arm row','remada unilateral']::text[], null, null, null, 'forca', 'lats', array['biceps']::text[], 'halteres', 'puxar_horizontal', '{}'::text[], array['lats','biceps']::text[], 'Costas', 'Halter', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('costas_remada-articulada-na-maquina', 'Remada articulada na máquina', 'costas', 'Costas', 4, 218, array['remada maquina articulada','chest supported row','remada articulada']::text[], null, null, null, 'forca', 'lats', array['biceps']::text[], 'maquina', 'puxar_horizontal', '{}'::text[], array['lats','biceps']::text[], 'Costas', 'Máquina', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('costas_remada-no-smith', 'Remada no Smith', 'costas', 'Costas', 4, 219, array['smith row','remada smith']::text[], null, null, null, 'forca', 'lats', array['biceps']::text[], 'smith', 'puxar_horizontal', '{}'::text[], array['lats','biceps']::text[], 'Costas', 'Máquina', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('costas_pulldown-com-corda-na-polia', 'Pulldown com corda na polia', 'costas', 'Costas', 4, 220, array['pulldown corda','straight arm pulldown corda']::text[], null, null, null, 'forca', 'lats', '{}'::text[], 'polia', 'puxar_vertical', '{}'::text[], array['lats']::text[], 'Costas', 'Polia', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('costas_encolhimento-com-halteres', 'Encolhimento com halteres', 'costas', 'Costas', 4, 221, array['shrug','trapezio','encolhimento de ombros']::text[], null, null, null, 'forca', 'traps', '{}'::text[], 'halteres', 'puxar_vertical', '{}'::text[], array['traps']::text[], 'Costas', 'Halter', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('ombro_desenvolvimento-com-halteres', 'Desenvolvimento com halteres', 'ombro', 'Ombro', 10, 222, array['dumbbell shoulder press','desenvolvimento halter','shoulder press']::text[], null, null, null, 'forca', 'shoulders', array['triceps']::text[], 'halteres', 'empurrar_vertical', '{}'::text[], array['shoulders','triceps']::text[], 'Ombro', 'Halter', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('ombro_desenvolvimento-arnold', 'Desenvolvimento Arnold', 'ombro', 'Ombro', 10, 223, array['arnold press']::text[], null, null, null, 'forca', 'shoulders', array['triceps']::text[], 'halteres', 'empurrar_vertical', '{}'::text[], array['shoulders','triceps']::text[], 'Ombro', 'Halter', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('ombro_elevacao-lateral-com-halteres', 'Elevação lateral com halteres', 'ombro', 'Ombro', 10, 224, array['lateral raise','elevacao lateral']::text[], null, null, null, 'forca', 'shoulders', '{}'::text[], 'halteres', 'isolador', '{}'::text[], array['shoulders']::text[], 'Ombro', 'Halter', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('ombro_elevacao-lateral-na-polia', 'Elevação lateral na polia', 'ombro', 'Ombro', 10, 225, array['cable lateral raise','elevacao lateral polia']::text[], null, null, null, 'forca', 'shoulders', '{}'::text[], 'polia', 'isolador', '{}'::text[], array['shoulders']::text[], 'Ombro', 'Polia', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('ombro_elevacao-frontal-com-halteres', 'Elevação frontal com halteres', 'ombro', 'Ombro', 10, 226, array['front raise','elevacao frontal']::text[], null, null, null, 'forca', 'shoulders', '{}'::text[], 'halteres', 'isolador', '{}'::text[], array['shoulders']::text[], 'Ombro', 'Halter', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('ombro_crucifixo-inverso-na-maquina', 'Crucifixo inverso na máquina', 'ombro', 'Ombro', 10, 227, array['reverse fly','peck deck inverso','crucifixo inverso maquina']::text[], null, null, null, 'forca', 'shoulders', '{}'::text[], 'maquina', 'isolador', '{}'::text[], array['shoulders']::text[], 'Ombro', 'Máquina', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('ombro_remada-alta-com-barra', 'Remada alta com barra', 'ombro', 'Ombro', 10, 228, array['upright row','remada alta']::text[], null, null, null, 'forca', 'shoulders', array['triceps']::text[], 'barra', 'puxar_vertical', '{}'::text[], array['shoulders','triceps']::text[], 'Ombro', 'Barra', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('ombro_face-pull-na-polia', 'Face pull na polia', 'ombro', 'Ombro', 10, 229, array['face pull','puxada para o rosto']::text[], null, null, null, 'forca', 'shoulders', '{}'::text[], 'polia', 'isolador', '{}'::text[], array['shoulders']::text[], 'Ombro', 'Polia', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('biceps_rosca-direta-com-barra', 'Rosca direta com barra', 'biceps', 'Bíceps', 1, 230, array['barbell curl','rosca direta','rosca barra']::text[], null, null, null, 'forca', 'biceps', '{}'::text[], 'barra', 'isolador', '{}'::text[], array['biceps']::text[], 'Bíceps', 'Barra', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('biceps_rosca-direta-com-barra-w', 'Rosca direta com barra W', 'biceps', 'Bíceps', 1, 231, array['ez bar curl','rosca barra w','rosca w']::text[], null, null, null, 'forca', 'biceps', '{}'::text[], 'barra', 'isolador', '{}'::text[], array['biceps']::text[], 'Bíceps', 'Barra', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('biceps_rosca-martelo-com-halteres', 'Rosca martelo com halteres', 'biceps', 'Bíceps', 1, 232, array['hammer curl','rosca martelo']::text[], null, null, null, 'forca', 'biceps', '{}'::text[], 'halteres', 'isolador', '{}'::text[], array['biceps']::text[], 'Bíceps', 'Halter', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('biceps_rosca-inclinada-com-halteres', 'Rosca inclinada com halteres', 'biceps', 'Bíceps', 1, 233, array['incline curl','rosca inclinada']::text[], null, null, null, 'forca', 'biceps', '{}'::text[], 'halteres', 'isolador', '{}'::text[], array['biceps']::text[], 'Bíceps', 'Halter', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('biceps_rosca-na-maquina', 'Rosca na máquina', 'biceps', 'Bíceps', 1, 234, array['biceps machine','rosca maquina']::text[], null, null, null, 'forca', 'biceps', '{}'::text[], 'maquina', 'isolador', '{}'::text[], array['biceps']::text[], 'Bíceps', 'Máquina', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('biceps_rosca-martelo-na-corda', 'Rosca martelo na corda', 'biceps', 'Bíceps', 1, 235, array['rosca martelo corda','rope hammer curl']::text[], null, null, null, 'forca', 'biceps', '{}'::text[], 'polia', 'isolador', '{}'::text[], array['biceps']::text[], 'Bíceps', 'Polia', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('triceps_triceps-testa-com-barra-w', 'Tríceps testa com barra W', 'triceps', 'Tríceps', 14, 236, array['skull crusher','triceps testa','french press']::text[], null, null, null, 'forca', 'triceps', '{}'::text[], 'barra', 'isolador', '{}'::text[], array['triceps']::text[], 'Tríceps', 'Barra', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('triceps_triceps-na-polia-com-barra-reta', 'Tríceps na polia com barra reta', 'triceps', 'Tríceps', 14, 237, array['triceps pulley','pushdown','triceps barra reta']::text[], null, null, null, 'forca', 'triceps', '{}'::text[], 'polia', 'isolador', '{}'::text[], array['triceps']::text[], 'Tríceps', 'Polia', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('triceps_supino-fechado', 'Supino fechado', 'triceps', 'Tríceps', 14, 238, array['close grip bench press','supino pegada fechada']::text[], null, null, null, 'forca', 'triceps', array['chest','shoulders']::text[], 'barra', 'empurrar_horizontal', '{}'::text[], array['triceps','chest','shoulders']::text[], 'Tríceps', 'Barra', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('triceps_triceps-na-maquina', 'Tríceps na máquina', 'triceps', 'Tríceps', 14, 239, array['triceps machine','triceps maquina']::text[], null, null, null, 'forca', 'triceps', '{}'::text[], 'maquina', 'isolador', '{}'::text[], array['triceps']::text[], 'Tríceps', 'Máquina', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('triceps_triceps-coice-na-polia', 'Tríceps coice na polia', 'triceps', 'Tríceps', 14, 240, array['triceps kickback polia','coice polia']::text[], null, null, null, 'forca', 'triceps', '{}'::text[], 'polia', 'isolador', '{}'::text[], array['triceps']::text[], 'Tríceps', 'Polia', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('triceps_flexao-diamante', 'Flexão diamante', 'triceps', 'Tríceps', 14, 241, array['diamond push up','flexao fechada']::text[], null, null, null, 'forca', 'triceps', array['chest']::text[], 'peso_corporal', 'isolador', '{}'::text[], array['triceps','chest']::text[], 'Tríceps', 'Peso corporal', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('quadriceps_agachamento-livre-com-barra', 'Agachamento livre com barra', 'quadriceps', 'Quadríceps', 13, 242, array['back squat','agachamento livre','agachamento barra','squat']::text[], null, null, null, 'forca', 'quadriceps', array['glutes']::text[], 'barra', 'agachar', '{}'::text[], array['quadriceps','glutes']::text[], 'Quadríceps', 'Barra', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('quadriceps_leg-press-45', 'Leg press 45°', 'quadriceps', 'Quadríceps', 13, 243, array['leg press','leg press 45','leg']::text[], null, null, null, 'forca', 'quadriceps', array['glutes']::text[], 'maquina', 'agachar', '{}'::text[], array['quadriceps','glutes']::text[], 'Quadríceps', 'Máquina', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('quadriceps_cadeira-extensora', 'Cadeira extensora', 'quadriceps', 'Quadríceps', 13, 244, array['leg extension','extensora','extensao de joelho']::text[], null, null, null, 'forca', 'quadriceps', '{}'::text[], 'maquina', 'isolador', '{}'::text[], array['quadriceps']::text[], 'Quadríceps', 'Máquina', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('quadriceps_afundo-com-halteres', 'Afundo com halteres', 'quadriceps', 'Quadríceps', 13, 245, array['lunge','avanco','passada estatica','afundo']::text[], null, null, null, 'forca', 'quadriceps', array['glutes','hamstrings']::text[], 'halteres', 'agachar', '{}'::text[], array['quadriceps','glutes','hamstrings']::text[], 'Quadríceps', 'Halter', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('quadriceps_agachamento-com-peso-corporal', 'Agachamento com peso corporal', 'quadriceps', 'Quadríceps', 13, 246, array['air squat','agachamento livre sem peso','agachamento']::text[], null, null, null, 'forca', 'quadriceps', array['glutes']::text[], 'peso_corporal', 'agachar', '{}'::text[], array['quadriceps','glutes']::text[], 'Quadríceps', 'Peso corporal', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('quadriceps_leg-press-unilateral', 'Leg press unilateral', 'quadriceps', 'Quadríceps', 13, 247, array['leg press uma perna','single leg press']::text[], null, null, null, 'forca', 'quadriceps', array['glutes']::text[], 'maquina', 'agachar', '{}'::text[], array['quadriceps','glutes']::text[], 'Quadríceps', 'Máquina', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('quadriceps_avanco-no-smith', 'Avanço no Smith', 'quadriceps', 'Quadríceps', 13, 248, array['smith lunge','afundo smith']::text[], null, null, null, 'forca', 'quadriceps', array['glutes']::text[], 'smith', 'agachar', '{}'::text[], array['quadriceps','glutes']::text[], 'Quadríceps', 'Máquina', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('posterior_stiff-com-barra', 'Stiff com barra', 'posterior', 'Posterior', 12, 249, array['romanian deadlift','stiff','terra romeno barra','rdl']::text[], null, null, null, 'forca', 'hamstrings', array['glutes','lower_back']::text[], 'barra', 'dobradica_quadril', '{}'::text[], array['hamstrings','glutes','lower_back']::text[], 'Posterior', 'Barra', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('posterior_stiff-com-halteres', 'Stiff com halteres', 'posterior', 'Posterior', 12, 250, array['stiff halter','dumbbell rdl']::text[], null, null, null, 'forca', 'hamstrings', array['glutes','lower_back']::text[], 'halteres', 'dobradica_quadril', '{}'::text[], array['hamstrings','glutes','lower_back']::text[], 'Posterior', 'Halter', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('posterior_cadeira-flexora', 'Cadeira flexora', 'posterior', 'Posterior', 12, 251, array['leg curl sentado','seated leg curl','flexora sentada','flexora']::text[], null, null, null, 'forca', 'hamstrings', '{}'::text[], 'maquina', 'isolador', '{}'::text[], array['hamstrings']::text[], 'Posterior', 'Máquina', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('posterior_flexora-em-pe-na-maquina', 'Flexora em pé na máquina', 'posterior', 'Posterior', 12, 252, array['standing leg curl','flexora unilateral','leg curl em pe']::text[], null, null, null, 'forca', 'hamstrings', '{}'::text[], 'maquina', 'isolador', '{}'::text[], array['hamstrings']::text[], 'Posterior', 'Máquina', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('posterior_levantamento-terra-romeno-com-barra', 'Levantamento terra romeno com barra', 'posterior', 'Posterior', 12, 253, array['terra romeno','levantamento romeno']::text[], null, null, null, 'forca', 'hamstrings', array['glutes','lower_back']::text[], 'barra', 'dobradica_quadril', '{}'::text[], array['hamstrings','glutes','lower_back']::text[], 'Posterior', 'Barra', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('posterior_terra-unilateral-com-halter', 'Terra unilateral com halter', 'posterior', 'Posterior', 12, 254, array['single leg rdl','stiff unilateral']::text[], null, null, null, 'forca', 'hamstrings', array['glutes','lower_back']::text[], 'halteres', 'dobradica_quadril', '{}'::text[], array['hamstrings','glutes','lower_back']::text[], 'Posterior', 'Halter', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('gluteo_elevacao-pelvica-no-banco', 'Elevação pélvica no banco', 'gluteo', 'Glúteo', 8, 255, array['hip thrust','ponte no banco','elevacao pelvica']::text[], null, null, null, 'forca', 'glutes', array['hamstrings']::text[], 'peso_corporal', 'dobradica_quadril', '{}'::text[], array['glutes','hamstrings']::text[], 'Glúteo', 'Peso corporal', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('gluteo_elevacao-pelvica-unilateral', 'Elevação pélvica unilateral', 'gluteo', 'Glúteo', 8, 256, array['hip thrust unilateral','single leg hip thrust']::text[], null, null, null, 'forca', 'glutes', array['hamstrings']::text[], 'peso_corporal', 'dobradica_quadril', '{}'::text[], array['glutes','hamstrings']::text[], 'Glúteo', 'Peso corporal', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('gluteo_elevacao-pelvica-na-maquina', 'Elevação pélvica na máquina', 'gluteo', 'Glúteo', 8, 257, array['hip thrust maquina','glute bridge machine']::text[], null, null, null, 'forca', 'glutes', array['hamstrings']::text[], 'maquina', 'dobradica_quadril', '{}'::text[], array['glutes','hamstrings']::text[], 'Glúteo', 'Máquina', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true),
  ('gluteo_gluteo-na-polia-coice', 'Glúteo na polia (coice)', 'gluteo', 'Glúteo', 8, 258, array['cable kickback','coice polia','gluteo polia','glute kickback']::text[], null, null, null, 'forca', 'glutes', '{}'::text[], 'polia', 'dobradica_quadril', '{}'::text[], array['glutes']::text[], 'Glúteo', 'Polia', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('gluteo_extensao-de-quadril-na-maquina', 'Extensão de quadril na máquina', 'gluteo', 'Glúteo', 8, 259, array['glute kickback machine','coice maquina','gluteo maquina']::text[], null, null, null, 'forca', 'glutes', '{}'::text[], 'maquina', 'dobradica_quadril', '{}'::text[], array['glutes']::text[], 'Glúteo', 'Máquina', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('gluteo_abducao-de-quadril-na-polia', 'Abdução de quadril na polia', 'gluteo', 'Glúteo', 8, 260, array['abducao polia','cable hip abduction']::text[], null, null, null, 'forca', 'glutes', '{}'::text[], 'polia', 'isolador', '{}'::text[], array['glutes']::text[], 'Glúteo', 'Polia', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('gluteo_ponte-de-gluteo-com-elastico', 'Ponte de glúteo com elástico', 'gluteo', 'Glúteo', 8, 261, array['glute bridge elastico','ponte com mini band']::text[], null, null, null, 'forca', 'glutes', '{}'::text[], 'elastico', 'dobradica_quadril', '{}'::text[], array['glutes']::text[], 'Glúteo', 'Elástico', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false),
  ('panturrilha_panturrilha-em-pe-na-maquina', 'Panturrilha em pé na máquina', 'panturrilha', 'Panturrilha', 15, 262, array['standing calf raise','gemeos em pe','panturrilha em pe','gastrocnemio']::text[], null, null, null, 'forca', 'calves', '{}'::text[], 'maquina', 'isolador', '{}'::text[], array['calves']::text[], 'Panturrilha', 'Máquina', '[{"type":"working","count":4,"reps":"12-20"}]'::jsonb, 60, '1-2', false),
  ('panturrilha_panturrilha-sentado-na-maquina', 'Panturrilha sentado na máquina', 'panturrilha', 'Panturrilha', 15, 263, array['seated calf raise','soleo','panturrilha sentado']::text[], null, null, null, 'forca', 'calves', '{}'::text[], 'maquina', 'isolador', '{}'::text[], array['calves']::text[], 'Panturrilha', 'Máquina', '[{"type":"working","count":4,"reps":"12-20"}]'::jsonb, 60, '1-2', false),
  ('panturrilha_panturrilha-no-leg-press', 'Panturrilha no leg press', 'panturrilha', 'Panturrilha', 15, 264, array['calf press','gemeos no leg press']::text[], null, null, null, 'forca', 'calves', '{}'::text[], 'maquina', 'isolador', '{}'::text[], array['calves']::text[], 'Panturrilha', 'Máquina', '[{"type":"working","count":4,"reps":"12-20"}]'::jsonb, 60, '1-2', false),
  ('panturrilha_panturrilha-no-smith', 'Panturrilha no Smith', 'panturrilha', 'Panturrilha', 15, 265, array['smith calf raise','gemeos smith']::text[], null, null, null, 'forca', 'calves', '{}'::text[], 'smith', 'isolador', '{}'::text[], array['calves']::text[], 'Panturrilha', 'Máquina', '[{"type":"working","count":4,"reps":"12-20"}]'::jsonb, 60, '1-2', false),
  ('panturrilha_panturrilha-unilateral-com-halter', 'Panturrilha unilateral com halter', 'panturrilha', 'Panturrilha', 15, 266, array['single leg calf raise','gemeos unilateral']::text[], null, null, null, 'forca', 'calves', '{}'::text[], 'halteres', 'isolador', '{}'::text[], array['calves']::text[], 'Panturrilha', 'Halter', '[{"type":"working","count":4,"reps":"12-20"}]'::jsonb, 60, '1-2', false),
  ('panturrilha_panturrilha-em-degrau', 'Panturrilha em degrau', 'panturrilha', 'Panturrilha', 15, 267, array['calf raise degrau','gemeos no degrau','panturrilha no step']::text[], null, null, null, 'forca', 'calves', '{}'::text[], 'peso_corporal', 'isolador', '{}'::text[], array['calves']::text[], 'Panturrilha', 'Peso corporal', '[{"type":"working","count":4,"reps":"12-20"}]'::jsonb, 60, '1-2', false),
  ('core_elevacao-de-pernas-suspenso', 'Elevação de pernas suspenso', 'core', 'Core', 3, 268, array['hanging leg raise','elevacao de pernas na barra','abdominal infra']::text[], null, null, null, 'forca', 'abs', '{}'::text[], 'peso_corporal', 'core_flexao', '{}'::text[], array['abs']::text[], 'Core', 'Peso corporal', '[{"type":"working","count":3,"reps":"12-20"}]'::jsonb, 60, '1-2', false),
  ('core_abdominal-na-maquina', 'Abdominal na máquina', 'core', 'Core', 3, 269, array['crunch machine','abdominal maquina']::text[], null, null, null, 'forca', 'abs', '{}'::text[], 'maquina', 'core_flexao', '{}'::text[], array['abs']::text[], 'Core', 'Máquina', '[{"type":"working","count":3,"reps":"12-20"}]'::jsonb, 60, '1-2', false),
  ('core_abdominal-bicicleta', 'Abdominal bicicleta', 'core', 'Core', 3, 270, array['bicycle crunch','bicicleta no ar']::text[], null, null, null, 'forca', 'abs', '{}'::text[], 'peso_corporal', 'core_flexao', '{}'::text[], array['abs']::text[], 'Core', 'Peso corporal', '[{"type":"working","count":3,"reps":"12-20"}]'::jsonb, 60, '1-2', false),
  ('core_abdominal-obliquo-na-polia-lenhador', 'Abdominal oblíquo na polia (lenhador)', 'core', 'Core', 3, 271, array['wood chop','lenhador','rotacao na polia']::text[], null, null, null, 'forca', 'abs', '{}'::text[], 'polia', 'core_flexao', '{}'::text[], array['abs']::text[], 'Core', 'Polia', '[{"type":"working","count":3,"reps":"12-20"}]'::jsonb, 60, '1-2', false),
  ('core_russian-twist', 'Russian twist', 'core', 'Core', 3, 272, array['rotacao russa','giro russo']::text[], null, null, null, 'forca', 'abs', '{}'::text[], 'peso_corporal', 'core_flexao', '{}'::text[], array['abs']::text[], 'Core', 'Peso corporal', '[{"type":"working","count":3,"reps":"12-20"}]'::jsonb, 60, '1-2', false),
  ('core_roda-abdominal', 'Roda abdominal', 'core', 'Core', 3, 273, array['ab wheel','rollout','abdominal roda']::text[], null, null, null, 'forca', 'abs', '{}'::text[], 'peso_corporal', 'core_flexao', '{}'::text[], array['abs']::text[], 'Core', 'Peso corporal', '[{"type":"working","count":3,"reps":"12-20"}]'::jsonb, 60, '1-2', false),
  ('mobilidade_alongamento-de-quadriceps-em-pe', 'Alongamento de quadríceps em pé', 'mobilidade', 'Mobilidade', 9, 274, array['quad stretch','alongamento de coxa']::text[], null, null, null, 'mobilidade', null, '{}'::text[], 'peso_corporal', 'mobilidade', array['quadril']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false),
  ('mobilidade_alongamento-de-panturrilha-na-parede', 'Alongamento de panturrilha na parede', 'mobilidade', 'Mobilidade', 9, 275, array['calf stretch','alongamento de gemeos']::text[], null, null, null, 'mobilidade', null, '{}'::text[], 'peso_corporal', 'mobilidade', array['tornozelo']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false),
  ('mobilidade_mobilidade-de-ombro-com-bastao', 'Mobilidade de ombro com bastão', 'mobilidade', 'Mobilidade', 9, 276, array['shoulder dislocates','passagem de bastao','pass through']::text[], null, null, null, 'mobilidade', null, '{}'::text[], 'peso_corporal', 'mobilidade', array['ombros']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false),
  ('mobilidade_alongamento-de-gluteo-deitado-figura-4', 'Alongamento de glúteo deitado (figura 4)', 'mobilidade', 'Mobilidade', 9, 277, array['figure four','alongamento piriforme','alongamento de gluteo']::text[], null, null, null, 'mobilidade', null, '{}'::text[], 'peso_corporal', 'mobilidade', array['quadril']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false),
  ('mobilidade_extensao-toracica-no-rolo', 'Extensão torácica no rolo', 'mobilidade', 'Mobilidade', 9, 278, array['foam roller thoracic','extensao toracica','rolo toracico']::text[], null, null, null, 'mobilidade', null, '{}'::text[], 'peso_corporal', 'mobilidade', array['coluna_toracica']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false)
on conflict (id) do nothing;

-- versão 1 da classificação dos novos (o histórico de versões guarda cada classificação)
insert into public.exercise_library_versions (exercise_id, version, modality, primary_muscle, secondary_muscles, equipment, movement_pattern, mobility_regions)
select id, classification_version, modality, primary_muscle, secondary_muscles, equipment, movement_pattern, mobility_regions from public.exercise_library
on conflict do nothing;

-- ───────────────────────── Séries por tipo e RIR no exercício do plano (o front continua preenchendo sets/reps para o app atual)
alter table public.workout_exercises
  add column if not exists set_plan jsonb,
  add column if not exists rir text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'workout_exercises_set_plan_chk') then
    alter table public.workout_exercises add constraint workout_exercises_set_plan_chk
      check ((set_plan is null or (jsonb_typeof(set_plan) = 'array' and jsonb_array_length(set_plan) between 1 and 8)) and (rir is null or char_length(rir) <= 12));
  end if;
end $$;

-- ───────────────────────── save_workout_plan_v3: a de 20261209140000 + set_plan e rir (mesma assinatura, mesma transação da v2)
create or replace function public.save_workout_plan_v3(
  p_patient_id uuid, p_title text, p_goal text default null, p_workouts jsonb default '[]'::jsonb,
  p_publish boolean default false, p_week_blocks jsonb default '[]'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_plan uuid; v_blocks jsonb;
begin
  -- a v2 confere a disciplina (educador_fisico/fisioterapeuta), grava o plano e acerta o estado de publicação
  v_plan := public.save_workout_plan_v2(p_patient_id, p_title, p_goal, p_workouts, p_publish);

  update public.workout_exercises e
     set kind = case when x.kind in ('forca','aquecimento','cardio','mobilidade') then x.kind else 'forca' end,
         duration_seconds = case when x.dur between 1 and 21600 then x.dur end,
         distance_m = case when x.dist between 1 and 200000 then x.dist end,
         intensity = nullif(left(btrim(coalesce(x.intensity, '')), 40), ''),
         hr_min = case when x.hrmin between 30 and 230 and x.hrmax between 30 and 230 and x.hrmin <= x.hrmax then x.hrmin end,
         hr_max = case when x.hrmin between 30 and 230 and x.hrmax between 30 and 230 and x.hrmin <= x.hrmax then x.hrmax end,
         mobility_region = case when x.region in ('quadril','tornozelo','coluna_toracica','ombros','core','equilibrio') then x.region end,
         library_id = (select l.id from public.exercise_library l where l.id = x.lib),
         rir = nullif(left(btrim(coalesce(x.rir, '')), 12), ''),
         set_plan = (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                       'type', s.type, 'count', s.count, 'reps', nullif(left(btrim(coalesce(s.reps, '')), 12), ''),
                       'technique', case when s.type = 'last' and s.technique in ('dropset','restpause','falha') then s.technique end)) order by s.ord)
                       from (select r.type, r.count, r.reps, r.technique, o.ord
                               from jsonb_array_elements(case when jsonb_typeof(x.splan) = 'array' then x.splan else '[]'::jsonb end) with ordinality as o(value, ord)
                              cross join lateral jsonb_to_record(o.value) as r(type text, count int, reps text, technique text)
                              where r.type in ('warmup','working','last') and r.count between 1 and 20 limit 8) s)
    from (select wo.ord::int as wi, ex.ord::int as ei,
                 ex.value->>'kind' as kind,
                 nullif(ex.value->>'duration_seconds', '')::int as dur,
                 nullif(ex.value->>'distance_m', '')::int as dist,
                 ex.value->>'intensity' as intensity,
                 nullif(ex.value->>'hr_min', '')::int as hrmin,
                 nullif(ex.value->>'hr_max', '')::int as hrmax,
                 ex.value->>'mobility_region' as region,
                 ex.value->>'library_id' as lib,
                 ex.value->>'rir' as rir,
                 ex.value->'set_plan' as splan
            from jsonb_array_elements(coalesce(p_workouts, '[]'::jsonb)) with ordinality as wo(value, ord)
           cross join lateral jsonb_array_elements(coalesce(wo.value->'exercises', '[]'::jsonb)) with ordinality as ex(value, ord)) x
    join public.workouts w on w.workout_plan_id = v_plan and w.day_index = x.wi
   where e.workout_id = w.id and e.order_index = x.ei;

  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'kind', b.kind, 'name', left(btrim(b.name), 80), 'times_per_week', case when b.times_per_week between 1 and 7 then b.times_per_week end,
           'sets', case when b.sets between 1 and 20 then b.sets end, 'reps', case when b.reps between 1 and 100 then b.reps end,
           'duration_seconds', case when b.duration_seconds between 1 and 21600 then b.duration_seconds end,
           'distance_m', case when b.distance_m between 1 and 200000 then b.distance_m end,
           'intensity', nullif(left(btrim(coalesce(b.intensity, '')), 40), ''),
           'hr_min', case when b.hr_min between 30 and 230 and b.hr_max between 30 and 230 and b.hr_min <= b.hr_max then b.hr_min end,
           'hr_max', case when b.hr_min between 30 and 230 and b.hr_max between 30 and 230 and b.hr_min <= b.hr_max then b.hr_max end,
           'mobility_region', case when b.mobility_region in ('quadril','tornozelo','coluna_toracica','ombros','core','equilibrio') then b.mobility_region end,
           'library_id', (select l.id from public.exercise_library l where l.id = b.library_id),
           'notes', nullif(left(btrim(coalesce(b.notes, '')), 200), ''))) ), '[]'::jsonb)
    into v_blocks
    from (select * from jsonb_to_recordset(coalesce(p_week_blocks, '[]'::jsonb))
            as r(kind text, name text, times_per_week int, sets int, reps int, duration_seconds int, distance_m int, intensity text,
                 hr_min int, hr_max int, mobility_region text, library_id text, notes text)
           where r.kind in ('aquecimento','cardio','mobilidade') and btrim(coalesce(r.name, '')) <> '' limit 20) b;
  update public.workout_plans set week_blocks = v_blocks where id = v_plan;
  return v_plan;
end $$;

revoke all on function public.save_workout_plan_v3(uuid, text, text, jsonb, boolean, jsonb) from public, anon;
grant execute on function public.save_workout_plan_v3(uuid, text, text, jsonb, boolean, jsonb) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261209235000', '20261209235000_c2694_editor_treino.sql',
  'Quadro #2694 F1: editor de treino em duas colunas. exercise_library ganha clinic_id, muscle_primary_pt, equipment_pt, default_sets/rest/rir e is_compound; 80 existentes preenchidos, sinônimos e 74 exercícios novos (~154); RLS por clínica; workout_exercises ganha set_plan e rir; save_workout_plan_v3 grava set_plan, rir e library_id. Aditiva.',
  'C2694')
on conflict (version) do nothing;
