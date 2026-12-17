import { describe, expect, it } from "vitest";

import {
  addSetRow, buildEditorIndex, duplicateExercise, emptyWorkout, exerciseFromItem, filterLibrary, groupsText, inputsFromPlan, moveExercise, namedCount, planFromInputs, prepareLibrary,
  setPlanFromLegacy, setPlanText, setPlanToSetsReps, toDraftPayload, toggleLibraryItem, validatePlan, workoutGroups, workoutInputs, workoutSummary, DEFAULTS,
  type EditorPlan, type EditorWorkout,
} from "./workoutEditor";
import { bigLibrary, sampleLibrary } from "./workoutEditor.testdata";

const lib = sampleLibrary();
const prepared = prepareLibrary(lib);
const names = (r: { name: string }[]) => r.map((x) => x.name);
const byName = (n: string) => lib.find((i) => i.name === n)!;
const build = (...items: string[]): EditorWorkout => items.reduce((w, n) => toggleLibraryItem(w, byName(n)).workout, { ...emptyWorkout("A"), name: "Treino A" });

describe("busca da biblioteca", () => {
  it("'quadriceps' (sem acento) acha o grupo Quadríceps; 'leg' acha leg press, leg extension e leg curl", () => {
    expect(names(filterLibrary(prepared, { query: "quadriceps" }))).toEqual(["Agachamento livre com barra", "Leg press 45°", "Cadeira extensora"]);
    expect(names(filterLibrary(prepared, { query: "LEG" }))).toEqual(expect.arrayContaining(["Leg press 45°", "Cadeira extensora", "Mesa flexora"]));
    expect(filterLibrary(prepared, { query: "leg" })[0].name).toBe("Leg press 45°");
  });
  it("acha por nome, equipamento e sinônimo em inglês, sem diferença de acento ou maiúscula", () => {
    expect(names(filterLibrary(prepared, { query: "ELASTICO" }))).toContain("Rosca com elástico");
    expect(names(filterLibrary(prepared, { query: "peck" }))).toEqual(["Crucifixo máquina"]);
    expect(names(filterLibrary(prepared, { query: "triceps corda" }))).toEqual(["Tríceps corda na polia"]);
    expect(filterLibrary(prepared, { query: "zzz" })).toEqual([]);
  });
  it("digitar ignora o filtro de grupo (busca na biblioteca toda) e mantém o de equipamento", () => {
    const groups = new Set(["Peito"]);
    expect(names(filterLibrary(prepared, { query: "leg press", groups }))).toEqual(["Leg press 45°"]);
    expect(filterLibrary(prepared, { query: "leg", groups, equipment: new Set(["Barra"]) })).toEqual([]);
  });
  it("filtros: grupo E equipamento; dentro do mesmo tipo, OU", () => {
    const only = (groups: string[], equipment: string[]) => names(filterLibrary(prepared, { groups: new Set(groups), equipment: new Set(equipment) }));
    expect(only(["Peito"], [])).toHaveLength(3);
    expect(only(["Peito", "Costas"], [])).toHaveLength(5); // OU entre grupos
    expect(only([], ["Máquina", "Halter"])).toEqual(expect.arrayContaining(["Crucifixo máquina", "Supino inclinado com halteres", "Leg press 45°"]));
    expect(only(["Peito"], ["Máquina"])).toEqual(["Crucifixo máquina"]); // E
    expect(only(["Peito", "Costas"], ["Polia", "Halter"])).toEqual(expect.arrayContaining(["Supino inclinado com halteres", "Puxada frontal aberta na polia", "Remada baixa na polia"]));
    expect(only(["Peito", "Costas"], ["Polia", "Halter"])).toHaveLength(3);
  });
  it("sem busca, multiarticular vem antes do isolado dentro do grupo", () => {
    expect(names(filterLibrary(prepared, { groups: new Set(["Quadríceps"]) }))).toEqual(["Agachamento livre com barra", "Leg press 45°", "Cadeira extensora"]);
  });
  it("~150 itens filtram em menos de 50 ms (pior caso: busca com várias palavras)", () => {
    const big = prepareLibrary(bigLibrary(154));
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) filterLibrary(big, { query: "numero 1 halter", equipment: new Set(["Halter"]) });
    const each = (performance.now() - t0) / 20;
    expect(each).toBeLessThan(50);
  });
});

