import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const h = vi.hoisted(() => ({
  orders: [] as unknown[],
  setItem: vi.fn().mockResolvedValue({}),
  create: vi.fn().mockResolvedValue("o-new"),
  remove: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/hooks/useSecretary", () => {
  const mut = (fn: unknown) => () => ({ mutateAsync: fn, isPending: false });
  return {
    usePatientExamOrders: () => ({ data: h.orders, isLoading: false, isError: false, refetch: vi.fn() }),
    useSetExamItem: mut(h.setItem), useCreateExamOrder: mut(h.create), useDeleteExamOrder: mut(h.remove),
  };
});

import { ExamOrdersCard } from "./ExamOrdersCard";

const item = (id: string, name: string, status: string, position: number) => ({ id, name, status, position, received_at: null });
const order = {
  id: "o1", title: "Check-up", due_on: "2026-12-20", created_at: "2026-12-01T10:00:00Z",
  items: [item("a", "Hemograma", "received", 1), item("b", "Glicemia", "received", 2), item("c", "TSH", "received", 3), item("d", "Vitamina D", "pending", 4), item("e", "Colesterol", "pending", 5)],
};

beforeEach(() => { vi.clearAllMocks(); h.orders = [order]; });

describe("ExamOrdersCard (ficha)", () => {
  it("mostra '3 de 5 entregues' e o que falta; marcar recebido chama a RPC com o item certo", async () => {
    render(<ExamOrdersCard patientId="p1" patientName="Bia" />);
    expect(screen.getByTestId("pedido-contador").textContent).toBe("3 de 5 entregues");
    expect(screen.getByText(/faltam 2/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Marcar recebido: Vitamina D" }));
    await waitFor(() => expect(h.setItem).toHaveBeenCalledWith({ itemId: "d", status: "received" }));
  });
  it("dispensar tira o item do total; reabrir devolve", async () => {
    render(<ExamOrdersCard patientId="p1" patientName="Bia" />);
    fireEvent.click(screen.getByRole("button", { name: "Dispensar: Colesterol" }));
    await waitFor(() => expect(h.setItem).toHaveBeenCalledWith({ itemId: "e", status: "dismissed" }));
    fireEvent.click(screen.getByRole("button", { name: "Reabrir: Hemograma" }));
    await waitFor(() => expect(h.setItem).toHaveBeenCalledWith({ itemId: "a", status: "pending" }));
  });
  it("pedido com todos recebidos aparece como completo (5 de 5)", () => {
    h.orders = [{ ...order, items: order.items.map((i) => ({ ...i, status: "received" })) }];
    render(<ExamOrdersCard patientId="p1" patientName="Bia" />);
    expect(screen.getByTestId("pedido-contador").textContent).toBe("5 de 5 entregues");
    expect(screen.getByText(/completo/)).toBeTruthy();
  });
  it("item dispensado não entra no total: 3 de 4", () => {
    h.orders = [{ ...order, items: order.items.map((i) => (i.id === "e" ? { ...i, status: "dismissed" } : i)) }];
    render(<ExamOrdersCard patientId="p1" patientName="Bia" />);
    expect(screen.getByTestId("pedido-contador").textContent).toBe("3 de 4 entregues");
  });
  it("novo pedido: itens um por linha, sem repetição, e salva", async () => {
    h.orders = [];
    render(<ExamOrdersCard patientId="p1" patientName="Bia" />);
    fireEvent.click(screen.getByRole("button", { name: /Pedido$/ }));
    const dlg = screen.getByRole("dialog");
    fireEvent.change(within(dlg).getByLabelText("Exames, um por linha"), { target: { value: "Hemograma\n hemograma \nTSH\n\n" } });
    expect(within(dlg).getByText("2 exames")).toBeTruthy();
    fireEvent.click(within(dlg).getByRole("button", { name: "Salvar pedido" }));
    await waitFor(() => expect(h.create).toHaveBeenCalledWith({ patientId: "p1", title: "", dueOn: null, items: ["Hemograma", "TSH"] }));
  });
  it("pedido sem exame não salva", () => {
    h.orders = [];
    render(<ExamOrdersCard patientId="p1" patientName="Bia" />);
    fireEvent.click(screen.getByRole("button", { name: /Pedido$/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Salvar pedido" }));
    expect(h.create).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(/ao menos um exame/);
  });
});
