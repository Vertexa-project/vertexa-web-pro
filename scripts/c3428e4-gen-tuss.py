#!/usr/bin/env python3
"""Gera a migração da TUSS tabela 22 (procedimentos e eventos em saúde) a partir da planilha oficial da ANS e PROPÕE, para revisão humana,
o vínculo exame → código. Nada daqui aparece no PDF: não existe leitura da proposta no sistema.
Fonte: https://www.ans.gov.br/arquivos/extras/tiss/Padrao_TISS_Representacao_de_Conceitos_em_Saude_202611.zip
Uso: scripts/c3428e4-gen-tuss.py <planilha TUSS 22.xlsx> <saida.sql>"""
import datetime, hashlib, pathlib, re, sys, unicodedata, xml.etree.ElementTree as ET, zipfile

N = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
ROOT = pathlib.Path(__file__).resolve().parent.parent


def rows(path):
    z = zipfile.ZipFile(path)
    ss = ["".join(t.text or "" for t in si.iter(N + "t")) for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall(N + "si")]
    for name in sorted(n for n in z.namelist() if re.match(r"xl/worksheets/sheet\d+\.xml", n)):
        for r in ET.fromstring(z.read(name)).iter(N + "row"):
            out = {}
            for c in r.findall(N + "c"):
                v = c.find(N + "v")
                s = "".join(t.text or "" for t in c.iter(N + "t")) if v is None else (ss[int(v.text)] if c.get("t") == "s" else v.text)
                out[re.match(r"[A-Z]+", c.get("r")).group()] = (s or "").strip()
            yield out


def day(serial):
    return "'%s'" % (datetime.date(1899, 12, 30) + datetime.timedelta(days=int(float(serial)))).isoformat() if serial else "null"


def fold(s):
    s = unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode().lower()
    return " ".join(re.sub(r"[()/\-.,]+", " ", s).split())


def q(s):
    return "'" + s.replace("'", "''") + "'"


codes = {r["A"]: (" ".join(r.get("B", "").split()), r.get("D", ""), r.get("E", "")) for r in rows(sys.argv[1]) if re.fullmatch(r"\d{8}", r.get("A", ""))}
sha = hashlib.sha256(open(sys.argv[1], "rb").read()).hexdigest()

# proposta conservadora: só exames laboratoriais (capítulo 403) com nome ou sigla batendo com UM único termo
lab = (ROOT / "src/lib/domain/labExamCatalog.ts").read_text()
names = re.findall(r'\["([^"]+)"(?:, "[^"]*")?\]', lab[lab.index("export const LAB_CATALOG"):lab.index("export const foldLab")])
suffix = re.compile(r"\s*-\s*pesquisa e/ou dosagem\s*$", re.I)
terms = {c: suffix.sub("", t) for c, (t, _, end) in codes.items() if c.startswith("403") and not end}
proposals = []
for name in names:
    sig = re.search(r"\(([A-Z0-9\-]{2,8})\)", name)
    hit = [c for c, t in terms.items() if fold(t) == fold(name)] or [c for c, t in terms.items() if fold(t) == fold(re.sub(r"\([^)]*\)", "", name))]
    if not hit and sig:
        hit = [c for c, t in terms.items() if t.endswith("(%s)" % sig.group(1))]
    if len(hit) == 1:
        proposals.append((name, hit[0]))

out = [f"""-- Quadro #3428 · Entrega 4 (C09): TUSS tabela 22 da ANS, versão 202611, e PROPOSTA de vínculo exame → código para revisão humana.
-- Fonte: https://www.ans.gov.br/arquivos/extras/tiss/Padrao_TISS_Representacao_de_Conceitos_em_Saude_202611.zip (planilha TUSS 22) · sha256 {sha}
-- {len(codes)} códigos; {len(proposals)} propostas. Gerado por scripts/c3428e4-gen-tuss.py. Nenhum código é gerado por IA.
-- A proposta NÃO é lida por tela, função nem PDF: só passa a valer depois de conferida por uma pessoa (próxima entrega).
-- Rollback: drop table public.tuss_exam_proposals, public.tuss_procedures;
create table if not exists public.tuss_procedures (
  code text primary key check (code ~ '^[0-9]{{8}}$'),
  term text not null,
  table_version text not null default '202611',
  valid_from date,
  valid_to date
);
create table if not exists public.tuss_exam_proposals (
  exam_name text not null,
  code text not null references public.tuss_procedures(code),
  status text not null default 'proposta' check (status in ('proposta', 'confirmado', 'recusado')),
  reviewed_by uuid references public.professionals(id) on delete set null,
  reviewed_at timestamptz,
  primary key (exam_name, code),
  check (status = 'proposta' or reviewed_at is not null)
);
alter table public.tuss_procedures enable row level security;
alter table public.tuss_exam_proposals enable row level security;
revoke all on public.tuss_procedures, public.tuss_exam_proposals from public, anon, authenticated;
grant select on public.tuss_procedures to authenticated;
grant select, insert, update, delete on public.tuss_procedures, public.tuss_exam_proposals to service_role;
drop policy if exists tuss_procedures_select on public.tuss_procedures;
create policy tuss_procedures_select on public.tuss_procedures for select to authenticated using (true);
"""]
vals = ["(%s,%s,%s,%s)" % (q(c), q(t), day(a), day(b)) for c, (t, a, b) in sorted(codes.items())]
for i in range(0, len(vals), 1000):
    out.append("insert into public.tuss_procedures (code, term, valid_from, valid_to) values\n" + ",\n".join(vals[i:i + 1000]) + "\non conflict (code) do nothing;\n")
out.append("insert into public.tuss_exam_proposals (exam_name, code) values\n" + ",\n".join("(%s,%s)" % (q(n), q(c)) for n, c in proposals) + "\non conflict do nothing;\n")
out.append("""
insert into public.schema_migration_log (version, filename, description, session)
select '20261222190200', '20261222190200_c3428_e4_tuss.sql', 'Quadro #3428 E4 (C09): TUSS 22 da ANS (202611) e proposta de vínculo a revisar.', 'C3428'
 where not exists (select 1 from public.schema_migration_log l where l.version = '20261222190200');
""")
open(sys.argv[2], "w").write("".join(out))
print(len(codes), len(proposals))
for p in proposals:
    print(p[0], "->", p[1], codes[p[1]][0])
