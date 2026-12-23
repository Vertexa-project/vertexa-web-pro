import { describe, expect, it } from "vitest";

import {
  buildReturnReportDraft, latestWeightKg, refreshDraftMeasures, DEFAULT_MILESTONES, MARCO_TITLE, milestoneDueIso, milestoneRows, normalizeContent, normalizeMilestones, normalizeSavedMilestones,
  returnReportFileName, sectionIsEmpty, stripHiddenHypotheses, supplementInUse, validateForIssue, type ReturnReportSource,
} from "./returnReport";

const TODAY = "2026-12-09";
const base = (over: Partial<ReturnReportSource> = {}): ReturnReportSource => ({
  patientName: "Mariana Teste", goal: null, weightKg: null, targetKg: null, heightCm: null, weights: [], exams: [], examDocs: [], facts: {},
  workout: null, nutrition: null, supplements: [], periodFrom: null, ...over,
});

describe("datas dos marcos (emissão + semanas)", () => {
  it("soma semanas×7 dias a partir da emissão, cruzando mês e ano", () => {
    expect(milestoneDueIso("2026-12-09", 4)).toBe("2027-01-06");
    expect(milestoneDueIso("2026-12-09", 6)).toBe("2027-01-20");
    expect(milestoneDueIso("2026-02-20", 1)).toBe("2026-02-27");
    expect(milestoneDueIso("2028-02-22", 1)).toBe("2028-02-29"); // ano bissexto
  });
  it("monta as linhas do cronograma em ordem de data, com os nomes do catálogo", () => {
    const rows = milestoneRows([{ kind: "exams", weeks: 6 }, { kind: "consult", weeks: 4 }, { kind: "contact", weeks: 1 }], TODAY);
    expect(rows.map((r) => [r.when, r.date, r.what])).toEqual([
      ["Em 1 semana", "16/12/2026", "Conversa de acompanhamento"],
      ["Em 4 semanas", "06/01/2027", "Consulta de retorno"],
      ["Em 6 semanas", "20/01/2027", "Reavaliar exames"],
    ]);
  });
  it("o padrão é retorno em 4 semanas e reavaliar exames em 6; nomes iguais ao catálogo do servidor", () => {
    expect(DEFAULT_MILESTONES).toEqual([{ kind: "consult", weeks: 4 }, { kind: "exams", weeks: 6 }]);
    expect(MARCO_TITLE).toEqual({ consult: "Consulta de retorno", exams: "Reavaliar exames", assessment: "Reavaliação de medidas", contact: "Conversa de acompanhamento" });
  });
  it("normaliza semanas e ordena; ignora lixo salvo", () => {
    expect(normalizeMilestones([{ kind: "exams", weeks: 6.4 }, { kind: "consult", weeks: 2 }])).toEqual([{ kind: "consult", weeks: 2 }, { kind: "exams", weeks: 6 }]);
    expect(normalizeSavedMilestones([{ kind: "consult", weeks: "4" }, { kind: "x", weeks: 1 }, null])).toEqual([{ kind: "consult", weeks: 4 }]);
    expect(normalizeSavedMilestones("nada")).toEqual([]);
  });
});

