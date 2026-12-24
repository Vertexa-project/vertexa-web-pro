import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ rooms: [] as unknown[], busy: [] as unknown[], saved: [] as Record<string, unknown>[] }));
vi.mock("@/hooks/useClinicRooms", () => ({ useRooms: () => ({ data: h.rooms }), useRoomBusy: (_c: string, roomId: string | null) => ({ data: roomId ? h.busy : [] }) }));
vi.mock("@/hooks/useAppointments", () => ({
  useCreateAppointment: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false }),
  useUpdateAppointment: () => ({ mutate: (v: { input: Record<string, unknown> }) => h.saved.push(v.input), reset: vi.fn(), isPending: false, isError: false }),
  useDeleteAppointment: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false }),
}));
vi.mock("@/hooks/useAgendaE2", () => ({ useLocations: () => ({ data: [{ id: "u1", name: "Matriz", is_active: true, is_telemedicine: false }] }) }));
vi.mock("@/hooks/useAgendaOnline", () => ({ useAgendaServices: () => ({ data: [] }), useAgendaPros: () => ({ data: [{ id: "pr1", name: "Ana" }] }) }));
vi.mock("@/hooks/useAgendaQuick", () => ({ useAgendaPatients: () => ({ patients: [], onSearch: vi.fn() }), useAgendaQuickMutations: () => ({ addPatient: { mutate: vi.fn(), isPending: false } }) }));
vi.mock("@/components/agenda/AppointmentSituationPanel", () => ({ AppointmentSituationPanel: () => null }));
vi.mock("@/components/agenda/AppointmentMessagesPanel", () => ({ AppointmentMessagesPanel: () => null }));
vi.mock("@/components/agenda/TeleconsultaPanel", () => ({ TeleconsultaPanel: () => null }));
import { AppointmentDialog } from "./AppointmentDialog";
import type { AppointmentView } from "@/types/db";

const base: AppointmentView = { id: "a1", clinic_id: "c1", patient_id: "p1", professional_id: "pr1", title: "Consulta", starts_at: "2026-12-28T13:00:00Z", ends_at: "2026-12-28T14:00:00Z", notes: null, type: "consulta", status: "pendente", created_at: "2026-12-01T00:00:00Z", patient_name: "Paciente Fictícia", professional_name: "Ana", unit_id: "u1" };
const open = (a: Partial<AppointmentView> = {}) => render(<AppointmentDialog open onOpenChange={() => {}} clinicId="c1" existing={{ ...base, ...a }} defaultProfessionalId={null} />);
const save = () => fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
beforeEach(() => { h.rooms = []; h.busy = []; h.saved = []; });

describe("Compromisso: sala e valor de outro profissional", () => {
  it("clínica sem sala: não mostra o campo nem manda a sala", () => {
    open();
    expect(screen.queryByLabelText("Sala (opcional)")).toBeNull();
    save();
    expect(h.saved[0]).not.toHaveProperty("roomId");
  });
  it("com sala ocupada no horário: avisa e ainda deixa salvar", () => {
    h.rooms = [{ id: "r1", unit_id: "u1", name: "Sala 1", is_active: true }];
    h.busy = [{ starts_at: "2026-12-28T13:30:00Z", ends_at: null, professional_name: "Bia" }];
    open({ room_id: "r1" });
    expect(screen.getByLabelText("Sala (opcional)")).toHaveTextContent("Sala 1");
    expect(screen.getByRole("alert")).toHaveTextContent("a sala já está ocupada");
    expect(screen.getByRole("alert")).toHaveTextContent("Bia");
    save();
    expect(h.saved[0]).toMatchObject({ roomId: "r1" });
  });
  it("valor escondido: sem os campos, e salvar não manda (não apaga o que está gravado)", () => {
    open({ money_hidden: true });
    expect(screen.queryByLabelText("Valor (R$)")).toBeNull();
    expect(screen.queryByLabelText("Pagamento")).toBeNull();
    expect(screen.getByText(/aparecem só para quem atende/)).toBeInTheDocument();
    save();
    expect(h.saved[0]).not.toHaveProperty("priceCents");
    expect(h.saved[0]).not.toHaveProperty("paymentStatus");
  });
  it("quem vê o valor continua com os campos", () => {
    open({ price_cents: 35000 });
    expect(screen.getByLabelText("Valor (R$)")).toHaveValue("350,00");
    save();
    expect(h.saved[0]).toMatchObject({ priceCents: 35000 });
  });
});
