-- Quadro #2684, rodada curta da D174: o bloco «Exames laboratoriais» (marcado no catálogo, sem modelo) vira um item por exame
-- na fila de pendentes da Secretária e na contagem do documento, em vez de um item só com o nome do bloco.
-- Os blocos de modelo continuam um item cada (nome do modelo). Reversão: reaplicar exam_request_issue de
-- 20261209160000_c2660_e3_pedido_exame_modelos.sql e drop function private.examreq_item_names(jsonb).

create or replace function private.examreq_item_names(b jsonb) returns table(name text) language sql immutable set search_path = '' as $$
  select left(btrim(t), 80)
    from unnest(case when nullif(b ->> 'template_id', '') is null and b ->> 'title' = 'Exames laboratoriais'
                     then string_to_array(b ->> 'requests', ';') else array[b ->> 'title'] end) t
   where btrim(t) <> ''
$$;
revoke all on function private.examreq_item_names(jsonb) from public, anon, authenticated;

create or replace function public.exam_request_issue(p_patient uuid, p_encounter uuid, p_blocks jsonb, p_due_on date default null, p_request_id uuid default gen_random_uuid())
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid := private.patient_clinic(p_patient); v_pro uuid; v_blocks jsonb; v_content text; v_title text; v_items jsonb; s public.clinical_document_sessions; v_doc uuid;
        v_order uuid; v_today date := private.brt_date(now()); b jsonb; i int := 0; v_profile uuid := private.current_profile_id();
begin
  if v_profile is null or v_clinic is null or private.doc_kind(v_clinic) <> 'clinical' then raise exception 'forbidden' using errcode = '42501'; end if;
  v_pro := private.doc_emitter(v_clinic);
  if v_pro is null then raise exception 'REGISTRY_REQUIRED' using errcode = '42501'; end if;
  if not private.doc_can_content(v_clinic, p_patient) or not private.can_prescribe_for_patient(p_patient) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_due_on is not null and (p_due_on < v_today - 365 or p_due_on > v_today + 3650) then raise exception 'INVALID_DATE' using errcode = '22023'; end if;
  if p_encounter is not null and not exists (select 1 from public.clinical_encounters e where e.id = p_encounter and e.clinic_id = v_clinic and e.patient_id = p_patient) then
    raise exception 'ENCOUNTER_INVALID' using errcode = '22023'; end if;

  -- repetição do mesmo clique: devolve o que já foi emitido
  select * into s from public.clinical_document_sessions x where x.id = p_request_id;
  if found then
    if s.opened_by is distinct from v_profile or s.patient_id <> p_patient or s.status <> 'signed' then raise exception 'SESSION_INVALID' using errcode = '22023'; end if;
    return jsonb_build_object('document_id', s.document_id, 'order_id', (select o.id from public.exam_orders o where o.document_id = s.document_id limit 1), 'already', true);
  end if;

  v_blocks := private.examreq_normalize_blocks(p_blocks);
  v_content := private.examreq_content(v_blocks);
  v_title := case when jsonb_array_length(v_blocks) = 1 then v_blocks -> 0 ->> 'title' else 'Pedido de exames (' || (select count(*) from jsonb_array_elements(v_blocks) x, private.examreq_item_names(x.value)) || ' exames)' end;
  select jsonb_agg(jsonb_build_object('name', n.name) order by x.ord, n.ord) into v_items
    from jsonb_array_elements(v_blocks) with ordinality x(value, ord), private.examreq_item_names(x.value) with ordinality n(name, ord);

  insert into public.clinical_document_sessions (id, clinic_id, patient_id, professional_id, encounter_id, doc_type, provider, opened_by)
  values (p_request_id, v_clinic, p_patient, v_pro, p_encounter, 'exames', 'demo', v_profile) returning * into s;
  v_doc := private.doc_insert(s, 'exames-' || s.id::text, left(v_title, 160), v_content, v_items, now(), null, null, '{}'::jsonb, v_profile);

  for b in select value from jsonb_array_elements(v_blocks) loop
    i := i + 1;
    insert into public.clinical_document_exam_blocks (document_id, clinic_id, patient_id, position, template_id, title, requests, justification, cids, orientations)
    values (v_doc, v_clinic, p_patient, i, (select t.id from public.exam_request_templates t where t.id = nullif(b ->> 'template_id', '')::uuid), b ->> 'title', b ->> 'requests', b ->> 'justification', b -> 'cids', b -> 'orientations');
  end loop;

  -- a fila de exames pendentes da Secretária
  insert into public.exam_orders (clinic_id, patient_id, title, due_on, created_by_profile_id, document_id)
  values (v_clinic, p_patient, case when jsonb_array_length(v_blocks) = 1 then v_blocks -> 0 ->> 'title' else 'Pedido de exames de ' || to_char(v_today, 'DD/MM/YYYY') end, p_due_on, v_profile, v_doc)
  returning id into v_order;
  i := 0;
  insert into public.exam_order_items (order_id, clinic_id, patient_id, name, position)
  select v_order, v_clinic, p_patient, n.name, row_number() over (order by x.ord, n.ord)
    from jsonb_array_elements(v_blocks) with ordinality x(value, ord), private.examreq_item_names(x.value) with ordinality n(name, ord);
  return jsonb_build_object('document_id', v_doc, 'order_id', v_order, 'already', false);
end $$;
