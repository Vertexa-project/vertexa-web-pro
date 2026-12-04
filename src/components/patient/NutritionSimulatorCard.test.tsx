import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const state = vi.hoisted(() => ({ sim: null as unknown, calls: [] as unknown[] }));
vi.mock("@/hooks/useNutritionSimulation", () => ({
  useNutritionSimulation: (_p: string, _plan: string, sel: unknown, margin: unknown) => { state.calls.push({ sel, margin }); return { data: state.sim, isLoading: false, isError: false, refetch: vi.fn() }; },
  useSaveOptionItems: () => ({ mutate: vi.fn(), isPending: false }),
  useSaveTargets: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { NutritionSimulatorCard } from "./NutritionSimulatorCard";
import type { NutritionSimulation, SimItem, SimMeal } from "@/lib/domain/nutritionSimulator";

const item = (over: Partial<SimItem>): SimItem => ({ id: "i", name: "Pão", quantity: 2, unit: "unidade", optional: false, counted: true, included: true, reason: null, grams: 100, grams_per_unit: 50, kcal_100g: 300, protein_100g: 8, carb_100g: 58, fat_100g: 3, kcal: 300, protein_g: 8, carb_g: 58, fat_g: 3, source: null, ...over });
const meals = (): SimMeal[] => [
  { meal_id: "cafe", name: "Café da manhã", time: "07:00", can_skip: false, selected: 1, range_kcal: { min: 120, max: 412.5 }, options: [
    { index: 1, text_items: [], declared_kcal: 450, counted_items: 1, missing_items: 1, kcal: 300, protein_g: 8, carb_g: 58, fat_g: 3,
      items: [item({ id: "i1" }), item({ id: "i2", name: "Café", quantity: null, counted: false, included: false, reason: "sem_quantidade", kcal: null }), item({ id: "i3", name: "Mel", optional: true, included: false, kcal: 30 })] },
    { index: 2, text_items: ["Iogurte com aveia"], declared_kcal: 300, counted_items: 0, missing_items: 0, kcal: null, protein_g: null, carb_g: null, fat_g: null, items: [] },
  ] },
  { meal_id: "fruta", name: "Fruta", time: null, can_skip: true, selected: 1, range_kcal: null, options: [{ index: 1, text_items: ["1 banana"], declared_kcal: 90, counted_items: 1, missing_items: 0, kcal: 90, protein_g: 1, carb_g: 23, fat_g: 0.3, items: [item({ id: "b", name: "Banana", kcal: 90 })] }] },
];
const sim = (): NutritionSimulation => ({
  has_plan: true, plan_id: "p", title: "Plano", notice: "Valores estimados: somam só a opção escolhida em cada refeição.", target: { kcal: 1000, protein_g: 60, carb_g: null, fat_g: null }, margin: { kcal: 100, source: "padrao" }, meals: meals(),
  total: { counted_items: 2, missing_items: 1, kcal: 390, protein_g: 9, carb_g: 81, fat_g: 3.3, kcal_with_margin: 490, complete: false, incomplete_meals: ["Café da manhã"] },
  vs_target: { status: "abaixo", kcal_diff_min: -610, kcal_diff_max: -510, protein_g_diff: -51, carb_g_diff: null, fat_g_diff: null },
});

describe("NutritionSimulatorCard (ficha › Dieta)", () => {
  it("mostra o total como estimado, com margem separada, meta e o que ficou fora", () => {
    state.sim = sim(); state.calls = [];
    render(<NutritionSimulatorCard patientId="pt" planId="p" canEdit />);
    expect(screen.getByTestId("sim-total-kcal")).toHaveTextContent("≈ 390 kcal");
    expect(screen.getByTestId("sim-estimated")).toHaveTextContent("Valores estimados");
    expect(screen.getByTestId("sim-margin")).toHaveTextContent("margem de preparo de 100 kcal");
    expect(screen.getByTestId("sim-margin")).toHaveTextContent("até ≈ 490 kcal");
    expect(screen.getByTestId("sim-target-message")).toHaveTextContent("abaixo da meta de 1.000 kcal");
    expect(screen.getByTestId("sim-missing")).toHaveTextContent("1 alimento ficou fora do total");
    expect(screen.getByTestId("sim-Proteína")).toHaveTextContent("faltam ≈ 51 g");
  });
  it("alimento sem quantidade aparece como fora do total e nunca como 0 kcal", () => {
    state.sim = sim();
    render(<NutritionSimulatorCard patientId="pt" planId="p" canEdit />);
    const row = screen.getByTestId("sim-item-Café");
    expect(row).toHaveTextContent("sem quantidade, fora do total");
    expect(row).not.toHaveTextContent("0 kcal");
  });
  it("opção sem valores mostra 'Sem informação nutricional' e o kcal do plano fica à parte", () => {
    state.sim = sim();
    render(<NutritionSimulatorCard patientId="pt" planId="p" canEdit />);
    expect(screen.getByTestId("sim-meal-cafe")).toHaveTextContent("Opção 2 · Sem informação nutricional");
    expect(screen.getByTestId("sim-items-cafe")).toHaveTextContent("Informado no plano: 450 kcal (não entra na conta)");
    expect(screen.getByTestId("sim-range")).toHaveTextContent("entre ≈ 120 e ≈ 413 kcal");
  });
  it("escolher a opção 2 manda UMA opção por refeição ao servidor; fruta tem 'Não vou incluir'; refeição principal não", () => {
    state.sim = sim(); state.calls = [];
    render(<NutritionSimulatorCard patientId="pt" planId="p" canEdit />);
    const cafe = screen.getByTestId("sim-meal-cafe");
    expect(cafe).not.toHaveTextContent("Não vou incluir");
    fireEvent.click(cafe.querySelectorAll('input[type="radio"]')[1]);
    fireEvent.click(screen.getByLabelText("Não vou incluir"));
    const last = state.calls[state.calls.length - 1] as { sel: { options: Record<string, number> } };
    expect(last.sel.options).toEqual({ cafe: 2, fruta: 0 });
  });
  it("item opcional começa desmarcado e marcar manda o id", () => {
    state.sim = sim(); state.calls = [];
    render(<NutritionSimulatorCard patientId="pt" planId="p" canEdit />);
    const box = screen.getByLabelText("Incluir Mel") as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect((state.calls[state.calls.length - 1] as { sel: { optional: string[] } }).sel.optional).toEqual(["i3"]);
  });
  it("margem da simulação digitada vai ao servidor; texto inválido não vai", () => {
    state.sim = sim(); state.calls = [];
    render(<NutritionSimulatorCard patientId="pt" planId="p" canEdit />);
    const input = screen.getByLabelText(/Margem de preparo desta simulação/);
    fireEvent.change(input, { target: { value: "150" } });
    expect((state.calls[state.calls.length - 1] as { margin: number | null }).margin).toBe(150);
    fireEvent.change(input, { target: { value: "abc" } });
    expect((state.calls[state.calls.length - 1] as { margin: number | null }).margin).toBeNull();
  });
  it("sem permissão de nutrição: sem botões de editar valores nem meta", () => {
    state.sim = sim();
    render(<NutritionSimulatorCard patientId="pt" planId="p" canEdit={false} />);
    expect(screen.queryByText(/Valores da opção/)).toBeNull();
    expect(screen.queryByText("Meta e margem do plano")).toBeNull();
  });
  it("usa texto para leigo: sem emoji e sem termo técnico", () => {
    state.sim = sim();
    const { container } = render(<NutritionSimulatorCard patientId="pt" planId="p" canEdit />);
    const t = container.textContent ?? "";
    expect(t).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(t).not.toMatch(/RPC|SQL|payload|null|undefined/);
  });
});
