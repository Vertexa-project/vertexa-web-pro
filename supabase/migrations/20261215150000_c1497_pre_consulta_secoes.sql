-- =====================================================================================
-- Quadro #1497 — Pré-consulta por SEÇÃO e por ÁREA (questionário Cardiologia e Nutrição da Dra. Juliana).
-- Aditiva e compatível: pergunta sem section/area continua valendo como antes (tudo 'geral', uma lista só).
--
--   1) Pergunta aceita 2 campos opcionais: section (título da seção, até 80) e area ('geral' | 'cardio' | 'nutri' | 'ambas').
--      'ambas' = pergunta só para quem escolheu as duas especialidades (parte "Anamnese integrada" do PDF).
--      Ausente = 'geral'. Limite da lista sobe de 20 para 120 perguntas.
--   2) pre_consultas.area_escolhida ('cardio' | 'nutri' | 'ambas', null = nada escolhido / questionário sem áreas).
--   3) save_pre_consulta_draft / submit_pre_consulta ganham p_area (default null; app antigo com 2 argumentos segue funcionando).
--      Visíveis = perguntas 'geral' + as da área escolhida ('ambas' = todas). Só as visíveis são limpas e guardadas.
--      Questionário com perguntas de área exige a área ao enviar (rascunho sem área guarda só as gerais).
--   4) private.pre_consulta_questionario_cardio_nutri(): o questionário da cliente, sem repetição. NÃO é gravado em clínica nenhuma
--      por esta migração; ver supabase/scripts/c1497_aplicar_questionario.sql.
--
-- Rollback (manual, só se nenhuma pré-consulta usar o recurso):
--   drop function public.save_pre_consulta_draft(uuid, jsonb, text), public.submit_pre_consulta(uuid, jsonb, text),
--     private.pre_consulta_questionario_cardio_nutri(), private.pre_consulta_question_visible(jsonb, text),
--     private.pre_consulta_clean_answers(jsonb, jsonb, text);
--   alter table public.pre_consultas drop column area_escolhida;
--   e recriar private.pre_consulta_clean_questions (1 a 20, sem section/area), private.pre_consulta_clean_answers(jsonb, jsonb),
--   public.save_pre_consulta_draft(uuid, jsonb) e public.submit_pre_consulta(uuid, jsonb) com o texto de 20261124100000_auto_a1_pre_consulta.sql
--   (e os mesmos revoke/grant). Pedidos já enviados com perguntas de seção/área ficam com o retrato guardado; só deixam de validar novos envios.
-- =====================================================================================

-- ───────────────────────── 1) Validação das perguntas (1 a 120; section e area opcionais)
create or replace function private.pre_consulta_clean_questions(p jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare q jsonb; out jsonb := '[]'::jsonb; item jsonb; v_id text; v_label text; v_type text; v_section text; v_area text; seen text[] := '{}';
begin
  if p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) not between 1 and 120 then
    raise exception 'pre_consulta: lista de perguntas inválida (1 a 120)' using errcode = '22023';
  end if;
  for q in select value from jsonb_array_elements(p) loop
    v_id := lower(btrim(coalesce(q->>'id','')));
    v_label := btrim(coalesce(q->>'label',''));
    v_type := coalesce(nullif(q->>'type',''), 'long');
    v_section := nullif(btrim(coalesce(q->>'section','')), '');
    v_area := nullif(btrim(coalesce(q->>'area','')), '');
    if v_id !~ '^[a-z0-9_]{1,40}$' or v_id = any(seen) then raise exception 'pre_consulta: id de pergunta inválido ou repetido' using errcode = '22023'; end if;
    if char_length(v_label) not between 3 and 240 then raise exception 'pre_consulta: texto da pergunta inválido' using errcode = '22023'; end if;
    if v_type not in ('short','long') then raise exception 'pre_consulta: tipo de pergunta inválido' using errcode = '22023'; end if;
    if v_section is not null and char_length(v_section) > 80 then raise exception 'pre_consulta: título de seção inválido (até 80)' using errcode = '22023'; end if;
    if v_area is not null and v_area not in ('geral','cardio','nutri','ambas') then raise exception 'pre_consulta: área da pergunta inválida' using errcode = '22023'; end if;
    seen := seen || v_id;
    item := jsonb_build_object('id', v_id, 'label', v_label, 'type', v_type);
    if v_section is not null then item := item || jsonb_build_object('section', v_section); end if;
    if v_area is not null then item := item || jsonb_build_object('area', v_area); end if;
    out := out || jsonb_build_array(item);
  end loop;
  return out;
