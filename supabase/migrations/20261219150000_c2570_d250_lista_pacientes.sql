-- Quadro #2570 E1 · D250 item 1: lista de Pacientes lenta (8 s) na clínica com 431 pacientes.
-- Causa: a RLS de patients/profiles/adherence_snapshots/activity_events chama private.can_access_patient POR LINHA
-- (≈2 ms cada: patient_clinic 2x, is_clinic_admin, 2 EXISTS de vínculo) e a tela lia 6 tabelas com embeds.
-- 1) can_access_patient reescrita como UMA consulta, mesma regra (clínica ativa E (próprio OU admin/dono da clínica OU
--    profissional ativo vinculado, interno ou externo)); provada igual à antiga em 32 logins (diff 0). ≈4x mais rápida.
-- 2) public.patients_list_raw(): uma chamada devolve a lista no mesmo formato dos embeds antigos, só com o mais recente
--    de snapshot/evento/treino/peso/foto; mesma regra de acesso da RLS de patients (billing + próprio/can_access).
-- ROLLBACK: drop function public.patients_list_raw();
--   e recriar private.can_access_patient com o corpo antigo:
--   select private.clinic_is_operational(private.patient_clinic(p_patient)) and (private.is_self_patient(p_patient)
--   or private.is_common_professional_of_patient(p_patient) or private.is_external_professional_of_patient(p_patient)
--   or private.is_clinic_admin(private.patient_clinic(p_patient)))  [language sql stable security definer set search_path to '']
create or replace function private.can_access_patient(p_patient uuid) returns boolean language sql stable security definer set search_path to '' as $f$
  select exists (
    select 1
      from public.patients pt
      join public.clinics c on c.id = pt.clinic_id and c.status = 'active'
     where pt.id = p_patient
       and (
         pt.profile_id = cp.id
         or c.owner_profile_id = cp.id
         or exists (
           select 1 from public.professionals a
            where a.clinic_id = pt.clinic_id and a.clinic_role = 'admin'
              and a.profile_id = cp.id and coalesce(a.status,'active') = 'active')
         or exists (
           select 1 from public.professional_patient_links l
             join public.professionals pr on pr.id = l.professional_id
             join public.clinics pc on pc.id = pr.clinic_id and pc.status = 'active'
            where l.patient_id = pt.id and coalesce(l.status,'active') = 'active'
              and pr.profile_id = cp.id and coalesce(pr.status,'active') = 'active')
       )
  )
  from (select private.current_profile_id() as id) cp
$f$;

create or replace function public.patients_list_raw()
returns jsonb
language sql stable security definer set search_path = '' as $$
  with vis as (
    select p.id, p.goal, p.current_weight, p.start_date, p.birth_date, p.profile_id
      from public.patients p
     where private.billing_clinical_product_permitted(p.clinic_id)
       and (private.is_self_patient(p.id) or private.can_access_patient(p.id))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', v.id, 'goal', v.goal, 'current_weight', v.current_weight, 'start_date', v.start_date, 'birth_date', v.birth_date,
    'profile', (select jsonb_build_object('full_name', pr.full_name, 'email', pr.email, 'avatar_url', pr.avatar_url,
                                          'avatar_path', pr.avatar_path, 'status', pr.status)
                  from public.profiles pr where pr.id = v.profile_id),
    'adherence_snapshots', coalesce((select jsonb_agg(jsonb_build_object('score', s.score, 'level', s.level, 'status', s.status,
                                       'weekly_completion_rate', s.weekly_completion_rate, 'calculated_at', s.calculated_at))
                  from (select * from public.adherence_snapshots a where a.patient_id = v.id order by a.calculated_at desc limit 1) s), '[]'::jsonb),
    'professional_patient_links', coalesce((select jsonb_agg(jsonb_build_object('status', l.status,
                  'professionals', (select jsonb_build_object('id', pf.id, 'type', pf.type,
                                      'profile', (select jsonb_build_object('full_name', pp.full_name) from public.profiles pp where pp.id = pf.profile_id))
                                      from public.professionals pf where pf.id = l.professional_id)))
                  from public.professional_patient_links l where l.patient_id = v.id), '[]'::jsonb),
    'activity_events', coalesce((select jsonb_agg(jsonb_build_object('type', e.type, 'created_at', e.created_at))
                  from ((select y.created_at, y.type from public.activity_events y where y.patient_id = v.id order by y.created_at desc limit 1)
                        union all
                        (select x.created_at, x.type from public.activity_events x where x.patient_id = v.id and x.type = 'workout_checked' order by x.created_at desc limit 1)) e), '[]'::jsonb),
    'weight_logs', coalesce((select jsonb_agg(jsonb_build_object('measured_at', w.measured_at))
                  from (select measured_at from public.weight_logs w2 where w2.patient_id = v.id order by measured_at desc limit 1) w), '[]'::jsonb),
    'progress_photos', coalesce((select jsonb_agg(jsonb_build_object('taken_at', f.taken_at))
                  from (select taken_at from public.progress_photos f2 where f2.patient_id = v.id order by taken_at desc limit 1) f), '[]'::jsonb)
  ) order by v.start_date desc), '[]'::jsonb)
  from vis v
$$;
revoke all on function public.patients_list_raw() from public, anon;
grant execute on function public.patients_list_raw() to authenticated;
