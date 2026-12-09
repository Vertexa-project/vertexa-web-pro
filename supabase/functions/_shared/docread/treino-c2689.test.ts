// Quadro #2689 — leitura do treino em PDF por células (posição x/y dos itens de texto do pdf.js, via unpdf 1.9.1).
// Fixtures: fixtures/treino-c2689-*.json = itens de texto dos PDFs gerados por fixtures/pdf/mk_treino*.py (o 'Treino Hipertrofia 5 dias.pdf'
// original da cliente ainda NÃO chegou; esta é uma ficha parecida com o que o PDF de correções descreve).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { buildWorkouts, initConference } from "../../../../src/lib/domain/docImport";
import { readDemo } from "./demo";
import { assembleRows, detectTableHeader, layoutLines, layoutPagesForModel, layoutPagesForRules, layoutPlainPages, type LayoutPage } from "./pdfLayout";
import { parseRange, parseRestRange } from "./workoutRow";
import { checkPatientName, validateValue } from "./validate";
import type { DocReadResult } from "./types";

const lay = (n: string): LayoutPage[] => JSON.parse(readFileSync(`${__dirname}/fixtures/${n}.json`, "utf8"));
const read = (n: string, patientName: string | null = "Maria Souza"): DocReadResult => {
  const l = lay(n);
  return readDemo({ kind: "treino", pages: layoutPagesForRules(l), plainPages: layoutPlainPages(l), isImage: false, patientName, today: "2026-12-09" });
};
const exercises = (r: DocReadResult, gid: string) => [...new Set(r.fields.filter((f) => f.group === gid).map((f) => f.key.split(".").slice(0, 2).join(".")))];
const v = (r: DocReadResult, ek: string, suffix: string) => r.fields.find((f) => f.key === `${ek}.${suffix}`)?.value ?? null;
const label = (r: DocReadResult, ek: string) => r.fields.find((f) => f.key.startsWith(`${ek}.`))!.label.split(" · ")[0];

describe("faixas (itens 1 e 2): '–' e '-' com mínimo e máximo", () => {
  it("repetições e RIR", () => {
    expect(parseRange("6–8")).toEqual({ lo: 6, hi: 8 });
    expect(parseRange("6-8")).toEqual({ lo: 6, hi: 8 });
    expect(parseRange("6 a 8")).toEqual({ lo: 6, hi: 8 });
    expect(parseRange("10")).toEqual({ lo: 10, hi: null });
    expect(parseRange("0–1")).toEqual({ lo: 0, hi: 1 });
    expect(parseRange("falha")).toBeNull();
  });
  it("descanso: '2–3 min' = 120 a 180 s", () => {
    expect(parseRestRange("2–3 min")).toEqual({ lo: 120, hi: 180, unitGuessed: false });
    expect(parseRestRange("60-90 s")).toEqual({ lo: 60, hi: 90, unitGuessed: false });
    expect(parseRestRange("90 s")).toEqual({ lo: 90, hi: null, unitGuessed: false });
    expect(parseRestRange("2 min")).toEqual({ lo: 120, hi: null, unitGuessed: false });
    expect(parseRestRange("1'30")).toEqual({ lo: 90, hi: null, unitGuessed: false });
    expect(parseRestRange("2–3")).toMatchObject({ lo: 120, hi: 180, unitGuessed: true });
    expect(parseRestRange("depois")).toBeNull();
  });
  it("as regras aceitam os campos novos", () => {
    expect(validateValue("treino", "d0.e0.repsmax", "8", false)).toBeNull();
    expect(validateValue("treino", "d0.e0.restmax", "180", false)).toBeNull();
    expect(validateValue("treino", "d0.e0.rir", "1", false)).toBeNull();
    expect(validateValue("treino", "d0.e0.rirmax", "2", false)).toBeNull();
    expect(validateValue("treino", "d0.e0.rir", "15", false)).toMatch(/Fora da faixa/);
  });
});

