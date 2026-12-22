#!/usr/bin/env python3
"""Quadro #3428 (C07): gera a migração da fibra a partir da planilha OFICIAL da TACO 4ª edição (NEPA/UNICAMP).
Uso: scripts/c3428e4-gen-fibra.py <Taco-4a-Edicao.xlsx>  (https://nepa.unicamp.br/wp-content/uploads/sites/27/2023/10/Taco-4a-Edicao.xlsx)
Regras: número = 2 casas; 'Tr' (traço) = 0, como na carga dos macros; 'NA', '*' (em reavaliação) e vazio = NULO (sem dado). Nada é estimado."""
import hashlib, pathlib, re, sys, zipfile
from xml.etree import ElementTree as E

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
OUT = pathlib.Path(__file__).resolve().parent.parent / "supabase/migrations/20261222200100_c3428_e4_dieta_fibra_taco.sql"


def rows(path):
    z = zipfile.ZipFile(path)
    shared = ["".join(t.text or "" for t in si.iter(NS + "t")) for si in E.fromstring(z.read("xl/sharedStrings.xml")).findall(NS + "si")]
    for r in E.fromstring(z.read("xl/worksheets/sheet1.xml")).iter(NS + "row"):
        d = {}
        for c in r.findall(NS + "c"):
            v = c.find(NS + "v")
            if v is not None:
                d[re.match("[A-Z]+", c.get("r")).group()] = shared[int(v.text)] if c.get("t") == "s" else v.text
        yield d


values, seen = {}, set()
for r in rows(sys.argv[1]):
    a = r.get("A", "")
    if not a.isdigit():
        continue
    seen.add(int(a))
    v = str(r.get("J", "")).strip()
    if v == "Tr":
        values[int(a)] = 0.0
    elif re.match(r"^-?\d+(\.\d+)?(E-?\d+)?$", v):
        values[int(a)] = round(max(float(v), 0.0), 2)
assert len(seen) == 597, f"esperado 597 alimentos, li {len(seen)}"
sha = hashlib.sha256(pathlib.Path(sys.argv[1]).read_bytes()).hexdigest()
pairs = [f"({n},{v})" for n, v in sorted(values.items())]
body = ",\n  ".join(", ".join(pairs[i:i + 8]) for i in range(0, len(pairs), 8))
OUT.write_text(f"""-- Quadro #3428 (C07): fibra alimentar (g por 100 g) dos alimentos da TACO.
-- GERADO por scripts/c3428e4-gen-fibra.py. Não edite os dados à mão.
-- Fonte OFICIAL: Tabela Brasileira de Composição de Alimentos (TACO), 4ª edição revisada e ampliada, NEPA/UNICAMP, 2011.
--   Planilha https://nepa.unicamp.br/wp-content/uploads/sites/27/2023/10/Taco-4a-Edicao.xlsx (sha256 {sha}), coluna "Fibra Alimentar".
--   {len(values)} de {len(seen)} alimentos com valor ('Tr' = 0). 'NA', '*' e vazio ficam NULOS = "sem dado" (nada é estimado).
-- Reversão: update public.food_catalog set fiber_100 = null where source = 'TACO'; delete from public.schema_migration_log where version = '20261222200100';

update public.food_catalog f set fiber_100 = v.fiber
  from (values
  {body}
  ) v(taco_number, fiber)
 where f.source = 'TACO' and f.taco_number = v.taco_number and f.fiber_100 is distinct from v.fiber::numeric(7,2);

-- itens já gravados nos planos: recebem a fibra do alimento que a calculadora usou (nome exato gravado em source)
update public.meal_option_items i set fiber_100g = f.fiber_100
  from public.food_catalog f
 where f.source = 'TACO' and f.fiber_100 is not null and i.fiber_100g is null and i.source = left('calculadora: ' || f.name, 80);

insert into public.schema_migration_log (version, filename, description, session)
select '20261222200100', '20261222200100_c3428_e4_dieta_fibra_taco.sql', 'Quadro #3428 C07: fibra da TACO 4a edição (planilha oficial NEPA/UNICAMP).', 'C3428'
 where not exists (select 1 from public.schema_migration_log where version = '20261222200100');
""", encoding="utf-8")
print(len(values), "valores;", len(seen), "alimentos")
