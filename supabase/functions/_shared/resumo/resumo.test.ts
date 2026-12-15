import { describe, expect, it } from "vitest";

import { buildDemoSummary } from "./demo.ts";
import { clip, dateBR, preConsultaFacts, retornoFacts, topicOf, type EncounterInput, type PatientBasics } from "./facts.ts";
import { buildSystemPrompt, buildUserPrompt } from "./prompt.ts";
import { validateSummary } from "./validate.ts";

const patient: PatientBasics = { goal: "Emagrecer", currentWeight: 92.4, targetWeight: 80, heightCm: 170 };
const questions = [
  { id: "objetivo", label: "Qual é o seu principal objetivo?" }, { id: "saude", label: "Doenças?" }, { id: "medicacoes", label: "Medicamentos?" },
  { id: "pergunta_13", label: "Tem alergia a algum alimento?" }, { id: "exames", label: "Exames recentes?" },
];
const pre = { id: "pc1", sentAt: "2026-11-20T12:00:00Z", answeredAt: "2026-11-21T15:00:00Z", questions, answers: { objetivo: "Perder 12 kg até maio", saude: "Gastrite", medicacoes: "Omeprazol 20 mg", pergunta_13: "Camarão", exames: "" } };

describe("fatos da pré-consulta", () => {
  it("junta ficha + respostas agrupadas + exame lido; ignora resposta vazia", () => {
    const set = preConsultaFacts(patient, pre, [{ id: "d1", title: "Hemograma.pdf", isImage: false, pages: ["Glicose 92 mg/dL", "Colesterol total 210"] }]);
    expect(set.facts.map((f) => f.topic)).toEqual(["Ficha", "Objetivo", "Saúde e medicações", "Tem alergia a algum alimento", "Exame: Hemograma.pdf"]);
    expect(set.facts[0]?.text).toBe("objetivo Emagrecer · peso atual 92,4 kg · meta 80 kg · altura 170 cm");
    expect(set.facts[2]?.text).toBe("Gastrite · Omeprazol 20 mg");
    expect(set.sources.map((s) => s.label)).toEqual(["Dados da ficha do paciente", "Respostas da pré-consulta", "Hemograma.pdf"]);
    expect(set.sources[1]?.date).toBe("21/11/2026");
    expect(set.facts[4]?.text).toBe("Glicose 92 mg/dL Colesterol total 210");
  });
  it("'Não se aplica' não vira fato e 'Não sei' fica explícito (D217)", () => {
    const qs = [{ id: "q1", label: "É a primeira consulta?", section: "Identificação" }, { id: "q2", label: "Sente palpitação?", section: "Cardiologia A" }];
    const set = preConsultaFacts(patient, { ...pre, questions: qs, answers: { q1: "Não se aplica", q2: "Não sei" } }, []);
    const texts = set.facts.map((f) => f.text).join(" | ");
    expect(texts).not.toMatch(/primeira consulta/);
    expect(texts).toContain("Sente palpitação: o paciente respondeu que não sabe");
  });
  it("exame em foto, PDF sem texto ou grande demais vira aviso honesto, sem inventar conteúdo", () => {
    const set = preConsultaFacts(patient, pre, [
      { id: "a", title: "Foto do exame", isImage: true, pages: null }, { id: "b", title: "Escaneado.pdf", isImage: false, pages: null }, { id: "c", title: "Enorme.pdf", isImage: false, pages: null, tooBig: true },
    ]);
    expect(set.facts.some((f) => f.topic.startsWith("Exame"))).toBe(false);
    expect(set.notes).toHaveLength(3);
    expect(set.notes[0]).toMatch(/é uma foto e não foi lido/);
    expect(set.notes[1]).toMatch(/Não consegui ler o texto/);
    expect(set.notes[2]).toMatch(/grande demais/);
  });
  it("pergunta de seção (#1497): o tópico é o título da seção e a pergunta curta vai no texto; a fonte cita a especialidade", () => {
    const qs = [
      { id: "card_dor_peito", label: "Sente dor ou desconforto no peito? Descreva localização, duração e intensidade.", section: "Cardiologia — A. Queixa principal e sintomas" },
      { id: "profissao", label: "Qual é a sua profissão?" },
    ];
    const set = preConsultaFacts(patient, { ...pre, questions: qs, answers: { card_dor_peito: "Não sei", profissao: "Professora" }, area: "cardio" }, []);
    expect(set.facts.map((f) => f.topic)).toEqual(["Ficha", "Cardiologia — A. Queixa principal e sintomas", "Qual é a sua profissão"]);
    expect(set.facts[1]?.text).toBe("Sente dor ou desconforto no peito: o paciente respondeu que não sabe");
    expect(set.sources[1]?.label).toBe("Respostas da pré-consulta (Cardiologia)");
  });
  it("respostas 'não informado' não entram", () => {
    const set = preConsultaFacts({ goal: null, currentWeight: null, targetWeight: null, heightCm: null }, { ...pre, answers: { objetivo: "não informado", saude: "Gastrite" } }, []);
    expect(set.facts.map((f) => f.topic)).toEqual(["Saúde e medicações"]);
  });
});

