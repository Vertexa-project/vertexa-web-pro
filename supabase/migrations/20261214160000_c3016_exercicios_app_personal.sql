-- Quadro #3016: exercícios do app da personal da Dra. Juliana (prints de 14/12) que faltavam na biblioteca.
--   · 12 nomes do app são exercícios que a biblioteca já tem: o nome do app vira sinônimo (busca e treino acham pelo nome dela).
--   · 7 exercícios novos, sem animação até chegar o GIF no mesmo modelo dos 124 (o app mostra o ícone até lá).
-- ADITIVA e IDEMPOTENTE. Reversão: delete dos 7 ids abaixo (se não usados em workout_exercises.library_id); sinônimos podem ficar.

update public.exercise_library l
   set aliases = (select coalesce(array_agg(distinct a), '{}') from unnest(l.aliases || v.extra) a)
  from (values
  ('core_abdominal-infra-no-solo', array['Abdominal Infra Solo']::text[]),
  ('core_abdominal-na-maquina', array['Abdominal Supra Máquina','abdominal supra maquina']::text[]),
  ('core_prancha-frontal', array['Prancha abdominal']::text[]),
  ('ombro_crucifixo-inverso-na-maquina', array['Crucifijo inverso en la máquina']::text[]),
  ('triceps_frances-halter', array['Unilateral French Triceps Extension','Tríceps francês unilateral']::text[]),
  ('biceps_rosca-alternada', array['Alternating Bicep Curl']::text[]),
  ('quadriceps_leg-press-45', array['45º Leg Press','45 leg press']::text[]),
  ('posterior_levantamento-terra-romeno-com-barra', array['RDL','RDL (Romanian Deadlift)']::text[]),
  ('posterior_flexora-em-pe-na-maquina', array['Flexora em pé']::text[]),
  ('costas_remada-articulada-na-maquina', array['Remada articulada fechada']::text[]),
  ('abdutores_cadeira-abdutora', array['Cadeira abdutora tronco inclinado']::text[]),
  ('quadriceps_agachamento-bulgaro', array['Búlgaro com halter contralateral','Búlgaro']::text[])
  ) as v(id, extra)
 where l.id = v.id;

insert into public.exercise_library (id, name, group_key, group_label, group_order, sort_order, aliases, media_webp, media_gif, media_mp4,
  modality, primary_muscle, secondary_muscles, equipment, movement_pattern, mobility_regions, muscle_groups,
  muscle_primary_pt, equipment_pt, default_sets, default_rest_s, default_rir, is_compound, swap_pattern)
values
  ('ombro_elevacao-frontal-na-polia', 'Elevação frontal na polia', 'ombro', 'Ombro', 10, 401, array['elevacao frontal polia','cable front raise']::text[], null, null, null, 'forca', 'shoulders', '{}'::text[], 'polia', 'isolador', '{}'::text[], array['shoulders']::text[], 'Ombro', 'Polia', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false, 'abducao_ombro'),
  ('ombro_elevacao-lateral-na-maquina', 'Elevação lateral na máquina', 'ombro', 'Ombro', 10, 402, array['Elevação lateral Máquina','lateral raise machine']::text[], null, null, null, 'forca', 'shoulders', '{}'::text[], 'maquina', 'isolador', '{}'::text[], array['shoulders']::text[], 'Ombro', 'Máquina', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false, 'abducao_ombro'),
  ('adutores_cadeira-adutora', 'Cadeira adutora', 'adutores', 'Adutores', 16, 403, array['adutora','adductor machine']::text[], null, null, null, 'forca', null, '{}'::text[], 'maquina', 'isolador', '{}'::text[], '{}'::text[], null, 'Máquina', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false, 'abducao_quadril'),
  ('costas_puxada-articulada', 'Puxada articulada na máquina', 'costas', 'Costas', 4, 404, array['Puxada articulada','machine lat pulldown']::text[], null, null, null, 'forca', 'lats', array['biceps']::text[], 'maquina', 'puxar_vertical', '{}'::text[], array['lats','biceps']::text[], 'Costas', 'Máquina', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true, 'puxar_vertical'),
  ('costas_puxada-unilateral-na-polia', 'Puxada frente unilateral na polia', 'costas', 'Costas', 4, 405, array['Puxador pela frente unilateral','single arm lat pulldown']::text[], null, null, null, 'forca', 'lats', array['biceps']::text[], 'polia', 'puxar_vertical', '{}'::text[], array['lats','biceps']::text[], 'Costas', 'Polia', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true, 'puxar_vertical'),
  ('costas_remada-baixa-pegada-aberta', 'Remada baixa com pegada aberta na polia', 'costas', 'Costas', 4, 406, array['Remada baixa pegada aberta no pulley','remada aberta polia']::text[], null, null, null, 'forca', 'lats', array['shoulders','traps','biceps']::text[], 'polia', 'puxar_horizontal', '{}'::text[], array['lats']::text[], 'Costas', 'Polia', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true, 'puxar_horizontal'),
  ('gluteo_abducao-de-quadril-com-pe-atras', 'Abdução de quadril com o pé atrás', 'gluteo', 'Glúteo', 8, 407, array['abducao com pe atras']::text[], null, null, null, 'forca', 'glutes', '{}'::text[], null, 'isolador', '{}'::text[], array['glutes']::text[], 'Glúteo', null, '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false, 'abducao_quadril')
on conflict (id) do nothing;

insert into public.exercise_library_versions (exercise_id, version, modality, primary_muscle, secondary_muscles, equipment, movement_pattern, mobility_regions)
select id, classification_version, modality, primary_muscle, secondary_muscles, equipment, movement_pattern, mobility_regions
  from public.exercise_library where id = any (array['ombro_elevacao-frontal-na-polia','ombro_elevacao-lateral-na-maquina','adutores_cadeira-adutora','costas_puxada-articulada','costas_puxada-unilateral-na-polia','costas_remada-baixa-pegada-aberta','gluteo_abducao-de-quadril-com-pe-atras']::text[])
on conflict do nothing;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261214160000', '20261214160000_c3016_exercicios_app_personal.sql',
  'Quadro #3016: 12 sinônimos com os nomes do app da personal e 7 exercícios novos (sem animação até o GIF)', 'C3016')
on conflict (version) do nothing;
