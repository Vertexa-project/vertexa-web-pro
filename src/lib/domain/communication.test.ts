import { describe, expect, it } from "vitest";
import {
  channelOptions, defaultChannels, DEFAULT_COMM_TEMPLATE, normalizeContact, normalizeEmailMode, normalizeTimeline, renderCommTemplate, resolveChannels, summarizeSend,
  unknownTokens, validateBody, validateTemplate,
} from "./communication";

const full = normalizeContact({ email: "ana@x.test", accepts_email: true, has_app: true });

describe("modelo de texto {nome} {data} {clinica}", () => {
  it("monta com primeiro nome, data BR e clínica", () => {
    expect(renderCommTemplate("Oi {nome}, sua consulta na {clinica} é em {data}.", { name: "Ana Paula Souza", dateIso: "2026-12-20", clinic: "Clínica Aurora" })).toBe("Oi Ana, sua consulta na Clínica Aurora é em 20/12/2026.");
  });
  it("sem modelo usa o padrão; sem data/nome/clínica usa palavras neutras", () => {
    expect(renderCommTemplate(null, { name: null, dateIso: null, clinic: "" })).toBe(DEFAULT_COMM_TEMPLATE.replace("{nome}", "paciente").replace("{clinica}", "clínica").replace("{data}", "breve"));
    expect(renderCommTemplate("   ", { name: "Zé", dateIso: "2026-01-02", clinic: "C" })).toContain("Zé");
  });
  it("repete a variável e deixa o resto do texto intacto", () => {
    expect(renderCommTemplate("{nome}, {nome}! {x}", { name: "Bia", dateIso: null, clinic: "C" })).toBe("Bia, Bia! {x}");
  });
  it("modelo da clínica só aceita as 3 variáveis", () => {
    expect(unknownTokens("{nome} {exame} {data} {exame}")).toEqual(["{exame}"]);
    expect(validateTemplate("Oi {nome}")).toBeNull();
    expect(validateTemplate("Oi {quando}")).toMatch(/\{quando\}/);
    expect(validateTemplate("x".repeat(501))).toMatch(/500/);
  });
  it("mensagem vazia ou longa demais", () => {
    expect(validateBody("  ")).toBeTruthy();
    expect(validateBody("a".repeat(2001))).toMatch(/2000/);
    expect(validateBody("ok")).toBeNull();
  });
});

describe("escolha de canal e opt-out", () => {
  it("paciente com tudo: app e e-mail disponíveis e marcados por padrão", () => {
    expect(channelOptions(full).every((o) => o.available)).toBe(true);
    expect(defaultChannels(full)).toEqual(["app", "email"]);
  });
  it("sem e-mail: e-mail indisponível (no_email) e fora do padrão", () => {
    const c = normalizeContact({ email: null, accepts_email: true, has_app: true });
    expect(channelOptions(c).find((o) => o.channel === "email")).toMatchObject({ available: false, reason: "no_email" });
    expect(defaultChannels(c)).toEqual(["app"]);
  });
  it("opt-out: tem e-mail mas não aceita → opt_out; e-mail escolhido à mão é barrado", () => {
    const c = normalizeContact({ email: "a@x.test", accepts_email: false, has_app: true });
    expect(channelOptions(c).find((o) => o.channel === "email")).toMatchObject({ available: false, reason: "opt_out" });
    expect(resolveChannels(["app", "email"], c)).toEqual({ send: ["app"], blocked: [{ channel: "email", reason: "opt_out" }] });
  });
  it("sem conta no app: só e-mail", () => {
    const c = normalizeContact({ email: "a@x.test", accepts_email: true, has_app: false });
    expect(resolveChannels(["app", "email"], c)).toEqual({ send: ["email"], blocked: [{ channel: "app", reason: "no_app" }] });
  });
  it("não envia canal que não foi escolhido", () => {
    expect(resolveChannels(["email"], full)).toEqual({ send: ["email"], blocked: [] });
  });
  it("contato ausente/ruim vira 'aceita' por padrão mas sem e-mail → não envia", () => {
    const c = normalizeContact(null);
    expect(c).toMatchObject({ email: null, accepts_email: true, can_email: false, has_app: false });
  });
});

describe("resumo do envio", () => {
  it("e-mail simulado deixa claro que nada saiu", () => {
    const r = summarizeSend({ app: { status: "sent" }, email: { status: "pending", log_id: "1" } }, { status: "simulated" });
    expect(r.ok).toBe(true);
    expect(r.lines).toEqual(["App: enviado.", "E-mail: simulado (em teste, nada saiu)."]);
  });
  it("bloqueio e falha aparecem com o motivo", () => {
    const r = summarizeSend({ app: { status: "blocked", reason: "no_app" }, email: { status: "blocked", reason: "opt_out" } }, null);
    expect(r.ok).toBe(false);
    expect(r.lines.join(" ")).toMatch(/conta no app/);
    expect(r.lines.join(" ")).toMatch(/não aceita e-mail/);
    expect(summarizeSend({ app: null, email: { status: "pending", log_id: "1" } }, { status: "failed" }).ok).toBe(false);
  });
});

describe("caixa única e modo do e-mail", () => {
  it("normaliza a linha do tempo e descarta lixo", () => {
    const t = normalizeTimeline([
      { id: "a", at: "2026-12-01T10:00:00Z", kind: "reminder", channel: "email", direction: "out", status: "simulated", subject: "S", body: "B", source: "care" },
      { id: "b", at: "2026-12-01T09:00:00Z", kind: "message", channel: "app", direction: "in", status: "received", body: "Oi", source: "chat" },
      { id: "c", at: "x", status: "weird" }, null,
    ]);
    expect(t.map((i) => [i.id, i.channel, i.status])).toEqual([["a", "email", "simulated"], ["b", "app", "received"]]);
    expect(normalizeTimeline(undefined)).toEqual([]);
  });
  it("modo do e-mail: real ou simulado com motivo (padrão: sem chave)", () => {
    expect(normalizeEmailMode({ mode: "real" })).toEqual({ mode: "real" });
    expect(normalizeEmailMode({ mode: "simulated", reason: "disabled" })).toEqual({ mode: "simulated", reason: "disabled" });
    expect(normalizeEmailMode(null)).toEqual({ mode: "simulated", reason: "no_key" });
  });
});
