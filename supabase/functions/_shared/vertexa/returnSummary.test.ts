import { describe, expect, it } from "vitest";
import { findPatientByName, patientsNamed } from "./context.ts";
import { buildDemoReply } from "./demo.ts";
import { asksAboutReturn, continuesDraft, continuesReturn, detectIntent, systemList } from "./intent.ts";
import { toDraftReply } from "./openai.ts";
import type { Fact } from "./types.ts";

/** Quadro #2660, D290: "Preparar retorno" seguido só do nome virava lembrete ao paciente. */
describe("resumo do retorno", () => {
  it("nome depois do pedido continua o pedido; outro pedido, pergunta ou sem espera, não", () => {
    for (const m of ["Mariana Teste", "mariana", "para a Mariana Teste"]) expect(continuesReturn(m, "resumo_retorno")).toBe(true);
    for (const m of ["Escreve uma mensagem para a Mariana", "Quem está sem registrar?", "Minha agenda de hoje", "Mariana?"]) expect(continuesReturn(m, "resumo_retorno")).toBe(false);
    expect(continuesReturn("Mariana Teste", undefined)).toBe(false);
  });
  it("nome depois de um rascunho sem destinatário continua o rascunho, não o retorno (D291)", () => {
    expect(continuesDraft("Mariana Teste", "rascunho_mensagem")).toBe(true);
    expect(continuesDraft("Mariana Teste", "resumo_retorno")).toBe(false);
    expect(continuesReturn("Mariana Teste", "rascunho_mensagem")).toBe(false);
    for (const m of ["Quem está sem registrar?", "Mariana?", "Minha agenda de hoje"]) expect(continuesDraft(m, "rascunho_mensagem")).toBe(false);
  });
  it("rascunho: o modelo dá só o texto; destinatário e motivo são do sistema (D291)", () => {
    const fields = [{ label: "Motivo", value: "Falta peso", source: "Foco do dia" }];
    expect(toDraftReply({ title: "Oi", body: "Oi, Mariana!" }, "Mariana Teste", fields)).toMatchObject({ text: "Rascunho de mensagem para Mariana Teste. Nada foi enviado.", items: [], draft: { kind: "mensagem", body: "Oi, Mariana!", fields } });
    expect(toDraftReply({ title: "Oi", body: " " }, null, [])).toBeNull();
    expect(toDraftReply(null, null, [])).toBeNull();
  });
  it("listas do dia e a agenda de qualquer dia saem do sistema; remarcação não (D291, D293)", () => {
    for (const m of ["Quem precisa de mim hoje?", "Quem eu devo ligar hoje?", "Como está minha agenda de hoje?", "Minha agenda de amanhã", "Tenho consulta marcada às 15h?", "Agenda da semana", "Quem vem na sexta?", "Tenho consulta amanhã?"]) expect(systemList(m, detectIntent(m))).toBe(true);
    for (const m of ["Quem eu devo ligar amanhã?", "Como eu remarco um compromisso?", "Quem está sem registrar?", "Escreve uma mensagem"]) expect(systemList(m, detectIntent(m))).toBe(false);
  });
  it("pergunta sobre o retorno não vira resumo pronto", () => {
    expect(asksAboutReturn("Quando é o retorno da Mariana?")).toBe(true);
    for (const m of ["Prepara o retorno", "Resumo de retorno da Mariana Teste", "Pode preparar o retorno?"]) expect(asksAboutReturn(m)).toBe(false);
  });
  it("sobrenome desempata quem tem o mesmo primeiro nome; empate não escolhe ninguém", () => {
    const ps = [{ id: "a", name: "Mariana Silva" }, { id: "b", name: "Mariana Souza Lima" }, { id: "c", name: "Ana (Paula) Reis" }, { id: "d", name: null }];
    expect(findPatientByName("retorno da Mariana Silva", ps)).toBe("a");
    expect(findPatientByName("mariana lima", ps)).toBe("b");
    expect(findPatientByName("Mariana", ps)).toBeNull();
    expect(patientsNamed("Mariana", ps)).toEqual(["a", "b"]);
    expect(findPatientByName("ana", ps)).toBe("c");
    expect(patientsNamed("Joana", ps)).toEqual([]);
  });
  it("linhas só nos campos, com a data da medida", () => {
    const pf: Fact[] = [
      { key: "nome", label: "Paciente", value: "Mariana Teste", source: "Cadastro", patientId: "m" },
      { key: "peso", label: "Peso atual", value: "68 kg", source: "Última medida válida · 08/12", patientId: "m" },
      { key: "objetivo", label: "Objetivo", value: "Emagrecer", source: "Cadastro", patientId: "m" },
    ];
    const r = buildDemoReply({ intent: "resumo_retorno", screen: { screen: "hoje", label: "Hoje", patientId: null, tab: null }, facts: pf, patientFacts: pf, patientDenied: false, clinical: true });
    expect(r.items).toEqual([]);
    expect(r.draft?.body).toBe("Resumo para o retorno de Mariana Teste");
    expect(r.draft?.fields.map((f) => f.value)).toEqual(["68 kg (08/12)", "Emagrecer"]);
  });
});
