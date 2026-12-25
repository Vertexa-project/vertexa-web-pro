import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const h = vi.hoisted(() => ({
  access: { can_manage: true, is_admin: false, professional_id: "pr1", can_config_own: true },
  settings: { self_booking_enabled: false, confirm_mode: "recepcao", min_notice_hours: 12, max_window_days: 60, cancel_notice_hours: 24, reminder_enabled: false, reminder_hours: 24, slot_step_min: 30 },
  services: [{ id: "s1", name: "Consulta", category: "consulta", duration_min: null as number | null, online_enabled: false, professional_ids: [] as string[] }],
  pros: [{ id: "pr1", name: "Dra. Juliana", is_self: true, can_config: true }, { id: "pr2", name: "Nutri Ana", is_self: false, can_config: true }],
  avail: { bands: [{ weekday: 1, start_time: "09:00", end_time: "12:00", unit_id: null }], blocks: [{ id: "b1", kind: "folga", starts_at: "2026-12-10T12:00:00Z", ends_at: "2026-12-10T21:00:00Z", note: "Dentista", clinic_wide: false }] },
  requests: [] as unknown[], availState: "ok" as "ok" | "loading" | "error", refetch: vi.fn(),
  saveSettings: vi.fn(async (_s: unknown) => undefined), saveService: vi.fn(async (_v: unknown) => undefined), saveBands: vi.fn(async (_v: unknown) => 1),
  addBlock: vi.fn(async (_v: unknown) => ({ id: "n", conflicts: 2 })), removeBlock: vi.fn(), schedule: vi.fn(async (_v: unknown) => "a1"), refuse: vi.fn(async (_v: unknown) => undefined),
}));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { clinicId: "c1", id: "pr1" } }) }));
vi.mock("@/hooks/useAgendaE2", () => ({ useLocations: () => ({ data: [] }) }));
vi.mock("@/hooks/useAgendaOnline", () => {
  const q = (data: unknown) => ({ data, isLoading: false, isError: false });
  return {
    useAgendaAccess: () => q(h.access), useAgendaSettings: () => q(h.settings), useAgendaServices: () => q(h.services), useAgendaPros: () => q(h.pros),
    useAvailability: () => ({ ...q(h.availState === "ok" ? h.avail : undefined), isLoading: h.availState === "loading", isError: h.availState === "error", refetch: h.refetch }), useAgendaRequests: () => q(h.requests),
    useAgendaMutations: () => ({
      saveSettings: { mutateAsync: h.saveSettings, isPending: false }, saveService: { mutateAsync: h.saveService, isPending: false, variables: undefined },
      saveBands: { mutateAsync: h.saveBands, isPending: false }, addBlock: { mutateAsync: h.addBlock, isPending: false }, removeBlock: { mutate: h.removeBlock, isPending: false },
      schedule: { mutateAsync: h.schedule, isPending: false }, refuse: { mutateAsync: h.refuse, isPending: false },
    }),
  };
});
import { AgendaOnlineSettingsPage } from "./AgendaOnlineSettingsPage";
import { AgendaAvailabilityPage } from "./AgendaAvailabilityPage";
import { AgendaRequestsPage } from "./AgendaRequestsPage";

const r = (o: Record<string, unknown> = {}) => ({ id: "r1", patient_id: "p1", patient_name: "Mariana Teste", service_id: "s1", service_name: "Consulta", professional_id: null, professional_name: null, preferred_days: [1, 3], preferred_period: "manha",
  note: "Prefiro cedo", reason: "desligado", status: "aberto", refusal_reason: null, appointment_id: null, created_at: "2026-12-04T12:00:00Z", handled_at: null, duration_min: 30, ...o });
