// Quadro #3429 — plano alimentar real da cliente (PDF "plano-real-7dias.pdf", texto extraído com unpdf 1.9.1, 3 páginas).
// Antes: separador "·" não reconhecido, nome do prato quebrado no "+", kcal colado no último item, página 3 virando refeição.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { buildMeals, initConference } from "../../../../src/lib/domain/docImport";
import { extractCodeTable, parseCodeRow, parseIngredient } from "./dietCodes";
import { readDemo } from "./demo";
import type { DocReadResult } from "./types";

const pages: string[] = JSON.parse(readFileSync(`${__dirname}/fixtures/dieta-c3429-plano-real-7-dias.json`, "utf8"));
const read = (p: string[] = pages): DocReadResult => readDemo({ kind: "dieta", pages: p, isImage: false, today: "2026-12-19" });
const r = read();
const groupsOf = (meal: string) => r.groups.filter((g) => g.title === meal).sort((a, b) => (a.option ?? 0) - (b.option ?? 0));
const items = (gid: string) => r.fields.filter((f) => f.group === gid && /\.i\d+$/.test(f.key)).map((f) => `${f.label}|${f.value}`);
const kcal = (gid: string) => r.fields.find((f) => f.key === `${gid}.kcal`)?.value;

const EXPECTED: Record<string, Array<[string, string, string]>> = {
  "Café da manhã": [["B1", "Vitamina banana + whey", "453"], ["B2", "Ovos + pão + fruta", "375"], ["B3", "Iogurte + whey + banana", "417"], ["B4", "Sanduíche de frango", "383"]],
  "Almoço": [["A1", "Frango, arroz e legumes", "570"], ["A2", "Arroz, feijão e frango", "567"], ["A3", "Carne magra + batata", "537"], ["A4", "Frango panko + arroz", "615"]],
  "Lanche da tarde": [["L1", "Iogurte, maçã e castanhas", "270"], ["L2", "Vitamina leve de banana", "257"], ["L3", "Sanduíche de queijo", "244"], ["L4", "Fruta + whey", "268"]],
  "Jantar": [["J1", "Frango panko crocante", "672"], ["J2", "Arroz, frango e feijão", "591"], ["J3", "Omelete com arroz", "556"], ["J4", "Carne moída + arroz e feijão", "562"]],
};

