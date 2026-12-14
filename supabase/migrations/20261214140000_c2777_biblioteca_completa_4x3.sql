-- =====================================================================================
-- Quadro #2777 · Biblioteca completa da Vertexa: 124 exercícios com animação 4:3 (960x720), modelo feminina.
-- Material da cliente (ZIP vertexa_completo_124_exercicios_4x3, 10/12): 74 iniciais + 17 novos dos treinos + 33 de mobilidade.
-- Arquivos no bucket público exercise-library, pasta biblioteca-4x3/<id>.gif e <id>.webp (webp animado gerado do GIF, ~8x menor; o app usa o webp).
--   · 92 exercícios que já existiam recebem a animação nova: os 74 que estavam sem mídia (#2694), 7 com o mesmo nome e 11 que são o mesmo
--     movimento com outro nome (o nome do pacote entra como sinônimo; o nome da biblioteca, usado nos treinos já prescritos, fica igual).
--   · 32 exercícios novos (9 dos treinos e 23 de mobilidade).
-- ADITIVA e IDEMPOTENTE (update por id; insert on conflict do nothing).
-- Reversão: os 32 novos: delete from exercise_library where id in (lista abaixo) and não usados em workout_exercises.library_id;
--   mídia anterior dos 92: docs/biblioteca/c2777-midia-anterior.json (media_webp/media_gif/media_mp4 de cada id); os arquivos antigos seguem no bucket.
-- =====================================================================================

update public.exercise_library l
   set media_webp = 'biblioteca-4x3/' || l.id || '.webp',
       media_gif  = 'biblioteca-4x3/' || l.id || '.gif',
       media_mp4  = null,
       aliases    = (select coalesce(array_agg(distinct a), '{}') from unnest(l.aliases || v.extra) a)
  from (values
  ('peito_supino-reto-com-barra', '{}'::text[]),
  ('peito_supino-inclinado-com-barra', '{}'::text[]),
  ('peito_supino-inclinado-com-halteres', '{}'::text[]),
  ('peito_supino-inclinado-no-smith', '{}'::text[]),
  ('peito_crucifixo-inclinado-com-halteres', '{}'::text[]),
  ('peito_crossover-na-polia-alta', '{}'::text[]),
  ('peito_crossover-na-polia-baixa', '{}'::text[]),
  ('peito_flexao-de-bracos', '{}'::text[]),
  ('costas_puxada-frontal-aberta-na-polia', '{}'::text[]),
  ('costas_puxada-com-triangulo-na-polia', '{}'::text[]),
  ('costas_puxada-supinada-na-polia', '{}'::text[]),
  ('costas_remada-curvada-com-barra', '{}'::text[]),
  ('costas_remada-unilateral-com-halter', '{}'::text[]),
  ('costas_remada-articulada-na-maquina', '{}'::text[]),
  ('costas_remada-no-smith', '{}'::text[]),
  ('costas_pulldown-com-corda-na-polia', '{}'::text[]),
  ('costas_encolhimento-com-halteres', '{}'::text[]),
  ('ombro_desenvolvimento-com-halteres', '{}'::text[]),
  ('ombro_desenvolvimento-arnold', '{}'::text[]),
  ('ombro_elevacao-lateral-com-halteres', '{}'::text[]),
  ('ombro_elevacao-lateral-na-polia', '{}'::text[]),
  ('ombro_elevacao-frontal-com-halteres', '{}'::text[]),
  ('ombro_crucifixo-inverso-na-maquina', '{}'::text[]),
  ('ombro_remada-alta-com-barra', '{}'::text[]),
  ('ombro_face-pull-na-polia', '{}'::text[]),
  ('biceps_rosca-direta-com-barra', '{}'::text[]),
  ('biceps_rosca-direta-com-barra-w', '{}'::text[]),
  ('biceps_rosca-martelo-com-halteres', '{}'::text[]),
  ('biceps_rosca-inclinada-com-halteres', '{}'::text[]),
  ('biceps_rosca-na-maquina', '{}'::text[]),
  ('biceps_rosca-martelo-na-corda', '{}'::text[]),
  ('triceps_triceps-testa-com-barra-w', '{}'::text[]),
  ('triceps_triceps-na-polia-com-barra-reta', '{}'::text[]),
  ('triceps_supino-fechado', '{}'::text[]),
  ('triceps_triceps-na-maquina', '{}'::text[]),
  ('triceps_triceps-coice-na-polia', '{}'::text[]),
  ('triceps_flexao-diamante', '{}'::text[]),
  ('quadriceps_agachamento-livre-com-barra', '{}'::text[]),
  ('quadriceps_leg-press-45', '{}'::text[]),
  ('quadriceps_cadeira-extensora', '{}'::text[]),
  ('quadriceps_afundo-com-halteres', '{}'::text[]),
  ('quadriceps_agachamento-com-peso-corporal', '{}'::text[]),
  ('quadriceps_leg-press-unilateral', '{}'::text[]),
  ('quadriceps_avanco-no-smith', '{}'::text[]),
  ('posterior_stiff-com-barra', '{}'::text[]),
  ('posterior_stiff-com-halteres', '{}'::text[]),
  ('posterior_cadeira-flexora', '{}'::text[]),
  ('posterior_flexora-em-pe-na-maquina', '{}'::text[]),
  ('posterior_levantamento-terra-romeno-com-barra', '{}'::text[]),
  ('posterior_terra-unilateral-com-halter', '{}'::text[]),
  ('gluteo_elevacao-pelvica-no-banco', '{}'::text[]),
  ('gluteo_elevacao-pelvica-unilateral', '{}'::text[]),
  ('gluteo_elevacao-pelvica-na-maquina', '{}'::text[]),
  ('gluteo_gluteo-na-polia-coice', '{}'::text[]),
  ('gluteo_extensao-de-quadril-na-maquina', '{}'::text[]),
  ('gluteo_abducao-de-quadril-na-polia', '{}'::text[]),
  ('gluteo_ponte-de-gluteo-com-elastico', '{}'::text[]),
  ('panturrilha_panturrilha-em-pe-na-maquina', '{}'::text[]),
  ('panturrilha_panturrilha-sentado-na-maquina', '{}'::text[]),
  ('panturrilha_panturrilha-no-leg-press', '{}'::text[]),
  ('panturrilha_panturrilha-no-smith', '{}'::text[]),
  ('panturrilha_panturrilha-unilateral-com-halter', '{}'::text[]),
  ('panturrilha_panturrilha-em-degrau', '{}'::text[]),
  ('core_elevacao-de-pernas-suspenso', '{}'::text[]),
  ('core_abdominal-na-maquina', '{}'::text[]),
  ('core_abdominal-bicicleta', '{}'::text[]),
  ('core_abdominal-obliquo-na-polia-lenhador', '{}'::text[]),
  ('core_russian-twist', '{}'::text[]),
  ('core_roda-abdominal', '{}'::text[]),
  ('mobilidade_alongamento-de-quadriceps-em-pe', '{}'::text[]),
  ('mobilidade_alongamento-de-panturrilha-na-parede', '{}'::text[]),
  ('mobilidade_mobilidade-de-ombro-com-bastao', '{}'::text[]),
  ('mobilidade_alongamento-de-gluteo-deitado-figura-4', '{}'::text[]),
  ('mobilidade_extensao-toracica-no-rolo', '{}'::text[]),
  ('triceps_corda-polia', '{}'::text[]),
  ('core_abdominal-crunch', array['Abdominal supra no solo']::text[]),
  ('peito_supino-reto-halteres', '{}'::text[]),
  ('core_dead-bug', array['Abdominal dead bug']::text[]),
  ('abdutores_cadeira-abdutora', '{}'::text[]),
  ('peito_peck-deck', array['Voador na máquina']::text[]),
  ('quadriceps_agachamento-smith', '{}'::text[]),
  ('posterior_mesa-flexora', '{}'::text[]),
  ('mobilidade_gato-camelo', array['Gato-vaca']::text[]),
  ('mobilidade_rotacao-toracica', '{}'::text[]),
  ('mobilidade_alongamento-peitoral-porta', array['Alongamento de peitoral no portal']::text[]),
  ('mobilidade_wall-slide', '{}'::text[]),
  ('mobilidade_flexor-quadril', array['Mobilidade de flexores do quadril em meio-ajoelhado']::text[]),
  ('mobilidade_isquiotibiais', array['Alongamento posterior deitado com faixa']::text[]),
  ('mobilidade_quadril-90-90', array['Troca de quadril 90/90']::text[]),
  ('mobilidade_rotacao-tronco-deitado', array['Rotação de quadril deitada (limpador de para-brisa)']::text[]),
  ('mobilidade_agachamento-profundo', array['Agachamento profundo com apoio']::text[]),
  ('mobilidade_tornozelo-parede', array['Dorsiflexão de tornozelo joelho na parede']::text[])
  ) as v(id, extra)
 where l.id = v.id;

insert into public.exercise_library (id, name, group_key, group_label, group_order, sort_order, aliases, media_webp, media_gif, media_mp4,
  modality, primary_muscle, secondary_muscles, equipment, movement_pattern, mobility_regions, muscle_groups,
  muscle_primary_pt, equipment_pt, default_sets, default_rest_s, default_rir, is_compound, swap_pattern)
values
  ('costas_remada-baixa-na-polia-com-triangulo', 'Remada baixa na polia com triângulo', 'costas', 'Costas', 4, 301, array['remada triangulo','remada baixa triangulo','seated cable row']::text[], 'biblioteca-4x3/costas_remada-baixa-na-polia-com-triangulo.webp', 'biblioteca-4x3/costas_remada-baixa-na-polia-com-triangulo.gif', null, 'forca', 'lats', array['biceps','traps']::text[], 'polia', 'puxar_horizontal', '{}'::text[], array['lats','biceps','traps']::text[], 'Costas', 'Polia', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true, 'puxar_horizontal'),
  ('quadriceps_agachamento-com-halter-ate-o-banco', 'Agachamento com halter até o banco', 'quadriceps', 'Quadríceps', 13, 302, array['agachamento no banco','box squat com halter']::text[], 'biblioteca-4x3/quadriceps_agachamento-com-halter-ate-o-banco.webp', 'biblioteca-4x3/quadriceps_agachamento-com-halter-ate-o-banco.gif', null, 'forca', 'quadriceps', array['glutes']::text[], 'halteres', 'agachar', '{}'::text[], array['quadriceps','glutes']::text[], 'Quadríceps', 'Halter', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true, 'agachar'),
  ('panturrilha_panturrilha-em-pe-com-apoio', 'Panturrilha em pé com apoio', 'panturrilha', 'Panturrilha', 15, 303, array['panturrilha em pe','elevacao de panturrilha em pe']::text[], 'biblioteca-4x3/panturrilha_panturrilha-em-pe-com-apoio.webp', 'biblioteca-4x3/panturrilha_panturrilha-em-pe-com-apoio.gif', null, 'forca', 'calves', '{}'::text[], 'peso_corporal', 'isolador', '{}'::text[], array['calves']::text[], 'Panturrilha', 'Peso corporal', '[{"type":"working","count":4,"reps":"12-20"}]'::jsonb, 60, '1-2', false, 'flexao_plantar'),
  ('peito_crucifixo-na-polia-a-altura-do-peito', 'Crucifixo na polia à altura do peito', 'peito', 'Peito', 11, 304, array['crucifixo na polia','crossover na polia media','cable fly']::text[], 'biblioteca-4x3/peito_crucifixo-na-polia-a-altura-do-peito.webp', 'biblioteca-4x3/peito_crucifixo-na-polia-a-altura-do-peito.gif', null, 'forca', 'chest', array['shoulders']::text[], 'polia', 'isolador', '{}'::text[], array['chest']::text[], 'Peito', 'Polia', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false, 'aducao_ombro'),
  ('biceps_rosca-direta-com-halteres', 'Rosca direta com halteres', 'biceps', 'Bíceps', 1, 305, array['rosca direta halteres','rosca simultanea','dumbbell curl']::text[], 'biblioteca-4x3/biceps_rosca-direta-com-halteres.webp', 'biblioteca-4x3/biceps_rosca-direta-com-halteres.gif', null, 'forca', 'biceps', '{}'::text[], 'halteres', 'isolador', '{}'::text[], array['biceps']::text[], 'Bíceps', 'Halter', '[{"type":"working","count":3,"reps":"10-15"}]'::jsonb, 60, '1-2', false, 'flexao_cotovelo'),
  ('quadriceps_afundo-estatico-com-apoio', 'Afundo estático com apoio', 'quadriceps', 'Quadríceps', 13, 306, array['afundo estatico','split squat com apoio']::text[], 'biblioteca-4x3/quadriceps_afundo-estatico-com-apoio.webp', 'biblioteca-4x3/quadriceps_afundo-estatico-com-apoio.gif', null, 'forca', 'quadriceps', array['glutes','hamstrings']::text[], 'peso_corporal', 'avanco_unilateral', '{}'::text[], array['quadriceps','glutes','hamstrings']::text[], 'Quadríceps', 'Peso corporal', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true, 'agachar'),
  ('panturrilha_panturrilha-sentada-com-halteres', 'Panturrilha sentada com halteres', 'panturrilha', 'Panturrilha', 15, 307, array['panturrilha sentado com halter','seated calf raise']::text[], 'biblioteca-4x3/panturrilha_panturrilha-sentada-com-halteres.webp', 'biblioteca-4x3/panturrilha_panturrilha-sentada-com-halteres.gif', null, 'forca', 'calves', '{}'::text[], 'halteres', 'isolador', '{}'::text[], array['calves']::text[], 'Panturrilha', 'Halter', '[{"type":"working","count":4,"reps":"12-20"}]'::jsonb, 60, '1-2', false, 'flexao_plantar'),
  ('peito_supino-inclinado-na-maquina', 'Supino inclinado na máquina', 'peito', 'Peito', 11, 308, array['supino inclinado maquina','incline chest press']::text[], 'biblioteca-4x3/peito_supino-inclinado-na-maquina.webp', 'biblioteca-4x3/peito_supino-inclinado-na-maquina.gif', null, 'forca', 'chest', array['triceps','shoulders']::text[], 'maquina', 'empurrar_horizontal', '{}'::text[], array['chest','triceps','shoulders']::text[], 'Peito', 'Máquina', '[{"type":"warmup","count":1,"reps":"12-15"},{"type":"working","count":3,"reps":"8-12"}]'::jsonb, 90, '1-2', true, 'empurrar_horizontal'),
  ('core_abdominal-infra-no-solo', 'Abdominal infra no solo (crunch reverso)', 'core', 'Core', 3, 309, array['abdominal infra','crunch reverso','reverse crunch']::text[], 'biblioteca-4x3/core_abdominal-infra-no-solo.webp', 'biblioteca-4x3/core_abdominal-infra-no-solo.gif', null, 'forca', 'abs', '{}'::text[], 'peso_corporal', 'core_flexao', '{}'::text[], array['abs']::text[], 'Core', 'Peso corporal', '[{"type":"working","count":3,"reps":"12-20"}]'::jsonb, 60, '1-2', false, 'core'),
  ('mobilidade_livro-aberto', 'Rotação torácica deitada (livro aberto)', 'mobilidade', 'Mobilidade', 9, 310, array['livro aberto','open book']::text[], 'biblioteca-4x3/mobilidade_livro-aberto.webp', 'biblioteca-4x3/mobilidade_livro-aberto.gif', null, 'mobilidade', null, '{}'::text[], 'colchonete', 'mobilidade', array['coluna_toracica']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_passar-a-agulha', 'Passar a agulha em quatro apoios', 'mobilidade', 'Mobilidade', 9, 311, array['passar a agulha','thread the needle']::text[], 'biblioteca-4x3/mobilidade_passar-a-agulha.webp', 'biblioteca-4x3/mobilidade_passar-a-agulha.gif', null, 'mobilidade', null, '{}'::text[], 'colchonete', 'mobilidade', array['coluna_toracica','ombros']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_postura-da-crianca', 'Postura da criança', 'mobilidade', 'Mobilidade', 9, 312, array['postura da crianca','child pose']::text[], 'biblioteca-4x3/mobilidade_postura-da-crianca.webp', 'biblioteca-4x3/mobilidade_postura-da-crianca.gif', null, 'mobilidade', null, '{}'::text[], 'colchonete', 'mobilidade', array['coluna_toracica','quadril']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_alongamento-de-dorsais-no-banco', 'Alongamento de dorsais no banco', 'mobilidade', 'Mobilidade', 9, 313, array['alongamento dorsal','alongamento de dorsal no banco']::text[], 'biblioteca-4x3/mobilidade_alongamento-de-dorsais-no-banco.webp', 'biblioteca-4x3/mobilidade_alongamento-de-dorsais-no-banco.gif', null, 'mobilidade', null, '{}'::text[], 'banco', 'mobilidade', array['ombros','coluna_toracica']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_alongamento-de-ombro-cruzado', 'Alongamento de ombro cruzado', 'mobilidade', 'Mobilidade', 9, 314, array['alongamento ombro cruzado','cross body stretch']::text[], 'biblioteca-4x3/mobilidade_alongamento-de-ombro-cruzado.webp', 'biblioteca-4x3/mobilidade_alongamento-de-ombro-cruzado.gif', null, 'mobilidade', null, '{}'::text[], 'peso_corporal', 'mobilidade', array['ombros']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_alongamento-de-triceps-acima-da-cabeca', 'Alongamento de tríceps acima da cabeça', 'mobilidade', 'Mobilidade', 9, 315, array['alongamento de triceps']::text[], 'biblioteca-4x3/mobilidade_alongamento-de-triceps-acima-da-cabeca.webp', 'biblioteca-4x3/mobilidade_alongamento-de-triceps-acima-da-cabeca.gif', null, 'mobilidade', null, '{}'::text[], 'peso_corporal', 'mobilidade', array['ombros']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_rotacao-externa-de-ombro-com-bastao', 'Rotação externa de ombro com bastão', 'mobilidade', 'Mobilidade', 9, 316, array['rotacao externa com bastao']::text[], 'biblioteca-4x3/mobilidade_rotacao-externa-de-ombro-com-bastao.webp', 'biblioteca-4x3/mobilidade_rotacao-externa-de-ombro-com-bastao.gif', null, 'mobilidade', null, '{}'::text[], 'peso_corporal', 'mobilidade', array['ombros']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_escapular-em-quatro-apoios', 'Mobilidade escapular em quatro apoios', 'mobilidade', 'Mobilidade', 9, 317, array['mobilidade escapular','escapular em quatro apoios']::text[], 'biblioteca-4x3/mobilidade_escapular-em-quatro-apoios.webp', 'biblioteca-4x3/mobilidade_escapular-em-quatro-apoios.gif', null, 'mobilidade', null, '{}'::text[], 'colchonete', 'mobilidade', array['ombros']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_rotacao-cervical-sentada', 'Rotação cervical sentada', 'mobilidade', 'Mobilidade', 9, 318, array['rotacao do pescoco','mobilidade cervical']::text[], 'biblioteca-4x3/mobilidade_rotacao-cervical-sentada.webp', 'biblioteca-4x3/mobilidade_rotacao-cervical-sentada.gif', null, 'mobilidade', null, '{}'::text[], 'peso_corporal', 'mobilidade', array['coluna_toracica']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_inclinacao-lateral-cervical-sentada', 'Inclinação lateral cervical sentada', 'mobilidade', 'Mobilidade', 9, 319, array['alongamento lateral do pescoco']::text[], 'biblioteca-4x3/mobilidade_inclinacao-lateral-cervical-sentada.webp', 'biblioteca-4x3/mobilidade_inclinacao-lateral-cervical-sentada.gif', null, 'mobilidade', null, '{}'::text[], 'peso_corporal', 'mobilidade', array['coluna_toracica']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_alongamento-dos-flexores-do-punho', 'Alongamento dos flexores do punho', 'mobilidade', 'Mobilidade', 9, 320, array['alongamento do punho','flexores do punho']::text[], 'biblioteca-4x3/mobilidade_alongamento-dos-flexores-do-punho.webp', 'biblioteca-4x3/mobilidade_alongamento-dos-flexores-do-punho.gif', null, 'mobilidade', null, '{}'::text[], 'peso_corporal', 'mobilidade', array['ombros']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_alongamento-dos-extensores-do-punho', 'Alongamento dos extensores do punho', 'mobilidade', 'Mobilidade', 9, 321, array['extensores do punho']::text[], 'biblioteca-4x3/mobilidade_alongamento-dos-extensores-do-punho.webp', 'biblioteca-4x3/mobilidade_alongamento-dos-extensores-do-punho.gif', null, 'mobilidade', null, '{}'::text[], 'peso_corporal', 'mobilidade', array['ombros']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_pronacao-e-supinacao-do-antebraco', 'Pronação e supinação do antebraço', 'mobilidade', 'Mobilidade', 9, 322, array['pronacao e supinacao']::text[], 'biblioteca-4x3/mobilidade_pronacao-e-supinacao-do-antebraco.webp', 'biblioteca-4x3/mobilidade_pronacao-e-supinacao-do-antebraco.gif', null, 'mobilidade', null, '{}'::text[], 'peso_corporal', 'mobilidade', array['ombros']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_alongamento-posterior-em-meio-ajoelhado', 'Alongamento posterior em meio-ajoelhado', 'mobilidade', 'Mobilidade', 9, 323, array['alongamento posterior ajoelhado']::text[], 'biblioteca-4x3/mobilidade_alongamento-posterior-em-meio-ajoelhado.webp', 'biblioteca-4x3/mobilidade_alongamento-posterior-em-meio-ajoelhado.gif', null, 'mobilidade', null, '{}'::text[], 'colchonete', 'mobilidade', array['quadril']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_adutores-em-quatro-apoios', 'Mobilidade de adutores em quatro apoios', 'mobilidade', 'Mobilidade', 9, 324, array['mobilidade de adutores','adutores em quatro apoios']::text[], 'biblioteca-4x3/mobilidade_adutores-em-quatro-apoios.webp', 'biblioteca-4x3/mobilidade_adutores-em-quatro-apoios.gif', null, 'mobilidade', null, '{}'::text[], 'colchonete', 'mobilidade', array['quadril']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_alongamento-borboleta-sentado', 'Alongamento borboleta sentado', 'mobilidade', 'Mobilidade', 9, 325, array['borboleta','alongamento borboleta']::text[], 'biblioteca-4x3/mobilidade_alongamento-borboleta-sentado.webp', 'biblioteca-4x3/mobilidade_alongamento-borboleta-sentado.gif', null, 'mobilidade', null, '{}'::text[], 'colchonete', 'mobilidade', array['quadril']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_inclinacao-a-frente-no-90-90', 'Inclinação à frente no 90/90', 'mobilidade', 'Mobilidade', 9, 326, array['90 90 inclinacao a frente']::text[], 'biblioteca-4x3/mobilidade_inclinacao-a-frente-no-90-90.webp', 'biblioteca-4x3/mobilidade_inclinacao-a-frente-no-90-90.gif', null, 'mobilidade', null, '{}'::text[], 'colchonete', 'mobilidade', array['quadril']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_joelho-ao-peito-deitado', 'Joelho ao peito deitado', 'mobilidade', 'Mobilidade', 9, 327, array['joelho no peito']::text[], 'biblioteca-4x3/mobilidade_joelho-ao-peito-deitado.webp', 'biblioteca-4x3/mobilidade_joelho-ao-peito-deitado.gif', null, 'mobilidade', null, '{}'::text[], 'colchonete', 'mobilidade', array['quadril']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_afundo-lateral', 'Afundo lateral para mobilidade', 'mobilidade', 'Mobilidade', 9, 328, array['afundo lateral','cossack']::text[], 'biblioteca-4x3/mobilidade_afundo-lateral.webp', 'biblioteca-4x3/mobilidade_afundo-lateral.gif', null, 'mobilidade', null, '{}'::text[], 'peso_corporal', 'mobilidade', array['quadril']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_alongamento-de-soleo-na-parede', 'Alongamento de sóleo na parede', 'mobilidade', 'Mobilidade', 9, 329, array['alongamento de soleo']::text[], 'biblioteca-4x3/mobilidade_alongamento-de-soleo-na-parede.webp', 'biblioteca-4x3/mobilidade_alongamento-de-soleo-na-parede.gif', null, 'mobilidade', null, '{}'::text[], 'parede', 'mobilidade', array['tornozelo']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_flexao-e-extensao-de-tornozelos-sentada', 'Flexão e extensão de tornozelos sentada', 'mobilidade', 'Mobilidade', 9, 330, array['flexao e extensao de tornozelo']::text[], 'biblioteca-4x3/mobilidade_flexao-e-extensao-de-tornozelos-sentada.webp', 'biblioteca-4x3/mobilidade_flexao-e-extensao-de-tornozelos-sentada.gif', null, 'mobilidade', null, '{}'::text[], 'peso_corporal', 'mobilidade', array['tornozelo']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_inversao-e-eversao-de-tornozelos-sentada', 'Inversão e eversão de tornozelos sentada', 'mobilidade', 'Mobilidade', 9, 331, array['inversao e eversao de tornozelo']::text[], 'biblioteca-4x3/mobilidade_inversao-e-eversao-de-tornozelos-sentada.webp', 'biblioteca-4x3/mobilidade_inversao-e-eversao-de-tornozelos-sentada.gif', null, 'mobilidade', null, '{}'::text[], 'peso_corporal', 'mobilidade', array['tornozelo']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade'),
  ('mobilidade_balanco-de-perna-a-frente-e-atras', 'Balanço de perna à frente e atrás com apoio', 'mobilidade', 'Mobilidade', 9, 332, array['balanco de perna','leg swing']::text[], 'biblioteca-4x3/mobilidade_balanco-de-perna-a-frente-e-atras.webp', 'biblioteca-4x3/mobilidade_balanco-de-perna-a-frente-e-atras.gif', null, 'mobilidade', null, '{}'::text[], 'parede', 'mobilidade', array['quadril']::text[], '{}'::text[], 'Mobilidade', 'Peso corporal', null, null, null, false, 'mobilidade')
on conflict (id) do nothing;

insert into public.exercise_library_versions (exercise_id, version, modality, primary_muscle, secondary_muscles, equipment, movement_pattern, mobility_regions)
select id, classification_version, modality, primary_muscle, secondary_muscles, equipment, movement_pattern, mobility_regions
  from public.exercise_library where id = any (array['costas_remada-baixa-na-polia-com-triangulo','quadriceps_agachamento-com-halter-ate-o-banco','panturrilha_panturrilha-em-pe-com-apoio','peito_crucifixo-na-polia-a-altura-do-peito','biceps_rosca-direta-com-halteres','quadriceps_afundo-estatico-com-apoio','panturrilha_panturrilha-sentada-com-halteres','peito_supino-inclinado-na-maquina','core_abdominal-infra-no-solo','mobilidade_livro-aberto','mobilidade_passar-a-agulha','mobilidade_postura-da-crianca','mobilidade_alongamento-de-dorsais-no-banco','mobilidade_alongamento-de-ombro-cruzado','mobilidade_alongamento-de-triceps-acima-da-cabeca','mobilidade_rotacao-externa-de-ombro-com-bastao','mobilidade_escapular-em-quatro-apoios','mobilidade_rotacao-cervical-sentada','mobilidade_inclinacao-lateral-cervical-sentada','mobilidade_alongamento-dos-flexores-do-punho','mobilidade_alongamento-dos-extensores-do-punho','mobilidade_pronacao-e-supinacao-do-antebraco','mobilidade_alongamento-posterior-em-meio-ajoelhado','mobilidade_adutores-em-quatro-apoios','mobilidade_alongamento-borboleta-sentado','mobilidade_inclinacao-a-frente-no-90-90','mobilidade_joelho-ao-peito-deitado','mobilidade_afundo-lateral','mobilidade_alongamento-de-soleo-na-parede','mobilidade_flexao-e-extensao-de-tornozelos-sentada','mobilidade_inversao-e-eversao-de-tornozelos-sentada','mobilidade_balanco-de-perna-a-frente-e-atras']::text[])
on conflict do nothing;

-- Treino prescrito com "halter" no singular (ex.: "Desenvolvimento com halter") não achava a animação de "… com halteres", e vice-versa:
-- cada exercício ganha o outro número como sinônimo (o app e a web casam nome/sinônimo sem acento e sem caixa).
update public.exercise_library l
   set aliases = (select coalesce(array_agg(distinct a), '{}') from unnest(l.aliases || v.alt) a)
  from (select id, array[case when name ~* 'com halteres' then regexp_replace(name, 'com halteres', 'com halter', 'i')
                              else regexp_replace(name, 'com halter\M', 'com halteres', 'i') end] as alt
          from public.exercise_library where name ~* 'com halter') v
 where l.id = v.id and not (lower(v.alt[1]) = any (select lower(a) from unnest(l.aliases) a));

insert into public.schema_migration_log (version, filename, description, session)
values ('20261214140000', '20261214140000_c2777_biblioteca_completa_4x3.sql',
  'Quadro #2777: biblioteca completa 4:3 (124 animações): 92 existentes com mídia nova (74 sem mídia antes) e 32 exercícios novos',
  'C2777')
on conflict (version) do nothing;
