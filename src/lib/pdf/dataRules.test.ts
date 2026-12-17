import { describe, expect, it } from "vitest";

import {
  clean, coverage, docCode, fitWithin, fmtDateBR, fmtDateChip, fmtDateTimeBR, fmtDelta, fmtNumber, fmtPage, initialsOf, isBlank,
  joinPresent, numUnit, periodDays, present, cleanGenerated, validateWeighings, vriDisplay, compressImageForPdf, coverageLabel, recordCoverage,
} from "./dataRules";

const w = (date: string, weight: number, source?: string) => ({ date, weight, source });

describe("validateWeighings", () => {
  it("série parecida com a do guia: 108 kg contra 115 kg em 21 dias sai da curva", () => {
    const r = validateWeighings([w("2026-09-21", 117.5, "assessment"), w("2026-09-23", 117), w("2026-11-16", 115), w("2026-12-07", 108)]);
    expect(r.items.map((i) => i.status)).toEqual(["clinica", "validado", "validado", "inconsistente"]);
    expect(r.start).toEqual({ weight: 117.5, date: "2026-09-21", origin: "avaliacao" });
    expect(r.current).toEqual({ weight: 115, date: "2026-11-16" });
  });

  it("117 e 108 no mesmo dia: o 108 sai da curva; variação validada -2,0 desde a avaliação de 119 kg", () => {
    const r = validateWeighings([w("2026-09-21", 119, "assessment"), w("2026-12-07", 117), w("2026-12-07", 108)]);
    expect(r.items.map((i) => i.status)).toEqual(["clinica", "validado", "inconsistente"]);
    expect(r.items[2]!.reason).toMatch(/9,0 kg no mesmo dia/);
    expect(r.delta).toBe(-2);
    expect(r.deltaPct).toBeCloseTo(-1.68, 2);
  });

  it("sem avaliação clínica, o peso inicial é a 1ª validada", () => {
    const r = validateWeighings([w("2026-10-01", 100), w("2026-10-10", 98.5), w("2026-10-20", 97)]);
    expect(r.start).toEqual({ weight: 100, date: "2026-10-01", origin: "primeira_validada" });
    expect(r.delta).toBe(-3);
  });

  it("mesmo dia e mesmo peso é duplicado e não vira a referência", () => {
    const r = validateWeighings([w("2026-10-01", 100), w("2026-10-01", 100), w("2026-10-03", 99)]);
    expect(r.items.map((i) => i.status)).toEqual(["validado", "duplicado", "validado"]);
    expect(r.duplicates[0]!.reason).toBeTruthy();
  });

  it("salto grande, mas em ritmo plausível, continua validado", () => {
    // -6 kg (6%) em 60 dias = 0,1 kg/dia
    const r = validateWeighings([w("2026-08-01", 100), w("2026-09-30", 94)]);
    expect(r.items.map((i) => i.status)).toEqual(["validado", "validado"]);
  });

  it("ordena por data e compara com a última VALIDADA, não com a anterior", () => {
    const r = validateWeighings([w("2026-10-03", 99), w("2026-10-01", 100), w("2026-10-02", 70), w("2026-10-04", 98)]);
    expect(r.items.map((i) => [i.date, i.status])).toEqual([
      ["2026-10-01", "validado"], ["2026-10-02", "inconsistente"], ["2026-10-03", "validado"], ["2026-10-04", "validado"],
    ]);
  });

  it("período limita as pesagens; poucos pontos não geram variação; nada vira null", () => {
    const r = validateWeighings([w("2026-01-01", 90), w("2026-10-01", 80)], { from: "2026-09-01", to: "2026-12-31" });
    expect(r.items).toHaveLength(1);
    expect(r.delta).toBeNull();
    const vazio = validateWeighings([]);
    expect(vazio.start).toBeNull();
    expect(vazio.current).toBeNull();
    expect(vazio.delta).toBeNull();
  });
});

describe("coverage", () => {
  it("texto 'média · N de M dias' e indicativo abaixo de 50%", () => {
    const c = coverage(11, 91, "2,9 L");
    expect(c.text).toBe("2,9 L · 11 de 91 dias");
    expect(c.indicative).toBe(true);
    expect(c.ratio).toBeCloseTo(0.1209, 3);
    const ok = coverage(60, 91);
    expect(ok.text).toBe("60 de 91 dias");
    expect(ok.indicative).toBe(false);
    expect(coverage(1, 1).text).toBe("1 de 1 dia");
  });
  it("periodDays conta as duas pontas", () => {
    expect(periodDays("2026-09-17", "2026-12-16")).toBe(91);
    expect(periodDays("2026-12-16", "2026-09-17")).toBe(0);
  });
});

