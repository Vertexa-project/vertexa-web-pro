-- =====================================================================================
-- Quadro #2055 · Entrega 1 — Biblioteca de exercícios estruturada + Mobilidade como modalidade acompanhada.
--
-- FONTE: especificação v2, item 11/P1/TRE "Biblioteca e registro de execução" e páginas "Mobilidade e semana de treino" / "Biblioteca e execução":
--   · "Classificar por músculo primário/secundário, equipamento, movimento e região de mobilidade" e "ID estável, nome canônico, sinônimos"
--     → colunas modality, primary_muscle, secondary_muscles, equipment, movement_pattern, mobility_regions em exercise_library (id estável já existe).
--   · "Classificação: Força, cardio, mobilidade, equilibrio, estabilidade" → modality (5 valores, lista fechada).
--   · "Plano: Versão" e "Alterações no plano não devem reescrever execuções históricas" → classification_version + exercise_library_versions;
--     a execução guarda o que viu (série: id+versão da biblioteca; mobilidade: instantâneo [{id, nome, versão}]).
--   · "Mobilidade como modalidade acompanhada, não apenas filtro da biblioteca"; "pode integrar aquecimento, final do treino ou sessão independente de 5, 10 ou 15 minutos";
--     "Quadril, tornozelo, coluna torácica, ombros, estabilidade de core e equilíbrio. Registrar duração, exercícios e percepção de dificuldade";
--     "Mostrar cobertura e evolução sem penalizar quem não tem meta"; "Avaliações funcionais e amplitude de movimento são expansão futura".
--
-- DECISÕES (troca fácil: tudo em funções private.exercise_* / private.mobility_*):
--   1. CLASSIFICAÇÃO NO PRÓPRIO exercise_library (sem tabela nova): as colunas são do exercício e a leitura do app/painel já passa por ali.
--      Listas fechadas (músculos, equipamento, padrão de movimento, regiões) em funções imutáveis + CHECK; a lista de músculos é a MESMA do mapa
--      corporal do app (13 chaves de officialMuscles.ts) para a Entrega 3 desenhar o mapa sem tradução.
--   2. classification_status é COLUNA GERADA ('classificado' | 'pendente'): pendente = falta modalidade, equipamento ou padrão; força sem músculo primário;
--      mobilidade/equilíbrio/estabilidade sem região. Dúvida fica NULL (nunca chute): 5 dos 80 ficam pendentes (ver o final da migração).
--   3. QUEM EDITA A CLASSIFICAÇÃO: a biblioteca era só leitura (sem regra de edição). Segui a regra do treino (WP-DISC): educador físico ou fisioterapeuta ativos da
--      clínica; somado ao ADMIN da clínica (o admin gere o catálogo). Recepção, Financeiro e Estoque não editam. O catálogo é GLOBAL (sem clinic_id): a edição vale
--      para todas as clínicas e fica registrada (versão, quem, de qual clínica). Escrita só por RPC SECURITY DEFINER; ninguém escreve na tabela direto.
--   4. EDITAR = VERSÃO SOBE: update_exercise_classification só grava (e só sobe a versão) se algo mudou; cada versão fica em exercise_library_versions.
--      Série executada (workout_set_logs) ganha exercise_library_id/_version preenchidos por gatilho no INSERT: edição posterior não toca em linha antiga.
--   5. MOBILIDADE EM TABELA PRÓPRIA (mobility_sessions), NÃO em activity_sessions: activity_sessions tem só modalidade/duração/calorias, alimenta o resumo semanal, a
--      conquista 'first_activity' e os minutos de cardio (somar mobilidade ali inflaria cardio e atividade complementar); não tem região, exercícios nem dificuldade 0-10.
--      Tabela própria isola a conta e guarda região(ões), contexto (independente/aquecimento/final), instantâneo dos exercícios e dificuldade.
--   6. META SEMANAL = patient_mobility_goals (uma linha por paciente: sessões/semana, 1 a 14). SEM LINHA = 'sem meta': a semana devolve goal = null e pct = null,
--      nunca 0%. Sessões acima da meta contam em 'extra' e o pct trava em 100. Meta mexe a mesma regra do treino (educador físico/fisioterapeuta com vínculo, ou admin).
--   7. SEMANA = segunda a domingo (BRT). Nada de amplitude/ganho inferido: só contagem, minutos e o que o paciente relatou.
--   8. PACIENTE só registra o PRÓPRIO (private.current_patient_id()), clínica operacional; sem INSERT direto (RPC log_mobility_session, idempotente por client_key).
--      Leitura: o próprio paciente ou equipe CLÍNICA com acesso ao paciente (Recepção/Financeiro/Estoque não leem: dado clínico).
--
-- Reversão: drop das RPCs/funções abaixo, das tabelas mobility_sessions / patient_mobility_goals / exercise_library_versions, do gatilho em workout_set_logs
--   (e das 2 colunas), das colunas novas de exercise_library, e delete dos 5 ids novos (mobilidade_alongamento-peitoral-porta, mobilidade_agachamento-profundo,
--   mobilidade_rotacao-tronco-deitado, mobilidade_circulos-ombro, equilibrio_caminhada-calcanhar-ponta). media_webp/media_gif voltam a not null só depois de apagar os 5.
-- =====================================================================================

do $$ begin
  if (select count(*) from public.exercise_library) <> 75 then raise exception 'exercise_library: esperado 75 itens antes da Entrega 1 do cartão 2055'; end if;
