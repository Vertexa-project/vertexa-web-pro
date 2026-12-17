-- Quadro #2569 — Memed dentro do Vertexa (prescrição digital pelo provedor Memed).
-- Encaixa a Memed como provedor REAL do módulo de documentos clínicos (FIN-E9) sem tirar o 'demo': a clínica escolhe por fin_settings.doc_provider
-- (doc_set_provider(clinic, 'memed')); quem continua em 'demo' não muda em nada.
-- O que muda e o que é novo:
--   1. private.doc_provider_ready: passa a aceitar 'memed' (antes só 'demo'). Único objeto existente trocado; volta com: select p_provider = 'demo'.
--   2. public.professional_memed_profile: dados que a Memed exige do prescritor e que o Vertexa não guardava (CPF, data de nascimento, UF do conselho).
--   3. RPCs novas: memed_profile_get/save (o próprio profissional), memed_prescriber_context (a edge function memed-prescriber, com o JWT do usuário),
--      memed_invalidate_prescription (prescricaoExcluida).
--   4. Bucket privado memed-prescriptions (PDF da prescrição; só service_role, sem política).
-- Nada de chave da Memed no banco: MEMED_API_KEY/MEMED_SECRET_KEY/MEMED_ENV ficam nos secrets da edge function.
-- Idempotente (pode rodar 2x). Não aplicada em produção por este cartão.

create or replace function private.doc_provider_ready(p_provider text) returns boolean
language sql immutable set search_path = '' as $$ select p_provider in ('demo', 'memed') $$;

create table if not exists public.professional_memed_profile (
  professional_id uuid primary key references public.professionals(id) on delete cascade,
  cpf text check (cpf is null or cpf ~ '^[0-9]{11}$'),
  birth_date date check (birth_date is null or (birth_date >= date '1900-01-01' and birth_date <= current_date)),
  council_uf text check (council_uf is null or council_uf ~ '^[A-Z]{2}$'),
  updated_at timestamptz not null default now()
);
alter table public.professional_memed_profile enable row level security;
revoke all on public.professional_memed_profile from public, anon, authenticated;

-- Profissional do chamador (o mesmo critério do emissor de documentos, mas sem exigir a clínica de um paciente).
create or replace function private.memed_my_professional() returns uuid
language sql stable security definer set search_path = '' as $$
  select pr.id from public.professionals pr
   where pr.profile_id = private.current_profile_id() and coalesce(pr.status, 'active') = 'active' and pr.clinic_id is not null
   order by (char_length(btrim(coalesce(pr.registry_number, ''))) >= 3) desc, pr.id limit 1
$$;

create or replace function public.memed_profile_get() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_pro uuid := private.memed_my_professional(); r jsonb;
begin
  if v_pro is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select jsonb_build_object('professional_id', pr.id, 'registry_number', pr.registry_number, 'cpf', m.cpf, 'birth_date', m.birth_date, 'council_uf', m.council_uf) into r
    from public.professionals pr left join public.professional_memed_profile m on m.professional_id = pr.id where pr.id = v_pro;
  return r;
end $$;

