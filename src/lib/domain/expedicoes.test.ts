import { describe, expect, it } from "vitest";

import { canSeeExpedicoes, EXPEDICOES_HOME, EXPEDICOES_TABS, moderationError, reasonsText, reportsText, statusText } from "./expedicoes";

describe("expedições (domínio do painel)", () => {
  it("acesso: admin e clínico/gestor sim; só Recepção, Financeiro ou Estoque não", () => {
    expect(canSeeExpedicoes(true, ["financeiro"])).toBe(true);
    expect(canSeeExpedicoes(false, [])).toBe(true);
    expect(canSeeExpedicoes(false, ["gestor"])).toBe(true);
    expect(canSeeExpedicoes(false, ["recepcao"])).toBe(false);
    expect(canSeeExpedicoes(false, ["financeiro"])).toBe(false);
    expect(canSeeExpedicoes(false, ["recepcao", "financeiro", "estoquista"])).toBe(false);
  });
  it("a primeira aba é a Moderação (a Entrega 5 acrescenta as suas depois)", () => {
    expect(EXPEDICOES_TABS[0]).toMatchObject({ to: EXPEDICOES_HOME, label: "Moderação" });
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
});
