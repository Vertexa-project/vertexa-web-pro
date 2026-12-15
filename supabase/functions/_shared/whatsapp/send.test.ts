// Envio, modelos, mídia e ações da tela (Quadro #2577). Graph API e banco são de mentira (fetch e deps injetados).
import { describe, expect, it, vi } from "vitest";

import { buildOutboundPayload, DbError, handleAdmin, type AdminDeps, type PrepareRow } from "./admin.ts";
import { dispatchOne, type ClaimedRow, type DispatchDeps, type Secrets } from "./dispatch.ts";
import {
  buildTemplatePayload, buildTextPayload, classifyGraphError, downloadMedia, mapTemplates, mediaHostAllowed, renderTemplate, sendMessage, templateVariables,
  type FetchLike,
} from "./graph.ts";
import { formatPhone, phoneKey } from "./phone.ts";
import { splitText, WA_MAX_TEXT } from "./text.ts";

const CLINIC = "11111111-1111-4111-8111-111111111111";
const LEAD = "22222222-2222-4222-8222-222222222222";
const REQ = "33333333-3333-4333-8333-333333333333";
const MSG = "44444444-4444-4444-8444-444444444444";
const OB = "55555555-5555-4555-8555-555555555555";
const SEC: Secrets = { phone_number_id: "PID_A", waba_id: "WABA_A", app_secret: "s", access_token: "TOKEN_SECRETO_NAO_VAZA_1234", status: "connected" };
const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("telefone e texto", () => {
  it("phoneKey junta 12 e 13 dígitos do mesmo celular e ignora formatação", () => {
    expect(phoneKey("5541999998888")).toBe("41999998888");
    expect(phoneKey("554199998888")).toBe("41999998888");
    expect(phoneKey("(41) 99999-8888")).toBe("41999998888");
    expect(phoneKey("4133334444")).toBe("4133334444"); // fixo (começa com 3) não ganha 9
    expect(phoneKey("14155550100")).toBe("14155550100"); // fora do BR
    expect(phoneKey("")).toBeNull();
    expect(formatPhone("554199998888")).toBe("+55 41 99999-8888");
  });
  it("texto até 4096 vai inteiro; acima, divide sem perder nada e sem passar do limite", () => {
    expect(splitText("  oi  ")).toEqual(["oi"]);
    expect(splitText("   ")).toEqual([]);
    const long = Array.from({ length: 900 }, (_, i) => `Frase número ${i}.`).join(" ");
    const parts = splitText(long);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= WA_MAX_TEXT)).toBe(true);
    expect(parts.join(" ").replace(/\s+/g, " ")).toBe(long.replace(/\s+/g, " "));
    const noSpaces = "x".repeat(WA_MAX_TEXT * 2 + 5);
    expect(splitText(noSpaces).map((p) => p.length)).toEqual([WA_MAX_TEXT, WA_MAX_TEXT, 5]);
    const paragraphs = `${"a".repeat(3000)}\n\n${"b".repeat(3000)}`;
    expect(splitText(paragraphs)).toEqual(["a".repeat(3000), "b".repeat(3000)]);
  });
});

