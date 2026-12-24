// Quadro #2663 — importação de dieta: os 4 anexos da cliente (texto extraído com unpdf 1.9.1 / mammoth) + tabela de 7 dias.
// Fixtures em fixtures/dieta-c2663-*.json; a tabela foi gerada por fixtures/pdf/mk.py (o PDF original da cliente ainda falta).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { buildMeals, conferenceStatus, initConference, markChecked, setFieldValue } from "../../../../src/lib/domain/docImport";
import { energyLabel, planEnergy } from "../../../../src/lib/domain/planEnergy";
import { readDemo } from "./demo";
import { normalizeModelOutput } from "./model";
import type { DocReadResult, ReadField } from "./types";

const fx = (n: string): string[] => JSON.parse(readFileSync(`${__dirname}/fixtures/${n}.json`, "utf8"));
const TODAY = "2026-12-09";
const readPages = (pages: string[]): DocReadResult => readDemo({ kind: "dieta", pages, isImage: false, today: TODAY });
const readFx = (n: string) => readPages(fx(n));
const items = (r: DocReadResult, gid: string) => r.fields.filter((f) => f.group === gid && /\.i\d+$/.test(f.key));
const field = (r: DocReadResult, key: string) => r.fields.find((f) => f.key === key);
const MEALS = ["Café da manhã", "Almoço", "Lanche da tarde", "Jantar"];

/** Resumo por refeição: opções e quantidade de itens de cada uma (opção 1 = a própria refeição). */
function shape(r: DocReadResult) {
  return r.groups.filter((g) => !g.parent).map((m) => ({
    meal: m.title,
    options: [m.id, ...r.groups.filter((o) => o.parent === m.id).map((o) => o.id)].map((id) => items(r, id).length),
  }));
}

