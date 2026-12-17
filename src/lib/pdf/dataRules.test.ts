import { describe, expect, it } from "vitest";

import {
  clean, coverage, docCode, fitWithin, fmtDateBR, fmtDateChip, fmtDateTimeBR, fmtDelta, fmtNumber, fmtPage, initialsOf, isBlank,
  joinPresent, numUnit, shortWeighingReason, weeklyPace, weighingQuality, bodyComposition, photoProtocolNote, periodLabelDays, fmtCompact, sampleEven, missingPhotosNote, goalProgress, fatMethodCheck, vriIncoherenceNote, trainingSyncNote, planImportIssues, isForgottenSession, averageSessionMinutes, workoutReviewIssues, weeklySetsByGroup, mealEnergyRange, optionCodes, ageYears, ageLabel, birthDateIssue, hashGroups, labeledParagraphs, periodDays, present, cleanGenerated, validateWeighings, vriDisplay, compressImageForPdf, coverageLabel, recordCoverage,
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

describe("validateWeighings: regra do guia, sem critério extra (Quadro #3180 D232)", () => {
  // Guia: compara com a última VALIDADA; inconsistente só se salto > 5% E > 0,15 kg/dia. Não existe "volta à linha".
  it("78,4 depois de 70,8 em 40 dias (0,19 kg/dia e 10,7%) é inconsistente; o 78,4 de 80 dias depois (0,095 kg/dia) vale; 68,9 em 10 dias não", () => {
    const r = validateWeighings([w("2026-05-29", 70.8), w("2026-07-08", 78.4), w("2026-08-17", 78.4), w("2026-08-27", 68.9)]);
    expect(r.items.map((i) => i.status)).toEqual(["validado", "inconsistente", "validado", "inconsistente"]);
    expect(r.inconsistent[0]!.reason).toMatch(/\+7,6 kg em 40 d contra a última pesagem validada$/);
    expect(r.delta).toBe(7.6);
  });
  it("salto acima de 5% mas devagar (abaixo de 0,15 kg/dia) não é marcado, mesmo que a pesagem seguinte volte", () => {
    const r = validateWeighings([w("2026-05-23", 72.5), w("2026-07-08", 78.4), w("2026-07-12", 72.6)]);
    expect(r.items.map((i) => i.status)).toEqual(["validado", "validado", "inconsistente"]);
    expect(r.items.every((i) => !/volta/.test(i.reason ?? ""))).toBe(true);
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
  it("série real da paciente de teste (Mariana): só 70,8 (17/07) e 68,9 (10/09) são inconsistentes", () => {
    const A = "assessment" as const;
    const r = validateWeighings([
      w("2026-05-23", 72.5, A), w("2026-07-08", 78.4, A), w("2026-07-17", 70.8, A), w("2026-08-14", 78.3), w("2026-08-17", 78.4, A),
      w("2026-08-21", 77.4), w("2026-08-28", 76.7), w("2026-09-04", 75.5), w("2026-09-10", 68.9, A), w("2026-09-11", 74.8),
      w("2026-09-18", 73.8), w("2026-09-25", 72.8), w("2026-10-02", 72.1), w("2026-10-09", 71.0), w("2026-10-11", 70.1, A), w("2026-10-16", 70.3),
    ]);
    expect(r.inconsistent.map((i) => `${i.date}:${i.weight}`)).toEqual(["2026-07-17:70.8", "2026-09-10:68.9"]);
    expect(r.current).toEqual({ weight: 70.3, date: "2026-10-16" });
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

describe("derivados da série de peso (guia do cliente)", () => {
  const ernani = validateWeighings([
    w("2026-09-21", 117), w("2026-09-23", 117), w("2026-09-23", 117), w("2026-09-23", 108), w("2026-10-22", 108),
    w("2026-11-16", 120), w("2026-11-24", 117), w("2026-12-07", 115),
  ]);
  it("motivo curto da tabela: salto e dias, mesmo dia, duplicado", () => {
    const reasons = ernani.items.map((i) => shortWeighingReason(i));
    expect(reasons[0]).toBeNull();
    expect(reasons[2]).toBe("duplicado");
    expect(reasons[3]).toBe("\u22129,0 kg \u00b7 mesmo dia");
    expect(reasons[4]).toBe("\u22129,0 kg \u00b7 29 d");
  });
  it("ritmo semanal: -2,0 kg em 77 dias = -0,18 kg/sem, 11 semanas; menos de 7 dias não tem ritmo", () => {
    const p = weeklyPace(ernani);
    expect(p?.perWeek).toBeCloseTo(-0.18, 2);
    expect(p?.weeks).toBe(11);
    expect(weeklyPace(validateWeighings([w("2026-12-01", 80), w("2026-12-04", 79)]))).toBeNull();
  });
  it("qualidade: pesagens usadas no cálculo sobre o total registrado", () => {
    const q = weighingQuality(ernani);
    expect(q?.total).toBe(8);
    expect(q?.used).toBe(q!.total - q!.inconsistent - q!.duplicates);
    expect(weighingQuality(validateWeighings([]))).toBeNull();
  });
  it("composição: 117 kg a 31% = 36,3 kg de gordura e 80,7 kg livres; sem dado ou % fora de 0-100 não calcula", () => {
    expect(bodyComposition(117, 31)).toEqual({ fatKg: 36.3, leanKg: 80.7, fatPct: 31 });
    expect(bodyComposition(null, 31)).toBeNull();
    expect(bodyComposition(80, 140)).toBeNull();
  });
  it("nota de foto: só avisa 'sem evolução real' quando as fotos estão a menos de 7 dias", () => {
    expect(photoProtocolNote("2026-09-21", "2026-09-23")).toMatch(/2 dias após as "antes" e ainda não mostram evolução real/);
    expect(photoProtocolNote("2026-09-21", "2026-12-07")).not.toMatch(/evolução real/);
    expect(photoProtocolNote(null, null)).toMatch(/^Protocolo para a próxima foto/);
  });
  it("dias do período a partir do texto dd/mm/aaaa – dd/mm/aaaa", () => {
    expect(periodLabelDays("16/09/2026 – 15/12/2026")).toBe(91);
    expect(periodLabelDays("Todo o período")).toBeNull();
  });
});

describe("fmtCompact e sampleEven", () => {
  it("tira zeros à toa e usa vírgula", () => {
    expect(fmtCompact(117)).toBe("117");
    expect(fmtCompact(117.5)).toBe("117,5");
    expect(fmtCompact(0.18, 2)).toBe("0,18");
    expect(fmtCompact(null)).toBeNull();
  });
  it("amostra por igual com o primeiro e o último", () => {
    expect(sampleEven([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 4)).toEqual([1, 4, 7, 10]);
    expect(sampleEven([1, 2], 6)).toEqual([1, 2]);
    expect(sampleEven([1, 2, 3], 0)).toEqual([]);
  });
});

describe("missingPhotosNote (problemas.csv: fotos não carregadas)", () => {
  it("avisa quantas fotos com data ficaram sem imagem; some quando todas vieram", () => {
    expect(missingPhotosNote([{ uri: "data:x", hasDate: true }, { uri: null, hasDate: true }, { uri: null, hasDate: true }])).toMatch(/^2 fotos com data não carregaram/);
    expect(missingPhotosNote([{ uri: null, hasDate: true }])).toMatch(/^1 foto com data não carregou/);
    expect(missingPhotosNote([{ uri: "data:x", hasDate: true }])).toBeNull();
    expect(missingPhotosNote([{ uri: null, hasDate: false }])).toBeNull();
  });
});

describe("avisos do problemas.csv", () => {
  it("meta atingida sem sentido para o objetivo: composição corporal e ganho de massa viram 'conferir'; emagrecimento continua 'atingida'", () => {
    const a = goalProgress({ objective: "Melhora de composição corporal", start: 90, current: 80, target: 85 });
    expect(a.state).toBe("conferir");
    expect(a.note).toBe('Confira se a meta de peso faz sentido para o objetivo "Melhora de composição corporal" antes de enviar ao paciente.');
    expect(goalProgress({ objective: "Gaho de massa", start: 60, current: 70, target: 65 }).state).toBe("conferir");
    expect(goalProgress({ objective: "Emagrecimento e massa", start: 117, current: 99, target: 100 }).state).toBe("atingida");
    expect(goalProgress({ objective: "Emagrecimento", start: 117, current: 115, target: 100 })).toMatchObject({ state: "falta", remaining: 15, direction: "perda" });
  });
  it("meta de ganho que ainda não chegou não vira 'atingida' por engano (current menor que a meta)", () => {
    const g = goalProgress({ objective: "Ganho de peso", start: 60, current: 62, target: 70 });
    expect(g).toMatchObject({ state: "falta", remaining: 8, direction: "ganho" });
    expect(goalProgress({ objective: "Ganho de peso", start: 60, current: 70, target: 70 }).state).toBe("atingida");
    expect(goalProgress({ objective: "x", current: 70, target: null }).state).toBe("sem_meta");
  });
  it("método da avaliação ausente ou misto: aviso e % de gordura não comparável", () => {
    expect(fatMethodCheck([{ body_fat_pct: 30, method: null }, { body_fat_pct: 28, method: "bioimpedancia" }])).toEqual({ comparable: false, note: expect.stringMatching(/Método da avaliação não informado/) });
    expect(fatMethodCheck([{ body_fat_pct: 30, method: "dexa" }, { body_fat_pct: 28, method: "bioimpedancia" }]).comparable).toBe(false);
    expect(fatMethodCheck([{ body_fat_pct: 30, method: "dexa" }, { body_fat_pct: 28, method: "DEXA" }])).toEqual({ comparable: true, note: null });
    expect(fatMethodCheck([{ body_fat_pct: 30, method: "dexa" }]).comparable).toBe(false);
  });
  it("VRI 70 com adesão semanal 0% ou sem dia com registro: aviso de revisão; VRI baixo ou com adesão não avisa", () => {
    expect(vriIncoherenceNote(70, 0, { daysWith: 4 })).toMatch(/VRI 70 com adesão semanal de 0%/);
    expect(vriIncoherenceNote(70, 50, { daysWith: 0 })).toMatch(/nenhum dia com registro/);
    expect(vriIncoherenceNote(70, 40, { daysWith: 10 })).toBeNull();
    expect(vriIncoherenceNote(30, 0, { daysWith: 0 })).toBeNull();
  });
  it("execuções sem registro, mas recuperação muscular com treino no período: pede conferir a sincronização", () => {
    expect(trainingSyncNote(0, ["2026-12-07", "2026-12-10", "2026-08-01"], "2026-09-16", "2026-12-15")).toMatch(/entre 07\/12\/2026 e 10\/12\/2026.*sincronização/);
    expect(trainingSyncNote(3, ["2026-12-07"], "2026-09-16", "2026-12-15")).toBeNull();
    expect(trainingSyncNote(0, [null, "2026-01-01"], "2026-09-16", "2026-12-15")).toBeNull();
  });
  it("plano importado com refeição repetida ou sem calorias: sem total diário e aviso de revisão", () => {
    const bad = planImportIssues([{ time: "07:00", name: "Café da manhã", calories: 420 }, { time: "07:00", name: "Café da manhã", calories: 330 }, { time: "12:00", name: "Almoço", calories: null }]);
    expect(bad.repeated).toEqual(["Café da manhã"]);
    expect(bad.withoutCalories).toBe(1);
    expect(bad.totalKcal).toBeNull();
    expect(bad.message).toMatch(/aparece repetida.*1 refeição está sem calorias/);
    const ok = planImportIssues([{ time: "07:00", name: "Café", calories: 400 }, { time: "12:00", name: "Almoço", calories: 600 }]);
    expect(ok).toMatchObject({ totalKcal: 1000, message: null });
  });
  it("treino com mais de 3 h é sessão esquecida aberta: fica fora da média", () => {
    expect(isForgottenSession(181)).toBe(true);
    expect(isForgottenSession(180)).toBe(false);
    expect(averageSessionMinutes([50, 70, 600])).toBe(60);
    expect(averageSessionMinutes([600])).toBeNull();
  });
});

describe("planos: pontos a revisar do treino, séries por grupo, faixa de energia e código das opções", () => {
  const ex = (name: string, sets: number | null, reps: number | string | null, load: number | null, rest: number | null) => ({ name, sets, reps, load_kg: load, rest_seconds: rest });
  it("treino: séries vazias, primeira letra cortada, instrução no nome, pausa 12 s e carga/intervalo vazios em todos", () => {
    const r = workoutReviewIssues([{ exercises: [ex("Puxada alta aberta", null, null, null, 90), ex("gachamento até banco alto, c…", 3, 10, null, 60), ex("Carga: 60–70% da força máxima. Intervalo: 90 segundos.", null, null, null, null), ex("Cadeira abdutora", 3, 12, null, 12)] }]);
    expect(r).toEqual([
      "Puxada alta aberta: séries e repetições vazias",
      '"gachamento até banco alto, c…": primeira letra cortada na importação',
      "Carga: 60–70% da força máxima. Intervalo: 90 segundos.: instrução de carga ou intervalo no lugar do nome do exercício",
      "Cadeira abdutora: pausa de 12 s parece erro de digitação",
    ]);
    expect(workoutReviewIssues([{ exercises: [ex("Supino", 4, 8, null, null), ex("Remada", 3, 10, null, null)] }])).toEqual(["Carga e intervalo vazios em todos os exercícios"]);
    // carga em branco para o paciente anotar não é problema quando há pausa
    expect(workoutReviewIssues([{ exercises: [ex("Supino", 4, 8, null, 90)] }])).toEqual([]);
  });
  it("séries por semana de cada grupo", () => {
    const r = weeklySetsByGroup([{ exercises: [{ sets: 4, groups: ["Peito", "Tríceps"] }, { sets: 3, groups: ["Peito"] }, { sets: null, groups: ["Costas"] }] }, { exercises: [{ sets: 3, groups: ["Tríceps"] }] }]);
    expect(r).toEqual([{ group: "Peito", sets: 7 }, { group: "Tríceps", sets: 7 }]);
  });
  it("faixa de energia: menor e maior kcal por refeição e no dia; refeição sem kcal não entra", () => {
    const r = mealEnergyRange([{ calories: 420, options: [{ calories: 330 }, { calories: 310 }] }, { calories: 650, options: [] }, { calories: null, options: [] }]);
    expect(r.perMeal).toEqual([{ min: 310, max: 420 }, { min: 650, max: 650 }, null]);
    expect([r.dayMin, r.dayMax]).toEqual([960, 1070]);
    expect(mealEnergyRange([{ calories: null }]).dayMin).toBeNull();
  });
  it("código das opções pela inicial da refeição, sem repetir letra", () => {
    expect(optionCodes(["Café da manhã", "Almoço", "Lanche da tarde", "Jantar", "Ceia", "Colação"])).toEqual(["C", "A", "L", "J", "E", "O"]);
  });
});

describe("documentos clínicos: idade, nascimento, código e relatório rotulado", () => {
  it("idade em anos completos na data do documento", () => {
    expect(ageYears("2004-11-11", "2026-12-15")).toBe(22);
    expect(ageYears("2004-12-16", "2026-12-15")).toBe(21);
    expect(ageYears("2026-12-16", "2026-12-15")).toBeNull();
    expect(ageYears(null, "2026-12-15")).toBeNull();
    expect(ageLabel(1)).toBe("1 ano");
    expect(ageLabel(22)).toBe("22 anos");
  });
  it("nascimento fora do esperado no cadastro vira aviso (futuro, mais de 120 anos, data padrão); normal não avisa", () => {
    expect(birthDateIssue("2004-11-11", "2026-12-15")).toBeNull();
    expect(birthDateIssue("2030-01-01", "2026-12-15")).toMatch(/fora do esperado/);
    expect(birthDateIssue("1890-05-01", "2026-12-15")).toMatch(/fora do esperado/);
    expect(birthDateIssue("1970-01-01", "2026-12-15")).toMatch(/fora do esperado/);
    expect(birthDateIssue(null, "2026-12-15")).toBeNull();
  });
  it("código do documento em grupos de 4", () => {
    expect(hashGroups("73F8FA11D162F34A99887766")).toBe("73f8 fa11 d162 f34a");
    expect(hashGroups("abc")).toBeNull();
  });
  it("relatório clínico: 'Evolução: ...' vira linha rotulada; parágrafo sem rótulo fica sem", () => {
    expect(labeledParagraphs("Paciente em acompanhamento.\n\nEvolução: redução de 3 kg.\n\nConduta: manter o plano.")).toEqual([
      { label: null, text: "Paciente em acompanhamento." },
      { label: "Evolução", text: "redução de 3 kg." },
      { label: "Conduta", text: "manter o plano." },
    ]);
  });
});
