import { describe, expect, it } from "vitest";

import { buildPrep, prepText, PREP_TEXT_MAX, type PrepData } from "./consultPrep";

const area = (a: string, previsto: number, feito: number, percentual: number | null) =>
  ({ area: a, previsto, feito, unidade: "doses", dias_periodo: 30, dias_com_registro: percentual == null ? 0 : 3, percentual }) as never;

export const PREP: PrepData = {
  today: "2026-12-24",
  since: "2026-11-20",
  last: {
    id: "e1", date: "2026-11-20", professional: "Dra. Teste",
    sections: [
      { id: "objetivo", fields: [{ id: "queixa_principal", label: "Queixa principal (frase do paciente)" }] },
      { id: "historia", fields: [{ id: "evolucao_peso_corpo", label: "Evolução do peso" }] },
      { id: "avaliacao", fields: [{ id: "impressao_clinica", label: "Impressão clínica" }] },
      { id: "conduta", fields: [{ id: "orientacoes", label: "Orientações dadas" }] },
    ],
    fields: {
      "objetivo.queixa_principal": { value: "Cansaço sintético", by: "manual" },
      "historia.evolucao_peso_corpo": { value: "Ganhou peso no ano", by: "ai" },
      "conduta.orientacoes": { value: "Dormir mais cedo", by: "manual" },
    },
    items: [{ kind: "hipotese", text: "Hipótese sintética", cid: null }, { kind: "conduta", text: "Caminhar", cid: null }],
    return_in_days: 30, return_on: null, no_exams: false,
    agreements: { text: "Beber água", date: "2026-11-20" }, addenda: [],
  },
  exams: [
    { ordered_on: "2026-11-20", name: "Hemograma", status: "received", received_on: "2026-12-01" },
    { ordered_on: "2026-11-20", name: "TSH", status: "pending", received_on: null },
  ],
  results: [],
  adherence: [area("remedios", 100, 3, 3), area("treino", 0, 0, null)],
  sleep: null, water: null,
  weight: { then_kg: 80, then_on: "2026-11-20", now_kg: 78.5, now_on: "2026-12-20" },
  risks: [],
};

const lines = (d: PrepData, id: string) => buildPrep(d).sections.find((s) => s.id === id)!.lines.join("\n");

describe("preparo da consulta", () => {
  it("traz a consulta anterior inteira, com a autoria do profissional e a marca do que a IA preencheu", () => {
    const p = buildPrep(PREP);
    expect(p.header).toBe("Preparo da consulta (anterior em 20/11/2026)");
    expect(lines(PREP, "consulta")).toContain("Cansaço sintético");
    expect(lines(PREP, "consulta")).toContain("Retorno previsto: 20/12/2026.");
    expect(lines(PREP, "historia")).toContain("Ganhou peso no ano (preenchido pela IA e finalizado pelo profissional)");
    expect(p.sections.find((s) => s.id === "hipoteses")!.title).toContain("Dra. Teste (não são da IA)");
    expect(lines(PREP, "hipoteses")).toContain("Hipótese: Hipótese sintética");
    for (const t of ["Caminhar", "Dormir mais cedo", "Beber água"]) expect(lines(PREP, "condutas")).toContain(t);
    expect(lines(PREP, "exames")).toContain("ainda não chegou: TSH");
    expect(lines(PREP, "exames")).toContain("Recebido em 01/12/2026: Hemograma");
    expect(lines(PREP, "exames")).toContain("Valores alterados: não registrado");
    expect(lines(PREP, "desde")).toContain("Remédios: 3%");
    expect(lines(PREP, "desde")).toContain("Treino: não registrado");
    expect(lines(PREP, "desde")).toContain("Sono: não registrado");
    expect(lines(PREP, "decidir")).toContain("Remédios em 3% do previsto.");
    expect(lines(PREP, "decidir")).toContain("Exames que ainda faltam: TSH.");
  });
  it("o mesmo exame pendente em dois pedidos aparece uma vez, com o pedido mais novo", () => {
    const e = (ordered_on: string, name: string) => ({ ordered_on, name, status: "pending" as const, received_on: null });
    const lines = buildPrep({ ...PREP, exams: [e("2026-12-17", "Ultrassonografia"), e("2026-12-17", "Ultrassonografia "), e("2026-12-20", "ultrassonografia")] }).sections.find((s) => s.id === "exames")!.lines;
    expect(lines.filter((l) => /ultrassonografia/i.test(l) && /não chegou/.test(l))).toEqual(["Pedido em 20/12/2026, ainda não chegou: ultrassonografia"]);
  });
  it("3% das doses não vira elogio", () => {
    expect(prepText(buildPrep(PREP))).not.toMatch(/excelente|consistente|parabéns/i);
  });
  it("sem consulta e sem dado: tudo como não registrado", () => {
    const empty: PrepData = { ...PREP, last: null, exams: [], results: [], adherence: [], weight: null };
    expect(buildPrep(empty).header).toBe("Preparo da consulta (sem consulta anterior, 24/12/2026)");
    for (const id of ["historia", "hipoteses", "condutas"]) expect(lines(empty, id)).toBe("não registrado");
    expect(lines(empty, "exames")).toMatch(/^não registrado/);
    expect(lines(empty, "desde")).toContain("Peso: não registrado");
    expect(prepText(buildPrep(empty))).not.toContain("0%");
  });
  it("o texto copiado começa pelo cabeçalho (o banco usa para não repetir), cabe no campo e não traz o preparo anterior de volta", () => {
    const big: PrepData = { ...PREP, last: { ...PREP.last!, fields: { "objetivo.queixa_principal": { value: "x".repeat(9000) }, "historia.evolucao_peso_corpo": { value: "Preparo da consulta (anterior em 01/10/2026)\nvelho" } } } };
    const p = buildPrep(big);
    expect(prepText(p).startsWith(p.header)).toBe(true);
    expect(prepText(p).length).toBeLessThanOrEqual(PREP_TEXT_MAX);
    expect(prepText(p)).not.toContain("velho");
  });
});