describe("adicionar, remover, duplicar, reordenar", () => {
  it("clicar adiciona no fim com os padrões do exercício; sem padrão, 1 aquecimento 12-15 + 3 válidas 8-12, RIR 1-2, 90 s", () => {
    const w = build("Supino reto com barra");
    expect(w.exercises[0]).toMatchObject({ libraryId: "peito_supino-barra", group: "Peito", equipment: "Barra", rir: "1-2", rest: "90", setPlan: DEFAULTS.sets });
    expect(setPlanText(w.exercises[0].setPlan)).toBe("1 aquecimento · 3 × 8-12");
    const rosca = exerciseFromItem(byName("Rosca direta com barra"));
    expect(rosca).toMatchObject({ rir: "0-1", rest: "60", setPlan: [{ type: "working", count: 3, reps: "10-15" }] });
  });
  it("clicar de novo remove; o mesmo exercício pode estar em treinos diferentes", () => {
    const a = build("Supino reto com barra", "Leg press 45°");
    expect(a.exercises).toHaveLength(2);
    const r = toggleLibraryItem(a, byName("Supino reto com barra"));
    expect(r.added).toBe(false);
    expect(names(r.workout.exercises)).toEqual(["Leg press 45°"]);
    const b = toggleLibraryItem({ ...emptyWorkout("B") }, byName("Supino reto com barra"));
    expect(b.added).toBe(true);
  });
  it("duplicar cria a cópia logo abaixo, com tudo igual (e independente)", () => {
    const w = build("Supino reto com barra", "Leg press 45°");
    const first = { ...w.exercises[0], load: "40", notes: "Controle a descida", rir: "2" };
    const w2 = duplicateExercise({ ...w, exercises: [first, w.exercises[1]] }, first.key, "copia");
    expect(names(w2.exercises)).toEqual(["Supino reto com barra", "Supino reto com barra", "Leg press 45°"]);
    expect(w2.exercises[1]).toMatchObject({ key: "copia", load: "40", notes: "Controle a descida", rir: "2" });
    w2.exercises[1].setPlan[0].count = 9;
    expect(w2.exercises[0].setPlan[0].count).not.toBe(9);
  });
  it("reordenar: a ordem do array é a que vai para order_index", () => {
    const w = build("Supino reto com barra", "Leg press 45°", "Rosca direta com barra");
    expect(names(moveExercise(w, 2, 0).exercises)).toEqual(["Rosca direta com barra", "Supino reto com barra", "Leg press 45°"]);
    expect(names(moveExercise(w, 0, 1).exercises)).toEqual(["Leg press 45°", "Supino reto com barra", "Rosca direta com barra"]);
    expect(moveExercise(w, 0, 9)).toBe(w);
    const saved = workoutInputs([moveExercise(w, 2, 0)])[0].exercises.map((e) => e.name);
    expect(saved).toEqual(["Rosca direta com barra", "Supino reto com barra", "Leg press 45°"]);
  });
  it("série extra: '+ Última' com técnica", () => {
    const e = addSetRow(build("Supino reto com barra").exercises[0], "last");
    expect(e.setPlan.map((s) => s.type)).toEqual(["warmup", "working", "last"]);
    expect(addSetRow(e, "last")).toBe(e);
  });
});

describe("grupos e resumo calculados", () => {
  it("Grupos do treino vêm dos exercícios, em ordem, sem repetir, e viram primary_muscle_group em PT", () => {
    const w = build("Leg press 45°", "Agachamento livre com barra", "Elevação pélvica no banco", "Cadeira extensora");
    expect(workoutGroups(w)).toEqual(["Quadríceps", "Glúteo"]);
    expect(groupsText(w)).toBe("Quadríceps, Glúteo");
    expect(workoutInputs([w])[0].primary_muscle_group).toBe("Quadríceps, Glúteo");
    expect(groupsText(toggleLibraryItem(w, byName("Leg press 45°")).workout)).toBe("Quadríceps, Glúteo"); // ainda há extensora/agachamento
    expect(workoutInputs([{ ...emptyWorkout("A"), name: "X" }])[0].primary_muscle_group).toBeNull();
  });
  it("resumo: N exercícios · M séries válidas (válidas + última; aquecimento fora); mobilidade e cardio nunca somam séries de força", () => {
    let w = build("Supino reto com barra", "Rosca direta com barra"); // 3 + 3
    w = { ...w, exercises: [addSetRow(w.exercises[0], "last"), w.exercises[1]] }; // +1 última
    expect(workoutSummary(w)).toMatchObject({ exercises: 2, validSets: 7, blocks: 0 });
    w = toggleLibraryItem(toggleLibraryItem(w, byName("Gato-camelo")).workout, byName("Bicicleta ergométrica")).workout;
    expect(workoutSummary(w)).toMatchObject({ exercises: 2, validSets: 7, blocks: 2 });
    expect(workoutGroups(w)).toEqual(["Peito", "Bíceps"]);
    const inputs = workoutInputs([w])[0].exercises;
    expect(inputs.filter((e) => e.kind === "mobilidade" || e.kind === "cardio").map((e) => [e.name, e.kind, e.library_id, e.duration_seconds])).toEqual([["Gato-camelo", "mobilidade", "mob_gato", 300], ["Bicicleta ergométrica", "cardio", "cardio_bike", 1200]]);
  });
});

