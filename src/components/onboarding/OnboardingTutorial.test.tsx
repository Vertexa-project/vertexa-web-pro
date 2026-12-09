import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { useOnboardingTutorialControls } from "./tutorialContext";
import { TOUR_VERSION } from "@/lib/onboarding/tourEngine";

const state = vi.hoisted(() => ({
  seen: undefined as number | undefined,
  video: null as null | { title: string; kind: "file" | "youtube"; src: string },
  ready: true,
  gestao: [] as string[],
  mutate: vi.fn(),
}));

vi.mock("@/hooks/useOnboardingTutorial", () => ({
  useTourSeenVersion: () => ({ data: state.seen }),
  useTutorialVideo: () => ({ data: state.video }),
  useMarkTourSeen: () => ({ mutate: state.mutate, isPending: false }),
}));
vi.mock("@/hooks/useClinicTourContext", () => ({
  useClinicTourContext: () => ({
    ready: state.ready,
    context: { hasClinical: true, gestaoLabels: state.gestao },
  }),
}));

const { OnboardingTutorialProvider } = await import("./OnboardingTutorial");

function MenuButton() {
  const t = useOnboardingTutorialControls();
  return <button onClick={t.open}>Abrir Tutorial</button>;
}

function renderShell() {
  return render(
    <OnboardingTutorialProvider audience="clinic">
      <MenuButton />
    </OnboardingTutorialProvider>,
  );
}

beforeEach(() => {
  state.seen = TOUR_VERSION;
  state.video = null;
  state.ready = true;
  state.gestao = [];
  state.mutate.mockReset();
});

describe("OnboardingTutorialProvider (web)", () => {
  it("cadastro antigo que nunca viu: abre sozinho, mesmo sem vídeo", async () => {
    state.seen = 0;
    renderShell();
    expect(await screen.findByTestId("tour-popover")).toBeTruthy();
    expect(screen.getByTestId("tour-counter").textContent).toMatch(/^1 de \d+$/);
  });

  it("só abre depois de saber o perfil (passos certos)", () => {
    state.seen = 0;
    state.ready = false;
    renderShell();
    expect(screen.queryByTestId("tour-popover")).toBeNull();
  });

  it("os passos seguem o perfil: sem Gestão, sem o passo de Gestão", async () => {
    state.seen = 0;
    renderShell();
    await screen.findByTestId("tour-popover");
    const total = Number(screen.getByTestId("tour-counter").textContent!.split(" de ")[1]);
    expect(total).toBe(6);
  });

  it("Pular marca como visto na versão atual; Esc também", async () => {
    const user = userEvent.setup();
    state.seen = 0;
    renderShell();
    await user.click(await screen.findByRole("button", { name: "Pular" }));
    expect(state.mutate).toHaveBeenCalledWith(TOUR_VERSION);
    expect(screen.queryByTestId("tour-popover")).toBeNull();
    state.mutate.mockReset();
    const second = renderShell();
    await screen.findAllByTestId("tour-popover");
    await user.keyboard("{Escape}");
    expect(state.mutate).toHaveBeenCalledWith(TOUR_VERSION);
    second.unmount();
  });

  it("quem já viu a versão atual não vê sozinho; versão nova do tour mostra de novo; sem resposta não abre", () => {
    renderShell();
    expect(screen.queryByTestId("tour-popover")).toBeNull();
    state.seen = undefined;
    renderShell();
    expect(screen.queryByTestId("tour-popover")).toBeNull();
    state.seen = TOUR_VERSION - 1;
    renderShell();
    expect(screen.getAllByTestId("tour-popover").length).toBe(1);
  });

  it("botão Tutorial sem vídeo: só 'Ver passo a passo'; reabrir não grava de novo", async () => {
    const user = userEvent.setup();
    renderShell();
    await user.click(screen.getByText("Abrir Tutorial"));
    expect(await screen.findByTestId("tutorial-chooser")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Ver vídeo/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: /Ver passo a passo/ }));
    expect(await screen.findByTestId("tour-popover")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Pular" }));
    expect(state.mutate).not.toHaveBeenCalled();
  });

  it("com vídeo de arquivo: 'Ver vídeo' toca no <video>", async () => {
    const user = userEvent.setup();
    state.video = { title: "Comece por aqui", kind: "file", src: "https://x/v.mp4" };
    renderShell();
    await user.click(screen.getByText("Abrir Tutorial"));
    await user.click(await screen.findByRole("button", { name: /Ver vídeo/ }));
    expect(await screen.findByText("Comece por aqui")).toBeTruthy();
    expect(screen.getByLabelText("Vídeo do tutorial")).toHaveAttribute("src", "https://x/v.mp4");
  });

  it("com link do YouTube: abre embutido (iframe)", async () => {
    const user = userEvent.setup();
    state.video = { title: "", kind: "youtube", src: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0" };
    renderShell();
    await user.click(screen.getByText("Abrir Tutorial"));
    await user.click(await screen.findByRole("button", { name: /Ver vídeo/ }));
    const frame = await screen.findByTitle("Vídeo do tutorial");
    expect(frame.tagName).toBe("IFRAME");
    expect(frame).toHaveAttribute("src", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0");
  });
});
