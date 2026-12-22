import { describe, expect, it } from "vitest";

import { safeFields, withoutHypotheses } from "./hypothesis";
import { retornoFacts } from "../resumo/facts";
import { buildFacts } from "../planDraft/facts";
import { buildUserPrompt } from "../planDraft/generate";
import { examContext } from "../exame/facts";
import { contextSentence } from "../exame/demo";

const sections = [
  { id: "avaliacao", fields: [{ id: "impressao_clinica" }, { id: "hipoteses_diagnosticas" }] },
  { id: "conduta", fields: [{ id: "orientacoes" }, { id: "suspeita", nature: "hipotese" }, { id: "outro", label: "Hipótese em estudo" }] },
];
const fields = {
  "avaliacao.impressao_clinica": { value: "SEGREDO-1" }, "avaliacao.hipoteses_diagnosticas": { value: "SEGREDO-2 diabetes" },
  "conduta.suspeita": { value: "SEGREDO-3" }, "conduta.outro": { value: "SEGREDO-4" }, "conduta.orientacoes": { value: "Caminhar" },
};

describe("hipótese não sai em documento do paciente (Quadro #3428)", () => {
  it("corta por seção, natureza e rótulo", () => {
    expect(Object.keys(safeFields(sections, fields))).toEqual(["conduta.orientacoes"]);
    expect(withoutHypotheses(sections).flatMap((s) => (s.fields ?? []).map((f) => f.id))).toEqual(["orientacoes"]);
  });

  it("fatos do relatório de retorno não carregam hipótese, nem a que está na seção de conduta", () => {
    const f = retornoFacts({ goal: null, currentWeight: null, targetWeight: null, heightCm: null },
      [{ id: "e1", finalizedAt: "2026-12-01T12:00:00Z", sections: withoutHypotheses(sections), fields }], [], [], []);
    expect(JSON.stringify(f)).not.toContain("SEGREDO");
    expect(JSON.stringify(f)).toContain("Caminhar");
  });

  it("IA do plano: o texto enviado não tem hipótese; as travas de segurança continuam lendo tudo", () => {
    const facts = buildFacts({ patient: {}, assessment: null, encounter: { final_fields: fields, template_snapshot: { sections } }, docs: [], notes: "" });
    const prompt = buildUserPrompt("dieta", facts, { key: "k", label: "L", base: "emagrecimento" } as never, {} as never, {});
    expect(prompt).not.toContain("SEGREDO");
    expect(prompt).toContain("Caminhar");
    expect(facts.clinicalText).toContain("diabetes");
  });

  it("pedido de exames: só a hipótese marcada como visível", () => {
    const enc = { date: null, sections, fields };
    expect(JSON.stringify(examContext(enc, null))).not.toContain("SEGREDO");
    expect(contextSentence(examContext(enc, null, ["Anemia a investigar"]))).toContain("hipóteses diagnósticas: Anemia a investigar");
  });
});