end $$;

-- ───────────────────────── Listas fechadas (um lugar só)
create or replace function private.exercise_modalities() returns text[] language sql immutable set search_path = '' as $$
  select array['forca','cardio','mobilidade','equilibrio','estabilidade'] $$;
-- mesmas 13 chaves do mapa corporal do app (src/components/officialMuscles.ts) e da ficha (muscleRecovery.ts)
create or replace function private.exercise_muscle_keys() returns text[] language sql immutable set search_path = '' as $$
  select array['chest','biceps','triceps','lats','shoulders','abs','forearms','quadriceps','hamstrings','glutes','calves','traps','lower_back'] $$;
create or replace function private.exercise_equipment_keys() returns text[] language sql immutable set search_path = '' as $$
  select array['peso_corporal','halteres','barra','polia','maquina','smith','elastico','kettlebell','ergometro','barra_fixa','paralelas','banco','step','parede','colchonete'] $$;
create or replace function private.exercise_pattern_keys() returns text[] language sql immutable set search_path = '' as $$
  select array['empurrar_horizontal','empurrar_vertical','puxar_horizontal','puxar_vertical','agachar','dobradica_quadril','avanco_unilateral','isolador',
               'core_flexao','core_anti_movimento','cardio_ciclico','mobilidade','equilibrio'] $$;
create or replace function private.mobility_region_keys() returns text[] language sql immutable set search_path = '' as $$
  select array['quadril','tornozelo','coluna_toracica','ombros','core','equilibrio'] $$;
create or replace function private.mobility_contexts() returns text[] language sql immutable set search_path = '' as $$
  select array['independente','aquecimento','final'] $$;
create or replace function private.mobility_goal_max() returns int language sql immutable set search_path = '' as $$ select 14 $$;

create or replace function private.exercise_class_status(p_modality text, p_primary text, p_equipment text, p_pattern text, p_regions text[])
returns text language sql immutable set search_path = '' as $$
  select case
    when p_modality is null or p_equipment is null or p_pattern is null then 'pendente'
    when p_modality = 'forca' and p_primary is null then 'pendente'
    when p_modality in ('mobilidade','equilibrio','estabilidade') and coalesce(cardinality(p_regions), 0) = 0 then 'pendente'
    else 'classificado' end
$$;

-- ───────────────────────── Colunas de classificação
alter table public.exercise_library alter column media_webp drop not null;   -- exercício novo sem mídia: o app mostra placeholder
alter table public.exercise_library alter column media_gif drop not null;
alter table public.exercise_library
  add column if not exists modality text,
  add column if not exists primary_muscle text,
  add column if not exists secondary_muscles text[] not null default '{}',
  add column if not exists equipment text,
  add column if not exists movement_pattern text,
  add column if not exists mobility_regions text[] not null default '{}',
  add column if not exists classification_version int not null default 1,
  add column if not exists classified_at timestamptz,
  add column if not exists classified_by uuid;
alter table public.exercise_library
  add constraint exercise_library_modality_chk check (modality is null or modality = any (private.exercise_modalities())),
  add constraint exercise_library_primary_chk check (primary_muscle is null or primary_muscle = any (private.exercise_muscle_keys())),
  add constraint exercise_library_secondary_chk check (secondary_muscles <@ private.exercise_muscle_keys() and cardinality(secondary_muscles) <= 5
                                                      and (primary_muscle is null or not (primary_muscle = any (secondary_muscles)))),
  add constraint exercise_library_equipment_chk check (equipment is null or equipment = any (private.exercise_equipment_keys())),
  add constraint exercise_library_pattern_chk check (movement_pattern is null or movement_pattern = any (private.exercise_pattern_keys())),
  add constraint exercise_library_regions_chk check (mobility_regions <@ private.mobility_region_keys() and cardinality(mobility_regions) <= 3),
  add column classification_status text generated always as
    (private.exercise_class_status(modality, primary_muscle, equipment, movement_pattern, mobility_regions)) stored;
create index if not exists exercise_library_modality_idx on public.exercise_library (modality) where active;
create index if not exists exercise_library_pending_idx on public.exercise_library (classification_status) where classification_status = 'pendente';

-- ───────────────────────── 5 exercícios básicos de mobilidade/equilíbrio (sem mídia, por ora)
insert into public.exercise_library (id, name, group_key, group_label, group_order, sort_order, aliases, media_webp, media_gif, media_mp4)
select v.id, v.name, g.group_key, g.group_label, g.group_order, v.sort_order, v.aliases, null, null, null
from (values
  ('mobilidade_alongamento-peitoral-porta', 'Alongamento do peitoral na porta', 'mobilidade', 200, array['alongamento peitoral','peitoral na porta']::text[]),
  ('mobilidade_agachamento-profundo', 'Agachamento profundo com pausa', 'mobilidade', 201, array['agachamento profundo','malasana']::text[]),
  ('mobilidade_rotacao-tronco-deitado', 'Rotação de tronco deitado', 'mobilidade', 202, array['open book','livro aberto']::text[]),
  ('mobilidade_circulos-ombro', 'Círculos de ombro', 'mobilidade', 203, array['circulos de ombro','rotação de ombros']::text[]),
  ('equilibrio_caminhada-calcanhar-ponta', 'Caminhada calcanhar-ponta', 'equilibrio', 204, array['calcanhar ponta','tandem walk']::text[])
) as v(id, name, gk, sort_order, aliases)
join lateral (select e.group_key, e.group_label, e.group_order from public.exercise_library e where e.group_key = v.gk order by e.sort_order limit 1) g on true
on conflict (id) do nothing;

