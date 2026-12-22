import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const m = vi.hoisted(() => ({ mutate: vi.fn() }));
vi.mock("@/lib/api/foodCalc", () => ({ calcFoods: async (items: unknown[]) => ({ items: items.map(() => undefined) }) }));
vi.mock("@/lib/api/planItems", () => ({ getStoredItems: async () => ({}) }));
vi.mock("@/hooks/usePlanMutations", () => ({ useSaveNutritionPlan: () => ({ mutate: m.mutate, isPending: false }) }));
vi.mock("@/hooks/useDisciplines", () => ({ useDisciplinePermissions: () => ({ perms: { canEditNutrition: true } }) }));
vi.mock("@/lib/observability/sentry", () => ({ captureException: vi.fn() }));

import { NutritionPlanEditor } from "./NutritionPlanEditor";
import type { NutritionPlanFull, PatientDetail } from "@/types/db";

const patient = { id: "p1", professionals: [{ id: "pr1" }] } as unknown as PatientDetail;
const opt = (t: string) => ({ items: [t], calories: 100 });
const plan = (stamp = "2026-12-19T15:00:00.123456+00:00", title = "Plano importado") =>
  ({
    id: "np1", patient_id: "p1", title, status: "active", created_at: stamp,
    meals: [{ id: "m1", time: "07:00", name: "Café", items: ["Banana"], calories: 300, order_index: 1, options: [opt("Pão"), opt("Tapioca")] }],
  }) as unknown as NutritionPlanFull;

const editor = (existing: NutritionPlanFull) => <NutritionPlanEditor patient={patient} existing={existing} open onOpenChange={() => {}} />;
const addLunch = (kcal: string) => {
  fireEvent.click(screen.getByText("Adicionar refeição"));
  fireEvent.change(screen.getAllByLabelText("Nome da refeição")[1], { target: { value: "Almoço" } });
  fireEvent.change(screen.getAllByLabelText("Calorias")[1], { target: { value: kcal } });
};
const saved = async () => {
  fireEvent.click(screen.getByText("Salvar plano"));
  await waitFor(() => expect(m.mutate).toHaveBeenCalled());
  return m.mutate.mock.calls[0][0];
};

beforeEach(() => m.mutate.mockClear());

describe("plano alimentar sempre editável (Quadro #3428)", () => {
  it("kcal com casas decimais vai arredondada (o banco só aceita inteiro e recusava o plano todo)", async () => {
    render(editor(plan()));
    addLunch("512.6");
    expect((await saved()).meals[1].calories).toBe(513);
  });

  it("atualização dos dados com o editor aberto não apaga o almoço que está sendo digitado", async () => {
    const { rerender } = render(editor(plan()));
    addLunch("500");
    rerender(editor(plan("2026-12-20T10:00:00+00:00", "Mudou por fora")));
    expect(screen.getAllByLabelText("Nome da refeição")[1]).toHaveValue("Almoço");
    // a trava usa a versão que estava na tela quando o editor abriu
    expect((await saved()).expectedAt).toBe("2026-12-19T15:00:00.123456+00:00");
  });

  it("manda o id das refeições que continuam e de qual opção antiga veio cada opção", async () => {
    render(editor(plan()));
    fireEvent.click(screen.getByLabelText("Remover opção 2"));
    addLunch("500");
    const input = await saved();
    expect(input.meals[0]).toMatchObject({ id: "m1", optionSources: [1, 3] });
    expect(input.meals[1].id).toBeUndefined();
    expect(input.meals[1].optionSources).toBeUndefined();
  });

  it("avisa que as marcações de uma refeição removida ficam no Histórico", () => {
    render(editor(plan()));
    addLunch("500");
    fireEvent.click(screen.getAllByLabelText("Remover refeição")[0]);
    expect(screen.getByRole("status")).toHaveTextContent(/ficam guardadas no Histórico/);
  });
});
