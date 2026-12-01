import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ createPatient: vi.fn(), createCareSchedule: vi.fn() }));
vi.mock("@/lib/api/patients", () => ({
  createPatient: api.createPatient, getPatient: vi.fn(), getPatientDeletionEligibility: vi.fn(), getPatientRegistrationAccess: vi.fn(),
  listPatients: vi.fn(), updatePatientRegistration: vi.fn(), deleteUnusedPatientRegistration: vi.fn(),
}));
vi.mock("@/lib/api/careSchedule", () => ({ createCareSchedule: api.createCareSchedule }));

const { useCreatePatient } = await import("./usePatients");
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);
const input = { fullName: "Bia", email: null, birthDate: null, sex: null, heightCm: null, goal: null, startWeight: null, targetWeight: null, clinicId: "c1", professionalId: "pr1", anamnese: null };

beforeEach(() => vi.clearAllMocks());

describe("cadastro de paciente cria o cronograma (E7)", () => {
  it("depois de cadastrar, cria o cronograma do novo paciente com o modelo da clínica", async () => {
    api.createPatient.mockResolvedValue("pat-9");
    api.createCareSchedule.mockResolvedValue("s1");
    const { result } = renderHook(() => useCreatePatient(), { wrapper });
    await act(async () => { result.current.mutate(input); });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBe("pat-9");
    expect(api.createCareSchedule).toHaveBeenCalledWith("pat-9", null);
  });
  it("se o cronograma falhar, o cadastro continua valendo (a ficha tem o botão Criar cronograma)", async () => {
    api.createPatient.mockResolvedValue("pat-9");
    api.createCareSchedule.mockRejectedValue(new Error("rls"));
    const { result } = renderHook(() => useCreatePatient(), { wrapper });
    await act(async () => { result.current.mutate(input); });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBe("pat-9");
  });
  it("se o cadastro falhar, não tenta criar cronograma", async () => {
    api.createPatient.mockRejectedValue(new Error("x"));
    const { result } = renderHook(() => useCreatePatient(), { wrapper });
    await act(async () => { result.current.mutate(input); });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(api.createCareSchedule).not.toHaveBeenCalled();
  });
});
