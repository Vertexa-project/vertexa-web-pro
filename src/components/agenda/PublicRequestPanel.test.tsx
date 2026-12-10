import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ req: null as Record<string, unknown> | null, mutate: vi.fn(), patients: [] as { id: string; name: string }[] }));
vi.mock("@/hooks/usePublicBooking", () => ({
  usePublicRequest: () => ({ data: h.req, isLoading: false }),
  usePublicRequestMutation: () => ({ isPending: false, mutate: (v: unknown, o: { onSuccess?: () => void }) => { h.mutate(v); o.onSuccess?.(); } }),
}));
vi.mock("@/hooks/useAgendaE2", () => ({ usePatientSearch: () => ({ data: h.patients }) }));
import { PublicRequestPanel } from "./PublicRequestPanel";

const req = (o: Record<string, unknown> = {}) => ({ id: "r1", name: "Maria da Silva", phone: "(11) 98888-7777", email: "maria@exemplo.com", birth_date: "1990-05-17", status: "novo", linked_existing: false, patient_id: null, patient_name: null, created_at: "2026-12-10T12:00:00Z", ...o });
beforeEach(() => { h.req = req(); h.mutate.mockClear(); h.patients = []; });

describe("Consulta agendada pela página (Agenda)", () => {
  it("mostra a marca e os dados de quem pediu para a Recepção", () => {
    render(<PublicRequestPanel appointmentId="a1" clinicId="c1" />);
    expect(screen.getByText("Agendado pela página")).toBeInTheDocument();
    expect(screen.getByText("Falta cadastrar")).toBeInTheDocument();
    for (const t of ["Maria da Silva", "(11) 98888-7777", "maria@exemplo.com", "17/05/1990"]) expect(screen.getByText(t)).toBeInTheDocument();
  });
  it("marca como cadastrado e pode descartar", () => {
    render(<PublicRequestPanel appointmentId="a1" clinicId="c1" />);
    fireEvent.click(screen.getByRole("button", { name: "Marcar como cadastrado" }));
    expect(h.mutate).toHaveBeenLastCalledWith({ status: "cadastrado", patientId: null });
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));
    expect(h.mutate).toHaveBeenLastCalledWith({ status: "descartado", patientId: null });
  });
  it("liga a um paciente existente buscando pelo nome", () => {
    h.patients = [{ id: "p9", name: "Maria Souza da Silva" }];
    render(<PublicRequestPanel appointmentId="a1" clinicId="c1" />);
    fireEvent.change(screen.getByLabelText("Ligar a um paciente existente"), { target: { value: "Maria" } });
    fireEvent.click(screen.getByRole("button", { name: "Ligar a Maria Souza da Silva" }));
    expect(h.mutate).toHaveBeenCalledWith({ status: "cadastrado", patientId: "p9" });
    expect(screen.getByRole("status")).toHaveTextContent("Ligado a Maria Souza da Silva.");
  });
  it("quando já era paciente, mostra quem e não oferece ligar de novo", () => {
    h.req = req({ status: "cadastrado", linked_existing: true, patient_id: "p1", patient_name: "Mariana Teste" });
    render(<PublicRequestPanel appointmentId="a1" clinicId="c1" />);
    expect(screen.getByText(/Já era paciente da clínica/)).toBeInTheDocument();
    expect(screen.getByText("Mariana Teste")).toBeInTheDocument();
    expect(screen.queryByLabelText("Ligar a um paciente existente")).toBeNull();
    expect(screen.queryByRole("button", { name: "Marcar como cadastrado" })).toBeNull();
  });
  it("sem solicitante (consulta de outra origem) não mostra nada", () => {
    h.req = null;
    const { container } = render(<PublicRequestPanel appointmentId="a1" clinicId="c1" />);
    expect(container).toBeEmptyDOMElement();
  });
});
