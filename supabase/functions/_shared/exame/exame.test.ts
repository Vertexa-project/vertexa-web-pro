import { describe, expect, it, vi } from "vitest";

import { buildDemoJustification, contextSentence, NO_CONTEXT_NOTE } from "./demo";
import { examContext, type EncounterFields } from "./facts";
import { justifyAll, justifyOne } from "./justify";
import { buildSystemPrompt, buildUserPrompt } from "./prompt";
import { MAX_JUSTIFICATION, type ExamTemplateInput } from "./types";
import { validateJustification } from "./validate";

const MAPA: ExamTemplateInput = {
  id: "t1", title: "MAPA de 24 horas", requests: "Monitorização Ambulatorial da Pressão Arterial (MAPA) de 24 horas.",
  baseJustification: "Paciente em acompanhamento médico para controle de peso e redução do risco cardiometabólico",
};
const ECG: ExamTemplateInput = { id: "t2", title: "Eletrocardiograma de repouso", requests: "ECG de 12 derivações.", baseJustification: "Avaliação pré-participação esportiva." };

const enc = (fields: EncounterFields["fields"]): EncounterFields => ({
  date: "2026-12-05T13:00:00Z", fields,
  sections: [{ id: "avaliacao", fields: [{ id: "impressao_clinica" }, { id: "hipoteses_diagnosticas" }] }, { id: "exame_fisico", fields: [{ id: "peso" }, { id: "pressao_arterial" }] }],
});
const FIELDS = {
  "avaliacao.impressao_clinica": { value: "Sobrepeso com risco cardiometabólico aumentado." },
  "avaliacao.hipoteses_diagnosticas": { value: "Sobrepeso; resistência à insulina a investigar." },
  "exame_fisico.peso": { value: "81.5" },
  "exame_fisico.pressao_arterial": { value: "128/82 mmHg" },
};

describe("peso do pedido = última pesagem validada (Quadro #3180, D228)", () => {
  const PAT = { goal: null, currentWeight: 78.4, heightCm: 165 };
  it("troca o peso do atendimento antigo (78,4 kg) pela última pesagem validada, com a data", () => {
    const c = examContext(enc({ ...FIELDS, "exame_fisico.peso": { value: "78,4" } }), { ...PAT, validatedWeight: { kg: 68.9, date: "2026-08-27" } });
    const peso = c.facts.filter((f) => f.id === "peso");
    expect(peso).toHaveLength(1);
    expect(peso[0]).toMatchObject({ label: "Peso (última pesagem validada)", text: "68,9 kg em 27/08/2026" });
    expect(c.facts.map((f) => f.id)).toEqual(["peso", "pa"]);
    expect(JSON.stringify(c.facts)).not.toContain("78,4");
  });
  it("sem peso no atendimento, o validado entra no lugar do peso da ficha; sem validado, a ficha continua valendo", () => {
    const sem = examContext(enc({}), { ...PAT, validatedWeight: { kg: 70.8, date: "2026-05-29" } });
    expect(sem.facts.find((f) => f.id === "peso")?.text).toBe("70,8 kg em 29/05/2026");
    const ficha = examContext(enc({}), PAT);
    expect(ficha.facts.find((f) => f.id === "peso")).toMatchObject({ label: "Peso (ficha)", text: "78,4 kg" });
  });
  it("a justificativa em modo demonstração repete o peso validado, nunca o antigo", () => {
    const c = examContext(enc({ ...FIELDS, "exame_fisico.peso": { value: "78,4" } }), { ...PAT, validatedWeight: { kg: 68.9, date: "2026-08-27" } });
    const j = buildDemoJustification(MAPA, c);
    expect(j.text).toContain("peso 68,9 kg em 27/08/2026");
    expect(j.text).not.toContain("78,4");
  });
});

