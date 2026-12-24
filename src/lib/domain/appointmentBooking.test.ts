import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
import { toInsertRows, toUpdateRow, type AppointmentInput } from "@/lib/api/appointments";
import { appointmentTitle, endAfter, pickAttending, servicePrice, shiftEnd } from "./appointmentBooking";

const base: AppointmentInput = { clinicId: "c", title: "Consulta", startsAt: "2027-01-10T12:00:00.000Z", endsAt: "2027-01-10T13:00:00.000Z", patientId: "p", professionalId: "pr", notes: null, type: "consulta", situation: "confirmada" };

describe("serviço, valor e repetição do compromisso", () => {
  it("sem repetição grava uma linha e não cria série", () => {
    expect(toInsertRows(base)).toHaveLength(1);
    expect(toInsertRows(base)[0]).not.toHaveProperty("series_id");
  });
  it("repete em ordem, no mesmo horário, na mesma série; as seguintes nascem agendadas e a receber", () => {
    const rows = toInsertRows({ ...base, paymentStatus: "pago", repeatDays: [60, 30, 30] }, () => "s1") as Array<Record<string, unknown>>;
    expect(rows.map((r) => String(r.starts_at).slice(0, 10))).toEqual(["2027-01-10", "2027-02-09", "2027-03-11"]);
    expect(rows.every((r) => r.series_id === "s1")).toBe(true);
    expect(rows.map((r) => r.payment_status)).toEqual(["pago", "pendente", "pendente"]);
    expect(rows.map((r) => r.situation)).toEqual(["confirmada", "agendada", "agendada"]);
    expect((Date.parse(String(rows[1].ends_at)) - Date.parse(String(rows[1].starts_at))) / 60000).toBe(60);
  });
  it("arrastar no calendário não apaga serviço, valor nem pagamento; limpar no formulário apaga", () => {
    expect(Object.keys(toUpdateRow(base))).not.toEqual(expect.arrayContaining(["service_id"]));
    expect(toUpdateRow(base)).not.toHaveProperty("price_cents");
    expect(toUpdateRow({ ...base, serviceId: null, priceCents: null })).toMatchObject({ service_id: null, price_cents: null });
  });
  it("preço do local vale antes do padrão; término sai da duração", () => {
    const s = { id: "s", name: "Consulta", category: "consulta", duration_min: 50, online_enabled: false, professional_ids: [], default_price_cents: 30000, unit_prices: { u1: 45000 } };
    expect([servicePrice(s, "u1"), servicePrice(s, "u2"), servicePrice(s, null), servicePrice(null, null)]).toEqual([45000, 30000, 30000, null]);
    expect([endAfter("09:00", 50), endAfter("22:30", 50), endAfter("09:00", null)]).toEqual(["09:50", null, null]);
  });
});

describe("título automático", () => {
  it("diz quem é o paciente, com ou sem serviço, e respeita o digitado", () => {
    expect(appointmentTitle("", "Retorno cardio", "Consulta", "Ana Lima")).toBe("Retorno cardio · Ana Lima");
    expect(appointmentTitle(" ", undefined, "Consulta", "Ana Lima")).toBe("Consulta · Ana Lima");
    expect(appointmentTitle("Avaliação", "Retorno cardio", "Consulta", "Ana Lima")).toBe("Avaliação");
    expect(appointmentTitle("", undefined, "Consulta", "")).toBe("");
  });
});

describe("término acompanha o início", () => {
  it("mantém a duração e não estraga um término vazio ou fora do dia", () => {
    expect(shiftEnd("09:00", "10:00", "10:00")).toBe("11:00");
    expect(shiftEnd("09:00", "09:30", "14:15")).toBe("14:45");
    expect(shiftEnd("09:00", "", "10:00")).toBe("");
    expect(shiftEnd("09:00", "10:00", "")).toBe("10:00");
    expect(shiftEnd("09:00", "11:00", "22:30")).toBe("11:00");
  });
});

describe("profissional do compromisso novo", () => {
  const pros = [{ id: "a" }, { id: "b" }];
  it("quem não atende nunca vira o profissional; o único do serviço ou da clínica já vem escolhido", () => {
    expect(pickAttending("a", pros)).toBe("a");
    expect(pickAttending("recepcao", pros)).toBeNull();
    expect(pickAttending("recepcao", pros, ["b"])).toBe("b");
    expect(pickAttending("recepcao", [{ id: "a" }])).toBe("a");
    expect(pickAttending("recepcao", pros, ["fora"])).toBeNull();
  });
});
