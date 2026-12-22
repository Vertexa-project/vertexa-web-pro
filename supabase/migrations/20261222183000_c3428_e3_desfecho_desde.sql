-- Quadro #3428 · Entrega 3 · C06: o corte do desfecho passa de 22/12 para 21/12/2026 (véspera da publicação).
-- Com o corte no próprio dia, «Consultas para fechar» só teria o que mostrar no dia seguinte. Consultas mais antigas e importadas seguem de fora.
-- Reversão: recriar com date '2026-12-22'; delete from public.schema_migration_log where version = '20261222183000';
create or replace function private.outcome_since() returns date language sql immutable set search_path = '' as $$ select date '2026-12-21' $$;
revoke all on function private.outcome_since() from public, anon, authenticated;
insert into public.schema_migration_log (version, filename, description, session)
select '20261222183000', '20261222183000_c3428_e3_desfecho_desde.sql', 'Quadro #3428 E3: desfecho das consultas a partir de 21/12/2026.', 'C3428-E3'
where not exists (select 1 from public.schema_migration_log where version = '20261222183000');
