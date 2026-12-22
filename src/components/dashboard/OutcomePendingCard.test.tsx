import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const h = vi.hoisted(() => ({ data: undefined as unknown, mutate: vi.fn() }));
vi.mock("@/hooks/useOutcomes", () => ({ useOutcomes: () => ({ data: h.data, refetch: vi.fn() }) }));
vi.mock("@/hooks/useAgendaE2", () => ({ useSituationMutation: () => ({ mutate: h.mutate, isPending: false, isError: false }) }));
vi.mock("@/components/clinical/StartEncounterDialog", () => ({ StartEncounterDialog: ({ appointmentId }: { appointmentId: string }) => <div>INICIAR {appointmentId}</div> }));

import { OutcomePendingCard } from "./OutcomePendingCard";

const row = (id: string, name: string) => ({ id, patient_id: "p1", patient_name: name, starts_at: "2026-12-23T13:00:00Z" });
const view = () => render(<MemoryRouter><OutcomePendingCard clinicId="c1" /></MemoryRouter>);

beforeEach(() => { h.mutate.mockReset(); h.data = { enabled: true, outcomes: [row("a1", "Ana Teste")], records: [row("a2", "Bia Teste")] }; });

describe("Hoje: consultas para fechar (#3428)", () => {
  it("Realizada, Falta e Cancelada registram uma consulta por vez", () => {
    view();
    for (const [label, situation] of [["Realizada", "realizada"], ["Falta", "faltou"], ["Cancelada", "cancelada_profissional"]]) {
      fireEvent.click(screen.getByRole("button", { name: `${label}: Ana Teste` }));
      expect(h.mutate).toHaveBeenLastCalledWith({ id: "a1", situation }, expect.anything());
    }
  });
  it("realizada sem prontuário abre o atendimento ligado à consulta", () => {
    view();
    fireEvent.click(screen.getByRole("button", { name: "Abrir prontuário: Bia Teste" }));
    expect(screen.getByText("INICIAR a2")).toBeInTheDocument();
  });
  it("opção desligada: nada aparece", () => {
    h.data = { enabled: false, outcomes: [], records: [] };
    view();
    expect(screen.queryByTestId("outcome-pending")).toBeNull();
  });
});
