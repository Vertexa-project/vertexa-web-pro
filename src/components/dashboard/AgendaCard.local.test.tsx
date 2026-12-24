import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const item = (id: string, title: string, unit: string | null, situation: string, status = "confirmado") => ({
  id: `internal:${id}`, source: "internal", title, starts_at: "2026-12-11T13:00:00Z", ends_at: null, all_day: false, patient_name: null, professional_name: null,
  appointmentType: "consulta", appointmentStatus: status, appointment: { id, clinic_id: "c1", title, unit_id: unit, status, situation, starts_at: "2026-12-11T13:00:00Z" },
});
const h = vi.hoisted(() => ({ items: [] as unknown[] }));
vi.mock("@/hooks/useClinicRooms", () => ({ useRooms: () => ({ data: [] }), useRoomBusy: () => ({ data: [] }) }));
vi.mock("@/hooks/useAppointments", () => ({
  useAgenda: () => ({ items: h.items, isFetching: false, isError: false, googleError: false, refetch: vi.fn() }),
  useUpdateAppointment: () => ({ mutateAsync: vi.fn(), isError: false }),
}));
vi.mock("@/hooks/useAgendaE2", () => ({
  useLocations: () => ({ data: [{ id: "u1", name: "Telemedicina", is_telemedicine: true, is_active: true }, { id: "u2", name: "Consultório", is_telemedicine: false, is_active: true }, { id: "u3", name: "Antigo", is_telemedicine: false, is_active: false }] }),
  useTeleIds: () => ({ data: [] }),
}));
vi.mock("@/hooks/useAgendaQuick", () => ({ useCalendarExtras: () => ({ data: undefined, isError: false }) }));
vi.mock("@/hooks/useAgendaOnline", () => ({ useAgendaServices: () => ({ data: [] }), useAgendaPros: () => ({ data: [{ id: "pr1", name: "Ana" }, { id: "pr2", name: "Bia" }] }) }));
vi.mock("@/components/agenda/BlockDialog", () => ({ BlockDialog: () => null }));
vi.mock("@/components/agenda/ReminderDialog", () => ({ ReminderDialog: () => null }));
vi.mock("@/components/calendar/IntegrationsMenu", () => ({ IntegrationsMenu: () => null }));
vi.mock("./AppointmentDialog", () => ({ AppointmentDialog: (p: { defaultUnitId?: string | null; defaultProfessionalId?: string | null }) => <div data-testid="dialogo" data-unit={p.defaultUnitId ?? ""} data-prof={p.defaultProfessionalId ?? ""} /> }));
vi.mock("@/components/agenda/WaitlistFreedDialog", () => ({ WaitlistFreedDialog: () => null }));
vi.mock("./AgendaCalendar", () => ({ default: (p: { items: { id: string; title: string }[] }) => <ul data-testid="cal">{p.items.map((i) => <li key={i.id}>{i.title}</li>)}</ul> }));
import { AgendaCard } from "./AgendaCard";

