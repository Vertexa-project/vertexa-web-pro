import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ undo: vi.fn(), list: vi.fn() }));
vi.mock("@/lib/api/agendaReports", () => ({ getHistoryImports: () => h.list(), importHistory: vi.fn(), undoHistoryImport: (...a: unknown[]) => h.undo(...a) }));

import { HistoryImportCard } from "./HistoryImportCard";

const item = (i: number) => ({ id: `i${i}`, created_at: "2026-12-24T12:00:00Z", filename: `p${i}.csv`, appointments: 189, patients: 101, undone_at: i === 0 ? null : "2026-12-24T13:00:00Z" });
const show = () => render(<QueryClientProvider client={new QueryClient()}><HistoryImportCard clinicId="c1" professionals={[{ id: "p1", fullName: "Bia" }] as never} defaultProfessionalId="p1" /></QueryClientProvider>);

describe("Importações feitas (D322)", () => {
  it("desfazer pede confirmação com os números; cancelar não apaga nada", async () => {
    h.list.mockResolvedValue([item(0)]);
    h.undo.mockResolvedValue({ appointments: 189, patients: 101, kept_appointments: 0, kept_patients: 0 });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Desfazer importação p0.csv" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Apaga 189 consulta(s) e 101 paciente(s)");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(h.undo).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Desfazer importação p0.csv" }));
    fireEvent.click(screen.getByRole("button", { name: "Apagar e desfazer" }));
    await waitFor(() => expect(h.undo).toHaveBeenCalledWith("c1", "i0"));
  });
  it("mostra as 5 últimas e abre as anteriores", async () => {
    h.list.mockResolvedValue(Array.from({ length: 8 }, (_, i) => item(i)));
    show();
    const more = await screen.findByRole("button", { name: "Ver importações anteriores (3)" });
    expect(screen.queryByText(/p7\.csv/)).toBeNull();
    fireEvent.click(more);
    expect(screen.getByText(/p7\.csv/)).toBeInTheDocument();
  });
});