-- ───────────────────────── Classificação dos 75 existentes + 5 novos (conhecimento de educação física; dúvida = NULL = pendente)
update public.exercise_library e set modality = v.modality, primary_muscle = v.pm, secondary_muscles = v.sm, equipment = v.eq, movement_pattern = v.pat,
  mobility_regions = v.reg, classified_at = now()
from (values
  ('costas_barra-fixa-assistida', 'forca', 'lats', array['biceps','forearms']::text[], 'maquina', 'puxar_vertical', '{}'::text[]),
  ('costas_barra-fixa-pronada', 'forca', 'lats', array['biceps','forearms']::text[], 'barra_fixa', 'puxar_vertical', '{}'::text[]),
  ('costas_barra-fixa-supinada', 'forca', 'lats', array['biceps','forearms']::text[], 'barra_fixa', 'puxar_vertical', '{}'::text[]),
  ('costas_hiperextensao-45', 'forca', 'lower_back', array['glutes','hamstrings']::text[], 'banco', 'dobradica_quadril', '{}'::text[]),
  ('costas_levantamento-terra', 'forca', 'glutes', array['hamstrings','lower_back','traps','forearms']::text[], 'barra', 'dobradica_quadril', '{}'::text[]),
  ('costas_terra-sumo', 'forca', 'glutes', array['quadriceps','hamstrings','lower_back']::text[], 'barra', 'dobradica_quadril', '{}'::text[]),
  ('costas_pulldown-bracos-estendidos', 'forca', 'lats', array['triceps']::text[], 'polia', 'puxar_vertical', '{}'::text[]),
  ('costas_puxada-neutra', 'forca', 'lats', array['biceps','forearms']::text[], 'polia', 'puxar_vertical', '{}'::text[]),
  ('costas_remada-baixa-polia', 'forca', 'lats', array['biceps','traps','lower_back']::text[], 'polia', 'puxar_horizontal', '{}'::text[]),
  ('costas_remada-cavalinho', 'forca', 'lats', array['biceps','traps','lower_back']::text[], 'barra', 'puxar_horizontal', '{}'::text[]),
  ('costas_remada-maquina', 'forca', 'lats', array['biceps','traps']::text[], 'maquina', 'puxar_horizontal', '{}'::text[]),
  ('core_abdominal-crunch', 'forca', 'abs', '{}'::text[], 'peso_corporal', 'core_flexao', '{}'::text[]),
  ('core_crunch-polia', 'forca', 'abs', '{}'::text[], 'polia', 'core_flexao', '{}'::text[]),
  ('core_elevacao-pernas', 'forca', 'abs', '{}'::text[], 'peso_corporal', 'core_flexao', '{}'::text[]),
  ('core_dead-bug', 'estabilidade', 'abs', '{}'::text[], 'peso_corporal', 'core_anti_movimento', array['core']::text[]),
  ('core_pallof-press', 'estabilidade', 'abs', array['shoulders']::text[], 'polia', 'core_anti_movimento', array['core']::text[]),
  ('core_perdigueiro', 'estabilidade', 'abs', array['lower_back','glutes']::text[], 'peso_corporal', 'core_anti_movimento', array['core']::text[]),
  ('core_prancha-toque-ombro', 'estabilidade', 'abs', array['shoulders']::text[], 'peso_corporal', 'core_anti_movimento', array['core']::text[]),
  ('core_prancha-frontal', 'estabilidade', 'abs', array['shoulders','glutes']::text[], 'peso_corporal', 'core_anti_movimento', array['core']::text[]),
  ('core_prancha-lateral', 'estabilidade', 'abs', array['shoulders','glutes']::text[], 'peso_corporal', 'core_anti_movimento', array['core']::text[]),
  ('peito_flexao-inclinada', 'forca', 'chest', array['triceps','shoulders']::text[], 'banco', 'empurrar_horizontal', '{}'::text[]),
  ('peito_supino-reto-halteres', 'forca', 'chest', array['triceps','shoulders']::text[], 'halteres', 'empurrar_horizontal', '{}'::text[]),
  ('peito_crucifixo-halteres', 'forca', 'chest', array['shoulders']::text[], 'halteres', 'isolador', '{}'::text[]),
  ('peito_peck-deck', 'forca', 'chest', array['shoulders']::text[], 'maquina', 'isolador', '{}'::text[]),
  ('peito_supino-declinado', 'forca', 'chest', array['triceps','shoulders']::text[], 'barra', 'empurrar_horizontal', '{}'::text[]),
  ('peito_supino-maquina', 'forca', 'chest', array['triceps','shoulders']::text[], 'maquina', 'empurrar_horizontal', '{}'::text[]),
  ('biceps_rosca-scott', 'forca', 'biceps', array['forearms']::text[], null::text, 'isolador', '{}'::text[]),
  ('biceps_rosca-alternada', 'forca', 'biceps', array['forearms']::text[], 'halteres', 'isolador', '{}'::text[]),
  ('biceps_rosca-concentrada', 'forca', 'biceps', array['forearms']::text[], 'halteres', 'isolador', '{}'::text[]),
  ('biceps_rosca-polia', 'forca', 'biceps', array['forearms']::text[], 'polia', 'isolador', '{}'::text[]),
  ('triceps_paralelas', 'forca', 'triceps', array['chest','shoulders']::text[], 'paralelas', 'empurrar_vertical', '{}'::text[]),
  ('triceps_mergulho-banco', 'forca', 'triceps', array['chest','shoulders']::text[], 'banco', 'empurrar_vertical', '{}'::text[]),
  ('triceps_coice-halter', 'forca', 'triceps', '{}'::text[], 'halteres', 'isolador', '{}'::text[]),
  ('triceps_corda-polia', 'forca', 'triceps', '{}'::text[], 'polia', 'isolador', '{}'::text[]),
  ('triceps_frances-halter', 'forca', 'triceps', '{}'::text[], 'halteres', 'isolador', '{}'::text[]),
  ('ombro_crucifixo-inverso', 'forca', 'shoulders', array['traps']::text[], 'halteres', 'isolador', '{}'::text[]),
  ('ombro_desenvolvimento-militar', 'forca', 'shoulders', array['triceps','traps']::text[], 'barra', 'empurrar_vertical', '{}'::text[]),
  ('ombro_desenvolvimento-maquina', 'forca', 'shoulders', array['triceps']::text[], 'maquina', 'empurrar_vertical', '{}'::text[]),
  ('gluteo_abducao-deitado', 'forca', 'glutes', '{}'::text[], 'peso_corporal', 'isolador', '{}'::text[]),
  ('gluteo_elevacao-pelvica-barra', 'forca', 'glutes', array['hamstrings']::text[], 'barra', 'dobradica_quadril', '{}'::text[]),
  ('posterior_terra-romeno-halteres', 'forca', 'hamstrings', array['glutes','lower_back','forearms']::text[], 'halteres', 'dobradica_quadril', '{}'::text[]),
  ('posterior_mesa-flexora', 'forca', 'hamstrings', array['calves']::text[], 'maquina', 'isolador', '{}'::text[]),
  ('posterior_flexao-nordica', 'forca', 'hamstrings', array['glutes','calves']::text[], 'peso_corporal', 'isolador', '{}'::text[]),
  ('posterior_good-morning', 'forca', 'hamstrings', array['glutes','lower_back']::text[], 'barra', 'dobradica_quadril', '{}'::text[]),
  ('quadriceps_agachamento-bulgaro', 'forca', 'quadriceps', array['glutes','hamstrings']::text[], null::text, 'avanco_unilateral', '{}'::text[]),
  ('quadriceps_agachamento-frontal', 'forca', 'quadriceps', array['glutes','abs']::text[], 'barra', 'agachar', '{}'::text[]),
  ('quadriceps_agachamento-goblet', 'forca', 'quadriceps', array['glutes','abs']::text[], null::text, 'agachar', '{}'::text[]),
  ('quadriceps_agachamento-smith', 'forca', 'quadriceps', array['glutes']::text[], 'smith', 'agachar', '{}'::text[]),
  ('quadriceps_agachamento-sumo', 'forca', 'quadriceps', array['glutes']::text[], 'halteres', 'agachar', '{}'::text[]),
  ('quadriceps_passada-caminhando', 'forca', 'quadriceps', array['glutes','hamstrings']::text[], 'halteres', 'avanco_unilateral', '{}'::text[]),
  ('quadriceps_sentar-levantar', 'forca', 'quadriceps', array['glutes']::text[], null::text, 'agachar', '{}'::text[]),
  ('quadriceps_step-up', 'forca', 'quadriceps', array['glutes']::text[], 'step', 'avanco_unilateral', '{}'::text[]),
  ('quadriceps_hack', 'forca', 'quadriceps', array['glutes']::text[], 'maquina', 'agachar', '{}'::text[]),
  ('quadriceps_leg-press-horizontal', 'forca', 'quadriceps', array['glutes','hamstrings']::text[], 'maquina', 'agachar', '{}'::text[]),
  ('abdutores_cadeira-abdutora', 'forca', 'glutes', '{}'::text[], 'maquina', 'isolador', '{}'::text[]),
  ('elastico_caminhada-lateral', 'forca', 'glutes', '{}'::text[], 'elastico', 'isolador', '{}'::text[]),
  ('elastico_remada', 'forca', 'lats', array['biceps','traps']::text[], 'elastico', 'puxar_horizontal', '{}'::text[]),
  ('elastico_rosca', 'forca', 'biceps', array['forearms']::text[], 'elastico', 'isolador', '{}'::text[]),
  ('funcional_kettlebell-swing', 'forca', 'glutes', array['hamstrings','lower_back','shoulders']::text[], 'kettlebell', 'dobradica_quadril', '{}'::text[]),
  ('equilibrio_apoio-unipodal', 'equilibrio', null::text, '{}'::text[], 'peso_corporal', 'equilibrio', array['equilibrio']::text[]),
  ('cardio_bicicleta', 'cardio', null::text, '{}'::text[], 'ergometro', 'cardio_ciclico', '{}'::text[]),
  ('cardio_burpee', 'cardio', null::text, '{}'::text[], 'peso_corporal', 'cardio_ciclico', '{}'::text[]),
  ('cardio_caminhada-esteira', 'cardio', null::text, '{}'::text[], 'ergometro', 'cardio_ciclico', '{}'::text[]),
  ('cardio_escalador', null::text, null::text, '{}'::text[], 'peso_corporal', 'cardio_ciclico', '{}'::text[]),
  ('cardio_marcha-estacionaria', 'cardio', null::text, '{}'::text[], 'peso_corporal', 'cardio_ciclico', '{}'::text[]),
  ('cardio_polichinelo', 'cardio', null::text, '{}'::text[], 'peso_corporal', 'cardio_ciclico', '{}'::text[]),
  ('cardio_remo-ergometro', 'cardio', null::text, '{}'::text[], 'ergometro', 'cardio_ciclico', '{}'::text[]),
  ('cardio_eliptico', 'cardio', null::text, '{}'::text[], 'ergometro', 'cardio_ciclico', '{}'::text[]),
  ('mobilidade_isquiotibiais', 'mobilidade', 'hamstrings', '{}'::text[], 'colchonete', 'mobilidade', array['quadril']::text[]),
  ('mobilidade_flexor-quadril', 'mobilidade', null::text, '{}'::text[], 'colchonete', 'mobilidade', array['quadril']::text[]),
  ('mobilidade_gato-camelo', 'mobilidade', null::text, '{}'::text[], 'colchonete', 'mobilidade', array['coluna_toracica','core']::text[]),
  ('mobilidade_tornozelo-parede', 'mobilidade', null::text, '{}'::text[], 'parede', 'mobilidade', array['tornozelo']::text[]),
  ('mobilidade_quadril-90-90', 'mobilidade', null::text, '{}'::text[], 'colchonete', 'mobilidade', array['quadril']::text[]),
  ('mobilidade_rotacao-toracica', 'mobilidade', null::text, '{}'::text[], 'colchonete', 'mobilidade', array['coluna_toracica']::text[]),
  ('mobilidade_wall-slide', 'mobilidade', null::text, '{}'::text[], 'parede', 'mobilidade', array['ombros','coluna_toracica']::text[]),
  ('mobilidade_alongamento-peitoral-porta', 'mobilidade', 'chest', '{}'::text[], 'parede', 'mobilidade', array['ombros']::text[]),
  ('mobilidade_agachamento-profundo', 'mobilidade', null::text, '{}'::text[], 'peso_corporal', 'mobilidade', array['quadril','tornozelo']::text[]),
  ('mobilidade_rotacao-tronco-deitado', 'mobilidade', null::text, '{}'::text[], 'colchonete', 'mobilidade', array['coluna_toracica']::text[]),
  ('mobilidade_circulos-ombro', 'mobilidade', null::text, '{}'::text[], 'peso_corporal', 'mobilidade', array['ombros']::text[]),
  ('equilibrio_caminhada-calcanhar-ponta', 'equilibrio', null::text, '{}'::text[], 'peso_corporal', 'equilibrio', array['equilibrio']::text[])
) as v(id, modality, pm, sm, eq, pat, reg) where e.id = v.id;

