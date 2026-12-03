import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getExpeditionsOverview: vi.fn(), setClinicExpeditions: vi.fn(), createClinicExpedition: vi.fn(), updateClinicExpedition: vi.fn(), archiveClinicExpedition: vi.fn(), uploadExpeditionCover: vi.fn(),
}));
vi.mock("@/lib/api/expedicoesPainel", async (orig) => ({ ...(await orig<typeof import("@/lib/api/expedicoesPainel")>()), ...api }));
const acc = vi.hoisted(() => ({ admin: true, roles: [] as Array<{ role: string }> }));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { clinicId: "c1" }, isLoading: false }) }));
vi.mock("@/hooks/useFin", () => ({ useFinContext: () => ({ clinicId: "c1", access: { isAdmin: false, roles: acc.roles, can: {} }, isLoading: false }) }));
vi.mock("@/hooks/useIsClinicAdmin", () => ({ useIsClinicAdmin: () => ({ isClinicAdmin: acc.admin, isLoading: false }) }));
const { ExpedicoesListaPage } = await import("./ExpedicoesListaPage");

const EXP = (id: string, o: Record<string, unknown> = {}) => ({
  id, slug: `s-${id}`, title: `Expedição ${id}`, kind: "clinica", mode: "ambos", description: "Texto", cover_url: "/expeditions/natal.webp", window_start: "2026-12-10", window_end: "2026-12-30",
  duration_days: 21, goal_meters: 2100, season_label: null, is_active: true, status: "aberta", enrolled: 0, active: 0, locked: false, ...o,
});
const CAT = (slug: string, title: string, o: Record<string, unknown> = {}) => EXP(`cat-${slug}`, { slug, title, kind: "temporada", mode: "ambos", window_start: "2026-12-01", window_end: "2026-12-24", duration_days: 24, goal_meters: 2400, description: "Suba até o cume do Natal.", ...o });
const OVERVIEW = (o: Record<string, unknown> = {}) => ({
  enabled: true, enabled_at: "2026-12-03T10:00:00Z", is_admin: true, day_rule: "plano", day_meters: 100, min_days: 21, max_days: 30,
  clinic: [EXP("a", { enrolled: 3, active: 2, locked: true }), EXP("b", { is_active: false, status: "arquivada" })],
  catalog: [CAT("natal", "Expedição Natal"), CAT("cume-coletivo", "Cume Coletivo", { mode: "cordada", window_start: null, window_end: null, duration_days: 30, goal_meters: 8848 })], ...o,
});
const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={["/expedicoes/lista"]}><Routes><Route path="/expedicoes/lista" element={<ExpedicoesListaPage />} /></Routes></MemoryRouter></QueryClientProvider>);
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  acc.admin = true; acc.roles = [];
  for (const f of Object.values(api)) f.mockReset();
  api.getExpeditionsOverview.mockResolvedValue(OVERVIEW());
  api.setClinicExpeditions.mockResolvedValue({ enabled: false, enabled_at: null });
  api.createClinicExpedition.mockResolvedValue({ id: "n", duration_days: 21, goal_meters: 2100 });
  api.updateClinicExpedition.mockResolvedValue({ id: "a", duration_days: 21, goal_meters: 2100 });
  api.archiveClinicExpedition.mockResolvedValue({ id: "a", archived: true });
  api.uploadExpeditionCover.mockResolvedValue("https://x.supabase.co/storage/v1/object/public/expedition-covers/c1/nova.webp");
});

