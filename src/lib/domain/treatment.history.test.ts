import { describe, expect, it } from "vitest";

import { sortHistory, type MedApp } from "./treatment";

const app = (id: string, status: MedApp["status"], scheduled_on: string, done_on: string | null = null) => ({ id, status, scheduled_on, done_on }) as unknown as MedApp;

describe("sortHistory", () => {
  it("realizada de hoje vem antes das canceladas futuras", () => {
    const out = sortHistory([app("c1", "cancelled", "2027-03-01"), app("c2", "cancelled", "2027-02-01"), app("d", "done", "2026-12-04", "2026-12-04"), app("r", "rescheduled", "2026-12-11")]);
    expect(out.map((a) => a.id)).toEqual(["d", "r", "c1", "c2"]);
  });
  it("realizadas: a mais recente primeiro, pela data em que foi feita", () => {
    const out = sortHistory([app("a", "done", "2026-11-01", "2026-11-02"), app("b", "done", "2026-11-20", "2026-11-20")]);
    expect(out.map((a) => a.id)).toEqual(["b", "a"]);
  });
});
