import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const state = vi.hoisted(() => ({
  mutate: vi.fn(),
  list: [] as unknown[],
}));

vi.mock("@/hooks/useOnboardingTutorial", () => ({
  usePlatformOnboardingTutorials: () => ({ data: state.list, isLoading: false, isError: false, refetch: vi.fn() }),
  useSavePlatformOnboardingTutorial: () => ({ mutate: state.mutate, isPending: false, isError: false, isSuccess: false }),
}));
vi.mock("@/lib/api/onboardingTutorials", async (orig) => ({
  ...(await orig<typeof import("@/lib/api/onboardingTutorials")>()),
  tutorialVideoUrl: (p: string) => `https://cdn/${p}`,
}));

const { OnboardingTutorialsCard } = await import("./OnboardingTutorialsCard");

const base = {
  audience: "patient",
  title: "",
  videoPath: null,
  youtubeUrl: null,
  isActive: false,
  updatedAt: null,
  updatedByName: null,
};

beforeEach(() => {
  state.mutate.mockReset();
  state.list = [{ ...base }];
});

describe("OnboardingTutorialsCard — link do YouTube", () => {
  it("link inválido: avisa e não deixa salvar", async () => {
    const user = userEvent.setup();
    render(<OnboardingTutorialsCard enabled />);
    await user.type(screen.getByLabelText(/link de um vídeo do YouTube/i), "https://evil.com/x");
    expect(screen.getByRole("alert").textContent).toMatch(/não é de um vídeo do YouTube/);
    expect(screen.getByRole("button", { name: "Salvar tutorial" })).toBeDisabled();
  });

  it("link válido: libera ligar, mostra o vídeo e salva o endereço limpo (sem arquivo)", async () => {
    const user = userEvent.setup();
    render(<OnboardingTutorialsCard enabled />);
    const checkbox = screen.getByLabelText(/Oferecer o vídeo no botão Tutorial/);
    expect(checkbox).toBeDisabled();
    await user.click(screen.getByLabelText(/link de um vídeo do YouTube/i));
    await user.paste("https://youtu.be/dQw4w9WgXcQ?si=abc");
    expect(checkbox).toBeEnabled();
    expect(screen.getByTitle(/Vídeo do YouTube/)).toHaveAttribute(
      "src",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0",
    );
    await user.click(checkbox);
    await user.click(screen.getByRole("button", { name: "Salvar tutorial" }));
    expect(state.mutate).toHaveBeenCalledWith({
      audience: "patient",
      title: "",
      videoPath: null,
      youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      isActive: true,
    });
  });

  it("só arquivo enviado: continua salvando como antes, sem link", async () => {
    const user = userEvent.setup();
    state.list = [{ ...base, videoPath: "patient/1.mp4", isActive: false }];
    render(<OnboardingTutorialsCard enabled />);
    await user.click(screen.getByLabelText(/Oferecer o vídeo no botão Tutorial/));
    await user.click(screen.getByRole("button", { name: "Salvar tutorial" }));
    expect(state.mutate).toHaveBeenCalledWith({
      audience: "patient",
      title: "",
      videoPath: "patient/1.mp4",
      youtubeUrl: null,
      isActive: true,
    });
  });

  it("apagar o link de um vídeo ligado: a oferta desliga junto e salva sem erro", async () => {
    const user = userEvent.setup();
    state.list = [{ ...base, youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", isActive: true }];
    render(<OnboardingTutorialsCard enabled />);
    const checkbox = screen.getByLabelText(/Oferecer o vídeo no botão Tutorial/);
    expect(checkbox).toBeChecked();
    await user.clear(screen.getByLabelText(/link de um vídeo do YouTube/i));
    expect(checkbox).not.toBeChecked();
    expect(checkbox).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Salvar tutorial" }));
    expect(state.mutate).toHaveBeenCalledWith({
      audience: "patient",
      title: "",
      videoPath: null,
      youtubeUrl: null,
      isActive: false,
    });
  });
});
