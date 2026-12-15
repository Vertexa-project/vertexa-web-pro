import { describe, expect, it } from "vitest";

import {
  announcementError, BODY_MAX, canManageNovidades, countAnnouncements, countsText, sortAnnouncements, TITLE_MAX, validateAnnouncement, type AnnouncementRow,
} from "./novidades";

const row = (id: string, o: Partial<AnnouncementRow> = {}): AnnouncementRow => ({
  id, clinic_id: "c1", title: `T${id}`, body: "x", pinned: false, published_at: "2026-12-10T12:00:00Z", archived_at: null, created_at: "2026-12-10T12:00:00Z", updated_at: "2026-12-10T12:00:00Z", ...o,
});

describe("novidades do app · regras", () => {
  it("limites iguais aos do banco: 120 no título, 2000 no texto", () => {
    expect([TITLE_MAX, BODY_MAX]).toEqual([120, 2000]);
    expect(validateAnnouncement({ title: "a".repeat(120), body: "b".repeat(2000), pinned: false })).toEqual({});
    expect(validateAnnouncement({ title: "a".repeat(121), body: "b", pinned: false }).title).toMatch(/até 120/);
    expect(validateAnnouncement({ title: "a", body: "b".repeat(2001), pinned: false }).body).toMatch(/até 2000/);
  });
  it("título e texto só com espaços não valem", () => {
    const e = validateAnnouncement({ title: "   ", body: " \n ", pinned: true });
    expect(e.title).toBe("Escreva um título.");
    expect(e.body).toBe("Escreva o aviso.");
  });
  it("conta publicados, fixados, agendados e arquivados", () => {
    const now = new Date("2026-12-15T12:00:00Z");
    const rows = [row("1", { pinned: true }), row("2"), row("3", { archived_at: "2026-12-11T00:00:00Z", pinned: true }), row("4", { published_at: "2026-12-20T00:00:00Z" })];
    const c = countAnnouncements(rows, now);
    expect(c).toEqual({ published: 2, pinned: 1, archived: 1, scheduled: 1 });
    expect(countsText(c)).toBe("2 publicados · 1 fixado · 1 agendado · 1 arquivado");
    expect(countsText({ published: 1, pinned: 0, archived: 0, scheduled: 0 })).toBe("1 publicado · 0 arquivados");
  });
  it("ordem: fixados, depois mais novos, arquivados por último", () => {
    const rows = [
      row("a", { published_at: "2026-12-01T00:00:00Z" }), row("b", { published_at: "2026-12-05T00:00:00Z" }),
      row("c", { pinned: true, published_at: "2026-11-01T00:00:00Z" }), row("d", { archived_at: "2026-12-06T00:00:00Z", published_at: "2026-12-09T00:00:00Z" }),
    ];
    expect(sortAnnouncements(rows).map((r) => r.id)).toEqual(["c", "b", "a", "d"]);
  });
  it("só admin, gestor e profissional clínico publicam; Recepção, Financeiro e Estoque sozinhos não", () => {
    expect(canManageNovidades(true, ["recepcao"])).toBe(true);
    expect(canManageNovidades(false, [])).toBe(true);
    expect(canManageNovidades(false, ["gestor"])).toBe(true);
    expect(canManageNovidades(false, ["recepcao"])).toBe(false);
    expect(canManageNovidades(false, ["financeiro", "estoquista"])).toBe(false);
  });
  it("erros do servidor viram frase clara", () => {
    expect(announcementError({ code: "42501" })).toMatch(/permissão/);
    expect(announcementError({ code: "23514" })).toMatch(/120/);
    expect(announcementError(new Error("x"))).toMatch(/Tente de novo/);
  });
});