describe("resumo em modo demonstração (sem IA)", () => {
  it("é determinístico, usa só texto dos fatos e cita as fontes", () => {
    const set = preConsultaFacts(patient, pre, [{ id: "d1", title: "Hemograma.pdf", isImage: false, pages: ["Glicose 92 mg/dL"] }]);
    const a = buildDemoSummary(set);
    expect(buildDemoSummary(set)).toEqual(a);
    expect(a.bullets.find((b) => b.topic === "Objetivo")).toEqual({ topic: "Objetivo", text: "Perder 12 kg até maio", date: null, sources: ["pre"] });
    expect(a.bullets.find((b) => b.topic.startsWith("Exame"))?.text).toBe("Trecho lido do arquivo: Glicose 92 mg/dL");
    const corpus = set.facts.map((f) => f.text).join(" ");
    for (const b of a.bullets) expect(b.text.replace("Trecho lido do arquivo: ", "").replace(/…$/, "")).toSatisfy((t: string) => corpus.includes(t));
    const ids = new Set(set.sources.map((s) => s.id));
    for (const b of a.bullets) for (const s of b.sources) expect(ids.has(s)).toBe(true);
  });
  it("texto longo é recortado em fim de frase", () => {
    const long = `${"Frase curta. ".repeat(40)}`;
    expect(clip(long, 100).length).toBeLessThanOrEqual(101);
    expect(clip(long, 100)).toMatch(/[.…]$/);
  });
});

const enc = (id: string, finalizedAt: string, fields: Record<string, string>, sections?: EncounterInput["sections"]): EncounterInput => ({
  id, finalizedAt,
  sections: sections ?? [
    { id: "objetivo", fields: [{ id: "queixa_principal", label: "Queixa principal (frase do paciente)" }] },
    { id: "exame_fisico", fields: [{ id: "peso", label: "Peso" }, { id: "pressao_arterial", label: "Pressão arterial" }] },
    { id: "avaliacao", fields: [{ id: "hipoteses_diagnosticas", label: "Hipóteses diagnósticas" }] },
    { id: "conduta", fields: [{ id: "exames_solicitados", label: "Exames solicitados" }, { id: "medicacao_manipulados", label: "Medicação e manipulados prescritos" }, { id: "orientacoes", label: "Orientações dadas" }] },
    { id: "medicacoes", fields: [{ id: "uso_atual", label: "Uso atual (nome, dose, frequência, desde quando)" }] },
    { id: "profissional", system: true, fields: [{ id: "nome", label: "Nome" }] },
  ],
  fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { value: v, by: "ai" }])),
});

