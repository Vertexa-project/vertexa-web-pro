// Quadro #3429 — calculadora de alimentos única (servidor). Base: amostra real do food_catalog (TACO) + sementes da migração (seed.ts).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { readDemo } from "../docread/demo";
import { BAND, buildIndex, calc, calcItem, findFood, kcalBand, search } from "./calc";
import { fixtureContext, fixtureIndex } from "./fixtureContext";
import { norm, stem, tokens, wordsKey } from "./normalize";
import { ALIASES, seedSql } from "./seed";
import { householdGrams, parseQtyText, parseUnit } from "./units";

const ix = fixtureIndex();
const item = (name: string, qty: number | null, unit: string | null) => calcItem(ix, { name, qty, unit });

describe("normalização", () => {
  it("sem acento, sem pontuação; plural tosco", () => {
    expect(norm("  Pão  Integral, 2 FATIAS. ")).toBe("pao integral 2 fatias");
    expect(stem("ovos")).toBe("ovo");
    expect(stem("paes")).toBe("pao");
    expect(wordsKey("Castanhas")).toBe(wordsKey("castanha"));
    expect(tokens("Arroz cozido")).toEqual(["arroz"]);
  });
});

describe("unidades", () => {
  it("chaves canônicas", () => {
    expect(["g", "Gramas", "ml", "un.", "fatias", "col. de sopa", "colher de chá", "xícara", "scoop"].map(parseUnit)).toEqual(["g", "g", "ml", "un", "fatia", "col_sopa", "col_cha", "xicara", "scoop"]);
    expect(parseUnit("quilômetro")).toBeNull();
  });
  it("texto de quantidade", () => {
    expect(parseQtyText("100 g")).toMatchObject({ qty: 100, unit: "g" });
    expect(parseQtyText("30 g com água")).toMatchObject({ qty: 30, unit: "g" });
    expect(parseQtyText("1,5 col. de sopa")).toMatchObject({ qty: 1.5, unit: "col_sopa" });
    expect(parseQtyText("2 fatias")).toMatchObject({ qty: 2, unit: "fatia" });
    expect(parseQtyText("à vontade")).toMatchObject({ qty: null, unit: null });
  });
  it("medida da base: 'N unidade (X g)' vale só para a unidade pedida", () => {
    expect(householdGrams("1 col. sopa (25 g)", "col_sopa")).toBe(25);
    expect(householdGrams("3 col. de sopa (90 g)", "col_sopa")).toBe(30);
    expect(householdGrams("1 col. sopa (25 g)", "un")).toBeNull();
  });
});

describe("casamento: alias → nome → mesmos termos, nunca por parecença", () => {
  const name = (t: string) => findFood(ix, t)?.name ?? null;
  it("aliases do plano real", () => {
    expect(name("Arroz cozido")).toBe("Arroz branco cozido");
    expect(name("Peito de frango grelhado")).toBe("Frango grelhado");
    expect(name("Frango pronto")).toBe("Frango grelhado");
    expect(name("Feijão cozido")).toBe("Feijão cozido");
    expect(name("Patinho moído cozido")).toBe("Carne bovina magra");
    expect(name("Ovos")).toBe("Ovo inteiro");
    expect(name("Castanhas")).toBe("Castanha de caju");
    expect(name("Leite desnatado")).toBe("Leite desnatado (TBCA)"); // a linha 'Leite desnatado' da TACO está sem valores
    expect(name("Whey")).toBe("Whey protein (rótulo médio)");
    expect(name("Tomate e folhas")).toBe("Salada mista (genérica)");
  });
  it("nome exato e plural sem alias", () => {
    expect(name("Queijo minas frescal")).toBe("Queijo minas frescal");
    expect(name("Aveia em flocos")).toBe("Aveia em flocos");
  });
  it("sem par: não inventa (parecido não liga)", () => {
    expect(name("Moqueca de peixe")).toBeNull();
    expect(name("Frango xadrez")).toBeNull();
    const r = item("Moqueca de peixe", 200, "g");
    expect(r).toMatchObject({ matched: false, food_id: null, kcal: null, grams: null });
  });
  it("food_id explícito vale mais que o nome", () => {
    const id = findFood(ix, "Aveia")!.id;
    expect(findFood(ix, "qualquer coisa", id)!.name).toBe("Aveia em flocos");
    expect(findFood(ix, "x", "id-que-nao-existe")).toBeNull();
  });
  it("todo alias da semente aponta para um alimento com calorias", () => {
    for (const [a] of ALIASES) { const f = findFood(ix, a); expect(f, a).not.toBeNull(); expect(f!.kcal_100, a).not.toBeNull(); }
  });
});

