import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const h = vi.hoisted(() => ({
  access: { can_manage: true, is_admin: false, professional_id: "pr1", can_config_own: true } as Record<string, unknown>,
  rows: [] as unknown[], loading: false, error: false,
  save: vi.fn(), remove: vi.fn(), failRemove: false, failSave: false, patients: [{ id: "p1", name: "Mariana Teste" }, { id: "p2", name: "Paciente Dois" }],
}));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { clinicId: "c1", id: "pr1" } }), useClinicProfessionals: () => ({ data: [] }) }));
vi.mock("@/hooks/useAgendaOnline", () => ({ useAgendaPros: () => ({ data: [{ id: "pr1", name: "Dra. Juliana" }, { id: "p1", name: "Dra. Juliana" }] }),
  useAgendaAccess: () => ({ data: h.access, isLoading: false }), useAgendaRequests: () => ({ data: [] }),
  useAgendaServices: () => ({ data: [{ id: "s1", name: "Consulta Clínica Médica" }, { id: "s2", name: "Consulta de Retorno" }] }),
}));
vi.mock("@/hooks/useAgendaE2", () => ({
  useLocations: () => ({ data: [{ id: "u1", name: "Telemedicina", is_telemedicine: true, is_active: true }, { id: "u2", name: "Consultório", is_telemedicine: false, is_active: true }] }),
  useWaitlist: () => ({ data: h.rows, isLoading: h.loading, isError: h.error, refetch: vi.fn() }),
  usePatientSearch: () => ({ data: h.patients, isLoading: false }),
  useWaitlistMutations: () => ({
    save: { isPending: false, mutate: (v: unknown, o: { onSuccess?: () => void; onError?: (e: unknown) => void }) => { h.save(v); if (h.failSave) o.onError?.({ message: "x", code: "23505" }); else o.onSuccess?.(); } },
    remove: { isPending: false, mutate: (v: unknown, o: { onSuccess?: () => void; onError?: (e: unknown) => void }) => { h.remove(v); if (h.failRemove) o.onError?.(new Error("WAITLIST_NOT_FOUND")); else o.onSuccess?.(); } },
    schedule: { isPending: false, mutate: vi.fn() },
  }),
}));
import { AgendaWaitlistPage } from "./AgendaWaitlistPage";

const row = (o: Record<string, unknown> = {}) => ({ id: "w1", patient_id: "p1", patient_name: "Mariana Teste", service_id: "s1", service_name: "Consulta Clínica Médica", unit_id: "u2", unit_name: "Consultório", preferred_days: [2, 4], preferred_period: "manha", note: "Prefere cedo", status: "aguardando", appointment_id: null, created_at: "2026-12-01T12:00:00Z", duration_min: 60, ...o });
const page = () => render(<MemoryRouter initialEntries={["/agenda/espera"]}><AgendaWaitlistPage /></MemoryRouter>);
beforeEach(() => {
  h.access = { can_manage: true, is_admin: false, professional_id: "pr1", can_config_own: true };
  h.rows = [row(), row({ id: "w2", patient_id: "p2", patient_name: "Paciente Dois", service_id: null, service_name: null, unit_id: null, unit_name: null, preferred_days: [], preferred_period: "qualquer", note: null })];
  h.loading = false; h.error = false; h.failRemove = false; h.failSave = false; h.save.mockClear(); h.remove.mockClear();
});

