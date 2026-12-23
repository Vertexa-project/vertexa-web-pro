-- Quadro #3428 · Entrega 5 (C10): quem fala na transcrição. NÃO APLICADA: arquivo para revisão/aplicação posterior.
-- `voice` é o rótulo de voz que o modelo deu DENTRO de um pedaço de áudio ("A", "B"); `speaker` continua sendo quem é,
-- e só a pessoa preenche (clinical_set_speaker). Nenhum trecho existente é alterado. Aplicar ANTES de publicar as funções.
-- Reversão:
--   drop function if exists public.clinical_set_speaker(uuid, uuid, text, boolean);
--   alter table public.clinical_transcript_segments drop column if exists voice;

alter table public.clinical_transcript_segments add column if not exists voice text check (voice is null or char_length(voice) <= 40);

-- p_role: 'Profissional' | 'Paciente' | null (não identificado). Sem p_only_one, vale para a mesma voz do mesmo pedaço.
create or replace function public.clinical_set_speaker(p_encounter uuid, p_segment uuid, p_role text, p_only_one boolean default false)
returns int language plpgsql security definer set search_path = '' as $$
declare e public.clinical_encounters; s public.clinical_transcript_segments; n int;
begin
  select * into e from public.clinical_encounters where id = p_encounter for update;
  if not found or not private.clinical_can_access_patient(e.patient_id) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if not private.clinic_feature_on(e.clinic_id, 'interpreted_transcription') then raise exception 'FEATURE_OFF' using errcode = '22023'; end if;
  if e.status in ('finalizado', 'cancelado') then raise exception 'ENCOUNTER_NOT_EDITABLE' using errcode = '22023'; end if;
  if p_role is not null and p_role not in ('Profissional', 'Paciente') then raise exception 'INVALID_VALUE' using errcode = '22023'; end if;
  select * into s from public.clinical_transcript_segments where id = p_segment and encounter_id = p_encounter;
  if not found then raise exception 'INVALID_VALUE' using errcode = '22023'; end if;
  update public.clinical_transcript_segments t set speaker = p_role
   where t.encounter_id = p_encounter
     and (t.id = s.id or (not coalesce(p_only_one, false) and s.voice is not null and s.chunk_id is not null and t.chunk_id = s.chunk_id and t.voice = s.voice));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.clinical_set_speaker(uuid, uuid, text, boolean) from public, anon;
grant execute on function public.clinical_set_speaker(uuid, uuid, text, boolean) to authenticated;
