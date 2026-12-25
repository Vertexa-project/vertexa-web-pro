import { describe, expect, it } from "vitest";
import { agendaErrorText, daysText, isoToLocal, localToISO, validateBands, whenBR } from "./agendaOnline";

describe("agenda online (regras de apresentação do painel)", () => {
  it("campo de data e hora é em Brasília (UTC-3) nos dois sentidos", () => {
    expect(localToISO("2026-12-08T10:00")).toBe("2026-12-08T13:00:00.000Z");
    expect(isoToLocal("2026-12-08T13:00:00.000Z")).toBe("2026-12-08T10:00");
    expect(isoToLocal(localToISO("2026-12-31T23:30"))).toBe("2026-12-31T23:30");
    expect(whenBR("2026-12-08T13:00:00.000Z")).toMatch(/08\/12 às 10:00$/);
  });
  it("faixas: fim depois do início, sem sobreposição no mesmo dia e unidade", () => {
    expect(validateBands([{ weekday: 1, start_time: "09:00", end_time: "12:00" }, { weekday: 1, start_time: "14:00", end_time: "17:00" }])).toBeNull();
    expect(validateBands([{ weekday: 1, start_time: "12:00", end_time: "09:00" }])).toContain("Segunda");
    expect(validateBands([{ weekday: 2, start_time: "09:00", end_time: "12:00" }, { weekday: 2, start_time: "11:00", end_time: "13:00" }])).toContain("se sobrepõem");
    expect(validateBands([{ weekday: 2, start_time: "09:00", end_time: "12:00", unit_id: "u1" }, { weekday: 2, start_time: "11:00", end_time: "13:00", unit_id: "u2" }])).toBeNull();
    expect(validateBands([{ weekday: 2, start_time: "", end_time: "12:00" }])).toContain("Preencha");
    // sem local = local principal: as duas formas são o mesmo lugar
    const same = [{ weekday: 6, start_time: "09:00", end_time: "12:00", unit_id: null }, { weekday: 6, start_time: "11:00", end_time: "15:00", unit_id: "main" }];
    expect(validateBands(same, "main")).toContain("mesmo local");
    expect(validateBands(same, "outro")).toBeNull();
    expect(validateBands([{ weekday: 2, start_time: "09:00", end_time: "12:00" }, { weekday: 3, start_time: "09:00", end_time: "12:00" }])).toBeNull();
  });
  it("faixas encostadas (12:00 e 12:00) não são sobreposição", () => {
    expect(validateBands([{ weekday: 1, start_time: "09:00", end_time: "12:00" }, { weekday: 1, start_time: "12:00", end_time: "15:00" }])).toBeNull();
  });
  it("dias preferidos em texto curto", () => { expect(daysText([])).toBe("Qualquer dia"); expect(daysText([1, 3, 7])).toBe("Seg, Qua, Dom"); });
  it("erros do servidor viram frase para quem opera a agenda", () => {
    expect(agendaErrorText({ message: "SLOT_UNAVAILABLE" })).toContain("já está ocupado");
    expect(agendaErrorText({ message: "REASON_REQUIRED" })).toContain("motivo");
    expect(agendaErrorText({ message: "forbidden" })).toContain("permissão");
    expect(agendaErrorText({ message: "PROFESSIONAL_REQUIRED" })).toContain("quem atende");
    expect(agendaErrorText(null)).toBe("Não foi possível salvar agora. Tente de novo.");
  });
});
