import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase", () => ({ supabase: { rpc } }));
import { discardWorkoutPlanDraft, getWorkoutPlanDraft, saveWorkoutPlanDraft } from "./workoutPlanDraft";

beforeEach(() => rpc.mockReset());

describe("rascunho do plano publicado (#2693): RPCs certas, nunca o salvar de verdade", () => {
  it("salvar guarda pela workout_plan_draft_save com o payload", async () => {
    rpc.mockResolvedValue({ data: "2026-12-09T17:05:00Z", error: null });
    const payload = { title: "T", goal: null, workouts: [], weekBlocks: [] };
    expect(await saveWorkoutPlanDraft("p1", payload)).toBe("2026-12-09T17:05:00Z");
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("workout_plan_draft_save", { p_patient_id: "p1", p_payload: payload });
    expect(rpc.mock.calls.some((c) => /^save_workout_plan/.test(String(c[0])))).toBe(false);
  });
  it("ler e descartar usam get e discard; erro do banco sobe", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null });
    expect(await getWorkoutPlanDraft("p1")).toBeNull();
    expect(rpc).toHaveBeenLastCalledWith("workout_plan_draft_get", { p_patient_id: "p1" });
    rpc.mockResolvedValueOnce({ data: null, error: null });
    await discardWorkoutPlanDraft("p1");
    expect(rpc).toHaveBeenLastCalledWith("workout_plan_draft_discard", { p_patient_id: "p1" });
    rpc.mockResolvedValueOnce({ data: null, error: { message: "NO_PUBLISHED_PLAN" } });
    await expect(saveWorkoutPlanDraft("p1", { title: "T", goal: null, workouts: [] })).rejects.toMatchObject({ message: "NO_PUBLISHED_PLAN" });
  });
});
