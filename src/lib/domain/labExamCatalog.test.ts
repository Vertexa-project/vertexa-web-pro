import { describe, expect, it } from "vitest";

import {
  addAllLabs, cleanLabName, groupLabExams, hasLab, LAB_CATALOG, LAB_GROUPS, labBaseJustification, labRequestsText, labTextFits, parseLabRequests, searchLabExams, toggleLab,
} from "./labExamCatalog";
import { countRequestedExams, LAB_BLOCK_TITLE } from "./labExamCatalog";

const names = (q: string) => searchLabExams(q).map((e) => e.name);

describe("catálogo de exames laboratoriais", () => {
  it("tem cerca de 100 exames, sem nome repetido, todos nos 12 grupos pedidos", () => {
    expect(LAB_CATALOG.length).toBeGreaterThanOrEqual(95);
    expect(new Set(LAB_CATALOG.map((e) => e.name.toLowerCase())).size).toBe(LAB_CATALOG.length);
    expect(LAB_GROUPS).toHaveLength(12);
    expect(groupLabExams(LAB_CATALOG).map((g) => g.group)).toEqual([...LAB_GROUPS]);
    for (const e of LAB_CATALOG) expect(e.name.length).toBeLessThanOrEqual(80);
  });
  it("traz os exames do vídeo e do check-up", () => {
    for (const n of ["Ureia", "Creatinina", "TSH", "T4 livre", "Triglicerídeos", "TGP (ALT)", "TGO (AST)", "Sódio", "Potássio", "Cálcio total", "Relação albumina/creatinina urinária", "Hemograma completo", "Ferritina", "Hemoglobina glicada (HbA1c)", "HOMA-IR", "PCR ultrassensível (PCR-us)", "Cistatina C", "Urina tipo 1 (EAS)", "25-hidroxivitamina D", "Vitamina B12", "Zinco", "Magnésio", "PSA total e livre"]) {
      expect(LAB_CATALOG.map((e) => e.name), n).toContain(n);
    }
  });
});

describe("busca", () => {
  it("sem acento e sem maiúscula", () => {
    expect(names("calcio")).toContain("Cálcio total");
    expect(names("TRIGLICERIDEOS")).toEqual(["Triglicerídeos"]);
    expect(names("potassio")).toEqual(["Potássio"]);
  });
  it("por sigla: TGP acha ALT e vice-versa; TGO acha AST", () => {
    expect(names("tgp")).toEqual(["TGP (ALT)"]);
    expect(names("ALT")).toContain("TGP (ALT)");
    expect(names("ast")).toContain("TGO (AST)");
    expect(names("t4")).toContain("T4 livre");
    expect(names("tsh")[0]).toBe("TSH");
  });
  it("por nome por extenso e por várias palavras", () => {
    expect(names("hormonio tireoestimulante")).toEqual(["TSH"]);
    expect(names("albumina creatinina")).toEqual(["Relação albumina/creatinina urinária"]);
    expect(names("glicada")).toEqual(["Hemoglobina glicada (HbA1c)"]);
    expect(names("colesterol")).toContain("HDL-colesterol");
  });
  it("vazio devolve tudo; sem resultado devolve vazio", () => {
    expect(searchLabExams("  ")).toHaveLength(LAB_CATALOG.length);
    expect(names("zzzz")).toEqual([]);
  });
});

describe("marcar e montar o texto", () => {
  it("marca e desmarca mantendo a ordem, sem repetir (ignora caixa e acento)", () => {
    let l: string[] = [];
    l = toggleLab(l, "TSH"); l = toggleLab(l, "Cálcio total"); l = toggleLab(l, "T4 livre");
    expect(l).toEqual(["TSH", "Cálcio total", "T4 livre"]);
    expect(toggleLab(l, "calcio TOTAL")).toEqual(["TSH", "T4 livre"]);
    expect(hasLab(l, "tsh")).toBe(true);
  });
  it("texto do pedido: em ordem, separado por «; »", () => {
    expect(labRequestsText(["TSH", " T4 livre ", "", "TGP (ALT)"])).toBe("TSH; T4 livre; TGP (ALT)");
    expect(labRequestsText([])).toBe("");
  });
  it("aplicar grupo junta sem repetir e o texto volta à lista", () => {
    expect(parseLabRequests("TSH; T4 livre;\nCálcio total; tsh")).toEqual(["TSH", "T4 livre", "Cálcio total"]);
    expect(addAllLabs(["Sódio", "TSH"], ["TSH", "T4 livre"])).toEqual(["Sódio", "TSH", "T4 livre"]);
  });
  it("nome digitado: limpa ponto e vírgula, espaços e limita a 80 letras", () => {
    expect(cleanLabName("  Anti;  Xa   ativado ")).toBe("Anti Xa ativado");
    expect(cleanLabName("x".repeat(100))).toHaveLength(80);
  });
  it("limite de 2000 letras do pedido", () => {
    expect(labTextFits(["TSH"])).toBe(true);
    expect(labTextFits(Array.from({ length: 200 }, (_, i) => `Exame número ${i} com nome comprido`))).toBe(false);
  });
  it("justificativa de partida conta os exames", () => {
    expect(labBaseJustification(1)).toContain("1 exame)");
    expect(labBaseJustification(4)).toContain("4 exames)");
  });
});

describe("countRequestedExams (D174)", () => {
  it("o bloco laboratorial conta cada exame; bloco de modelo conta 1", () => {
    expect(countRequestedExams([{ templateId: null, title: LAB_BLOCK_TITLE, requests: "TSH; TGP (ALT); Cálcio total; T4 livre; Ferritina" }])).toBe(5);
    expect(countRequestedExams([{ templateId: "t1", title: "Ecocardiograma", requests: "Eco; com Doppler" }, { templateId: null, title: LAB_BLOCK_TITLE, requests: "TSH; " }])).toBe(2);
  });
});