describe("fatos do atendimento", () => {
  it("lê peso e pressão, com data e decimal em pt-BR; impressão e hipóteses do prontuário ficam fora (Quadro #3428)", () => {
    const c = examContext(enc(FIELDS), null);
    expect(c.encounterDate).toBe("05/12/2026");
    expect(c.facts.map((f) => f.id)).toEqual(["peso", "pa"]);
    expect(c.facts.find((f) => f.id === "peso")?.text).toBe("81,5 kg");
  });
  it("ignora campo vazio ou 'não informado' e usa a ficha do paciente quando falta peso", () => {
    const c = examContext(enc({ "avaliacao.impressao_clinica": { value: "Não informado" }, "exame_fisico.peso": { value: "" } }), { goal: "Emagrecer", currentWeight: 90, heightCm: 170 });
    expect(c.facts.map((f) => f.id)).toEqual(["peso", "objetivo"]);
    expect(c.facts[0]?.text).toBe("90 kg");
  });
  it("valor digitado com ponto final não duplica a unidade nem deixa '.;' na frase (D166)", () => {
    const c = examContext(enc({ "exame_fisico.peso": { value: "78,4 kg." }, "exame_fisico.imc": { value: "27,8 kg/m²." }, "exame_fisico.frequencia_cardiaca": { value: "76 bpm." }, "historia.queixa_principal": { value: "Cansaço." } }), null);
    const t = Object.fromEntries(c.facts.map((f) => [f.id, f.text]));
    expect(t).toMatchObject({ peso: "78,4 kg", imc: "27,8 kg/m²", fc: "76 bpm", queixa: "Cansaço" });
  });
  it("sem atendimento e sem ficha: nenhum fato", () => {
    expect(examContext(null, null)).toEqual({ encounterDate: null, facts: [] });
  });
  it("acha o campo pelo id mesmo em modelo pessoal com outra seção", () => {
    const e: EncounterFields = { date: null, sections: [{ id: "meu_bloco", fields: [{ id: "queixa_principal" }] }], fields: { "meu_bloco.queixa_principal": { value: "Palpitações aos esforços." } } };
    expect(examContext(e, null).facts[0]?.text).toBe("Palpitações aos esforços");
  });
});

describe("justificativa em modo demonstração", () => {
  const ctx = examContext(enc(FIELDS), null, ["Resistência à insulina a investigar"]);
  it("junta a justificativa base com o que está registrado, sem inventar", () => {
    const j = buildDemoJustification(MAPA, ctx);
    expect(j.mode).toBe("demo");
    expect(j.text).toContain("Paciente em acompanhamento médico para controle de peso e redução do risco cardiometabólico.");
    expect(j.text).toContain("Dados do atendimento de 05/12/2026");
    expect(j.text).not.toContain("Sobrepeso com risco");
    expect(j.text).toContain("hipóteses diagnósticas: Resistência à insulina a investigar; medidas");
    expect(j.text).toContain("peso 81,5 kg");
    expect(j.notes).toEqual([]);
  });
  it("cada exame sai com a sua base e o mesmo contexto; mesma entrada, mesma saída", () => {
    const a = buildDemoJustification(ECG, ctx), b = buildDemoJustification(ECG, ctx);
    expect(a).toEqual(b);
    expect(a.text.startsWith("Avaliação pré-participação esportiva.")).toBe(true);
    expect(a.text).not.toContain("controle de peso e redução");
  });
  it("todo número do texto vem da base ou dos dados registrados", () => {
    const j = buildDemoJustification({ ...MAPA, baseJustification: "Paciente em acompanhamento por 3 meses." }, ctx);
    const allowed = new Set(`3 ${contextSentence(ctx)}`.match(/\d+(?:[.,]\d+)?/g)!.map((n) => n.replace(",", ".")));
    for (const n of j.text.match(/\d+(?:[.,]\d+)?/g) ?? []) expect(allowed.has(n.replace(",", "."))).toBe(true);
  });
  it("sem impressão nem hipótese: usa só a base e avisa", () => {
    const j = buildDemoJustification(MAPA, examContext(null, null));
    expect(j.text).toBe(`${MAPA.baseJustification}.`);
    expect(j.notes).toEqual([NO_CONTEXT_NOTE]);
  });
  it("só peso registrado: ainda avisa que falta a impressão clínica", () => {
    const j = buildDemoJustification(MAPA, examContext(enc({ "exame_fisico.peso": { value: "80" } }), null));
    expect(j.text).toContain("peso 80 kg");
    expect(j.notes).toEqual([NO_CONTEXT_NOTE]);
  });
  it("modelo sem justificativa base ainda gera um texto", () => {
    expect(buildDemoJustification({ ...MAPA, baseJustification: "" }, examContext(null, null)).text).toContain("MAPA de 24 horas");
  });
  it("respeita o limite de tamanho", () => {
    const big = examContext(enc({}), null, ["x ".repeat(3000)]);
    expect(buildDemoJustification({ ...MAPA, baseJustification: "y ".repeat(900) }, big).text.length).toBeLessThanOrEqual(MAX_JUSTIFICATION);
  });
});

