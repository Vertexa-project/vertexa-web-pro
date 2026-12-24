import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const h = vi.hoisted(() => ({
  access: { can_manage: true, is_admin: false, professional_id: "pr1", can_config_own: true } as Record<string, unknown>,
  rows: [] as unknown[], save: vi.fn(), saveNotice: vi.fn(), failSave: false, notice: "Cancelamentos com menos de 24 horas são cobrados.",
}));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { clinicId: "c1", id: "pr1" } }) }));
vi.mock("@/hooks/useAgendaOnline", () => ({ useAgendaAccess: () => ({ data: h.access, isLoading: false }), useAgendaRequests: () => ({ data: [] }) }));
vi.mock("@/hooks/useAgendaE2", () => ({
  useLocations: () => ({ data: h.rows, isLoading: false, isError: false, refetch: vi.fn() }),
  useClinicNotice: () => ({ data: h.notice, isLoading: false }),
  useLocationMutations: () => ({
    save: { isPending: false, mutate: (v: unknown, o: { onSuccess?: () => void; onError?: (e: unknown) => void }) => { h.save(v); if (h.failSave) o.onError?.({ message: "x", code: "23505" }); else o.onSuccess?.(); } },
    saveNotice: { isPending: false, mutate: (v: unknown, o: { onSuccess?: () => void }) => { h.saveNotice(v); o.onSuccess?.(); } },
  }),
}));
vi.mock("@/components/agenda/PromoKitCard", () => ({ PromoKitCard: () => null }));
vi.mock("@/components/agenda/PublicPageCard", () => ({ PublicPageCard: () => <section aria-label="Página pública de agendamento" /> }));
import { AgendaLocationsPage } from "./AgendaLocationsPage";

const loc = (o: Record<string, unknown>) => ({ id: "u1", name: "Unidade", address: null, is_telemedicine: false, online_booking: true, patient_notice: null, is_primary: false, is_active: true, ...o });
const page = () => render(<MemoryRouter initialEntries={["/agenda/locais"]}><AgendaLocationsPage /></MemoryRouter>);
beforeEach(() => {
  h.access = { can_manage: true, is_admin: false, professional_id: "pr1", can_config_own: true };
  h.rows = [loc({ id: "u0", name: "Clínica principal", is_primary: true }), loc({ id: "u1", name: "Telemedicina", is_telemedicine: true }), loc({ id: "u2", name: "Edifício Vieiralves", address: "Rua Salvador 120, Manaus", online_booking: false, patient_notice: "Estacionamento no subsolo." })];
  h.save.mockClear(); h.saveNotice.mockClear(); h.failSave = false;
});

describe("Agenda › Locais", () => {
  it("só quem opera a agenda cadastra", () => {
    h.access = { can_manage: false, is_admin: false, professional_id: "pr1", can_config_own: true };
    page();
    expect(screen.getByText(/Apenas o administrador, o gestor ou a Recepção cadastram os locais/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Novo local/ })).toBeNull();
  });
  it("lista tipo, endereço, marcação pelo app e orientações próprias", () => {
    page();
    const t = screen.getByRole("table", { name: "Locais de atendimento" });
    expect(t).toHaveTextContent("Telemedicina");
    expect(t).toHaveTextContent("Teleconsulta");
    expect(t).toHaveTextContent("Rua Salvador 120, Manaus");
    expect(t).toHaveTextContent("Principal");
    const manaus = within(t).getByText("Edifício Vieiralves").closest("tr") as HTMLElement;
    expect(manaus).toHaveTextContent("Não");
    expect(manaus).toHaveTextContent("Sim");
  });
  it("novo local presencial exige endereço; teleconsulta não", async () => {
    page();
    fireEvent.click(screen.getByRole("button", { name: /Novo local/ }));
    const dlg = await screen.findByRole("dialog", { name: "Novo local" });
    fireEvent.click(within(dlg).getByRole("button", { name: "Salvar" }));
    expect(await within(dlg).findByText("Informe o nome do local.")).toBeInTheDocument();
    fireEvent.change(within(dlg).getByLabelText("Nome do local"), { target: { value: "Consultório Rio Preto" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Salvar" }));
    expect(await within(dlg).findByText(/Informe o endereço/)).toBeInTheDocument();
    expect(h.save).not.toHaveBeenCalled();
    fireEvent.change(within(dlg).getByLabelText("Endereço"), { target: { value: "Rua Jaír Martins Mil Homens 500, São José do Rio Preto" } });
    fireEvent.click(within(dlg).getByLabelText(/O paciente pode marcar este local pelo app/));
    fireEvent.change(within(dlg).getByLabelText(/Orientações ao paciente deste local/), { target: { value: "Chegue 10 minutos antes." } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    expect(h.save.mock.calls[0][0]).toEqual({ id: null, name: "Consultório Rio Preto", address: "Rua Jaír Martins Mil Homens 500, São José do Rio Preto", telemedicine: false, online: false, notice: "Chegue 10 minutos antes.", active: true });
  });
  it("teleconsulta salva sem endereço", async () => {
    page();
    fireEvent.click(screen.getByRole("button", { name: /Novo local/ }));
    const dlg = await screen.findByRole("dialog", { name: "Novo local" });
    fireEvent.change(within(dlg).getByLabelText("Nome do local"), { target: { value: "Telemedicina 2" } });
    fireEvent.click(within(dlg).getByLabelText(/É teleconsulta/));
    fireEvent.click(within(dlg).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(h.save).toHaveBeenCalled());
    expect(h.save.mock.calls[0][0]).toMatchObject({ name: "Telemedicina 2", telemedicine: true, address: "" });
  });
  it("nome repetido: mensagem clara", async () => {
    h.failSave = true;
    page();
    fireEvent.click(screen.getByRole("button", { name: "Editar Telemedicina" }));
    const dlg = await screen.findByRole("dialog", { name: "Editar local" });
    fireEvent.click(within(dlg).getByRole("button", { name: "Salvar" }));
    expect(await within(dlg).findByRole("alert")).toHaveTextContent("Já existe um registro igual");
  });
  it("o local principal não oferece desativar", async () => {
    page();
    fireEvent.click(screen.getByRole("button", { name: "Editar Clínica principal" }));
    const dlg = await screen.findByRole("dialog", { name: "Editar local" });
    expect(within(dlg).queryByLabelText("Local ativo")).toBeNull();
    expect(dlg).toHaveTextContent("não desativado");
  });
  it("orientações da clínica: carrega o texto salvo e salva o novo", async () => {
    page();
    const box = screen.getByLabelText("Orientações ao paciente") as HTMLTextAreaElement;
    await waitFor(() => expect(box.value).toBe("Cancelamentos com menos de 24 horas são cobrados."));
    fireEvent.change(box, { target: { value: "Novo texto" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar orientações" }));
    expect(h.saveNotice).toHaveBeenCalledWith("Novo texto");
    expect(await screen.findByText("Orientações salvas.")).toBeInTheDocument();
  });
});