describe("validateWeighings: pico que volta à linha (série do revisor, Quadro #3180 D228)", () => {
  // 70,8 -> 78,4 -> 78,4 -> 68,9 com datas espaçadas: o 2º 78,4 vem 40 dias depois (0,19 kg/dia contra o 1º, mas contra a última VALIDADA
  // a distância é maior e o ritmo cai abaixo de 0,15). Sem a regra da volta à linha ele passaria.
  const serie = [w("2026-05-29", 70.8), w("2026-07-08", 78.4), w("2026-08-17", 78.4), w("2026-08-27", 68.9)];
  it("marca os dois 78,4 como inconsistentes e mantém 70,8 e 68,9", () => {
    const r = validateWeighings(serie);
    expect(r.items.map((i) => i.status)).toEqual(["validado", "inconsistente", "inconsistente", "validado"]);
    expect(r.inconsistent.map((i) => i.date)).toEqual(["2026-07-08", "2026-08-17"]);
    expect(r.inconsistent[0]!.reason).toMatch(/\+7,6 kg em 40 d contra a última pesagem validada/);
    expect(r.inconsistent[1]!.reason).toMatch(/volta à faixa anterior/);
    expect(r.start).toEqual({ weight: 70.8, date: "2026-05-29", origin: "primeira_validada" });
    expect(r.current).toEqual({ weight: 68.9, date: "2026-08-27" });
    expect(r.delta).toBe(-1.9);
  });
  it("o mesmo 78,4 vindo de avaliação clínica também sai da curva e da variação (não fica como ponto preto)", () => {
    const r = validateWeighings([w("2026-05-29", 70.8), w("2026-07-08", 78.4, "assessment"), w("2026-08-17", 78.4, "assessment"), w("2026-08-27", 68.9)]);
    expect(r.items.map((i) => i.status)).toEqual(["validado", "inconsistente", "inconsistente", "validado"]);
    expect(r.clinical).toHaveLength(0);
    expect(r.delta).toBe(-1.9);
  });
  it("avaliação clínica coerente com a série continua ponto de referência", () => {
    const r = validateWeighings([w("2026-05-29", 70.8), w("2026-07-08", 70.1, "assessment"), w("2026-08-27", 68.9)]);
    expect(r.items.map((i) => i.status)).toEqual(["validado", "clinica", "validado"]);
  });
  it("mudança de patamar sem volta (perda real e contínua) não é marcada: 90 -> 85 -> 80 a cada 2 meses", () => {
    const r = validateWeighings([w("2026-05-01", 90), w("2026-07-01", 85), w("2026-08-31", 80)]);
    expect(r.items.map((i) => i.status)).toEqual(["validado", "validado", "validado"]);
  });
  it("salto de 7,6 kg em 40 dias sem volta (0,19 kg/dia e 10,7%) continua sendo marcado pela regra do ritmo", () => {
    const r = validateWeighings([w("2026-05-29", 70.8), w("2026-07-08", 78.4)]);
    expect(r.items.map((i) => i.status)).toEqual(["validado", "inconsistente"]);
  });
});

