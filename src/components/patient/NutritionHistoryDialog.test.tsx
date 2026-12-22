import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ mutate: vi.fn(), versions: [] as unknown[] }));
vi.mock("@/hooks/usePlanHistory", () => ({
  useNutritionPlanHistory: () => ({ data: h.versions, isLoading: false, isError: false, refetch: vi.fn() }),
  useRestoreNutritionPlan: () => ({ mutate: h.mutate, isPending: false }),
}));

import { NutritionHistoryDialog } from "./NutritionHistoryDialog";
import type { NutritionPlanFull } from "@/types/db";

const plan = { id: "np1", title: "Plano atual", created_at: "2026-12-22T13:00:00+00:00", saved_by_name: "Dra. B", meals: [] } as unknown as NutritionPlanFull;
const open = (canEdit = true) => render(<NutritionHistoryDialog patientId="p1" plan={plan} canEdit={canEdit} open onOpenChange={() => {}} />);

beforeEach(() => {
  h.mutate.mockClear();
  h.versions = [{ id: "v1", version: 1, title: "Plano antigo", saved_at: "2026-12-10T13:00:00+00:00", saved_by_name: "Dra. A",
    snapshot: { meals: [{ id: "m1", time: "07:00", name: "Café", items: ["Banana"], calories: 300, options: [{ items: ["Pão"], calories: 1, code: "B2", name: "Pão" }], marks: [{}, {}] }] } }];
});

describe("histórico do plano alimentar", () => {
  it("mostra as duas versões com data e autor", () => {
    open();
    expect(screen.getByText("Versão 2 (atual)")).toBeInTheDocument();
    expect(screen.getByText(/Plano atual · 22 de dez\.? de 2026 às .* · Dra\. B/)).toBeInTheDocument();
    expect(screen.getByText(/Plano antigo · 10 de dez\.? de 2026 às .* · Dra\. A/)).toBeInTheDocument();
  });

  it("Ver abre as refeições, opções e marcações guardadas", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Ver versão 1" }));
    expect(screen.getByText("Banana")).toBeInTheDocument();
    expect(screen.getByText("B2 · Pão: Pão")).toBeInTheDocument();
    expect(screen.getByText("Marcações do paciente guardadas: 2")).toBeInTheDocument();
  });

  it("Restaurar pede confirmação e manda a versão com o carimbo do plano na tela", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Restaurar versão 1" }));
    expect(h.mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Restaurar como nova versão" }));
    expect(h.mutate.mock.calls[0][0]).toEqual({ versionId: "v1", expectedAt: "2026-12-22T13:00:00+00:00" });
  });

  it("quem não edita nutrição só vê", () => {
    open(false);
    expect(screen.queryByRole("button", { name: /Restaurar/ })).toBeNull();
  });
});
