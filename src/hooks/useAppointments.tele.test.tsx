import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("@/lib/api/appointments", () => ({ createAppointment: vi.fn().mockResolvedValue({ id: "a1" }), updateAppointment: vi.fn().mockResolvedValue({ id: "a1" }), deleteAppointment: vi.fn(), listAppointments: vi.fn() }));
vi.mock("@/lib/api/calendar", () => ({ listCalendarEvents: vi.fn() }));
vi.mock("@/lib/api/agendaOnline", () => ({ listAgendaViaRpc: vi.fn() }));
vi.mock("@/hooks/useCalendarConnection", () => ({ useCalendarConnection: () => ({ data: null }) }));
import { useCreateAppointment, useUpdateAppointment } from "./useAppointments";

function setup() {
  const qc = new QueryClient();
  const spy = vi.spyOn(qc, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return { spy, wrapper };
}
const keys = (spy: ReturnType<typeof setup>["spy"]) => spy.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey));
const input = { clinicId: "c1", title: "t", startsAt: "2026-12-11T10:00:00Z", endsAt: null, patientId: null, professionalId: null, notes: null, type: "consulta" as const };

describe("Criar ou editar consulta relê a agenda e as marcas de teleconsulta", () => {
  it("criar", async () => {
    const { spy, wrapper } = setup();
    const { result } = renderHook(() => useCreateAppointment("c1"), { wrapper });
    result.current.mutate(input as never);
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(keys(spy)).toEqual(expect.arrayContaining([JSON.stringify(["appointments", "c1"]), JSON.stringify(["agendaE2", "c1", "teleIds"]), JSON.stringify(["agendaE2", "tele"])]));
  });
  it("editar", async () => {
    const { spy, wrapper } = setup();
    const { result } = renderHook(() => useUpdateAppointment("c1"), { wrapper });
    result.current.mutate({ id: "a1", input: input as never });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(keys(spy)).toEqual(expect.arrayContaining([JSON.stringify(["agendaE2", "c1", "teleIds"]), JSON.stringify(["agendaE2", "tele"]), JSON.stringify(["agendaMessages", "history"])]));
  });
});