describe("validateWeighings: avaliação clínica na mesma série (Quadro #3180, D230)", () => {
  // 70,8 (pesagem) -> 78,4 (avaliação 08/07) -> 70,5 -> 78,4 (avaliação 17/08) -> 68,9 (10/09) -> 70,3
  const serie = [w("2026-06-20", 70.8), w("2026-07-08", 78.4, "assessment"), w("2026-07-12", 70.5), w("2026-08-17", 78.4, "assessment"), w("2026-09-10", 68.9), w("2026-09-15", 70.3)];
  it("só os dois 78,4 (avaliações) são inconsistentes; 68,9 e 70,3 não são marcados", () => {
    for (const ordem of [serie, [...serie].reverse()]) {
      const r = validateWeighings(ordem);
      expect(r.items.map((i) => `${i.weight}:${i.status}`)).toEqual(["70.8:validado", "78.4:inconsistente", "70.5:validado", "78.4:inconsistente", "68.9:validado", "70.3:validado"]);
      expect(r.clinical).toHaveLength(0);
      expect(r.current).toEqual({ weight: 70.3, date: "2026-09-15" });
    }
  });
  it("a avaliação que abre a série é a base: o 78,4 que vem depois e volta à linha é inconsistente, e a pesagem seguinte não", () => {
    const r = validateWeighings([w("2026-05-23", 72.5, "assessment"), w("2026-07-08", 78.4, "assessment"), w("2026-07-25", 70.8, "assessment"), w("2026-08-17", 78.4, "assessment"), w("2026-09-10", 68.9)]);
    expect(r.items.map((i) => `${i.weight}:${i.status}`)).toEqual(["72.5:clinica", "78.4:inconsistente", "70.8:clinica", "78.4:inconsistente", "68.9:validado"]);
  });
  it("mesma data: vale a avaliação coerente e a pesagem do app no dia fica de fora; avaliação incoerente deixa valer a do app", () => {
    const a = validateWeighings([w("2026-06-20", 70.8), w("2026-07-01", 70.2), w("2026-07-01", 70.6, "assessment")]);
    expect(a.items.map((i) => `${i.weight}:${i.status}`)).toEqual(["70.8:validado", "70.6:clinica", "70.2:duplicado"]);
    expect(a.items[2]!.reason).toMatch(/avaliação clínica no dia/);
    const b = validateWeighings([w("2026-06-20", 70.8), w("2026-07-01", 70.2), w("2026-07-01", 78.4, "assessment")]);
    expect(b.items.map((i) => `${i.weight}:${i.status}`)).toEqual(["70.8:validado", "78.4:inconsistente", "70.2:validado"]);
  });
  it("avaliação coerente vira a referência da pesagem seguinte", () => {
    const r = validateWeighings([w("2026-06-01", 80), w("2026-06-10", 76, "assessment"), w("2026-06-20", 72.5)]);
    expect(r.items.map((i) => i.status)).toEqual(["validado", "clinica", "validado"]);
  });
});

describe("vriDisplay", () => {
  it("não mostra 'Alta' com cobertura abaixo de 30%: número com 'indicativo' e nível neutro (Ernani 92 com 12%)", () => {
    const v = vriDisplay(92, "alta", 12);
    expect(v.scoreText).toBe("92");
    expect(v.levelLabel).toBeNull();
    expect(v.tag).toBe("indicativo");
    expect(v.tone).toBe("neutral");
    expect(v.downgraded).toBe(true);
  });
  it("cobertura entre 30% e 50% mantém o nível, com a tag", () => {
    const v = vriDisplay(80, "alta", 40);
    expect(v.levelLabel).toBe("Alta");
    expect(v.tag).toBe("indicativo");
    expect(v.tone).toBe("brand");
  });
  it("cobertura boa ou desconhecida não muda nada", () => {
    expect(vriDisplay(90, "alta", 80)).toMatchObject({ levelLabel: "Alta", tag: null, tone: "brand", downgraded: false });
    expect(vriDisplay(90, "alta", null)).toMatchObject({ levelLabel: "Alta", tag: null });
  });
  it("sem pontuação, sem tag", () => {
    expect(vriDisplay(null, null, 10)).toMatchObject({ scoreText: null, tag: null, levelLabel: null });
  });
  it("cobertura abaixo de 30% não mostra nível nenhum, nem Baixa: só o número e 'indicativo'", () => {
    expect(vriDisplay(30, "baixa", 10)).toMatchObject({ scoreText: "30", levelLabel: null, tag: "indicativo", downgraded: true });
    expect(vriDisplay(55, "moderada", 29.9)).toMatchObject({ levelLabel: null, tag: "indicativo" });
  });
  it("fronteiras: 30% mostra nível com tag; 50% mostra nível sem tag", () => {
    expect(vriDisplay(87, "alta", 30)).toMatchObject({ levelLabel: "Alta", tag: "indicativo", downgraded: false });
    expect(vriDisplay(87, "alta", 49.9)).toMatchObject({ levelLabel: "Alta", tag: "indicativo" });
    expect(vriDisplay(87, "alta", 50)).toMatchObject({ levelLabel: "Alta", tag: null });
  });
  it("com a cobertura real (dias com registro) sempre traz o texto 'N de M dias com registro'", () => {
    const low = vriDisplay(87, "alta", coverage(4, 30));
    expect(low).toMatchObject({ scoreText: "87", levelLabel: null, tag: "indicativo", coverageText: "4 de 30 dias com registro" });
    const mid = vriDisplay(87, "alta", coverage(12, 30));
    expect(mid).toMatchObject({ levelLabel: "Alta", tag: "indicativo", coverageText: "12 de 30 dias com registro" });
    const ok = vriDisplay(87, "alta", coverage(20, 30));
    expect(ok).toMatchObject({ levelLabel: "Alta", tag: null, coverageText: "20 de 30 dias com registro" });
    expect(coverageLabel({ daysWith: 1, days: 1 })).toBe("1 de 1 dia com registro");
  });
});

