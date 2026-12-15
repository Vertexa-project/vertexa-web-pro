-- Quadro #1497 — NÃO é migração. Grava o questionário Cardiologia e Nutrição (84 perguntas) nas Configurações › Pré-consulta
-- de UMA clínica, preservando o envio automático (auto_send) como está. Só depois de aplicada a migração 20261215150000.
--
-- Uso (psql, como dono do banco):  psql "$DATABASE_URL" -v clinic_id=<uuid-da-clinica> -f supabase/scripts/c1497_aplicar_questionario.sql
--
-- Efeito: pedidos de pré-consulta JÁ enviados não mudam (guardam o retrato das perguntas); valem os próximos envios.
-- Desfazer: guarde antes o valor atual (select questions from public.pre_consulta_settings where clinic_id = :'clinic_id')
--           e regrave com update, ou volte ao padrão com: update public.pre_consulta_settings set questions = null where clinic_id = :'clinic_id';
begin;

-- (clínica inexistente: a chave estrangeira de pre_consulta_settings recusa e nada é gravado)

-- Cópia do que existe hoje, para desfazer (aparece na saída)
select clinic_id, auto_send, questions is null as perguntas_padrao, case when questions is null then 0 else jsonb_array_length(questions) end as perguntas
  from public.pre_consulta_settings where clinic_id = :'clinic_id'::uuid;

insert into public.pre_consulta_settings (clinic_id, auto_send, questions)
values (:'clinic_id'::uuid, false, private.pre_consulta_clean_questions(private.pre_consulta_questionario_cardio_nutri()))
on conflict (clinic_id) do update set
  questions = excluded.questions,      -- auto_send NÃO é tocado
  updated_at = now();

select clinic_id, auto_send, jsonb_array_length(questions) as perguntas from public.pre_consulta_settings where clinic_id = :'clinic_id'::uuid;

commit;
