-- Cartão #2576 — Resumo por IA para a consulta (pré-consulta + exames) e para o retorno (consultas e anotações anteriores).
-- SÓ CRIA objetos novos: tabela public.patient_ai_summaries (um resumo guardado por paciente/tipo; o da pré-consulta é um por pedido),
-- RPC de leitura public.get_patient_ai_summaries (equipe clínica com acesso ao paciente) e RPC de gravação public.save_patient_ai_summary
-- (SÓ o service_role, chamada pela Edge Function vertexa-resumo-ia depois de conferir o acesso). Nenhum dado existente é alterado.
-- Quem pode ver/gerar: admin da clínica ou profissional vinculado ao paciente (private.clinical_can_access_patient). Recepção/Financeiro/Estoque não.
-- O que se guarda: o texto do resumo (tópicos), as fontes usadas, quem gerou, quando, o modo (demo|openai) e o modelo. Sem o texto bruto dos exames.
--
-- Reversão (somente objetos novos):
--   drop function public.get_patient_ai_summaries(uuid), public.save_patient_ai_summary(uuid,text,uuid,uuid,text,text,jsonb,jsonb);
--   drop table public.patient_ai_summaries;

create table if not exists public.patient_ai_summaries (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  kind text not null check (kind in ('pre_consulta', 'retorno')),
  pre_consulta_id uuid references public.pre_consultas(id) on delete cascade,
  mode text not null check (mode in ('demo', 'openai')),
  model text check (model is null or char_length(model) <= 80),
  content jsonb not null check (jsonb_typeof(content) = 'object' and coalesce(jsonb_typeof(content -> 'bullets'), '') = 'array'),
  sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array'),
  generated_by uuid references public.profiles(id) on delete set null,
  generated_at timestamptz not null default now(),
  check ((kind = 'pre_consulta') = (pre_consulta_id is not null)),
  check (mode = 'openai' or model is null)
);
-- Um resumo por paciente e tipo; no da pré-consulta, um por pedido. Serve também de índice da leitura por paciente.
create unique index if not exists patient_ai_summaries_one
  on public.patient_ai_summaries (patient_id, kind, coalesce(pre_consulta_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists patient_ai_summaries_clinic_idx on public.patient_ai_summaries (clinic_id);
create index if not exists patient_ai_summaries_by_idx on public.patient_ai_summaries (generated_by) where generated_by is not null;
create index if not exists patient_ai_summaries_pc_idx on public.patient_ai_summaries (pre_consulta_id) where pre_consulta_id is not null;

alter table public.patient_ai_summaries enable row level security;
revoke all on public.patient_ai_summaries from public, anon, authenticated;
-- Sem policy e sem grant para o navegador: leitura só pela RPC abaixo; escrita só pela RPC de gravação (service_role).

-- ───────────────────────── Leitura: um resumo por tipo, com aviso de "desatualizado"
create or replace function public.get_patient_ai_summaries(p_patient uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if p_patient is null or not private.clinical_can_access_patient(p_patient) then
    raise exception 'sem acesso' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(x.j order by x.generated_at desc) from (
      select s.generated_at, jsonb_build_object(
        'id', s.id, 'kind', s.kind, 'pre_consulta_id', s.pre_consulta_id, 'mode', s.mode, 'model', s.model,
        'content', s.content, 'sources', s.sources, 'generated_at', s.generated_at,
        'generated_by_name', (select p.full_name from public.profiles p where p.id = s.generated_by),
        'stale', case s.kind
          when 'retorno' then exists (
            select 1 from public.clinical_encounters e
             where e.patient_id = s.patient_id and e.status = 'finalizado' and not e.is_demo and e.finalized_at > s.generated_at)
          else exists (
            select 1 from public.pre_consultas pc
             where pc.id = s.pre_consulta_id
               and (coalesce(pc.answered_at, pc.draft_saved_at, pc.sent_at) > s.generated_at
                    or exists (select 1 from public.pre_consulta_files f where f.pre_consulta_id = pc.id and f.created_at > s.generated_at)))
        end) as j
      from public.patient_ai_summaries s
      where s.patient_id = p_patient
      order by s.generated_at desc
      limit 6
    ) x
  ), '[]'::jsonb);
end $$;
revoke all on function public.get_patient_ai_summaries(uuid) from public, anon;
grant execute on function public.get_patient_ai_summaries(uuid) to authenticated;

-- ───────────────────────── Gravação (só a Edge Function, com service_role, depois de conferir o acesso clínico)
create or replace function public.save_patient_ai_summary(
  p_patient uuid, p_kind text, p_pre_consulta uuid, p_profile uuid, p_mode text, p_model text, p_content jsonb, p_sources jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_clinic uuid; v_id uuid; v_at timestamptz;
begin
  if p_kind not in ('pre_consulta', 'retorno') or p_mode not in ('demo', 'openai') then
    raise exception 'resumo inválido' using errcode = '22023';
  end if;
  if (p_kind = 'pre_consulta') <> (p_pre_consulta is not null) then
    raise exception 'resumo inválido' using errcode = '22023', hint = 'PRE_CONSULTA';
  end if;
  if p_content is null or jsonb_typeof(p_content) <> 'object' or coalesce(jsonb_typeof(p_content -> 'bullets'), '') <> 'array'
     or length(p_content::text) > 60000 or jsonb_typeof(coalesce(p_sources, '[]'::jsonb)) <> 'array' then
    raise exception 'resumo inválido' using errcode = '22023', hint = 'CONTENT';
  end if;
  select clinic_id into v_clinic from public.patients where id = p_patient;
  if v_clinic is null then raise exception 'paciente não encontrado' using errcode = 'P0002'; end if;
  if p_pre_consulta is not null and not exists (select 1 from public.pre_consultas where id = p_pre_consulta and patient_id = p_patient) then
    raise exception 'pré-consulta de outro paciente' using errcode = '22023', hint = 'PRE_CONSULTA';
  end if;
  insert into public.patient_ai_summaries as s (clinic_id, patient_id, kind, pre_consulta_id, mode, model, content, sources, generated_by, generated_at)
  values (v_clinic, p_patient, p_kind, p_pre_consulta, p_mode, case when p_mode = 'openai' then p_model end, p_content, coalesce(p_sources, '[]'::jsonb), p_profile, now())
  on conflict (patient_id, kind, (coalesce(pre_consulta_id, '00000000-0000-0000-0000-000000000000'::uuid))) do update
    set mode = excluded.mode, model = excluded.model, content = excluded.content, sources = excluded.sources,
        generated_by = excluded.generated_by, generated_at = excluded.generated_at
  returning s.id, s.generated_at into v_id, v_at;
  return jsonb_build_object('id', v_id, 'generated_at', v_at);
end $$;
revoke all on function public.save_patient_ai_summary(uuid, text, uuid, uuid, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_patient_ai_summary(uuid, text, uuid, uuid, text, text, jsonb, jsonb) to service_role;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261209120000', '20261209120000_c2576_resumo_ia.sql',
        'Cartão #2576: patient_ai_summaries (resumo por IA guardado: pré-consulta e retorno), get_patient_ai_summaries (leitura, equipe clínica) e save_patient_ai_summary (só service_role). Aditiva.',
        'C2576')
on conflict (version) do nothing;