describe.each([
  ["anexo 11 — formato 2 (opções em linhas separadas, PDF)", "dieta-c2663-formato2-opcoes-linhas", [5, 4, 5], [6, 6, 6], [3, 4, 4], [4, 4, 4]],
  ["anexo 12 — formato simples (PDF)", "dieta-c2663-formato3-simples-pdf", [5, 4, 5], [6, 6, 6], [3, 4, 4], [4, 4, 4]],
  ["anexo 13 — formato simples (DOCX)", "dieta-c2663-formato3-simples-docx", [5, 4, 5], [6, 6, 6], [3, 4, 4], [4, 4, 4]],
  ["anexo 14 — opções inline ('Opção 1: Ovos inteiros - 2 unidades')", "dieta-c2663-formato4-opcoes-inline", [5, 4, 5], [6, 6, 6], [3, 4, 4], [4, 4, 4]],
] as const)("%s", (_t, name, cafe, almoco, lanche, jantar) => {
  const r = readFx(name);
  it("4 refeições, cada uma com 3 opções exclusivas e a contagem de itens esperada", () => {
    expect(r.notice).toBeNull();
    expect(shape(r)).toEqual([
      { meal: "Café da manhã", options: [...cafe] }, { meal: "Almoço", options: [...almoco] },
      { meal: "Lanche da tarde", options: [...lanche] }, { meal: "Jantar", options: [...jantar] },
    ]);
    expect(r.groups.filter((g) => !g.parent).map((g) => g.title)).toEqual(MEALS);
    expect(r.groups.filter((g) => g.parent).map((g) => g.subtitle)).toEqual(Array(4).fill(["Opção 2", "Opção 3"]).flat());
  });
  it("'Opção N' nunca vira alimento; seções de orientação ficam fora dos itens", () => {
    expect(r.fields.some((f) => /op[cç][aã]o|alternativas|substitui|metas de refer/i.test(f.label))).toBe(false);
    expect(items(r, "m3o3").map((f) => f.label)).toEqual(["Wrap integral", "Frango desfiado", "Creme de ricota light", "Alface e vegetais"]);
    expect(r.unrecognized).toContain("Opção rápida - substitui o lanche da tarde:");
  });
  it("'Horários sugeridos: café 07:00; almoço 12:00; lanche 16:00; jantar 19:30' preenche o horário (antes: vazio)", () => {
    expect(["m0", "m1", "m2", "m3"].map((m) => field(r, `${m}.time`)!.value)).toEqual(["07:00", "12:00", "16:00", "19:30"]);
    expect(field(r, "m0.time")!.source).toMatch(/Horários sugeridos/);
  });
  it("'Ovos inteiros - 2 unidades + 2 claras' = dois itens, cada um com a sua quantidade", () => {
    const [ovos, claras] = items(r, "m0");
    expect(ovos).toMatchObject({ label: expect.stringMatching(/^Ovos inteiros$/), value: expect.stringMatching(/^2 un/), uncertain: false });
    expect(claras).toMatchObject({ label: expect.stringMatching(/^Claras/), value: expect.stringMatching(/^2 un/), uncertain: false });
  });
  it("troca dentro do item, condição sem quantidade inventada, 'Água' sem número fica incerta", () => {
    expect(items(r, "m0")[2]).toMatchObject({ label: "Pão francês", value: "1 unidade (ou pão integral - 2 fatias)" });
    expect(items(r, "m0")[4]).toMatchObject({ label: "Café sem açúcar", value: "se tolerado", uncertain: false });
    expect(items(r, "m3")[2]).toMatchObject({ label: "Frango", value: "150 g (ou carne magra - 130 g ou peixe - 180 g)" });
    expect(items(r, "m2o2").find((f) => f.label === "Água")).toMatchObject({ value: null, uncertain: true });
  });
  it("sem kcal por refeição no documento: nenhum kcal inventado e total 'não calculado' (nunca 0 nem soma de opções)", () => {
    expect(r.fields.some((f) => f.key.endsWith(".kcal"))).toBe(false);
    const meals = buildMeals(r, initConference(r));
    expect(meals).toHaveLength(4);
    expect(meals.map((m) => (m.options ?? []).length)).toEqual([2, 2, 2, 2]);
    expect(meals.map((m) => m.calories)).toEqual([null, null, null, null]);
    expect(planEnergy(meals).total).toBeNull();
    expect(energyLabel(planEnergy(meals))).toBe("Calorias não calculadas");
  });
  it("itens com valor ficam certos; os incertos são só os que o documento não deixa certo", () => {
    expect(r.fields.filter((f) => f.uncertain).map((f) => f.label)).toEqual(expect.arrayContaining(["Água"]));
    expect(r.fields.filter((f) => f.uncertain && f.value != null).every((f) => /Medida caseira/.test(f.reason ?? ""))).toBe(true);
  });
});

describe("anexos 12 e 13: PDF e DOCX saem iguais", () => {
  it("mesmos grupos, rótulos e valores", () => {
    const strip = (r: DocReadResult) => ({ g: r.groups, f: r.fields.map((f) => [f.key, f.label, f.value, f.uncertain]) });
    expect(strip(readFx("dieta-c2663-formato3-simples-docx"))).toEqual(strip(readFx("dieta-c2663-formato3-simples-pdf")));
  });
});

