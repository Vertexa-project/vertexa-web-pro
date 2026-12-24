import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

/**
 * Config só do harness de pré-visualização dos PDFs (npm run pdf:preview). Roda em Node puro:
 * sob jsdom o @react-pdf gera subconjuntos de fonte quebrados (texto some nos leitores), então este
 * runner não usa o setup do jsdom da suíte normal.
 */
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(projectRoot, "src") } },
  test: { environment: "node", include: ["src/lib/pdf/preview/preview.test.tsx", "src/lib/pdf/pdfRules.test.tsx", "src/lib/pdf/guiaIc/GuiaIcPdf.test.tsx", "src/lib/pdf/analysis/analysisReport.test.tsx"] },
});
