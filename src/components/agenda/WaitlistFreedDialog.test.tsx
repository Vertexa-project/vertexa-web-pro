import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const h = vi.hoisted(() => ({ schedule: vi.fn(), fail: false }));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useClinicProfessionals: () => ({ data: [{ id: "pr1", fullName: "Dra. Juliana", type: "medico" }, { id: "pr2", fullName: "Nutri Ana", type: "nutricionista" }] }) }));
vi.mock("@/hooks/useAgendaE2", () => ({
  useWaitlistMutations: () => ({ schedule: { isPending: false, mutate: (v: unknown, o: { onSuccess?: () => void; onError?: (e: unknown) => void }) => { h.schedule(v); if (h.fail) o.onError?.(new Error("SLOT_UNAVAILABLE")); else o.onSuccess?.(); } } }),
}));
import { WaitlistFreedDialog } from "./WaitlistFreedDialog";
import type { WaitlistEntry } from "@/lib/domain/agendaE2";
import type { AppointmentView } from "@/types/db";

const freed = { id: "a1", clinic_id: "c1", patient_id: "p9", professional_id: "pr1", title: "Consulta Clínica Médica", starts_at: "2099-12-11T13:00:00Z", ends_at: "2099-12-11T14:00:00Z", notes: null, type: "consulta", status: "desmarcado", created_at: "x", patient_name: null, professional_name: null } as AppointmentView;
const e = (o: Partial<WaitlistEntry>): WaitlistEntry => ({ id: "w1", patient_id: "p1", patient_name: "Mariana Teste", service_id: "s1", service_name: "Consulta Clínica Médica", unit_id: "u1", unit_name: "Consultório", preferred_days: [4], preferred_period: "manha", note: "Prefere cedo", status: "aguardando", appointment_id: null, created_at: "2026-12-01T00:00:00Z", duration_min: 60, fits: true, ...o });
beforeEach(() => { h.schedule.mockClear(); h.fail = false; });

describe("Horário liberado: lista de espera", () => {
  it("lista quem espera com serviço, local, preferência, observação e quem combina com o horário", () => {
    render(<WaitlistFreedDialog clinicId="c1" freed={freed} entries={[e({}), e({ id: "w2", patient_name: "Outro Paciente", fits: false, note: null, preferred_days: [] })]} defaultProfessionalId="pr1" onClose={() => {}} />);
    const itens = screen.getAllByTestId("item-espera");
    expect(itens).toHaveLength(2);
    expect(itens[0]).toHaveTextContent("Mariana Teste");
    expect(itens[0]).toHaveTextContent("Combina com o horário");
    expect(itens[0]).toHaveTextContent("Consulta Clínica Médica · Consultório · Qui · Manhã");
    expect(itens[0]).toHaveTextContent("Prefere cedo");
    expect(itens[1]).not.toHaveTextContent("Combina com o horário");
  });
  it("sem ninguém na lista, nada abre", () => {
    render(<WaitlistFreedDialog clinicId="c1" freed={freed} entries={[]} defaultProfessionalId={null} onClose={() => {}} />);
    expect(screen.queryByText(/Horário liberado/)).toBeNull();
  });
  it("Marcar abre o formulário com o profissional da consulta liberada e manda marcar o horário digitado", async () => {
    render(<WaitlistFreedDialog clinicId="c1" freed={{ ...freed, starts_at: "2099-12-11T13:00:00Z" }} entries={[e({})]} defaultProfessionalId={null} onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Marcar Mariana Teste" }));
    const dlg = await screen.findByRole("dialog", { name: "Marcar consulta" });
    expect((within(dlg).getByLabelText("Profissional") as HTMLSelectElement).value).toBe("pr1");
    expect((within(dlg).getByLabelText("Dia e hora") as HTMLInputElement).value).toBe("2099-12-11T10:00");
    fireEvent.click(within(dlg).getByRole("button", { name: "Marcar consulta" }));
    await waitFor(() => expect(h.schedule).toHaveBeenCalledTimes(1));
    expect(h.schedule.mock.calls[0][0]).toMatchObject({ id: "w1", professionalId: "pr1", startsAt: "2099-12-11T13:00:00.000Z" });
    await waitFor(() => expect(screen.getByRole("button", { name: "Marcar Mariana Teste" })).toHaveTextContent("Marcada"));
  });
  it("horário ocupado: mostra o erro e continua aberto", async () => {
    h.fail = true;
    render(<WaitlistFreedDialog clinicId="c1" freed={freed} entries={[e({})]} defaultProfessionalId="pr1" onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Marcar Mariana Teste" }));
    const dlg = await screen.findByRole("dialog", { name: "Marcar consulta" });
    fireEvent.click(within(dlg).getByRole("button", { name: "Marcar consulta" }));
    expect(await within(dlg).findByRole("alert")).toHaveTextContent("já está ocupado");
  });
  it("sem profissional ou sem hora, pede antes de enviar", async () => {
    render(<WaitlistFreedDialog clinicId="c1" freed={{ ...freed, professional_id: null, starts_at: "2020-01-01T13:00:00Z" }} entries={[e({})]} defaultProfessionalId={null} onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Marcar Mariana Teste" }));
    const dlg = await screen.findByRole("dialog", { name: "Marcar consulta" });
    fireEvent.click(within(dlg).getByRole("button", { name: "Marcar consulta" }));
    expect(await within(dlg).findByText("Escolha quem atende.")).toBeInTheDocument();
    expect(within(dlg).getByText("Informe o dia e a hora.")).toBeInTheDocument();
    expect(h.schedule).not.toHaveBeenCalled();
  });
});
