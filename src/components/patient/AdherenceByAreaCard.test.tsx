import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const m = vi.hoisted(() => ({ get: vi.fn().mockResolvedValue([]) }));
vi.mock("@/lib/api/adherenceAreas", () => ({ getPatientAdherence: m.get }));

import { AdherenceByAreaCard } from "./AdherenceByAreaCard";
import { resolveReportPeriod } from "@/lib/domain/reportPeriod";

describe("adesão na tela × relatório (Quadro #3428, D268)", () => {
  it("oferece 90 dias, com a mesma janela do período padrão do PDF", async () => {
    render(<QueryClientProvider client={new QueryClient()}><AdherenceByAreaCard patientId="p1" /></QueryClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: "90 dias" }));
    const pdf = resolveReportPeriod("90", new Date());
    if (!pdf.ok) throw new Error("período");
    await waitFor(() => expect(m.get).toHaveBeenLastCalledWith("p1", pdf.from, pdf.to));
  });
});
