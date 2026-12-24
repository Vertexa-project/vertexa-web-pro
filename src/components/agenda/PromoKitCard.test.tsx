import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ page: {} as Record<string, unknown>, review: null as string | null, booklet: null as Record<string, string | null> | null, draw: vi.fn() }));
vi.mock("@/hooks/usePublicBooking", () => ({ usePublicPageAdmin: () => ({ data: h.page }) }));
vi.mock("@/hooks/useClinicBrand", () => ({ useClinicBrand: () => ({ data: { clinicId: "c1", name: "Clínica Teste", color: "#0E7490", logoUrl: null } }) }));
vi.mock("@/hooks/useAgendaMessages", () => ({ useMessageConfig: () => ({ data: { settings: { review_url: h.review } } }) }));
vi.mock("@/hooks/useClinicLibrary", () => ({ useBookletProfile: () => ({ data: h.booklet }) }));
vi.mock("@/lib/promo/draw", () => ({ drawPromo: h.draw }));
import { validPromoName, validPromoRegistry } from "@/lib/promo/promo";
import { PromoKitCard } from "./PromoKitCard";

beforeEach(() => { h.page = { slug: "clinica-teste", enabled: true, clinic_name: "Clínica Teste" }; h.review = null; h.booklet = { professional: "Dra. Teste", registry: "CRM-AM 0000" }; h.draw.mockClear(); });
const last = () => h.draw.mock.calls.at(-1)![2] as { link: string; title: string; clinicName: string };

describe("Nome e registro da peça", () => {
  it.each([["Dra. Ana", true], ["Dr. Zé Li", true], ["Dra. Cremilda Cromo", true], ["CRM1234", false], ["CRMAM 1234", false], ["CREMAM 1234", false], ["1234-AM", false], ["AM 1234", false], ["Registro 1234", false], ["CRMAM", false], ["Dra.", false], ["CRM-AM 0000", false], ["Ana CRM 123", false], ["123", false], ["", false]])("nome %s: %s", (v, ok) => expect(validPromoName(v)).toBe(ok));
  it.each([["CRM-AM 0000", true], ["CRM/SP 12.345 · RQE 678", true], ["CRN 1234", true], ["CRM1234", true], ["CRMAM 1234", true], ["CREMAM 1234", true], ["COREN-AM 123.456", true], ["CRM", false], ["0000", false], ["RQE 0000", false], ["", false]])("registro %s: %s", (v, ok) => expect(validPromoRegistry(v)).toBe(ok));
});

describe("Material de divulgação", () => {
  it("agendar: o QR leva à página pública da própria clínica", () => {
    render(<PromoKitCard clinicId="c1" />);
    expect(last()).toMatchObject({ link: `${window.location.origin}/agendar/clinica-teste`, clinicName: "Clínica Teste", title: "Agende sua consulta" });
    expect(screen.getByRole("button", { name: /Baixar/ })).toBeEnabled();
  });
  it("nome e registro vêm do cadastro; sem eles a peça não baixa, só o QR (D323)", () => {
    const { unmount } = render(<PromoKitCard clinicId="c1" />);
    expect(screen.getByLabelText("Profissional responsável")).toHaveValue("Dra. Teste");
    expect(screen.getByLabelText("Registro")).toHaveValue("CRM-AM 0000");
    expect(last()).toMatchObject({ proLine: "Dra. Teste · CRM-AM 0000" });
    const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    set("Registro", ""); // só o nome
    expect(screen.getByRole("alert")).toHaveTextContent("conselho e o número");
    expect(screen.getByRole("button", { name: /Baixar/ })).toBeDisabled();
    set("Registro", "CRM-AM 0000"); set("Profissional responsável", ""); // só o registro (D325)
    expect(screen.getByRole("alert")).toHaveTextContent("Escreva o nome do profissional");
    expect(screen.getByRole("button", { name: /Baixar/ })).toBeDisabled();
    set("Profissional responsável", "CRM 12345"); // registro no campo do nome
    expect(screen.getByRole("button", { name: /Baixar/ })).toBeDisabled();
    set("Profissional responsável", "Dra. Teste");
    expect(screen.getByRole("button", { name: /Baixar/ })).toBeEnabled();
    set("Chamada", "a".repeat(60));
    expect(screen.getByRole("status")).toHaveTextContent("limite de 60 letras");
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