do $$ declare n int; p int; begin
  select count(*), count(*) filter (where classification_status = 'pendente') into n, p from public.exercise_library;
  if n <> 80 then raise exception 'esperado 80 exercícios, achei %', n; end if;
  if p <> 5 then raise exception 'esperado 5 pendentes de classificação, achei %', p; end if;
end $$;

-- ───────────────────────── Versões (histórico imutável da classificação)
create table if not exists public.exercise_library_versions (
  exercise_id text not null references public.exercise_library(id) on delete cascade,
  version int not null,
  modality text, primary_muscle text, secondary_muscles text[] not null default '{}', equipment text, movement_pattern text, mobility_regions text[] not null default '{}',
  changed_by uuid, changed_clinic uuid,
  changed_at timestamptz not null default now(),
  primary key (exercise_id, version)
);
insert into public.exercise_library_versions (exercise_id, version, modality, primary_muscle, secondary_muscles, equipment, movement_pattern, mobility_regions)
select id, classification_version, modality, primary_muscle, secondary_muscles, equipment, movement_pattern, mobility_regions from public.exercise_library
on conflict do nothing;

-- ───────────────────────── Quem é quem
-- equipe CLÍNICA da clínica (admin, ou profissional ativo sem papel só administrativo): Recepção, Financeiro e Estoque ficam de fora
create or replace function private.library_clinical_staff(p_clinic uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_clinic is not null and (
    private.is_clinic_admin(p_clinic)
    or exists (
      select 1 from public.professionals pr
       where pr.clinic_id = p_clinic and pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active'
         and not exists (select 1 from public.clinic_staff_roles r where r.professional_id = pr.id and r.clinic_id = p_clinic and r.role in ('recepcao','financeiro','estoquista'))))
$$;

-- edita a classificação: educador físico ou fisioterapeuta ativo, ou admin de uma clínica (nunca perfil só administrativo)
create or replace function private.exercise_library_editor() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.professionals pr
     where pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active'
       and private.library_clinical_staff(pr.clinic_id)
       and (private.is_clinic_admin(pr.clinic_id)
            or exists (select 1 from public.professional_disciplines d where d.professional_id = pr.id and d.discipline in ('educador_fisico','fisioterapeuta'))))
  or exists (select 1 from public.clinics c where c.owner_profile_id = private.current_profile_id() and private.is_clinic_admin(c.id))
