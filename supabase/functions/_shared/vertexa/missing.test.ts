import { describe, expect, it } from "vitest";

import type { RawPatient } from "./context.ts";
import { missingRecords } from "./missing.ts";
import { cleanSource } from "./sources.ts";
import { validateReply } from "./validate.ts";

const NOW = Date.parse("2026-12-23T12:00:00Z");
const ago = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
const p = (id: string, name: string, o: Partial<RawPatient> = {}): RawPatient => ({
  id, name, goal: null, heightCm: null, currentWeight: null, targetWeight: null, status: "ok", rate: null,
  lastWeightAt: null, lastPhotoAt: null, lastWorkoutAt: null, lastActivityAt: null, weights: [], ...o,
});

describe("quem está sem registrar (#2660, D281)", () => {
  const list = [
    p("r", "Renata Teste"),
    p("m", "Mariana Teste", { lastPhotoAt: ago(5), lastActivityAt: ago(0), status: "em_risco", rate: 10 }),
    p("c", "Camila Teste", { lastWeightAt: ago(12) }),
    p("p", "Paulo Teste", { lastActivityAt: ago(1) }),
    p("d", "Em Dia", { lastWeightAt: ago(1), lastPhotoAt: ago(1), lastWorkoutAt: ago(1) }),
  ];
  it("traz todos os pendentes, um por linha, inclusive quem registrou algo hoje", () => {
    const { facts, reply } = missingRecords(list, NOW);
    expect(reply.items.map((i) => i.text)).toEqual([
      "Camila Teste: Sem registro há 12 dias", "Paulo Teste: Sem registro há 1 dia",
      "Mariana Teste: Falta registrar peso, treino", "Renata Teste: Ainda não registrou no app",
    ]);
    expect(reply.text).toMatch(/^4 pacientes estão/);
    expect(reply.draft).toBeNull();
    expect(validateReply(reply, facts).ok).toBe(true);
  });
  it("lista longa diz o total e quantos mostra; sem pendência, diz que está em dia", () => {
    const { facts, reply } = missingRecords(Array.from({ length: 31 }, (_, i) => p(`x${i}`, `P ${i}`)), NOW);
    expect(reply.items).toHaveLength(20);
    expect(reply.text).toContain("31 pacientes");
    expect(reply.text).toContain("Mostro 20");
    expect(validateReply({ ...reply, items: [] }, facts).ok).toBe(true);
    expect(missingRecords([list[4]], NOW).reply.text).toMatch(/^Ninguém/);
  });
  it("fonte interna do pedido nunca chega à tela", () => {
    const facts = [{ key: "peso", label: "Peso atual", value: "70 kg", source: "Cadastro" }];
    expect(cleanSource("Cadastro", facts)).toBe("Cadastro");
    expect(cleanSource("[peso]", facts)).toBe("Cadastro");
    expect(cleanSource("FATOS", facts, "Peso atual")).toBe("Cadastro");
    expect(["FATOS", "PEDIDO DO PROFISSIONAL", "TELA ATUAL: Hoje", "fonte: FATOS"].map((s) => cleanSource(s, facts))).toEqual(["Dados do sistema", "Seu pedido", "Tela aberta", "Dados do sistema"]);
    expect(cleanSource(" ", facts)).toBe("");
  });
});