describe("item 7: nome em branco não gera aviso de outro paciente", () => {
  it("só traço/underline é vazio; nome de verdade diferente continua avisando", () => {
    for (const t of ["Nome: ______________________________ Início: ___/___/___", "Nome: ---------- Data: __/__/__", "Paciente: . . . . ."]) {
      expect(checkPatientName([t], "Maria Souza")).toBeNull();
    }
    expect(checkPatientName(["Nome: Joana Lima Início: 01/12/2026"], "Maria Souza")).toMatch(/Joana Lima/);
    expect(checkPatientName(["Nome: Maria Souza Início: 01/12/2026"], "Maria Souza")).toBeNull();
  });
});

describe("Treino Hipertrofia 5 dias (fixture parecida; 5 dias, 32 exercícios)", () => {
  const r = read("treino-c2689-hipertrofia-5-dias");
  const days = r.groups;
  it("itens 5, 6 e 7: 5 dias, sem 'Na semana', sem 'Superiores', sem aviso de nome, subtítulo vira o nome do dia", () => {
    expect(r.notice).toBeNull();
    expect(r.warnings).toEqual([]);
    expect(days.map((g) => [g.id, g.title, g.subtitle])).toEqual([
      ["d0", "Dia 1 · Segunda", "Empurrar: peito, ombro e tríceps"],
      ["d1", "Dia 2 · Terça", "Puxar: costas e bíceps"],
      ["d2", "Dia 3 · Quarta", "Pernas: quadríceps e glúteos"],
      ["d3", "Dia 4 · Sexta", "Puxar B: costas e posteriores"],
      ["d4", "Dia 5 · Sábado", "Superiores: peito, ombro e braços"],
    ]);
    expect(days.some((g) => /semana|^superiores$/i.test(g.title))).toBe(false);
  });
  it("32 exercícios (7 + 6 + 6 + 7 + 6), nenhum item falso (cabeçalho, subtítulo, rodapé)", () => {
    expect(days.map((g) => exercises(r, g.id).length)).toEqual([7, 6, 6, 7, 6]);
    const all = days.flatMap((g) => exercises(r, g.id));
    expect(all).toHaveLength(32);
    expect(r.fields.some((f) => /\.tipo$|\.name$|Linha a conferir/.test(f.key + f.label))).toBe(false);
    const names = all.map((ek) => label(r, ek));
    expect(names.some((n) => /^(exerc[ií]cio|nota|s[eé]ries|dia \d|descanso|treino)/i.test(n))).toBe(false);
    expect(names.some((n) => /\d$/.test(n) && !/°/.test(n))).toBe(false);
  });
  it("item 1: 'Supino reto com barra 4 6–8' = nome só, séries 4, reps 6 a 8 (nunca séries 8)", () => {
    const ek = "d0.e0";
    expect(label(r, ek)).toBe("Supino reto com barra");
    expect(["sets", "reps", "repsmax", "rir", "rirmax", "rest", "restmax"].map((s) => v(r, ek, s))).toEqual(["4", "6", "8", "1", "2", "120", "180"]);
  });
  it("itens 2 e 3: RIR em campo próprio, também em faixa; reps não recebem o RIR", () => {
    expect(["sets", "reps", "repsmax", "rir", "rirmax", "rest", "restmax"].map((s) => v(r, "d0.e3", s))).toEqual(["3", "12", "15", "0", "1", "60", "90"]);
    expect(["sets", "reps", "repsmax", "rir", "rirmax", "rest", "restmax"].map((s) => v(r, "d0.e5", s))).toEqual(["3", "10", "12", "1", "2", "60", "90"]); // com hífen
    expect(["reps", "repsmax", "rir", "rirmax", "rest", "restmax"].map((s) => v(r, "d0.e6", s))).toEqual(["12", null, "0", null, "90", null]); // sem faixa
    expect(r.fields.every((f) => !f.uncertain)).toBe(true);
  });
  it("item 4: Nota técnica vira nota do exercício, inclusive a que quebra em duas linhas", () => {
    expect(v(r, "d0.e0", "note")).toBe("Escápulas fixas no banco; desça a barra até a linha do mamilo.");
    expect(v(r, "d2.e0", "note")).toBe("Joelhos acompanham a direção dos pés; profundidade até paralelo.");
    expect(v(r, "d0.e1", "note")).toBe("Banco a 30°; não bata os halteres no topo.");
  });
  it("todo exercício tem séries, reps, RIR, descanso e nota técnica", () => {
    for (const g of days) for (const ek of exercises(r, g.id)) {
      for (const s of ["sets", "reps", "rir", "rest", "note"]) expect(v(r, ek, s), `${ek}.${s} ${label(r, ek)}`).not.toBeNull();
    }
  });
  it("tabela por dia (para a devolução)", () => {
    const rows = days.map((g) => `${g.title} | ${g.subtitle} | ${exercises(r, g.id).length}`);
    expect(rows).toHaveLength(5);
  });
  it("mapeia para o plano (set_plan, RIR, descanso e instrução; sem coluna nova)", () => {
    const ws = buildWorkouts(r, initConference(r));
    expect(ws).toHaveLength(5);
    expect(ws.reduce((n, w) => n + w.exercises.length, 0)).toBe(32);
    expect(ws.map((w) => [w.letter, w.name])).toEqual([["A", "Empurrar: peito, ombro e tríceps"], ["B", "Puxar: costas e bíceps"], ["C", "Pernas: quadríceps e glúteos"], ["D", "Puxar B: costas e posteriores"], ["E", "Superiores: peito, ombro e braços"]]);
    expect(ws[0].exercises[0]).toMatchObject({
      name: "Supino reto com barra", sets: 4, reps: 6, rir: "1-2", rest_seconds: 120,
      set_plan: [{ type: "working", count: 4, reps: "6-8" }],
    });
    expect(ws[0].exercises[0].notes).toBe("Escápulas fixas no banco; desça a barra até a linha do mamilo. Descanso: 2-3 min.");
    expect(ws[0].exercises[6]).toMatchObject({ name: "Tríceps francês unilateral", sets: 2, reps: 12, rir: "0", rest_seconds: 90, set_plan: [{ type: "working", count: 2, reps: "12" }] });
    expect(ws[0].exercises[6].notes).toBe("Amplitude completa.");
  });
});