end $$;

-- ───────────────────────── 2) Área escolhida pelo paciente
alter table public.pre_consultas add column if not exists area_escolhida text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'pre_consultas_area_escolhida_check' and conrelid = 'public.pre_consultas'::regclass) then
    alter table public.pre_consultas add constraint pre_consultas_area_escolhida_check
      check (area_escolhida is null or area_escolhida in ('cardio','nutri','ambas'));
  end if;
end $$;

-- ───────────────────────── 3) Visibilidade por área e respostas
create or replace function private.pre_consulta_question_visible(p_question jsonb, p_area text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_question->>'area','geral') = 'geral'
      or p_area = 'ambas'
      or coalesce(p_question->>'area','geral') = p_area
$$;

create or replace function private.pre_consulta_has_area_questions(p_questions jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select exists (select 1 from jsonb_array_elements(p_questions) e where coalesce(e->>'area','geral') <> 'geral')
$$;

drop function if exists private.pre_consulta_clean_answers(jsonb, jsonb);
create or replace function private.pre_consulta_clean_answers(p_questions jsonb, p_answers jsonb, p_area text default null)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare out jsonb := '{}'::jsonb; q jsonb; v text;
begin
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then raise exception 'pre_consulta: respostas inválidas' using errcode = '22023'; end if;
  for q in select value from jsonb_array_elements(p_questions) loop
    if not private.pre_consulta_question_visible(q, p_area) then continue; end if;
    v := btrim(coalesce(p_answers->>(q->>'id'), ''));
    if v <> '' then
      if char_length(v) > 2000 then raise exception 'pre_consulta: resposta longa demais' using errcode = '22023'; end if;
      out := out || jsonb_build_object(q->>'id', v);
    end if;
  end loop;
  return out;
end $$;

drop function if exists public.save_pre_consulta_draft(uuid, jsonb);
create or replace function public.save_pre_consulta_draft(p_id uuid, p_answers jsonb, p_area text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.pre_consultas%rowtype; v_area text;
begin
  select * into r from public.pre_consultas where id = p_id;
  if r.id is null or not private.is_self_patient(r.patient_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if r.status not in ('enviada','rascunho') then raise exception 'pre_consulta: pedido já respondido ou cancelado' using errcode = '22023'; end if;
  if p_area is not null and p_area not in ('cardio','nutri','ambas') then raise exception 'pre_consulta: área inválida' using errcode = '22023'; end if;
  v_area := case when private.pre_consulta_has_area_questions(r.questions) then coalesce(p_area, r.area_escolhida) end;
  update public.pre_consultas
     set answers = private.pre_consulta_clean_answers(r.questions, p_answers, v_area), area_escolhida = v_area,
         status = 'rascunho', draft_saved_at = now()
   where id = p_id;
end $$;

drop function if exists public.submit_pre_consulta(uuid, jsonb);
create or replace function public.submit_pre_consulta(p_id uuid, p_answers jsonb, p_area text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.pre_consultas%rowtype; v_ans jsonb; v_files int; v_area text;
begin
  select * into r from public.pre_consultas where id = p_id for update;
  if r.id is null or not private.is_self_patient(r.patient_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if r.status not in ('enviada','rascunho') then raise exception 'pre_consulta: pedido já respondido ou cancelado' using errcode = '22023'; end if;
  if p_area is not null and p_area not in ('cardio','nutri','ambas') then raise exception 'pre_consulta: área inválida' using errcode = '22023'; end if;
  if private.pre_consulta_has_area_questions(r.questions) then
    v_area := coalesce(p_area, r.area_escolhida);
    if v_area is null then raise exception 'pre_consulta: escolha a especialidade (Cardiologia, Nutrição ou as duas)' using errcode = '22023'; end if;
  end if;
  v_ans := private.pre_consulta_clean_answers(r.questions, p_answers, v_area);
  select count(*) into v_files from public.pre_consulta_files where pre_consulta_id = p_id;
  if v_ans = '{}'::jsonb and v_files = 0 then raise exception 'pre_consulta: responda ao menos uma pergunta ou anexe um exame' using errcode = '22023'; end if;
  update public.pre_consultas set answers = v_ans, area_escolhida = v_area, status = 'respondida', answered_at = now() where id = p_id;
end $$;

-- ───────────────────────── 4) Questionário da cliente (Cardiologia e Nutrição), sem repetição
-- Fonte: questionario_pre_consulta_anamnese_cardiologia_nutricao.pdf (partes 1 a 4; a 5 é do profissional e a 6 é o aviso de segurança).
-- Espelho em src/lib/domain/preConsultaCardioNutri.ts (teste confere o JSON abaixo, item a item).
create or replace function private.pre_consulta_questionario_cardio_nutri()
returns jsonb language sql immutable set search_path = '' as $$
  select $json$[
  {"id": "profissao", "label": "Qual é a sua profissão?", "type": "short", "section": "Identificação do paciente", "area": "geral"},
  {"id": "estado_civil", "label": "Qual é o seu estado civil?", "type": "short", "section": "Identificação do paciente", "area": "geral"},
  {"id": "primeira_consulta", "label": "É a primeira consulta com este profissional?", "type": "short", "section": "Identificação do paciente", "area": "geral"},
  {"id": "como_conheceu", "label": "Como conheceu a clínica ou o profissional?", "type": "short", "section": "Identificação do paciente", "area": "geral"},
  {"id": "motivo_consulta", "label": "Qual é o principal motivo da consulta?", "type": "long", "section": "Identificação do paciente", "area": "geral"},
  {"id": "expectativa", "label": "O que espera alcançar com o acompanhamento?", "type": "long", "section": "Identificação do paciente", "area": "geral"},
  {"id": "doencas", "label": "Possui diagnóstico de hipertensão arterial, diabetes, colesterol/triglicerídeos elevados, doença renal, problema na tireoide ou outra doença crônica?", "type": "long", "section": "Saúde e hábitos (Cardiologia e Nutrição)", "area": "geral"},
  {"id": "medicamentos", "label": "Quais medicamentos utiliza atualmente? Informe dose e frequência, se souber.", "type": "long", "section": "Saúde e hábitos (Cardiologia e Nutrição)", "area": "geral"},
  {"id": "suplementos", "label": "Utiliza vitaminas, suplementos ou outros produtos?", "type": "long", "section": "Saúde e hábitos (Cardiologia e Nutrição)", "area": "geral"},
  {"id": "alergia_medicamento", "label": "Já apresentou alergia ou reação a algum medicamento?", "type": "short", "section": "Saúde e hábitos (Cardiologia e Nutrição)", "area": "geral"},
  {"id": "peso_altura", "label": "Qual é seu peso e altura atuais?", "type": "short", "section": "Saúde e hábitos (Cardiologia e Nutrição)", "area": "geral"},
  {"id": "variacao_peso", "label": "Houve alteração de peso nos últimos seis meses? Quanto? Percebeu mudanças recentes na disposição física?", "type": "long", "section": "Saúde e hábitos (Cardiologia e Nutrição)", "area": "geral"},
  {"id": "atividade_fisica", "label": "Pratica atividade física (como musculação ou exercícios aeróbicos)? Qual modalidade e quantas vezes por semana?", "type": "long", "section": "Saúde e hábitos (Cardiologia e Nutrição)", "area": "geral"},
  {"id": "sono", "label": "Quantas horas dorme por noite? Considera o sono reparador?", "type": "long", "section": "Saúde e hábitos (Cardiologia e Nutrição)", "area": "geral"},
  {"id": "estresse", "label": "Como classificaria seu nível de estresse?", "type": "long", "section": "Saúde e hábitos (Cardiologia e Nutrição)", "area": "geral"},
  {"id": "card_dor_peito", "label": "Sente dor ou desconforto no peito? Descreva localização, duração e intensidade.", "type": "long", "section": "Cardiologia — A. Queixa principal e sintomas", "area": "cardio"},
  {"id": "card_falta_ar", "label": "Sente falta de ar durante atividades físicas ou em repouso?", "type": "long", "section": "Cardiologia — A. Queixa principal e sintomas", "area": "cardio"},
  {"id": "card_palpitacoes", "label": "Já sentiu palpitações ou o coração acelerado/irregular?", "type": "long", "section": "Cardiologia — A. Queixa principal e sintomas", "area": "cardio"},
  {"id": "card_tontura_desmaio", "label": "Costuma sentir tontura ou já teve desmaio/perda de consciência?", "type": "long", "section": "Cardiologia — A. Queixa principal e sintomas", "area": "cardio"},
  {"id": "card_cansaco", "label": "Sente cansaço excessivo, em atividades físicas ou sem motivo aparente?", "type": "long", "section": "Cardiologia — A. Queixa principal e sintomas", "area": "cardio"},
  {"id": "card_inchaco", "label": "Apresenta inchaço nas pernas, tornozelos ou pés?", "type": "long", "section": "Cardiologia — A. Queixa principal e sintomas", "area": "cardio"},
  {"id": "card_falta_ar_noite", "label": "Acorda durante a noite com falta de ar ou precisa de mais travesseiros para dormir?", "type": "long", "section": "Cardiologia — A. Queixa principal e sintomas", "area": "cardio"},
  {"id": "card_dor_pernas", "label": "Sente dor nas pernas ao caminhar que melhora ao parar?", "type": "long", "section": "Cardiologia — A. Queixa principal e sintomas", "area": "cardio"},
  {"id": "card_inicio_sintomas", "label": "Quando os sintomas começaram? Com que frequência acontecem?", "type": "long", "section": "Cardiologia — A. Queixa principal e sintomas", "area": "cardio"},
  {"id": "card_esforco_repouso", "label": "Os sintomas aparecem durante esforço ou também em repouso? Estão piorando?", "type": "long", "section": "Cardiologia — A. Queixa principal e sintomas", "area": "cardio"},
  {"id": "card_eventos", "label": "Já teve infarto, AVC (derrame), arritmia ou insuficiência cardíaca?", "type": "long", "section": "Cardiologia — B. Histórico de saúde", "area": "cardio"},
  {"id": "card_procedimentos", "label": "Já realizou cirurgia cardíaca, cateterismo ou angioplastia?", "type": "long", "section": "Cardiologia — B. Histórico de saúde", "area": "cardio"},
  {"id": "card_internacao", "label": "Já foi internado por algum problema cardiovascular? Quando e por qual motivo?", "type": "long", "section": "Cardiologia — B. Histórico de saúde", "area": "cardio"},
  {"id": "card_fam_doenca", "label": "Algum familiar próximo possui doença cardíaca, hipertensão ou diabetes?", "type": "long", "section": "Cardiologia — C. Histórico familiar", "area": "cardio"},
  {"id": "card_fam_infarto_avc", "label": "Há histórico familiar de infarto ou AVC?", "type": "long", "section": "Cardiologia — C. Histórico familiar", "area": "cardio"},
  {"id": "card_fam_morte_subita", "label": "Algum familiar faleceu subitamente por causa cardíaca?", "type": "long", "section": "Cardiologia — C. Histórico familiar", "area": "cardio"},
  {"id": "card_fam_precoce", "label": "Algum familiar teve doença cardiovascular precocemente (antes dos 55 anos, se homem, ou 65 anos, se mulher)?", "type": "long", "section": "Cardiologia — C. Histórico familiar", "area": "cardio"},
  {"id": "card_fumo", "label": "Fuma ou já fumou? Se sim, por quanto tempo e em qual quantidade?", "type": "long", "section": "Cardiologia — D. Hábitos e estilo de vida", "area": "cardio"},
  {"id": "card_alcool", "label": "Consome bebidas alcoólicas? Com que frequência?", "type": "short", "section": "Cardiologia — D. Hábitos e estilo de vida", "area": "cardio"},
  {"id": "card_alimentacao_sal", "label": "Como considera sua alimentação? Consome muito sal ou ultraprocessados?", "type": "long", "section": "Cardiologia — D. Hábitos e estilo de vida", "area": "cardio"},
  {"id": "card_ecg_eco", "label": "Quando realizou o último eletrocardiograma ou ecocardiograma?", "type": "short", "section": "Cardiologia — E. Medicamentos e exames", "area": "cardio"},
  {"id": "card_testes", "label": "Já realizou teste ergométrico, Holter ou MAPA?", "type": "short", "section": "Cardiologia — E. Medicamentos e exames", "area": "cardio"},
  {"id": "card_exames_recentes", "label": "Possui exames recentes de colesterol, glicemia e função renal para apresentar?", "type": "short", "section": "Cardiologia — E. Medicamentos e exames", "area": "cardio"},
  {"id": "card_pressao_fc", "label": "Sabe informar sua pressão arterial habitual e frequência cardíaca em repouso?", "type": "short", "section": "Cardiologia — F. Dados complementares", "area": "cardio"},
  {"id": "nutri_objetivo", "label": "Qual é seu principal objetivo: emagrecer, ganhar massa muscular, melhorar a saúde ou outro?", "type": "long", "section": "Nutrição — A. Objetivos nutricionais", "area": "nutri"},
  {"id": "nutri_meta", "label": "Possui uma meta específica de peso ou composição corporal?", "type": "short", "section": "Nutrição — A. Objetivos nutricionais", "area": "nutri"},
  {"id": "nutri_acomp_anterior", "label": "Já realizou acompanhamento nutricional? O que funcionou ou não funcionou?", "type": "long", "section": "Nutrição — A. Objetivos nutricionais", "area": "nutri"},
  {"id": "nutri_condicao_alimentar", "label": "Existe alguma condição de saúde que deseja controlar por meio da alimentação?", "type": "long", "section": "Nutrição — A. Objetivos nutricionais", "area": "nutri"},
  {"id": "nutri_maior_menor_peso", "label": "Qual foi seu maior e menor peso na vida adulta?", "type": "short", "section": "Nutrição — B. Histórico corporal", "area": "nutri"},
  {"id": "nutri_gordura", "label": "Conhece seu percentual de gordura ou já realizou avaliação de composição corporal?", "type": "short", "section": "Nutrição — B. Histórico corporal", "area": "nutri"},
  {"id": "nutri_satisfacao_corpo", "label": "Como avalia sua satisfação com seu corpo atualmente?", "type": "long", "section": "Nutrição — B. Histórico corporal", "area": "nutri"},
  {"id": "nutri_gastro", "label": "Tem problemas gastrointestinais, refluxo, gastrite ou azia?", "type": "long", "section": "Nutrição — C. Histórico clínico", "area": "nutri"},
  {"id": "nutri_intestino_sintomas", "label": "Apresenta constipação, diarreia, gases, inchaço ou desconforto abdominal frequente?", "type": "long", "section": "Nutrição — C. Histórico clínico", "area": "nutri"},
  {"id": "nutri_intolerancia", "label": "Possui intolerância à lactose, alergia alimentar ou outra restrição?", "type": "long", "section": "Nutrição — C. Histórico clínico", "area": "nutri"},
  {"id": "nutri_cirurgia", "label": "Já realizou alguma cirurgia? Qual e quando?", "type": "long", "section": "Nutrição — C. Histórico clínico", "area": "nutri"},
  {"id": "nutri_refeicoes", "label": "Quantas refeições costuma fazer por dia e em quais horários?", "type": "long", "section": "Nutrição — D. Hábitos alimentares", "area": "nutri"},
  {"id": "nutri_o_que_come", "label": "O que costuma consumir no café da manhã, almoço, jantar e lanches?", "type": "long", "section": "Nutrição — D. Hábitos alimentares", "area": "nutri"},
  {"id": "nutri_hortifruti", "label": "Consome frutas, verduras e legumes regularmente?", "type": "short", "section": "Nutrição — D. Hábitos alimentares", "area": "nutri"},
  {"id": "nutri_ultraprocessados", "label": "Com que frequência consome frituras, doces, refrigerantes e ultraprocessados?", "type": "short", "section": "Nutrição — D. Hábitos alimentares", "area": "nutri"},
  {"id": "nutri_comer_fora", "label": "Quantas vezes por semana come fora ou pede delivery?", "type": "short", "section": "Nutrição — D. Hábitos alimentares", "area": "nutri"},
  {"id": "nutri_pula_repete", "label": "Costuma pular refeições, repetir o prato ou sentir fome durante a noite?", "type": "long", "section": "Nutrição — D. Hábitos alimentares", "area": "nutri"},
  {"id": "nutri_nao_gosta", "label": "Quais alimentos não gosta ou prefere não consumir?", "type": "long", "section": "Nutrição — D. Hábitos alimentares", "area": "nutri"},
  {"id": "nutri_agua", "label": "Quantos litros de água costuma beber por dia?", "type": "short", "section": "Nutrição — E. Hidratação e funcionamento intestinal", "area": "nutri"},
  {"id": "nutri_cafe", "label": "Consome café ou bebidas energéticas? Em qual quantidade?", "type": "short", "section": "Nutrição — E. Hidratação e funcionamento intestinal", "area": "nutri"},
  {"id": "nutri_evacuacao", "label": "Com que frequência evacua?", "type": "short", "section": "Nutrição — E. Hidratação e funcionamento intestinal", "area": "nutri"},
  {"id": "nutri_fezes", "label": "Como costuma ser a consistência das fezes?", "type": "short", "section": "Nutrição — E. Hidratação e funcionamento intestinal", "area": "nutri"},
  {"id": "nutri_comer_emocional", "label": "Costuma comer por ansiedade, estresse ou tédio?", "type": "long", "section": "Nutrição — F. Comportamento alimentar", "area": "nutri"},
  {"id": "nutri_controle_quantidade", "label": "Sente dificuldade para controlar a quantidade de comida?", "type": "long", "section": "Nutrição — F. Comportamento alimentar", "area": "nutri"},
  {"id": "nutri_compulsao", "label": "Tem episódios de compulsão alimentar ou sensação de perda de controle?", "type": "long", "section": "Nutrição — F. Comportamento alimentar", "area": "nutri"},
  {"id": "nutri_culpa", "label": "Costuma sentir culpa após comer?", "type": "long", "section": "Nutrição — F. Comportamento alimentar", "area": "nutri"},
  {"id": "nutri_dietas_restritivas", "label": "Faz ou já fez dietas muito restritivas?", "type": "long", "section": "Nutrição — F. Comportamento alimentar", "area": "nutri"},
  {"id": "nutri_relacao_comida", "label": "Como descreveria sua relação com a comida?", "type": "long", "section": "Nutrição — F. Comportamento alimentar", "area": "nutri"},
  {"id": "nutri_rotina_trabalho", "label": "Qual é seu horário habitual de trabalho e como é sua rotina?", "type": "long", "section": "Nutrição — G. Rotina e atividade física", "area": "nutri"},
  {"id": "nutri_sedentaria", "label": "Sua rotina é predominantemente sedentária?", "type": "short", "section": "Nutrição — G. Rotina e atividade física", "area": "nutri"},
  {"id": "nutri_treino_duracao", "label": "Qual é a duração e o horário habitual dos treinos?", "type": "short", "section": "Nutrição — G. Rotina e atividade física", "area": "nutri"},
  {"id": "nutri_favoritos", "label": "Quais são seus alimentos favoritos e quais não deseja incluir no plano?", "type": "long", "section": "Nutrição — H. Preferências e planejamento alimentar", "area": "nutri"},
  {"id": "nutri_preferencia", "label": "Segue alguma preferência alimentar (vegetariana, vegana ou outra)?", "type": "short", "section": "Nutrição — H. Preferências e planejamento alimentar", "area": "nutri"},
  {"id": "nutri_preparo", "label": "Tem facilidade para preparar as próprias refeições?", "type": "short", "section": "Nutrição — H. Preferências e planejamento alimentar", "area": "nutri"},
  {"id": "nutri_marmita", "label": "Costuma levar marmita para o trabalho?", "type": "short", "section": "Nutrição — H. Preferências e planejamento alimentar", "area": "nutri"},
  {"id": "nutri_orcamento", "label": "Qual é o orçamento aproximado disponível para alimentação?", "type": "short", "section": "Nutrição — H. Preferências e planejamento alimentar", "area": "nutri"},
  {"id": "nutri_refeicoes_expediente", "label": "Quantas refeições consegue realizar durante o expediente?", "type": "short", "section": "Nutrição — H. Preferências e planejamento alimentar", "area": "nutri"},
  {"id": "nutri_dificuldades", "label": "Existe alguma dificuldade que possa atrapalhar a adesão ao plano alimentar ou a manter hábitos saudáveis?", "type": "long", "section": "Nutrição — H. Preferências e planejamento alimentar", "area": "nutri"},
  {"id": "int_sal_orientacao", "label": "Já recebeu orientação para reduzir o consumo de sal ou sódio?", "type": "short", "section": "Anamnese integrada — Saúde cardiovascular e metabólica", "area": "ambas"},
  {"id": "int_mudanca_alimentar", "label": "Seu médico já recomendou alguma mudança alimentar?", "type": "long", "section": "Anamnese integrada — Saúde cardiovascular e metabólica", "area": "ambas"},
  {"id": "int_sobrepeso", "label": "Possui histórico de sobrepeso ou obesidade?", "type": "short", "section": "Anamnese integrada — Saúde cardiovascular e metabólica", "area": "ambas"},
  {"id": "int_dificuldade_peso", "label": "Tem dificuldade para controlar o peso?", "type": "short", "section": "Anamnese integrada — Saúde cardiovascular e metabólica", "area": "ambas"},
  {"id": "int_restricao_exercicio", "label": "Já recebeu alguma restrição médica para praticar exercícios?", "type": "short", "section": "Anamnese integrada — Saúde cardiovascular e metabólica", "area": "ambas"},
  {"id": "int_interesse_alimentacao", "label": "Tem interesse em melhorar a saúde cardiovascular por meio da alimentação?", "type": "long", "section": "Anamnese integrada — Saúde cardiovascular e metabólica", "area": "ambas"},
  {"id": "int_acomp_conjunto", "label": "Já realizou acompanhamento conjunto com cardiologista e nutricionista?", "type": "short", "section": "Anamnese integrada — Saúde cardiovascular e metabólica", "area": "ambas"}
]$json$::jsonb
$$;

-- ───────────────────────── Permissões (as mesmas das funções que substituem)
revoke all on function private.pre_consulta_question_visible(jsonb, text), private.pre_consulta_has_area_questions(jsonb),
  private.pre_consulta_clean_answers(jsonb, jsonb, text), private.pre_consulta_clean_questions(jsonb),
  private.pre_consulta_questionario_cardio_nutri() from public, anon;
grant execute on function private.pre_consulta_questionario_cardio_nutri() to authenticated;
revoke all on function public.save_pre_consulta_draft(uuid, jsonb, text), public.submit_pre_consulta(uuid, jsonb, text) from public, anon;
grant execute on function public.save_pre_consulta_draft(uuid, jsonb, text), public.submit_pre_consulta(uuid, jsonb, text) to authenticated;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261215150000','20261215150000_c1497_pre_consulta_secoes.sql',
  'Pré-consulta por seção e área (Quadro #1497): pergunta com section/area opcionais, limite 120, pre_consultas.area_escolhida, '
  'save/submit com p_area (so as perguntas visiveis da area sao exigidas e guardadas), funcao do questionario Cardiologia e Nutricao. '
  'Aditiva; pergunta antiga continua igual; nada gravado em clinica.',
  'C1497')
on conflict (version) do nothing;
