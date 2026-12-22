import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const m = vi.hoisted(() => ({ mutate: vi.fn(), stored: {} as Record<string, unknown[]> }));
vi.mock("@/hooks/usePlanMutations", () => ({ useSaveNutritionPlan: () => ({ mutate: m.mutate, isPending: false }) }));
vi.mock("@/hooks/useDisciplines", () => ({ useDisciplinePermissions: () => ({ perms: { canEditNutrition: true } }) }));
vi.mock("@/lib/observability/sentry", () => ({ captureException: vi.fn() }));
vi.mock("@/lib/api/planItems", () => ({ getStoredItems: async () => m.stored }));
// Tabela de teste (por 100 g); "Bolo" não tem par.
vi.mock("@/lib/api/foodCalc", () => {
  const table: Record<string, [number, number, number, number, number | null]> = { arroz: [128, 2.5, 28, 0.2, 1.6], frango: [160, 32, 0, 2.5, null], banana: [98, 1.3, 26, 0.1, 2] };
  return {
    calcFoods: async (items: { name: string; qty: number | null }[]) => ({
      items: items.map((i) => {
        const v = table[i.name.toLowerCase()];
        if (!v) return { name: i.name, food_name: null, grams_per_unit: null, kcal_100g: null, matched: false };
        return { name: i.name, food_name: i.name, grams_per_unit: null, kcal_100g: v[0], protein_100g: v[1], carb_100g: v[2], fat_100g: v[3], fiber_100g: v[4], matched: true };
      }),
    }),
  };
});

import { NutritionPlanEditor } from "./NutritionPlanEditor";
import type { NutritionPlanFull, PatientDetail } from "@/types/db";

const patient = { id: "p1", professionals: [{ id: "pr1" }] } as unknown as PatientDetail;
const existing = {
  id: "np1", patient_id: "p1", title: "Plano", status: "active",
  meals: [{ id: "m1", time: "12:00", name: "Almoço", items: ["Arroz 100 g"], calories: 999, order_index: 1, options: [] }],
} as unknown as NutritionPlanFull;
const open = () => render(<NutritionPlanEditor patient={patient} existing={existing} open onOpenChange={() => {}} />);
const items = () => screen.getByLabelText("Itens da refeição");
const kcal = () => screen.getByLabelText("Calorias");
const day = () => screen.getByTestId("plan-day-total");
const save = async () => {
  fireEvent.click(screen.getByText("Salvar plano"));
  await waitFor(() => expect(m.mutate).toHaveBeenCalled());
  return m.mutate.mock.calls[0][0];
};

beforeEach(() => {
  m.mutate.mockClear();
  m.stored = { "m1|1": [{ name: "Arroz", quantity: 100, unit: "g", kcal_100g: 128, protein_100g: 2.5, carb_100g: 28, fat_100g: 0.2, fiber_100g: 1.6 }] };
});

describe("editor do plano — recalcula na hora (#3428 C07)", () => {
  it("sem mexer nos itens, mantém a caloria gravada e os itens gravados", async () => {
    open();
    expect(kcal()).toHaveValue("999");
    await waitFor(() => expect(day()).toHaveTextContent("C 28 g"));
    const input = await save();
    expect(input.meals[0].calories).toBe(999);
    expect(input.meals[0].optionItems[0].items[0]).toMatchObject({ name: "Arroz", kcal_100g: 128 });
  });
  it("trocar alimento e porção muda refeição e dia na hora e grava os valores novos", async () => {
    open();
    fireEvent.change(items(), { target: { value: "Banana 200 g" } });
    await waitFor(() => expect(kcal()).toHaveValue("196"));
    expect(day()).toHaveTextContent("Total do dia: 196 kcal");
    expect(day()).toHaveTextContent("P 2,6 g · C 52 g · G 0,2 g · Fibra 4 g");
    fireEvent.change(items(), { target: { value: "Banana 50 g" } });
    await waitFor(() => expect(kcal()).toHaveValue("49"));
    const input = await save();
    expect(input.meals[0].calories).toBe(49);
    expect(input.meals[0].optionItems[0].items).toEqual([expect.objectContaining({ name: "Banana", quantity: 50, unit: "g", kcal_100g: 98, fiber_100g: 2 })]);
  });
  it("item sem par e sem fibra: marcado como sem dado, sem número inventado", async () => {
    open();
    fireEvent.change(items(), { target: { value: "Frango 100 g\nBolo 1 fatia" } });
    await waitFor(() => expect(screen.getByTestId("calc-line")).toHaveTextContent("Sem dado: Bolo"));
    expect(screen.getByTestId("calc-line")).toHaveTextContent("160 kcal (parcial)");
    expect(screen.getByTestId("calc-line")).toHaveTextContent("Fibra sem dado");
    expect(kcal()).toHaveValue("");
    const input = await save();
    expect(input.meals[0].calories).toBeNull();
    expect(input.meals[0].optionItems[0].items[1]).toMatchObject({ name: "Bolo", kcal_100g: null, fiber_100g: null });
  });
  it("caloria digitada depois vale; complemento entra no dia sem horário", async () => {
    open();
    fireEvent.change(items(), { target: { value: "Banana 100 g" } });
    fireEvent.change(kcal(), { target: { value: "450,5" } });
    fireEvent.click(screen.getByText("Complemento diário"));
    fireEvent.change(screen.getAllByLabelText("Itens da refeição")[1], { target: { value: "Banana 100 g" } });
    await waitFor(() => expect(day()).toHaveTextContent("Total do dia: 549 kcal"));
    const input = await save();
    expect(input.meals[0].calories).toBe(451);
    expect(input.meals[1]).toMatchObject({ kind: "complemento", time: null, calories: 98 });
  });
});