describe("conta", () => {
  it("gramas diretas: 100 g de banana = 98,3 kcal (TACO 98,25 por 100 g)", () => {
    expect(item("Banana", 100, "g")).toMatchObject({ grams: 100, kcal: 98.3, matched: true, kcal_100g: 98.25, grams_per_unit: null });
  });
  it("ml vale grama (líquido)", () => {
    expect(item("Leite desnatado", 250, "ml")).toMatchObject({ grams: 250, grams_per_unit: 1, kcal: 87.5, protein_g: 8.5, carb_g: 12.3, fat_g: 0.5 });
  });
  it("medida caseira: ovo 2 un = 100 g; pão 2 fatias = 50 g; banana 1 un = 86 g; 1 col. sopa de arroz = 25 g", () => {
    expect(item("Ovos", 2, "un.")).toMatchObject({ grams: 100, grams_per_unit: 50, kcal: 145.7 });
    expect(item("Pão integral", 2, "fatias")).toMatchObject({ grams: 50, grams_per_unit: 25 });
    expect(item("Banana", 1, "un")).toMatchObject({ grams: 86, grams_per_unit: 86 });
    expect(item("Arroz cozido", 1, "col. de sopa")).toMatchObject({ grams: 25 });
    expect(item("Salada", 2, "col. de sopa")).toMatchObject({ grams: 30 }); // genérica 15 g
  });
  it("sem medida para a unidade: acha o alimento mas não chuta gramas (matched=false)", () => {
    const r = item("Whey", 1, "lata");
    expect(r).toMatchObject({ matched: false, grams: null, kcal: null, food_name: "Whey protein (rótulo médio)", kcal_100g: 400 });
    expect(item("Banana", 2, "furlongs")).toMatchObject({ matched: false, grams: null });
    expect(item("Banana", null, "g")).toMatchObject({ matched: false, grams: null, kcal_100g: 98.25 });
  });
  it("macros ausentes na base com kcal (azeite) valem 0; quantidade zero ou negativa não calcula", () => {
    expect(item("Azeite", 5, "g")).toMatchObject({ kcal: 44.2, protein_g: 0, carb_g: 0, fat_g: 5 });
    expect(item("Azeite", 0, "g")).toMatchObject({ matched: false });
    expect(item("Azeite", -3, "g")).toMatchObject({ matched: false });
  });
  it("total soma só o que casou e conta os sem par", () => {
    const r = calc(ix, [{ name: "Banana", qty: 100, unit: "g" }, { name: "Whey", qty: 30, unit: "g" }, { name: "Prato misterioso", qty: 100, unit: "g" }]);
    expect(r).toMatchObject({ kcal: 218, unmatched: 1 });
    expect(r.kcal_min).toBeUndefined();
    expect(r.items[2]).toMatchObject({ matched: false });
  });
  it("faixa de ±12% só com band=true", () => {
    const r = calc(ix, [{ name: "Arroz cozido", qty: 100, unit: "g" }, { name: "Frango grelhado", qty: 100, unit: "g" }], { band: true });
    expect(r.kcal).toBe(288);
    expect(BAND).toBe(0.12);
    expect([r.kcal_min, r.kcal_max]).toEqual([253, 323]);
    expect(kcalBand(1000)).toEqual({ kcal_min: 880, kcal_max: 1120 });
  });
});

describe("busca", () => {
  it("todos os termos; começa-com primeiro; só alimento com calorias", () => {
    const hits = search(ix, "banana");
    expect(hits[0].name).toBe("Banana");
    expect(hits.every((h) => h.kcal_100g > 0)).toBe(true);
    expect(search(ix, "arroz integral").map((h) => h.name)[0]).toContain("Arroz integral");
    expect(search(ix, "").length).toBe(0);
    expect(search(ix, "leite desnatado").some((h) => h.name === "Leite desnatado")).toBe(false); // linha da TACO sem valores não aparece
    expect(search(ix, "ban", 3).length).toBeLessThanOrEqual(3);
  });
});

describe("prova de sanidade: as 16 opções do plano real ficam perto do kcal declarado", () => {
  const pages = JSON.parse(readFileSync(`${__dirname}/../docread/fixtures/dieta-c3429-plano-real-7-dias.json`, "utf8")) as string[];
  const r = readDemo({ kind: "dieta", pages, isImage: false });
  const rows = r.groups.map((g) => {
    const its = r.fields.filter((f) => f.group === g.id && /\.i\d+$/.test(f.key)).map((f) => { const q = parseQtyText(f.value); return { name: f.label, qty: q.qty, unit: q.unit as string | null }; });
    const c = calc(ix, its);
    const declared = Number(r.fields.find((f) => f.key === `${g.id}.kcal`)!.value);
    return { code: g.code!, declared, calc: c.kcal, diff: c.kcal - declared, pct: Math.round(((c.kcal - declared) / declared) * 100), unmatched: c.unmatched };
  });
  it("todos os itens têm par e nenhuma opção passa de ±12% do declarado (diferença registrada)", () => {
    expect(rows).toHaveLength(16);
    expect(rows.every((x) => x.unmatched === 0)).toBe(true);
    expect(rows.map((x) => `${x.code} ${x.declared}→${x.calc} (${x.diff >= 0 ? "+" : ""}${x.diff})`)).toEqual([
      "B1 453→463 (+10)", "B2 375→374 (-1)", "B3 417→404 (-13)", "B4 383→377 (-6)",
      "A1 570→560 (-10)", "A2 567→556 (-11)", "A3 537→529 (-8)", "A4 615→606 (-9)",
      "L1 270→245 (-25)", "L2 257→266 (+9)", "L3 244→240 (-4)", "L4 268→279 (+11)",
      "J1 672→663 (-9)", "J2 591→582 (-9)", "J3 556→567 (+11)", "J4 562→623 (+61)",
    ]);
    expect(Math.max(...rows.map((x) => Math.abs(x.pct)))).toBeLessThanOrEqual(12);
  });
});

describe("sementes", () => {
  it("aliases sem repetição (alias_norm é único)", () => {
    const keys = ALIASES.map(([a]) => norm(a));
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("contexto sem aliases: ainda casa pelo nome", () => {
    const bare = buildIndex({ ...fixtureContext(), aliases: [] });
    expect(findFood(bare, "Banana")?.name).toBe("Banana");
    expect(findFood(bare, "Peito de frango grelhado")).toBeNull();
  });
  it("a migração traz exatamente o bloco gerado por seed.ts", () => {
    const sql = readFileSync(`${__dirname}/../../../migrations/20261219170000_c3429_plano_alimentar_5_1.sql`, "utf8");
    const a = sql.indexOf("-- BEGIN SEED"), b = sql.indexOf("-- END SEED");
    expect(a).toBeGreaterThan(0);
    expect(sql.slice(sql.indexOf("\n", a) + 1, b)).toBe(seedSql());
  });
});
