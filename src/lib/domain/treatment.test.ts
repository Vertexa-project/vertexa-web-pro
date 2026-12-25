import { dateBR as dateBRDia } from "./treatment";
import { describe, expect, it } from "vitest";

import {
  deliveryText, fieldsFrom, fieldsToPayload, formatDose, intervalText, lateText, parseNumber, treatmentError, validateConfirm, validateDelivery, validateFields, validateSchedule, versionText,
  type ConfirmForm, type ScheduleForm,
} from "./treatment";

const today = "2026-12-04";
const conf = (o: Partial<ConfirmForm> = {}): ConfirmForm => ({ doneOn: today, dose: "2,5", unit: "mg", place: "clinic", stockOn: false, stockAuthorized: false, lotId: "", qty: "1", stockPick: "", ...o });
const sch = (o: Partial<ScheduleForm> = {}): ScheduleForm => ({ kind: "weekly", n: "1", firstOn: "2026-12-10", place: "clinic", patientNotice: "0", proNotice: "7", ...o });

describe("dose e unidade nunca são inferidas", () => {
  it("vazio fica vazio", () => {
    expect(formatDose(null, null)).toBe("Dose não informada");
    expect(formatDose(2.5, null)).toBe("2,5");
    expect(formatDose(2.5, "mg")).toBe("2,5 mg");
    expect(fieldsToPayload(fieldsFrom(null))).toEqual({ dose: null, unit: null, route: null, frequency: null, valid_from: null, valid_to: null });
    expect(versionText(null)).toBe("Sem receita registrada");
    expect(versionText({ dose: null, unit: null, route: null, frequency: null })).toBe("Dose não informada");
  });
  it("dose sem unidade é recusada; unidade sem dose é permitida (continua vazio)", () => {
    expect(validateFields({ ...fieldsFrom(null), dose: "5" })).toMatch(/unidade/);
    expect(validateFields({ ...fieldsFrom(null), dose: "", unit: "mg" })).toBeNull();
    expect(validateFields({ ...fieldsFrom(null), dose: "abc", unit: "mg" })).toMatch(/número/);
    expect(validateFields({ ...fieldsFrom(null), validFrom: "2026-12-10", validTo: "2026-12-01" })).toMatch(/vigência/);
  });
  it("número com vírgula ou ponto; zero e negativo não valem", () => {
    expect(parseNumber("2,5")).toBe(2.5);
    expect(parseNumber("2.5")).toBe(2.5);
    expect(parseNumber("0")).toBeNull();
    expect(parseNumber("-1")).toBeNull();
    expect(parseNumber("")).toBeNull();
  });
});

describe("confirmar aplicação", () => {
  it("exige data, dose e unidade escritas", () => {
    expect(validateConfirm(conf(), today)).toBeNull();
    expect(validateConfirm(conf({ dose: "" }), today)).toMatch(/dose/);
    expect(validateConfirm(conf({ unit: " " }), today)).toMatch(/unidade/);
    expect(validateConfirm(conf({ doneOn: "2026-12-05" }), today)).toMatch(/futuro/);
  });
  it("a baixa do estoque exige clínica, item, lote, quantidade e autorização", () => {
    const base = { stockOn: true, stockPick: "i|u", lotId: "l", qty: "1", stockAuthorized: true };
    expect(validateConfirm(conf(base), today)).toBeNull();
    expect(validateConfirm(conf({ ...base, place: "home" }), today)).toMatch(/clínica/);
    expect(validateConfirm(conf({ ...base, stockPick: "" }), today)).toMatch(/item/);
    expect(validateConfirm(conf({ ...base, lotId: "" }), today)).toMatch(/lote/);
    expect(validateConfirm(conf({ ...base, qty: "0" }), today)).toMatch(/quantidade/);
    expect(validateConfirm(conf({ ...base, stockAuthorized: false }), today)).toMatch(/autorizo|autoriza/i);
  });
});

describe("agenda", () => {
  it("valida data e intervalo", () => {
    expect(validateSchedule(sch(), today)).toBeNull();
    expect(validateSchedule(sch({ firstOn: "" }), today)).toMatch(/primeira/);
    expect(validateSchedule(sch({ firstOn: "2026-12-01" }), today)).toMatch(/anterior/);
    expect(validateSchedule(sch({ kind: "every_n_days", n: "0" }), today)).toMatch(/quantos/);
    expect(validateSchedule(sch({ kind: "every_n_days", n: "30" }), today)).toBeNull();
    expect(validateSchedule(sch({ kind: "weekly", n: "13" }), today)).toMatch(/até 12/);
    expect(validateSchedule(sch({ kind: "once", n: "" }), today)).toBeNull();
    expect(validateSchedule(sch({ proNotice: "91" }), today)).toMatch(/0 a 90/);
  });
  it("textos para leigo", () => {
    expect(intervalText({ interval_kind: "weekly", interval_n: 1 })).toBe("Toda semana");
    expect(intervalText({ interval_kind: "every_n_days", interval_n: 10 })).toBe("A cada 10 dias");
    expect(intervalText({ interval_kind: "monthly", interval_n: 2 })).toBe("A cada 2 meses");
    expect(intervalText({ interval_kind: "once", interval_n: 1 })).toBe("Uma única vez");
    expect(lateText(1)).toBe("Atrasada há 1 dia");
    expect(lateText(4)).toBe("Atrasada há 4 dias");
  });
});

describe("mensagens de erro", () => {
  it("traduz os códigos do banco", () => {
    expect(treatmentError({ message: "ITEM_EXISTS" })).toMatch(/já está em uso/);
    expect(treatmentError({ message: "LOT_EXPIRED" })).toMatch(/vencido/);
    expect(treatmentError({ message: "STOCK_NOT_AUTHORIZED" })).toMatch(/autoriza/);
    expect(treatmentError({ code: "42501", message: "forbidden" })).toMatch(/médico/);
    expect(treatmentError({ message: "???" })).toMatch(/Não foi possível/);
  });
});

describe("entrega de canetas/doses", () => {
  it("data não futura e quantidade inteira de 1 a 99", () => {
    expect(validateDelivery({ deliveredOn: today, quantity: "2" }, today)).toBeNull();
    expect(validateDelivery({ deliveredOn: "", quantity: "2" }, today)).toMatch(/data/);
    expect(validateDelivery({ deliveredOn: "2026-12-05", quantity: "2" }, today)).toMatch(/futuro/);
    for (const q of ["", "0", "100", "1,5", "-1", "abc"]) expect(validateDelivery({ deliveredOn: today, quantity: q }, today)).toMatch(/quantidade/);
    expect(validateDelivery({ deliveredOn: today, quantity: "99" }, today)).toBeNull();
  });
  it("texto no singular/plural e erros do banco em português", () => {
    expect(deliveryText(1)).toBe("1 caneta/dose");
    expect(deliveryText(3)).toBe("3 canetas/doses");
    expect(treatmentError({ message: "INVALID_QUANTITY" })).toMatch(/1 a 99/);
    expect(treatmentError({ message: "STOCK_LINK_INCOMPLETE" })).toMatch(/unidade/);
    expect(treatmentError({ message: "INSUFFICIENT_STOCK" })).toMatch(/Saldo insuficiente/);
  });
});

it("dateBR usa o dia de Brasília quando há hora e mantém a data pura", () => {
  expect(dateBRDia("2026-12-25T00:05:00+00:00")).toBe("24/12/2026");
  expect(dateBRDia("2026-12-25")).toBe("25/12/2026");
});