describe("PDF real do plano (3 páginas)", () => {
  it("4 refeições, 4 opções cada, só elas (nada da página 3, nem cabeçalho, nem rodapé)", () => {
    expect(r.notice).toBeNull();
    expect(r.groups.filter((g) => !g.parent).map((g) => g.title)).toEqual(Object.keys(EXPECTED));
    for (const meal of Object.keys(EXPECTED)) expect(groupsOf(meal)).toHaveLength(4);
    expect(r.groups).toHaveLength(16);
    expect(r.fields.every((f) => f.page === 2 || /\.time$/.test(f.key))).toBe(true);
  });

  it.each(Object.entries(EXPECTED))("%s: códigos, nomes completos e kcal de cada opção", (meal, rows) => {
    const gs = groupsOf(meal);
    expect(gs.map((g) => [g.code, g.dish, kcal(g.id)])).toEqual(rows);
    expect(gs.map((g) => g.subtitle)).toEqual(rows.map(([c, d]) => `${c} · ${d}`));
    expect(gs.map((g) => g.option)).toEqual([1, 2, 3, 4]);
    expect(gs.slice(1).every((g) => g.parent === gs[0].id)).toBe(true);
  });

  it("itens 'Nome | qtd unidade' certos (B1, A4, J2, L4, J1)", () => {
    expect(items("m0")).toEqual(["Banana|100 g", "Whey|30 g", "Aveia|40 g", "Leite desnatado|250 ml"]);
    expect(items("m0o2")).toEqual(["Ovos|2 un", "Pão integral|2 fatias", "Mamão|150 g", "Requeijão light|20 g"]);
    expect(items("m1o4")).toEqual(["Frango pronto|150 g", "Panko seca|25 g", "Ovo para empanar|1 un", "Azeite|5 g", "Arroz cozido|100 g", "Salada|100 g"]);
    expect(items("m2o4")).toEqual(["Banana|100 g", "Whey|30 g com água", "Amendoim torrado|10 g"]);
    expect(items("m3")).toEqual(["Frango pronto|150 g", "Panko seca|30 g", "Ovo para empanar|1 un", "Azeite|5 g", "Arroz cozido|130 g", "Salada|100 g"]);
    // quebra '150' + 'g;' remontada
    expect(items("m3o2")).toEqual(["Arroz cozido|120 g", "Frango grelhado|150 g", "Feijão cozido|120 g", "Legumes|150 g", "Azeite|5 g"]);
    expect(items("m3o3")).toEqual(["Ovos|3 un", "Queijo minas frescal|40 g", "Arroz cozido|120 g", "Tomate e folhas|150 g", "Azeite|5 g"]);
    expect(items("m3o4")).toEqual(["Patinho moído cozido|150 g", "Arroz cozido|100 g", "Feijão cozido|100 g", "Salada|150 g", "Azeite|5 g"]);
  });

  it("nenhum item com kcal colado, nenhum cabeçalho, nenhum item incerto, todos com quantidade e unidade", () => {
    const its = r.fields.filter((f) => /\.i\d+$/.test(f.key));
    expect(its.length).toBeGreaterThan(55);
    expect(its.every((f) => /^\d+(?:,\d+)? (?:g|ml|un|fatias)(?: com água)?$/.test(f.value ?? ""))).toBe(true);
    expect(its.every((f) => !f.uncertain)).toBe(true);
    expect(its.some((f) => /c[oó]digo|ingredientes|p[áa]gina|kcal|panko seca, 30/i.test(`${f.label} ${f.value}`) && !/^Panko seca$/.test(f.label))).toBe(false);
    expect(its.some((f) => /\d{3}$/.test(f.label) || /\s\d{3}$/.test(f.value ?? ""))).toBe(false);
  });

  it("salva: buildMeals leva código, prato, itens e kcal; total do dia pela 1ª opção", () => {
    const meals = buildMeals(r, initConference(r));
    expect(meals.map((m) => [m.name, m.code, m.dish, m.calories, (m.options ?? []).length])).toEqual([
      ["Café da manhã", "B1", "Vitamina banana + whey", 453, 3], ["Almoço", "A1", "Frango, arroz e legumes", 570, 3],
      ["Lanche da tarde", "L1", "Iogurte, maçã e castanhas", 270, 3], ["Jantar", "J1", "Frango panko crocante", 672, 3],
    ]);
    expect(meals[3].options!.map((o) => [o.code, o.name, o.calories])).toEqual([["J2", "Arroz, frango e feijão", 591], ["J3", "Omelete com arroz", 556], ["J4", "Carne moída + arroz e feijão", 562]]);
    expect(meals[0].items[0]).toBe("Banana — 100 g");
    // meal_option_items: option_index 1..4, uma linha por ingrediente
    expect(meals.map((m) => (m.optionItems ?? []).map((o) => `${o.option_index}:${o.items.length}`).join(","))).toEqual(["1:4,2:4,3:4,4:4", "1:4,2:5,3:4,4:6", "1:3,2:3,3:3,4:3", "1:6,2:5,3:5,4:5"]);
    expect(meals[0].optionItems![0].items[0]).toMatchObject({ name: "Banana", quantity: 100, unit: "g" });
    expect(meals[0].optionItems![1].items[0]).toMatchObject({ name: "Ovos", quantity: 2, unit: "un" });
  });
});

