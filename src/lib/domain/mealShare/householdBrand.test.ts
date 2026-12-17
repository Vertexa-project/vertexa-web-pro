import { describe, expect, it } from "vitest";

import { blockColor, contrastWithWhite } from "./brandColor";
import { householdFor, linkItemToFood } from "./editPlan";
import type { Food, ShareItem } from "./types";

const banana: Food = { id: "b", name: "Banana", source: "TACO", taco_name: null, category: null, brand: null, emoji: "🍌", household_default: "1 unidade pequena (80 g)", grams_per_unit: 80, base_unit: "g", kcal_100: 98, protein_100: 1.3, carb_100: 26, fat_100: 0.1, name_norm: "banana" };
const mk = (q: number | null, u: ShareItem["unidade"] = "g", medida = ""): ShareItem => ({ id: "i", nome: "Banana", alimento_id: null, quantidade: q, unidade: u, medida_caseira: medida });

describe("medida caseira padrão ao usar um alimento da base", () => {
  it("só preenche quando a quantidade bate", () => {
    expect(linkItemToFood(mk(80), banana).medida_caseira).toBe("1 unidade pequena (80 g)");
    expect(linkItemToFood(mk(1, "un"), banana).medida_caseira).toBe("1 unidade pequena (80 g)");
  });
  it("130 g não recebe '80 g': recalcula em meias unidades", () => {
    const l = linkItemToFood(mk(130), banana);
    expect(l.medida_caseira).toBe("≈ 1½ unidade pequena");
    expect(l.medida_caseira).not.toContain("80");
  });
  it("quantidade que não vira ½ ou 1½ unidade, sem peso por unidade ou sem quantidade: vazio para o profissional", () => {
    expect(householdFor(mk(300), banana)).toBe("");
    expect(householdFor(mk(130), { ...banana, grams_per_unit: null })).toBe("");
    expect(householdFor(mk(null), banana)).toBe("");
  });
  it("medida que o profissional já escreveu fica", () => {
    expect(linkItemToFood(mk(130, "g", "1 banana grande"), banana).medida_caseira).toBe("1 banana grande");
  });
});

describe("cor do bloco (guia da marca white-label)", () => {
  it("sem cor da clínica: laranja do manual #FF4D1F", () => {
    expect(blockColor(null)).toBe("#FF4D1F");
    expect(blockColor("lixo")).toBe("#FF4D1F");
  });
  it("cor escura da clínica fica como está", () => {
    expect(blockColor("#11764A")).toBe("#11764A");
  });
  it("cor clara demais é escurecida só no fundo até 4,5:1 com texto branco, mantendo o matiz", () => {
    const out = blockColor("#FFD54F");
    expect(out).not.toBe("#FFD54F");
    expect(contrastWithWhite(out)).toBeGreaterThanOrEqual(4.5);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(out.slice(i, i + 2), 16));
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
  });
});
