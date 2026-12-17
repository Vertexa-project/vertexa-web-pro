// Gera src/lib/pdf/guiaIc/icons.ts: o desenho (traços SVG) dos ícones de linha do guia, extraído do lucide-react (licença ISC) já instalado.
// Ícones por NOME da biblioteca (campo "icone"); o PDF os desenha como Svg do @react-pdf, na cor da clínica. Uso: node scripts/c3183/build-icons.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const lib = JSON.parse(readFileSync(join(root, "supabase/functions/_shared/guiaIc/biblioteca-ic.json"), "utf8"));
const names = new Set();
const walk = (v) => {
  if (Array.isArray(v)) v.forEach(walk);
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { if (k === "icone" && typeof x === "string") names.add(x); else if (k === "icones" && Array.isArray(x)) x.forEach((n) => names.add(n)); else walk(x); }
};
walk(lib.secoes);
const out = {};
for (const n of [...names].sort()) {
  const src = readFileSync(join(root, "node_modules/lucide-react/dist/esm/icons", `${n}.js`), "utf8");
  const m = /createLucideIcon\("[^"]+",\s*(\[[\s\S]*?\])\);/.exec(src);
  if (!m) throw new Error(`ícone ${n} sem desenho`);
  const nodes = new Function(`return ${m[1]}`)();
  out[n] = nodes.map(([tag, attrs]) => { const { key: _k, ...rest } = attrs; return [tag, rest]; });
}
const body = `// GERADO por scripts/c3183/build-icons.mjs a partir do lucide-react (ISC). Não edite à mão.\nexport type IconNode = [tag: string, attrs: Record<string, string | number>];\nexport const ICONS: Record<string, IconNode[]> = ${JSON.stringify(out, null, 1)};\n`;
writeFileSync(join(root, "src/lib/pdf/guiaIc/icons.ts"), body);
console.log("ícones:", Object.keys(out).length);
