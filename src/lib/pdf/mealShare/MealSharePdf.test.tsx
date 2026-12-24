import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { Font, pdf } from "@react-pdf/renderer";

import { buildView } from "@/lib/domain/mealShare/view";
import { inTwemojiSet, twemojiName, TWEMOJI_SET } from "@/lib/domain/mealShare/emojiSet";
import { registerMealShareAssets } from "./registerAssets";
import { MealSharePdf } from "./MealSharePdf";
import { SAMPLE_PLAN, SAMPLE_PLAN_FOODS } from "./sample";
import { PAGE_PT } from "./tokens";
import { inspectPdf } from "../preview/pdfInspect";

const root = process.cwd();
const asset = (f: string) => path.join(root, "src/lib/pdf/mealShare/assets", f);
// Mesmo caminho da produção (toBlob). O toBuffer do runner jsdom corrompe os bytes das imagens.
const bytesOf = async (doc: React.ReactElement): Promise<Buffer> => {
  const blob = await pdf(doc as never).toBlob();
  const ab = await new Promise<ArrayBuffer>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(blob);
  });
  return Buffer.from(ab);
};

// Fontes por caminho de disco (o import do Vite vira URL e não existe no runner); o Twemoji também vem do disco.
function registerFromDisk(): void {
  void Font;
  registerMealShareAssets({
    sans: [300, 400, 500, 600].map((w) => ({ src: asset(`geist-latin-${w}-normal.ttf`), fontWeight: w })),
    mono: [400, 500].map((w) => ({ src: asset(`geist-mono-latin-${w}-normal.ttf`), fontWeight: w })),
    emojiBase: path.join(root, "public/twemoji") + "/",
  });
}

const index = new Map(SAMPLE_PLAN_FOODS.map((f) => [f.id, f]));
const render = (over: Partial<Parameters<typeof MealSharePdf>[0]> = {}, plan = SAMPLE_PLAN) =>
  bytesOf(<MealSharePdf view={buildView(plan, index)} clinicName="Clínica Exemplo" logoUri={null} color={null} wordmarkSrc={asset("vertexa-wordmark.png")} {...over} />);

describe("PDF do plano alimentar compartilhável", () => {
  registerFromDisk();

  it("gera PDF 104 x 225 mm, uma página por refeição, com as páginas esperadas", async () => {
    const buf = await render();
    const txt = buf.toString("latin1");
    expect(txt.startsWith("%PDF-")).toBe(true);
    const boxes = [...txt.matchAll(/\/MediaBox \[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(boxes.length).toBeGreaterThanOrEqual(6); // capa + 4 refeições + rotina (opção que não cabe pode gerar mais)
    for (const [w, h] of boxes) {
      expect(w).toBeCloseTo(PAGE_PT.width, 1);
      expect(h).toBeCloseTo(PAGE_PT.height, 1);
    }
    expect(buf.length).toBeLessThan(1_000_000);
    const out = process.env.MEALSHARE_PREVIEW_OUT;
    if (out) fs.writeFileSync(out, buf);
  }, 60000);

  it("fontes Geist e Twemoji embutidos; sem texto de CDN", async () => {
    const txt = (await render()).toString("latin1");
    expect(txt).toMatch(/Geist/);
    expect(txt).toContain("/Subtype /Image");
    expect(txt).not.toMatch(/https?:\/\//);
  }, 60000);

  it("sinal que o Geist não tem sai trocado, sem virar outra letra por cima do número; emoji continua (D306)", async () => {
    const view = buildView(SAMPLE_PLAN, index);
    const m = view.refeicoes[0];
    const buf = await render({ view: { ...view, kcalDia: "≈ 1.712", refeicoes: [{ ...m, nome: "Fibras ≥ 25 g" }, ...view.refeicoes.slice(1)] } });
    expect(buf.toString("latin1")).toContain("/Subtype /Image");
    const text = (await inspectPdf(new Uint8Array(buf))).flatMap((p) => p.lines).join(" ");
    expect(text).toMatch(/~ ?1\.712/);
    expect(text).toContain("Fibras >= 25 g");
    expect(text).not.toMatch(/H ?1\.712/);
  }, 60000);

  it("plano sem valores e sem refeição não quebra", async () => {
    const vazio = { ...SAMPLE_PLAN, refeicoes: [], orientacoes: [] };
    expect((await render({}, vazio)).toString("latin1").startsWith("%PDF-")).toBe(true);
    const semValor = { ...SAMPLE_PLAN, refeicoes: SAMPLE_PLAN.refeicoes.slice(0, 1).map((m) => ({ ...m, opcoes: m.opcoes.map((o) => ({ ...o, itens: o.itens.map((i) => ({ ...i, alimento_id: null })) })) })) };
    expect((await render({}, semValor)).toString("latin1").startsWith("%PDF-")).toBe(true);
  }, 60000);

  it("usa a cor da clínica quando existe e o laranja do manual quando não", async () => {
    const com = (await render({ color: "#11764A" })).toString("latin1");
    const sem = (await render()).toString("latin1");
    expect(com).not.toBe(sem);
  }, 60000);
});

describe("Twemoji embutido", () => {
  it("todo emoji do conjunto tem o PNG em public/twemoji e cobre os emojis do plano de exemplo", () => {
    for (const e of TWEMOJI_SET) expect(fs.existsSync(path.join(root, "public/twemoji", `${twemojiName(e)}.png`)), e).toBe(true);
    const used = new Set<string>();
    for (const m of SAMPLE_PLAN.refeicoes) used.add(m.emoji);
    for (const g of SAMPLE_PLAN.orientacoes) used.add(g.emoji);
    for (const f of SAMPLE_PLAN_FOODS) if (f.emoji) used.add(f.emoji);
    for (const e of used) expect(inTwemojiSet(e), e).toBe(true);
  });
});