describe("fatos do retorno", () => {
  const e1 = enc("e1", "2026-11-10T14:00:00Z", {
    "objetivo.queixa_principal": "Cansaço ao final do dia", "exame_fisico.peso": "88,5 kg", "exame_fisico.pressao_arterial": "12 por 8",
    "avaliacao.hipoteses_diagnosticas": "Resistência à insulina a investigar", "conduta.exames_solicitados": "Glicemia e insulina de jejum",
    "conduta.medicacao_manipulados": "Metformina 500 mg", "conduta.orientacoes": "Reduzir açúcar", "medicacoes.uso_atual": "Omeprazol 20 mg", "profissional.nome": "Dr. Beto",
  });
  const e0 = enc("e0", "2026-10-01T14:00:00Z", { "objetivo.queixa_principal": "Ganho de peso", "conduta.orientacoes": "Iniciar caminhadas" });
  const e2 = enc("e2", "2026-09-01T14:00:00Z", { "objetivo.queixa_principal": "Primeira consulta" });
  const e3 = enc("e3", "2026-08-01T14:00:00Z", { "objetivo.queixa_principal": "Muito antiga" });

  it("separa queixa, achados, hipóteses, plano, medicações e exames pedidos, por data, do mais novo ao mais antigo; só os 3 últimos", () => {
    const set = retornoFacts(patient, [e0, e3, e1, e2], [], [], []);
    expect(set.sources.map((s) => s.label)).toEqual(["Atendimento de 10/11/2026", "Atendimento de 01/10/2026", "Atendimento de 01/09/2026"]);
    expect(set.facts.filter((f) => f.date === "10/11/2026").map((f) => f.topic)).toEqual(["Queixa", "Achados", "Hipóteses", "Plano e condutas", "Medicações", "Exames pedidos"]);
    const byTopic = Object.fromEntries(set.facts.filter((f) => f.date === "10/11/2026").map((f) => [f.topic, f.text]));
    expect(byTopic["Achados"]).toBe("Peso: 88,5 kg · Pressão arterial: 12 por 8");
    expect(byTopic["Medicações"]).toBe("Medicação e manipulados prescritos: Metformina 500 mg · Uso atual: Omeprazol 20 mg");
    expect(byTopic["Exames pedidos"]).toBe("Glicemia e insulina de jejum");
    expect(set.facts.some((f) => f.text.includes("Dr. Beto"))).toBe(false); // seção do sistema fica fora
    expect(set.facts.some((f) => f.text.includes("Muito antiga"))).toBe(false);
    expect(set.notes).toContain("Resumo dos 3 atendimentos mais recentes.");
  });
  it("dois atendimentos no mesmo dia ficam separados pela hora; número com ponto sai com vírgula", () => {
    const a = enc("a", "2026-12-04T05:24:00Z", { "exame_fisico.peso": "81.5" });
    const b = enc("b", "2026-12-04T05:31:00Z", { "exame_fisico.peso": "82,4 kg" });
    const set = retornoFacts(patient, [a, b], [], [], []);
    expect(set.facts.map((f) => f.date)).toEqual(["04/12/2026 às 02:31", "04/12/2026 às 02:24"]);
    expect(set.facts[1].text).toBe("Peso: 81,5");
  });

  it("sem atendimento: nenhum fato e aviso", () => {
    const set = retornoFacts(patient, [], [], [], []);
    expect(set.facts).toEqual([]);
    expect(set.notes).toEqual(["Ainda não há atendimento finalizado deste paciente."]);
  });
  it("receita e pedido de exame emitidos, pedidos da secretaria e evolução do peso entram com data", () => {
    const set = retornoFacts(patient, [e1], [
      { id: "d1", encounterId: "e1", docType: "receita", title: "Receita", signedAt: "2026-11-10T15:00:00Z", items: ["Metformina 500 mg, 1 cp por dia"] },
      { id: "d2", encounterId: "outro", docType: "receita", title: "De outro atendimento", signedAt: null, items: ["X"] },
    ], [{ id: "o1", title: null, createdAt: "2026-11-10T16:00:00Z", items: [{ name: "Hemograma", status: "received" }, { name: "TSH", status: "pending" }, { name: "Ferritina", status: "dismissed" }] }], [
      { kg: 92, at: "2026-10-01T10:00:00Z" }, { kg: 90, at: "2026-10-20T10:00:00Z" }, { kg: 88.5, at: "2026-11-10T10:00:00Z" },
    ]);
    expect(set.facts.find((f) => f.id === "doc.d1")?.text).toBe("Receita emitida: Metformina 500 mg, 1 cp por dia");
    expect(set.facts.some((f) => f.id === "doc.d2")).toBe(false);
    expect(set.facts.find((f) => f.id === "ord.o1")?.text).toBe("Pedido: já entregues: Hemograma · ainda pendentes: TSH");
    expect(set.facts.find((f) => f.id === "peso")?.text).toBe("92 kg em 01/10/2026 → 88,5 kg em 10/11/2026 (−3,5 kg, 3 registros); meta 80 kg");
  });
  it("topicOf: ids conhecidos primeiro, depois a natureza do campo (modelo próprio)", () => {
    expect(topicOf("qualquer", "queixa_principal", undefined)).toBe("Queixa");
    expect(topicOf("avaliacao", "x", undefined)).toBe("Hipóteses");
    expect(topicOf("meu_modelo", "dor", "achado")).toBe("Achados");
    expect(topicOf("meu_modelo", "plano", "plano")).toBe("Plano e condutas");
    expect(topicOf("meu_modelo", "texto", "relato")).toBe("Anotações");
  });
  it("demonstração do retorno: um tópico por linha, com a data, sem texto novo", () => {
    const set = retornoFacts(patient, [e1], [], [], []);
    const s = buildDemoSummary(set);
    expect(s.bullets[0]).toEqual({ topic: "Queixa", text: "Cansaço ao final do dia", date: "10/11/2026", sources: ["enc.e1"] });
    expect(s.bullets.every((b) => b.date === "10/11/2026")).toBe(true);
  });
  it("dateBR usa Brasília", () => {
    expect(dateBR("2026-12-10T01:30:00Z")).toBe("09/12/2026");
    expect(dateBR(null)).toBeNull();
    expect(dateBR("lixo")).toBeNull();
  });
});