describe("set_plan → sets/reps", () => {
  it("sets = válidas + última; reps = o número da primeira válida", () => {
    expect(setPlanToSetsReps([{ type: "warmup", count: 1, reps: "12-15", technique: null }, { type: "working", count: 3, reps: "8-12", technique: null }])).toEqual({ sets: 3, reps: 8 });
    expect(setPlanToSetsReps([{ type: "working", count: 3, reps: "10", technique: null }, { type: "last", count: 1, reps: "6-8", technique: "dropset" }])).toEqual({ sets: 4, reps: 10 });
    expect(setPlanToSetsReps([{ type: "last", count: 2, reps: "15", technique: null }])).toEqual({ sets: 2, reps: 15 });
    expect(setPlanToSetsReps([{ type: "warmup", count: 2, reps: "12", technique: null }])).toEqual({ sets: null, reps: null });
    expect(setPlanToSetsReps([])).toEqual({ sets: null, reps: null });
  });
  it("o que vai ao banco leva set_plan, rir, library_id, sets e reps juntos", () => {
    let e = build("Supino reto com barra").exercises[0];
    e = { ...addSetRow(e, "last"), load: "42,5" };
    e = { ...e, setPlan: e.setPlan.map((s) => (s.type === "last" ? { ...s, reps: "6-8", technique: "dropset" as const } : s)) };
    const [ex] = workoutInputs([{ ...emptyWorkout("A"), name: "Peito", exercises: [e] }])[0].exercises;
    expect(ex).toMatchObject({
      name: "Supino reto com barra", sets: 4, reps: 8, load_kg: 42.5, rest_seconds: 90, rir: "1-2", library_id: "peito_supino-barra", muscle_groups: ["chest", "triceps"],
      set_plan: [{ type: "warmup", count: 1, reps: "12-15" }, { type: "working", count: 3, reps: "8-12" }, { type: "last", count: 1, reps: "6-8", technique: "dropset" }],
    });
    expect(setPlanText(e.setPlan)).toBe("1 aquecimento · 3 × 8-12 · última 6-8 drop-set");
  });
});

