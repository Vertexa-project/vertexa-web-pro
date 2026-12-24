import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { BIBLIOTECA_IC, factsFicticios } from "../../../../supabase/functions/_shared/guiaIc/fixtures";
import { guiaDocFicticio } from "@/lib/pdf/guiaIc/preview";
import type { GuiaDoc } from "../../../../supabase/functions/_shared/guiaIc/types";

const h = vi.hoisted(() => ({
  send: vi.fn(async () => ({})),
  clinical: true,
  models: [{ model_key: "ic_coracao_em_equilibrio", name: "Guia de insuficiência cardíaca" }] as Array<{ model_key: string; name: string }>,
  row: null as null | Record<string, unknown>,
  generated: vi.fn(), saved: vi.fn(), approved: vi.fn(), exported: vi.fn(), download: vi.fn(), build: vi.fn(),
}));

vi.mock("@/hooks/useClinicalDocs", () => ({ useDocContext: () => ({ clinicId: "c1", access: { kind: h.clinical ? "clinical" : "none" } }) }));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { id: "pr1", clinicId: "c1" } }) }));
vi.mock("@/hooks/useDeliveries", () => ({ useSendPdf: () => ({ mutateAsync: h.send }) }));
vi.mock("./GuiaPreview", () => ({ GuiaPreview: () => <div data-testid="guia-preview">prévia</div> }));
vi.mock("@/lib/pdf/guiaIc/generateGuiaIcPdf", () => ({ buildGuiaIcPdf: async (i: unknown) => { h.build(i); return new Blob(["pdf"]); } }));
vi.mock("@/lib/mealShare/shareFile", () => ({ downloadPdf: (...a: unknown[]) => { h.download(...a); return { channel: "download", via: "download" }; }, shareOnWhatsapp: vi.fn() }));
vi.mock("@/hooks/useGuiaIc", () => ({
  useGuideModels: () => ({ data: h.models }),
  useGuideDocs: () => ({ data: [] }),
  useGuideDoc: () => ({ data: h.row, isError: false, refetch: async () => ({ data: h.row }) }),
  useGuideLibrary: () => ({ data: { ...BIBLIOTECA_IC, versao: "ic-v1" }, isError: false }),
  useGuideFacts: () => ({ data: factsFicticios() }),
  useGuideMutations: () => ({
    generate: { isPending: false, mutate: (k: string, o: { onSuccess: (r: unknown) => void }) => { h.generated(k); h.row = h.row ?? row(guiaDocFicticio({}, false), "rascunho"); o.onSuccess({ doc_id: "d1" }); } },
    save: { mutateAsync: async (v: { content: GuiaDoc }) => { h.saved(v); h.row = { ...h.row, content: v.content }; } },
    approve: { mutateAsync: async () => { h.approved(); h.row = { ...h.row, status: "aprovado", approved_at: "2026-12-17T12:00:00Z" }; } },
    newVersion: { mutateAsync: async () => "d2" },
    exported: { mutateAsync: async (v: unknown) => { h.exported(v); } },
  }),
}));

import { GuiaIcButton } from "./GuiaIcDialog";

const row = (content: GuiaDoc, status: string) => ({
  id: "d1", patient_id: "p1", model_key: "ic_coracao_em_equilibrio", version: 1, status, content, mode: "demo", ai_model: null,
  prompt_version: "guia-ic-prompt-v1", library_version: "ic-v1", generated_at: "2026-12-17T11:00:00Z", approved_at: null, exported_at: null, updated_at: "2026-12-17T11:00:00Z",
});

beforeEach(() => { h.clinical = true; h.row = null; h.models = [{ model_key: "ic_coracao_em_equilibrio", name: "Guia de insuficiência cardíaca" }]; for (const f of [h.generated, h.saved, h.approved, h.exported, h.download, h.build]) f.mockReset(); });

