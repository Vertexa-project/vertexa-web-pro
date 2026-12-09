import { afterEach, describe, expect, it } from "vitest";

import { findTarget, isTourPending, placeCard, stepBody, TOUR_VERSION } from "./tourEngine";

describe("isTourPending", () => {
  it("quem nunca viu (0) ou viu versão antiga precisa ver; quem viu a atual não", () => {
    expect(isTourPending(0)).toBe(true);
    expect(isTourPending(TOUR_VERSION - 1)).toBe(true);
    expect(isTourPending(TOUR_VERSION)).toBe(false);
    expect(isTourPending(TOUR_VERSION + 1)).toBe(false);
    expect(isTourPending(1, 2)).toBe(true);
  });
  it("sem resposta do servidor (carregando ou erro) não abre sozinho", () => {
    expect(isTourPending(undefined)).toBe(false);
    expect(isTourPending(null)).toBe(false);
  });
});

describe("placeCard", () => {
  const vp = { w: 390, h: 800 };
  const card = { w: 340, h: 200 };
  it("sem alvo, centraliza", () => {
    const p = placeCard(null, vp, card);
    expect(p.side).toBe("center");
    expect(p.left).toBe(25);
    expect(p.top).toBe(300);
  });
  it("alvo na barra de baixo: balão acima, dentro da tela", () => {
    const p = placeCard({ top: 736, left: 10, width: 70, height: 64 }, vp, card);
    expect(p.side).toBe("above");
    expect(p.top + card.h).toBeLessThanOrEqual(736);
    expect(p.left).toBeGreaterThanOrEqual(12);
    expect(p.left + card.w).toBeLessThanOrEqual(vp.w - 12);
  });
  it("alvo no topo: balão abaixo", () => {
    const p = placeCard({ top: 10, left: 300, width: 60, height: 40 }, vp, card);
    expect(p.side).toBe("below");
    expect(p.top).toBe(62);
    expect(p.left + card.w).toBeLessThanOrEqual(vp.w - 12);
  });
  it("sem espaço nem acima nem abaixo, vai ao centro e nunca sai da tela", () => {
    const p = placeCard({ top: 20, left: 20, width: 350, height: 760 }, vp, card);
    expect(p.side).toBe("center");
    expect(p.top).toBeGreaterThanOrEqual(12);
    expect(p.top + card.h).toBeLessThanOrEqual(vp.h - 12);
  });
  it("tela menor que o balão: encosta na margem em vez de ficar negativo", () => {
    const p = placeCard(null, { w: 300, h: 150 }, { w: 340, h: 200 });
    expect(p.left).toBe(12);
    expect(p.top).toBe(12);
  });
});

describe("findTarget", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });
  function add(id: string, size: { w: number; h: number }) {
    const el = document.createElement("div");
    el.setAttribute("data-tour", id);
    el.getBoundingClientRect = () => ({ top: 0, left: 0, right: size.w, bottom: size.h, width: size.w, height: size.h, x: 0, y: 0, toJSON: () => ({}) });
    document.body.appendChild(el);
    return el;
  }
  it("pula alvo invisível (0x0) e usa o próximo seletor", () => {
    add("a", { w: 0, h: 0 });
    const b = add("b", { w: 50, h: 20 });
    const found = findTarget({ targets: ['[data-tour="a"]', '[data-tour="b"]'] });
    expect(found?.el).toBe(b);
    expect(found?.index).toBe(1);
  });
  it("sem alvo na tela ou seletor inválido devolve null", () => {
    expect(findTarget({ targets: ['[data-tour="nada"]', "###"] })).toBeNull();
    expect(findTarget({})).toBeNull();
  });
});

describe("stepBody", () => {
  const step = { id: "x", title: "t", body: "normal", fallbackBody: "no celular" };
  it("usa o texto alternativo só quando valeu o 2º alvo em diante", () => {
    expect(stepBody(step, 0)).toBe("normal");
    expect(stepBody(step, 1)).toBe("no celular");
    expect(stepBody(step, null)).toBe("normal");
    expect(stepBody({ id: "y", title: "t", body: "b" }, 1)).toBe("b");
  });
});
