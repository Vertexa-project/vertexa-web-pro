import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { Keyword } from "./workoutSuggest";
import { alternativesFor, detectGroups, keywordsFromRows, perGroupLimit, suggestExercises, withoutInWorkout } from "./workoutSuggest";
import { suggestLibrary } from "./workoutEditor.testdata";
import type { MuscleGroupPt } from "./workoutEditor";

/** As palavras vêm da migração (a mesma lista que o banco semeia): o teste lê o SQL, não uma cópia. */
function seedFromMigration(): Keyword[] {
  const sql = readFileSync("supabase/migrations/20261209236000_c2695_sugestao.sql", "utf8");
  const block = sql.slice(sql.indexOf("insert into public.muscle_keywords"), sql.indexOf("on conflict (keyword)"));
  const rows = [...block.matchAll(/\('([a-z ]+)', array\[([^\]]+)\]::text\[\]\)/g)].map((m) => ({ keyword: m[1], groups: [...m[2].matchAll(/'([^']+)'/g)].map((g) => g[1]) }));
  return keywordsFromRows(rows);
}
const KW = seedFromMigration();
const lib = suggestLibrary();
const names = (l: { item: { name: string } }[]) => l.map((s) => s.item.name);

describe("detectar grupos pelo nome do treino", () => {
  it("a lista vem do seed da migração, com os termos do cartão", () => {
    expect(KW.length).toBeGreaterThanOrEqual(35);
    for (const k of ["peito", "supino", "costas", "dorsal", "remada", "puxada", "ombro", "deltoide", "biceps", "triceps", "perna", "pernas", "inferiores", "quadriceps", "coxa", "posterior", "posterior de coxa", "gluteo", "gluteos", "panturrilha", "braco", "bracos", "superiores", "core", "abdomen", "abdominal", "mobilidade"]) {
      expect(KW.some((x) => x.keyword === k), k).toBe(true);
    }
  });
  it("reconhece sem acento, com acento e com maiúscula, na ordem do nome", () => {
    expect(detectGroups("Costas e bíceps", KW)).toEqual(["Costas", "Bíceps"]);
    expect(detectGroups("COSTAS E BICEPS", KW)).toEqual(["Costas", "Bíceps"]);
    expect(detectGroups("Bíceps e Costas", KW)).toEqual(["Bíceps", "Costas"]);
    expect(detectGroups("Peito, ombro e tríceps", KW)).toEqual(["Peito", "Ombro", "Tríceps"]);
    expect(detectGroups("Glúteos + panturrilha", KW)).toEqual(["Glúteo", "Panturrilha"]);
  });
  it("palavras que valem vários grupos: pernas, inferiores, braço, superiores", () => {
    expect(detectGroups("Pernas", KW)).toEqual(["Quadríceps", "Posterior", "Glúteo"]);
    expect(detectGroups("Inferiores", KW)).toEqual(["Quadríceps", "Posterior", "Glúteo"]);
    expect(detectGroups("Braços", KW)).toEqual(["Bíceps", "Tríceps"]);
    expect(detectGroups("Superiores", KW)).toEqual(["Peito", "Costas", "Ombro"]);
    expect(detectGroups("Pernas e glúteo", KW)).toEqual(["Quadríceps", "Posterior", "Glúteo"]); // sem repetir
  });
  it("frase de duas palavras vale como um termo e não deixa a 2ª palavra valer de novo ('coxa' é Quadríceps)", () => {
    expect(detectGroups("Posterior de coxa", KW)).toEqual(["Posterior"]);
    expect(detectGroups("Quadríceps e posterior de coxa", KW)).toEqual(["Quadríceps", "Posterior"]);
    expect(detectGroups("Coxa", KW)).toEqual(["Quadríceps"]);
  });
  it("nome sem grupo reconhecido não detecta nada (a caixa não aparece); vazio também", () => {
    expect(detectGroups("Treino do domingo", KW)).toEqual([]);
    expect(detectGroups("", KW)).toEqual([]);
    expect(detectGroups("Full body", KW)).toEqual([]);
  });
});

describe("sugestão", () => {
  it("'Costas e bíceps': costas primeiro e, dentro de cada grupo, multiarticular antes do isolado", () => {
    const s = suggestExercises(["Costas", "Bíceps"], lib);
    expect(s.map((x) => x.group)).toEqual(["Costas", "Costas", "Costas", "Costas", "Bíceps", "Bíceps", "Bíceps", "Bíceps"]);
    expect(names(s).slice(0, 4)).toEqual(["Puxada frontal aberta na polia", "Puxada com triângulo na polia", "Remada baixa na polia", "Remada curvada com barra"]);
    expect(s.slice(0, 4).every((x) => x.item.isCompound)).toBe(true);
    expect(names(s).slice(4)).toEqual(["Rosca direta com barra", "Rosca martelo com halteres", "Rosca inclinada com halteres", "Rosca na máquina"]);
  });
  it("o pulldown (isolado) que o profissional mais usa entra na escolha, mas aparece depois dos multiarticulares", () => {
    const s = suggestExercises(["Costas"], lib, new Map([["c6", 9]])); // o profissional usa muito o pulldown
    expect(s.map((x) => x.item.id)).toEqual(["c1", "c2", "c3", "c4", "c5", "c6"]);
    expect(s[s.length - 1].item.isCompound).toBe(false);
    expect(s.find((x) => x.item.id === "c6")?.fromHistory).toBe(true);
  });
  it("limites: 1 grupo até 6; 2 grupos até 4 de cada; 3 ou mais até 3 de cada; nunca mais de 8", () => {
    expect([1, 2, 3, 4].map(perGroupLimit)).toEqual([6, 4, 3, 3]);
    const by = (g: MuscleGroupPt[]) => suggestExercises(g, lib);
    expect(by(["Costas"])).toHaveLength(6);
    expect(by(["Bíceps"])).toHaveLength(6);
    const two = by(["Costas", "Bíceps"]);
    expect(two.filter((x) => x.group === "Costas")).toHaveLength(4);
    expect(two.filter((x) => x.group === "Bíceps")).toHaveLength(4);
    const three = by(["Quadríceps", "Posterior", "Glúteo"]);
    expect(three.map((x) => x.group).filter((g) => g === "Quadríceps")).toHaveLength(3);
    expect(three.map((x) => x.group).filter((g) => g === "Posterior")).toHaveLength(3);
    expect(three.map((x) => x.group).filter((g) => g === "Glúteo")).toHaveLength(2); // só há 3; 3+3+3 = 9 → corta para 8
    expect(three).toHaveLength(8);
    const four = by(["Peito", "Costas", "Ombro", "Tríceps"]);
    expect(four.length).toBeLessThanOrEqual(8);
    expect(new Set(four.map((x) => x.group)).size).toBe(4); // ninguém some
  });
  it("histórico do profissional vem antes do padrão Vertexa; sem histórico, vale suggest_rank", () => {
    const base = suggestExercises(["Bíceps"], lib).map((x) => x.item.id);
    expect(base).toEqual(["b1", "b2", "b3", "b4", "b5", "b6"]);
    const h = suggestExercises(["Bíceps"], lib, new Map([["b6", 7], ["b5", 3]]));
    expect(h.map((x) => x.item.id).slice(0, 2)).toEqual(["b6", "b5"]);
    expect(h.filter((x) => x.fromHistory).map((x) => x.item.id)).toEqual(["b6", "b5"]);
  });
  it("o que já está no treino não aparece na sugestão", () => {
    const base = suggestExercises(["Costas", "Bíceps"], lib);
    const left = withoutInWorkout(base, new Set(["c1", "b2"]));
    expect(left).toHaveLength(base.length - 2);
    expect(left.map((x) => x.item.id)).not.toContain("c1");
    expect(left.map((x) => x.item.id)).not.toContain("b2");
    expect(withoutInWorkout(base, new Set(base.map((x) => x.item.id)))).toEqual([]);
  });
  it("exercício de clínica e sem ordem do padrão não entram", () => {
    const extra = { ...lib[0], id: "x", clinicId: "c", suggestRank: 1 };
    const noRank = { ...lib[1], id: "y", suggestRank: null };
    expect(suggestExercises(["Bíceps"], [...lib, extra, noRank]).map((x) => x.item.id)).not.toEqual(expect.arrayContaining(["x"]));
    expect(suggestExercises(["Bíceps"], [...lib, extra, noRank]).map((x) => x.item.id)).not.toContain("y");
  });
});

describe("Trocar", () => {
  const item = (id: string) => lib.find((i) => i.id === id)!;
  it("só mostra o mesmo padrão de movimento, fora do treino e fora da sugestão, preferindo outro equipamento", () => {
    const alts = alternativesFor(item("c1"), lib, { inWorkout: new Set(["c3"]), shown: new Set(["c1", "c2"]) });
    expect(alts.map((a) => a.id)).toEqual(["c7", "c6"]); // puxar_vertical: barra fixa (outro equipamento) e pulldown (mesma polia, fica depois); c2 está na sugestão
    expect(alts.every((a) => a.swapPattern === "puxar_vertical")).toBe(true);
    const out = alternativesFor(item("c1"), lib, { inWorkout: new Set(["c7"]), shown: new Set(["c1", "c2"]) });
    expect(out.map((a) => a.id)).toEqual(["c6"]);
  });
  it("não sugere o que já está no treino, nem o próprio exercício, nem de outro padrão", () => {
    const alts = alternativesFor(item("q1"), lib, { inWorkout: new Set(["q2"]), shown: new Set() });
    expect(alts.map((a) => a.id)).toEqual(["q3"]); // agachar: leg press está no treino; extensora é outro padrão
    expect(alternativesFor({ ...item("q1"), swapPattern: null }, lib, { inWorkout: new Set(), shown: new Set() })).toEqual([]);
  });
  it("com histórico, o mais usado vem antes entre os de mesmo equipamento", () => {
    const alts = alternativesFor(item("p3"), lib, { inWorkout: new Set(), shown: new Set(), history: new Map([["p4", 4]]) });
    expect(alts.map((a) => a.id)).toEqual(["p4"]);
  });
});
