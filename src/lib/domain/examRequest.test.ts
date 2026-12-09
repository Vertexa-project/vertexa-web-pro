import { describe, expect, it } from "vitest";

import {
  cidLine, cidsToText, examErrorMessage, examRequestFilename, examRequestText, matchesSearch, orientationsToText, parseCidsText, parseOrientationsText, validateBlocks, type ExamBlock,
} from "./examRequest";

const B = (over: Partial<ExamBlock> = {}): ExamBlock => ({
  templateId: "t1", title: "MAPA de 24 horas", requests: "Monitorização Ambulatorial da Pressão Arterial (MAPA) de 24 horas.",
  justification: "Paciente em acompanhamento para controle de peso.", cids: [{ code: "Z13.6", label: "Rastreamento cardiovascular" }], orientations: ["Jejum de 8 horas."], ...over,
});

describe("CID e orientações em texto editável", () => {
  it("ida e volta: um CID por linha, com o nome", () => {
    const cids = [{ code: "E66.3", label: "Sobrepeso" }, { code: "Z13.6", label: "" }];
    expect(cidsToText(cids)).toBe("E66.3 — Sobrepeso\nZ13.6");
    expect(parseCidsText(cidsToText(cids))).toEqual({ cids, error: null });
    expect(cidLine(cids)).toBe("E66.3 — Sobrepeso; Z13.6");
  });
  it("aceita minúscula, hífen, ponto e vírgula e tira repetido", () => {
    expect(parseCidsText("e66.3 - Sobrepeso; E66.3\nz13.6").cids).toEqual([{ code: "E66.3", label: "Sobrepeso" }, { code: "Z13.6", label: "" }]);
  });
  it("recusa CID fora do formato e mais de 10", () => {
    expect(parseCidsText("sobrepeso").error).toMatch(/CID não reconhecido/);
    expect(parseCidsText(Array.from({ length: 11 }, (_, i) => `A0${i % 10}.${i}`.slice(0, 5) + String.fromCharCode(66 + i)).join("\n")).error).not.toBeNull();
  });
  it("orientações: tira marcador, vazio e repetido", () => {
    expect(parseOrientationsText("• Jejum de 8 horas.\n- jejum de 8 horas.\n\n  Levar exames.  ")).toEqual(["Jejum de 8 horas.", "Levar exames."]);
    expect(orientationsToText(["a", "b"])).toBe("a\nb");
  });
});

describe("busca no catálogo", () => {
  const t = { title: "Ecocardiograma transtorácico", requests: "Doppler pulsado", evaluates: "Estrutura, função cardíaca e válvulas." };
  it("sem acento nem maiúscula, no nome, no que avalia e no que solicita", () => {
    expect(matchesSearch(t, "ECOCARDIO")).toBe(true);
    expect(matchesSearch(t, "funcao cardiaca")).toBe(true);
  });
  it("acha o modelo pela sigla usada na clínica (D166)", () => {
    const ecg = { title: "Eletrocardiograma de repouso", requests: "ECG de repouso de 12 derivações", evaluates: null };
    const usg = { title: "Ultrassonografia de abdome total", requests: "x", evaluates: null };
    expect(matchesSearch({ ...ecg, requests: "12 derivações" }, "ECG")).toBe(true);
    expect(matchesSearch(usg, "usg")).toBe(true);
    expect(matchesSearch(usg, "ecg")).toBe(false);
    expect(matchesSearch(t, "doppler")).toBe(true);
    expect(matchesSearch(t, "mapa")).toBe(false);
    expect(matchesSearch(t, "  ")).toBe(true);
  });
});

describe("validação do pedido antes de emitir", () => {
  it("lista vazia e passou de 15", () => {
    expect(validateBlocks([]).general).toMatch(/ao menos um exame/);
    expect(validateBlocks(Array.from({ length: 16 }, (_, i) => B({ title: `Exame ${i}` }))).general).toMatch(/No máximo 15/);
  });
  it("justificativa em branco ou curta aponta o exame; repetido também", () => {
    const v = validateBlocks([B(), B({ title: "ECG", justification: "  " }), B({ title: "mapa de 24 horas" })]);
    expect(v.general).toBeNull();
    expect(v.byIndex).toEqual({ 1: "Escreva a justificativa clínica deste exame.", 2: "Este exame já está no pedido." });
  });
  it("pedido completo passa", () => {
    expect(validateBlocks([B(), B({ title: "ECG" })])).toEqual({ general: null, byIndex: {} });
  });
});

describe("texto para copiar (CFM/Memed)", () => {
  it("igual ao que o servidor guarda: numerado, com justificativa, CID e orientações", () => {
    const t = examRequestText([{ ...B(), title: "MAPA de 24 horas" }, B({ title: "ECG", requests: "ECG de repouso.", cids: [], orientations: [] })]);
    expect(t).toBe(
      "1. MAPA de 24 horas\nMonitorização Ambulatorial da Pressão Arterial (MAPA) de 24 horas.\n\nJustificativa clínica: Paciente em acompanhamento para controle de peso.\n\nCID-10: Z13.6 — Rastreamento cardiovascular\n\nOrientações para realização:\n• Jejum de 8 horas.\n\n"
      + "2. ECG\nECG de repouso.\n\nJustificativa clínica: Paciente em acompanhamento para controle de peso.",
    );
  });
  it("nome do arquivo sem acento nem dado além do nome e da data", () => {
    expect(examRequestFilename("2026-12-09T15:00:00Z", "João da Conceição")).toBe("pedido-de-exames-joao-da-conceicao-2026-12-09");
    expect(examRequestFilename("2026-12-09", "")).toBe("pedido-de-exames-paciente-2026-12-09");
  });
});

describe("mensagens de erro", () => {
  it("traduz o código do banco", () => {
    expect(examErrorMessage({ message: "REGISTRY_REQUIRED" })).toMatch(/Cadastre seu conselho/);
    expect(examErrorMessage({ code: "23505", message: "duplicate key" })).toMatch(/Já existe um modelo/);
    expect(examErrorMessage({ message: "PLATFORM_READONLY" })).toMatch(/Copie para criar o seu/);
    expect(examErrorMessage({ hint: "CID_FORMAT", message: "INVALID_CIDS" })).toMatch(/E66.3/);
    expect(examErrorMessage(new Error("qualquer coisa"))).toBe("Não foi possível concluir. Tente novamente.");
  });
});
