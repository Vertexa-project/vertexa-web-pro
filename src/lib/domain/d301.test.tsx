// Achados da rodada D301 (Quadro #3428, entrega 4): totais iguais em todas as telas, faixa de repetições e escala fechada.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
import { BlockFields } from "@/components/workout-editor/BlockFields";
import { withPartialKcal } from "@/lib/api/plans";
import { workoutReviewIssues } from "@/lib/pdf/dataRules";
import { splitMeals } from "./mealShare/splitPlan";
import type { Food } from "./mealShare/types";
import { energyLabel, planEnergy } from "./planEnergy";
import { blockSummary, intensityOutOfScale, orderedHr, validIntensity } from "./trainingBlocks";
import { workoutInputs } from "./workoutEditor";
import { setRangeText } from "./workoutDisplay";

const row = (name: string, quantity: number, kcal_100g: number | null, option_index = 1) => ({ option_index, name, quantity, unit: "g", grams_per_unit: null, kcal_100g }) as never;
const meal = { id: "m", nutrition_plan_id: null, time: "12:30", name: "Almoço", items: ["x"], calories: null, order_index: 0 };

describe("D301", () => {
  it("refeição com alimento sem dado entra no total com a soma dos conhecidos, e o total diz que é parcial", () => {
    const m = withPartialKcal({ ...meal, meal_option_items: [row("Batata", 200, 52), row("Frango", 120, 159), row("Inventado", 50, null), row("Outra opção", 100, 900, 2)] });
    expect(m.partial_calories).toBe(295);
    expect(m).not.toHaveProperty("meal_option_items");
    expect(energyLabel(planEnergy([{ name: "Café", items: null, calories: 230 }, m]))).toBe("≈ 525 kcal/dia · 1 refeição com alimento sem dado");
  });
  it("sem nenhum item conhecido continua sem calorias; com calorias gravadas nada muda", () => {
    expect(withPartialKcal({ ...meal, meal_option_items: [row("Inventado", 50, null)] }).partial_calories).toBeUndefined();
    expect(withPartialKcal({ ...meal, calories: 400, meal_option_items: [row("Batata", 200, 52)] }).partial_calories).toBeUndefined();
    expect(energyLabel(planEnergy([{ name: "A", items: null, calories: 100 }, { name: "B", items: null, calories: null }]))).toBe("≈ 100 kcal/dia · 1 de 2 refeições com calorias");
  });
  it("PDF liga o alimento que o editor usou na conta, mesmo com nome curto", () => {
    const food = (id: string, name: string) => ({ id, name, taco_name: null, source: "TACO", base_unit: "g", grams_per_unit: null, household_default: null, name_norm: name.toLowerCase() }) as unknown as Food;
    const foods = [food("i", "Batata inglesa cozida"), food("d", "Batata-doce cozida"), food("b", "Batata, baroa, cozida")];
    const src = (source: string | null) => [{ ...meal, items: ["200 g de batata cozida"], structured: { 1: [{ name: "batata cozida", quantity: 200, unit: "g", grams_per_unit: null, source }] } }];
    expect(splitMeals(src("calculadora: Batata inglesa cozida"), foods).refeicoes[0].opcoes[0].itens[0].alimento_id).toBe("i");
    expect(splitMeals(src(null), foods).refeicoes[0].opcoes[0].itens[0].alimento_id).toBeNull();
  });
  it("PDF do treino leva a faixa inteira de repetições, sem contar aquecimento", () => {
    expect(setRangeText([{ type: "warmup", count: 1, reps: "12-15" }, { type: "working", count: 3, reps: "10-12" }])).toBe("3 × 10-12");
    expect(setRangeText([{ type: "working", count: 3, reps: "8-10" }, { type: "last", count: 1, reps: "6" }])).toBe("3 × 8-10 + 1 × 6");
    expect(setRangeText(null)).toBeNull();
  });
  it("cardio e mobilidade não são cobrados por séries vazias", () => {
    expect(workoutReviewIssues([{ exercises: [{ name: "Leg press", sets: 3, reps: 10, load_kg: 40, rest_seconds: 60 }, { name: "Caminhada", sets: null, reps: null, load_kg: null, rest_seconds: null, block: true }] }])).toEqual([]);
  });
  it("Zona só oferece 1 a 5; valor antigo fora da escala pede escolha", () => {
    const change = vi.fn();
    render(<BlockFields name="Caminhada" value={{ kind: "cardio", intensity: "Zona 9" }} onChange={change} />);
    const zone = screen.getByLabelText("Zona de Caminhada") as HTMLSelectElement;
    expect([...zone.options].map((o) => o.text)).toEqual(["Escolha", "1", "2", "3", "4", "5"]);
    fireEvent.change(zone, { target: { value: "3" } });
    expect(change).toHaveBeenCalledWith({ intensity: "Zona 3" });
    const hr = screen.getByLabelText("FC máxima de Caminhada");
    fireEvent.blur(hr, { target: { value: "900" } });
    expect(change).toHaveBeenLastCalledWith({ hr_max: 230 });
  });
  it("Zona antiga fora da escala não é mostrada nem gravada, e a tela diz o que fazer (D303)", () => {
    expect(["Zona 9", "Zona 0", "Zona", "PSE 14"].map(intensityOutOfScale)).toEqual([true, true, true, true]);
    expect(["Zona 5", "PSE 0", "PSE 10", "Leve", "Fala: frases curtas", null].map(intensityOutOfScale)).toEqual([false, false, false, false, false, false]);
    expect(validIntensity("Leve")).toBe("Leve");
    expect(blockSummary({ kind: "cardio", duration_seconds: 1200, intensity: "Zona 9" })).toBe("20 min");
    const block = { kind: "cardio", intensity: "Zona 9", hr_min: 180, hr_max: 100 };
    const saved = workoutInputs([{ key: "a", letter: "A", name: "A", minutes: "", exercises: [{ key: "e", name: "Caminhada", notes: "", block } as never] }])[0].exercises[0];
    expect(saved).toMatchObject({ intensity: null, hr_min: 100, hr_max: 180 });
    expect(orderedHr({ hr_min: 100, hr_max: null })).toEqual({ hr_min: 100, hr_max: null });
    render(<BlockFields name="Bike" value={block} onChange={() => {}} />);
    expect(screen.getByRole("status")).toHaveTextContent("Zona 9 não existe. Escolha a zona de 1 a 5");
    expect(screen.getByRole("status")).toHaveTextContent("Ao salvar, fica de 100 até 180 bpm");
  });
});
