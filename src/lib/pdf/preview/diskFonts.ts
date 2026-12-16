/**
 * Registro de fontes por CAMINHO DE DISCO para o runner (Node). No navegador o Vite resolve o import
 * do .woff para uma URL; no vitest essa URL não existe, então os testes e o harness registram direto
 * do disco. Registra o que existir: Inter/PlusJakarta (node_modules) e, quando já tiverem sido
 * adicionadas ao repositório, Geist/Geist Mono (src/assets/fonts). Assim o mesmo harness roda no
 * commit antigo (foto "antes") e no novo.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { Font } from "@react-pdf/renderer";

const root = process.cwd();
const ok = (p: string) => existsSync(p);

export function registerDiskFonts(): string[] {
  const done: string[] = [];
  const nm = (pkg: string, f: string) => path.join(root, "node_modules", "@fontsource", pkg, "files", f);

  const inter = [400, 500, 600, 700].map((w) => ({ src: nm("inter", `inter-latin-${w}-normal.woff`), fontWeight: w }));
  if (inter.every((f) => ok(f.src))) {
    Font.register({ family: "Inter", fonts: inter });
    done.push("Inter");
  }
  const jak = [600, 700, 800].map((w) => ({ src: nm("plus-jakarta-sans", `plus-jakarta-sans-latin-${w}-normal.woff`), fontWeight: w }));
  if (jak.every((f) => ok(f.src))) {
    Font.register({ family: "PlusJakarta", fonts: jak });
    done.push("PlusJakarta");
  }

  const assets = (f: string) => path.join(root, "src", "assets", "fonts", f);
  const geist = [300, 400, 500, 600].map((w) => ({ src: assets(`geist-latin-${w}-normal.woff`), fontWeight: w }));
  if (geist.every((f) => ok(f.src))) {
    Font.register({ family: "Geist", fonts: geist });
    done.push("Geist");
  }
  const mono = [400, 500].map((w) => ({ src: assets(`geist-mono-latin-${w}-normal.woff`), fontWeight: w }));
  if (mono.every((f) => ok(f.src))) {
    Font.register({ family: "GeistMono", fonts: mono });
    done.push("GeistMono");
  }
  Font.registerHyphenationCallback((word) => [word]);
  return done;
}
