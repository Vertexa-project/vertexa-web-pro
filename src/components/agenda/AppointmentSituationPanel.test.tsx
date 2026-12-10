import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  mutate: vi.fn(),
  result: { id: "a1", situation: "cancelada_profissional", changed: true, freed: true, waitlist: [{ id: "w1" }] } as Record<string, unknown>,
  fail: false,
  history: [{ from: null, to: "agendada", by_name: "Ana Recepção", at: "2026-12-09T12:00:00Z", note: null }, { from: "agendada", to: "confirmada", by_name: "Dra. Juliana", at: "2026-12-10T12:00:00Z", note: "Confirmou por telefone" }],
}));
vi.mock("@/hooks/useAgendaE2", () => ({
  useSituationHistory: () => ({ data: h.history }),
  useSituationMutation: () => ({
    isPending: false, variables: undefined,
    mutate: (v: unknown, o: { onSuccess?: (r: unknown) => void; onError?: (e: unknown) => void }) => { h.mutate(v); if (h.fail) o.onError?.(new Error("TOO_EARLY")); else o.onSuccess?.(h.result); },
  }),
}));
import { AppointmentSituationPanel } from "./AppointmentSituationPanel";
import type { AppointmentView } from "@/types/db";

const appt = (o: Partial<AppointmentView> = {}): AppointmentView => ({
  id: "a1", clinic_id: "c1", patient_id: "p1", professional_id: "pr1", title: "Consulta", starts_at: "2099-12-11T12:00:00Z", ends_at: "2099-12-11T13:00:00Z", notes: null, type: "consulta", status: "pendente", situation: "agendada",
  created_at: "2026-12-01T00:00:00Z", patient_name: "Mariana", professional_name: "Dra. Juliana", ...o,
});
beforeEach(() => { h.mutate.mockClear(); h.fail = false; h.result = { id: "a1", situation: "cancelada_profissional", changed: true, freed: true, waitlist: [{ id: "w1" }] }; });

describe("Situação da consulta: botões, quem/quando e lista de espera", () => {
  it("mostra a situação atual, quem mudou por último e os botões das outras (sem Faltou antes do horário)", () => {
    render(<AppointmentSituationPanel appointment={appt()} clinicId="c1" />);
    expect(screen.getByTestId("situacao")).toHaveTextContent("Agendada");
    expect(screen.getByText(/por Dra\. Juliana em/)).toBeInTheDocument();
    const grupo = screen.getByRole("group", { name: "Mudar a situação" });
    expect(grupo).toHaveTextContent("Confirmar");
    expect(grupo).toHaveTextContent("Iniciar consulta");
    expect(grupo).toHaveTextContent("Marcar como realizada");
    expect(grupo).toHaveTextContent("Cancelar (pela profissional)");
    expect(grupo).not.toHaveTextContent("Marcar falta");
    expect(grupo).not.toHaveTextContent("Voltar para agendada");
  });
  it("depois do horário aparece Marcar falta", () => {
    render(<AppointmentSituationPanel appointment={appt({ starts_at: "2020-01-01T12:00:00Z" })} clinicId="c1" />);
    expect(screen.getByRole("button", { name: "Marcar falta" })).toBeInTheDocument();
  });
  it("histórico de quem mudou e quando", () => {
    render(<AppointmentSituationPanel appointment={appt()} clinicId="c1" />);
    const hist = screen.getByRole("list", { name: "Histórico da situação" });
    expect(hist).toHaveTextContent("Agendada → Confirmada · Dra. Juliana · “Confirmou por telefone”");
    expect(hist).toHaveTextContent("Agendada · Ana Recepção");
  });
  it("cancelar manda a situação e a observação, avisa o horário liberado e entrega a lista de espera", async () => {
    const onFreed = vi.fn();
    render(<AppointmentSituationPanel appointment={appt()} clinicId="c1" onFreed={onFreed} />);
    fireEvent.change(screen.getByLabelText(/Observação da mudança/), { target: { value: "Imprevisto" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar (pela profissional)" }));
    expect(h.mutate).toHaveBeenCalledWith({ id: "a1", situation: "cancelada_profissional", note: "Imprevisto" });
    await waitFor(() => expect(screen.getByTestId("situacao")).toHaveTextContent("Cancelada pela profissional"));
    expect(screen.getByRole("status")).toHaveTextContent("Horário liberado. 1 pessoa está na lista de espera");
    expect(onFreed).toHaveBeenCalledWith([{ id: "w1" }]);
  });
  it("horário liberado sem ninguém na lista também avisa", async () => {
    h.result = { id: "a1", situation: "faltou", changed: true, freed: true, waitlist: [] };
    const onFreed = vi.fn();
    render(<AppointmentSituationPanel appointment={appt({ starts_at: "2020-01-01T12:00:00Z" })} clinicId="c1" onFreed={onFreed} />);
    fireEvent.click(screen.getByRole("button", { name: "Marcar falta" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Ninguém está na lista de espera"));
    expect(onFreed).not.toHaveBeenCalled();
  });
  it("erro do servidor aparece em português e a situação não muda", async () => {
    h.fail = true;
    render(<AppointmentSituationPanel appointment={appt()} clinicId="c1" />);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("depois do horário da consulta");
    expect(screen.getByTestId("situacao")).toHaveTextContent("Agendada");
  });
});
