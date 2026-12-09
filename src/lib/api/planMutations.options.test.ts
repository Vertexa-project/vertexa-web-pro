import { describe, expect, it, vi } from "vitest";
const rpc = vi.hoisted(() => vi.fn(async () => ({ error: null })));
vi.mock("@/lib/supabase", () => ({ supabase: { rpc } }));
import { saveNutritionPlan } from "./planMutations";

describe("saveNutritionPlan envia as opções de troca", () => {
  it("inclui options em cada refeição (vazio quando não há)", async () => {
    await saveNutritionPlan({ patientId: "p", professionalId: null, title: "T", meals: [
      { time: "09:00", name: "Café", items: ["a"], calories: 300, options: [{ items: ["b"], calories: 310 }] },
      { time: "12:00", name: "Almoço", items: ["c"], calories: 500 },
    ] });
    const meals = (rpc.mock.calls[0] as unknown as [string, { p_meals: { options: unknown[] }[] }])[1].p_meals;
    expect(meals[0].options).toEqual([{ items: ["b"], calories: 310 }]);
    expect(meals[1].options).toEqual([]);
  });
});

describe("saveWorkoutPlan: aquecimento, cardio e mobilidade (Quadro #2660)", () => {
  const ex = { name: "Supino reto", muscle_groups: ["chest"], sets: 4, reps: 10, load_kg: 20 };
  const day = (exercises: unknown[]) => ({ letter: "A", name: "Peito", primary_muscle_group: null, estimated_minutes: null, exercises: exercises as never });
  it("plano só de musculação grava pela v2, sem campo novo (compatível com banco sem a migração)", async () => {
    rpc.mockClear();
    const { saveWorkoutPlan } = await import("./planMutations");
    await saveWorkoutPlan({ patientId: "p", professionalId: null, title: "T", goal: null, workouts: [day([ex])] });
    const [name, args] = rpc.mock.calls[0] as unknown as [string, { p_workouts: { exercises: object[] }[]; p_week_blocks?: unknown }];
    expect(name).toBe("save_workout_plan_v2");
    expect(args.p_week_blocks).toBeUndefined();
    expect(Object.keys(args.p_workouts[0].exercises[0])).not.toContain("kind");
  });
  it("com cardio/mobilidade no dia e bloco da semana grava pela v3 com todos os campos", async () => {
    rpc.mockClear();
    const { saveWorkoutPlan } = await import("./planMutations");
    await saveWorkoutPlan({
      patientId: "p", professionalId: null, title: "T", goal: null,
      workouts: [day([ex, { name: "Esteira", muscle_groups: [], sets: null, reps: null, load_kg: null, kind: "cardio", duration_seconds: 1200, intensity: "Zona 2", library_id: "cardio_caminhada-esteira" }])],
      weekBlocks: [{ name: "Mobilidade de tornozelo", muscle_groups: [], sets: 2, reps: null, load_kg: null, kind: "mobilidade", duration_seconds: 30, mobility_region: "tornozelo", times_per_week: 7 }],
    });
    const [name, args] = rpc.mock.calls[0] as unknown as [string, { p_workouts: { exercises: Record<string, unknown>[] }[]; p_week_blocks: Record<string, unknown>[] }];
    expect(name).toBe("save_workout_plan_v3");
    expect(args.p_workouts[0].exercises[0]).toMatchObject({ kind: "forca", duration_seconds: null });
    expect(args.p_workouts[0].exercises[1]).toMatchObject({ kind: "cardio", duration_seconds: 1200, intensity: "Zona 2", library_id: "cardio_caminhada-esteira", distance_m: null });
    expect(args.p_week_blocks).toEqual([expect.objectContaining({ kind: "mobilidade", name: "Mobilidade de tornozelo", times_per_week: 7, sets: 2, duration_seconds: 30, mobility_region: "tornozelo" })]);
  });
});
