import { describe, expect, it } from "vitest";

import { freesSlot, isCanceledSituation, SITUATION_LEGEND, SITUATION_META, SITUATION_ORDER, situationOf, situationOptions } from "./agenda";
import { agendaErrorText, agendaTabsFor } from "./agendaOnline";
import { placeText, preferenceText } from "./agendaE2";

describe("situação da consulta (como na Doctoralia)", () => {
  it("tem as sete situações, cada uma com texto, ação e cor", () => {
    expect(SITUATION_ORDER).toEqual(["agendada", "confirmada", "em_consulta", "realizada", "faltou", "cancelada_profissional", "cancelada_paciente"]);
    expect(SITUATION_LEGEND).toHaveLength(7);
    for (const k of SITUATION_ORDER) { expect(SITUATION_META[k].label.length).toBeGreaterThan(3); expect(SITUATION_META[k].action.length).toBeGreaterThan(3); expect(SITUATION_META[k].color).toMatch(/^hsl/); }
  });
  it("linha antiga sem a coluna cai no mapa do status", () => {
    expect(situationOf({ status: "confirmado" })).toBe("confirmada");
    expect(situationOf({ status: "pendente" })).toBe("agendada");
    expect(situationOf({ status: "desmarcado", canceled_by: "paciente" })).toBe("cancelada_paciente");
    expect(situationOf({ status: "desmarcado", canceled_by: "equipe" })).toBe("cancelada_profissional");
    expect(situationOf({ status: "desmarcado" })).toBe("cancelada_profissional");
    expect(situationOf({ situation: "faltou", status: "confirmado" })).toBe("faltou");
  });
  it("botões: todas menos a atual; Faltou só depois do horário", () => {
    const now = new Date("2026-12-10T12:00:00Z");
    const futuro = situationOptions("agendada", "2026-12-11T12:00:00Z", now);
    expect(futuro).not.toContain("agendada");
    expect(futuro).not.toContain("faltou");
    expect(futuro).toEqual(["confirmada", "em_consulta", "realizada", "cancelada_profissional", "cancelada_paciente"]);
    const passado = situationOptions("confirmada", "2026-12-10T10:00:00Z", now);
    expect(passado).toContain("faltou");
    expect(passado).not.toContain("confirmada");
  });
  it("cancelamento e falta liberam o horário; realizada não", () => {
    expect(isCanceledSituation("cancelada_paciente")).toBe(true);
    expect(isCanceledSituation("faltou")).toBe(false);
    expect(freesSlot("faltou")).toBe(true);
    expect(freesSlot("cancelada_profissional")).toBe(true);
    expect(freesSlot("realizada")).toBe(false);
    expect(freesSlot("agendada")).toBe(false);
  });
});

describe("abas, textos e erros da agenda completa", () => {
  it("cada perfil vê as abas certas", () => {
    const nomes = (a: Parameters<typeof agendaTabsFor>[0]) => agendaTabsFor(a, 0).map((t) => t.label);
    expect(nomes({ can_manage: true, can_config_own: true })).toEqual(["Agenda", "Pedidos de agendamento", "Lista de espera", "Disponibilidade", "Locais", "Mensagens automáticas"]);
    expect(nomes({ can_manage: false, can_config_own: true })).toEqual(["Agenda", "Lista de espera", "Disponibilidade"]);
    expect(nomes({ can_manage: false, can_config_own: false })).toEqual(["Agenda"]);
  });
  it("preferência e local em português claro", () => {
    expect(preferenceText({ preferred_days: [], preferred_period: "qualquer" })).toBe("Qualquer dia");
    expect(preferenceText({ preferred_days: [2, 4], preferred_period: "manha" })).toBe("Ter, Qui · Manhã");
    expect(placeText({ name: "Telemedicina", address: null, is_telemedicine: true })).toBe("Telemedicina (online)");
    expect(placeText({ name: "Consultório", address: "Rua A, 1", is_telemedicine: false })).toBe("Consultório · Rua A, 1");
    expect(placeText(null)).toBe("—");
  });
  it("erros do banco viram frase para a equipe", () => {
    expect(agendaErrorText(new Error("TOO_EARLY"))).toMatch(/depois do horário/);
    expect(agendaErrorText({ message: "x", code: "23505" })).toMatch(/Já existe/);
    expect(agendaErrorText(new Error("WAITLIST_CLOSED"))).toMatch(/já foi marcado/);
    expect(agendaErrorText(new Error("PRIMARY_UNIT_CANNOT_BE_DEACTIVATED"))).toMatch(/principal/);
  });
});
