import { describe, expect, it } from "vitest";

import { aiSummaryErrorMessage, generatedLine, groupByDate, modeLabel, pickSummary, usedSourceLabels, type AiSummaryRow } from "./aiSummary";

const row = (o: Partial<AiSummaryRow>): AiSummaryRow => ({
  id: "x", kind: "retorno", pre_consulta_id: null, mode: "demo", model: null, content: { bullets: [] }, sources: [], generated_at: "2026-12-09T13:05:00Z", generated_by_name: null, stale: false, ...o,
});

describe("aiSummary (domínio)", () => {
  it("pickSummary: retorno é um por paciente; pré-consulta é por pedido", () => {
    const rows = [row({ id: "a", kind: "pre_consulta", pre_consulta_id: "p1" }), row({ id: "b", kind: "pre_consulta", pre_consulta_id: "p2" }), row({ id: "c" })];
    expect(pickSummary(rows, "retorno")?.id).toBe("c");
    expect(pickSummary(rows, "pre_consulta", "p2")?.id).toBe("b");
    expect(pickSummary(rows, "pre_consulta", "p3")).toBeNull();
    expect(pickSummary([], "retorno")).toBeNull();
  });
  it("groupByDate junta a mesma data, mantém a ordem e deixa o sem data por último", () => {
    const b = (date: string | null, topic: string) => ({ topic, text: "t", date, sources: ["s"] });
    expect(groupByDate([b("10/11/2026", "Queixa"), b("10/11/2026", "Plano"), b(null, "Peso"), b("01/10/2026", "Queixa"), b("10/11/2026", "Peso")]).map((g) => [g.date, g.items.length]))
      .toEqual([["10/11/2026", 3], ["01/10/2026", 1], [null, 1]]);
  });
  it("usedSourceLabels lista só as fontes usadas, sem repetir", () => {
    const r = row({ content: { bullets: [{ topic: "a", text: "a", date: null, sources: ["e1"] }, { topic: "b", text: "b", date: null, sources: ["e1", "e2"] }] },
      sources: [{ id: "e1", kind: "exame", label: "Hemograma", date: null }, { id: "e2", kind: "exame", label: "Hemograma", date: null }, { id: "e3", kind: "exame", label: "Outro", date: null }] });
    expect(usedSourceLabels(r)).toEqual(["Hemograma"]);
  });
  it("generatedLine usa o horário de Brasília e aceita autor ausente", () => {
    expect(generatedLine({ generated_at: "2026-12-09T13:05:00Z", generated_by_name: "Dra. Ana" })).toBe("Gerado por Dra. Ana em 09/12 às 10:05");
    expect(generatedLine({ generated_at: "2026-12-09T13:05:00Z", generated_by_name: null })).toBe("Gerado em 09/12 às 10:05");
  });
  it("selo: demonstração x IA", () => {
    expect(modeLabel("demo")).toBe("Modo demonstração");
    expect(modeLabel("openai")).toBe("Gerado por IA");
  });
  it("mensagens de erro em português claro", () => {
    expect(aiSummaryErrorMessage("sem_acesso", "retorno")).toMatch(/não tem acesso/);
    expect(aiSummaryErrorMessage("sem_dados", "pre_consulta")).toMatch(/respostas nem exames/);
    expect(aiSummaryErrorMessage("sem_dados", "retorno")).toMatch(/atendimento finalizado/);
    expect(aiSummaryErrorMessage("function_error", "retorno")).toBe("Não foi possível gerar o resumo agora. Tente de novo.");
    for (const c of ["sem_acesso", "sem_dados", "unauthenticated", "x"]) expect(aiSummaryErrorMessage(c, "retorno")).not.toMatch(/function|jwt|rpc|edge/i);
  });
});
