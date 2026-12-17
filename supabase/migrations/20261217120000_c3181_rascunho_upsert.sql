-- Quadro #3181 (D227): o salvar do rascunho usa upsert (on_conflict=patient_id), que o PostgREST
-- faz como INSERT ... ON CONFLICT DO UPDATE SET patient_id = excluded.patient_id, data = ...
-- Sem UPDATE em patient_id o salvar dava 403. O gatilho meal_share_plans_guard continua barrando
-- troca de paciente, então liberar a coluna no UPDATE não muda a regra.
grant update (patient_id) on public.meal_share_plans to authenticated;
