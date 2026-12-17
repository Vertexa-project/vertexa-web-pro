#!/usr/bin/env python3
"""Quadro #3181: gera supabase/migrations/20261216120000_c3181_plano_compartilhavel.sql (cabeça + dados da TACO + cauda).
Uso: scripts/c3181/build-migration.py <taco_composicao.csv>   (csv de github.com/brolesi/taco, data/processed/taco/, commit citado na cabeça)
Regras: valor vazio na TACO continua NULO; 'Tr' (1e-05) e negativo de carboidrato por diferença viram 0; 2 casas decimais. Nenhum valor é inventado."""
import csv, json, re, sys, pathlib

HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE.parent.parent / "supabase/migrations/20261216120000_c3181_plano_compartilhavel.sql"
rows = list(csv.DictReader(open(sys.argv[1], encoding="utf-8")))
lib = json.load(open(HERE / "alimentos-emojis.json", encoding="utf-8"))["alimentos"]
tmap = json.load(open(HERE / "taco-map.json", encoding="utf-8"))
models = json.load(open(HERE / "orientacoes-modelos.json", encoding="utf-8"))["modelos"]

def q(s):
    return "null" if s is None else "'" + str(s).replace("'", "''") + "'"

def num(v):
    if v is None or v == "":
        return None
    x = float(v)
    if x < 0 or x == 1e-05:
        x = 0.0
    return round(x, 2)

def n(v):
    return "null" if v is None else repr(v)

def measure(m):
    """'1 unidade pequena (50 g)' -> (50.0, 'g'); '10 unidades (120 g)' -> 12 g por unidade; sem (N g|ml) -> (None, 'g')."""
    g = re.search(r"\((\d+(?:[.,]\d+)?)\s*(g|ml)\)", m)
    if not g:
        return None, "ml" if re.search(r"\bml\b", m) else "g"
    total = float(g.group(1).replace(",", "."))
    c = re.match(r"^(½|\d+(?:[.,]\d+)?)", m)
    cnt = 0.5 if c and c.group(1) == "½" else (float(c.group(1).replace(",", ".")) if c else 1.0)
    return round(total / cnt, 2), g.group(2)

by_num = {int(r["numero_alimento"]): r for r in rows}
linked = {}  # numero -> entrada da biblioteca
for e in lib:
    k = tmap[e["nome"]]
    if k is not None:
        assert k in by_num and k not in linked, (e["nome"], k)
        linked[k] = e

cols = "(source, taco_number, library_key, name, taco_name, category, emoji, household_default, grams_per_unit, base_unit, kcal_100, protein_100, carb_100, fat_100)"
vals = []
for r in rows:
    k = int(r["numero_alimento"])
    e = linked.get(k)
    kcal, p, c, f = (num(r[x]) for x in ("energia_kcal", "proteina_g", "carboidrato_g", "lipideos_g"))
    if e:
        g, u = measure(e["medida_padrao"])
        vals.append(f"('TACO',{k},{q(e['nome'])},{q(e['nome'])},{q(r['descricao'].strip())},{q(e['categoria'])},{q(e['emoji'])},{q(e['medida_padrao'])},{n(g)},{q(u)},{n(kcal)},{n(p)},{n(c)},{n(f)})")
    else:
        vals.append(f"('TACO',{k},null,{q(r['descricao'].strip())},null,{q(r['categoria'])},null,null,null,'g',{n(kcal)},{n(p)},{n(c)},{n(f)})")
data = [f"-- ───────────── Dados: TACO 4ª ed. ({len(rows)} alimentos; {len(linked)} deles com nome, emoji, categoria e medida da biblioteca do cliente)\n"]
data.append(f"insert into public.food_catalog {cols} values\n  " + ",\n  ".join(vals) + "\non conflict do nothing;\n")

un = []
for e in lib:
    if tmap[e["nome"]] is None:
        g, u = measure(e["medida_padrao"])
        un.append(f"('biblioteca',null,{q(e['nome'])},{q(e['nome'])},null,{q(e['categoria'])},{q(e['emoji'])},{q(e['medida_padrao'])},{n(g)},{q(u)},null,null,null,null)")
data.append(f"\n-- Sem par na TACO ({len(un)}): ficam SEM nutrientes (o PDF mostra só a porção). Para somar, a clínica cadastra o rótulo.\ninsert into public.food_catalog {cols} values\n  " + ",\n  ".join(un) + "\non conflict do nothing;\n")

seed = json.dumps([{"nome": k, "orientacoes": v} for k, v in models.items()], ensure_ascii=False)
tail = f"""
-- ───────────── Modelos de orientação: semeados por clínica (6 do cliente). Clínica nova recebe por trigger.
create or replace function private.seed_meal_guidance_models(p_clinic uuid) returns void language sql security definer set search_path = '' as $f$
  insert into public.meal_guidance_models (clinic_id, name, orientations, is_seed)
  select p_clinic, m->>'nome', m->'orientacoes', true
    from jsonb_array_elements($m${seed}$m$::jsonb) m
  on conflict (clinic_id, lower(btrim(name))) do nothing
$f$;
revoke all on function private.seed_meal_guidance_models(uuid) from public, anon, authenticated;

create or replace function private.tg_clinics_seed_meal_guidance() returns trigger language plpgsql security definer set search_path = '' as $f$
begin perform private.seed_meal_guidance_models(new.id); return new; end $f$;
revoke all on function private.tg_clinics_seed_meal_guidance() from public, anon, authenticated;
drop trigger if exists clinics_seed_meal_guidance on public.clinics;
create trigger clinics_seed_meal_guidance after insert on public.clinics for each row execute function private.tg_clinics_seed_meal_guidance();

select private.seed_meal_guidance_models(c.id) from public.clinics c;

insert into public.schema_migration_log (version, filename, description, session)
values ('20261216120000','20261216120000_c3181_plano_compartilhavel.sql','C3181: base de alimentos (TACO 4ª ed. + rótulo por clínica), rascunho do plano compartilhável por paciente e modelos de orientação por clínica; RLS da equipe clínica.','C3181');
"""
OUT.write_text((HERE / "migration-head.sql").read_text(encoding="utf-8") + "\n".join(data) + tail, encoding="utf-8")
print(OUT, OUT.stat().st_size, "TACO", len(rows), "ligados", len(linked), "biblioteca sem par", len(un))
