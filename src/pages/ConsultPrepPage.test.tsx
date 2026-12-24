import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { PREP } from "@/lib/domain/consultPrep.test";

const api = vi.hoisted(() => ({ get: vi.fn(), copy: vi.fn() }));
vi.mock("@/lib/api/consultPrep", () => ({ getConsultPrep: api.get, copyPrepToRecord: api.copy }));
vi.mock("@/lib/api/clinical", () => ({ clinicalErrorMessage: () => "Não foi possível concluir. Tente novamente." }));
vi.mock("@/hooks/usePatients", () => ({ usePatient: () => ({ data: { profile: { full_name: "Paciente Sintético" } } }) }));

const { ConsultPrepPage } = await import("./ConsultPrepPage");
const clip = vi.fn(async (_: string) => undefined);

const wrap = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/pacientes/p1/preparo"]}>
        <Routes>
          <Route path="/pacientes/:id/preparo" element={<ConsultPrepPage />} />
          <Route path="/pacientes/:id/atendimento/:encounterId" element={<p>atendimento aberto</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  api.get.mockReset().mockResolvedValue(PREP);
  api.copy.mockReset().mockResolvedValue({ encounter_id: "e9", already: false, field: "História" });
  clip.mockClear();
  Object.assign(navigator, { clipboard: { writeText: clip } });
});

describe("tela Preparo da consulta", () => {
  it("abre com tudo da consulta anterior, sem abrir prontuário, e não oferece PDF", async () => {
    wrap();
    expect(await screen.findByTestId("prep-consulta")).toHaveTextContent("Cansaço sintético");
    for (const id of ["historia", "hipoteses", "exames", "condutas", "desde", "decidir"]) expect(screen.getByTestId(`prep-${id}`)).toBeInTheDocument();
    expect(screen.queryByText(/PDF/)).not.toBeInTheDocument();
  });
  it("copiar: clique duplo grava uma vez, copia para a área de transferência e leva ao atendimento", async () => {
    wrap();
    const b = await screen.findByRole("button", { name: /Copiar para o prontuário novo/ });
    await waitFor(() => expect(b).toBeEnabled());
    fireEvent.click(b);
    fireEvent.click(b);
    expect(await screen.findByText("atendimento aberto")).toBeInTheDocument();
    expect(api.copy).toHaveBeenCalledTimes(1);
    const [patient, header, text] = api.copy.mock.calls[0];
    expect(patient).toBe("p1");
    expect(text.startsWith(header)).toBe(true);
    expect(clip).toHaveBeenCalledWith(text);
  });
  it("recusa do banco (Recepção, Financeiro): sem dado nenhum na tela", async () => {
    api.get.mockRejectedValue({ code: "42501", message: "FORBIDDEN" });
    wrap();
    expect(await screen.findByText("Seu perfil não acessa o preparo da consulta")).toBeInTheDocument();
    expect(screen.queryByText(/Cansaço/)).not.toBeInTheDocument();
  });
});
