import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ q: {} as Record<string, unknown> }));
vi.mock("@/hooks/useClinicFeatures", () => ({ useClinicFeatures: () => h.q, useSetClinicFeature: () => ({ mutate: vi.fn(), isPending: false, isError: false }) }));
import { ClinicFeaturesCard } from "./ClinicFeaturesCard";

describe("Novidades da clínica (Quadro #3428)", () => {
  it.each([
    [{ data: undefined, isError: false }, "Carregando…", true],
    [{ data: undefined, isError: true }, "Indisponível", true],
    [{ data: { structured_closing: true }, isError: false }, "Ligado", false],
    [{ data: {}, isError: false }, "Desligado", false],
  ])("%o mostra «%s»", (q, text, disabled) => {
    h.q = q;
    render(<ClinicFeaturesCard clinicId="c1" />);
    const b = screen.getByRole("switch", { name: "Fechamento estruturado da consulta" });
    expect(b).toHaveTextContent(text);
    expect((b as HTMLButtonElement).disabled).toBe(disabled);
  });
  // Quadro #3428 E5: as novidades da entrega nascem desligadas.
  it.each(["Transcrição que separa quem fala", "Combinados pelo canal certo"])("«%s» nasce desligada", (name) => {
    h.q = { data: {}, isError: false };
    render(<ClinicFeaturesCard clinicId="c1" />);
    expect(screen.getByRole("switch", { name }).getAttribute("aria-checked")).toBe("false");
  });
});
