import { describe, expect, it } from "vitest";
import { agendaPeriod } from "./agendaPeriod.ts";
import { AGENDA_MAX, appointmentFacts, type RawAppointment } from "./context.ts";
import { buildDemoReply } from "./demo.ts";
import { detectIntent } from "./intent.ts";
import { plainText, toAiReply } from "./openai.ts";

// Quarta-feira, 23/12/2026, 22h30 em Brasília (já é dia 24 em UTC).
const NOW = Date.parse("2026-12-24T01:30:00Z");
const at = (m: string, now = NOW) => agendaPeriod(m, now);
const start = (m: string, now = NOW) => at(m, now)?.from.slice(0, 13);

describe("de que dia é a agenda pedida (Quadro #2660, D293)", () => {
  it("sem dia citado, com hora ou com hoje, vale o dia de Brasília", () => {
    for (const m of ["Minha agenda", "Como está minha agenda de hoje?", "Tenho consulta marcada às 15h?", "Agenda de hoje de manhã"]) {
      expect(at(m)).toEqual({ from: "2026-12-23T03:00:00.000Z", to: "2026-12-24T03:00:00.000Z", label: "hoje", range: false });
    }
  });
  it("dias relativos", () => {
    expect(at("Minha agenda de amanhã")).toEqual({ from: "2026-12-24T03:00:00.000Z", to: "2026-12-25T03:00:00.000Z", label: "amanhã (24/12)", range: false });
    expect(at("agenda de amanhã de manhã")?.label).toBe("amanhã (24/12)");
    expect(at("agenda de depois de amanhã")?.label).toBe("depois de amanhã (25/12)");
    expect(at("agenda de ontem")?.label).toBe("ontem (22/12)");
    expect(at("agenda de anteontem")?.label).toBe("anteontem (21/12)");
  });
  it("dia da semana: o próximo, ou o da semana citada", () => {
    expect(at("agenda de sexta")?.label).toBe("na sexta-feira (25/12)");
    expect(at("agenda de segunda")?.label).toBe("na segunda-feira (28/12)");
    expect(at("agenda de quarta")?.label).toBe("hoje");
    expect(at("agenda da próxima quarta")?.label).toBe("na quarta-feira (30/12)");
    expect(at("agenda de sexta da semana que vem")?.label).toBe("na sexta-feira (01/01)");
    expect(at("agenda da sexta passada")?.label).toBe("na sexta-feira (18/12)");
    expect(at("agenda da quarta passada")?.label).toBe("na quarta-feira (16/12)");
  });
  it("semanas, de domingo a sábado como na Agenda", () => {
    expect(at("Agenda da semana")).toMatchObject({ label: "de 20/12 a 26/12", range: true });
    expect(at("agenda da próxima semana")?.label).toBe("de 27/12 a 02/01");
    expect(at("agenda da semana passada")?.label).toBe("de 13/12 a 19/12");
    expect(at("agenda do fim de semana")?.label).toBe("de 26/12 a 27/12");
    expect(at("agenda do fim de semana", Date.parse("2026-12-27T15:00:00Z"))?.label).toBe("de 26/12 a 27/12");
    expect(at("próximos compromissos")?.label).toBe("de 23/12 a 29/12");
    expect(at("agenda da semana", Date.parse("2026-12-27T15:00:00Z"))?.label).toBe("de 27/12 a 02/01");
  });
  it("datas, com virada de mês e de ano; data que não existe não vira outro dia", () => {
    expect(start("agenda do dia 30")).toBe("2026-12-30T03");
    expect(start("agenda do dia 5")).toBe("2027-01-05T03");
    expect(start("agenda de 30/12")).toBe("2026-12-30T03");
    expect(start("agenda de 05/01")).toBe("2027-01-05T03");
    expect(start("agenda de 5 de janeiro")).toBe("2027-01-05T03");
    expect(start("agenda de 02/03/2027")).toBe("2027-03-02T03");
    expect(at("agenda de 31/02")).toBeNull();
    expect(at("agenda de 40/12")).toBeNull();
  });
});