describe("cardápio em TABELA de 7 dias (fixture gerada com reportlab, extraída com unpdf)", () => {
  const r = readFx("dieta-c2663-tabela-7-dias");
  it("4 refeições; cada linha da tabela é uma opção exclusiva; contagem de itens por prato", () => {
    expect(shape(r)).toEqual([
      { meal: "Café da manhã", options: [4, 5] }, { meal: "Almoço", options: [5, 5, 4] },
      { meal: "Lanche", options: [3, 2] }, { meal: "Jantar", options: [3, 3] },
    ]);
    expect(r.groups.map((g) => g.subtitle)).toEqual([
      "Opção 1 · B1 - Vitamina banana", "Opção 2 · B2 - Ovos e pão",
      "Opção 1 · J2 - Arroz, frango e feijão", "Opção 2 · J3 - Omelete com arroz", "Opção 3 · J4 - Carne moída com arroz",
      "Opção 1 · L1 - Iogurte com fruta", "Opção 2 · L2 - Frutas", "Opção 1 · C1 - Sopa de legumes", "Opção 2 · C2 - Omelete",
    ]);
  });
  it("erro 1: o kcal vai para campo próprio, nunca no nome ou na quantidade", () => {
    expect(["m0", "m0o2", "m1", "m1o2", "m1o3", "m2", "m2o2", "m3", "m3o2"].map((g) => field(r, `${g}.kcal`)!.value)).toEqual(["453", "412", "591", "558", "672", "210", "165", "330", "280"]);
    const its = r.fields.filter((f) => /\.i\d+$/.test(f.key));
    expect(its.every((f) => !/\d{3,4}\s*$/.test(f.label) && !/\s\d{3,4}\s*$/.test(f.value ?? ""))).toBe(true);
    expect(its.find((f) => f.label === "Azeite" && f.group === "m1")).toMatchObject({ value: "5 g" });
    expect(items(r, "m0").find((f) => f.label === "Leite desnatado")).toMatchObject({ value: "250 ml" });
    expect(items(r, "m1o3").find((f) => f.label === "Carne moída")).toMatchObject({ value: "120 g" });
  });
  it("erro 2: item quebrado pela célula é remontado ('Arroz e' + 'feijão 150 g'; 'Azeite' + '5 g')", () => {
    expect(items(r, "m1o3").map((f) => `${f.label} | ${f.value}`)).toEqual(["Carne moída | 120 g", "Arroz e feijão | 150 g", "Legumes | 100 g", "Azeite | 5 g"]);
    expect(items(r, "m3").map((f) => `${f.label} | ${f.value}`)).toEqual(["Legumes variados | 300 g", "Frango desfiado | 100 g", "Azeite | 5 g"]);
    expect(items(r, "m0o2").at(-1)).toMatchObject({ label: "Café sem açúcar", value: "se tolerado" });
    expect(r.fields.filter((f) => /\.i\d+$/.test(f.key) && (f.label.length < 3 || /\b(e|de|com)$/i.test(f.label))).length).toBe(0);
  });
  it("erro 3: cabeçalho da tabela e o resumo semanal não viram campo", () => {
    expect(r.fields.some((f) => /c[oó]digo|ingredientes|quantidade\)|\bdia\b|segunda|ter[cç]a/i.test(`${f.label} ${f.value ?? ""}`))).toBe(false);
    expect(r.fields.some((f) => /\.i\d+$/.test(f.key) && f.page === 1)).toBe(false);
  });
  it("erro 4: item vazio nunca fica 'conferido'; sem kcal declarado o total não é 0", () => {
    expect(r.fields.filter((f) => /\.i\d+$/.test(f.key)).every((f) => f.value != null && f.value !== "")).toBe(true);
    const meals = buildMeals(r, initConference(r));
    // total do dia = soma da opção 1 de cada refeição (453 + 591 + 210 + 330); opções 2+ nunca entram
    expect(planEnergy(meals)).toEqual({ total: 1584, counted: 4, meals: 4, partial: 0 });
    expect(meals.map((m) => (m.options ?? []).map((o) => o.calories))).toEqual([[412], [558, 672], [165], [280]]);
    expect(field(r, "m0.time")).toMatchObject({ value: null }); // sem horário no PDF: vazio, não zero
  });
});

