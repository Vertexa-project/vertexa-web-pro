import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const api = vi.hoisted(() => ({ rpc: vi.fn(async () => ({ error: null })), rows: [] as unknown[] }));
vi.mock("@/lib/supabase", () => ({
  supabase: { rpc: api.rpc, from: () => ({ select: () => ({ order: async () => ({ data: api.rows, error: null }), eq: () => ({ eq: () => ({ order: async () => ({ data: [], error: null }) }) }) }) }) },
}));

import { MyFoodsDialog } from "./MyFoodsDialog";
import { TemplateBar } from "./TemplateBar";

describe("Meus alimentos e modelos (#3428 C07)", () => {
  it("cadastra com medida caseira e vírgula; sem peso da medida não envia", async () => {
    render(<MyFoodsDialog open onOpenChange={() => {}} />);
    const fill = (label: string, v: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
    fill("Nome do alimento", "Granola da casa");
    fill("Medida caseira", "colher de sopa");
    for (const [l, v] of [["Calorias (kcal)", "400"], ["Proteína (g)", "10"], ["Carboidrato (g)", "60"], ["Gordura (g)", "12,5"]]) fill(l, v);
    fireEvent.click(screen.getByText("Cadastrar alimento"));
    expect(screen.getByRole("alert")).toHaveTextContent("nome e o peso");
    expect(api.rpc).not.toHaveBeenCalled();
    fill("Peso da medida (g)", "12,5");
    fireEvent.click(screen.getByText("Cadastrar alimento"));
    await waitFor(() => expect(api.rpc).toHaveBeenCalledWith("save_my_food", { p_id: null, p_data: { name: "Granola da casa", measure: "colher de sopa", measure_grams: 12.5, kcal: 400, protein: 10, carb: 60, fat: 12.5, fiber: null } }));
  });
  it("salvar como modelo manda só a dieta; usar modelo devolve o escolhido", async () => {
    api.rpc.mockClear();
    api.rows = [{ id: "t1", name: "Base", title: "Plano base", meals: [] }];
    const use = vi.fn();
    render(<TemplateBar title="Plano 1600" meals={() => [{ id: "m1", time: "07:00", name: "Café", items: ["2 ovos"], calories: 150, optionItems: [] }]} onUse={use} />);
    fireEvent.click(screen.getByText("Salvar como modelo"));
    fireEvent.click(screen.getByText("Salvar modelo"));
    await waitFor(() => expect(api.rpc).toHaveBeenCalled());
    expect(api.rpc.mock.calls[0]).toEqual(["save_nutrition_template", { p_name: "Plano 1600", p_title: "Plano 1600", p_meals: [{ time: "07:00", name: "Café", items: ["2 ovos"], calories: 150 }] }]);
    fireEvent.click(screen.getByText("Usar modelo"));
    fireEvent.click(await screen.findByText("Base"));
    expect(use).toHaveBeenCalledWith(api.rows[0]);
  });
  it("excluir alimento e modelo pede confirmação; Cancelar não apaga (D301)", async () => {
    api.rpc.mockClear();
    api.rows = [{ id: "t1", name: "Base", title: "Plano base", meals: [] }];
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<TemplateBar title="P" meals={() => []} onUse={() => {}} />);
    fireEvent.click(screen.getByText("Usar modelo"));
    fireEvent.click(await screen.findByLabelText("Excluir modelo Base"));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(api.rpc).not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    fireEvent.click(screen.getByLabelText("Excluir modelo Base"));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
    ask.mockRestore();
  });
});
