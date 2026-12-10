import { describe, expect, it } from "vitest";

import {
  birthToISO, brtDayPlus, cleanSlugInput, groupSlotsByDay, isValidEmail, isValidName, isValidSlug, maskBirth, maskPhone, phoneKey, publicBookingErrorText, publicLink, publicPageAdminErrorText,
  dayShort, slotDay, slotTime, slugify, validateRequester, whenLabel,
} from "./publicBooking";

describe("endereço da página", () => {
  it("gera o endereço do nome sem acento, em minúsculas e com hífen", () => {
    expect(slugify("Clínica Ação & Saúde")).toBe("clinica-acao-saude");
    expect(slugify("Dra. Juliana Santiago")).toBe("dra-juliana-santiago");
    expect(slugify("  ")).toBe("");
    expect(slugify("Ab")).toBe("clinica-ab");
  });
  it("valida o formato (igual ao do banco)", () => {
    for (const ok of ["dra-juliana", "abc", "clinica-2", "a1b"]) expect(isValidSlug(ok)).toBe(true);
    for (const bad of ["ab", "Dra-Juliana", "dra juliana", "-dra", "dra-", "dra--juliana", "dra_juliana", "a".repeat(61), ""]) expect(isValidSlug(bad)).toBe(false);
  });
  it("limpa o que a pessoa digita", () => {
    expect(cleanSlugInput("Dra Juliana Santiago")).toBe("dra-juliana-santiago");
    expect(cleanSlugInput("Ação--Saúde")).toBe("acao-saude");
  });
  it("monta o link sem barra dupla", () => {
    expect(publicLink("https://app.vertexa.app.br/", "dra-juliana")).toBe("https://app.vertexa.app.br/agendar/dra-juliana");
  });
});

describe("celular, e-mail, nome e nascimento", () => {
  it("celular: 10 ou 11 dígitos, aceita +55 e máscara, recusa o resto", () => {
    expect(phoneKey("(11) 98888-7777")).toBe("11988887777");
    expect(phoneKey("+55 (11) 98888-7777")).toBe("11988887777");
    expect(phoneKey("1133334444")).toBe("1133334444");
    expect(phoneKey("12345")).toBeNull();
    expect(phoneKey("")).toBeNull();
    expect(phoneKey("44 11 98888-7777")).toBeNull();
  });
  it("máscaras enquanto digita", () => {
    expect(maskPhone("11988887777")).toBe("(11) 98888-7777");
    expect(maskPhone("1133334444")).toBe("(11) 3333-4444");
    expect(maskPhone("119")).toBe("(11) 9");
    expect(maskBirth("17051990")).toBe("17/05/1990");
    expect(maskBirth("1705")).toBe("17/05");
  });
  it("e-mail e nome", () => {
    expect(isValidEmail("maria@exemplo.com")).toBe(true);
    expect(isValidEmail("maria@exemplo")).toBe(false);
    expect(isValidEmail("sem-arroba")).toBe(false);
    expect(isValidName("Maria Silva")).toBe(true);
    expect(isValidName("Maria")).toBe(false);
  });
  it("nascimento: converte, recusa data inexistente, futura ou antes de 1900", () => {
    const today = new Date(2026, 11, 10);
    expect(birthToISO("17/05/1990", today)).toBe("1990-05-17");
    expect(birthToISO("31/02/1990", today)).toBeNull();
    expect(birthToISO("10/12/2026", today)).toBe("2026-12-10");
    expect(birthToISO("11/12/2026", today)).toBeNull();
    expect(birthToISO("01/01/1899", today)).toBeNull();
    expect(birthToISO("1/1/1990", today)).toBeNull();
  });
  it("formulário: junta os erros e só cobra o aceite quando há orientação", () => {
    const ok = { name: "Maria Silva", phone: "(11) 98888-7777", email: "m@x.com", birth: "17/05/1990", accept: false };
    expect(validateRequester(ok, false)).toEqual({});
    expect(validateRequester(ok, true)).toEqual({ accept: "Leia e aceite as orientações para continuar." });
    expect(Object.keys(validateRequester({ name: "", phone: "", email: "", birth: "", accept: false }, false)).sort()).toEqual(["birth", "email", "name", "phone"]);
  });
});

describe("horários", () => {
  const s = (iso: string) => ({ starts_at: iso, ends_at: iso, unit_id: "u1" });
  it("mostra o dia e a hora de Brasília, mesmo vindo em UTC", () => {
    expect(slotDay("2026-12-16T02:30:00Z")).toBe("2026-12-15");   // 23:30 de terça em Brasília
    expect(slotTime("2026-12-16T02:30:00Z")).toBe("23:30");
    expect(whenLabel("2026-12-15T12:00:00Z")).toMatch(/15\/12 às 09:00/);
  });
  it("agrupa por dia em ordem", () => {
    const g = groupSlotsByDay([s("2026-12-16T13:00:00Z"), s("2026-12-15T12:30:00Z"), s("2026-12-15T12:00:00Z")]);
    expect(g.map((d) => d.day)).toEqual(["2026-12-15", "2026-12-16"]);
    expect(g[0].slots.map((x) => slotTime(x.starts_at))).toEqual(["09:00", "09:30"]);
  });
  it("botão do dia curto", () => { expect(dayShort("2026-12-15")).toBe("ter, 15/12"); });
  it("hoje em Brasília mais n dias", () => {
    expect(brtDayPlus(0, new Date("2026-12-10T01:00:00Z"))).toBe("2026-12-09");   // ainda é dia 9 em Brasília
    expect(brtDayPlus(15, new Date("2026-12-10T15:00:00Z"))).toBe("2026-12-25");
  });
});

describe("mensagens de erro em português", () => {
  it("traduz os códigos do servidor", () => {
    expect(publicBookingErrorText({ message: "SLOT_UNAVAILABLE" })).toMatch(/ocupado/);
    expect(publicBookingErrorText({ message: "RATE_LIMITED" })).toMatch(/muitos pedidos/);
    expect(publicBookingErrorText({ message: "TOO_MANY_BOOKINGS" })).toMatch(/em aberto/);
    expect(publicBookingErrorText({ message: "PAGE_OFF" })).toMatch(/não está disponível/);
    expect(publicBookingErrorText(null)).toMatch(/Não foi possível agendar/);
    expect(publicPageAdminErrorText({ message: "SLUG_TAKEN" })).toMatch(/já está em uso/);
    expect(publicPageAdminErrorText({ message: "forbidden" })).toMatch(/administrador ou o gestor/);
  });
});
