-- Dado de teste da Entrega 7 (agenda com autoagendamento) para a CLÍNICA QA. NÃO aplicado. Rodar só depois da migration 20261204170000, só na Clínica QA.
-- Uso: psql "$DB" -v clinic=<uuid da Clínica QA> -v pro=<professionals.id do hefesto.teste (admin QA)> -f scripts/c2055-e7-qa-seed.sql
-- Liga o autoagendamento SÓ nesta clínica (as outras ficam desligadas), cria o serviço "Consulta QA agenda" de 30 min, libera para o profissional e abre seg a sex 08-12 e 14-18.
-- Idempotente (pode rodar de novo). Para desfazer: delete from public.ag_settings where clinic_id = :'clinic'; e apagar o serviço "Consulta QA agenda" (cascade limpa ag_services/ag_service_professionals).
begin;
insert into public.ag_settings (clinic_id, self_booking_enabled, confirm_mode, min_notice_hours, max_window_days, cancel_notice_hours, reminder_enabled, reminder_hours, slot_step_min)
values (:'clinic', true, 'recepcao', 2, 60, 6, true, 24, 30)
on conflict (clinic_id) do update set self_booking_enabled = true, confirm_mode = 'recepcao', min_notice_hours = 2, max_window_days = 60, cancel_notice_hours = 6, reminder_enabled = true, reminder_hours = 24, slot_step_min = 30, updated_at = now();
insert into public.fin_services (clinic_id, name, category, default_price_cents)
select :'clinic', 'Consulta QA agenda', 'consulta', 0 where not exists (select 1 from public.fin_services where clinic_id = :'clinic' and lower(btrim(name)) = 'consulta qa agenda');
insert into public.ag_services (service_id, clinic_id, duration_min, online_enabled)
select s.id, :'clinic', 30, true from public.fin_services s where s.clinic_id = :'clinic' and lower(btrim(s.name)) = 'consulta qa agenda'
on conflict (service_id) do update set duration_min = 30, online_enabled = true, updated_at = now();
insert into public.ag_service_professionals (service_id, professional_id, clinic_id)
select s.id, :'pro', :'clinic' from public.fin_services s where s.clinic_id = :'clinic' and lower(btrim(s.name)) = 'consulta qa agenda'
on conflict do nothing;
delete from public.ag_availability where professional_id = :'pro';
insert into public.ag_availability (clinic_id, professional_id, weekday, start_time, end_time)
select :'clinic', :'pro', d, t.s, t.e from generate_series(1, 5) d, (values (time '08:00', time '12:00'), (time '14:00', time '18:00')) t(s, e);
commit;
