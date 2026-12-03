import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ listReportedMessages: vi.fn(), moderateMessage: vi.fn(), admin: true }));
vi.mock("@/lib/api/muralModeration", () => ({ listReportedMessages: api.listReportedMessages, moderateMessage: api.moderateMessage }));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { clinicId: "c1" }, isLoading: false }) }));
const fin = vi.hoisted(() => ({ access: { isAdmin: false, roles: [], can: {} } as { isAdmin: boolean; roles: Array<{ role: string }>; can: Record<string, boolean> } }));
vi.mock("@/hooks/useFin", () => ({ useFinContext: () => ({ clinicId: "c1", access: fin.access, isLoading: false }) }));
vi.mock("@/hooks/useIsClinicAdmin", () => ({ useIsClinicAdmin: () => ({ isClinicAdmin: api.admin, isLoading: false }) }));
const { ExpedicoesModeracaoPage } = await import("./ExpedicoesModeracaoPage");

const MSG = (id: string, o: Record<string, unknown> = {}) => ({
  id, scope: "comunidade", body: `Texto da mensagem ${id}`, created_at: "2026-12-03T14:00:00Z", status: "em_revisao", author_nickname: "Pico Verde", author_avatar: "urso",
  report_count: 3, reasons: [{ reason: "ofensivo", count: 2 }, { reason: "spam", count: 1 }], last_reported_at: "2026-12-03T14:30:00Z", ...o,
});
const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={["/expedicoes/moderacao"]}><Routes><Route path="/expedicoes/moderacao" element={<ExpedicoesModeracaoPage />} /></Routes></MemoryRouter></QueryClientProvider>);

beforeEach(() => {
  api.admin = true; fin.access = { isAdmin: false, roles: [], can: {} };
  api.listReportedMessages.mockReset().mockResolvedValue([MSG("m1"), MSG("m2", { scope: "cordada", status: "ativa", report_count: 1, reasons: [{ reason: "outro", count: 1 }], author_nickname: "Cao Alpino" })]);
  api.moderateMessage.mockReset().mockResolvedValue({ post_id: "m1", action: "manter", status: "ativa" });
});

describe("Expedições › Moderação", () => {
  it("lista as denunciadas da clínica: texto, apelido, nº de denúncias, motivos e se saiu do mural", async () => {
    renderPage();
    const posts = await screen.findAllByTestId("reported-post");
    expect(api.listReportedMessages).toHaveBeenCalledWith("c1");
    expect(posts).toHaveLength(2);
    expect(screen.getByTestId("mod-count")).toHaveTextContent("2 mensagens aguardando decisão");
    expect(within(posts[0]).getByTestId("post-body")).toHaveTextContent("Texto da mensagem m1");
    expect(within(posts[0]).getByTestId("post-author")).toHaveTextContent("Pico Verde");
    expect(within(posts[0]).getByTestId("post-reports")).toHaveTextContent("3 denúncias");
    expect(within(posts[0]).getByTestId("post-reasons")).toHaveTextContent("Ofensiva (2), Spam (1)");
    expect(within(posts[0]).getByTestId("post-status")).toHaveTextContent("Fora do mural até você decidir");
    expect(within(posts[0]).getByText("Mural da comunidade")).toBeInTheDocument();
    expect(within(posts[1]).getByText("Mural da cordada")).toBeInTheDocument();
    expect(within(posts[1]).getByTestId("post-status")).toHaveTextContent("Ainda aparece no mural");
    expect(within(posts[1]).getByTestId("post-reports")).toHaveTextContent("1 denúncia");
  });
  it("Manter: chama o servidor com a clínica, a mensagem e a ação; mostra o aviso e recarrega a lista", async () => {
    renderPage();
    const [first] = await screen.findAllByTestId("reported-post");
    fireEvent.click(within(first).getByTestId("keep"));
    await waitFor(() => expect(api.moderateMessage).toHaveBeenCalledWith("c1", "m1", "manter"));
    expect(await screen.findByTestId("mod-note")).toHaveTextContent("voltou ao mural");
    await waitFor(() => expect(api.listReportedMessages.mock.calls.length).toBeGreaterThan(1));
  });
  it("Remover: pede confirmação (cancelar não remove); confirmar remove e avisa", async () => {
    renderPage();
    const [first] = await screen.findAllByTestId("reported-post");
    fireEvent.click(within(first).getByTestId("remove"));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Fica registrado que foi você que removeu");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(api.moderateMessage).not.toHaveBeenCalled();
    fireEvent.click(within(first).getByTestId("remove"));
    fireEvent.click(await screen.findByTestId("remove-confirm"));
    await waitFor(() => expect(api.moderateMessage).toHaveBeenCalledWith("c1", "m1", "remover"));
    expect(await screen.findByTestId("mod-note")).toHaveTextContent("removida para todos");
  });
  it("sem denúncias: estado vazio explicando a regra das 3 denúncias", async () => {
    api.listReportedMessages.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByTestId("mod-empty")).toHaveTextContent("Nenhuma mensagem denunciada");
    expect(screen.getByTestId("mod-empty")).toHaveTextContent("3 denúncias");
  });
  it("outra pessoa decidiu antes: mostra o erro em português e recarrega", async () => {
    api.moderateMessage.mockRejectedValue({ hint: "POST_NOT_FOUND" });
    renderPage();
    const [first] = await screen.findAllByTestId("reported-post");
    fireEvent.click(within(first).getByTestId("keep"));
    expect(await screen.findByTestId("mod-error")).toHaveTextContent("já foi decidida");
    await waitFor(() => expect(api.listReportedMessages.mock.calls.length).toBeGreaterThan(1));
  });
  it("erro ao carregar: mostra o estado de erro e não lista nada", async () => {
    api.listReportedMessages.mockRejectedValue(new Error("x"));
    renderPage();
    expect(await screen.findByRole("button", { name: /tentar/i }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByTestId("reported-post")).toBeNull();
  });
  it("Recepção (papel só administrativo) vê aviso e nenhuma consulta é feita", async () => {
    api.admin = false; fin.access = { isAdmin: false, roles: [{ role: "recepcao" }], can: {} };
    renderPage();
    expect(await screen.findByRole("note")).toHaveTextContent("só para a equipe clínica");
    expect(api.listReportedMessages).not.toHaveBeenCalled();
  });
  it("Financeiro também não abre", async () => {
    api.admin = false; fin.access = { isAdmin: false, roles: [{ role: "financeiro" }], can: {} };
    renderPage();
    expect(await screen.findByRole("note")).toBeInTheDocument();
    expect(api.listReportedMessages).not.toHaveBeenCalled();
  });
  it("gestor (papel com acesso clínico) abre a lista", async () => {
    api.admin = false; fin.access = { isAdmin: false, roles: [{ role: "gestor" }], can: {} };
    renderPage();
    expect(await screen.findAllByTestId("reported-post")).toHaveLength(2);
  });
});