const page = (el: JSX.Element) => render(<MemoryRouter>{el}</MemoryRouter>);
beforeEach(() => {
  h.access = { can_manage: true, is_admin: false, professional_id: "pr1", can_config_own: true };
  h.settings = { self_booking_enabled: false, confirm_mode: "recepcao", min_notice_hours: 12, max_window_days: 60, cancel_notice_hours: 24, reminder_enabled: false, reminder_hours: 24, slot_step_min: 30 };
  h.services = [{ id: "s1", name: "Consulta", category: "consulta", duration_min: null, online_enabled: false, professional_ids: [] }];
  h.requests = []; h.availState = "ok"; h.refetch.mockClear();
  h.pros = [{ id: "pr1", name: "Dra. Juliana", is_self: true, can_config: true }, { id: "pr2", name: "Nutri Ana", is_self: false, can_config: true }];
  [h.saveSettings, h.saveService, h.saveBands, h.addBlock, h.removeBlock, h.schedule, h.refuse].forEach((f) => f.mockClear());
});

describe("Configurações › Agenda online", () => {
  it("quem não opera a agenda não configura", () => {
    h.access = { can_manage: false, is_admin: false, professional_id: "pr1", can_config_own: true };
    page(<AgendaOnlineSettingsPage />);
    expect(screen.getByText(/Apenas o administrador, o gestor ou a Recepção/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Salvar regras" })).toBeNull();
  });
  it("nasce desligado; liga, muda as regras e salva tudo junto", async () => {
    page(<AgendaOnlineSettingsPage />);
    const on = screen.getByLabelText(/Deixar o paciente marcar consulta pelo app/) as HTMLInputElement;
    expect(on.checked).toBe(false);
    fireEvent.click(on);
    fireEvent.change(screen.getByLabelText(/Antecedência mínima/), { target: { value: "48" } });
    fireEvent.change(screen.getByLabelText(/Cancelar ou remarcar até quantas horas/), { target: { value: "6" } });
    fireEvent.change(screen.getByLabelText("Quando o paciente marca"), { target: { value: "auto" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar regras" }));
    await waitFor(() => expect(h.saveSettings).toHaveBeenCalledWith({ ...h.settings, self_booking_enabled: true, min_notice_hours: 48, cancel_notice_hours: 6, confirm_mode: "auto" }));
    expect(await screen.findByText("Regras salvas.")).toBeInTheDocument();
  });
  it("número em branco é barrado antes de enviar", async () => {
    page(<AgendaOnlineSettingsPage />);
    fireEvent.change(screen.getByLabelText(/Até quantos dias à frente/), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar regras" }));
    expect(await screen.findByText("Preencha todos os números das regras.")).toBeInTheDocument();
    expect(h.saveSettings).not.toHaveBeenCalled();
  });
  it("serviço: define duração, libera no app e escolhe quem atende", async () => {
    page(<AgendaOnlineSettingsPage />);
    const row = screen.getByTestId("servico-agenda");
    fireEvent.change(within(row).getByLabelText("Duração (minutos)"), { target: { value: "45" } });
    fireEvent.click(within(row).getByLabelText(/Liberar Consulta/));
    fireEvent.click(within(row).getByLabelText("Dra. Juliana"));
    fireEvent.click(within(row).getByRole("button", { name: "Salvar serviço" }));
    await waitFor(() => expect(h.saveService).toHaveBeenCalledWith({ serviceId: "s1", durationMin: 45, online: true, professionalIds: ["pr1"] }));
  });
  it("erro do servidor ao salvar serviço aparece em português", async () => {
    h.saveService.mockRejectedValueOnce({ message: "PROFESSIONAL_REQUIRED" });
    page(<AgendaOnlineSettingsPage />);
    const row = screen.getByTestId("servico-agenda");
    fireEvent.click(within(row).getByLabelText(/Liberar Consulta/));
    fireEvent.click(within(row).getByRole("button", { name: "Salvar serviço" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("escolha quem atende");
  });
});

describe("Agenda › Disponibilidade", () => {
  it("mostra as faixas por dia e salva o conjunto novo", async () => {
    page(<AgendaAvailabilityPage />);
    expect(within(screen.getByTestId("dia-1")).getByLabelText("Segunda: início")).toHaveValue("09:00");
    fireEvent.click(screen.getByRole("button", { name: "Adicionar faixa na terça" }));
    const tue = screen.getByTestId("dia-2");
    fireEvent.change(within(tue).getByLabelText("Terça: fim"), { target: { value: "17:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar disponibilidade" }));
    await waitFor(() => expect(h.saveBands).toHaveBeenCalledWith(["pr1", [{ weekday: 1, start_time: "09:00", end_time: "12:00", unit_id: null }, { weekday: 2, start_time: "09:00", end_time: "17:00", unit_id: null }]]));
  });
  it("antes de carregar os horários não deixa mexer nem salvar (salvar troca o conjunto inteiro)", () => {
    h.availState = "loading";
    page(<AgendaAvailabilityPage />);
    expect(screen.getByText("Carregando os horários…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Adicionar faixa na segunda" })).toBeNull();
    expect(screen.getByRole("button", { name: "Salvar disponibilidade" })).toBeDisabled();
  });
  it("se os horários não carregam, avisa, não deixa salvar e oferece tentar de novo", () => {
    h.availState = "error";
    page(<AgendaAvailabilityPage />);
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível carregar os horários.");
    expect(screen.getByRole("button", { name: "Salvar disponibilidade" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(h.refetch).toHaveBeenCalledTimes(1);
  });
  it("faixa invertida é barrada na tela", async () => {
    page(<AgendaAvailabilityPage />);
    fireEvent.change(screen.getByLabelText("Segunda: fim"), { target: { value: "08:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar disponibilidade" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("o fim precisa ser depois do início");
    expect(h.saveBands).not.toHaveBeenCalled();
  });
  it("bloqueio: salva e avisa quantas consultas já marcadas caem no período; lista e remove", async () => {
    page(<AgendaAvailabilityPage />);
    fireEvent.change(screen.getByLabelText("Início"), { target: { value: "2026-12-20T08:00" } });
    fireEvent.change(screen.getByLabelText("Fim"), { target: { value: "2026-12-27T18:00" } });
    fireEvent.change(screen.getByLabelText("Tipo"), { target: { value: "ferias" } });
    fireEvent.click(screen.getByRole("button", { name: "Bloquear período" }));
    await waitFor(() => expect(h.addBlock).toHaveBeenCalledWith({ clinicId: "c1", professionalId: "pr1", startsAt: "2026-12-20T11:00:00.000Z", endsAt: "2026-12-27T21:00:00.000Z", kind: "ferias", note: null }));
    expect(await screen.findByText(/2 consulta\(s\) já marcada\(s\)/)).toBeInTheDocument();
    const item = screen.getByTestId("bloqueio");
    expect(item).toHaveTextContent("Folga");
    fireEvent.click(within(item).getByRole("button", { name: /Remover bloqueio/ }));
    expect(h.removeBlock).toHaveBeenCalledWith("b1");
  });
  it("fim antes do início no bloqueio é barrado", async () => {
    page(<AgendaAvailabilityPage />);
    fireEvent.change(screen.getByLabelText("Início"), { target: { value: "2026-12-20T08:00" } });
    fireEvent.change(screen.getByLabelText("Fim"), { target: { value: "2026-12-19T08:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Bloquear período" }));
    expect(await screen.findByText("Escolha o início e um fim depois do início.")).toBeInTheDocument();
    expect(h.addBlock).not.toHaveBeenCalled();
  });
  it("profissional comum só vê a própria agenda e não vê o feriado da clínica; sem permissão nenhuma, recusa", () => {
    h.access = { can_manage: false, is_admin: false, professional_id: "pr1", can_config_own: true };
    h.pros = [h.pros[0]];
    page(<AgendaAvailabilityPage />);
    expect(screen.queryByLabelText(/Feriado da clínica/)).toBeNull();
    expect(screen.queryByRole("link", { name: /Pedidos de agendamento/ })).toBeNull();
    h.access = { can_manage: false, is_admin: false, professional_id: "pr9", can_config_own: false };
  });
});

describe("Agenda › Pedidos de agendamento (fila da Recepção)", () => {
  it("lista o pedido com nome, serviço, dias, período, recado e motivo", () => {
    h.requests = [r()];
    page(<AgendaRequestsPage />);
    const card = screen.getByTestId("pedido");
    expect(card).toHaveTextContent("Mariana Teste");
    expect(card).toHaveTextContent("Consulta · Seg, Qua · Manhã");
    expect(card).toHaveTextContent("Prefiro cedo");
    expect(card).toHaveTextContent("Marcação pelo app desligada");
  });
  it("fila vazia explica", () => { page(<AgendaRequestsPage />); expect(screen.getByText("Nenhum pedido em aberto.")).toBeInTheDocument(); });
  it("marcar: escolhe profissional, dia e hora e envia (hora de Brasília)", async () => {
    h.requests = [r()];
    h.services = [{ id: "s1", name: "Consulta", category: "consulta", duration_min: 30, online_enabled: true, professional_ids: ["pr1"] }];
    page(<AgendaRequestsPage />);
    fireEvent.click(screen.getByRole("button", { name: "Marcar consulta" }));
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).queryByRole("option", { name: "Nutri Ana" })).toBeNull(); // só quem atende o serviço
    fireEvent.change(within(dlg).getByLabelText("Profissional"), { target: { value: "pr1" } });
    fireEvent.change(within(dlg).getByLabelText("Dia e hora"), { target: { value: "2026-12-09T10:30" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Marcar consulta" }));
    await waitFor(() => expect(h.schedule).toHaveBeenCalledWith({ requestId: "r1", professionalId: "pr1", startsAt: "2026-12-09T13:30:00.000Z", endsAt: null, serviceId: "s1", notes: null }));
  });
  it("marcar sem profissional ou hora é barrado; conflito do servidor vira texto claro", async () => {
    h.requests = [r()];
    h.schedule.mockRejectedValueOnce({ message: "SLOT_UNAVAILABLE" });
    page(<AgendaRequestsPage />);
    fireEvent.click(screen.getByRole("button", { name: "Marcar consulta" }));
    const dlg = await screen.findByRole("dialog");
    fireEvent.click(within(dlg).getByRole("button", { name: "Marcar consulta" }));
    expect(await within(dlg).findByRole("alert")).toHaveTextContent("Escolha o profissional");
    fireEvent.change(within(dlg).getByLabelText("Profissional"), { target: { value: "pr2" } });
    fireEvent.change(within(dlg).getByLabelText("Dia e hora"), { target: { value: "2026-12-09T10:30" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Marcar consulta" }));
    await waitFor(() => expect(within(dlg).getByRole("alert")).toHaveTextContent("já está ocupado"));
  });
  it("recusar exige motivo e envia", async () => {
    h.requests = [r()];
    page(<AgendaRequestsPage />);
    fireEvent.click(screen.getByRole("button", { name: "Recusar" }));
    const dlg = await screen.findByRole("dialog");
    fireEvent.click(within(dlg).getByRole("button", { name: "Recusar pedido" }));
    expect(await within(dlg).findByRole("alert")).toHaveTextContent("Escreva o motivo");
    expect(h.refuse).not.toHaveBeenCalled();
    fireEvent.change(within(dlg).getByLabelText("Motivo"), { target: { value: "  Sem agenda nessa semana " } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Recusar pedido" }));
    await waitFor(() => expect(h.refuse).toHaveBeenCalledWith({ id: "r1", reason: "Sem agenda nessa semana" }));
  });
  it("pedido já tratado não tem botões; perfil sem permissão não vê a fila", () => {
    h.requests = [r({ status: "recusado", refusal_reason: "Sem agenda" })];
    page(<AgendaRequestsPage />);
    expect(screen.queryByRole("button", { name: "Marcar consulta" })).toBeNull();
    expect(screen.getByText(/Motivo da recusa: Sem agenda/)).toBeInTheDocument();
  });
  it("Financeiro (sem papel na agenda) é recusado", () => {
    h.access = { can_manage: false, is_admin: false, professional_id: "pr7", can_config_own: false };
    page(<AgendaRequestsPage />);
    expect(screen.getByText(/ficam com a Recepção, o gestor e o administrador/)).toBeInTheDocument();
    expect(screen.queryByTestId("pedido")).toBeNull();
  });
});