describe("Gerar documento com VertexAI (guia de IC, #3183)", () => {
  it("só aparece com acesso clínico e só se a clínica tem o modelo", () => {
    h.clinical = false;
    const { container, rerender } = render(<GuiaIcButton patientId="p1" patientName="Antônio" />);
    expect(container).toBeEmptyDOMElement();
    h.clinical = true; h.models = [];
    rerender(<GuiaIcButton patientId="p1" patientName="Antônio" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("gera, mostra o editor com prévia e campos a confirmar; só depois de aprovar libera Baixar PDF e WhatsApp", async () => {
    render(<GuiaIcButton patientId="p1" patientName="Antônio Silva" />);
    fireEvent.click(screen.getByRole("button", { name: /Gerar documento com VertexAI/ }));
    fireEvent.click(screen.getByRole("button", { name: "Gerar" }));
    expect(h.generated).toHaveBeenCalledWith("ic_coracao_em_equilibrio");

    // editor: demonstração identificada, prévia ao lado, campos a confirmar destacados
    expect(await screen.findByTestId("guia-demo")).toHaveTextContent(/demonstração/i);
    expect(screen.getByTestId("guia-preview")).toBeInTheDocument();
    expect(screen.getByTestId("campo-causa")).toHaveAttribute("data-confirmar", "sim");
    // antes de aprovar não há como baixar nem enviar
    expect(screen.queryByRole("button", { name: /Baixar PDF/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Enviar no WhatsApp/ })).toBeNull();
    const aprovar = screen.getByRole("button", { name: /Aprovar/ });
    expect(aprovar).toBeDisabled();
    expect(screen.getByTestId("guia-pendencias")).toBeInTheDocument();

    // medicamentos não se editam: vêm da prescrição
    expect(within(screen.getByTestId("campo-medicamentos")).getByRole("textbox")).toHaveAttribute("readonly");

    // editar um campo conta como conferido; os demais com valor são conferidos no checkbox
    fireEvent.change(within(screen.getByTestId("campo-causa")).getByRole("textbox"), { target: { value: "Cardiopatia isquêmica" } });
    expect(screen.getByTestId("campo-causa")).toHaveAttribute("data-confirmar", "nao");
    for (const cb of screen.queryAllByLabelText(/Conferi este campo/)) if (!(cb as HTMLInputElement).checked) fireEvent.click(cb);
    await waitFor(() => expect(screen.getByRole("button", { name: /Aprovar/ })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: /Aprovar/ }));
    await waitFor(() => expect(h.approved).toHaveBeenCalled());
    expect(h.saved).toHaveBeenCalled(); // salvou o rascunho antes de aprovar
    const baixar = await screen.findByRole("button", { name: /Baixar PDF/ });
    expect(screen.getByRole("button", { name: /Enviar no WhatsApp/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Nova versão/ })).toBeInTheDocument();
    // aprovado não se edita
    expect(within(screen.getByTestId("campo-causa")).getByRole("textbox")).toHaveAttribute("readonly");

    fireEvent.click(baixar);
    await waitFor(() => expect(h.download).toHaveBeenCalled());
    expect(String(h.download.mock.calls[0]?.[1])).toMatch(/^guia-insuficiencia-cardiaca-antonio-silva-v1\.pdf$/);
    await waitFor(() => expect(h.exported).toHaveBeenCalledWith({ id: "d1", channel: "download" }));
  });

  it("medicamento diferente da prescrição bloqueia a aprovação", async () => {
    const doc = guiaDocFicticio({}, true);
    doc.medicamentos_lista = [{ nome: "Carvedilol", dose: "25 mg", via: "oral", frequencia: "2 vezes ao dia" }, ...doc.medicamentos_lista.slice(1)];
    h.row = row(doc, "rascunho");
    render(<GuiaIcButton patientId="p1" patientName="Antônio" />);
    fireEvent.click(screen.getByRole("button", { name: /Gerar documento com VertexAI/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Gerar" }));
    expect(await screen.findByRole("button", { name: /Aprovar/ })).toBeDisabled();
    expect(screen.getByTestId("guia-pendencias")).toHaveTextContent(/Medicamentos/);
  });
});
