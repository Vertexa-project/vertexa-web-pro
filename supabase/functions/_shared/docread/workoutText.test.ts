import { describe, expect, it } from "vitest";

import { matchWorkout, buildWorkouts, conferenceStatus, initConference, attachMatches, markChecked, setExerciseLink, LINK_NONE } from "@/lib/domain/docImport";
import { UNCLASSIFIED, type ExerciseLibraryItem } from "@/lib/domain/exerciseLibrary";
import { normalizeSpoken, normalizeTextModel, parseWorkoutText, textReadResult, workoutTextIsComplete, type TextLibraryItem } from "./workoutText";

const L = (id: string, name: string, muscle: string | null, aliases: string[] = [], modality = "forca", hasGif = true): TextLibraryItem => ({ id, name, muscle, aliases, modality, hasGif, rank: 1 });
const LIB = [
  L("lp", "Leg press horizontal", "Quadríceps", ["leg press"]),
  L("ce", "Cadeira extensora", "Quadríceps"),
  L("cf", "Cadeira flexora", "Posterior"),
  L("hk", "Agachamento hack", "Quadríceps"),
  L("mf", "Mesa flexora", "Posterior"),
  L("sb", "Agachamento sem imagem", "Quadríceps", [], "forca", false),
  L("tr", "Stiff com halteres", "Posterior"),
  L("ca", "Caminhada na esteira", null, ["caminhada"], "cardio"),
];
const KEY: Record<string, string> = { "Quadríceps": "quadriceps", Posterior: "hamstrings" };
const WEB: ExerciseLibraryItem[] = LIB.map((l, i) => ({
  ...UNCLASSIFIED, id: l.id, name: l.name, groupKey: "x", groupLabel: "X", groupOrder: 1, sortOrder: i, aliases: l.aliases,
  muscleGroups: l.muscle ? [KEY[l.muscle]] : [], mediaUrl: "u", gifUrl: "g", modality: l.modality as ExerciseLibraryItem["modality"],
}));
const EXAMPLE = "Treino A: quadríceps e posterior, 6 exercícios, leg press, cadeira extensora e flexora, 3x10-12, RIR 2, mais 20 min de caminhada leve";

describe("treino ditado (Quadro #3428, C08)", () => {
  it("lê o exemplo do pedido: nomes ditos, faixa em mínimo e máximo, RIR, cardio e foco", () => {
    const [d] = parseWorkoutText(EXAMPLE);
    expect(d.subtitle).toBe("Quadríceps e posterior");
    expect(d.wanted).toBe(6);
    expect(d.items.map((i) => i.name)).toEqual(["Leg press", "Cadeira extensora", "Cadeira flexora", "Caminhada"]);
    for (const i of d.items.slice(0, 3)) expect([i.sets, i.reps, i.repsMax, i.rir]).toEqual([3, 10, 12, 2]);
    expect(d.items[3]).toMatchObject({ kind: "cardio", minutes: 20, intensity: "Leve" });
  });

  it("entende o ditado por extenso e o PSE", () => {
    expect(normalizeSpoken("três séries de dez a doze")).toBe("3x10-12");
    const [d] = parseWorkoutText("supino reto quatro vezes oito PSE sete descanso 2 minutos");
    expect(d.items[0]).toMatchObject({ name: "Supino reto", sets: 4, reps: 8, pse: 7, rest: 120 });
  });

  it("completa a quantidade pedida só com a biblioteca com animação e deixa a conferir", () => {
    const r = textReadResult(parseWorkoutText(EXAMPLE), LIB, "demo");
    const added = r.fields.filter((f) => f.key.endsWith(".tipo") && f.value === "forca");
    expect(added.map((f) => f.label.split(" · ")[0]).sort()).toEqual(["Agachamento hack", "Mesa flexora", "Stiff com halteres"]);
    expect(added.every((f) => f.uncertain)).toBe(true);
    expect(conferenceStatus("treino", r, initConference(r), "2026-12-22").canConfirm).toBe(false);
  });

  it("exercício fora da biblioteca mostra o parecido e espera a escolha; o nome dito não é trocado", () => {
    const r = textReadResult(parseWorkoutText("Treino A: agachamento hack invertido 3x10"), LIB, "demo");
    const st = attachMatches(initConference(r), matchWorkout(r, WEB));
    expect(st.matches?.["d0.e0"]).toMatchObject({ status: "similar", item: null });
    expect(st.matches?.["d0.e0"].candidates.map((c) => c.id)).toContain("hk");
    expect(conferenceStatus("treino", r, st, "2026-12-22").canConfirm).toBe(false);
    const kept = setExerciseLink(st, "d0.e0", LINK_NONE);
    expect(conferenceStatus("treino", r, kept, "2026-12-22").canConfirm).toBe(true);
    expect(buildWorkouts(r, kept)[0].exercises[0]).toMatchObject({ name: "Agachamento hack invertido" });
    expect(buildWorkouts(r, kept)[0].exercises[0].library_id ?? null).toBeNull();
  });

  it("vira treino editável: série por tipo com a faixa, RIR, PSE e cardio", () => {
    const r = textReadResult(parseWorkoutText("Treino B: leg press 3x10-12 PSE 8, caminhada 20 min PSE 4"), LIB, "demo");
    let st = attachMatches(initConference(r), matchWorkout(r, WEB));
    for (const f of r.fields.filter((x) => x.uncertain)) st = markChecked("treino", r, st, f.key, "2026-12-22");
    const [leg, walk] = buildWorkouts(r, st)[0].exercises;
    expect(leg).toMatchObject({ name: "Leg press horizontal", rir: "PSE 8", set_plan: [{ type: "working", count: 3, reps: "10-12" }] });
    expect(walk).toMatchObject({ kind: "cardio", duration_seconds: 1200, intensity: "PSE 4" });
  });

  it("IA: não aceita nome que não está no texto nem número inventado", () => {
    const item = (said: string | null, library_name: string | null) => ({ kind: "forca", said, library_name, sets: 3, reps: 99, reps_max: null, load_kg: 80, rir: null, rir_max: null, pse: null, rest_seconds: null, minutes: null, intensity: null, note: null });
    const days = normalizeTextModel({ days: [{ title: "Treino A", focus: null, wanted: null, items: [item("cadeira adutora", "Cadeira extensora"), item("hack", "Agachamento hack"), item("supino inventado", "Não existe")] }] }, "3 series de hack", LIB)!;
    expect(days[0].items.map((i) => [i.name, Boolean(i.suggested)])).toEqual([["Cadeira extensora", true], ["Hack", false]]);
    expect(days[0].items[1]).toMatchObject({ sets: 3, reps: null, load: null });
  });
});

