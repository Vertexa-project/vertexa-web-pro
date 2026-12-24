import { describe, expect, it } from "vitest";

import { agendaErrorText, agendaTabsFor } from "./agendaOnline";
import {
  MSG_KINDS, MSG_VARIABLES, historyStatusText, kindLabel, previewMessage, quickResultText, unknownVariables, validateMessageItems,
  type MsgItem,
} from "./agendaMessages";

const item = (o: Partial<MsgItem> = {}): MsgItem => ({ kind: "lembrete", enabled: false, lead_hours: 24, subject: "Lembrete de consulta", body: "Olá, {paciente}!", send_app: true, send_email: true, custom: false,
  default_subject: "Lembrete de consulta", default_body: "Olá, {paciente}!", lead_editable: true, ...o });

describe("Mensagens automáticas · regras do navegador", () => {
  it("os sete tipos e as variáveis do pedido, na ordem da tela", () => {
    expect(MSG_KINDS.map((k) => k.kind)).toEqual(["confirmacao", "pedido_confirmacao", "lembrete", "remarcacao", "cancelamento", "cobranca", "avaliacao"]);
    expect(MSG_VARIABLES).toEqual(expect.arrayContaining(["paciente", "data", "hora", "local", "profissional", "link_teleconsulta"]));
  });
  it("só lembrete, pedido de confirmação e cobrança têm antecedência", () => {
    expect(MSG_KINDS.filter((k) => k.hasLead).map((k) => k.kind)).toEqual(["pedido_confirmacao", "lembrete", "cobranca"]);
  });
  it("acha variáveis que não existem", () => {
    expect(unknownVariables("Oi {paciente}, {apelido} em {data} {  hora }")).toEqual(["apelido", "  hora "]);
    expect(unknownVariables("sem variável")).toEqual([]);
  });
  it("a prévia troca as variáveis por exemplos e some com o link vazio", () => {
    const p = previewMessage("Olá, {paciente}! {data} às {hora} com {profissional}. {link_teleconsulta}");
    expect(p).not.toMatch(/[{}]/);
    expect(p).toContain("Olá, Mariana!");
  });
  it("valida antes de salvar: variável desconhecida, antecedência 1 a 168 h e tamanho", () => {
    expect(validateMessageItems([item()])).toEqual({});
    expect(validateMessageItems([item({ body: "Oi {apelido}" })])).toEqual({ lembrete: expect.stringContaining("{apelido}") });
    expect(validateMessageItems([item({ lead_hours: 0 })])).toEqual({ lembrete: expect.stringContaining("1 a 168") });
    expect(validateMessageItems([item({ lead_hours: 169 })])).toEqual({ lembrete: expect.stringContaining("1 a 168") });
    expect(validateMessageItems([item({ body: "a".repeat(1001) })])).toEqual({ lembrete: expect.stringContaining("1000") });
    expect(validateMessageItems([item({ kind: "cancelamento", lead_editable: false, lead_hours: null })])).toEqual({});
  });
  it("rótulos do histórico: tipo, simulado/enviado/agendado", () => {
    expect(kindLabel("rapida")).toBe("Mensagem rápida");
    expect(kindLabel("pedido_confirmacao")).toBe("Pedido de confirmação");
    expect(historyStatusText({ status: "simulated", channel: "email" })).toBe("E-mail simulado");
    expect(historyStatusText({ status: "sent", channel: "app" })).toBe("Aviso no app enviado");
    expect(historyStatusText({ status: "pending", channel: "email" })).toBe("E-mail na fila");
    expect(historyStatusText({ status: "scheduled", channel: null })).toBe("Agendada");
    expect(historyStatusText({ status: "not_sent", channel: null })).toBe("Não enviada");
  });
  it("resultado da mensagem rápida diz o que foi e o que ficou de fora", () => {
    expect(quickResultText({ app: { status: "sent" }, email: { status: "simulated" } })).toBe("Aviso enviado no app. E-mail registrado como simulado (envio de e-mail desligado).");
    expect(quickResultText({ app: { status: "blocked", reason: "no_app" }, email: { status: "sent" } })).toContain("Sem app");
    expect(quickResultText({ email: { status: "blocked", reason: "opt_out" } })).toContain("não aceita e-mail");
    expect(quickResultText({ email: { status: "blocked", reason: "no_email" } })).toContain("sem e-mail");
  });
  it("erros do servidor em português", () => {
    expect(agendaErrorText({ message: "INVALID_VARIABLE" })).toMatch(/variável/i);
    expect(agendaErrorText({ message: "INVALID_LEAD" })).toMatch(/1 a 168/);
    expect(agendaErrorText({ message: "NO_RECIPIENT" })).toMatch(/destinat/i);
    expect(agendaErrorText({ message: "TEMPLATE_NOT_FOUND" })).toMatch(/modelo/i);
  });
  it("aba Mensagens automáticas: só para quem opera a agenda", () => {
    expect(agendaTabsFor({ can_manage: true, can_config_own: true }, 0).map((t) => t.label)).toContain("Mensagens automáticas");
    expect(agendaTabsFor({ can_manage: false, can_config_own: true }, 0).map((t) => t.label)).not.toContain("Mensagens automáticas");
  });
});
