import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  admin: true, adminLoading: false, data: { auto_send: false, questions: null } as { auto_send: boolean; questions: unknown },
  save: vi.fn(async (_v: { autoSend: boolean; questions: Array<{ id: string; label: string; section?: string; area?: string }> | null }) => undefined),
}));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { clinicId: "c1" } }) }));
vi.mock("@/hooks/useIsClinicAdmin", () => ({ useIsClinicAdmin: () => ({ isClinicAdmin: h.admin, isLoading: h.adminLoading }) }));
vi.mock("@/hooks/usePreConsulta", () => ({
  usePreConsultaSettings: () => ({ data: h.data, isLoading: false, isError: false }),
  useSavePreConsultaSettings: () => ({ mutateAsync: h.save, isPending: false }),
}));

import { PreConsultaSettingsPage } from "./PreConsultaSettingsPage";
import { DEFAULT_QUESTIONS } from "@/lib/domain/preConsulta";

beforeEach(() => { h.admin = true; h.adminLoading = false; h.data = { auto_send: false, questions: null }; h.save.mockClear(); });

describe("Configurações › Pré-consulta (A1)", () => {
  it("quem não é admin da clínica não configura", () => {
    h.admin = false;
    render(<PreConsultaSettingsPage />);
    expect(screen.getByText(/Apenas o administrador da clínica/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Salvar" })).toBeNull();
  });
  it("nasce desligado, mostra as perguntas padrão e salva ligado sem guardar cópia do padrão", async () => {
    render(<PreConsultaSettingsPage />);
    const box = screen.getByRole("checkbox");
    expect(box).not.toBeChecked();
    expect(screen.getAllByLabelText(/Texto da pergunta/)).toHaveLength(DEFAULT_QUESTIONS.length);
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({ autoSend: true, questions: null }));
    expect(await screen.findByText("Configuração salva.")).toBeInTheDocument();
  });
  it("editar, remover e adicionar pergunta salva a lista da clínica; pergunta vazia é barrada", async () => {
    render(<PreConsultaSettingsPage />);
    fireEvent.change(screen.getByLabelText("Texto da pergunta 1"), { target: { value: "Qual a sua queixa principal?" } });
    fireEvent.click(screen.getByRole("button", { name: "Remover pergunta 2" }));
    fireEvent.click(screen.getByRole("button", { name: /Adicionar pergunta/ }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByText("Preencha o texto de todas as perguntas.")).toBeInTheDocument();
    expect(h.save).not.toHaveBeenCalled();
    const last = screen.getAllByLabelText(/Texto da pergunta/).at(-1) as HTMLElement;
    fireEvent.change(last, { target: { value: "Algo mais?" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    const arg = h.save.mock.calls[0][0];
    expect(arg.questions).toHaveLength(DEFAULT_QUESTIONS.length);
    // (lista da clínica)
    expect(arg.questions).toHaveLength(DEFAULT_QUESTIONS.length);
    expect(arg.questions?.[0].label).toBe("Qual a sua queixa principal?");
    expect(arg.questions?.at(-1)?.label).toBe("Algo mais?");
  });
  it("botão carrega o questionário de Cardiologia e Nutrição agrupado por seção e salva com seção e área", async () => {
    render(<PreConsultaSettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: "Usar o questionário de Cardiologia e Nutrição" }));
    expect(await screen.findByText(/carregado \(84 perguntas\)/)).toBeInTheDocument();
    expect(screen.getAllByLabelText(/Texto da pergunta/)).toHaveLength(84);
    expect(screen.getByText("Cardiologia — A. Queixa principal e sintomas")).toBeInTheDocument();
    expect(screen.getByText("Anamnese integrada — Saúde cardiovascular e metabólica")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    const saved = h.save.mock.calls[0][0].questions ?? [];
    expect(saved).toHaveLength(84);
    expect(saved.find((q) => q.id === "card_dor_peito")).toMatchObject({ section: "Cardiologia — A. Queixa principal e sintomas", area: "cardio" });
    expect(saved.find((q) => q.id === "profissao")?.area).toBeUndefined(); // geral é o padrão
  });
  it("edita seção e área de uma pergunta e a nova pergunta herda a seção da última", async () => {
    h.data = { auto_send: false, questions: [{ id: "a", label: "Pergunta um", type: "long", section: "Seção X", area: "nutri" }] };
    render(<PreConsultaSettingsPage />);
    fireEvent.change(screen.getByLabelText("Seção da pergunta 1"), { target: { value: "Seção Y" } });
    fireEvent.change(screen.getByLabelText("Área da pergunta 1"), { target: { value: "ambas" } });
    fireEvent.click(screen.getByRole("button", { name: /Adicionar pergunta/ }));
    expect(screen.getByLabelText("Seção da pergunta 2")).toHaveValue("Seção Y");
    expect(screen.getByLabelText("Área da pergunta 2")).toHaveValue("ambas");
    fireEvent.change(screen.getByLabelText("Texto da pergunta 2"), { target: { value: "Outra?" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    expect(h.save.mock.calls[0][0].questions).toMatchObject([{ id: "a", section: "Seção Y", area: "ambas" }, { label: "Outra?", section: "Seção Y", area: "ambas" }]);
  });
  it("título de seção com mais de 80 caracteres é barrado ao salvar (a caixa já limita a digitação)", async () => {
    h.data = { auto_send: false, questions: [{ id: "a", label: "Pergunta um", type: "long", section: "x".repeat(81) }] };
    render(<PreConsultaSettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByText(/até 80 caracteres/)).toBeInTheDocument();
    expect(h.save).not.toHaveBeenCalled();
  });
});