$$;

-- leitura do dado de mobilidade: o próprio paciente ou equipe clínica com acesso a ele
create or replace function private.mobility_can_read(p_patient uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_self_patient(p_patient)
      or (private.can_access_patient(p_patient) and private.library_clinical_staff(private.patient_clinic(p_patient)))
$$;

-- define a meta: mesma regra do treino (educador físico/fisioterapeuta com vínculo) ou admin da clínica do paciente; sempre equipe clínica
create or replace function private.mobility_can_set_goal(p_patient uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_access_patient(p_patient) and private.library_clinical_staff(private.patient_clinic(p_patient))
     and (private.is_clinic_admin(private.patient_clinic(p_patient)) or private.can_write_discipline(p_patient, array['educador_fisico','fisioterapeuta']))
$$;

-- ───────────────────────── Editar a classificação (a versão sobe)
create or replace function public.update_exercise_classification(p_id text, p_modality text, p_primary_muscle text, p_secondary_muscles text[],
  p_equipment text, p_movement_pattern text, p_mobility_regions text[]) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.exercise_library; v_sec text[] := coalesce(p_secondary_muscles, '{}'); v_reg text[] := coalesce(p_mobility_regions, '{}');
        v_clinic uuid; v_status text; v_changed boolean;
begin
  if not private.exercise_library_editor() then raise exception 'not allowed to edit the exercise library' using errcode = '42501', hint = 'NOT_EDITOR'; end if;
  select * into e from public.exercise_library x where x.id = p_id for update;
  if not found then raise exception 'exercise not found' using errcode = 'P0002', hint = 'NOT_FOUND'; end if;
  if p_modality is not null and p_modality <> all (private.exercise_modalities()) then raise exception 'unknown modality' using errcode = '22023', hint = 'MODALITY_INVALID'; end if;
  if p_primary_muscle is not null and p_primary_muscle <> all (private.exercise_muscle_keys()) then raise exception 'unknown muscle' using errcode = '22023', hint = 'MUSCLE_INVALID'; end if;
  if not (v_sec <@ private.exercise_muscle_keys()) or cardinality(v_sec) > 5 then raise exception 'invalid secondary muscles' using errcode = '22023', hint = 'SECONDARY_INVALID'; end if;
  if p_primary_muscle is not null and p_primary_muscle = any (v_sec) then raise exception 'primary muscle cannot be secondary' using errcode = '22023', hint = 'SECONDARY_INVALID'; end if;
  if p_equipment is not null and p_equipment <> all (private.exercise_equipment_keys()) then raise exception 'unknown equipment' using errcode = '22023', hint = 'EQUIPMENT_INVALID'; end if;
  if p_movement_pattern is not null and p_movement_pattern <> all (private.exercise_pattern_keys()) then raise exception 'unknown movement pattern' using errcode = '22023', hint = 'PATTERN_INVALID'; end if;
  if not (v_reg <@ private.mobility_region_keys()) or cardinality(v_reg) > 3 then raise exception 'invalid mobility regions' using errcode = '22023', hint = 'REGION_INVALID'; end if;
  v_sec := (select coalesce(array_agg(distinct x order by x), '{}') from unnest(v_sec) x);
  v_reg := (select coalesce(array_agg(distinct x order by x), '{}') from unnest(v_reg) x);
  v_changed := (e.modality, e.primary_muscle, e.secondary_muscles, e.equipment, e.movement_pattern, e.mobility_regions)
               is distinct from (p_modality, p_primary_muscle, v_sec, p_equipment, p_movement_pattern, v_reg);
  if v_changed then
    select pr.clinic_id into v_clinic from public.professionals pr where pr.profile_id = private.current_profile_id() limit 1;
    update public.exercise_library set modality = p_modality, primary_muscle = p_primary_muscle, secondary_muscles = v_sec, equipment = p_equipment,
      movement_pattern = p_movement_pattern, mobility_regions = v_reg, classification_version = e.classification_version + 1, classified_at = now(),
      classified_by = private.current_profile_id(),
      -- o editor de treino lê muscle_groups: acompanha a classificação nova quando há músculo primário
      muscle_groups = case when p_primary_muscle is not null then array[p_primary_muscle] || v_sec else e.muscle_groups end
    where id = p_id returning * into e;
    insert into public.exercise_library_versions (exercise_id, version, modality, primary_muscle, secondary_muscles, equipment, movement_pattern, mobility_regions, changed_by, changed_clinic)
    values (e.id, e.classification_version, e.modality, e.primary_muscle, e.secondary_muscles, e.equipment, e.movement_pattern, e.mobility_regions, private.current_profile_id(), v_clinic);
  end if;
  return jsonb_build_object('id', e.id, 'version', e.classification_version, 'status', e.classification_status, 'changed', v_changed);
end $$;

-- ───────────────────────── Série executada guarda a versão da biblioteca que o paciente viu
alter table public.workout_set_logs add column if not exists exercise_library_id text, add column if not exists exercise_library_version int;
create or replace function private.exercise_norm(p_name text) returns text language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(translate(lower(p_name), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), '\s+', ' ', 'g'))
$$;
create or replace function private.tg_set_log_library_ref() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.exercise_library_id is null then
    select l.id, l.classification_version into new.exercise_library_id, new.exercise_library_version
      from public.exercise_library l
     where private.exercise_norm(l.name) = private.exercise_norm(new.exercise_name)
        or exists (select 1 from unnest(l.aliases) a where private.exercise_norm(a) = private.exercise_norm(new.exercise_name))
     order by (private.exercise_norm(l.name) = private.exercise_norm(new.exercise_name)) desc limit 1;
  end if;
  return new;
end $$;
drop trigger if exists workout_set_logs_library_ref on public.workout_set_logs;
create trigger workout_set_logs_library_ref before insert on public.workout_set_logs for each row execute function private.tg_set_log_library_ref();

-- ───────────────────────── Mobilidade: sessões e meta
create table if not exists public.mobility_sessions (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete cascade,
  performed_on date not null,
  duration_min int not null check (duration_min between 1 and 180),
  regions text[] not null check (cardinality(regions) between 1 and 6 and regions <@ private.mobility_region_keys()),
  exercises jsonb not null default '[]' check (jsonb_typeof(exercises) = 'array' and jsonb_array_length(exercises) <= 12),
  difficulty smallint not null check (difficulty between 0 and 10),
  context text not null default 'independente' check (context = any (private.mobility_contexts())),
  workout_name text check (workout_name is null or char_length(workout_name) <= 80),
  client_key uuid,
  source text not null default 'app',
  created_at timestamptz not null default now()
);
create index if not exists mobility_sessions_patient_idx on public.mobility_sessions (patient_id, performed_on desc);
create unique index if not exists mobility_sessions_client_key_uq on public.mobility_sessions (patient_id, client_key) where client_key is not null;

create table if not exists public.patient_mobility_goals (
  patient_id uuid primary key references public.patients(id) on delete cascade,
  sessions_per_week smallint not null check (sessions_per_week between 1 and 14),
  set_by uuid,
  updated_at timestamptz not null default now()
);

alter table public.mobility_sessions enable row level security;
alter table public.patient_mobility_goals enable row level security;
alter table public.exercise_library_versions enable row level security;
revoke all on public.mobility_sessions, public.patient_mobility_goals, public.exercise_library_versions from public, anon, authenticated;
grant select on public.mobility_sessions, public.patient_mobility_goals, public.exercise_library_versions to authenticated;
drop policy if exists mobility_sessions_select on public.mobility_sessions;
create policy mobility_sessions_select on public.mobility_sessions for select to authenticated using (private.mobility_can_read(patient_id));
drop policy if exists patient_mobility_goals_select on public.patient_mobility_goals;
create policy patient_mobility_goals_select on public.patient_mobility_goals for select to authenticated using (private.mobility_can_read(patient_id));
drop policy if exists exercise_library_versions_select on public.exercise_library_versions;
create policy exercise_library_versions_select on public.exercise_library_versions for select to authenticated using (private.exercise_library_editor());

-- semana de segunda a domingo (BRT): feito x meta. Sem meta: goal e pct nulos (nunca 0%).
create or replace function private.mobility_week(p_patient uuid, p_week_start date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_start date; v_end date; v_done int; v_min int; v_goal int; v_sessions jsonb;
begin
  v_start := date_trunc('week', coalesce(p_week_start, (now() at time zone 'America/Sao_Paulo')::date)::timestamp)::date;
  v_end := v_start + 6;
  select count(*), coalesce(sum(duration_min), 0) into v_done, v_min from public.mobility_sessions where patient_id = p_patient and performed_on between v_start and v_end;
  select g.sessions_per_week into v_goal from public.patient_mobility_goals g where g.patient_id = p_patient;
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'performed_on', s.performed_on, 'duration_min', s.duration_min, 'regions', to_jsonb(s.regions),
           'difficulty', s.difficulty, 'context', s.context, 'workout_name', s.workout_name, 'exercises', s.exercises) order by s.performed_on desc, s.created_at desc), '[]'::jsonb)
    into v_sessions from (select * from public.mobility_sessions where patient_id = p_patient and performed_on between v_start and v_end order by performed_on desc, created_at desc limit 50) s;
  return jsonb_build_object('week_start', v_start, 'week_end', v_end, 'done', v_done, 'minutes', v_min, 'goal', v_goal,
    'pct', case when v_goal is null then null else least(100, round(v_done * 100.0 / v_goal)::int) end,
    'extra', case when v_goal is null then 0 else greatest(v_done - v_goal, 0) end, 'sessions', v_sessions);
