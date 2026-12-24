import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({
  data: null as Record<string, unknown> | null, save: vi.fn(), fail: null as { message: string } | null, clipboard: vi.fn(),
}));
vi.mock("@/hooks/usePublicBooking", () => ({
  usePublicPageAdmin: () => ({ data: h.data }),
  usePublicPageAdminSave: () => ({ isPending: false, mutate: (v: unknown, o: { onSuccess?: () => void; onError?: (e: unknown) => void }) => { h.save(v); if (h.fail) o.onError?.(h.fail); else o.onSuccess?.(); } }),
}));
import { PublicPageCard } from "./PublicPageCard";

const admin = (o: Record<string, unknown> = {}) => ({ can_edit: true, enabled: false, slug: null, suggested_slug: "dra-juliana-santiago", clinic_name: "Dra Juliana Santiago", online_services: 2, online_locations: 2, ...o });
beforeEach(() => {
  h.data = admin(); h.save.mockClear(); h.fail = null; h.clipboard.mockReset();
  Object.assign(navigator, { clipboard: { writeText: h.clipboard.mockResolvedValue(undefined) } });
});

describe("Página pública (painel)", () => {
  it("nasce desligada, sugere o endereço do nome e salva ligando", () => {
    render(<PublicPageCard clinicId="c1" />);
    expect((screen.getByLabelText("Página pública ligada") as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText("Endereço da página") as HTMLInputElement).value).toBe("dra-juliana-santiago");
    expect(screen.queryByLabelText("Link para divulgar")).toBeNull();
    fireEvent.click(screen.getByLabelText("Página pública ligada"));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(h.save).toHaveBeenCalledWith({ enabled: true, slug: "dra-juliana-santiago" });
    expect(screen.getByRole("status")).toHaveTextContent("Página pública ligada.");
  });
  it("só salva quando algo mudou e o endereço é válido; limpa o que digita", () => {
    h.data = admin({ enabled: true, slug: "dra-juliana" });
    render(<PublicPageCard clinicId="c1" />);
    const save = screen.getByRole("button", { name: "Salvar" });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Endereço da página"), { target: { value: "Dra Juliana Nova" } });
    expect((screen.getByLabelText("Endereço da página") as HTMLInputElement).value).toBe("dra-juliana-nova");
    expect(save).not.toBeDisabled();
    fireEvent.change(screen.getByLabelText("Endereço da página"), { target: { value: "ab" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/3 a 60/);
    expect(save).toBeDisabled();
  });
  it("endereço em branco explica e não salva (D323)", () => {
    h.data = admin({ enabled: true, slug: "dra-juliana" });
    render(<PublicPageCard clinicId="c1" />);
    fireEvent.change(screen.getByLabelText("Endereço da página"), { target: { value: "" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Escreva o endereço da página para salvar. O atual é dra-juliana.");
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
  });
  it("mostra o link da página salva e copia", async () => {
    h.data = admin({ enabled: true, slug: "dra-juliana" });
    render(<PublicPageCard clinicId="c1" />);
    const link = screen.getByLabelText("Link para divulgar") as HTMLInputElement;
    expect(link.value).toMatch(/\/agendar\/dra-juliana$/);
    fireEvent.click(screen.getByRole("button", { name: /Copiar link/ }));
    expect(h.clipboard).toHaveBeenCalledWith(link.value);
    expect(await screen.findByText("Link copiado.")).toBeInTheDocument();
  });
  it("endereço em uso por outra clínica: mensagem clara", () => {
    h.fail = { message: "SLUG_TAKEN" };
    render(<PublicPageCard clinicId="c1" />);
    fireEvent.click(screen.getByLabelText("Página pública ligada"));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Esse endereço já está em uso");
  });
  it("Recepção vê o link mas não edita (sem caixa, sem endereço, sem Salvar)", () => {
    h.data = admin({ can_edit: false, enabled: true, slug: "dra-juliana" });
    render(<PublicPageCard clinicId="c1" />);
    expect(screen.queryByLabelText("Página pública ligada")).toBeNull();
    expect(screen.queryByLabelText("Endereço da página")).toBeNull();
    expect(screen.queryByRole("button", { name: "Salvar" })).toBeNull();
    expect(screen.getByText(/Só o administrador ou o gestor/)).toBeInTheDocument();
    expect(screen.getByLabelText("Link para divulgar")).toBeInTheDocument();
  });
  it("ligada sem serviço online ou sem local: avisa que a página ficará vazia", () => {
    h.data = admin({ enabled: true, slug: "dra-juliana", online_services: 0 });
    render(<PublicPageCard clinicId="c1" />);
    expect(screen.getByRole("status")).toHaveTextContent(/não mostra horários/);
    expect(screen.getByRole("status")).toHaveTextContent(/Agenda online/);
  });
});
