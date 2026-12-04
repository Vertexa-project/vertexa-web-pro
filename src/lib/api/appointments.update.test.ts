import { describe, expect, it } from "vitest";
import { toUpdateRow } from "./appointments";

describe("toUpdateRow", () => {
  it("envia só as colunas que o banco libera para alterar", () => {
    const row = toUpdateRow({
      clinicId: "c1", title: " Consulta ", startsAt: "2026-12-09T12:00:00Z", endsAt: null,
      patientId: "p1", professionalId: "pr1", notes: " obs ", type: "consulta", status: "confirmado",
    } as never);
    expect(Object.keys(row).sort()).toEqual(["ends_at", "notes", "professional_id", "starts_at", "status", "title", "type"]);
    expect(row.title).toBe("Consulta");
  });
});
