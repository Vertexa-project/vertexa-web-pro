#!/usr/bin/env python3
"""Gera a migração da tabela CID-10 a partir do arquivo oficial do DATASUS (CID10CSV.zip, versão 2008).
Fonte: http://www2.datasus.gov.br/cid10/V2008/downloads/CID10CSV.zip
Uso: scripts/c3428e4-gen-cid10.py <CID10CSV.zip> <saida.sql>"""
import csv, hashlib, io, sys, zipfile

z = zipfile.ZipFile(sys.argv[1])
sha = hashlib.sha256(open(sys.argv[1], "rb").read()).hexdigest()
codes = {}
for name, col in (("CID-10-CATEGORIAS.CSV", "CAT"), ("CID-10-SUBCATEGORIAS.CSV", "SUBCAT")):
    for r in csv.DictReader(io.StringIO(z.read(name).decode("latin-1")), delimiter=";"):
        c = r[col].strip().upper()
        codes[c if len(c) == 3 else c[:3] + "." + c[3:]] = " ".join(r["DESCRICAO"].split())
rows = ["('%s','%s')" % (c, l.replace("'", "''")) for c, l in sorted(codes.items())]
out = [f"""-- Quadro #3428 · Entrega 4 (C09): tabela oficial CID-10 (DATASUS, versão 2008) para conferir o CID sugerido.
-- Fonte: http://www2.datasus.gov.br/cid10/V2008/downloads/CID10CSV.zip · sha256 {sha}
-- {len(rows)} códigos (categorias e subcategorias). Gerado por scripts/c3428e4-gen-cid10.py. Só leitura para quem está logado.
-- Rollback: drop table public.cid10_codes;
create table if not exists public.cid10_codes (
  code text primary key check (code ~ '^[A-Z][0-9]{{2}}(\\.[0-9X])?$'),
  label text not null
);
alter table public.cid10_codes enable row level security;
revoke all on public.cid10_codes from public, anon, authenticated;
grant select on public.cid10_codes to authenticated;
grant select, insert, update, delete on public.cid10_codes to service_role;
drop policy if exists cid10_codes_select on public.cid10_codes;
create policy cid10_codes_select on public.cid10_codes for select to authenticated using (true);
"""]
for i in range(0, len(rows), 1000):
    out.append("insert into public.cid10_codes (code, label) values\n" + ",\n".join(rows[i:i + 1000]) + "\non conflict (code) do nothing;\n")
out.append("""
insert into public.schema_migration_log (version, filename, description, session)
select '20261222190100', '20261222190100_c3428_e4_cid10.sql', 'Quadro #3428 E4 (C09): tabela oficial CID-10 (DATASUS 2008).', 'C3428'
 where not exists (select 1 from public.schema_migration_log l where l.version = '20261222190100');
""")
open(sys.argv[2], "w").write("".join(out))
print(len(rows))