describe("modelos e payloads da Meta", () => {
  it("lê variáveis posicionais e nomeadas, sem repetir", () => {
    expect(templateVariables("Olá {{1}}, sua consulta é {{2}}. Até {{1}}!").map((v) => v.key)).toEqual(["1", "2"]);
    expect(templateVariables("Oi {{nome}} ({{ data_consulta }})")).toEqual([{ key: "nome", named: true, index: 0 }, { key: "data_consulta", named: true, index: 1 }]);
    expect(renderTemplate("Oi {{nome}}, {{hora}}", { nome: "Ana", hora: "10h" })).toBe("Oi Ana, 10h");
  });
  it("só lista modelos APROVADOS, com idioma e corpo", () => {
    const list = mapTemplates({ data: [
      { name: "boas_vindas", status: "APPROVED", language: "pt_BR", category: "UTILITY", components: [{ type: "BODY", text: "Olá {{1}}!" }] },
      { name: "pendente", status: "PENDING", language: "pt_BR", components: [{ type: "BODY", text: "x" }] },
      { name: "rejeitado", status: "REJECTED", language: "pt_BR", components: [] },
      { name: "com_foto", status: "APPROVED", language: "pt_BR", components: [{ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "Foto" }] },
    ] });
    expect(list.map((t) => t.name)).toEqual(["boas_vindas", "com_foto"]);
    expect(list[0]).toMatchObject({ language: "pt_BR", body: "Olá {{1}}!", hasMedia: false });
    expect(list[1].hasMedia).toBe(true);
  });
  it("payload de texto e de modelo (posicional e nomeado; vazio vira '-'; quebra de linha vira espaço)", () => {
    expect(buildTextPayload("5541999998888", "oi")).toMatchObject({ messaging_product: "whatsapp", to: "5541999998888", type: "text", text: { body: "oi" } });
    const pos = buildTemplatePayload("5541", { name: "t", language: "pt_BR", variables: templateVariables("{{1}} e {{2}}") }, { "1": "Ana\nSilva", "2": "" });
    expect(pos.template).toEqual({ name: "t", language: { code: "pt_BR" }, components: [{ type: "body", parameters: [{ type: "text", text: "Ana Silva" }, { type: "text", text: "-" }] }] });
    const named = buildTemplatePayload("5541", { name: "t", language: "pt_BR", variables: templateVariables("{{nome}}") }, { nome: "Ana" });
    expect(named.template.components[0].parameters[0]).toEqual({ type: "text", parameter_name: "nome", text: "Ana" });
    expect(buildTemplatePayload("5541", { name: "t", language: "pt_BR", variables: [] }, {}).template.components).toEqual([]);
  });
  it("classifica os erros mais comuns da Meta", () => {
    expect(classifyGraphError(401, 190)).toBe("auth");
    expect(classifyGraphError(400, 131047)).toBe("window");
    expect(classifyGraphError(400, 132001)).toBe("template");
    expect(classifyGraphError(400, 131026)).toBe("recipient");
    expect(classifyGraphError(429, 130429)).toBe("rate");
    expect(classifyGraphError(500, null)).toBe("server");
  });
});