describe("tabela: variações de quebra e de escrita (não depende do PDF da cliente)", () => {
  const page = (...ls: string[]) => [ls.join("\n"), "Lanche\nL1 - X\nFruta 100 g 99"].slice(0, 1);
  it("'Nome, qtd kcal' (como nos prints) e unidade na linha seguinte ('150' + 'g')", () => {
    const r = readPages(page(
      "Almoço", "Código / prato Ingredientes (quantidade) kcal",
      "J2 - Arroz, frango e feijão Arroz cozido, 120 g, Legumes, 150", "g, Azeite, 5 g 591",
      "J3 - Omelete Ovos, 3 un, Queijo minas, 40 g 558",
    ));
    expect(items(r, "m0").map((f) => `${f.label} | ${f.value}`)).toEqual(["Arroz cozido | 120 g", "Legumes | 150 g", "Azeite | 5 g"]);
    expect(field(r, "m0.kcal")!.value).toBe("591");
    expect(items(r, "m0o2").map((f) => `${f.label} | ${f.value}`)).toEqual(["Ovos | 3 un", "Queijo minas | 40 g"]);
    expect(field(r, "m0o2.kcal")!.value).toBe("558");
  });
  it("número sem unidade fica como está, incerto; nunca vira g", () => {
    const r = readPages(page("Almoço", "J2 - Arroz com feijão Legumes 150, Azeite 5 g 591"));
    const leg = items(r, "m0").find((f) => f.label === "Legumes")!;
    expect(leg).toMatchObject({ value: "150", uncertain: true });
    expect(leg.reason).toMatch(/unidade/);
  });
});

describe("mesmo contrato na leitura pela IA (model.ts)", () => {
  const mk = (key: string, label: string, value: string | null, extra: Partial<ReadField> = {}) => ({ key, group: key.split(".")[0], label, value, source: "x", page: 1, confidence: 0.95, options: null, ...extra });
  it("kcal grudado no valor vai para o campo próprio; cabeçalho de tabela é descartado; sem kcal inventado", () => {
    const raw = {
      groups: [{ id: "m0", title: "Almoço", subtitle: null }],
      fields: [mk("m0.i0", "Azeite", "5 g 591"), mk("m0.i1", "Código / prato Ingredientes (quantidade) kcal", null), mk("m0.i2", "Arroz", "120 g")],
      unrecognized: [],
    };
    const r = normalizeModelOutput("dieta", raw, { pages: ["Azeite 5 g 591 Arroz 120 g"] })!;
    expect(r.fields.find((f) => f.key === "m0.i0")!.value).toBe("5 g");
    expect(r.fields.find((f) => f.key === "m0.kcal")).toMatchObject({ value: "591", uncertain: true });
    expect(r.fields.some((f) => /Código/.test(f.label))).toBe(false);
    expect(r.fields.filter((f) => f.key.endsWith(".kcal"))).toHaveLength(1);
  });
});

describe("conferência: nenhum alimento fica 'conferido' com a quantidade vazia", () => {
  const r = readFx("dieta-c2663-formato2-opcoes-linhas");
  const agua = r.fields.find((f) => f.label === "Água")!;
  it("não aceita o selo com valor vazio; digitar um valor libera; apagar de novo volta a bloquear", () => {
    let st = initConference(r);
    st = markChecked("dieta", r, st, agua.key, TODAY);
    expect(st.checked[agua.key]).toBeUndefined();
    expect(conferenceStatus("dieta", r, st, TODAY).pending).toContain(agua.key);
    st = markChecked("dieta", r, setFieldValue(r, st, agua.key, "200 ml"), agua.key, TODAY);
    expect(st.checked[agua.key]).toBe(true);
    const emptied = { ...st, values: { ...st.values, [agua.key]: "" } };
    expect(conferenceStatus("dieta", r, emptied, TODAY).pending).toContain(agua.key);
    expect(conferenceStatus("dieta", r, emptied, TODAY).canConfirm).toBe(false);
  });
  it("item certo cujo valor foi apagado também volta a pendente", () => {
    const k = items(r, "m1")[0].key;
    const st = { ...initConference(r), values: { ...initConference(r).values, [k]: "  " } };
    expect(conferenceStatus("dieta", r, st, TODAY).pending).toContain(k);
  });
});

describe("DOCX é reconhecido pelo conteúdo", () => {
  it("zip 'PK' = DOCX; texto qualquer continua recusado", async () => {
    const { sniffMime, DOCX_MIME } = await import("./access");
    expect(sniffMime(new Uint8Array([0x50, 0x4b, 3, 4, 0]))).toBe(DOCX_MIME);
    expect(sniffMime(new TextEncoder().encode("texto"))).toBeNull();
  });
});