describe("plano antigo e casamento com a biblioteca", () => {
  const idx = buildEditorIndex(lib);
  const byId = new Map(lib.map((i) => [i.id, i]));
  const old = {
    id: "p", title: "Antigo", goal: "g", is_draft: false,
    week_blocks: [{ kind: "cardio", name: "Caminhada", times_per_week: 3, duration_seconds: 1800 }],
    workouts: [{ id: "w1", letter: "A", name: "Pernas", primary_muscle_group: "quadriceps", estimated_minutes: 50, workout_exercises: [
      { id: "e1", name: "leg press", muscle_groups: ["quadriceps"], sets: 4, reps: 12, load_kg: 120, rest_seconds: 75, notes: "Pés altos", order_index: 0, gif_url: null, workout_id: "w1" },
      { id: "e2", name: "Agachamento no TRX misterioso", muscle_groups: ["glutes"], sets: 3, reps: 15, load_kg: null, rest_seconds: null, notes: null, order_index: 1, gif_url: null, workout_id: "w1" },
      { id: "e3", name: "Mobilidade de quadril", muscle_groups: null, sets: 2, reps: null, load_kg: null, rest_seconds: null, notes: null, order_index: 2, gif_url: null, workout_id: "w1", kind: "mobilidade", duration_seconds: 300, mobility_region: "quadril", library_id: "mob_gato" },
    ] }],
  } as never;
  it("casa pelo nome ou sinônimo; o que não casa vira card 'fora da biblioteca' sem perder dados", () => {
    const plan = planFromInputs(inputsFromPlan(old), idx, byId);
    const [lp, free, block] = plan.workouts[0].exercises;
    expect(lp).toMatchObject({ libraryId: "quad_legpress", name: "leg press", group: "Quadríceps", load: "120", rest: "75", notes: "Pés altos", setPlan: [{ type: "working", count: 4, reps: "12" }] });
    expect(free).toMatchObject({ libraryId: null, name: "Agachamento no TRX misterioso", group: "Glúteo", muscleKeys: ["glutes"], setPlan: [{ type: "working", count: 3, reps: "15" }] });
    expect(block.block).toMatchObject({ kind: "mobilidade", duration_seconds: 300, mobility_region: "quadril", library_id: "mob_gato", sets: 2 });
    expect(plan.weekBlocks).toHaveLength(1);
  });
  it("salvar de volta não perde nada: notes, rest_seconds, kind, week_blocks, sets e reps", () => {
    const plan = planFromInputs(inputsFromPlan(old), idx, byId);
    const out = toDraftPayload(plan);
    expect(out.workouts[0].exercises[0]).toMatchObject({ name: "leg press", sets: 4, reps: 12, load_kg: 120, rest_seconds: 75, notes: "Pés altos", library_id: "quad_legpress" });
    expect(out.workouts[0].exercises[1]).toMatchObject({ library_id: null, sets: 3, reps: 15, muscle_groups: ["glutes"] });
    expect(out.workouts[0].exercises[2]).toMatchObject({ kind: "mobilidade", duration_seconds: 300, sets: 2, mobility_region: "quadril" });
    expect(out.weekBlocks).toHaveLength(1);
    expect(out.workouts[0].primary_muscle_group).toBe("Quadríceps, Glúteo");
  });
  it("com set_plan gravado, ele vale; sem, vira só válidas", () => {
    const p = planFromInputs({ title: "t", goal: null, workouts: [{ letter: "A", name: "A", primary_muscle_group: null, estimated_minutes: null, exercises: [
      { name: "Supino reto com barra", muscle_groups: [], sets: 4, reps: 8, load_kg: null, set_plan: [{ type: "warmup", count: 1, reps: "12" }, { type: "working", count: 3, reps: "8", technique: null }], rir: "2" }] }] }, idx, byId);
    expect(p.workouts[0].exercises[0]).toMatchObject({ rir: "2", setPlan: [{ type: "warmup" }, { type: "working", count: 3 }] });
    expect(setPlanFromLegacy(null, null)).toEqual([{ type: "working", count: 1, reps: "", technique: null }]);
  });
});

describe("validar antes de salvar", () => {
  const plan = (ws: EditorWorkout[]): EditorPlan => ({ title: "Plano", goal: "", workouts: ws, weekBlocks: [] });
  it("treino com nome e sem exercício bloqueia o plano e diz qual é; rascunho só exige o título", () => {
    const c = { ...emptyWorkout("C"), name: "Pernas e glúteo" };
    const r = validatePlan(plan([build("Supino reto com barra"), c]), "plan");
    expect(r).toMatchObject({ ok: false, kind: "empty", workoutIndex: 1, message: "Treino C (Pernas e glúteo) está sem exercícios. Adicione ao menos um ou remova o treino." });
    expect(validatePlan(plan([build("Supino reto com barra"), c]), "draft")).toEqual({ ok: true });
    expect(validatePlan({ ...plan([c]), title: " " }, "draft")).toMatchObject({ ok: false, kind: "title" });
    expect(namedCount(c)).toBe(0);
  });
  it("sem nenhum treino com nome, repetição e carga inválidas", () => {
    expect(validatePlan(plan([emptyWorkout("A")]), "plan")).toMatchObject({ kind: "no_workout" });
    const w = build("Supino reto com barra");
    expect(validatePlan(plan([{ ...w, exercises: [{ ...w.exercises[0], setPlan: [{ type: "working", count: 3, reps: "oito", technique: null }] }] }]), "plan")).toMatchObject({ kind: "reps" });
    expect(validatePlan(plan([{ ...w, exercises: [{ ...w.exercises[0], load: "pesado" }] }]), "plan")).toMatchObject({ kind: "load" });
    expect(validatePlan(plan([w]), "plan")).toEqual({ ok: true });
  });
});