describe("Expedições › Expedições", () => {
  it("lista as da clínica (datas, dias, meta, inscritos, status) e as temporadas do catálogo", async () => {
    renderPage();
    const items = await screen.findAllByTestId("clinic-expedition");
    expect(api.getExpeditionsOverview).toHaveBeenCalledWith("c1");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByTestId("exp-title")).toHaveTextContent("Expedição a");
    expect(items[0]).toHaveTextContent("10/12 a 30/12 · 21 dias · meta de 2.100 m");
    expect(within(items[0]).getByTestId("exp-people")).toHaveTextContent("3 inscritos · 2 subindo agora");
    expect(within(items[0]).getByTestId("exp-status")).toHaveTextContent("Aberta");
    expect(within(items[1]).getByTestId("exp-status")).toHaveTextContent("Arquivada");
    expect(within(items[1]).getByTestId("restore")).toBeInTheDocument();
    expect(screen.getAllByTestId("catalog-expedition")).toHaveLength(2);
    expect(screen.getByText("Cume Coletivo")).toBeInTheDocument();
  });
  it("interruptor: admin liga e desliga (desligar pede confirmação)", async () => {
    api.getExpeditionsOverview.mockResolvedValue(OVERVIEW({ enabled: false }));
    renderPage();
    const sw = await screen.findByTestId("switch");
    expect(sw).toHaveAttribute("aria-checked", "false");
    expect(screen.getByTestId("switch-state")).toHaveTextContent("Desligadas");
    api.getExpeditionsOverview.mockResolvedValue(OVERVIEW({ enabled: true }));
    api.setClinicExpeditions.mockResolvedValue({ enabled: true, enabled_at: "2026-12-03T10:00:00Z" });
    fireEvent.click(sw);
    await waitFor(() => expect(api.setClinicExpeditions).toHaveBeenCalledWith("c1", true));
    expect(await screen.findByTestId("exp-note")).toHaveTextContent("Expedições ligadas");
    await waitFor(() => expect(screen.getByTestId("switch")).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(screen.getByTestId("switch"));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("As subidas e o histórico ficam guardados");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(api.setClinicExpeditions).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("switch"));
    fireEvent.click(await screen.findByTestId("switch-off-confirm"));
    await waitFor(() => expect(api.setClinicExpeditions).toHaveBeenLastCalledWith("c1", false));
  });
  it("quem não é admin vê o interruptor travado e a explicação", async () => {
    acc.admin = false;
    renderPage();
    expect(await screen.findByTestId("switch")).toBeDisabled();
    expect(screen.getByTestId("switch-note")).toHaveTextContent("Só o administrador da clínica liga ou desliga");
    expect(screen.getByTestId("new-expedition")).toBeInTheDocument();
  });
  it("Recepção/Financeiro/Estoque: aviso e nenhuma chamada ao servidor", async () => {
    acc.admin = false; acc.roles = [{ role: "recepcao" }];
    renderPage();
    expect(await screen.findByRole("note")).toHaveTextContent("só para a equipe clínica");
    expect(api.getExpeditionsOverview).not.toHaveBeenCalled();
  });
  it("Nova expedição: mostra a regra do dia, calcula dias e meta, valida e cria com os dados do formulário", async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId("new-expedition"));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByTestId("day-rule")).toHaveTextContent("pelo menos metade do que o plano");
    fill("Nome", "Verão da clínica"); fill("Início", "2099-01-01"); fill("Fim", "2099-01-21");
    expect(within(dialog).getByTestId("goal-line")).toHaveTextContent("21 dias · meta de 2.100 m");
    fill("Fim", "2099-01-10");
    fireEvent.click(within(dialog).getByTestId("form-save"));
    expect(await within(dialog).findByText(/dura de 21 a 30 dias \(esta tem 10\)/)).toBeInTheDocument();
    expect(api.createClinicExpedition).not.toHaveBeenCalled();
    fill("Fim", "2099-01-21"); fill("Como se sobe", "cordada"); fill("Texto para o paciente (opcional)", "Vinte e um dias juntos."); fill("Arte do Vertexa", "/expeditions/verao.webp");
    expect(within(dialog).getByTestId("cover-preview")).toHaveAttribute("src", "https://paciente.vertexa.app.br/expeditions/verao.webp");
    fireEvent.click(within(dialog).getByTestId("form-save"));
    await waitFor(() => expect(api.createClinicExpedition).toHaveBeenCalledWith("c1", { title: "Verão da clínica", description: "Vinte e um dias juntos.", coverUrl: "/expeditions/verao.webp", start: "2099-01-01", end: "2099-01-21", mode: "cordada" }));
    expect(await screen.findByTestId("exp-note")).toHaveTextContent("Expedição criada. Ela já aparece para os pacientes da clínica.");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(api.getExpeditionsOverview.mock.calls.length).toBeGreaterThan(1));
  });
  it("capa por imagem enviada: sobe para a pasta da clínica e usa a URL devolvida", async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId("new-expedition"));
    const dialog = await screen.findByRole("dialog");
    const file = new File(["x"], "capa.webp", { type: "image/webp" });
    fireEvent.change(within(dialog).getByTestId("cover-file"), { target: { files: [file] } });
    await waitFor(() => expect(api.uploadExpeditionCover).toHaveBeenCalledWith("c1", file));
    await waitFor(() => expect(within(dialog).getByLabelText("Ou o link da imagem")).toHaveValue("https://x.supabase.co/storage/v1/object/public/expedition-covers/c1/nova.webp"));
  });
  it("erro do servidor aparece em palavras da clínica e o formulário fica aberto", async () => {
    api.createClinicExpedition.mockRejectedValue({ hint: "COVER_INVALID" });
    renderPage();
    fireEvent.click(await screen.findByTestId("new-expedition"));
    const dialog = await screen.findByRole("dialog");
    fill("Nome", "Verão da clínica"); fill("Início", "2099-01-01"); fill("Fim", "2099-01-21");
    fireEvent.click(within(dialog).getByTestId("form-save"));
    expect(await within(dialog).findByTestId("form-error")).toHaveTextContent("A capa precisa ser um link https://");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
  it("Editar com inscritos: datas e modo travados, nome e texto seguem livres e vão ao servidor", async () => {
    renderPage();
    const [first] = await screen.findAllByTestId("clinic-expedition");
    fireEvent.click(within(first).getByTestId("edit"));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByTestId("locked-note")).toHaveTextContent("Já tem gente subindo");
    expect(screen.getByLabelText("Início")).toBeDisabled(); expect(screen.getByLabelText("Fim")).toBeDisabled(); expect(screen.getByLabelText("Como se sobe")).toBeDisabled();
    expect(screen.getByLabelText("Nome")).toHaveValue("Expedição a");
    fill("Nome", "Novo nome");
    fireEvent.click(within(dialog).getByTestId("form-save"));
    await waitFor(() => expect(api.updateClinicExpedition).toHaveBeenCalledWith("c1", "a", expect.objectContaining({ title: "Novo nome", start: "2026-12-10", end: "2026-12-30", mode: "ambos" })));
    expect(await screen.findByTestId("exp-note")).toHaveTextContent("Expedição atualizada");
  });
  it("Arquivar pede confirmação e não apaga; Restaurar volta direto", async () => {
    renderPage();
    const items = await screen.findAllByTestId("clinic-expedition");
    fireEvent.click(within(items[0]).getByTestId("archive"));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("nada é apagado");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(api.archiveClinicExpedition).not.toHaveBeenCalled();
    fireEvent.click(within(items[0]).getByTestId("archive"));
    fireEvent.click(await screen.findByTestId("archive-confirm"));
    await waitFor(() => expect(api.archiveClinicExpedition).toHaveBeenCalledWith("c1", "a", true));
    expect(await screen.findByTestId("exp-note")).toHaveTextContent("quem já sobe continua subindo");
    fireEvent.click(within(items[1]).getByTestId("restore"));
    await waitFor(() => expect(api.archiveClinicExpedition).toHaveBeenLastCalledWith("c1", "b", false));
  });
  it("Usar como base: abre o formulário com os dados da temporada e datas novas (a de cordada mantém o modo); o Cume Coletivo não tem o botão", async () => {
    renderPage();
    await screen.findAllByTestId("catalog-expedition");
    const bases = screen.getAllByTestId("use-base");
    expect(bases).toHaveLength(1);
    fireEvent.click(bases[0]);
    const dialog = await screen.findByRole("dialog");
    expect(screen.getByLabelText("Nome")).toHaveValue("Expedição Natal da clínica");
    expect(screen.getByLabelText("Texto para o paciente (opcional)")).toHaveValue("Suba até o cume do Natal.");
    expect(screen.getByLabelText("Ou o link da imagem")).toHaveValue("/expeditions/natal.webp");
    expect((screen.getByLabelText("Início") as HTMLInputElement).value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(within(dialog).getByTestId("goal-line")).toHaveTextContent("24 dias · meta de 2.400 m");
  });
  it("sem expedição própria: estado vazio com orientação; falha ao carregar: erro com tentar de novo", async () => {
    api.getExpeditionsOverview.mockResolvedValueOnce(OVERVIEW({ clinic: [] }));
    const { unmount } = renderPage();
    expect(await screen.findByTestId("exp-empty")).toHaveTextContent("ainda não criou nenhuma expedição");
    unmount();
    api.getExpeditionsOverview.mockRejectedValue(new Error("x"));
    renderPage();
    expect(await screen.findByRole("button", { name: /tentar/i }, { timeout: 4000 })).toBeInTheDocument();
  });
});