it("zona fora da escala não entra e a Conferência diz por quê (Quadro #3428, D304)", () => {
  const f = (t: string) => textReadResult(parseWorkoutText(t), LIB, "demo").fields.find((x) => x.key.endsWith(".intensity"));
  expect(f("Treino A: esteira 20 min zona 9")).toMatchObject({ value: null, uncertain: true });
  expect(f("Treino A: esteira 20 min zona 9")?.reason).toContain("Zona 9 não existe");
  expect(f("Treino A: esteira 20 min zona 3")).toMatchObject({ value: "Zona 3", uncertain: false });
  const ia = normalizeTextModel({ days: [{ title: "Treino A", items: [{ kind: "cardio", said: "esteira", minutes: 20, intensity: "zona 9" }] }] }, "Treino A: esteira 20 min zona 9", LIB)!;
  expect(ia[0].items[0]).toMatchObject({ intensity: null, badZone: "Zona 9" });
});

it("nome dito com a prescrição junto: só o exercício vira nome, mesmo mantido como digitado (D305)", () => {
  const text = "Treino A: Esteira 20 min zona 9";
  const ia = normalizeTextModel({ days: [{ title: "Treino A", items: [{ kind: "cardio", said: "Esteira 20 min zona 9", minutes: 20, intensity: null }] }] }, text, LIB)!;
  expect(ia[0].items[0]).toMatchObject({ name: "Esteira", minutes: 20, intensity: null, badZone: "Zona 9" });
  const ok = normalizeTextModel({ days: [{ title: "Treino A", items: [{ kind: "cardio", said: "Esteira 20 min zona 3", minutes: 20, intensity: null }] }] }, "Esteira 20 min zona 3", LIB)!;
  expect(ok[0].items[0]).toMatchObject({ name: "Esteira", intensity: "Zona 3" });
});

it("texto claro não precisa da IA; dúvida, número sobrando ou nome desconhecido vão para ela (D305)", () => {
  const c = (t: string) => workoutTextIsComplete(parseWorkoutText(t), t, LIB);
  expect(c("Treino A: leg press 3x12 RIR 2, cadeira extensora 3x10 PSE 7, esteira 20 min zona 9")).toBe(true);
  expect(c(EXAMPLE)).toBe(true);
  expect(c("Treino A: leg press 3x12 descanso 2 minutos")).toBe(true);
  expect(c("Treino A: leg press")).toBe(false);
  expect(c("Treino A: agachamento búlgaro 3x12")).toBe(false);
  expect(c("Treino A: leg press 3x12, fazer com cuidado no joelho")).toBe(false);
  expect(c("Treino A: leg press 3x12 cadência 4 0 1")).toBe(false);
  expect(c("Treino A: leg press 3x12, mobilidade de quadril 2x10")).toBe(false);
});

it("zona dita em minúscula pela IA sai com o mesmo nome da escala (D306)", () => {
  const ia = normalizeTextModel({ days: [{ title: "Treino A", items: [{ kind: "cardio", said: "esteira", minutes: 20, intensity: "zona 3" }] }] }, "esteira 20 min zona 3", LIB)!;
  expect(ia[0].items[0].intensity).toBe("Zona 3");
});