end $$;

create or replace function public.my_mobility_week(p_week_start date default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_pat uuid := private.current_patient_id();
begin
  if v_pat is null then raise exception 'only patients use this' using errcode = '42501', hint = 'NOT_PATIENT'; end if;
  return private.mobility_week(v_pat, p_week_start);
end $$;

create or replace function public.patient_mobility_week(p_patient uuid, p_week_start date default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if p_patient is null or not private.can_access_patient(p_patient) or not private.library_clinical_staff(private.patient_clinic(p_patient)) then
    raise exception 'not allowed to read this patient' using errcode = '42501', hint = 'NOT_ALLOWED'; end if;
  return private.mobility_week(p_patient, p_week_start) || jsonb_build_object('can_set_goal', private.mobility_can_set_goal(p_patient));
end $$;

create or replace function public.set_mobility_goal(p_patient uuid, p_sessions int) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_patient is null or not private.mobility_can_set_goal(p_patient) then raise exception 'not allowed to set this goal' using errcode = '42501', hint = 'NOT_ALLOWED'; end if;
  if p_sessions is null then
    delete from public.patient_mobility_goals where patient_id = p_patient;
    return jsonb_build_object('goal', null);
  end if;
  if p_sessions < 1 or p_sessions > private.mobility_goal_max() then raise exception 'goal must be 1 to % sessions a week', private.mobility_goal_max() using errcode = '22023', hint = 'GOAL_INVALID'; end if;
  insert into public.patient_mobility_goals (patient_id, sessions_per_week, set_by) values (p_patient, p_sessions, private.current_profile_id())
    on conflict (patient_id) do update set sessions_per_week = excluded.sessions_per_week, set_by = excluded.set_by, updated_at = now();
  return jsonb_build_object('goal', p_sessions);
end $$;

-- o paciente registra a PRÓPRIA sessão (idempotente por client_key)
create or replace function public.log_mobility_session(p_regions text[], p_duration_min int, p_difficulty int, p_exercise_ids text[] default '{}',
  p_context text default 'independente', p_workout_name text default null, p_performed_on date default null, p_client_key uuid default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_pat uuid := private.current_patient_id(); v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_day date;
        v_ids text[] := coalesce(p_exercise_ids, '{}'); v_snap jsonb; v_row public.mobility_sessions; v_regions text[] := coalesce(p_regions, '{}');
begin
  if v_pat is null then raise exception 'only patients log mobility' using errcode = '42501', hint = 'NOT_PATIENT'; end if;
  if not private.clinic_is_operational(private.patient_clinic(v_pat)) then raise exception 'clinic is not operational' using errcode = '42501', hint = 'CLINIC_INACTIVE'; end if;
  if cardinality(v_regions) < 1 or not (v_regions <@ private.mobility_region_keys()) then raise exception 'choose at least one valid region' using errcode = '22023', hint = 'REGION_INVALID'; end if;
  if p_duration_min is null or p_duration_min < 1 or p_duration_min > 180 then raise exception 'duration must be 1 to 180 minutes' using errcode = '22023', hint = 'DURATION_INVALID'; end if;
  if p_difficulty is null or p_difficulty < 0 or p_difficulty > 10 then raise exception 'difficulty must be 0 to 10' using errcode = '22023', hint = 'DIFFICULTY_INVALID'; end if;
  if p_context is null or p_context <> all (private.mobility_contexts()) then raise exception 'invalid context' using errcode = '22023', hint = 'CONTEXT_INVALID'; end if;
  v_day := coalesce(p_performed_on, v_today);
  if v_day > v_today or v_day < v_today - 7 then raise exception 'date must be within the last 7 days' using errcode = '22023', hint = 'DATE_INVALID'; end if;
  if cardinality(v_ids) > 12 or (select count(distinct x) from unnest(v_ids) x) <> cardinality(v_ids) then raise exception 'too many or repeated exercises' using errcode = '22023', hint = 'EXERCISES_INVALID'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'version', l.classification_version) order by array_position(v_ids, l.id)), '[]'::jsonb) into v_snap
    from public.exercise_library l where l.id = any (v_ids) and l.active and l.modality in ('mobilidade','equilibrio','estabilidade');
  if jsonb_array_length(v_snap) <> cardinality(v_ids) then raise exception 'exercise is not a mobility, balance or stability exercise' using errcode = '22023', hint = 'EXERCISES_INVALID'; end if;
  if p_client_key is not null then
    select * into v_row from public.mobility_sessions s where s.patient_id = v_pat and s.client_key = p_client_key;
    if found then return jsonb_build_object('id', v_row.id, 'duplicate', true, 'week', private.mobility_week(v_pat, v_row.performed_on)); end if;
  end if;
  insert into public.mobility_sessions (patient_id, performed_on, duration_min, regions, exercises, difficulty, context, workout_name, client_key)
  values (v_pat, v_day, p_duration_min, (select array_agg(distinct x order by x) from unnest(v_regions) x), v_snap, p_difficulty, p_context, nullif(btrim(coalesce(p_workout_name, '')), ''), p_client_key)
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'duplicate', false, 'week', private.mobility_week(v_pat, v_day));
end $$;

