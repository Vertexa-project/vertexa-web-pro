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