describe("sendMessage e despacho (nunca dobrar envio)", () => {
  it("200 com wamid = enviado; 4xx = recusa certa; 5xx, rede e 200 sem wamid = ambíguo", async () => {
    const ok = vi.fn<FetchLike>(async () => res(200, { messages: [{ id: "wamid.X" }] }));
    expect(await sendMessage(ok, "PID", "T", { a: 1 })).toEqual({ wamid: "wamid.X" });
    expect(ok.mock.calls[0][0]).toBe("https://graph.facebook.com/v25.0/PID/messages");
    await expect(sendMessage(async () => res(400, { error: { code: 131047, message: "x" } }), "PID", "T", {})).rejects.toMatchObject({ kind: "window", ambiguous: false });
    await expect(sendMessage(async () => res(503, {}), "PID", "T", {})).rejects.toMatchObject({ ambiguous: true });
    await expect(sendMessage(async () => { throw new Error("socket"); }, "PID", "T", {})).rejects.toMatchObject({ kind: "network", ambiguous: true });
    await expect(sendMessage(async () => res(200, {}), "PID", "T", {})).rejects.toMatchObject({ ambiguous: true });
  });

  function deps(over: { claimed?: ClaimedRow | null; fetchImpl?: FetchLike; secrets?: Secrets | null } = {}) {
    const claimed: ClaimedRow | null = over.claimed === undefined ? { id: OB, clinic_id: CLINIC, kind: "text", payload: { text: "Olá" }, to: "5541999998888", message_id: MSG } : over.claimed;
    const finish = vi.fn(async () => undefined);
    const claim = vi.fn(async () => claimed);
    const d: DispatchDeps = {
      claim, finish, secrets: async () => (over.secrets === undefined ? SEC : over.secrets),
      fetchImpl: over.fetchImpl ?? (async () => res(200, { messages: [{ id: "wamid.OK" }] })), buildPayload: buildOutboundPayload,
    };
    return { d, finish, claim };
  }
  it("já pego por outro despacho: não chama a Meta", async () => {
    const f = vi.fn<FetchLike>();
    const { d, finish } = deps({ claimed: null, fetchImpl: f });
    expect(await dispatchOne(OB, d)).toEqual({ id: OB, outcome: "skipped" });
    expect(f).not.toHaveBeenCalled();
    expect(finish).not.toHaveBeenCalled();
  });
  it("sucesso grava wamid; envia ao telefone do lead com o token da clínica (e o token nunca vai no corpo)", async () => {
    const f = vi.fn<FetchLike>(async () => res(200, { messages: [{ id: "wamid.OK" }] }));
    const { d, finish } = deps({ fetchImpl: f });
    expect(await dispatchOne(OB, d)).toMatchObject({ outcome: "sent", wamid: "wamid.OK" });
    expect(finish).toHaveBeenCalledWith(OB, "sent", "wamid.OK", null);
    const init = f.mock.calls[0][1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${SEC.access_token}`);
    expect(JSON.parse(init.body as string)).toMatchObject({ to: "5541999998888", type: "text", text: { body: "Olá" } });
    expect(String(init.body)).not.toContain(SEC.access_token as string);
  });
  it("resposta ambígua (timeout/5xx) vira 'uncertain' e NÃO tenta de novo", async () => {
    const f = vi.fn<FetchLike>(async () => { throw new Error("timeout"); });
    const { d, finish } = deps({ fetchImpl: f });
    const r = await dispatchOne(OB, d);
    expect(r.outcome).toBe("uncertain");
    expect(f).toHaveBeenCalledTimes(1);
    expect(finish).toHaveBeenCalledWith(OB, "uncertain", null, expect.stringContaining("Confira no celular"));
  });
  it("recusa definitiva da Meta vira 'failed' com texto para a pessoa (sem o corpo cru)", async () => {
    const { d, finish } = deps({ fetchImpl: async () => res(401, { error: { code: 190, message: "Error validating access token: Session has expired" } }) });
    const r = await dispatchOne(OB, d);
    expect(r.outcome).toBe("failed");
    expect(finish).toHaveBeenCalledWith(OB, "failed", null, expect.stringContaining("token"));
    expect(JSON.stringify(finish.mock.calls)).not.toContain("Session has expired");
  });
  it("canal desconectado: falha sem chamar a Meta", async () => {
    const f = vi.fn<FetchLike>();
    const { d, finish } = deps({ fetchImpl: f, secrets: { ...SEC, status: "disconnected", access_token: null } });
    expect((await dispatchOne(OB, d)).outcome).toBe("failed");
    expect(f).not.toHaveBeenCalled();
    expect(finish).toHaveBeenCalledWith(OB, "failed", null, expect.any(String));
  });
  it("modelo vai com nome, idioma e variáveis guardadas na fila", () => {
    const row: ClaimedRow = { id: OB, clinic_id: CLINIC, kind: "template", to: "5541", message_id: MSG, payload: { template: { name: "boas_vindas", language: "pt_BR", variables: templateVariables("Olá {{nome}}"), values: { nome: "Ana" } } } };
    expect(buildOutboundPayload(row)).toMatchObject({ type: "template", template: { name: "boas_vindas", language: { code: "pt_BR" } } });
  });
});

describe("mídia recebida", () => {
  it("só aceita hosts da Meta em https", () => {
    expect(mediaHostAllowed("https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1")).toBe(true);
    expect(mediaHostAllowed("https://scontent.whatsapp.net/v/x")).toBe(true);
    expect(mediaHostAllowed("http://lookaside.fbsbx.com/x")).toBe(false);
    expect(mediaHostAllowed("https://evil.example.com/fbsbx.com")).toBe(false);
    expect(mediaHostAllowed("https://fbsbx.com.evil.io/x")).toBe(false);
  });
  it("baixa com o token, sem seguir redirecionamento, e recusa tipo ou tamanho fora do permitido", async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const f: FetchLike = async (u, init) => {
      calls.push([u, init]);
      if (u.includes("graph.facebook.com")) return res(200, { url: "https://lookaside.fbsbx.com/m/1", mime_type: "image/jpeg", file_size: 10 });
      return new Response(new Uint8Array([1, 2, 3]));
    };
    const r = await downloadMedia(f, "123456", "TOK");
    expect(Array.from(r.bytes)).toEqual([1, 2, 3]);
    expect(r.mime).toBe("image/jpeg");
    expect((calls[1][1] as RequestInit).redirect).toBe("error");
    expect(((calls[1][1] as RequestInit).headers as Record<string, string>).Authorization).toBe("Bearer TOK");
    const bad = (meta: Record<string, unknown>): FetchLike => async () => res(200, meta);
    await expect(downloadMedia(bad({ url: "https://evil.com/x", mime_type: "image/jpeg", file_size: 1 }), "123456", "T")).rejects.toThrow();
    await expect(downloadMedia(bad({ url: "https://lookaside.fbsbx.com/x", mime_type: "application/x-msdownload", file_size: 1 }), "123456", "T")).rejects.toThrow();
    await expect(downloadMedia(bad({ url: "https://lookaside.fbsbx.com/x", mime_type: "image/png", file_size: 99_000_000 }), "123456", "T")).rejects.toThrow();
    await expect(downloadMedia(bad({}), "../../etc", "T")).rejects.toThrow();
  });
});

describe("ações da tela (handleAdmin)", () => {
  function admin(over: Partial<AdminDeps> = {}) {
    const rows: PrepareRow[] = [{ outbox_id: OB, message_id: MSG, status: "pending", duplicate: false }];
    const prepare = vi.fn(async () => rows);
    const claim = vi.fn(async () => ({ id: OB, clinic_id: CLINIC, kind: "text" as const, payload: { text: "Olá" }, to: "5541999998888", message_id: MSG }));
    const finish = vi.fn(async () => undefined);
    const d: AdminDeps = {
      fetchImpl: async (u) => {
        if (u.includes("message_templates")) return res(200, { data: [{ name: "boas_vindas", status: "APPROVED", language: "pt_BR", components: [{ type: "BODY", text: "Olá {{nome}}!" }] }] });
        if (u.includes("/phone_numbers")) return res(200, { data: [{ id: "PID_A" }] });
        if (u.includes("PID_A?fields")) return res(200, { display_phone_number: "+55 41 3000-0000", verified_name: "Clínica A", quality_rating: "GREEN", status: "CONNECTED" });
        return res(200, { messages: [{ id: "wamid.SENT" }] });
      },
      esEnv: () => ({ appId: null, appSecret: null, configId: null }), saveConnection: async () => undefined,
      checkAccess: async () => undefined, secrets: async () => SEC, applyCheck: vi.fn(async () => undefined), prepare, retry: vi.fn(async () => OB), pending: async () => [OB],
      dispatch: { claim, finish, secrets: async () => SEC },
      mediaRef: async () => ({ clinic_id: CLINIC, lead_id: LEAD, media_id: "123456", media_mime: "image/jpeg", media_path: null, media_state: "pending", direction: "in" }),
      media: { token: async () => "TOK", upload: vi.fn(async () => undefined), markStored: vi.fn(async () => undefined) },
      signedUrl: async (p) => `https://signed.example/${p}?t=1`,
      ...over,
    };
    return { d, prepare, claim, finish };
  }
  const send = (extra: Record<string, unknown> = {}) => ({ action: "send", clinic_id: CLINIC, lead_id: LEAD, request_id: REQ, kind: "text", text: "Olá, tudo bem?", ...extra });

  it("texto: prepara na fila (com as peças) e despacha uma vez", async () => {
    const { d, prepare, claim } = admin();
    const r = await handleAdmin(send(), d);
    expect(r.status).toBe(200);
    expect(prepare).toHaveBeenCalledWith(expect.objectContaining({ kind: "text", parts: ["Olá, tudo bem?"], requestId: REQ }));
    expect(claim).toHaveBeenCalledTimes(1);
    expect((r.body.results as Array<{ outcome: string }>)[0].outcome).toBe("sent");
  });
  it("texto de 9000 caracteres vira 3 peças na fila", async () => {
    const { d, prepare } = admin();
    await handleAdmin(send({ text: `${"a".repeat(4000)} ${"b".repeat(4000)} ${"c".repeat(1000)}` }), d);
    expect((prepare.mock.calls[0][0] as { parts: string[] }).parts).toHaveLength(3);
  });
  it("mesmo request_id de novo: o banco devolve 'sent', nada é despachado outra vez", async () => {
    const { d, claim } = admin({ prepare: async () => [{ outbox_id: OB, message_id: MSG, status: "sent", duplicate: true }] });
    const r = await handleAdmin(send(), d);
    expect(r.body).toMatchObject({ duplicate: true, results: [] });
    expect(claim).not.toHaveBeenCalled();
  });
  it("sem papel, sem plano ou fora da janela: o motivo do banco vira o código e o status certo", async () => {
    const cases: Array<[string, number]> = [["WA_FORBIDDEN", 403], ["WA_PLAN_REQUIRED", 403], ["WA_ADMIN_ONLY", 403], ["WA_WINDOW_CLOSED", 409], ["WA_NOT_CONNECTED", 409]];
    for (const [hint, status] of cases) {
      const r = await handleAdmin(send(), admin({ checkAccess: async () => { throw new DbError(hint); } }).d);
      expect(r).toEqual({ status, body: { error: hint } });
    }
    const w = await handleAdmin(send(), admin({ prepare: async () => { throw new DbError("WA_WINDOW_CLOSED"); } }).d);
    expect(w).toEqual({ status: 409, body: { error: "WA_WINDOW_CLOSED" } });
  });
  it("sem acesso, nada é lido nem enviado (Financeiro/Estoque)", async () => {
    const { d, prepare, claim } = admin({ checkAccess: async () => { throw new DbError("WA_FORBIDDEN"); } });
    for (const a of [send(), { action: "templates", clinic_id: CLINIC }, { action: "check", clinic_id: CLINIC }, { action: "flush", clinic_id: CLINIC }]) {
      expect((await handleAdmin(a, d)).status).toBe(403);
    }
    expect(prepare).not.toHaveBeenCalled();
    expect(claim).not.toHaveBeenCalled();
  });
  it("modelo: confere na Meta que está aprovado, exige todas as variáveis e guarda o texto montado", async () => {
    const { d, prepare } = admin();
    const tpl = { name: "boas_vindas", language: "pt_BR", values: { nome: "Ana" } };
    expect((await handleAdmin(send({ kind: "template", text: undefined, template: tpl }), d)).status).toBe(200);
    expect(prepare).toHaveBeenCalledWith(expect.objectContaining({ kind: "template", template: expect.objectContaining({ name: "boas_vindas", rendered: "Olá Ana!", values: { nome: "Ana" } }) }));
    expect((await handleAdmin(send({ kind: "template", template: { ...tpl, values: {} } }), d)).body).toMatchObject({ error: "WA_TEMPLATE_VALUES" });
    expect((await handleAdmin(send({ kind: "template", template: { name: "outro", language: "pt_BR", values: {} } }), d)).body).toMatchObject({ error: "WA_TEMPLATE_NOT_APPROVED" });
  });
  it("lista de modelos: só aprovados e sem token na resposta", async () => {
    const r = await handleAdmin({ action: "templates", clinic_id: CLINIC }, admin().d);
    expect(r.status).toBe(200);
    expect(r.body.templates).toEqual([{ name: "boas_vindas", language: "pt_BR", category: null, body: "Olá {{nome}}!", variables: [{ key: "nome", named: true, index: 0 }] }]);
    expect(JSON.stringify(r.body)).not.toContain(SEC.access_token as string);
  });
  it("Conferir na Meta: lê o número, confere a conta e grava o status; erro de token vira texto simples", async () => {
    const a = admin();
    const ok = await handleAdmin({ action: "check", clinic_id: CLINIC }, a.d);
    expect(ok.body).toMatchObject({ connected: true, display_phone: "+55 41 3000-0000", verified_name: "Clínica A", quality: "GREEN" });
    expect(a.d.applyCheck).toHaveBeenCalledWith(CLINIC, true, "+55 41 3000-0000", "Clínica A", "GREEN", null);
    const bad = admin({ fetchImpl: async () => res(401, { error: { code: 190, message: "expired" } }) });
    const r = await handleAdmin({ action: "check", clinic_id: CLINIC }, bad.d);
    expect(r.body).toMatchObject({ connected: false });
    expect(String(r.body.error)).toContain("token");
    expect(bad.d.applyCheck).toHaveBeenCalledWith(CLINIC, false, null, null, null, expect.stringContaining("token"));
    const other = admin({ fetchImpl: async (u) => (u.includes("/phone_numbers") ? res(200, { data: [{ id: "OUTRO" }] }) : res(200, { display_phone_number: "1", verified_name: "x" })) });
    expect((await handleAdmin({ action: "check", clinic_id: CLINIC }, other.d)).body).toMatchObject({ connected: false, error: expect.stringContaining("WABA") });
    const empty = admin({ secrets: async () => ({ ...SEC, access_token: null }) });
    expect((await handleAdmin({ action: "check", clinic_id: CLINIC }, empty.d)).body).toMatchObject({ error: "WA_INCOMPLETE" });
  });
  it("mídia: baixa na primeira vez, guarda no bucket privado e devolve link temporário; segunda vez só assina", async () => {
    const a = admin({ fetchImpl: async (u) => (u.includes("graph.facebook.com") ? res(200, { url: "https://lookaside.fbsbx.com/m", mime_type: "image/jpeg", file_size: 3 }) : new Response(new Uint8Array([9, 9, 9]))) });
    const r = await handleAdmin({ action: "media", message_id: MSG }, a.d);
    expect(r.status).toBe(200);
    expect(a.d.media.upload).toHaveBeenCalledWith(`${CLINIC}/${LEAD}/${MSG}.jpg`, expect.any(Uint8Array), "image/jpeg");
    expect(a.d.media.markStored).toHaveBeenCalledWith(MSG, `${CLINIC}/${LEAD}/${MSG}.jpg`, true);
    expect(String(r.body.url)).toContain("signed.example");
    const stored = admin({ mediaRef: async () => ({ clinic_id: CLINIC, lead_id: LEAD, media_id: "1", media_mime: "image/jpeg", media_path: "p/x.jpg", media_state: "stored", direction: "in" }) });
    await handleAdmin({ action: "media", message_id: MSG }, stored.d);
    expect(stored.d.media.upload).not.toHaveBeenCalled();
    const denied = admin({ mediaRef: async () => { throw new DbError("WA_FORBIDDEN"); } });
    expect((await handleAdmin({ action: "media", message_id: MSG }, denied.d)).status).toBe(403);
  });
  it("entradas inválidas são recusadas", async () => {
    const { d } = admin();
    expect((await handleAdmin({ action: "send", clinic_id: "x" }, d)).status).toBe(422);
    expect((await handleAdmin({ action: "send", clinic_id: CLINIC, lead_id: "x", request_id: REQ }, d)).status).toBe(422);
    expect((await handleAdmin({ action: "xyz", clinic_id: CLINIC }, d)).status).toBe(422);
    expect((await handleAdmin(send({ text: "   " }), d)).body).toMatchObject({ error: "WA_BAD_TEXT" });
    expect((await handleAdmin(null, d)).status).toBe(422);
  });
  it("reenvio de falha definitiva volta à fila e despacha", async () => {
    const a = admin();
    const r = await handleAdmin({ action: "retry", clinic_id: CLINIC, message_id: MSG }, a.d);
    expect(r.status).toBe(200);
    expect(a.d.retry).toHaveBeenCalledWith(CLINIC, MSG);
    const notRetry = admin({ retry: async () => { throw new DbError("WA_NOT_RETRYABLE"); } });
    expect((await handleAdmin({ action: "retry", clinic_id: CLINIC, message_id: MSG }, notRetry.d)).status).toBe(409);
  });
});