describe("regras do leitor da tabela (peças)", () => {
  it("kcal final: número depois de unidade vira kcal; sem unidade antes continua sendo quantidade", () => {
    expect(parseCodeRow("J2", "Arroz e frango Arroz cozido, 120 g; Azeite, 5 g 591")).toMatchObject({ kcal: "591", ingredients: "Arroz cozido, 120 g; Azeite, 5 g" });
    expect(parseCodeRow("J2", "Arroz e frango Arroz cozido, 120 g; Legumes, 150")).toMatchObject({ kcal: null });
    expect(parseCodeRow("B1", "Vitamina Banana, 100 g 1.250")?.kcal).toBe("1250");
  });
  it("nome do prato vai até o 1º ingrediente e '+' não separa", () => {
    expect(parseCodeRow("B1", "Vitamina banana + whey Banana, 100 g; Whey, 30 g 453")).toMatchObject({ dish: "Vitamina banana + whey", ingredients: "Banana, 100 g; Whey, 30 g" });
    expect(parseCodeRow("A1", "Frango, arroz e legumes Arroz cozido, 150 g")).toMatchObject({ dish: "Frango, arroz e legumes" });
    expect(parseCodeRow("A1", "só texto sem ingrediente")).toBeNull();
  });
  it("ingrediente: unidade com ponto, complemento e item sem número (incerto)", () => {
    expect(parseIngredient("Ovos, 2 un.")).toMatchObject({ name: "Ovos", qty: "2 un", uncertain: false });
    expect(parseIngredient("Whey, 30 g com água")).toMatchObject({ qty: "30 g com água" });
    expect(parseIngredient("Sal a gosto")).toMatchObject({ name: "Sal a gosto", qty: null, uncertain: true });
  });
  it("cabeçalho 'Código / prato…' e rodapé nunca viram campo; documento fora do formato devolve null", () => {
    expect(r.fields.some((f) => /c[oó]digo|prato|ingredientes/i.test(f.label))).toBe(false);
    expect(extractCodeTable(["Almoço\nArroz 100 g\nFeijão 80 g"])).toBeNull();
    expect(extractCodeTable(pages.slice(2))).toBeNull(); // só a página da receita especial
  });
  it("página nova fecha a tabela: linha com cara de código na página da receita (código novo) não vira opção", () => {
    const extra = [...pages, "Plano alimentar • valores aproximados Página 4\nReceita especial · molho\nJ9 – Molho da casa, 100 g; Alho, 5 g 120"];
    const again = extractCodeTable(extra)!;
    expect(again.groups.filter((g) => g.title === "Jantar")).toHaveLength(4);
    expect(again.groups.some((g) => g.code === "J9")).toBe(false);
  });
  it("código repetido na mesma refeição (J1 da receita) é ignorado", () => {
    const p = [pages[1].replace("J4 · Carne moída", "J1 · Outra Coisa Arroz, 10 g; Feijão, 10 g 100\nJ4 · Carne moída")];
    expect(groupsOf("Jantar")).toHaveLength(4);
    const again = extractCodeTable(p)!;
    expect(again.groups.filter((g) => g.title === "Jantar")).toHaveLength(4);
  });
});

describe("com a chave da IA: a tabela por regras manda (readDietTable)", async () => {
  const { readDietTable } = await import("./demo");
  const { normalizeModelOutput } = await import("./model");
  it("o resultado das regras sai igual ao do modo demonstração e a página 3 não entra", () => {
    const t = readDietTable({ kind: "dieta", pages, isImage: false, today: "2026-12-19" })!;
    expect(t.groups).toEqual(r.groups);
    expect(t.fields).toEqual(r.fields);
    expect(t.legible).toBe(true);
  });
  it("fora do formato (ou foto, ou outro tipo) devolve null e a IA segue valendo", () => {
    expect(readDietTable({ kind: "dieta", pages: ["Almoço\nArroz 100 g"], isImage: false })).toBeNull();
    expect(readDietTable({ kind: "dieta", pages: null, isImage: true })).toBeNull();
    expect(readDietTable({ kind: "treino", pages, isImage: false })).toBeNull();
  });
  it("o que a IA devolveria de ruim para este PDF (kcal colado, cabeçalho, nome quebrado) fica de fora", () => {
    // saída típica do modelo: item com "250 ml 453" e o cabeçalho como item — o normalizador antigo ainda conserta o kcal, mas perde código e nome do prato
    const raw = { groups: [{ id: "m0", title: "Café da manhã", subtitle: null }], fields: [
      { key: "m0.i0", group: "m0", label: "Leite desnatado", value: "250 ml 453", source: "x", page: 2, confidence: 0.9, options: null },
      { key: "m0.i1", group: "m0", label: "Código / prato Ingredientes (quantidade) kcal", value: null, source: "x", page: 2, confidence: 0.9, options: null }], unrecognized: [] };
    const ai = normalizeModelOutput("dieta", raw, { pages })!;
    expect(ai.groups[0].code).toBeUndefined(); // a IA nunca trouxe código nem prato: por isso as regras mandam
    expect(r.groups[0]).toMatchObject({ code: "B1", dish: "Vitamina banana + whey" });
  });
});
