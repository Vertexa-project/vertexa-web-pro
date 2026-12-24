import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/hooks/useClinicRooms", () => ({ useRooms: () => ({ data: [] }), useRoomBusy: () => ({ data: [] }) }));
vi.mock("@/hooks/useAppointments", () => ({
  useCreateAppointment: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false }), useUpdateAppointment: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false }),
  useDeleteAppointment: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false }),
}));
vi.mock("@/hooks/usePatients", () => ({ useListPatients: () => ({ data: [], isLoading: false }) }));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useClinicProfessionals: () => ({ data: [] }), useCurrentProfessional: () => ({ data: undefined }) }));
vi.mock("@/hooks/useAgendaE2", () => ({ useLocations: () => ({ data: [] }), useSituationHistory: () => ({ data: [] }), useSituationMutation: () => ({ mutate: vi.fn(), isPending: false, variables: undefined }), usePatientSearch: () => ({ data: [] }) }));
vi.mock("@/hooks/useAgendaOnline", () => ({ useAgendaServices: () => ({ data: [] }), useAgendaPros: () => ({ data: [{ id: "pr1", name: "Ana" }, { id: "pr2", name: "Bia" }] }) }));
vi.mock("@/hooks/usePublicBooking", () => ({
  usePublicRequest: () => ({ data: { id: "r1", name: "Maria da Silva", phone: "(11) 98888-7777", email: "maria@exemplo.com", birth_date: "1990-05-17", status: "novo", linked_existing: false, patient_id: null, patient_name: null, created_at: "2026-12-10T12:00:00Z" }, isLoading: false }),
  usePublicRequestMutation: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/components/agenda/AppointmentMessagesPanel", () => ({ AppointmentMessagesPanel: (p: { appointmentId: string }) => <div data-testid="mensagens-mock" data-id={p.appointmentId} /> }));
vi.mock("@/components/agenda/TeleconsultaPanel", () => ({ TeleconsultaPanel: (p: { online: boolean }) => <div data-testid="tele-mock" data-online={String(p.online)} /> }));
vi.mock("@/hooks/useAgendaQuick", () => ({ useAgendaPatients: () => ({ patients: [], onSearch: vi.fn() }), useAgendaQuickMutations: () => ({ addPatient: { mutate: vi.fn(), isPending: false } }) }));
import { AppointmentDialog } from "./AppointmentDialog";
import type { AppointmentView } from "@/types/db";

const base: AppointmentView = { id: "a1", clinic_id: "c1", patient_id: "p1", professional_id: "pr1", title: "Consulta", starts_at: "2026-12-08T13:00:00Z", ends_at: "2026-12-08T13:30:00Z", notes: null, type: "consulta", status: "pendente", created_at: "2026-12-01T00:00:00Z", patient_name: "Mariana", professional_name: "Dra." };
const open = (a: Partial<AppointmentView>) => render(<QueryClientProvider client={new QueryClient()}><AppointmentDialog open onOpenChange={() => {}} clinicId="c1" existing={{ ...base, ...a }} defaultProfessionalId={null} initialStart={null} /></QueryClientProvider>);

describe("Compromisso: marca de quem marcou", () => {
  it("marcada pelo paciente e com presença confirmada", () => {
    open({ origin: "paciente", patient_confirmed_at: "2026-12-06T10:00:00Z" });
    expect(screen.getByTestId("origem-paciente")).toHaveTextContent("Marcada pelo paciente no app. Presença confirmada pelo paciente.");
  });
  it("marcada pela Recepção a pedido do paciente", () => { open({ origin: "pedido" }); expect(screen.getByTestId("origem-paciente")).toHaveTextContent("a pedido do paciente"); });
  it("consulta importada da Doctoralia não diz que a Recepção marcou", () => {
    open({ origin: "importacao" });
    expect(screen.getByTestId("origem-paciente")).toHaveTextContent("Importada da Doctoralia.");
    expect(screen.getByTestId("origem-paciente")).not.toHaveTextContent("Recepção");
  });
  it("agendada pela página pública: marca em texto e dados de quem pediu para a Recepção", () => {
    open({ origin: "pagina_publica", patient_id: null });
    expect(screen.getByTestId("origem-paciente")).toHaveTextContent("Agendada pela página pública da clínica.");
    expect(screen.getByTestId("solicitante-pagina")).toHaveTextContent("Maria da Silva");
    expect(screen.getByTestId("solicitante-pagina")).toHaveTextContent("(11) 98888-7777");
  });
  it("compromisso do painel não tem a marca", () => { open({ origin: "painel" }); expect(screen.queryByTestId("origem-paciente")).toBeNull(); });
});

describe("Compromisso: aceite das orientações e situação", () => {
  it("mostra quando o paciente aceitou as orientações e o texto aceito", () => {
    open({ origin: "paciente", notice_accepted_at: "2026-12-06T10:00:00Z", notice_accepted_text: "Cancelamentos com menos de 24 horas são cobrados." });
    expect(screen.getByTestId("aceite-orientacoes")).toHaveTextContent("O paciente leu e aceitou as orientações em");
    expect(screen.getByTestId("aceite-orientacoes")).toHaveTextContent("Cancelamentos com menos de 24 horas são cobrados.");
  });
  it("sem aceite registrado, nada aparece", () => { open({ origin: "painel" }); expect(screen.queryByTestId("aceite-orientacoes")).toBeNull(); });
  it("compromisso existente mostra o painel de situação (botões); novo escolhe só agendada ou confirmada", () => {
    const { unmount } = open({ situation: "confirmada" });
    expect(screen.getByTestId("painel-situacao")).toBeInTheDocument();
    expect(screen.queryByLabelText("Situação")).toBeNull();
    unmount();
    render(<QueryClientProvider client={new QueryClient()}><AppointmentDialog open onOpenChange={() => {}} clinicId="c1" existing={null} defaultProfessionalId={null} /></QueryClientProvider>);
    expect(screen.queryByTestId("painel-situacao")).toBeNull();
    expect(screen.getByLabelText("Situação")).toBeInTheDocument();
    expect(screen.getByLabelText("Local")).toBeInTheDocument();
  });
});

describe("Compromisso: teleconsulta no diálogo", () => {
  it("compromisso existente mostra o painel da teleconsulta acima da situação", () => {
    render(<AppointmentDialog open onOpenChange={() => {}} clinicId="c1" existing={{ id: "a1", clinic_id: "c1", patient_id: "p1", professional_id: "pr1", title: "Consulta", starts_at: "2099-12-11T12:00:00Z", ends_at: "2099-12-11T13:00:00Z", notes: null, type: "consulta", status: "pendente", situation: "agendada", created_at: "2026-12-01T00:00:00Z", patient_name: "M", professional_name: "D", unit_id: null } as never} defaultProfessionalId={null} />);
    expect(screen.getByTestId("tele-mock")).toBeInTheDocument();
    expect(screen.getByTestId("painel-situacao")).toBeInTheDocument();
  });
  it("compromisso existente mostra as mensagens ao paciente (histórico e Mensagem rápida) depois da situação; o novo não", () => {
    const { unmount } = render(<AppointmentDialog open onOpenChange={() => {}} clinicId="c1" existing={{ id: "a1", clinic_id: "c1", patient_id: "p1", professional_id: "pr1", title: "Consulta", starts_at: "2099-12-11T12:00:00Z", ends_at: "2099-12-11T13:00:00Z", notes: null, type: "consulta", status: "pendente", situation: "agendada", created_at: "2026-12-01T00:00:00Z", patient_name: "M", professional_name: "D", unit_id: null } as never} defaultProfessionalId={null} />);
    expect(screen.getByTestId("mensagens-mock")).toHaveAttribute("data-id", "a1");
    expect(screen.getByTestId("painel-situacao").compareDocumentPosition(screen.getByTestId("mensagens-mock")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();
    render(<AppointmentDialog open onOpenChange={() => {}} clinicId="c1" existing={null} defaultProfessionalId={null} />);
    expect(screen.queryByTestId("mensagens-mock")).toBeNull();
  });
  it("compromisso novo não mostra teleconsulta", () => {
    render(<AppointmentDialog open onOpenChange={() => {}} clinicId="c1" existing={null} defaultProfessionalId={null} />);
    expect(screen.queryByTestId("tele-mock")).toBeNull();
  });
});
