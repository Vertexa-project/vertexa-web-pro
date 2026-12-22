import { describe, expect, it } from "vitest";

import { clampCrop, cropOf, frameStyle, panCrop, sourceRect, storedCrop } from "./photoFrame";

const pct = (s: string) => Number(s.replace("%", ""));
/** largura/altura do que é desenhado, num quadro 3:4 de 300×400 */
const drawnRatio = (s: { width: string; height: string }) => (pct(s.width) * 3) / (pct(s.height) * 4);

describe("enquadramento da foto de evolução", () => {
  it("retrato e paisagem nunca distorcem, em qualquer zoom", () => {
    for (const ratio of [900 / 1200, 1600 / 900, 1, 500 / 1500]) {
      for (const zoom of [1, 1.7, 5]) expect(drawnRatio(frameStyle({ x: 0.3, y: 0.8, zoom }, ratio))).toBeCloseTo(ratio, 6);
    }
  });

  it("zoom 1 é a foto inteira e grava nulo", () => {
    expect(storedCrop({ x: 0.1, y: 0.9, zoom: 1 }, 16 / 9)).toBeNull();
    expect(frameStyle({ x: 0.1, y: 0.9, zoom: 1 }, 16 / 9)).toMatchObject({ width: "100%", left: "0%" });
  });

  it("não deixa vão: a foto maior que o quadro continua cobrindo, mesmo arrastando além da borda", () => {
    const c = panCrop({ x: 0.5, y: 0.5, zoom: 3 }, 16 / 9, 99, -99);
    const s = frameStyle(c, 16 / 9);
    expect(pct(s.left)).toBeCloseTo(0, 6);
    expect(pct(s.top) + pct(s.height)).toBeCloseTo(100, 6);
    expect(clampCrop({ x: 0, y: 0, zoom: 9 }, 1).zoom).toBe(5);
  });

  it("o pedaço recortado para o PDF é o que a tela mostra e fica dentro da foto", () => {
    const r = sourceRect({ x: 0.5, y: 0.5, zoom: 2 }, 900, 1200);
    expect(r).toEqual({ sx: 225, sy: 300, sw: 450, sh: 600 });
    const wide = sourceRect({ x: 1, y: 0.5, zoom: 2 }, 1600, 900);
    expect(wide.sx + wide.sw).toBe(1600);
    expect(wide).toMatchObject({ sy: 0, sh: 900, sw: 800 });
  });

  it("foto antiga (sem colunas) não tem enquadramento", () => {
    expect(cropOf({})).toBeNull();
    expect(cropOf({ crop_x: 0.5, crop_y: 0.5, crop_zoom: "2.000" })).toEqual({ x: 0.5, y: 0.5, zoom: 2 });
  });
});
