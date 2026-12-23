import { describe, expect, it } from "vitest";
import { citesOtherPatient, factsForOnePatient } from "./context.ts";
import type { Fact } from "./types.ts";

/** D274 (Quadro #2660): rascunho sem paciente citava outros pacientes e a situação de cada um. */
const people = [{ id: "m", name: "Mariana Teste" }, { id: "r", name: "Renata Teste" }, { id: "x", name: null }];
const facts: Fact[] = [
  { key: "hoje", label: "Hoje", value: "23/12", source: "Hoje" },
  { key: "pendencias", label: "Com pendências", value: 4, source: "Pendências" },
  { key: "semreg:r", label: "Renata Teste", value: "Sem registro há 3 dias", source: "Adesão", patientId: "r" },
  { key: "nome", label: "Paciente", value: "Mariana Teste", source: "Cadastro", patientId: "m" },
];

describe("texto para um paciente só", () => {
  it("sem paciente não vai dado de ninguém; com paciente, só o dele", () => {
    expect(factsForOnePatient(facts, null).map((f) => f.key)).toEqual([]);
    expect(factsForOnePatient(facts, "m").map((f) => f.key)).toEqual(["hoje", "nome"]);
  });
  it("percebe o nome de outro paciente, e aceita o do destinatário", () => {
    expect(citesOtherPatient("Renata ainda não registrou", people, null)).toBe(true);
    expect(citesOtherPatient("Oi, Mariana! A Renata também", people, "m")).toBe(true);
    expect(citesOtherPatient("Oi, Mariana! Tudo bem?", people, "m")).toBe(false);
    expect(citesOtherPatient("Olá! Tudo bem?", people, null)).toBe(false);
  });
});