describe("validação da resposta da IA", () => {
  const ctx = examContext(enc(FIELDS), null);
  it("aceita texto que só usa números dos dados", () => {
    expect(validateJustification({ justification: "Paciente com peso de 81,5 kg e pressão 128/82 mmHg, em acompanhamento cardiometabólico." }, MAPA, ctx)).toContain("81,5");
  });
  it("aceita número da justificativa base do modelo", () => {
    expect(validateJustification({ justification: "Avaliação do descenso em 24 horas." }, MAPA, ctx)).not.toBeNull();
  });
  it("recusa número inventado, formato errado e texto curto", () => {
    expect(validateJustification({ justification: "Paciente com peso de 95 kg em acompanhamento." }, MAPA, ctx)).toBeNull();
    expect(validateJustification({ texto: "x" }, MAPA, ctx)).toBeNull();
    expect(validateJustification("texto", MAPA, ctx)).toBeNull();
    expect(validateJustification({ justification: "Curto." }, MAPA, ctx)).toBeNull();
  });
});

describe("justificar com ou sem chave", () => {
  const ctx = examContext(enc(FIELDS), null);
  it("sem chave: demonstração, a IA nem é chamada", async () => {
    const r = await justifyAll([MAPA, ECG], ctx, null);
    expect(r.map((x) => x.mode)).toEqual(["demo", "demo"]);
    expect(r.map((x) => x.templateId)).toEqual(["t1", "t2"]);
  });
  it("com chave e resposta válida: usa a IA", async () => {
    const ask = vi.fn().mockResolvedValue({ justification: "Paciente em acompanhamento para controle de peso, com peso de 81,5 kg e risco cardiometabólico." });
    const r = await justifyOne(MAPA, ctx, ask);
    expect(r.mode).toBe("openai");
    expect(r.text).toContain("81,5 kg");
    expect(ask).toHaveBeenCalledTimes(1);
  });
  it("com chave e número inventado: cai no texto por regras e avisa", async () => {
    const r = await justifyOne(MAPA, ctx, async () => ({ justification: "Paciente com 120 kg e pressão 200/100 em acompanhamento." }));
    expect(r.mode).toBe("demo");
    expect(r.text).not.toContain("120");
    expect(r.notes.join(" ")).toContain("A IA não respondeu agora");
  });
  it("com chave e erro do provedor: cai no texto por regras", async () => {
    const r = await justifyOne(MAPA, ctx, async () => { throw new Error("exame_provider_500"); });
    expect(r.mode).toBe("demo");
  });
  it("o pedido à IA leva só dados clínicos: sem nome, e manda não inventar", () => {
    const u = buildUserPrompt(MAPA, ctx);
    expect(u).toContain("Exame: MAPA de 24 horas");
    expect(u).toContain("peso 81,5 kg");
    expect(buildSystemPrompt()).toMatch(/Não invente/);
  });
});

describe("exame avulso sem justificativa base (Quadro #3428, D300)", () => {
  const CINT: ExamTemplateInput = { id: "avulso:Cintilografia QA", title: "Cintilografia QA", requests: "Cintilografia QA", baseJustification: "" };
  const ctx = examContext(enc(FIELDS), { goal: null, currentWeight: null, heightCm: null });
  const BAD = { justification: "Solicito cintilografia para avaliar perfusão e ventilação pulmonar no acompanhamento." };
  const OK = { justification: "Paciente em acompanhamento por sobrepeso; exame solicitado para complementar a avaliação." };
  it("órgão que ninguém escreveu: pede de novo e aceita a resposta limpa", async () => {
    const ask = vi.fn().mockResolvedValueOnce(BAD).mockResolvedValueOnce(OK);
    const r = await justifyOne(CINT, ctx, ask);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ mode: "openai", text: OK.justification });
  });
  it("insistiu em inventar: fica o texto por regras, com o aviso certo", async () => {
    const r = await justifyOne(CINT, ctx, vi.fn().mockResolvedValue(BAD));
    expect(r.mode).toBe("demo");
    expect(r.text).not.toMatch(/pulmonar|perfus/i);
    expect(r.notes.join(" ")).toContain("não está nos dados");
  });
  it("o que está no nome do exame ou na justificativa base pode ser dito", async () => {
    const nome = { ...CINT, title: "Cintilografia pulmonar de perfusão e ventilação" };
    const ask = vi.fn().mockResolvedValue(BAD);
    expect((await justifyOne(nome, ctx, ask)).mode).toBe("openai");
    expect((await justifyOne({ ...CINT, baseJustification: "Dor torácica." }, ctx, ask)).mode).toBe("openai");
    expect(ask).toHaveBeenCalledTimes(2);
  });
});
