-- Quadro #3428, entrega 4 (D300): a forma do PDF do pedido de exames (uma folha por exame ou tudo junto) fica guardada, e em Documentos
-- o arquivo sai como foi emitido. O documento continua imutável: isto é só a apresentação.
-- Reversão: drop function public.doc_exam_layout_set(uuid, text); drop table public.clinical_document_exam_layouts;
create table if not exists public.clinical_document_exam_layouts (
  document_id uuid primary key references public.clinical_documents(id) on delete cascade,
  clinic_id uuid not null,
  patient_id uuid not null,
  layout text not null check (layout in ('separate', 'together')),
  updated_at timestamptz not null default now()
);
alter table public.clinical_document_exam_layouts enable row level security;
revoke all on public.clinical_document_exam_layouts from public, anon, authenticated;
grant select on public.clinical_document_exam_layouts to authenticated;
grant select, insert, update, delete on public.clinical_document_exam_layouts to service_role;
drop policy if exists clinical_document_exam_layouts_select on public.clinical_document_exam_layouts;
create policy clinical_document_exam_layouts_select on public.clinical_document_exam_layouts for select to authenticated
  using (private.doc_can_content(clinic_id, patient_id));

create or replace function public.doc_exam_layout_set(p_doc uuid, p_layout text) returns void language plpgsql security definer set search_path = '' as $$
declare d public.clinical_documents;
begin
  select * into d from public.clinical_documents where id = p_doc;
  if not found or d.doc_type <> 'exames' or not private.doc_can_content(d.clinic_id, d.patient_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_layout is null or p_layout not in ('separate', 'together') then raise exception 'INVALID_LAYOUT' using errcode = '22023'; end if;
  insert into public.clinical_document_exam_layouts (document_id, clinic_id, patient_id, layout) values (d.id, d.clinic_id, d.patient_id, p_layout)
  on conflict (document_id) do update set layout = excluded.layout, updated_at = now();
end $$;
revoke all on function public.doc_exam_layout_set(uuid, text) from public, anon;
grant execute on function public.doc_exam_layout_set(uuid, text) to authenticated;
