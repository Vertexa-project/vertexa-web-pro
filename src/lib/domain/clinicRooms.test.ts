import { describe, expect, it } from "vitest";

import { matchesAgenda, roomOptions, type AgendaFilters } from "./clinicRooms";
import { withMoney } from "@/lib/api/appointments";
import type { AgendaItem, AppointmentView } from "@/types/db";

const all: AgendaFilters = { unit: "todos", professional: "todos", service: "todos", room: "todos" };
const appt = (x: Partial<AppointmentView>) => ({ id: "x", source: "internal", title: "t", starts_at: "2026-12-24T12:00:00Z", ends_at: null, all_day: false, appointment: { professional_id: "p1", service_id: "s1", room_id: "r1", unit_id: "u1", ...x } }) as unknown as AgendaItem;
const google = { id: "g", source: "google" } as unknown as AgendaItem;

describe("filtros da agenda única", () => {
  it("combina profissional, serviço, sala e local; 'sem' pega o que está vazio", () => {
    expect(matchesAgenda(appt({}), { ...all, service: "s1", room: "r1", professional: "p1", unit: "u1" }, null)).toBe(true);
    expect(matchesAgenda(appt({}), { ...all, service: "s2" }, null)).toBe(false);
    expect(matchesAgenda(appt({}), { ...all, room: "sem" }, null)).toBe(false);
    expect(matchesAgenda(appt({ room_id: null }), { ...all, room: "sem" }, null)).toBe(true);
    expect(matchesAgenda(appt({ professional_id: "p2" }), { ...all, professional: "p1" }, "p1")).toBe(false);
  });
  it("Google continua no padrão do profissional (só as minhas) e some com filtro de serviço ou sala", () => {
    expect(matchesAgenda(google, { ...all, professional: "p1" }, "p1")).toBe(true);
    expect(matchesAgenda(google, { ...all, professional: "p2" }, "p1")).toBe(false);
    expect(matchesAgenda(google, { ...all, room: "r1" }, "p1")).toBe(false);
  });
  it("sala: só as ativas do local, mais a que o compromisso já tem", () => {
    const rooms = [{ id: "a", unit_id: "u1", name: "A", is_active: true }, { id: "b", unit_id: "u1", name: "B", is_active: false }, { id: "c", unit_id: "u2", name: "C", is_active: true }];
    expect(roomOptions(rooms, "u1", null).map((r) => r.id)).toEqual(["a"]);
    expect(roomOptions(rooms, "u1", "b").map((r) => r.id)).toEqual(["a", "b"]);
    expect(roomOptions(rooms, null, null).map((r) => r.id)).toEqual(["a", "c"]);
  });
  it("valor: quem o servidor não devolveu fica marcado como escondido, sem valor", () => {
    const [a, b] = withMoney([{ id: "a" }, { id: "b" }] as AppointmentView[], [{ id: "a", price_cents: 100, payment_method: null, payment_status: "pago" }]);
    expect(a).toMatchObject({ price_cents: 100, payment_status: "pago" });
    expect(a.money_hidden).toBeUndefined();
    expect(b.money_hidden).toBe(true);
    expect(b.price_cents).toBeUndefined();
  });
});
