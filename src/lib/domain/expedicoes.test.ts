import { describe, expect, it } from "vitest";

import {
  canSeeExpedicoes, COVER_ARTS, coverSrc, durationDays, EXPEDICOES_HOME, EXPEDICOES_TABS, fmtDay, moderationError, panelError, PATIENT_APP_ORIGIN, reasonsText, reportsText, statusText, validateExpeditionForm,
} from "./expedicoes";

describe("expedições (domínio do painel)", () => {
  it("acesso: admin e clínico/gestor sim; só Recepção, Financeiro ou Estoque não", () => {
    expect(canSeeExpedicoes(true, ["financeiro"])).toBe(true);
    expect(canSeeExpedicoes(false, [])).toBe(true);
    expect(canSeeExpedicoes(false, ["gestor"])).toBe(true);
    expect(canSeeExpedicoes(false, ["recepcao"])).toBe(false);
    expect(canSeeExpedicoes(false, ["financeiro"])).toBe(false);
    expect(canSeeExpedicoes(false, ["recepcao", "financeiro", "estoquista"])).toBe(false);
  });
  it("abas: Expedições (a primeira, a casa), Acompanhamento e Moderação", () => {
    expect(EXPEDICOES_TABS[0]).toMatchObject({ to: EXPEDICOES_HOME, label: "Expedições" });
    expect(EXPEDICOES_TABS.map((t) => t.label)).toEqual(["Expedições", "Acompanhamento", "Moderação"]);
  });
  it("textos", () => {
    expect(reportsText(1)).toBe("1 denúncia"); expect(reportsText(3)).toBe("3 denúncias");
    expect(statusText("em_revisao")).toMatch(/Fora do mural/); expect(statusText("ativa")).toMatch(/Ainda aparece/);
    expect(reasonsText([{ reason: "ofensivo", count: 2 }, { reason: "spam", count: 1 }])).toBe("Ofensiva (2), Spam (1)");
    expect(reasonsText(null)).toBe("—");
    expect(moderationError({ hint: "NOT_STAFF" })).toMatch(/permissão/);
    expect(moderationError({ hint: "POST_NOT_FOUND" })).toMatch(/já foi decidida/);
    expect(moderationError(new Error("x"))).toMatch(/Tente de novo/);
  });

  describe("formulário da expedição da clínica", () => {
    const L = { minDays: 21, maxDays: 30, dayMeters: 100 };
    const ok = { title: "Verão da clínica", description: "", coverUrl: "", start: "2026-12-10", end: "2026-12-30", mode: "ambos" as const };
    it("duração conta início e fim", () => {
      expect(durationDays("2026-12-10", "2026-12-30")).toBe(21);
      expect(durationDays("2026-12-10", "2026-12-10")).toBe(1);
      expect(durationDays("2026-12-10", "2026-12-09")).toBeNull();
      expect(durationDays("", "2026-12-09")).toBeNull();
    });
    it("aceita 21 e 30 dias; recusa 20 e 31", () => {
      expect(validateExpeditionForm(ok, L, "2026-12-03", true)).toEqual({});
      expect(validateExpeditionForm({ ...ok, end: "2027-01-08" }, L, "2026-12-03", true)).toEqual({});
      expect(validateExpeditionForm({ ...ok, end: "2026-12-29" }, L, "2026-12-03", true).end).toMatch(/21 a 30 dias \(esta tem 20\)/);
      expect(validateExpeditionForm({ ...ok, end: "2027-01-09" }, L, "2026-12-03", true).end).toMatch(/esta tem 31/);
      expect(validateExpeditionForm({ ...ok, end: "2026-12-01" }, L, "2026-12-03", true).end).toMatch(/antes do início/);
    });
    it("nome, texto, capa e datas", () => {
      expect(validateExpeditionForm({ ...ok, title: "ab" }, L, "2026-12-03", true).title).toMatch(/3 letras/);
      expect(validateExpeditionForm({ ...ok, title: "a".repeat(61) }, L, "2026-12-03", true).title).toMatch(/60/);
      expect(validateExpeditionForm({ ...ok, description: "d".repeat(501) }, L, "2026-12-03", true).description).toMatch(/500/);
      expect(validateExpeditionForm({ ...ok, coverUrl: "http://x.com/a.png" }, L, "2026-12-03", true).coverUrl).toMatch(/https/);
      expect(validateExpeditionForm({ ...ok, coverUrl: "javascript:alert(1)" }, L, "2026-12-03", true).coverUrl).toMatch(/https/);
      expect(validateExpeditionForm({ ...ok, coverUrl: "https://x.com/a.png" }, L, "2026-12-03", true)).toEqual({});
      expect(validateExpeditionForm({ ...ok, coverUrl: "/expeditions/natal.webp" }, L, "2026-12-03", true)).toEqual({});
      expect(validateExpeditionForm({ ...ok, start: "", end: "" }, L, "2026-12-03", true)).toMatchObject({ start: expect.any(String), end: expect.any(String) });
    });
    it("início no passado só vale se o início mudou (edição de expedição já em curso)", () => {
      expect(validateExpeditionForm({ ...ok, start: "2026-12-01", end: "2026-12-21" }, L, "2026-12-03", true).start).toMatch(/passado/);
      expect(validateExpeditionForm({ ...ok, start: "2026-12-01", end: "2026-12-21" }, L, "2026-12-03", false)).toEqual({});
    });
    it("capa: a arte do app mostra a prévia a partir do app do paciente; link e vazio ficam como estão", () => {
      expect(coverSrc("/expeditions/natal.webp")).toBe(`${PATIENT_APP_ORIGIN}/expeditions/natal.webp`);
      expect(coverSrc("https://x.com/a.png")).toBe("https://x.com/a.png");
      expect(coverSrc(null)).toBeNull();
      expect(COVER_ARTS).toHaveLength(17);
      expect(COVER_ARTS[0]).toEqual({ path: "/expeditions/natal.webp", label: "Natal" });
    });
    it("mensagens do painel e data curta", () => {
      expect(panelError({ hint: "NOT_ADMIN" })).toMatch(/administrador/);
      expect(panelError({ hint: "HAS_PARTICIPANTS" })).toMatch(/Já tem gente subindo/);
      expect(panelError({ hint: "DURATION_INVALID" })).toMatch(/21 a 30/);
      expect(panelError({ hint: "COVER_SIZE" })).toMatch(/2 MB/);
      expect(panelError(new Error("x"))).toMatch(/Tente de novo/);
      expect(fmtDay("2026-12-24")).toBe("24/12");
      expect(fmtDay(null)).toBe("");
    });
  });
});
