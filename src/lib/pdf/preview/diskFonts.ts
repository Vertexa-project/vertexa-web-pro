/**
 * Registro das fontes por CAMINHO DE DISCO para o runner (Node). No navegador o Vite resolve o import
 * do .woff para uma URL; no vitest essa URL não existe, então os testes e o harness registram direto
 * de src/assets/fonts. A lista de famílias, pesos e arquivos vem de fonts.ts (FONT_FILES) para não divergir.
 */
import path from "node:path";
import { Font } from "@react-pdf/renderer";

import { FONT_FILES } from "../fonts";

let done = false;

/** Idempotente. Devolve as famílias registradas. */
export function registerDiskFonts(): string[] {
  const dir = path.join(process.cwd(), "src", "assets", "fonts");
  if (!done) {
    done = true;
    for (const [family, files] of Object.entries(FONT_FILES)) {
      Font.register({ family, fonts: files.map((f) => ({ src: path.join(dir, f.file), fontWeight: f.weight })) });
    }
    Font.registerHyphenationCallback((word) => [word]);
  }
  return Object.keys(FONT_FILES);
}
