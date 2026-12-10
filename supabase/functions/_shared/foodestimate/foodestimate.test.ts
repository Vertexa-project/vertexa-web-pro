import { describe, expect, it } from "vitest";

import { estimateDemo } from "./demo";
import { parseInput, sniffImageMime } from "./input";
import { normalizeModelOutput } from "./model";
import { capItems, clampNum, macrosDisagree, sumItems } from "./totals";
import { NOTICE_AI, NOTICE_DEMO, NOTICE_DEMO_PHOTO, type FoodItem } from "./types";

const PAT = "00000000-0000-0000-0000-0000000000e1";

describe("modo demonstração (sem chave)", () => {
  it("estima o exemplo do pedido: 2 fatias de pizza de calabresa e 1 lata de coca", () => {
    const r = estimateDemo("2 fatias de pizza de calabresa e 1 lata de coca", false);
    expect(r.mode).toBe("demo");
    expect(r.items.map((i) => i.name)).toEqual(["Pizza de calabresa", "Refrigerante de cola"]);
    expect(r.items[0].quantity_text).toBe("2 fatias");
    expect(r.items[0].kcal).toBe(594);          // 2 × 110 g × 270 kcal/100 g
    expect(r.items[1].kcal).toBe(147);          // 350 ml × 42/100
    expect(r.total.kcal).toBe(741);
    expect(r.notice).toContain("Estimativa de exemplo");
    expect(r.items.every((i) => !i.uncertain)).toBe(true);
  });

  it("é determinístico: mesma entrada, mesma saída", () => {
    const a = estimateDemo("200 g de arroz, 1 bife", false);
    expect(estimateDemo("200 g de arroz, 1 bife", false)).toEqual(a);
    expect(a.items[0]).toMatchObject({ name: "Arroz branco cozido", quantity_text: "200 g", kcal: 256 });
  });

  it("entende número por extenso, vírgula decimal e quilos", () => {
    const r = estimateDemo("meia banana + duas fatias de pão de forma, 1,5 kg de leite", false);
    expect(r.items[0]).toMatchObject({ name: "Banana", quantity_text: "0,5 un." });
    expect(r.items[1]).toMatchObject({ name: "Pão de forma", kcal: 126.5 });
    expect(r.items[2].kcal).toBe(915);
  });

  it("alimento fora da tabela vira item para o paciente preencher, nunca zero escondido", () => {
    const r = estimateDemo("1 prato de moqueca", false);
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ name: "1 prato de moqueca", kcal: 0, uncertain: true });
    expect(r.notice).toContain("Alguns itens não estão na tabela");
  });

  it("foto sem texto: não finge ler o prato; devolve um item vazio e o aviso da foto", () => {
    const r = estimateDemo(null, true);
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ name: "Prato da foto", kcal: 0, uncertain: true });
    expect(r.notice).toBe(NOTICE_DEMO_PHOTO);
  });

  it("sem texto e sem foto não devolve item", () => {
    const r = estimateDemo("   ", false);
    expect(r.items).toEqual([]);
    expect(r.notice).toBe(NOTICE_DEMO);
  });

  it("a pizza de calabresa vence a pizza genérica (palavra mais longa)", () => {
    expect(estimateDemo("1 fatia de pizza", false).items[0].name).toBe("Pizza");
    expect(estimateDemo("1 fatia de pizza de calabresa", false).items[0].name).toBe("Pizza de calabresa");
  });

  it("limita a 30 itens e a quantidade a 3 kg", () => {
    const many = Array.from({ length: 40 }, () => "1 banana").join(", ");
    expect(estimateDemo(many, false).items).toHaveLength(30);
    expect(estimateDemo("50 kg de arroz", false).items[0].kcal).toBe(3840);
  });
});

