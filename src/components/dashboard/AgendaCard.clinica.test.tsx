// Quadro #3428 (C17): quem vê o quê na agenda, abas do novo registro e a "Clínica inteira".
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/hooks/useClinicRooms", () => ({ useRooms: () => ({ data: [] }), useRoomBusy: () => ({ data: [] }) }));
vi.mock("@/hooks/useAppointments", () => ({ useAgenda: () => ({ items: [], isFetching: false, isError: false, googleError: false, refetch: vi.fn() }), useUpdateAppointment: () => ({ mutateAsync: vi.fn(), isError: false }) }));
vi.mock("@/hooks/useAgendaE2", () => ({ useLocations: () => ({ data: [] }), useTeleIds: () => ({ data: [] }) }));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useClinicProfessionals: () => ({ data: [] }) }));
vi.mock("@/hooks/useAgendaOnline", () => ({ useAgendaServices: () => ({ data: [] }), useAgendaPros: () => ({ data: [{ id: "a", name: "Ana" }, { id: "b", name: "Bia" }] }) }));
vi.mock("@/hooks/useAgendaQuick", () => ({ useCalendarExtras: () => ({ data: { blocks: [], reminders: [] }, isError: false }) }));
vi.mock("@/components/calendar/IntegrationsMenu", () => ({ IntegrationsMenu: () => null }));
vi.mock("@/components/agenda/WaitlistFreedDialog", () => ({ WaitlistFreedDialog: () => null }));
vi.mock("./AgendaCalendar", () => ({ default: () => <div /> }));
vi.mock("./AppointmentDialog", () => ({ AppointmentDialog: (p: { open: boolean; tabs?: React.ReactNode; defaultProfessionalId: string | null }) => (p.open ? <div data-testid="consulta" data-prof={p.defaultProfessionalId ?? ""}>{p.tabs}</div> : null) }));
vi.mock("@/components/agenda/BlockDialog", () => ({ BlockDialog: (p: { tabs?: React.ReactNode; wholeClinic: boolean }) => <div data-testid="bloqueio" data-toda={String(p.wholeClinic)}>{p.tabs}</div> }));
vi.mock("@/components/agenda/ReminderDialog", () => ({ ReminderDialog: (p: { tabs?: React.ReactNode }) => <div data-testid="lembrete">{p.tabs}</div> }));
import { AgendaCard } from "./AgendaCard";

describe("Agenda por papel", () => {
  it("profissional que não opera a agenda não tem a Clínica inteira", () => {
    render(<AgendaCard clinicId="c1" defaultProfessionalId="a" />);
    expect(screen.queryByRole("button", { name: "Clínica inteira" })).toBeNull();
  });
  it("quem opera vê uma coluna por profissional e o novo registro já vem com o da coluna", () => {
    render(<AgendaCard clinicId="c1" defaultProfessionalId="a" wholeClinic />);
    fireEvent.click(screen.getByRole("button", { name: "Clínica inteira" }));
    expect(screen.getByRole("group", { name: "Agenda de Ana" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Agenda de Bia" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Novo registro para Bia" }));
    expect(screen.getByTestId("consulta")).toHaveAttribute("data-prof", "b");
  });
  it("o novo compromisso alterna entre Consulta, Bloqueio e Lembrete", () => {
    render(<AgendaCard clinicId="c1" defaultProfessionalId="a" />);
    fireEvent.click(screen.getByRole("button", { name: "Novo compromisso" }));
    fireEvent.click(screen.getByRole("button", { name: "Bloqueio" }));
    expect(screen.getByTestId("bloqueio")).toHaveAttribute("data-toda", "false");
    expect(screen.queryByTestId("consulta")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Lembrete" }));
    expect(screen.getByTestId("lembrete")).toBeInTheDocument();
  });
});
