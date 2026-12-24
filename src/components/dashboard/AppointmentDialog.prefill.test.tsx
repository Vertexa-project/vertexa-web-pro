// Botão «Agendar» do WhatsApp (Quadro #2577): /agenda?agendar=<paciente>&titulo=<texto> abre o «Novo compromisso» já preenchido.
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const h = vi.hoisted(() => ({ prefill: undefined as unknown, all: [] as unknown[] }));
vi.mock("@/hooks/useClinicRooms", () => ({ useRooms: () => ({ data: [] }), useRoomBusy: () => ({ data: [] }) }));
const search = vi.hoisted(() => vi.fn(async (_c: string, q: string) => (q === "pt9" ? [{ id: "pt9", name: "Paciente da Recepção", phone: null }] : [])));
vi.mock("@/lib/api/agendaQuick", async (orig) => ({ ...(await orig<Record<string, unknown>>()), searchAgendaPatients: search }));
vi.mock("@/hooks/useAppointments", () => ({
  useCreateAppointment: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false }), useUpdateAppointment: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false }),
  useDeleteAppointment: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false }),
}));
vi.mock("@/hooks/usePatients", () => ({ useListPatients: () => ({ data: [{ id: "pt1", profile: { full_name: "Marina Paciente" } }], isLoading: false }) }));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useClinicProfessionals: () => ({ data: [] }), useCurrentProfessional: () => ({ data: { clinicId: "c1", id: "p1" } }) }));
vi.mock("@/hooks/useAgendaOnline", () => ({ useAgendaAccess: () => ({ data: { can_manage: true, is_admin: true, professional_id: "p1", can_config_own: true } }), useAgendaRequests: () => ({ data: [] }), useAgendaServices: () => ({ data: [] }), useAgendaPros: () => ({ data: [{ id: "pr1", name: "Ana" }, { id: "pr2", name: "Bia" }] }) }));
vi.mock("@/components/dashboard/AgendaCard", () => ({ AgendaCard: (p: { prefill?: unknown }) => { h.prefill = p.prefill; h.all.push(p.prefill); return <div data-testid="calendario" />; } }));

import { AppointmentDialog } from "./AppointmentDialog";
import { AgendaPage } from "@/pages/AgendaPage";

const qc = () => new QueryClient();

describe("Agendar a partir do WhatsApp", () => {
  it("a agenda lê ?agendar= e ?titulo= e repassa ao calendário", () => {
    render(<QueryClientProvider client={qc()}><MemoryRouter initialEntries={["/agenda?agendar=pt1&titulo=Consulta%20Maria"]}><AgendaPage /></MemoryRouter></QueryClientProvider>);
    // o calendário recebe uma vez e guarda; depois o pedido sai do endereço, para recarregar não reabrir
    expect(h.all.filter(Boolean)).toEqual([{ patientId: "pt1", title: "Consulta Maria" }]);
    expect(h.prefill).toBeNull();
  });
  it("sem parâmetros nada é preenchido", () => {
    h.prefill = "x";
    render(<QueryClientProvider client={qc()}><MemoryRouter initialEntries={["/agenda"]}><AgendaPage /></MemoryRouter></QueryClientProvider>);
    expect(h.prefill).toBeNull();
  });
  it("o novo compromisso abre com o título e o paciente escolhidos", () => {
    render(<QueryClientProvider client={qc()}><AppointmentDialog open onOpenChange={() => {}} clinicId="c1" existing={null} defaultProfessionalId={null} prefill={{ patientId: "pt1", title: "Consulta · Maria" }} /></QueryClientProvider>);
    expect(screen.getByDisplayValue("Consulta · Maria")).toBeInTheDocument();
    expect(screen.getByLabelText("Paciente")).toHaveValue("Marina Paciente");
  });
  it("paciente fora da lista (Recepção) é buscado pelo código e o nome aparece (D319)", async () => {
    render(<QueryClientProvider client={qc()}><AppointmentDialog open onOpenChange={() => {}} clinicId="c1" existing={null} defaultProfessionalId={null} prefill={{ patientId: "pt9", title: null }} /></QueryClientProvider>);
    await waitFor(() => expect(screen.getByLabelText("Paciente")).toHaveValue("Paciente da Recepção"));
    expect(search).toHaveBeenCalledWith("c1", "pt9");
  });
  it("sem prefill o título começa vazio (como sempre)", () => {
    render(<QueryClientProvider client={qc()}><AppointmentDialog open onOpenChange={() => {}} clinicId="c1" existing={null} defaultProfessionalId={null} /></QueryClientProvider>);
    expect(screen.queryByDisplayValue("Consulta · Maria")).toBeNull();
  });
});
