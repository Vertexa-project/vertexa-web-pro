import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/hooks/useAppointments", () => ({
  useCreateAppointment: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false }), useUpdateAppointment: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false }),
  useDeleteAppointment: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false }),
}));
vi.mock("@/hooks/usePatients", () => ({ useListPatients: () => ({ data: [], isLoading: false }) }));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useClinicProfessionals: () => ({ data: [] }), useCurrentProfessional: () => ({ data: undefined }) }));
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
  it("compromisso do painel não tem a marca", () => { open({ origin: "painel" }); expect(screen.queryByTestId("origem-paciente")).toBeNull(); });
});
