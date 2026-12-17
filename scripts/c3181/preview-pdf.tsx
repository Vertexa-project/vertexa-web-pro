// Gera o PDF de exemplo do plano alimentar compartilhável com dados SINTÉTICOS (Quadro #3181), em Node (sem navegador).
// Uso: npx vite-node scripts/c3181/preview-pdf.tsx <saida.pdf> [#cor-da-clinica]
import fs from "node:fs";
import path from "node:path";
import { pdf } from "@react-pdf/renderer";

import { buildView } from "../../src/lib/domain/mealShare/view";
import { MealSharePdf } from "../../src/lib/pdf/mealShare/MealSharePdf";
import { registerMealShareAssets } from "../../src/lib/pdf/mealShare/registerAssets";
import { SAMPLE_PLAN, SAMPLE_PLAN_FOODS } from "../../src/lib/pdf/mealShare/sample";

const root = process.cwd();
const asset = (f: string) => path.join(root, "src/lib/pdf/mealShare/assets", f);
const out = process.argv[2] ?? "preview-3181.pdf";
const color = process.argv[3] ?? null;

registerMealShareAssets({
  sans: [300, 400, 500, 600].map((w) => ({ src: asset(`geist-latin-${w}-normal.ttf`), fontWeight: w })),
  mono: [400, 500].map((w) => ({ src: asset(`geist-mono-latin-${w}-normal.ttf`), fontWeight: w })),
  emojiBase: path.join(root, "public/twemoji") + "/",
});

const view = buildView(SAMPLE_PLAN, new Map(SAMPLE_PLAN_FOODS.map((f) => [f.id, f])));
const stream = await pdf(<MealSharePdf view={view} clinicName="Clínica Exemplo" logoUri={null} color={color} wordmarkSrc={asset("vertexa-wordmark.png")} />).toBuffer();
const chunks: Buffer[] = [];
for await (const c of stream as unknown as AsyncIterable<Buffer>) chunks.push(Buffer.from(c));
const buf = Buffer.concat(chunks);
fs.writeFileSync(out, buf);
console.log(`${out}: ${buf.length} bytes`);
