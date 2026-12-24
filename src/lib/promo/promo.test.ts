import { describe, expect, it } from "vitest";

import { inkOn, PROMO_FORMATS, promoFileName, siteButton, siteFrame, validReviewLink } from "./promo";
import { QR_MAX_BYTES, qrMatrix } from "./qr";

describe("QR", () => {
  it("tamanho cresce com o texto e os três cantos estão no lugar", () => {
    for (const [len, side] of [[10, 21], [26, 25], [100, 41], [QR_MAX_BYTES, 57]] as const) {
      const m = qrMatrix("a".repeat(len));
      expect(m).toHaveLength(side);
      for (const [x, y] of [[0, 0], [side - 7, 0], [0, side - 7]]) expect(m[y].slice(x, x + 7).every(Boolean)).toBe(true);
    }
  });
  it("texto longo demais avisa em vez de gerar código errado", () => {
    expect(() => qrMatrix("a".repeat(QR_MAX_BYTES + 1))).toThrow("QR_TOO_LONG");
  });
});
describe("materiais", () => {
  it("papel sai em PDF no tamanho real e o resto em imagem", () => {
    expect(PROMO_FORMATS.cartao.pdf!.w).toBeCloseTo(240.9, 0);
    expect(promoFileName("agendar", "cartaz")).toBe("agendar-consulta-cartaz.pdf");
    expect(promoFileName("avaliar", "quadrada")).toBe("avaliar-clinica-quadrada.png");
  });
  it("texto legível sobre a cor da clínica", () => {
    expect(inkOn("#0E7490")).toBe("#FFFFFF");
    expect(inkOn("#FFE066")).toBe("#111111");
    expect(inkOn("inválida")).toBe(inkOn("#FF4D1F"));
  });
  it("código do site não deixa o nome da clínica virar HTML", () => {
    expect(siteFrame("https://x.test/agendar/a", '"><script>')).not.toContain("<script>");
    expect(siteButton("https://x.test/agendar/a", "#0E7490")).toContain('href="https://x.test/agendar/a"');
  });
  it("link de avaliação precisa ser https", () => {
    expect(validReviewLink("https://g.page/r/x/review")).toBe(true);
    expect(validReviewLink("http://g.page/r")).toBe(false);
    expect(validReviewLink("javascript:alert(1)")).toBe(false);
  });
});