describe("Agenda › Lista de espera", () => {
  it("lista paciente, serviço, local, preferência e observação; vazios viram 'Qualquer'", () => {
    page();
    const t = screen.getByRole("table", { name: "Lista de espera" });
    expect(within(t).getByText("Mariana Teste")).toBeInTheDocument();
    expect(t).toHaveTextContent("Consulta Clínica Médica");
    expect(t).toHaveTextContent("Ter, Qui · Manhã");
    expect(t).toHaveTextContent("Prefere cedo");
    expect(t).toHaveTextContent("Qualquer dia");
    expect(screen.getAllByText("Qualquer").length).toBeGreaterThanOrEqual(2);
  });
  it("Desde usa o dia de Brasília: item criado às 21h não aparece com a data de amanhã", () => {
    h.rows = [row({ created_at: "2026-12-25T00:05:00Z" })];
    page();
    expect(screen.getByRole("table", { name: "Lista de espera" })).toHaveTextContent("24 de dez de 2026");
  });
  it("sem ninguém: mostra o vazio explicando", () => {
    h.rows = [];
    page();
    expect(screen.getByText("Ninguém na lista de espera")).toBeInTheDocument();
  });
  it("erro de carregamento tem Tentar novamente", () => {
    h.error = true;
    page();
    expect(screen.getByRole("button", { name: /Tentar novamente/ })).toBeInTheDocument();
  });
  it("Financeiro e Estoque não acessam", () => {
    h.access = { can_manage: false, is_admin: false, professional_id: "pr2", can_config_own: false };
    page();
    expect(screen.getByText("Seu perfil não acessa a lista de espera.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Colocar na lista/ })).toBeNull();
  });
  it("coloca na lista: busca o paciente, escolhe serviço, local, dias e período e salva", async () => {
    page();
    fireEvent.click(screen.getByRole("button", { name: /Colocar na lista/ }));
    const dlg = await screen.findByRole("dialog", { name: "Colocar na lista de espera" });
    fireEvent.click(within(dlg).getByRole("button", { name: "Salvar" }));
    expect(await within(dlg).findByText("Escolha o paciente.")).toBeInTheDocument();
    expect(h.save).not.toHaveBeenCalled();
    fireEvent.click(within(dlg).getByRole("button", { name: "Paciente Dois" }));
    fireEvent.change(within(dlg).getByLabelText("Serviço"), { target: { value: "s2" } });
    fireEvent.change(within(dlg).getByLabelText("Local"), { target: { value: "u1" } });
    fireEvent.click(within(dlg).getByLabelText("Terça"));
    fireEvent.click(within(dlg).getByLabelText("Quinta"));
    fireEvent.change(within(dlg).getByLabelText("Período"), { target: { value: "tarde" } });
    fireEvent.change(within(dlg).getByLabelText(/Observação/), { target: { value: "Só à tarde" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    expect(h.save.mock.calls[0][0]).toEqual({ id: null, patientId: "p2", serviceId: "s2", unitId: "u1", days: [2, 4], period: "tarde", note: "Só à tarde" });
  });
  it("já está na lista: o aviso do servidor aparece em português", async () => {
    h.failSave = true;
    page();
    fireEvent.click(screen.getByRole("button", { name: /Colocar na lista/ }));
    const dlg = await screen.findByRole("dialog", { name: "Colocar na lista de espera" });
    fireEvent.click(within(dlg).getByRole("button", { name: "Mariana Teste" }));
    fireEvent.click(within(dlg).getByRole("button", { name: "Salvar" }));
    expect(await within(dlg).findByRole("alert")).toHaveTextContent("Já existe um registro igual");
  });
  it("edita: paciente fixo, campos preenchidos, salva com o id", async () => {
    page();
    fireEvent.click(screen.getByRole("button", { name: "Editar Mariana Teste" }));
    const dlg = await screen.findByRole("dialog", { name: "Editar item da lista de espera" });
    expect(within(dlg).getByText("Mariana Teste")).toBeInTheDocument();
    expect((within(dlg).getByLabelText("Local") as HTMLSelectElement).value).toBe("u2");
    expect((within(dlg).getByLabelText("Terça") as HTMLInputElement).checked).toBe(true);
    fireEvent.change(within(dlg).getByLabelText(/Observação/), { target: { value: "Mudou" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(h.save).toHaveBeenCalled());
    expect(h.save.mock.calls[0][0]).toMatchObject({ id: "w1", patientId: null, serviceId: "s1", unitId: "u2", days: [2, 4], period: "manha", note: "Mudou" });
  });
  it("excluir pede confirmação e só apaga depois dela", async () => {
    page();
    fireEvent.click(screen.getByRole("button", { name: "Excluir Mariana Teste da lista" }));
    const dlg = await screen.findByRole("alertdialog");
    expect(dlg).toHaveTextContent("Mariana Teste sai da lista de espera de Consulta Clínica Médica (Consultório)");
    expect(h.remove).not.toHaveBeenCalled();
    fireEvent.click(within(dlg).getByRole("button", { name: "Manter na lista" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(h.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Excluir Mariana Teste da lista" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Excluir" }));
    await waitFor(() => expect(h.remove).toHaveBeenCalledWith("w1"));
  });
  it("falha ao excluir mostra o motivo e mantém a confirmação aberta", async () => {
    h.failRemove = true;
    page();
    fireEvent.click(screen.getByRole("button", { name: "Excluir Mariana Teste da lista" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Excluir" }));
    expect(await within(await screen.findByRole("alertdialog")).findByRole("alert")).toHaveTextContent("não está mais na lista");
  });
  it("item já marcado não tem botões de ação", () => {
    h.rows = [row({ status: "marcado", appointment_id: "a1" })];
    page();
    expect(screen.queryByRole("button", { name: /Editar Mariana/ })).toBeNull();
    expect(screen.getByText("Consulta marcada")).toBeInTheDocument();
  });
});