create or replace function public.memed_profile_save(p_cpf text, p_birth_date date, p_uf text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_pro uuid := private.memed_my_professional(); v_cpf text := nullif(regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'), ''); v_uf text := nullif(upper(btrim(coalesce(p_uf, ''))), '');
begin
  if v_pro is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_cpf is not null and (char_length(v_cpf) <> 11 or not private.fin_valid_tax_id(v_cpf)) then raise exception 'CPF_INVALID' using errcode = '22023'; end if;
  if v_uf is not null and v_uf not in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO') then
    raise exception 'UF_INVALID' using errcode = '22023'; end if;
  if p_birth_date is not null and (p_birth_date > current_date or p_birth_date < date '1900-01-01') then raise exception 'BIRTH_INVALID' using errcode = '22023'; end if;
  insert into public.professional_memed_profile (professional_id, cpf, birth_date, council_uf) values (v_pro, v_cpf, p_birth_date, v_uf)
    on conflict (professional_id) do update set cpf = excluded.cpf, birth_date = excluded.birth_date, council_uf = excluded.council_uf, updated_at = now();
  return public.memed_profile_get();
end $$;

-- Contexto para a edge function memed-prescriber (roda com o JWT de quem clicou): confere clínica com Memed ligada, acesso clínico ao paciente e registro do profissional.
-- Devolve só o que a Memed precisa; o CPF do prescritor nunca vai ao navegador (a função repassa só o token).
create or replace function public.memed_prescriber_context(p_patient uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid := private.patient_clinic(p_patient); v_pro uuid; r jsonb;
begin
  if v_clinic is null or private.doc_kind(v_clinic) <> 'clinical' or not private.doc_can_content(v_clinic, p_patient) then raise exception 'forbidden' using errcode = '42501'; end if;
  if private.doc_provider(v_clinic) <> 'memed' then raise exception 'PROVIDER_NOT_MEMED' using errcode = '22023'; end if;
  v_pro := private.doc_emitter(v_clinic);
  if v_pro is null then raise exception 'REGISTRY_REQUIRED' using errcode = '42501'; end if;
  select jsonb_build_object(
    'clinic', jsonb_build_object('id', v_clinic, 'name', (select c.name from public.clinics c where c.id = v_clinic)),
    'professional', jsonb_build_object('id', pr.id, 'name', pf.full_name, 'email', pf.email, 'type', pr.type::text, 'registry_number', pr.registry_number,
                                       'cpf', m.cpf, 'birth_date', m.birth_date, 'council_uf', m.council_uf),
    'patient', (select jsonb_build_object('id', pt.id, 'name', pp.full_name, 'email', pp.email, 'birth_date', pt.birth_date, 'sex', pt.sex)
                  from public.patients pt join public.profiles pp on pp.id = pt.profile_id where pt.id = p_patient)) into r
    from public.professionals pr join public.profiles pf on pf.id = pr.profile_id left join public.professional_memed_profile m on m.professional_id = pr.id
   where pr.id = v_pro;
  return r;
end $$;

-- prescricaoExcluida: invalida (com motivo) o documento da Memed. Não apaga: documento assinado é imutável. Quem emitiu ou Owner/Admin (regra do doc_invalidate).
create or replace function public.memed_invalidate_prescription(p_external_id text, p_reason text default 'Prescrição excluída na Memed') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.clinical_documents;
begin
  if p_external_id is null or char_length(btrim(p_external_id)) = 0 then raise exception 'EXTERNAL_ID_REQUIRED' using errcode = '22023'; end if;
  select x.* into d from public.clinical_documents x
   where x.provider = 'memed' and x.external_id = btrim(p_external_id) and private.doc_can_content(x.clinic_id, x.patient_id)
   order by x.signed_at desc limit 1;
  if d.id is null then return jsonb_build_object('found', false); end if;
  if exists (select 1 from public.clinical_document_marks m where m.document_id = d.id and m.kind = 'invalidated') then
    return jsonb_build_object('found', true, 'document_id', d.id, 'already', true); end if;
  perform public.doc_invalidate(d.id, coalesce(nullif(btrim(p_reason), ''), 'Prescrição excluída na Memed'));
  return jsonb_build_object('found', true, 'document_id', d.id, 'already', false);
end $$;

revoke all on function private.memed_my_professional() from public, anon, authenticated;
revoke all on function public.memed_profile_get(), public.memed_profile_save(text, date, text), public.memed_prescriber_context(uuid), public.memed_invalidate_prescription(text, text) from public, anon, authenticated;
grant execute on function public.memed_profile_get(), public.memed_profile_save(text, date, text), public.memed_prescriber_context(uuid), public.memed_invalidate_prescription(text, text) to authenticated;

-- PDF da prescrição (baixado no servidor na hora da emissão; o link da Memed expira em ~10 min e não é guardado). Bucket privado, sem política: só service_role.
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public) values ('memed-prescriptions', 'memed-prescriptions', false) on conflict (id) do nothing;
  end if;
end $$;
