import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** Achados D269/D270: a Recepção via "Nenhum paciente ainda" e "Paciente não encontrado", e chamava função só do admin. */
const state = vi.hoisted(() => ({ roles: [{ role: "recepcao" }] as { role: string }[], admin: false, usage: vi.fn() }));
const access = () => ({ isAdmin: state.admin, roles: state.roles, can: {} });
vi.mock("@/hooks/useFin", () => ({
  useFinAccess: () => ({ access: access(), isLoading: false }),
  useFinContext: () => ({ clinicId: "c1", access: access(), isLoading: false }),
}));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { id: "pr-1", clinicId: "c1" }, isLoading: false }) }));
vi.mock("@/hooks/useIsClinicAdmin", () => ({ useIsClinicAdmin: () => ({ isClinicAdmin: state.admin, isLoading: false, isError: false }) }));
vi.mock("@/hooks/usePatients", () => ({ useListPatients: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/usePatientTeam", () => ({ usePatientsWithoutActiveProfessional: () => ({ data: [] }) }));
vi.mock("@/components/patient/PatientCreateDialog", () => ({ PatientCreateDialog: () => null }));
vi.mock("@/hooks/useBillingCommercial", () => ({
  useClinicCommercialUsage: (_clinic: unknown, enabled: boolean) => {
    state.usage(enabled);
    return { data: null };
  },
}));

const { PatientsPage } = await import("./PatientsPage");
const { PatientUnavailable } = await import("./PatientUnavailable");
const list = () => render(<MemoryRouter><PatientsPage /></MemoryRouter>);

describe("Recepção · Pacientes", () => {
  beforeEach(() => {
    state.roles = [{ role: "recepcao" }];
    state.admin = false;
    state.usage.mockClear();
  });

  it("diz que o perfil não acessa, em vez de 'Nenhum paciente ainda', e não chama a função do admin", () => {
    list();
    expect(screen.getByText("Seu perfil não acessa a lista de pacientes")).toBeTruthy();
    expect(screen.queryByText("Nenhum paciente ainda")).toBeNull();
    expect(state.usage).not.toHaveBeenCalledWith(true);
  });

  it("admin sem pacientes continua vendo o convite para cadastrar, e consulta o uso do plano", () => {
    state.admin = true;
    list();
    expect(screen.getByText("Nenhum paciente ainda")).toBeTruthy();
    expect(state.usage).toHaveBeenCalledWith(true);
  });

  it("ficha: perfil sem acesso é dito como tal; profissional segue com 'não encontrado'", () => {
    const back = vi.fn();
    const view = render(<PatientUnavailable onBack={back} />);
    expect(screen.getByText("Seu perfil não acessa esta ficha")).toBeTruthy();
    // D280 e D283: o botão não diz "Tentar novamente" nem leva à lista, que este perfil também não acessa.
    screen.getByRole("button", { name: "Voltar para Hoje" }).click();
    expect(back).toHaveBeenCalledWith("/");
    expect(screen.queryByText("Tentar novamente")).toBeNull();
    view.unmount();
    state.roles = [];
    render(<PatientUnavailable onBack={back} />);
    expect(screen.getByText("Paciente não encontrado")).toBeTruthy();
    screen.getByRole("button", { name: "Voltar para Pacientes" }).click();
    expect(back).toHaveBeenLastCalledWith("/pacientes");
  });
});