describe("validação da resposta da IA", () => {
  const set = preConsultaFacts(patient, pre, [{ id: "d1", title: "Hemograma.pdf", isImage: false, pages: ["Glicose 92 mg/dL"] }]);
  const ok = { bullets: [{ topic: "Objetivo", text: "Quer perder 12 kg até maio.", date: null, sources: ["pre"] }, { topic: "Exame", text: "Glicose 92 mg/dL.", date: null, sources: ["ex1"] }] };
  it("aceita resposta fiel e copia os avisos do sistema", () => {
    const v = validateSummary(ok, set);
    expect(v?.bullets).toHaveLength(2);
    expect(v?.notes).toEqual(set.notes);
  });
  it("recusa número que não está nos fatos (invenção)", () => {
    expect(validateSummary({ bullets: [{ topic: "Objetivo", text: "Quer perder 15 kg.", date: null, sources: ["pre"] }] }, set)).toBeNull();
    expect(validateSummary({ bullets: [{ topic: "Exame", text: "Glicose 120 mg/dL.", date: null, sources: ["ex1"] }] }, set)).toBeNull();
  });
  it("recusa fonte inexistente, sem fonte, formato errado, texto enorme e vazio", () => {
    const b = (o: object) => ({ bullets: [{ topic: "T", text: "ok", date: null, sources: ["pre"], ...o }] });
    expect(validateSummary(b({ sources: ["fantasma"] }), set)).toBeNull();
    expect(validateSummary(b({ sources: [] }), set)).toBeNull();
    expect(validateSummary(b({ text: "x".repeat(500) }), set)).toBeNull();
    expect(validateSummary(b({ text: "" }), set)).toBeNull();
    expect(validateSummary({ bullets: [] }, set)).toBeNull();
    expect(validateSummary({ nada: 1 }, set)).toBeNull();
    // Tópico ruim sai sozinho; o resumo continua com os bons.
    const misto = validateSummary({ bullets: [
      { topic: "Objetivo", text: "Quer perder 15 kg.", date: null, sources: ["pre"] },
      { topic: "Fonte", text: "Texto.", date: null, sources: ["fantasma"] },
      ...ok.bullets,
    ] }, set);
    expect(misto?.bullets.map((x) => x.topic)).toEqual(ok.bullets.map((x) => x.topic));
    expect(validateSummary(null, set)).toBeNull();
    expect(validateSummary({ bullets: [{ topic: 1, text: "a", sources: ["pre"] }] }, set)).toBeNull();
  });
  it("retorno: data só vale se for de um fato; na pré-consulta a data é descartada", () => {
    const e1 = enc("e1", "2026-11-10T14:00:00Z", { "objetivo.queixa_principal": "Cansaço" });
    const r = retornoFacts(patient, [e1], [], [], []);
    const b = (date: string | null) => ({ bullets: [{ topic: "Queixa", text: "Cansaço.", date, sources: ["enc.e1"] }] });
    expect(validateSummary(b("10/11/2026"), r)?.bullets[0]?.date).toBe("10/11/2026");
    expect(validateSummary(b("11/11/2026"), r)).toBeNull();
    expect(validateSummary({ bullets: [{ topic: "Objetivo", text: "Quer perder 12 kg.", date: "21/11/2026", sources: ["pre"] }] }, set)?.bullets[0]?.date).toBeNull();
  });
  it("o pedido à IA leva só os fatos e proíbe diagnóstico/invenção; texto dos exames é tratado como dado", () => {
    const sys = buildSystemPrompt("pre_consulta");
    expect(sys).toMatch(/SOMENTE os fatos/);
    expect(sys).toMatch(/não faça diagnóstico/i);
    expect(sys).toMatch(/ignore qualquer ordem/);
    expect(buildSystemPrompt("retorno")).toMatch(/RETORNO/);
    const user = buildUserPrompt(set);
    expect(user).toContain("[pre] Objetivo");
    expect(user).toContain("Glicose 92 mg/dL");
    expect(user).not.toMatch(/Dados da ficha do paciente.*Dados da ficha/s);
  });
});
