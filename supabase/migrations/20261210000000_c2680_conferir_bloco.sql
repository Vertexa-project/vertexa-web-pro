-- =====================================================================================
-- Quadro #2680 — Conferir por bloco: log de quem conferiu cada refeição e quando, no próprio rastro da leitura.
--   · public.vertexa_doc_reads ganha blocks_log jsonb: lista (até 30) de { block, by, at, checked, total } — nome da refeição, profissional (profiles.id,
--     escrito pela Edge Function a partir do JWT, nunca pelo navegador), horário e contagem. NÃO guarda valores lidos (dado de saúde fica fora do log).
--   · Gravado uma vez, na decisão da leitura (action resolve, junto de resolved_by/resolved_at). O guard private.vertexa_doc_reads_guard já só deixa a linha
--     mudar uma vez ('lido' -> decidido) e não lista blocks_log entre os campos imutáveis, então NÃO precisa mudar.
-- Sem função nova, sem tabela nova, sem mudança de RLS. ADITIVA e IDEMPOTENTE. NÃO APLICAR sem ordem.
-- REVERSÃO: alter table public.vertexa_doc_reads drop constraint if exists vertexa_doc_reads_blocks_log_chk, drop column if exists blocks_log;
--           delete from public.schema_migration_log where version = '20261210000000';
-- =====================================================================================

alter table public.vertexa_doc_reads add column if not exists blocks_log jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'vertexa_doc_reads_blocks_log_chk') then
    alter table public.vertexa_doc_reads add constraint vertexa_doc_reads_blocks_log_chk
      check (blocks_log is null or (jsonb_typeof(blocks_log) = 'array' and jsonb_array_length(blocks_log) <= 30));
  end if;
end $$;

comment on column public.vertexa_doc_reads.blocks_log is
  'Quadro #2680: conferência por bloco (refeição) — [{block, by (profiles.id), at (timestamptz ISO), checked, total}]. Gravado na decisão; sem valores lidos.';

insert into public.schema_migration_log (version, filename, description, session)
values ('20261210000000', '20261210000000_c2680_conferir_bloco.sql',
        'Quadro #2680: vertexa_doc_reads.blocks_log (quem conferiu cada refeição e quando; sem valores lidos). Aditiva.',
        'C2680')
on conflict (version) do nothing;