describe("validação do JSON do modelo", () => {
  const ok = { items: [{ name: "Arroz", quantity_text: "150 g", kcal: 192, protein_g: 3.8, carb_g: 42, fat_g: 0.3, confidence: "alta" }] };

  it("aceita resposta boa, recalcula o total e marca como IA", () => {
    const r = normalizeModelOutput(ok)!;
    expect(r.mode).toBe("openai");
    expect(r.notice).toBe(NOTICE_AI);
    expect(r.total.kcal).toBe(192);
    expect(r.items[0].uncertain).toBe(false);
  });

  it("recusa o que não é lista de itens", () => {
    expect(normalizeModelOutput(null)).toBeNull();
    expect(normalizeModelOutput({})).toBeNull();
    expect(normalizeModelOutput({ items: [] })).toBeNull();
    expect(normalizeModelOutput({ items: [{ kcal: 10 }] })).toBeNull();
    expect(normalizeModelOutput("texto")).toBeNull();
  });

  it("número inválido ou negativo vira 0 e o item fica para conferir", () => {
    const r = normalizeModelOutput({ items: [{ name: "Bolo", quantity_text: "1", kcal: "muito", protein_g: -3, carb_g: 20, fat_g: 5, confidence: "alta" }] })!;
    expect(r.items[0]).toMatchObject({ kcal: 0, protein_g: 0, carb_g: 20, uncertain: true });
  });

  it("limita valores absurdos (kcal ≤ 5000 por item) e marca para conferir", () => {
    const r = normalizeModelOutput({ items: [{ name: "X", quantity_text: "1", kcal: 99999, protein_g: 1, carb_g: 1, fat_g: 1, confidence: "alta" }] })!;
    expect(r.items[0].kcal).toBe(5000);
    expect(r.items[0].uncertain).toBe(true);
  });

  it("confiança baixa e macros que não fecham com as calorias pedem conferência", () => {
    const low = normalizeModelOutput({ items: [{ ...ok.items[0], confidence: "baixa" }] })!;
    expect(low.items[0].uncertain).toBe(true);
    const off = normalizeModelOutput({ items: [{ ...ok.items[0], kcal: 900 }] })!;
    expect(off.items[0].uncertain).toBe(true);
  });

  it("corta nome e texto longos e mais de 30 itens", () => {
    const item = { name: "a".repeat(200), quantity_text: "b".repeat(200), kcal: 10, protein_g: 0, carb_g: 2, fat_g: 0, confidence: "alta" };
    const r = normalizeModelOutput({ items: Array.from({ length: 40 }, () => item) })!;
    expect(r.items).toHaveLength(30);
    expect(r.items[0].name).toHaveLength(80);
    expect(r.items[0].quantity_text).toHaveLength(60);
  });
});

describe("entrada da função", () => {
  it("exige a ação, texto ou foto, e a foto na pasta do próprio paciente", () => {
    expect(parseInput({ action: "x", text: "a" }, PAT)).toEqual({ ok: false, error: "invalid_request" });
    expect(parseInput({ action: "estimate" }, PAT)).toEqual({ ok: false, error: "empty" });
    expect(parseInput({ action: "estimate", text: "x".repeat(601) }, PAT)).toEqual({ ok: false, error: "text_too_long" });
    expect(parseInput({ action: "estimate", photo_path: "outro/a.jpg" }, PAT)).toEqual({ ok: false, error: "invalid_path" });
    expect(parseInput({ action: "estimate", photo_path: `${PAT}/../x.jpg` }, PAT)).toEqual({ ok: false, error: "invalid_path" });
    expect(parseInput({ action: "estimate", text: " pizza ", photo_path: `${PAT}/p1.jpg` }, PAT)).toEqual({ ok: true, text: "pizza", photoPath: `${PAT}/p1.jpg` });
  });

  it("reconhece JPEG, PNG e WebP pelos primeiros bytes (não pelo nome)", () => {
    expect(sniffImageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe("image/jpeg");
    expect(sniffImageMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe("image/png");
    expect(sniffImageMime(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0]))).toBe("image/webp");
    expect(sniffImageMime(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull();
  });
});

describe("somas", () => {
  const it1 = (kcal: number): FoodItem => ({ name: "a", quantity_text: "", kcal, protein_g: 1.15, carb_g: 2, fat_g: 0.1, uncertain: false });
  it("soma com uma casa e limita itens", () => {
    expect(sumItems([it1(10.04), it1(20.06)])).toEqual({ kcal: 30.1, protein_g: 2.3, carb_g: 4, fat_g: 0.2 });
    expect(capItems(Array.from({ length: 31 }, () => it1(1)))).toHaveLength(30);
  });
  it("clampNum e macrosDisagree", () => {
    expect(clampNum("1,5", 10)).toBe(1.5);
    expect(clampNum(-1, 10)).toBeNull();
    expect(clampNum(Infinity, 10)).toBeNull();
    expect(macrosDisagree({ kcal: 100, protein_g: 5, carb_g: 20, fat_g: 0 })).toBe(false);
    expect(macrosDisagree({ kcal: 600, protein_g: 5, carb_g: 20, fat_g: 0 })).toBe(true);
  });
});
