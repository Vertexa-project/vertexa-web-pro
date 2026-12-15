import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ listAnnouncements: vi.fn(), createAnnouncement: vi.fn(), updateAnnouncement: vi.fn() }));
vi.mock("@/lib/api/novidades", async (orig) => ({ ...(await orig<typeof import("@/lib/api/novidades")>()), ...api }));
const acc = vi.hoisted(() => ({ admin: true, roles: [] as Array<{ role: string }> }));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { clinicId: "c1" }, isLoading: false }) }));
vi.mock("@/hooks/useFin", () => ({ useFinContext: () => ({ clinicId: "c1", access: { isAdmin: false, roles: acc.roles, can: {} }, isLoading: false }) }));
vi.mock("@/hooks/useIsClinicAdmin", () => ({ useIsClinicAdmin: () => ({ isClinicAdmin: acc.admin, isLoading: false }) }));
const { NovidadesAppPage } = await import("./NovidadesAppPage");

const R = (id: string, o: Record<string, unknown> = {}) => ({
  id, clinic_id: "c1", title: `Aviso ${id}`, body: `Texto ${id}`, pinned: false, published_at: "2026-12-10T12:00:00Z", archived_at: null, created_at: "2026-12-10T12:00:00Z", updated_at: "2026-12-10T12:00:00Z", ...o,
});
const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><NovidadesAppPage /></QueryClientProvider>);

beforeEach(() => {
  acc.admin = true; acc.roles = [];
  for (const f of Object.values(api)) f.mockReset();
  api.listAnnouncements.mockResolvedValue([R("a"), R("b", { pinned: true }), R("c", { archived_at: "2026-12-11T00:00:00Z" })]);
  api.createAnnouncement.mockResolvedValue(R("n"));
  api.updateAnnouncement.mockResolvedValue(undefined);
});

describe("Relacionamento › Novidades do app", () => {
  it("lista com fixado primeiro, arquivado por último e a contagem no topo", async () => {
    renderPage();
    const items = await screen.findAllByTestId("nv-item");
    expect(items.map((i) => within(i).getByTestId("nv-item-title").textContent)).toEqual(["Aviso b", "Aviso a", "Aviso c"]);
    expect(items[0]).toHaveAttribute("data-pinned", "true");
    expect(items[2]).toHaveAttribute("data-archived", "true");
    expect(screen.getByTestId("nv-count")).toHaveTextContent("2 publicados · 1 fixado · 1 arquivado");
  });
  it("sem avisos: explica que o post Aprenda a usar o app já fica no topo", async () => {
    api.listAnnouncements.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByTestId("nv-empty")).toHaveTextContent("Nenhum aviso publicado ainda");
    expect(screen.getByTestId("nv-empty")).toHaveTextContent("Aprenda a usar o app");
  });
  it("cria aviso: valida título e texto, mostra a contagem e publica sem espaços nas pontas", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Novo aviso/ }));
    fireEvent.click(screen.getByRole("button", { name: "Publicar" }));
    expect(await screen.findByText("Escreva um título.")).toBeInTheDocument();
    expect(screen.getByText("Escreva o aviso.")).toBeInTheDocument();
    expect(api.createAnnouncement).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Título"), { target: { value: "  Natal  " } });
    expect(screen.getByTestId("nv-title-count")).toHaveTextContent("5/120");
    fireEvent.change(screen.getByLabelText("Aviso"), { target: { value: "Fechamos dia 25." } });
    fireEvent.click(screen.getByLabelText("Fixar no topo das novidades"));
    fireEvent.click(screen.getByRole("button", { name: "Publicar" }));
    await waitFor(() => expect(api.createAnnouncement).toHaveBeenCalledWith("c1", { title: "  Natal  ", body: "Fechamos dia 25.", pinned: true }));
    expect(await screen.findByTestId("nv-note")).toHaveTextContent("Aviso publicado");
  });
  it("título de 121 letras fica vermelho e não envia", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Novo aviso/ }));
    fireEvent.change(screen.getByLabelText("Título"), { target: { value: "a".repeat(121) } });
    fireEvent.change(screen.getByLabelText("Aviso"), { target: { value: "ok" } });
    fireEvent.click(screen.getByRole("button", { name: "Publicar" }));
    expect(await screen.findByText(/até 120 caracteres/)).toBeInTheDocument();
    expect(api.createAnnouncement).not.toHaveBeenCalled();
  });
  it("edita um aviso já preenchido", async () => {
    renderPage();
    const first = (await screen.findAllByTestId("nv-item"))[1];
    fireEvent.click(within(first).getByRole("button", { name: /Editar/ }));
    expect(screen.getByLabelText("Título")).toHaveValue("Aviso a");
    fireEvent.change(screen.getByLabelText("Título"), { target: { value: "Aviso a (novo)" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(api.updateAnnouncement).toHaveBeenCalledWith("a", { title: "Aviso a (novo)", body: "Texto a", pinned: false }));
  });
  it("fixa, desafixa, arquiva e desarquiva pelos botões do cartão", async () => {
    renderPage();
    const items = await screen.findAllByTestId("nv-item");
    fireEvent.click(within(items[1]).getByRole("button", { name: /Fixar/ }));
    await waitFor(() => expect(api.updateAnnouncement).toHaveBeenCalledWith("a", { pinned: true }));
    fireEvent.click(within(items[0]).getByRole("button", { name: /Desafixar/ }));
    await waitFor(() => expect(api.updateAnnouncement).toHaveBeenCalledWith("b", { pinned: false }));
    fireEvent.click(within(items[1]).getByRole("button", { name: /Arquivar/ }));
    await waitFor(() => expect(api.updateAnnouncement).toHaveBeenCalledWith("a", { archived: true }));
    fireEvent.click(within(items[2]).getByRole("button", { name: /Desarquivar/ }));
    await waitFor(() => expect(api.updateAnnouncement).toHaveBeenCalledWith("c", { archived: false }));
  });
  it("erro de permissão do servidor aparece no formulário e nada fecha", async () => {
    api.createAnnouncement.mockRejectedValue({ code: "42501" });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Novo aviso/ }));
    fireEvent.change(screen.getByLabelText("Título"), { target: { value: "x" } });
    fireEvent.change(screen.getByLabelText("Aviso"), { target: { value: "y" } });
    fireEvent.click(screen.getByRole("button", { name: "Publicar" }));
    expect(await screen.findByTestId("nv-error")).toHaveTextContent("permissão");
  });
  it("Recepção sozinha vê só o aviso de acesso e a lista nem é pedida", async () => {
    acc.admin = false; acc.roles = [{ role: "recepcao" }];
    renderPage();
    expect(await screen.findByRole("note")).toHaveTextContent("só para a equipe clínica");
    expect(api.listAnnouncements).not.toHaveBeenCalled();
  });
  it("falha ao carregar mostra tentar de novo", async () => {
    api.listAnnouncements.mockRejectedValue(new Error("x"));
    renderPage();
    expect(await screen.findByRole("button", { name: /tentar/i }, { timeout: 5000 })).toBeInTheDocument();
  });
});
