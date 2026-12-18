import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const api = vi.hoisted(() => ({
  row: { enabled: true, snoozeDays: 3, updatedAt: null as string | null, updatedByName: null as string | null, donePatients: 2, shownPatients: 5 },
  set: vi.fn(async () => undefined),
}));
vi.mock("@/lib/api/installTutorialConfig", () => ({
  getPlatformInstallTutorialConfig: async () => api.row,
  setPlatformInstallTutorialConfig: api.set,
}));

const { InstallTutorialConfigCard } = await import("./InstallTutorialConfigCard");

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <InstallTutorialConfigCard enabled />
    </QueryClientProvider>,
  );
}

beforeEach(() => api.set.mockClear());

describe("Configuração do tutorial da tela de início (Quadro #3297)", () => {
  it("desligar e salvar grava enabled=false com o prazo atual", async () => {
    renderCard();
    const box = (await screen.findByTestId("install-tutorial-enabled")) as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(screen.getByText(/5 paciente\(s\) viram o tutorial e 2/)).toBeTruthy();
    const save = screen.getByTestId("install-tutorial-save") as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(box);
    fireEvent.click(save);
    await waitFor(() => expect(api.set).toHaveBeenCalledWith(false, 3));
  });

  it("prazo fora de 0 a 60 não salva", async () => {
    renderCard();
    const days = await screen.findByTestId("install-tutorial-days");
    fireEvent.change(days, { target: { value: "90" } });
    expect(screen.getByText("Informe de 0 a 60 dias.")).toBeTruthy();
    expect((screen.getByTestId("install-tutorial-save") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(days, { target: { value: "0" } });
    fireEvent.click(screen.getByTestId("install-tutorial-save"));
    await waitFor(() => expect(api.set).toHaveBeenCalledWith(true, 0));
  });
});
