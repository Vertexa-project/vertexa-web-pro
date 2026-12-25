import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const h = vi.hoisted(() => ({ role: { roleLabel: "Admin" } as Record<string, string>, roles: [] as { role: string }[], loading: false, isAdmin: true }));
vi.mock("@/hooks/useFin", () => ({ useFinContext: () => ({ clinicId: "c1", access: { isAdmin: h.isAdmin, roles: h.roles, can: {} }, isLoading: h.loading }) }));
vi.mock("@/providers/auth-context", () => ({ useAuth: () => ({ signOut: vi.fn(), session: { user: { email: "a@b.c" } } }) }));
vi.mock("@/providers/theme-context", () => ({ useTheme: () => ({ resolvedTheme: "light", toggleTheme: vi.fn() }) }));
vi.mock("@/providers/role-context", () => ({ useRole: () => h.role }));
vi.mock("@/hooks/useIdentity", () => ({ useIdentity: () => ({ status: "active", displayName: "Ana", actingProfileId: "x" }) }));
vi.mock("@/hooks/useProfileAvatar", () => ({ useMyProfileAvatar: () => ({ data: null }) }));
vi.mock("./MobileNav", () => ({ MobileNav: () => null }));
vi.mock("@/components/ClinicIdentity", () => ({ ClinicIdentity: () => null }));
vi.mock("@/components/notifications/StaffNotificationsBell", () => ({ StaffNotificationsBell: () => null }));
vi.mock("@/components/avatar/ProfilePhoto", () => ({ ProfilePhoto: () => null }));
import { Topbar } from "./Topbar";
import { TutorialContext } from "@/components/onboarding/tutorialContext";

describe("Topbar", () => {
  it("não mostra a busca 'em breve'", () => {
    render(<MemoryRouter><Topbar /></MemoryRouter>);
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByPlaceholderText(/Buscar/)).toBeNull();
  });

  it("botão Tutorial sempre visível no topo, mesmo sem vídeo, e abre a escolha", () => {
    const open = vi.fn();
    render(
      <MemoryRouter>
        <TutorialContext.Provider value={{ available: true, hasVideo: false, open }}>
          <Topbar />
        </TutorialContext.Provider>
      </MemoryRouter>,
    );
    const btn = screen.getByRole("button", { name: "Tutorial" });
    expect(btn).toHaveAttribute("data-tour", "tutorial-button");
    fireEvent.click(btn);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("Recepção: enquanto o papel carrega não aparece Profissional; depois aparece Recepção", () => {
    h.role = { role: "other", roleLabel: "Profissional" }; h.loading = true;
    const { unmount } = render(<MemoryRouter><Topbar /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Conta · papel Carregando…" })).toBeInTheDocument();
    unmount(); h.loading = false; h.roles = [{ role: "recepcao" }];
    render(<MemoryRouter><Topbar /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Conta · papel Recepção" })).toBeInTheDocument();
    h.role = { roleLabel: "Admin" }; h.roles = [];
  });
  it("Assinatura só aparece para o administrador", async () => {
    const open = () => fireEvent.keyDown(screen.getByRole("button", { name: /Conta · papel/ }), { key: "Enter" });
    const { unmount } = render(<MemoryRouter><Topbar /></MemoryRouter>); open();
    expect(await screen.findByRole("menuitem", { name: "Assinatura" })).toBeInTheDocument();
    unmount(); h.isAdmin = false;
    render(<MemoryRouter><Topbar /></MemoryRouter>); open();
    expect(await screen.findByRole("menuitem", { name: "Configurações" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Assinatura" })).toBeNull();
    h.isAdmin = true;
  });
  it("menu da conta mostra o nome e o papel (no celular o topo só tem o avatar)", async () => {
    render(<MemoryRouter><Topbar /></MemoryRouter>);
    fireEvent.keyDown(screen.getByRole("button", { name: "Conta · papel Admin" }), { key: "Enter" });
    expect(await screen.findByTestId("conta-papel")).toHaveTextContent("AnaAdmin");
  });
});