describe("Agenda: filtro por local e resumo por situação", () => {
  it("filtra por local, 'sem local' e volta para todos; locais inativos não entram na lista", async () => {
    h.items = [item("a", "Consulta online", "u1", "confirmada"), item("b", "Consulta consultório", "u2", "agendada", "pendente"), item("c", "Consulta sem local", null, "faltou")];
    render(<AgendaCard clinicId="c1" defaultProfessionalId="pr1" wholeClinic />);
    const sel = screen.getByLabelText("Filtrar por local") as HTMLSelectElement;
    expect(Array.from(sel.options).map((o) => o.textContent)).toEqual(["Todos os locais", "Telemedicina (online)", "Consultório", "Sem local"]);
    expect(await screen.findAllByRole("listitem")).toHaveLength(3);
    fireEvent.change(sel, { target: { value: "u1" } });
    expect(screen.getByTestId("cal")).toHaveTextContent("Consulta online");
    expect(screen.getByTestId("cal")).not.toHaveTextContent("Consulta consultório");
    expect(screen.getByTestId("dialogo")).toHaveAttribute("data-unit", "u1");
    fireEvent.change(sel, { target: { value: "sem" } });
    expect(screen.getByTestId("cal")).toHaveTextContent("Consulta sem local");
    expect(screen.getByTestId("cal")).not.toHaveTextContent("Consulta online");
    fireEvent.change(sel, { target: { value: "todos" } });
    expect(screen.getByTestId("cal").children).toHaveLength(3);
  });
  it("o resumo conta por situação e a legenda lista as sete", () => {
    h.items = [item("a", "A", "u1", "confirmada"), item("b", "B", "u2", "agendada", "pendente"), item("c", "C", null, "faltou"), item("d", "D", null, "cancelada_paciente", "desmarcado")];
    render(<AgendaCard clinicId="c1" defaultProfessionalId="pr1" wholeClinic />);
    expect(screen.getByText(/4 compromissos · 1 agendada · 1 confirmada · 1 faltou · 1 cancelada pelo paciente/)).toBeInTheDocument();
    const legenda = screen.getByText("Situação da consulta:").parentElement as HTMLElement;
    for (const t of ["Agendada", "Confirmada", "Em consulta", "Realizada", "Faltou", "Cancelada pela profissional", "Cancelada pelo paciente"]) expect(legenda).toHaveTextContent(t);
  });
  it("filtra por profissional, soma com o local, e o novo compromisso já vem com quem está no filtro", async () => {
    const of = (i: ReturnType<typeof item>, professional_id: string | null) => ({ ...i, appointment: { ...i.appointment, professional_id } });
    h.items = [of(item("a", "Da Ana", "u1", "agendada"), "pr1"), of(item("b", "Da Bia", "u1", "agendada"), "pr2"), of(item("c", "Da Bia no consultório", "u2", "agendada"), "pr2"), of(item("d", "De ninguém", null, "agendada"), null)];
    render(<AgendaCard clinicId="c1" defaultProfessionalId="pr1" wholeClinic />);
    const titles = () => Array.from(screen.getByTestId("cal").children).map((e) => e.textContent);
    await screen.findByTestId("cal");
    const prof = screen.getByLabelText("Filtrar por profissional");
    fireEvent.change(prof, { target: { value: "pr2" } });
    expect(titles()).toEqual(["Da Bia", "Da Bia no consultório"]);
    expect(screen.getByTestId("dialogo")).toHaveAttribute("data-prof", "pr2");
    fireEvent.change(screen.getByLabelText("Filtrar por local"), { target: { value: "u2" } });
    expect(titles()).toEqual(["Da Bia no consultório"]);
    fireEvent.change(screen.getByLabelText("Filtrar por local"), { target: { value: "todos" } });
    fireEvent.change(prof, { target: { value: "sem" } });
    expect(titles()).toEqual(["De ninguém"]);
    expect(screen.getByTestId("dialogo")).toHaveAttribute("data-prof", "pr1");
  });
  it("profissional comum começa só nas próprias consultas e pode abrir as de pacientes compartilhados", async () => {
    const of = (i: ReturnType<typeof item>, professional_id: string) => ({ ...i, appointment: { ...i.appointment, professional_id } });
    h.items = [of(item("a", "Minha", "u1", "agendada"), "pr1"), of(item("b", "Da colega", "u1", "agendada"), "pr2")];
    render(<AgendaCard clinicId="c1" defaultProfessionalId="pr1" />);
    const prof = screen.getByLabelText("Filtrar por profissional") as HTMLSelectElement;
    expect(Array.from(prof.options).map((o) => o.textContent)).toEqual(["Só as minhas consultas", "Minhas e de pacientes compartilhados"]);
    expect(await screen.findAllByRole("listitem")).toHaveLength(1);
    fireEvent.change(prof, { target: { value: "todos" } });
    expect(screen.getByTestId("cal").children).toHaveLength(2);
    expect(screen.queryByLabelText("Filtrar por sala")).toBeNull(); // clínica sem sala
  });
});