-- ───────────────────────── Permissões
revoke all on function private.exercise_modalities(), private.exercise_muscle_keys(), private.exercise_equipment_keys(), private.exercise_pattern_keys(),
  private.mobility_region_keys(), private.mobility_contexts(), private.mobility_goal_max(), private.exercise_class_status(text, text, text, text, text[]),
  private.library_clinical_staff(uuid), private.exercise_library_editor(), private.mobility_can_read(uuid), private.mobility_can_set_goal(uuid),
  private.mobility_week(uuid, date), private.exercise_norm(text), private.tg_set_log_library_ref() from public, anon, authenticated;
grant execute on function private.library_clinical_staff(uuid), private.exercise_library_editor(), private.mobility_can_read(uuid) to authenticated;   -- as policies chamam como o próprio usuário (só sim/não)
revoke all on function public.update_exercise_classification(text, text, text, text[], text, text, text[]), public.my_mobility_week(date),
  public.patient_mobility_week(uuid, date), public.set_mobility_goal(uuid, int),
  public.log_mobility_session(text[], int, int, text[], text, text, date, uuid) from public, anon;
grant execute on function public.update_exercise_classification(text, text, text, text[], text, text, text[]), public.my_mobility_week(date),
  public.patient_mobility_week(uuid, date), public.set_mobility_goal(uuid, int),
  public.log_mobility_session(text[], int, int, text[], text, text, date, uuid) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261204100000','20261204100000_c2055_e1_biblioteca_mobilidade.sql','C2055-E1: biblioteca estruturada (modalidade, músculo primário/secundário, equipamento, padrão, região, versão) para os 75 exercícios + 5 de mobilidade/equilíbrio sem mídia; edição versionada; mobilidade como modalidade acompanhada (mobility_sessions, meta semanal, semana feito/meta).','C2055-E1')
on conflict (version) do nothing;