describe("recordCoverage", () => {
  it("conta dias distintos com registro dentro do período; repetidos e fora do período não contam", () => {
    const c = recordCoverage(["2026-12-01T10:00:00Z", "2026-12-01T20:00:00Z", "2026-12-03", "2026-11-20", "2027-01-05", null, undefined, ""], "2026-12-01", "2026-12-10");
    expect(c.daysWith).toBe(2);
    expect(c.days).toBe(10);
    expect(coverageLabel(c)).toBe("2 de 10 dias com registro");
    expect(vriDisplay(87, "alta", c)).toMatchObject({ levelLabel: null, tag: "indicativo" });
  });
  it("usa o dia de Brasília: 23h de 02/12 em Brasília (02h UTC de 03/12) conta como 02/12", () => {
    expect(recordCoverage(["2026-12-03T02:00:00Z"], "2026-12-02", "2026-12-02").daysWith).toBe(1);
  });
});

describe("campos vazios", () => {
  it("reconhece vazio em todas as formas", () => {
    for (const v of [null, undefined, "", "  ", "—", "-", "–", "1 × — — —", "3 x --", "undefined", "null", "Calorias não calculadas", NaN, []]) expect(isBlank(v), String(v)).toBe(true);
    for (const v of ["0", 0, "Treino A", false, "3 × 12"]) expect(isBlank(v), String(v)).toBe(false);
    expect(present("x")).toBe(true);
    expect(clean(" a ")).toBe("a");
    expect(clean("—")).toBeNull();
  });
  it("joinPresent junta só o que existe", () => {
    expect(joinPresent(["CRM-SP 123", "", null, "RQE 45"])).toBe("CRM-SP 123 · RQE 45");
    expect(joinPresent([null, "—"])).toBeNull();
  });
  it("cleanGenerated: VertexAI, sem emoji, sem travessão, sem undefined", () => {
    const t = cleanGenerated("Resumo da Vertexa IA 😀 — pronto, 10–12 kg undefined");
    expect(t).not.toMatch(/[—–]|undefined|null|Vertexa IA/);
    expect(t).toContain("VertexAI");
    expect(t).toContain("10-12");
  });
});

describe("docCode", () => {
  it("é estável e no formato VTX-xxxxxxxx", () => {
    expect(docCode("abc")).toBe(docCode("abc"));
    expect(docCode("abc")).not.toBe(docCode("abd"));
    expect(docCode("abc")).toMatch(/^VTX-[0-9A-Z]{8}$/);
    expect(docCode({ a: 1, b: 2 })).toBe(docCode({ b: 2, a: 1 }));
    expect(docCode("9f86d081884c7d65")).toBe("VTX-9F86D081");
  });
});

describe("formatadores pt-BR", () => {
  it("números, variações, datas e página", () => {
    expect(fmtNumber(78.94)).toBe("78,9");
    expect(fmtNumber(null)).toBeNull();
    expect(fmtNumber(NaN)).toBeNull();
    expect(fmtDelta(-2)).toBe("\u22122,0");
    expect(fmtDelta(3)).toBe("+3,0");
    expect(fmtDelta(0)).toBe("0,0");
    expect(numUnit(2.9, "L")).toEqual({ value: "2,9", unit: "L" });
    expect(fmtDateBR("2026-12-16")).toBe("16/12/2026");
    expect(fmtDateBR(null)).toBeNull();
    expect(fmtDateChip("2026-12-15")).toBe("15 dez 2026");
    expect(fmtDateTimeBR("2026-12-16T12:15:00Z")).toBe("16/12/2026 às 09:15");
    expect(fmtPage(1, 6)).toBe("01 / 06");
    expect(initialsOf("Dra. Juliana Santiago")).toBe("JS");
    expect(initialsOf("")).toBe("");
  });
});

describe("fotos", () => {
  it("fitWithin limita a 1600 no maior lado e nunca amplia", () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
  it("sem canvas (teste/servidor) devolve o arquivo original", async () => {
    const b = new Blob(["x"], { type: "image/jpeg" });
    expect(await compressImageForPdf(b)).toBe(b);
  });
});
