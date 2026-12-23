// Quadro #3428, achado D268 (item 3): título e identificação não viram "Linha sem nome".
import { describe, expect, it } from "vitest";

import { normalizeSupplementsOutput } from "./supplementsModel";

const item = (name: string | null, source: string, amount: string | null = "5") => ({ name, brand: null, dose_amount: amount, dose_unit: amount ? "g" : null, moment: null, frequency: null, duration_days: null, optional: false, note: null, actives: null, dispense: null, source, page: 1, confidence: 0.95 });
const HEADINGS = ["Suplementação", "Nome: Aurora Exemplo", "Paciente: Aurora Exemplo", "Médico: Dra. Teste", "CRM-SP 123456", "Data: 08/12/2026", "Farmácia: Exemplo", "Suplemento | Dose | Como tomar", "Prescrição de suplementos", "**SUPLEMENTAÇÃO**"];

describe("linhas não entendidas", () => {
  it("títulos, cabeçalhos e identificação saem da lista, mas continuam visíveis em 'títulos e avisos'", () => {
    const r = normalizeSupplementsOutput({ items: [item("Creatina", "Creatina 5 g")], unrecognized: HEADINGS }, { sourceText: null })!;
    expect(r.items.map((i) => i.name)).toEqual(["Creatina"]);
    expect(r.skipped).toEqual(HEADINGS);
  });
  it("o mesmo quando o modelo devolve o título como item sem nome", () => {
    const r = normalizeSupplementsOutput({ items: [item(null, "Suplementação", null), item(null, "Nome: Aurora Exemplo", null), item("Creatina", "Creatina 5 g")], unrecognized: [] }, { sourceText: null })!;
    expect(r.items.map((i) => i.name)).toEqual(["Creatina"]);
    expect(r.skipped).toEqual(["Suplementação", "Nome: Aurora Exemplo"]);
  });
  it("dúvida de verdade continua como item a conferir", () => {
    const doubts = ["Tomar o roxo à noite", "Nome: fórmula 2 g", "Vitamina (ilegível)", "Data: tomar 1 cápsula"];
    const r = normalizeSupplementsOutput({ items: [], unrecognized: doubts }, { sourceText: null })!;
    expect(r.items.map((i) => i.source)).toEqual(doubts);
    expect(r.items.every((i) => i.uncertain)).toBe(true);
    expect(r.skipped).toEqual([]);
  });
});

// D272: na mesma lista, o modelo às vezes devolvia o próprio suplemento como "fórmula", e tudo virava manipulado.
describe("suplemento comum devolvido como fórmula de um ativo", () => {
  const formula = (name: string, amount: string, over: Record<string, unknown> = {}) => ({ ...item(name, `${name} ${amount}`, null), actives: [{ name, amount }], ...over });
  const read = (...items: unknown[]) => normalizeSupplementsOutput({ items, unrecognized: [] }, { sourceText: null })!.items;
  it("vira suplemento com a quantidade na dose, sem fórmula e sem dúvida", () => {
    const [c, d] = read(formula("Creatina monohidratada", "5 g"), formula("Vitamina D3", "2.000 UI"));
    expect([c.isCompounded, c.actives, c.dose, c.uncertain]).toEqual([false, null, "5 g", false]);
    expect([d.isCompounded, d.actives, d.dose, d.note]).toEqual([false, null, "2.000 UI", null]);
  });
  it("com a dose já lida, não repete a quantidade; em cápsula, a força fica na observação", () => {
    const [a, b] = read(formula("Whey protein", "30 g", { dose_amount: "30", dose_unit: "g" }), formula("Vitamina D3", "2.000 UI", { dose_amount: "1", dose_unit: "cápsula" }));
    expect([a.dose, a.note]).toEqual(["30 g", null]);
    expect([b.dose, b.note, b.isCompounded]).toEqual(["1 cápsula", "Vitamina D3 2.000 UI", false]);
  });
  it("manipulado de verdade continua manipulado", () => {
    const [two, word, disp] = read(
      { ...formula("Composto da noite", "300 mg"), actives: [{ name: "Magnésio", amount: "300 mg" }, { name: "Taurina", amount: "500 mg" }] },
      formula("Magnésio", "300 mg", { source: "Manipulado: Magnésio 300 mg" }),
      formula("Magnésio", "300 mg", { dispense: "60 cápsulas" }),
    );
    expect([two, word, disp].map((i) => i.isCompounded)).toEqual([true, true, true]);
  });
});
