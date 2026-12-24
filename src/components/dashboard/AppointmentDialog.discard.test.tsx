import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ status: "novo" as string }));
vi.mock("@/hooks/useClinicRooms", () => ({ useRooms: () => ({ data: [] }), useRoomBusy: () => ({ data: [] }) }));
vi.mock("@/hooks/useAppointments", () => ({
  useCreateAppointment: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false }), useUpdateAppointment: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false }),
  useDeleteAppointment: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false }),
}));
vi.mock("@/hooks/usePatients", () => ({ useListPatients: () => ({ data: [], isLoading: false }) }));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useClinicProfessionals: () => ({ data: [] }), useCurrentProfessional: () => ({ data: undefined }) }));
vi.mock("@/hooks/useAgendaE2", () => ({ useLocations: () => ({ data: [] }), useSituationHistory: () => ({ data: [] }), useSituationMutation: () => ({ mutate: vi.fn(), isPending: false, variables: undefined }), usePatientSearch: () => ({ data: [] }) }));
vi.mock("@/hooks/usePublicBooking", () => ({
  usePublicRequest: () => ({ data: { id: "r1", name: "Maria da Silva", phone: "(11) 98888-7777", email: "m@e.com", birth_date: "1990-05-17", status: h.status, linked_existing: false, patient_id: null, patient_name: null, created_at: "2026-12-10T12:00:00Z" }, isLoading: false }),
  usePublicRequestMutation: () => ({ isPending: false, mutate: (v: { status: string }, o: { onSuccess?: () => void }) => { h.status = v.status; o.onSuccess?.(); } }),
}));
vi.mock("@/components/agenda/TeleconsultaPanel", () => ({ TeleconsultaPanel: () => <div /> }));
import { AppointmentDialog } from "./AppointmentDialog";

const appt = { id: "a1", clinic_id: "c1", patient_id: null, professional_id: "pr1", title: "Consulta", starts_at: "2099-12-11T12:00:00Z", ends_at: "2099-12-11T13:00:00Z", notes: null, type: "consulta", status: "pendente", situation: "agendada", origin: "pagina_publica", created_at: "2026-12-01T00:00:00Z", patient_name: null, professional_name: "D", unit_id: null };

describe("Descartar o pedido da página, dentro do modal da consulta", () => {
  beforeEach(() => { h.status = "novo"; });
  it("a situação vira cancelada na hora e o texto do descarte aparece uma vez só", () => {
    render(<QueryClientProvider client={new QueryClient()}><AppointmentDialog open onOpenChange={() => {}} clinicId="c1" existing={appt as never} defaultProfessionalId={null} /></QueryClientProvider>);
    const painel = screen.getByTestId("painel-situacao");
    expect(painel).toHaveTextContent("Agendada");
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));
    fireEvent.click(screen.getByRole("button", { name: "Descartar e cancelar a consulta" }));
    expect(within(screen.getByTestId("painel-situacao")).queryByText("Agendada")).toBeNull();
    expect(screen.getByTestId("painel-situacao")).toHaveTextContent(/Cancelada/i);
    expect(screen.getAllByText(/Pedido descartado\./)).toHaveLength(1);
  });
});