describe("rascunho por regras (só o que está registrado)", () => {
  it("sem nenhum dado: seções vazias e só a de próximos passos incluída; nada inventado", () => {
    const c = buildReturnReportDraft(base(), TODAY);
    expect(c.sections.map((s) => s.key)).toEqual(["partida", "exames", "condutas", "treino", "alimentacao", "suplementos", "proximos"]);
    expect(c.sections.filter((s) => s.include).map((s) => s.key)).toEqual(["proximos"]);
    expect(c.sections.every(sectionIsEmpty)).toBe(true);
    expect(c.mode).toBe("demo");
  });
  it("ponto de partida: objetivo, peso, meta, altura, IMC e evolução do período em pt-BR", () => {
    const c = buildReturnReportDraft(base({
      goal: "Perder gordura mantendo massa", weightKg: 80, targetKg: 75, heightCm: 170,
      weights: [{ kg: 82, at: "2026-11-01T10:00:00Z" }, { kg: 80, at: "2026-12-01T10:00:00Z" }],
    }), TODAY);
    const p = c.sections[0];
    expect(p.include).toBe(true);
    expect(p.text).toBe("Objetivo: Perder gordura mantendo massa");
    expect(p.items).toEqual([
      "Peso registrado: 80 kg", "Meta de peso: 75 kg", "Altura: 1,7 m", "IMC: 27,7 kg/m²",
      "Peso no período: 82 kg em 01/11/2026 e 80 kg em 01/12/2026 (perda de 2 kg)",
    ]);
  });
  it("peso atual = pesagem mais recente da série, não o peso antigo do cadastro (Quadro #3180, D235)", () => {
    const c = buildReturnReportDraft(base({
      weightKg: 78.4, heightCm: 165,
      weights: [{ kg: 72.5, at: "2026-09-25T10:00:00Z" }, { kg: 70.3, at: "2026-12-17T10:00:00Z" }],
    }), TODAY);
    expect(c.sections[0].items).toContain("Peso registrado: 70,3 kg");
    expect(c.sections[0].items).toContain("IMC: 25,8 kg/m²");
    expect(c.sections[0].items.join(" ")).not.toContain("78,4");
  });
  it("exames: pendentes e entregues, arquivo anexado e achados do atendimento; dispensado não entra", () => {
    const c = buildReturnReportDraft(base({
      exams: [{ name: "Hemograma", status: "received", orderDate: "2026-11-20T12:00:00Z" }, { name: "ECG", status: "pending", orderDate: null }, { name: "Glicemia", status: "dismissed", orderDate: null }],
      examDocs: [{ title: "Laudo do ecocardiograma", date: "2026-12-02T12:00:00Z" }],
      facts: { Achados: ["Exame físico sem alterações"] },
    }), TODAY);
    const e = c.sections[1];
    expect(e.items).toEqual([
      "Hemograma — resultado já entregue (pedido de 20/11/2026)", "ECG — ainda pendente", "Laudo do ecocardiograma — arquivo anexado em 02/12/2026",
    ]);
    expect(e.text).toBe("Exame físico sem alterações");
  });
  it("condutas vêm do plano e da medicação; hipótese do prontuário não vai para o paciente (Quadro #3428)", () => {
    const c = buildReturnReportDraft(base({ facts: { "Plano e condutas": ["Manter dieta atual"], Medicações: ["Vitamina D 2000 UI"], Hipóteses: ["Sobrepeso"] } }), TODAY);
    expect(c.sections[2].items).toEqual(["Manter dieta atual", "Vitamina D 2000 UI"]);
    expect(c.sections[2].text).toBe("");
    expect(JSON.stringify(c)).not.toContain("Sobrepeso");
  });
  it("só a hipótese marcada como visível ao paciente entra", () => {
    const c = buildReturnReportDraft(base({ facts: { Hipóteses: ["Oculta"] }, visibleHypotheses: ["Resistência à insulina"] }), TODAY);
    expect(c.sections[2].text).toBe("Hipótese em avaliação: Resistência à insulina"); // D280: dita como hipótese
    expect(JSON.stringify(c)).not.toContain("Oculta");
  });
  it("rascunho antigo perde o parágrafo de hipótese e mantém o que o profissional escreveu", () => {
    const old = buildReturnReportDraft(base({ visibleHypotheses: ["Hipóteses diagnósticas: Sobrepeso", "Volte com o diário."] }), TODAY);
    const out = stripHiddenHypotheses(old, ["Hipóteses diagnósticas:  Sobrepeso"]);
    expect(out.sections[2].text).toBe("Hipótese em avaliação: Volte com o diário.");
    expect(stripHiddenHypotheses(out, ["outra"])).toBe(out);
  });
  it("treino, alimentação e suplementação atuais; suplemento fora da vigência e medicação não entram", () => {
    const c = buildReturnReportDraft(base({
      workout: { title: "ABC", days: [{ letter: "A", name: "Peito e tríceps", exercises: 6 }], weekBlocks: [{ name: "Caminhada", kind: "cardio", duration_seconds: 1200, intensity: "Leve", times_per_week: 3 }] },
      nutrition: { title: "Plano 1", meals: [{ name: "Café da manhã", time: "07:00", items: ["Ovos", "Pão"], calories: 400 }, { name: "Almoço", time: null, items: [], calories: 600 }] },
      supplements: [
        { name: "Whey", dose: "30 g", timeLabel: "Pós-treino", kind: "supplement", startsOn: null, endsOn: null, notes: null },
        { name: "Creatina", dose: "5 g", timeLabel: null, kind: null, startsOn: "2026-12-01", endsOn: null, notes: "com água" },
        { name: "Ômega", dose: null, timeLabel: null, kind: "supplement", startsOn: null, endsOn: "2026-11-30", notes: null },
        { name: "Remédio X", dose: "1 cp", timeLabel: null, kind: "medication", startsOn: null, endsOn: null, notes: null },
      ],
    }), TODAY);
    expect(c.sections[3].items).toEqual(["Treino A — Peito e tríceps · 6 exercícios", "Cardio: Caminhada — 20 min · Leve · 3 vezes por semana"]);
    expect(c.sections[4].items).toEqual(["Café da manhã · 07:00: Ovos, Pão (400 kcal)", "Almoço (600 kcal)"]);
    expect(c.sections[4].text).toContain("Total: 1.000 kcal/dia");
    expect(c.sections[5].items).toEqual(["Whey — 30 g · Pós-treino", "Creatina — 5 g (com água)"]);
    expect(supplementInUse({ name: "x", dose: null, timeLabel: null, kind: "supplement", startsOn: "2027-01-01", endsOn: null, notes: null }, TODAY)).toBe(false);
  });
});

