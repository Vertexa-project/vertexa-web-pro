import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ page: {} as Record<string, unknown>, review: null as string | null, booklet: null as Record<string, string | null> | null, draw: vi.fn() }));
vi.mock("@/hooks/usePublicBooking", () => ({ usePublicPageAdmin: () => ({ data: h.page }) }));
vi.mock("@/hooks/useClinicBrand", () => ({ useClinicBrand: () => ({ data: { clinicId: "c1", name: "Clínica Teste", color: "#0E7490", logoUrl: null } }) }));
vi.mock("@/hooks/useAgendaMessages", () => ({ useMessageConfig: () => ({ data: { settings: { review_url: h.review } } }) }));
vi.mock("@/hooks/useClinicLibrary", () => ({ useBookletProfile: () => ({ data: h.booklet }) }));
vi.mock("@/lib/promo/draw", () => ({ drawPromo: h.draw }));
import { PromoKitCard } from "./PromoKitCard";

beforeEach(() => { h.page = { slug: "clinica-teste", enabled: true, clinic_name: "Clínica Teste" }; h.review = null; h.booklet = { professional: "Dra. Teste", registry: "CRM-AM 0000" }; h.draw.mockClear(); });
const last = () => h.draw.mock.calls.at(-1)![2] as { link: string; title: string; clinicName: string };

describe("Material de divulgação", () => {
  it("agendar: o QR leva à página pública da própria clínica", () => {
    render(<PromoKitCard clinicId="c1" />);
    expect(last()).toMatchObject({ link: `${window.location.origin}/agendar/clinica-teste`, clinicName: "Clínica Teste", title: "Agende sua consulta" });
    expect(screen.getByRole("button", { name: /Baixar/ })).toBeEnabled();
  });
  it("nome e registro vêm do cadastro; sem eles a peça não baixa, só o QR (D323)", () => {
    const { unmount } = render(<PromoKitCard clinicId="c1" />);
    expect(screen.getByLabelText("Profissional responsável")).toHaveValue("Dra. Teste · CRM-AM 0000");
    fireEvent.change(screen.getByLabelText("Profissional responsável"), { target: { value: "Dra. Teste" } });
    expect(screen.getByRole("alert")).toHaveTextContent("registro do profissional");
    expect(screen.getByRole("button", { name: /Baixar/ })).toBeDisabled();
    unmount(); h.booklet = null;
    render(<PromoKitCard clinicId="c1" />);
    expect(screen.getByRole("button", { name: /Baixar/ })).toBeDisabled();
  });
  it("avaliar: usa o link cadastrado; link sem https não gera material", () => {
    h.review = "https://g.page/r/x/review";
    render(<PromoKitCard clinicId="c1" />);
    fireEvent.click(screen.getByRole("button", { name: "Pedir avaliação" }));
    expect(last()).toMatchObject({ link: "https://g.page/r/x/review", title: "Conte como foi sua consulta" });
    fireEvent.change(screen.getByLabelText("Link de avaliação"), { target: { value: "http://x" } });
    expect(screen.getByRole("alert")).toHaveTextContent("https://");
    expect(screen.getByRole("button", { name: /Baixar/ })).toBeDisabled();
  });
  it("sem endereço salvo não gera QR; com a página desligada avisa", () => {
    h.page = { slug: null, enabled: false, clinic_name: "Clínica Teste" };
    const { unmount } = render(<PromoKitCard clinicId="c1" />);
    expect(h.draw).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Baixar/ })).toBeDisabled();
    unmount();
    h.page = { slug: "clinica-teste", enabled: false, clinic_name: "Clínica Teste" };
    render(<PromoKitCard clinicId="c1" />);
    expect(screen.getByRole("status")).toHaveTextContent("desligada");
  });
});
