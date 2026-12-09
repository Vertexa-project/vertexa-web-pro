-- Quadro #2660 · Entrega 2 — Suplementos e manipulados por PDF, foto ou texto colado (leitura com Conferência).
-- ADITIVA e só no rastro da leitura (public.vertexa_doc_reads, sem valores clínicos):
--   · kind passa a aceitar 'suplementos' (além de bioimpedancia, dieta, treino);
--   · doc_path passa a aceitar nulo: texto colado não tem arquivo.
-- Os itens confirmados vão para public.supplements pelo mesmo caminho do cadastro manual (RLS por disciplina, sem mudança aqui).
-- Ordem de publicação: esta migração → redeploy da função vertexa-doc-read → web.
-- Reversão: delete from vertexa_doc_reads where kind = 'suplementos' or doc_path is null; depois recriar o check antigo e `set not null`.

alter table public.vertexa_doc_reads drop constraint if exists vertexa_doc_reads_kind_check;
alter table public.vertexa_doc_reads add constraint vertexa_doc_reads_kind_check
  check (kind in ('bioimpedancia', 'dieta', 'treino', 'suplementos'));

alter table public.vertexa_doc_reads alter column doc_path drop not null;
alter table public.vertexa_doc_reads drop constraint if exists vertexa_doc_reads_doc_path_kind;
alter table public.vertexa_doc_reads add constraint vertexa_doc_reads_doc_path_kind
  check (doc_path is not null or kind = 'suplementos');

insert into public.schema_migration_log (version, filename, description, session)
values ('20261209150000', '20261209150000_c2660_e2_suplementos_importar.sql',
        'Quadro #2660 E2: vertexa_doc_reads aceita kind suplementos e doc_path nulo (texto colado); itens vão para supplements pelo caminho do cadastro manual (aditiva).',
        'C2660-E2')
on conflict (version) do nothing;