describe("resposta da agenda", () => {
  const appt = (id: string, startsAt: string): RawAppointment => ({ id, title: "Retorno", startsAt, patientId: "p", patientName: "Paulo Teste", type: null });
  const reply = (list: RawAppointment[], m: string) => {
    const p = at(m)!;
    return buildDemoReply({ intent: "agenda_hoje", screen: { screen: "hoje", patientId: null, tab: null, label: "Hoje" }, facts: appointmentFacts(list, p.label, p.range), patientFacts: null, patientDenied: false, clinical: true, when: p.label });
  };
  it("mostra o compromisso de amanhã e nunca o chama de hoje", () => {
    const r = reply([appt("a", "2026-12-24T18:00:00Z")], "Minha agenda de amanhã");
    expect(r.text).toBe("Você tem 1 compromisso amanhã (24/12).");
    expect(r.items.map((i) => i.text)).toEqual(["15:00 · Retorno · Paulo Teste"]);
    expect(reply([], "Minha agenda de amanhã").text).toBe("Nenhum compromisso amanhã (24/12).");
    expect(reply([], "Minha agenda").text).toBe("Nenhum compromisso na agenda de hoje.");
  });
  it("na semana cada linha leva a data; lista longa diz quantos mostrou", () => {
    expect(reply([appt("a", "2026-12-24T18:00:00Z")], "Agenda da semana").items[0].text).toBe("24/12 15:00 · Retorno · Paulo Teste");
    const many = Array.from({ length: AGENDA_MAX + 5 }, (_, i) => appt(String(i), "2026-12-24T18:00:00Z"));
    const r = reply(many, "Agenda da semana");
    expect(r.items).toHaveLength(AGENDA_MAX);
    expect(r.text).toContain("Você tem 45 compromissos");
    expect(r.text).toContain("Listei os 40 primeiros");
  });
  it("reconhece a pergunta sem a palavra agenda, sem tomar o lugar de retorno e mensagem", () => {
    for (const m of ["Tenho consulta amanhã?", "Quem vem na sexta?", "Que horário eu tenho amanhã?"]) expect(detectIntent(m)).toBe("agenda_hoje");
    expect(detectIntent("Prepara o retorno da consulta de amanhã")).toBe("resumo_retorno");
    expect(detectIntent("Escreve um lembrete da consulta de amanhã")).toBe("rascunho_mensagem");
    expect(detectIntent("Quem eu devo ligar hoje?")).toBe("quem_hoje");
  });
  it("o que tenho no dia é agenda; o que há para fazer não (D296)", () => {
    for (const m of ["O que tenho na sexta?", "O que eu tenho amanhã?", "Tenho algo na segunda?", "Como está minha semana?"]) expect(detectIntent(m)).toBe("agenda_hoje");
    for (const m of ["O que tenho para fazer hoje?", "O que tenho pendente hoje?", "O que a Mariana tem hoje?"]) expect(detectIntent(m)).not.toBe("agenda_hoje");
    expect(reply([], "O que tenho na sexta?").text).toBe("Nenhum compromisso na sexta-feira (25/12).");
  });
  it("quem faltou aparece marcado", () => {
    expect(reply([{ ...appt("a", "2026-12-21T13:00:00Z"), missed: true }], "Agenda da semana").items[0].text).toBe("21/12 10:00 · Retorno (faltou) · Paulo Teste");
  });
  it("nome interno do pedido não aparece", () => {
    expect(plainText("Não há dados nos fatos fornecidos.")).toBe("Não há dados nos dados do sistema.");
    expect(toAiReply({ text: "Segundo os FATOS, nada.", items: [], draft: null })?.text).toBe("Segundo os dados do sistema, nada.");
  });
});
