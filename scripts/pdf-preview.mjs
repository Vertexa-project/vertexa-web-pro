#!/usr/bin/env node
// Uso: npm run pdf:preview -- --out DIR [--only treino,receita] [--brand none|#RRGGBB]
// Renderiza cada PDF do painel com dados sintéticos (src/lib/pdf/preview/fixtures.ts) em DIR/<nome>.pdf.
import { spawnSync } from "node:child_process";
import path from "node:path";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const out = opt("out");
if (!out) {
  console.error("Uso: npm run pdf:preview -- --out DIR [--only nome,nome] [--brand none|#RRGGBB]");
  process.exit(2);
}
const env = { ...process.env, PDF_PREVIEW_OUT: path.resolve(out) };
if (opt("only")) env.PDF_PREVIEW_ONLY = opt("only");
if (opt("brand")) env.PDF_PREVIEW_BRAND = opt("brand");
const r = spawnSync("npx", ["vitest", "run", "--config", "vitest.preview.config.ts"], { stdio: "inherit", env });
process.exit(r.status ?? 1);
