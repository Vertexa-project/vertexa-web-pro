import { describe, expect, it } from "vitest";

import { parseItemLine } from "./parseText";

const p = (s: string) => parseItemLine(s);

describe("quantidade e unidade no texto do item (Quadro #3181, D227)", () => {
  it.each([
    ["Leite 200 mL", { nome: "Leite", quantidade: 200, unidade: "ml", medida_caseira: "" }],
    ["Leite 200ml", { nome: "Leite", quantidade: 200, unidade: "ml", medida_caseira: "" }],
    ["200 mL de leite", { nome: "Leite", quantidade: 200, unidade: "ml", medida_caseira: "" }],
    ["Aveia 30 g", { nome: "Aveia", quantidade: 30, unidade: "g", medida_caseira: "" }],
    ["Aveia 30g", { nome: "Aveia", quantidade: 30, unidade: "g", medida_caseira: "" }],
    ["Banana 65 g", { nome: "Banana", quantidade: 65, unidade: "g", medida_caseira: "" }],
    ["65g de banana", { nome: "Banana", quantidade: 65, unidade: "g", medida_caseira: "" }],
    ["Banana (65 g)", { nome: "Banana", quantidade: 65, unidade: "g", medida_caseira: "" }],
    ["banana - 65 g", { nome: "Banana", quantidade: 65, unidade: "g", medida_caseira: "" }],
    ["Banana: 65 g", { nome: "Banana", quantidade: 65, unidade: "g", medida_caseira: "" }],
    ["Leite integral 2% 200 ml", { nome: "Leite integral 2%", quantidade: 200, unidade: "ml", medida_caseira: "" }],
    ["Arroz 1,5 kg", { nome: "Arroz", quantidade: 1500, unidade: "g", medida_caseira: "" }],
    ["Suco 0,5 l", { nome: "Suco", quantidade: 500, unidade: "ml", medida_caseira: "" }],
    ["1 unidade de banana", { nome: "Banana", quantidade: 1, unidade: "un", medida_caseira: "" }],
    ["Banana 1 unidade", { nome: "Banana", quantidade: 1, unidade: "un", medida_caseira: "" }],
    ["Ovo 2 un", { nome: "Ovo", quantidade: 2, unidade: "un", medida_caseira: "" }],
    ["2 un de ovo", { nome: "Ovo", quantidade: 2, unidade: "un", medida_caseira: "" }],
    ["Banana 1 unidade (65 g)", { nome: "Banana", quantidade: 65, unidade: "g", medida_caseira: "1 unidade" }],
    ["Azeite 1 colher de sopa (15 g)", { nome: "Azeite", quantidade: 15, unidade: "g", medida_caseira: "1 colher de sopa" }],
    ["1 colher de sopa de azeite (15 g)", { nome: "Azeite", quantidade: 15, unidade: "g", medida_caseira: "1 colher de sopa" }],
    ["Leite de soja 1/2 xícara", { nome: "Leite de soja", quantidade: null, unidade: "g", medida_caseira: "1/2 xícara" }],
    ["1/2 xícara de aveia", { nome: "Aveia", quantidade: null, unidade: "g", medida_caseira: "1/2 xícara" }],
    ["Arroz 4 colheres de sopa", { nome: "Arroz", quantidade: null, unidade: "g", medida_caseira: "4 colheres de sopa" }],
    ["Pão integral 2 fatias (50 g)", { nome: "Pão integral", quantidade: 50, unidade: "g", medida_caseira: "2 fatias" }],
    ["2 ovos (cozidos)", { nome: "Ovos", quantidade: 2, unidade: "un", medida_caseira: "cozidos" }],
    ["2 ovos (100 g)", { nome: "Ovos", quantidade: 2, unidade: "un", medida_caseira: "100 g" }],
    ["Arroz (4 colheres de sopa)", { nome: "Arroz", quantidade: null, unidade: "g", medida_caseira: "4 colheres de sopa" }],
    ["Café, se tolerado", { nome: "Café, se tolerado", quantidade: null, unidade: "g", medida_caseira: "" }],
  ])("%s", (txt, want) => {
    expect(p(txt)).toEqual(want);
  });

  it.each([
    ["2 ovos", { nome: "Ovos", quantidade: 2, unidade: "un", medida_caseira: "" }],
    ["Ovos 2", { nome: "Ovos", quantidade: 2, unidade: "un", medida_caseira: "" }],
    ["Ovo x2", { nome: "Ovo", quantidade: 2, unidade: "un", medida_caseira: "" }],
    ["Ovo X 3", { nome: "Ovo", quantidade: 3, unidade: "un", medida_caseira: "" }],
    ["2 fatias de pão", { nome: "Pão", quantidade: 2, unidade: "un", medida_caseira: "2 fatias" }],
    ["Pão integral 2 fatias", { nome: "Pão integral", quantidade: 2, unidade: "un", medida_caseira: "2 fatias" }],
    ["1 xícara de leite", { nome: "Leite", quantidade: null, unidade: "g", medida_caseira: "1 xícara" }],
    ["Leite 1 copo (200 ml)", { nome: "Leite", quantidade: 200, unidade: "ml", medida_caseira: "1 copo" }],
    ["Ômega 3", { nome: "Ômega 3", quantidade: null, unidade: "g", medida_caseira: "" }],
  ])("número solto e medida de peças (D229): %s", (txt, want) => {
    expect(p(txt)).toEqual(want);
  });

  it("nome nunca fica com a quantidade colada", () => {
    for (const t of ["Ovos 2", "Ovo x2", "Leite 200 mL", "Aveia 30 g", "Banana 65 g", "Pão 2 fatias", "Whey 1 scoop"]) expect(p(t)?.nome).not.toMatch(/\d/);
  });
});
