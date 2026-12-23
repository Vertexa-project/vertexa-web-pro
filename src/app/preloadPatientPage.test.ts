import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ getSession: vi.fn(), getPatient: vi.fn(), confirmed: vi.fn(), overview: vi.fn() }));
vi.mock("./patientPrefetch", () => ({ prefetchPatientOverview: h.overview }));
vi.mock("@/lib/supabase", () => ({ isSupabaseConfigured: true, supabase: { auth: { getSession: h.getSession } } }));
vi.mock("@/lib/api/patients", () => ({ getPatient: h.getPatient }));
vi.mock("@/lib/auth/profileConfirmed", () => ({ isProfileConfirmed: h.confirmed }));
vi.mock("@/pages/PatientProfilePage", () => ({ PatientProfilePage: () => null }));

import { patientIdFromPath, preloadPatientPage } from "./preloadPatientPage";
import { qk } from "@/lib/queryKeys";
import { queryClient } from "@/providers/query-client";

const ID = "cc2a636b-aec9-4132-afe7-475d293d67de";

describe("ficha aberta pelo endereço (D282)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryClient.clear();
    h.getSession.mockResolvedValue({ data: { session: { user: { id: "u1" } } } });
    h.confirmed.mockReturnValue(true);
    h.getPatient.mockResolvedValue({ id: ID });
  });

  it("só reconhece o endereço da ficha", () => {
    expect(patientIdFromPath(`/pacientes/${ID}`)).toBe(ID);
    expect(patientIdFromPath("/pacientes")).toBeNull();
    expect(patientIdFromPath(`/pacientes/${ID}/atendimento/x`)).toBeNull();
  });

  it("adianta o paciente na mesma chave que a ficha usa", async () => {
    await preloadPatientPage(`/pacientes/${ID}`);
    expect(queryClient.getQueryData(qk.patient(ID))).toEqual({ id: ID });
    expect(h.overview).toHaveBeenCalledWith(ID, null);
  });

  it("sem sessão confirmada não busca nada; recusa do banco não lança", async () => {
    h.confirmed.mockReturnValue(false);
    await preloadPatientPage(`/pacientes/${ID}`);
    expect(h.getPatient).not.toHaveBeenCalled();
    h.confirmed.mockReturnValue(true);
    h.getPatient.mockRejectedValue(new Error("negado"));
    await expect(preloadPatientPage(`/pacientes/${ID}`)).resolves.toBeUndefined();
    expect(queryClient.getQueryData(qk.patient(ID))).toBeUndefined();
    expect(h.overview).not.toHaveBeenCalled(); // sem acesso ao paciente, nada mais é lido
  });
});
