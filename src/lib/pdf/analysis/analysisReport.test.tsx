// @vitest-environment node
import { describe, expect, it } from "vitest";

import { registerDiskFonts } from "../preview/diskFonts";
import { PREVIEW_DOCS } from "../preview/documents";
import { inspectPdf, renderBytes } from "../preview/pdfInspect";
import { VisualReport } from "./VisualReport";
import { analysisInput, analysisModel, analysisPhotos } from "../preview/analysisFixtures";

registerDiskFonts();

const render = async (element: unknown) => inspectPdf(await renderBytes(element));
const text = (pages: Awaited<ReturnType<typeof render>>) => pages.flatMap((p) => p.lines).join(" ");
const doc = (name: string) => PREVIEW_DOCS.find((d) => d.name === name)!.element();

describe("relatório de análise no arquivo gerado", () => {
  it("visual com 4 páginas, técnica com 5, sem página em branco", async () => {
    for (const [name, total] of [["20-analise-visual", 4], ["21-analise-tecnica", 5], ["22-analise-quase-sem-dados", 1], ["23-analise-tecnica-quase-sem-dados", 1]] as const) {
      const pages = await render(doc(name));
      expect(pages.length, name).toBe(total);
      expect(pages.every((p) => p.lines.length > 8), name).toBe(true);
    }
  }, 120000);

  it("próximos passos sai uma vez em cada versão", async () => {
    for (const name of ["20-analise-visual", "21-analise-tecnica"]) expect(text(await render(doc(name))).match(/Próximos passos/g)?.length, name).toBe(1);
  }, 120000);

  it("trocar o par de fotos muda o PDF", async () => {
    const photos = analysisPhotos();
    const other = photos.map((p) => ({ ...p, before: { ...p.before!, date: "2026-11-05" } }));
    const make = (views: typeof photos) => render(<VisualReport model={analysisModel(analysisInput())} photos={views} images={{ front: photos[0]!.before!.uri!, back: photos[0]!.before!.uri! }} />);
    const [a, b] = [text(await make(photos)), text(await make(other))];
    expect(a).toContain("21/09/2026");
    expect(b).toContain("05/11/2026");
    expect(b).not.toContain("21/09/2026");
  }, 60000);
});
