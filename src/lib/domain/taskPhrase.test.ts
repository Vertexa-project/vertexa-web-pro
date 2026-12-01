import { describe, expect, it } from "vitest";

import { addDaysIso, extractPatientQuery, parseTaskPhrase } from "./taskPhrase";

// 2026-12-01 é uma terça-feira.
const TODAY = "2026-12-01";
const p = (s: string, today = TODAY) => parseTaskPhrase(s, today);

describe("parseTaskPhrase — os três exemplos do escopo", () => {
  it("ligar para Mariana amanhã", () => {
    expect(p("ligar para Mariana amanhã")).toEqual({ title: "Ligar para Mariana", patientQuery: "Mariana", dueOn: "2026-12-02", dueLabel: "amanhã" });
  });
  it("cobrar exame da Ana sexta", () => {
    expect(p("cobrar exame da Ana sexta")).toEqual({ title: "Cobrar exame da Ana", patientQuery: "Ana", dueOn: "2026-12-04", dueLabel: "sexta-feira" });
  });
  it("retorno do Bruno em 15 dias", () => {
    expect(p("retorno do Bruno em 15 dias")).toEqual({ title: "Retorno do Bruno", patientQuery: "Bruno", dueOn: "2026-12-16", dueLabel: "em 15 dias" });
  });
});

describe("parseTaskPhrase — prazos", () => {
  it.each([
    ["ligar para Ana hoje", "2026-12-01"],
    ["ligar para Ana depois de amanhã", "2026-12-03"],
    ["ligar para Ana na semana que vem", "2026-12-08"],
    ["ligar para Ana em 2 semanas", "2026-12-15"],
    ["ligar para Ana em 1 mês", "2027-01-01"],
    ["ligar para Ana em três dias", "2026-12-04"],
    ["ligar para Ana no fim do mês", "2026-12-31"],
    ["ligar para Ana dia 10", "2026-12-10"],
    ["ligar para Ana dia 1", "2026-12-01"],
    ["ligar para Ana dia 30 de novo", "2026-12-30"],
    ["ligar para Ana 20/12", "2026-12-20"],
    ["ligar para Ana 15/03/2027", "2027-03-15"],
    ["ligar para Ana 01/01/27", "2027-01-01"],
    ["ligar para Ana na segunda", "2026-12-07"],
    ["ligar para Ana terça-feira", "2026-12-08"], // hoje é terça: a próxima, não hoje
    ["ligar para Ana sábado", "2026-12-05"],
    ["ligar para Ana na próxima quinta", "2026-12-03"],
  ])("%s → %s", (frase, due) => {
    expect(p(frase).dueOn).toBe(due);
  });

  it("dia que já passou no mês vai para o mês seguinte; data sem ano já passada vai para o ano seguinte", () => {
    expect(p("ligar para Ana dia 5", "2026-12-10").dueOn).toBe("2027-01-05");
    expect(p("ligar para Ana dia 5").dueOn).toBe("2026-12-05");
    expect(p("ligar para Ana 05/11").dueOn).toBe("2027-11-05");
  });
  it("data impossível não vira prazo", () => {
    expect(p("ligar para Ana 31/02").dueOn).toBeNull();
    expect(p("ligar para Ana dia 31", "2026-12-01").dueOn).toBe("2026-12-31");
    expect(p("ligar para Ana dia 31", "2026-02-10").dueOn).toBe("2026-03-31");
  });
  it("sem prazo na frase: dueOn null e título intacto", () => {
    expect(p("ligar para Mariana")).toEqual({ title: "Ligar para Mariana", patientQuery: "Mariana", dueOn: null, dueLabel: null });
  });
  it("o prazo sai do título, e preposição solta no fim também", () => {
    expect(p("ligar para Mariana até amanhã").title).toBe("Ligar para Mariana");
    expect(p("amanhã ligar para Mariana").title).toBe("Ligar para Mariana");
    expect(p("ligar amanhã para Mariana").title).toBe("Ligar para Mariana");
  });
  it("acentos e maiúsculas não atrapalham: AMANHA, Terca", () => {
    expect(p("LIGAR PARA ANA AMANHA").dueOn).toBe("2026-12-02");
    expect(p("ligar para Ana Terca").dueOn).toBe("2026-12-08");
  });
  it("virada de mês e de ano, sem depender de fuso", () => {
    expect(p("ligar para Ana amanhã", "2026-12-31").dueOn).toBe("2027-01-01");
    expect(p("ligar para Ana em 1 mês", "2026-01-31").dueOn).toBe("2026-02-28");
    expect(addDaysIso("2028-02-28", 1)).toBe("2028-02-29");
  });
});

describe("parseTaskPhrase — paciente", () => {
  it("nome composto e minúsculo", () => {
    expect(p("ligar para Ana Paula amanhã").patientQuery).toBe("Ana Paula");
    expect(p("ligar para mariana amanhã").patientQuery).toBe("mariana");
    expect(p("marcar retorno para a Ana Paula na segunda").patientQuery).toBe("Ana Paula");
    expect(p("falar com Maria da Silva sexta").patientQuery).toBe("Maria da Silva");
  });
  it("prefere o nome próprio a palavras comuns: 'exame de sangue da Ana'", () => {
    expect(extractPatientQuery("cobrar exame de sangue da Ana")).toBe("Ana");
  });
  it("palavra genérica logo depois da preposição não é nome", () => {
    expect(extractPatientQuery("lembrar da consulta")).toBeNull();
    expect(extractPatientQuery("pedir retorno do exame")).toBeNull();
  });
  it("sem preposição não inventa paciente", () => {
    expect(p("comprar toner").patientQuery).toBeNull();
    expect(p("comprar toner amanhã")).toEqual({ title: "Comprar toner", patientQuery: null, dueOn: "2026-12-02", dueLabel: "amanhã" });
  });
  it("para quando a frase continua: 'ligar para Ana que precisa remarcar'", () => {
    expect(p("ligar para Ana que precisa remarcar sexta").patientQuery).toBe("Ana");
  });
});

describe("parseTaskPhrase — bordas", () => {
  it("vazio e só espaços", () => {
    expect(p("")).toEqual({ title: "", patientQuery: null, dueOn: null, dueLabel: null });
    expect(p("   ").title).toBe("");
  });
  it("só o prazo: título vazio (a tela não deixa salvar)", () => {
    expect(p("amanhã").title).toBe("");
  });
  it("título limitado a 140 caracteres", () => {
    expect(p(`ligar para Ana ${"x".repeat(300)}`).title.length).toBe(140);
  });
});
