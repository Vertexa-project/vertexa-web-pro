-- Quadro #3428 (entrega 4, achado D301): dieta e treino em texto livre não têm arquivo. A regra antiga só aceitava
-- doc_path nulo em suplementos, então o registro da leitura era recusado e a confirmação respondia 403.
alter table public.vertexa_doc_reads drop constraint if exists vertexa_doc_reads_doc_path_kind;
alter table public.vertexa_doc_reads add constraint vertexa_doc_reads_doc_path_kind
  check (doc_path is not null or kind in ('suplementos', 'dieta', 'treino'));
