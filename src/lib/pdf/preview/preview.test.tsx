/**
 * Harness de pré-visualização dos PDFs. Só roda quando PDF_PREVIEW_OUT está definido (use
 * `npm run pdf:preview -- --out DIR`, que usa vitest.preview.config.ts em Node puro); na suíte normal fica pulado.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pdf } from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";

import { PREVIEW_DOCS } from "./documents";
import { registerDiskFonts } from "./diskFonts";

const OUT = process.env.PDF_PREVIEW_OUT;

describe.skipIf(!OUT)("pré-visualização dos PDFs", () => {
  it("renderiza cada documento para o diretório de saída", async () => {
    const out = path.resolve(OUT as string);
    mkdirSync(out, { recursive: true });
    const fonts = registerDiskFonts();
    const only = (process.env.PDF_PREVIEW_ONLY ?? "").split(",").filter(Boolean);
    const failures: string[] = [];
    const lines: string[] = [`fontes: ${fonts.join(", ") || "nenhuma"}`];
    for (const d of PREVIEW_DOCS) {
      if (only.length && !only.some((o) => d.name.includes(o))) continue;
      try {
        const t0 = performance.now();
        const stream = await pdf(d.element() as never).toBuffer();
        const chunks: Buffer[] = [];
        for await (const c of stream as unknown as AsyncIterable<Buffer>) chunks.push(Buffer.from(c));
        const buf = Buffer.concat(chunks);
        writeFileSync(path.join(out, `${d.name}.pdf`), buf);
        lines.push(`ok   ${d.name}.pdf (${Math.round(buf.length / 1024)} KB, ${Math.round(performance.now() - t0)} ms)`);
      } catch (e) {
        failures.push(d.name);
        lines.push(`FALHA ${d.name}: ${(e as Error).message}`);
      }
    }
    writeFileSync(path.join(out, "MANIFESTO.txt"), lines.join("\n") + "\n");
    console.log(lines.join("\n"));
    expect(failures).toEqual([]);
  }, 300000);
});
