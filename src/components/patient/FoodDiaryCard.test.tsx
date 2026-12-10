import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const st = vi.hoisted(() => ({ result: {} as Record<string, unknown>, calls: [] as unknown[], photo: vi.fn() }));
vi.mock("@/hooks/useFoodDiary", () => ({ useFoodDiary: (p: string, from: string, to: string) => { st.calls.push({ p, from, to }); return st.result; } }));
vi.mock("@/lib/api/foodDiary", () => ({ getFoodPhotoUrl: (path: string) => st.photo(path) }));

import { FoodDiaryCard } from "./FoodDiaryCard";
import type { FoodDiary } from "@/lib/domain/foodDiary";

const diary = (): FoodDiary => ({
  has_plan: true, plan_title: "Plano", notice: "Valores estimados: o plano seguido soma as refeições marcadas como feitas.", from: "2026-12-04", to: "2026-12-10",
  target: { kcal: 2000, protein_g: 120, carb_g: null, fat_g: null },
  days: [{
    day: "2026-12-09",
    plan: { kcal: 800, protein_g: 8, carb_g: 58, fat_g: 3, meals_done: 2, incomplete_meals: 1, meals: [{ meal_id: "m1", name: "Café da manhã", time: "07:00", option: 1, kcal: 300 }, { meal_id: "m2", name: "Almoço", time: "12:00", option: 2, kcal: 500 }] },
    free: { kcal: 650, protein_g: 24, carb_g: 70, fat_g: 24, count: 1 },
    total: { kcal: 1450, protein_g: 32, carb_g: 128, fat_g: 27 },
    entries: [{ id: "e1", meal_slot: "jantar", eaten_time: "20:30:00", note: "2 fatias de pizza", photo_path: "p/foto.jpg", items: [{ name: "Pizza de calabresa", quantity_text: "2 fatias", kcal: 650, protein_g: 24, carb_g: 70, fat_g: 24 }], kcal: 650, protein_g: 24, carb_g: 70, fat_g: 24, source: "estimativa_exemplo", created_at: "2026-12-09T23:30:00Z" }],
  }],
});
const ok = (d: FoodDiary | null) => { st.result = { data: d, isLoading: false, isError: false, error: null, refetch: vi.fn() }; };

describe("FoodDiaryCard (ficha › Dieta)", () => {
  it("mostra o dia com total, meta, plano seguido e registros livres separados", () => {
    ok(diary());
    render(<FoodDiaryCard patientId="p1" />);
    expect(screen.getByTestId("diary-day-total")).toHaveTextContent("≈ 1.450 kcal");
    expect(screen.getByTestId("diary-day-status")).toHaveTextContent("550 kcal abaixo da meta de 2.000 kcal.");
    expect(screen.getByTestId("diary-day-split")).toHaveTextContent("Plano seguido: ≈ 800 kcal (2 refeições marcadas) · Registros livres: ≈ 650 kcal (1)");
    expect(screen.getByText(/1 refeição do plano está sem valores nutricionais completos/)).toBeInTheDocument();
  });

  it("ao abrir o dia lista as refeições do plano e o registro com texto, itens e aviso de exemplo; é só leitura", () => {
    ok(diary());
    render(<FoodDiaryCard patientId="p1" />);
    fireEvent.click(screen.getByRole("button", { name: /9 de dezembro/i }));
    expect(screen.getByText(/Almoço \(opção 2\)/)).toBeInTheDocument();
    expect(screen.getByText("“2 fatias de pizza”")).toBeInTheDocument();
    expect(screen.getByText(/Pizza de calabresa · 2 fatias/)).toBeInTheDocument();
    expect(screen.getByTestId("food-entry-source")).toHaveTextContent("Estimativa de exemplo");
    expect(screen.getByText(/pode estar longe do real/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /excluir|editar|salvar/i })).toBeNull();
  });

  it("foto abre por link temporário gerado no clique", async () => {
    ok(diary());
    st.photo.mockResolvedValue("https://x.test/assinado");
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    render(<FoodDiaryCard patientId="p1" />);
    fireEvent.click(screen.getByRole("button", { name: /9 de dezembro/i }));
    expect(st.photo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Ver foto do prato/ }));
    await waitFor(() => expect(open).toHaveBeenCalledWith("https://x.test/assinado", "_blank", "noopener,noreferrer"));
    expect(st.photo).toHaveBeenCalledWith("p/foto.jpg");
    open.mockRestore();
  });

  it("troca o período e pede o intervalo novo", () => {
    ok(diary());
    st.calls.length = 0;
    render(<FoodDiaryCard patientId="p1" />);
    fireEvent.click(screen.getByRole("button", { name: "30 dias" }));
    const last = st.calls[st.calls.length - 1] as { p: string; from: string; to: string };
    expect(last.p).toBe("p1");
    expect(last.from < last.to).toBe(true);
    expect(screen.getByRole("button", { name: "30 dias" })).toHaveAttribute("aria-pressed", "true");
  });

  it("sem registros mostra o vazio; sem meta não cobra", () => {
    ok({ ...diary(), days: [] });
    const { unmount } = render(<FoodDiaryCard patientId="p1" />);
    expect(screen.getByTestId("diary-empty")).toHaveTextContent("Nenhum registro nos últimos 7 dias.");
    unmount();
    ok({ ...diary(), target: null });
    render(<FoodDiaryCard patientId="p1" />);
    expect(screen.getByTestId("diary-day-status")).toHaveTextContent("Sem meta de calorias definida no plano.");
  });

  it("Recepção/Financeiro (permissão negada) não veem o bloco; erro comum mostra tentar de novo", () => {
    st.result = { data: undefined, isLoading: false, isError: true, error: { code: "42501" }, refetch: vi.fn() };
    const { container, unmount } = render(<FoodDiaryCard patientId="p1" />);
    expect(container).toBeEmptyDOMElement();
    unmount();
    st.result = { data: undefined, isLoading: false, isError: true, error: { code: "XX000" }, refetch: vi.fn() };
    render(<FoodDiaryCard patientId="p1" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Tentar de novo");
  });
});