describe("outro formato de tabela (não depende do arquivo da cliente)", () => {
  const r = read("treino-c2689-outro-formato-ab");
  it("colunas diferentes, cabeçalho que quebra em 2 linhas, células ao topo, 'SEGUNDA-FEIRA'", () => {
    expect(r.groups.map((g) => [g.title, g.subtitle])).toEqual([["Treino A · Segunda", "Peito e tríceps"], ["Treino B · Quarta", "Costas e bíceps"]]);
    expect(exercises(r, "d0")).toHaveLength(3);
    expect(exercises(r, "d1")).toHaveLength(2);
    const ek = "d0.e0";
    expect(label(r, ek)).toBe("Supino reto com barra na máquina smith");
    expect(["sets", "reps", "repsmax", "load", "rest"].map((s) => v(r, ek, s))).toEqual(["4", "8", "10", "40", "90"]);
    expect(v(r, ek, "note")).toBe("Controle a descida em 3 segundos e mantenha as escápulas fixas durante toda a série.");
    expect(v(r, "d0.e2", "note")).toBeNull(); // célula só com "—" é vazia
    expect(v(r, "d1.e1", "rest")).toBe("120");
    expect(r.fields.some((f) => /\.rir/.test(f.key))).toBe(false); // sem coluna RIR, nada inventado
    expect(r.warnings).toHaveLength(1); // outro nome de verdade no documento: o aviso continua valendo
  });
});

describe("leitura por posição — peças", () => {
  const l = lay("treino-c2689-hipertrofia-5-dias");
  it("o cabeçalho é reconhecido pelas colunas e não vira linha", () => {
    const lines = layoutLines(l[1]);
    const head = lines.map((x) => detectTableHeader(x)).find(Boolean)!;
    expect(head.cols.map((c) => c.key)).toEqual(["ex", "sets", "reps", "rir", "rest", "note"]);
    const asm = assembleRows(lines.slice(3, 6), head);
    expect(asm.rows.length).toBeGreaterThan(0);
  });
  it("para a IA o texto sai com as células separadas por ' | '", () => {
    const m = layoutPagesForModel(l)[1].split("\n");
    expect(m).toContain("Exercício | Séries | Reps | RIR | Descanso | Nota técnica");
    expect(m.some((x) => x.startsWith("Supino reto com barra | 4 | 6–8 | 1–2 | 2–3 min | Escápulas fixas no banco; desça a barra até a"))).toBe(true);
  });
});
