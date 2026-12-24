import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const api = vi.hoisted(() => ({ saved: null as string | null, set: vi.fn(async () => undefined) }));
vi.mock("@/lib/api/weeklyNote", () => ({ getWeeklyNote: vi.fn(async () => api.saved), setWeeklyNote: api.set }));
const pts = vi.hoisted(() => ({ data: null as unknown, set: vi.fn() }));
vi.mock("@/lib/api/weekPoints", () => ({ getWeekPoints: vi.fn(async () => pts.data) }));
import { WeeklyNoteCard } from "./WeeklyNoteCard";
import { mondayKey } from "@/lib/domain/weeklyNote";

const wrap = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><WeeklyNoteCard patientId="p1" /></QueryClientProvider>);
beforeEach(() => { api.saved = null; api.set.mockClear(); pts.data = { strong: null, improve: null, note: null }; });

describe("recado da semana (web)", () => {
  it("salva o texto para a segunda-feira desta semana", async () => {
    wrap();
    const ta = await screen.findByLabelText("Recado da semana");
    fireEvent.change(ta, { target: { value: "Ótima semana!" } });
    fireEvent.click(screen.getByRole("button", { name: "Aprovar e publicar" }));
    await waitFor(() => expect(api.set).toHaveBeenCalledWith("p1", mondayKey(new Date()), "Ótima semana!"));
  });
  it("traz o recado salvo e o botão vira 'Retirar recado' ao limpar", async () => {
    api.saved = "Vamos ajustar a carga.";
    wrap();
    const ta = await screen.findByLabelText("Recado da semana");
    await waitFor(() => expect(ta).toHaveValue("Vamos ajustar a carga."));
    fireEvent.change(ta, { target: { value: "" } });
    const btn = screen.getByRole("button", { name: "Retirar recado" });
    fireEvent.click(btn);
    await waitFor(() => expect(api.set).toHaveBeenCalledWith("p1", mondayKey(new Date()), ""));
  });
  it("bloqueia acima de 300 caracteres e sem mudança não habilita", async () => {
    wrap();
    const ta = await screen.findByLabelText("Recado da semana");
    expect(screen.getByRole("button", { name: "Aprovar e publicar" })).toBeDisabled();
    fireEvent.change(ta, { target: { value: "x".repeat(301) } });
    expect(screen.getByRole("button", { name: "Aprovar e publicar" })).toBeDisabled();
    expect(screen.getByText("301/300")).toBeInTheDocument();
  });
  it("sugestão é rascunho: nada é publicado sem aprovação", async () => {
    pts.data = { strong: { area: "treino", text: "Treinos consistentes: 14 de 16 treinos nas últimas 4 semanas." }, improve: null, note: null };
    wrap();
    const draft = await screen.findByTestId("note-draft");
    expect(draft).toHaveTextContent("o paciente não vê");
    expect(api.set).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Recado da semana")).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "Usar rascunho" }));
    expect(api.set).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Aprovar e publicar" }));
    await waitFor(() => expect(api.set).toHaveBeenCalledWith("p1", mondayKey(new Date()), "Treinos consistentes: 14 de 16 treinos nas últimas 4 semanas."));
  });
});
