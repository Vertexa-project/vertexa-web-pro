import { describe, expect, it } from "vitest";

import {
  PERIOD_PRESETS,
  SINCE_LAST_CONSULT,
  SINCE_LAST_UNAVAILABLE,
  resolveReportPeriod,
  sinceLastState,
  validateCustomPeriod,
} from "./reportPeriod";

const TODAY = "2026-10-16";

describe("validateCustomPeriod", () => {
  it("aceita período válido (inclusive o limite de 366 dias e um único dia)", () => {
    expect(validateCustomPeriod("2026-09-01", "2026-10-16", TODAY)).toBeNull();
    expect(validateCustomPeriod("2026-10-16", "2026-10-16", TODAY)).toBeNull();
    expect(validateCustomPeriod("2025-10-15", "2026-10-16", TODAY)).toBeNull(); // 366 dias
  });
  it("exige as duas datas", () => {
    expect(validateCustomPeriod("", "2026-10-16", TODAY)).toMatch(/Informe/);
    expect(validateCustomPeriod("2026-10-01", "", TODAY)).toMatch(/Informe/);
  });
  it("recusa início depois do fim e fim no futuro", () => {
    expect(validateCustomPeriod("2026-10-10", "2026-10-01", TODAY)).toMatch(/depois da final/);
    expect(validateCustomPeriod("2026-10-01", "2026-10-17", TODAY)).toMatch(/futuro/);
  });
  it("recusa janela acima de 366 dias (limite da RPC)", () => {
    expect(validateCustomPeriod("2025-10-14", "2026-10-16", TODAY)).toMatch(/12 meses/);
  });
});

describe("presets de período (Quadro #2114 · E4)", () => {
  const NOW = new Date(2026, 9, 16, 12, 0, 0); // 16/10/2026 local

  it("oferece 7, 30, 60, 90, 180 e 365 dias", () => {
    expect(PERIOD_PRESETS.map((p) => p.days)).toEqual([7, 30, 60, 90, 180, 365]);
  });
  it.each([
    ["7", "2026-10-09"],
    ["30", "2026-09-16"],
    ["60", "2026-08-17"],
    ["90", "2026-07-18"],
  ])("preset %s dias termina hoje e começa N dias antes", (value, from) => {
    expect(resolveReportPeriod(value, NOW)).toEqual({ ok: true, from, to: "2026-10-16" });
  });
  it("todos os presets cabem no limite da RPC (366 dias)", () => {
    for (const p of PERIOD_PRESETS) {
      const r = resolveReportPeriod(p.value, NOW);
      expect(r.ok && validateCustomPeriod(r.from, r.to, "2026-10-16")).toBeNull();
    }
  });
  it("desde a última consulta: começa no dia da consulta e termina hoje", () => {
    expect(resolveReportPeriod(SINCE_LAST_CONSULT, NOW, { lastConsultYmd: "2026-09-30" })).toEqual({ ok: true, from: "2026-09-30", to: "2026-10-16" });
  });
  it("desde a última consulta sem consulta concluída: erro explicativo e preset desabilitado", () => {
    expect(resolveReportPeriod(SINCE_LAST_CONSULT, NOW, { lastConsultYmd: null })).toEqual({ ok: false, error: SINCE_LAST_UNAVAILABLE });
    const st = sinceLastState(null);
    expect(st.enabled).toBe(false);
    expect(st.hint).toMatch(/Sem consulta concluída/);
    expect(sinceLastState("2026-09-30")).toEqual({ enabled: true, hint: null });
  });
  it("desde a última consulta com consulta há mais de 12 meses: pede período personalizado", () => {
    const r = resolveReportPeriod(SINCE_LAST_CONSULT, NOW, { lastConsultYmd: "2025-01-01" });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/Personalizado/);
  });
  it("personalizado passa pela validação", () => {
    expect(resolveReportPeriod("custom", NOW, { customFrom: "2026-10-01", customTo: "2026-10-10" })).toEqual({ ok: true, from: "2026-10-01", to: "2026-10-10" });
    expect(resolveReportPeriod("custom", NOW, { customFrom: "", customTo: "" }).ok).toBe(false);
  });
});
