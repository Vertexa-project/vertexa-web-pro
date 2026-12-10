import { describe, expect, it } from "vitest";
import { browserLocalToISO, isoToBrowserLocal, whenLocal } from "@/lib/domain/agendaE2";

// D192: o aviso da lista de espera e o "Marcar" usam o mesmo fuso da Agenda (o do computador), não Brasília fixo.
describe("horário da lista de espera no fuso de quem usa", () => {
  it("o horário sugerido volta igual ao que a Agenda mostra", () => {
    const iso = new Date(2026, 11, 11, 11, 0).toISOString();
    expect(isoToBrowserLocal(iso)).toBe("2026-12-11T11:00");
    expect(browserLocalToISO("2026-12-11T11:00")).toBe(iso);
  });
  it("o aviso de horário liberado mostra a hora local", () => {
    const iso = new Date(2026, 11, 11, 16, 0).toISOString();
    expect(whenLocal(iso)).toMatch(/11\/12 às 16:00$/);
  });
});
