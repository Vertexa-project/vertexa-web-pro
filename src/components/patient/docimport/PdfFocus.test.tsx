// Quadro #2680 — clicar num item leva o PDF à página dele e destaca o trecho lido (camada de texto do pdf.js).
import { readFileSync } from "node:fs";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const pdf = vi.hoisted(() => ({ pages: [] as number[] }));
const ITEMS: Record<number, Array<{ str: string; x: number; y: number; w: number }>> = {
  2: [
    { str: "Almoço", x: 40, y: 760, w: 40 },
    { str: "B1 - Vitamina banana", x: 40, y: 700, w: 110 },
    { str: "Whey 30 g, Banana 100 g, Aveia 40 g, Leite desnatado", x: 160, y: 700, w: 230 },
    { str: "250 ml", x: 160, y: 688, w: 30 },
    { str: "453", x: 400, y: 700, w: 18 },
    { str: "B2 - Ovos e pão", x: 40, y: 600, w: 80 },
  ],
};
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: 5,
      destroy: () => Promise.resolve(),
      getPage: async (n: number) => ({
        getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
        render: () => { pdf.pages.push(n); return { promise: Promise.resolve() }; },
        getTextContent: async () => ({ items: (ITEMS[n] ?? []).map((i) => ({ str: i.str, transform: [8, 0, 0, 8, i.x, i.y], width: i.w, height: 8 })) }),
      }),
    }),
  }),
}));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "worker.js" }));

import { readDemo } from "../../../../supabase/functions/_shared/docread/demo";
import { initConference } from "@/lib/domain/docImport";
import { findHighlight } from "./pdfHighlight";
import { ConferencePanel } from "./ConferencePanel";
import { PdfPagesPreview } from "./PdfPagesPreview";

const tabela = readDemo({ kind: "dieta", pages: JSON.parse(readFileSync(`${__dirname}/../../../../supabase/functions/_shared/docread/fixtures/dieta-c2663-tabela-7-dias.json`, "utf8")), isImage: false, today: "2026-12-09" });

describe("destaque do trecho (puro)", () => {
  const items = ITEMS[2].map((i) => ({ ...i, h: 8 }));
  it("acha os itens do trecho, inclusive quando a linha quebra, e ignora o resto da página", () => {
    const r = findHighlight(items, "B1 - Vitamina banana Whey 30 g, Banana 100 g, Aveia 40 g, Leite desnatado 250 ml", 600, 800);
    expect(r).toHaveLength(3); // nome do prato, ingredientes e o "250 ml" da linha de baixo; o kcal (453) e o resto da página ficam fora
    expect(r.every((x) => x.left >= 0 && x.top >= 0 && x.top < 0.2)).toBe(true);
  });
  it("trecho que não aparece inteiro: destaca o começo (a linha que o contém); sem nada parecido, nada", () => {
    expect(findHighlight(items, "B2 - Ovos e pão Ovos 2 un, Pão integral 2 fatias", 600, 800)).toHaveLength(1);
    expect(findHighlight(items, "texto que não existe nesta página", 600, 800)).toEqual([]);
  });
});

describe("PdfPagesPreview com foco", () => {
  it("desenha só as 3 primeiras páginas; foco numa página mais adiante desenha essa também", async () => {
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({})) as never;
    HTMLCanvasElement.prototype.toDataURL = vi.fn(() => "data:image/png;base64,AAA");
    pdf.pages.length = 0;
    const bytes = new ArrayBuffer(8);
    const { rerender } = render(<PdfPagesPreview bytes={bytes} />);
    await waitFor(() => expect(screen.getAllByRole("img")).toHaveLength(3));
    rerender(<PdfPagesPreview bytes={bytes} focus={{ page: 5, quote: "qualquer", seq: 1 }} />);
    expect(await screen.findByAltText("Documento enviado, página 5")).toBeInTheDocument();
    expect(pdf.pages).toEqual([1, 2, 3, 5]);
  });
});

describe("Conferência: clicar no item leva o PDF e destaca", () => {
  it("campo com 'Fonte: página 2' → destaque na página 2", async () => {
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({})) as never;
    HTMLCanvasElement.prototype.toDataURL = vi.fn(() => "data:image/png;base64,AAA");
    render(
      <ConferencePanel kind="dieta" result={tabela} state={initConference(tabela)} onChange={vi.fn()} today="2026-12-09" fileName="plano.pdf" previewUrl={null}
        isImage={false} pdfBytes={new ArrayBuffer(8)} busy={false} error={null} confirmLabel="Salvar plano" onConfirm={vi.fn()} onDiscard={vi.fn()} />,
    );
    await screen.findByAltText("Documento enviado, página 2");
    expect(screen.queryAllByTestId("pdf-destaque")).toHaveLength(0);
    fireEvent.click(within(screen.getByTestId("field-m0.i0")).getByRole("textbox"));
    await waitFor(() => expect(screen.getAllByTestId("pdf-destaque").length).toBeGreaterThan(0));
    expect(within(screen.getByTestId("field-m0.i0")).getByText(/Fonte: página 2/)).toBeTruthy();
  });
});

describe("celular: documento fora da tela", () => {
  it("mostra 'Ver trecho no documento' quando o documento está fora da tela e leva até ele", async () => {
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({})) as never;
    HTMLCanvasElement.prototype.toDataURL = vi.fn(() => "data:image/png;base64,AAA");
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ top: -2800, bottom: -2500, left: 0, right: 390, width: 390, height: 300, x: 0, y: -2800, toJSON: () => ({}) } as DOMRect);
    const into = vi.fn();
    HTMLElement.prototype.scrollIntoView = into;
    const bytes = new ArrayBuffer(8);
    const { rerender } = render(<PdfPagesPreview bytes={bytes} />);
    await screen.findByAltText("Documento enviado, página 2");
    expect(screen.queryByTestId("pdf-ver-trecho")).toBeNull();
    rerender(<PdfPagesPreview bytes={bytes} focus={{ page: 2, quote: "Almoço", seq: 1 }} />);
    fireEvent.click(await screen.findByTestId("pdf-ver-trecho"));
    expect(into).toHaveBeenCalled();
    expect(screen.queryByTestId("pdf-ver-trecho")).toBeNull();
    rect.mockRestore();
  });
  it("documento visível (computador, coluna fixa): sem o atalho", async () => {
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({})) as never;
    HTMLCanvasElement.prototype.toDataURL = vi.fn(() => "data:image/png;base64,AAA");
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ top: 68, bottom: 548, left: 0, right: 600, width: 600, height: 480, x: 0, y: 68, toJSON: () => ({}) } as DOMRect);
    const bytes = new ArrayBuffer(8);
    const { rerender } = render(<PdfPagesPreview bytes={bytes} />);
    await screen.findByAltText("Documento enviado, página 2");
    rerender(<PdfPagesPreview bytes={bytes} focus={{ page: 2, quote: "Almoço", seq: 1 }} />);
    await waitFor(() => expect(screen.getAllByTestId("pdf-destaque").length).toBeGreaterThan(0));
    expect(screen.queryByTestId("pdf-ver-trecho")).toBeNull();
    rect.mockRestore();
  });
});