describe("validação antes de emitir", () => {
  const empty = buildReturnReportDraft(base(), TODAY);
  it("vazio e sem marcos é bloqueado; vazio com marco pode", () => {
    expect(validateForIssue(empty, []).errors).toHaveLength(1);
    expect(validateForIssue(empty, DEFAULT_MILESTONES).errors).toEqual([]);
  });
  it("seção incluída e vazia avisa; semanas fora de 1..52 bloqueiam", () => {
    const c = { ...empty, sections: empty.sections.map((s) => (s.key === "exames" ? { ...s, include: true } : s)) };
    expect(validateForIssue(c, DEFAULT_MILESTONES).warnings).toEqual(['A seção "Exames e resultados" está vazia: preencha ou desmarque "Incluir no PDF".']);
    expect(validateForIssue(c, [{ kind: "consult", weeks: 0 }]).errors).toHaveLength(1);
    expect(validateForIssue(c, [{ kind: "consult", weeks: 53 }]).errors).toHaveLength(1);
    expect(validateForIssue(c, Array.from({ length: 9 }, () => ({ kind: "contact" as const, weeks: 2 }))).errors).toHaveLength(1);
  });
});

describe("conteúdo salvo", () => {
  it("normaliza JSON salvo: ordem do molde, seções desconhecidas ignoradas, ausentes ficam fora", () => {
    const fb = buildReturnReportDraft(base(), TODAY);
    const c = normalizeContent({ sections: [{ key: "condutas", text: "Texto", items: ["a", 3], include: true }, { key: "xis", text: "?" }] }, fb);
    expect(c.sections.map((s) => s.key)).toEqual(["partida", "exames", "condutas", "treino", "alimentacao", "suplementos", "proximos"]);
    expect(c.sections[2]).toMatchObject({ text: "Texto", items: ["a"], include: true });
    expect(c.sections[0].include).toBe(false);
    expect(normalizeContent(null, fb)).toBe(fb);
  });
  it("nome do arquivo sem acento e com a data da emissão", () => {
    expect(returnReportFileName("Mariana Teste Açaí", TODAY)).toBe("relatorio-retorno-mariana-teste-acai-2026-12-09.pdf");
  });
});

describe("latestWeightKg (D236)", () => {
  it("pega a pesagem mais recente da série, mesmo fora do período do relatório", () => {
    expect(latestWeightKg([{ weight: 73.8 }, { weight: 70.1 }, { weight: "70.3" }])).toBe(70.3);
  });
  it("ignora peso vazio no fim e devolve null sem série", () => {
    expect(latestWeightKg([{ weight: 71 }, { weight: null }])).toBe(71);
    expect(latestWeightKg([])).toBeNull();
  });
});

describe("refreshDraftMeasures (D238)", () => {
  const sec = (items: string[], text = "") => ({ key: "partida" as const, title: "t", lead: "l", text, items, include: true });
  const content = (items: string[], extra = "Nota minha") => ({ version: 1 as const, mode: "demo" as const, periodFrom: null, sections: [sec(items, extra)] });
  it("troca peso e IMC antigos do rascunho pelos de agora e mantém o resto", () => {
    const draft = content(["Peso registrado: 78,4 kg", "Minha observação", "IMC: 28,8 kg/m²"]);
    const fresh = content(["Peso registrado: 70,3 kg", "Altura: 1,65 m", "IMC: 25,8 kg/m²"], "");
    const out = refreshDraftMeasures(draft as never, fresh as never);
    expect(out.sections[0]!.items).toEqual(["Peso registrado: 70,3 kg", "Minha observação", "IMC: 25,8 kg/m²", "Altura: 1,65 m"]);
    expect(out.sections[0]!.text).toBe("Nota minha");
  });
  it("devolve o mesmo rascunho quando os números já estão certos", () => {
    const draft = content(["Peso registrado: 70,3 kg"]);
    expect(refreshDraftMeasures(draft as never, content(["Peso registrado: 70,3 kg"]) as never)).toBe(draft);
  });
});
