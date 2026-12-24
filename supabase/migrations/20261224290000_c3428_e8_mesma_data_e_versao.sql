-- Quadro #3428 · E8 (D318): "em 6 semanas" e a data escolhida que cai no mesmo dia são o mesmo plano, não uma versão nova.
-- E o documento no app leva o número da versão: vários do mesmo dia tinham o mesmo nome.
create or replace function private.care_plan_dates(p_ms jsonb, p_from date)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(x.k order by x.k), '[]'::jsonb) from (
    select (m->>'kind') || ' ' || to_char(coalesce((m->>'on')::date, p_from + (m->>'weeks')::int * 7), 'YYYY-MM-DD') as k
      from jsonb_array_elements(coalesce(p_ms, '[]'::jsonb)) m) x
$$;
revoke all on function private.care_plan_dates(jsonb, date) from public, anon, authenticated;

create or replace function private.care_plan_same_as_issued(r public.return_reports)
returns boolean language sql stable security definer set search_path = '' as $$
  select r.content ? 'printed' and exists (
    select 1 from public.return_reports o
     where o.patient_id = r.patient_id and o.status = 'issued' and o.issued_on = private.brt_date(now())
       and o.version = (select max(version) from public.return_reports where patient_id = r.patient_id and status = 'issued')
       and o.content -> 'printed' = r.content -> 'printed'
       and private.care_plan_dates(o.milestones, o.issued_on) = private.care_plan_dates(r.milestones, o.issued_on))
$$;
revoke all on function private.care_plan_same_as_issued(public.return_reports) from public, anon, authenticated;

do $m$
declare d text := pg_get_functiondef('public.return_report_issue(uuid,uuid)'::regprocedure);
  a text := $a$  v_delivery := public.send_document_to_patient(d.id, 'relatorio', 'Plano de consulta e retorno · ' || to_char(v_today, 'DD/MM/YYYY'), true);$a$;
  b text := $b$  select coalesce(max(version), 0) + 1 into v_version from public.return_reports where patient_id = r.patient_id and status = 'issued';
  update public.patient_documents set title = 'Plano de consulta e retorno · ' || to_char(v_today, 'DD/MM/YYYY') || ' · versão ' || v_version where id = d.id;
  v_delivery := public.send_document_to_patient(d.id, 'relatorio', 'Plano de consulta e retorno · ' || to_char(v_today, 'DD/MM/YYYY') || ' · versão ' || v_version, true);$b$;
begin
  if position('· versão' in d) > 0 then return; end if; -- já aplicada
  if position(a in d) = 0 then raise exception 'return_report_issue mudou: revisar 20261224290000'; end if;
  execute replace(d, a, b);
end $m$;

insert into public.schema_migration_log (version, filename, description, session)
select '20261224290000', '20261224290000_c3428_e8_mesma_data_e_versao.sql', 'Quadro #3428 C15: mesma data não cria versão nova; documento com número da versão.', 'C3428'
 where not exists (select 1 from public.schema_migration_log where version = '20261224290000');
