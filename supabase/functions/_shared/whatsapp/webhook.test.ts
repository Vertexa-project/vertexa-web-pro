// Webhook do WhatsApp (Quadro #2577): verificação, assinatura, dono do número, dedupe, status, mídia. Sem rede e sem banco: dependências injetadas.
import { describe, expect, it, vi } from "vitest";

import { parseWebhook, type EchoMessage, type InboundMessage, type StatusEvent } from "./payload.ts";
import { hmacSha256Hex, verifySignature } from "./signature.ts";
import { handleWebhook, type IngestResult, type WebhookDeps } from "./webhook.ts";

const SECRET = "app-secret-de-teste-1234567890";
const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));
const sign = async (body: Uint8Array, secret = SECRET) => `sha256=${await hmacSha256Hex(secret, body)}`;

function envelope(opts: { pid?: string; messages?: unknown[]; statuses?: unknown[]; contacts?: unknown[] } = {}) {
  return {
    object: "whatsapp_business_account",
    entry: [{ id: "WABA1", changes: [{ field: "messages", value: {
      messaging_product: "whatsapp", metadata: { display_phone_number: "554130000000", phone_number_id: opts.pid ?? "PID_A" },
      contacts: opts.contacts ?? [{ wa_id: "5541999998888", profile: { name: "Maria" } }],
      messages: opts.messages ?? [], statuses: opts.statuses ?? [],
    } }] }],
  };
}
const textMsg = (id: string, extra: Record<string, unknown> = {}) => ({ from: "5541999998888", id, timestamp: "1765360000", type: "text", text: { body: "Oi" }, ...extra });

/** Banco de mentira que reproduz só o contrato do dedupe por wamid (a prova real do banco está em scripts/c2577-proof.sql). */
function makeDeps(over: Partial<WebhookDeps> = {}) {
  const seen = new Set<string>();
  const ingested: InboundMessage[] = [];
  const statuses: StatusEvent[] = [];
  const echoes: EchoMessage[] = [];
  const deps: WebhookDeps = {
    verifyTokenOk: async (t) => t === "TOKEN_DA_CLINICA_A_0123456789",
    anySecret: async () => true,
    resolvePhone: async (pid) => (pid === "PID_A" ? { clinicId: "clinic-a", appSecret: SECRET, entitled: true } : pid === "PID_NOSECRET" ? { clinicId: "clinic-c", appSecret: null, entitled: true } : null),
    ingest: vi.fn(async (e: InboundMessage): Promise<IngestResult> => {
      if (seen.has(e.wamid)) return { duplicate: true };
      seen.add(e.wamid); ingested.push(e);
      return { inserted: true, clinic_id: "clinic-a", lead_id: "lead-1", message_id: `msg-${e.wamid}`, media_pending: Boolean(e.mediaId) };
    }),
    ingestEcho: vi.fn(async (e: EchoMessage): Promise<IngestResult> => {
      if (seen.has(e.wamid)) return { duplicate: true };
      seen.add(e.wamid); echoes.push(e);
      return { inserted: true, clinic_id: "clinic-a", lead_id: "lead-1", message_id: `msg-${e.wamid}`, media_pending: Boolean(e.mediaId) };
    }),
    applyStatus: vi.fn(async (e: StatusEvent) => { statuses.push(e); }),
    afterIngest: vi.fn(),
    ...over,
  };
  return { deps, ingested, statuses, echoes };
}
const post = async (o: unknown, deps: WebhookDeps, secret = SECRET) => {
  const body = enc(o);
  return handleWebhook({ method: "POST", url: "https://x/functions/v1/whatsapp-webhook", signature: await sign(body, secret), body }, deps);
};

describe("GET de verificação", () => {
  const get = (q: string, deps: WebhookDeps) => handleWebhook({ method: "GET", url: `https://x/w?${q}`, signature: null, body: new Uint8Array() }, deps);
  it("token certo devolve o challenge em texto", async () => {
    const r = await get("hub.mode=subscribe&hub.verify_token=TOKEN_DA_CLINICA_A_0123456789&hub.challenge=12345", makeDeps().deps);
    expect(r.status).toBe(200);
    expect(r.body).toBe("12345");
    expect(r.contentType).toBe("text/plain");
  });
  it("token errado = 403", async () => {
    expect((await get("hub.mode=subscribe&hub.verify_token=errado&hub.challenge=1", makeDeps().deps)).status).toBe(403);
  });
  it("sem token, sem challenge ou modo diferente = 403", async () => {
    const { deps } = makeDeps();
    expect((await get("hub.mode=subscribe&hub.challenge=1", deps)).status).toBe(403);
    expect((await get("hub.mode=subscribe&hub.verify_token=TOKEN_DA_CLINICA_A_0123456789", deps)).status).toBe(403);
    expect((await get("hub.mode=unsubscribe&hub.verify_token=TOKEN_DA_CLINICA_A_0123456789&hub.challenge=1", deps)).status).toBe(403);
  });
  it("outros métodos = 405", async () => {
    expect((await handleWebhook({ method: "PUT", url: "https://x/w", signature: null, body: new Uint8Array() }, makeDeps().deps)).status).toBe(405);
  });
});

describe("POST: segredo, assinatura e dono do número", () => {
  it("sem nenhum App Secret em nenhuma clínica = 503 e nada é lido", async () => {
    const { deps } = makeDeps({ anySecret: async () => false });
    const r = await post(envelope({ messages: [textMsg("w1")] }), deps);
    expect(r.status).toBe(503);
    expect(deps.ingest).not.toHaveBeenCalled();
  });
  it("clínica conhecida sem App Secret = 503", async () => {
    const { deps } = makeDeps();
    expect((await post(envelope({ pid: "PID_NOSECRET", messages: [textMsg("w1")] }), deps)).status).toBe(503);
    expect(deps.ingest).not.toHaveBeenCalled();
  });
  it("número desconhecido: 200 e descartado, sem gravar", async () => {
    const { deps } = makeDeps();
    const r = await post(envelope({ pid: "PID_FORA", messages: [textMsg("w1")] }), deps);
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual({ ignored: "unknown_number" });
    expect(deps.ingest).not.toHaveBeenCalled();
    expect(deps.applyStatus).not.toHaveBeenCalled();
  });
  it("assinatura de outro segredo = 401 e nada é gravado", async () => {
    const { deps } = makeDeps();
    const r = await post(envelope({ messages: [textMsg("w1")] }), deps, "outro-segredo-qualquer-0000");
    expect(r.status).toBe(401);
    expect(deps.ingest).not.toHaveBeenCalled();
  });
  it("sem cabeçalho de assinatura = 401", async () => {
    const { deps } = makeDeps();
    const r = await handleWebhook({ method: "POST", url: "https://x/w", signature: null, body: enc(envelope({ messages: [textMsg("w1")] })) }, deps);
    expect(r.status).toBe(401);
  });
  it("corpo adulterado depois de assinar = 401", async () => {
    const { deps } = makeDeps();
    const body = enc(envelope({ messages: [textMsg("w1")] }));
    const sig = await sign(body);
    const tampered = enc(envelope({ messages: [textMsg("w1", { text: { body: "outro" } })] }));
    expect((await handleWebhook({ method: "POST", url: "https://x/w", signature: sig, body: tampered }, deps)).status).toBe(401);
    expect(deps.ingest).not.toHaveBeenCalled();
  });
  it("JSON quebrado e corpo que não é da Meta = 400; corpo gigante = 413", async () => {
    const { deps } = makeDeps();
    expect((await handleWebhook({ method: "POST", url: "https://x/w", signature: "sha256=" + "0".repeat(64), body: new TextEncoder().encode("{nao") }, deps)).status).toBe(400);
    expect((await post({ object: "page", entry: [] }, deps)).status).toBe(400);
    const big = new Uint8Array(1_000_001);
    expect((await handleWebhook({ method: "POST", url: "https://x/w", signature: null, body: big }, deps)).status).toBe(413);
  });
  it("envelope misto: um número bom e um com assinatura que não bate = nada é gravado", async () => {
    const { deps } = makeDeps({ resolvePhone: async (pid) => ({ clinicId: pid, appSecret: pid === "PID_A" ? SECRET : "segredo-da-outra-clinica-9999", entitled: true }) });
    const o = envelope({ messages: [textMsg("w1")] });
    (o.entry[0].changes as unknown[]).push({ field: "messages", value: { metadata: { phone_number_id: "PID_B" }, messages: [textMsg("w2")] } });
    expect((await post(o, deps)).status).toBe(401);
    expect(deps.ingest).not.toHaveBeenCalled();
  });
  it("clínica fora do plano: recebe 200 mas não grava", async () => {
    const { deps } = makeDeps({ resolvePhone: async () => ({ clinicId: "clinic-a", appSecret: SECRET, entitled: false }) });
    const r = await post(envelope({ messages: [textMsg("w1")] }), deps);
    expect(r.status).toBe(200);
    expect(deps.ingest).not.toHaveBeenCalled();
  });
});

describe("POST: gravação", () => {
  it("mensagem válida é gravada com nome do perfil e horário", async () => {
    const { deps, ingested } = makeDeps();
    const r = await post(envelope({ messages: [textMsg("wamid.A")] }), deps);
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toMatchObject({ messages: 1, duplicates: 0 });
    expect(ingested[0]).toMatchObject({ wamid: "wamid.A", from: "5541999998888", profileName: "Maria", type: "text", body: "Oi", phoneNumberId: "PID_A" });
    expect(ingested[0].ts.toISOString()).toBe(new Date(1765360000 * 1000).toISOString());
  });
  it("reentrega do mesmo wamid não grava de novo nem baixa a mídia de novo", async () => {
    const { deps, ingested } = makeDeps();
    const o = envelope({ messages: [textMsg("wamid.IMG", { type: "image", text: undefined, image: { id: "12345678", mime_type: "image/jpeg", caption: "receita" } })] });
    const r1 = await post(o, deps);
    const r2 = await post(o, deps);
    expect(JSON.parse(r1.body)).toMatchObject({ messages: 1, duplicates: 0 });
    expect(JSON.parse(r2.body)).toMatchObject({ messages: 0, duplicates: 1 });
    expect(ingested).toHaveLength(1);
    expect(deps.afterIngest).toHaveBeenCalledTimes(1);
    expect(ingested[0]).toMatchObject({ mediaId: "12345678", mime: "image/jpeg", body: "receita" });
  });
  it("duas mensagens no mesmo envelope, uma já vista: só a nova conta", async () => {
    const { deps } = makeDeps();
    await post(envelope({ messages: [textMsg("w1")] }), deps);
    const r = await post(envelope({ messages: [textMsg("w1"), textMsg("w2")] }), deps);
    expect(JSON.parse(r.body)).toMatchObject({ messages: 1, duplicates: 1 });
  });
  it("status sent/delivered/read/failed seguem para o banco na ordem em que chegam (o banco não deixa regredir)", async () => {
    const { deps, statuses } = makeDeps();
    const st = (status: string, ts: string, extra: Record<string, unknown> = {}) => ({ id: "wamid.OUT", status, timestamp: ts, recipient_id: "5541999998888", ...extra });
    const r = await post(envelope({ statuses: [st("read", "1765360300"), st("delivered", "1765360200"), st("sent", "1765360100"), st("failed", "1765360400", { errors: [{ code: 131026, title: "Message undeliverable" }] })] }), deps);
    expect(JSON.parse(r.body)).toMatchObject({ statuses: 4 });
    expect(statuses.map((s) => s.status)).toEqual(["read", "delivered", "sent", "failed"]);
    expect(statuses[3].error).toBe("131026 · Message undeliverable");
    expect(statuses[0].error).toBeNull();
  });
  it("falha do banco devolve 500 (a Meta reenvia; o wamid evita duplicar)", async () => {
    const { deps } = makeDeps({ ingest: async () => { throw new Error("db"); } });
    await expect(post(envelope({ messages: [textMsg("w1")] }), deps)).rejects.toThrow();
  });
});

describe("assinatura e leitura do corpo", () => {
  it("verifySignature exige sha256= + 64 hex e o corpo cru exato", async () => {
    const body = enc({ a: 1 });
    const good = await sign(body);
    expect(await verifySignature(body, good, SECRET)).toBe(true);
    expect(await verifySignature(body, good.toUpperCase().replace("SHA256=", "sha256="), SECRET)).toBe(true);
    expect(await verifySignature(body, good, "x" + SECRET)).toBe(false);
    expect(await verifySignature(body, good.slice(0, -2), SECRET)).toBe(false);
    expect(await verifySignature(body, "md5=abc", SECRET)).toBe(false);
    expect(await verifySignature(body, null, SECRET)).toBe(false);
    expect(await verifySignature(body, good, null)).toBe(false);
  });
  it("tipos de mensagem: texto, mídia, botão, localização; reação é ignorada; número do perfil", () => {
    const p = parseWebhook(envelope({ messages: [
      textMsg("a"),
      { from: "5541999998888", id: "b", timestamp: "1765360000", type: "audio", audio: { id: "999990", mime_type: "audio/ogg; codecs=opus" } },
      { from: "5541999998888", id: "c", timestamp: "1765360000", type: "document", document: { id: "999991", mime_type: "application/pdf", filename: "exame.pdf", caption: "exame" } },
      { from: "5541999998888", id: "d", timestamp: "1765360000", type: "interactive", interactive: { button_reply: { title: "Quero agendar" } } },
      { from: "5541999998888", id: "e", timestamp: "1765360000", type: "reaction", reaction: { emoji: "👍" } },
      { from: "5541999998888", id: "f", timestamp: "1765360000", type: "location", location: { latitude: -23.5, longitude: -46.6, name: "Clínica" } },
      { from: "5541999998888", id: "g", timestamp: "1765360000", type: "order", order: {} },
    ] }));
    expect(p.valid).toBe(true);
    const by = Object.fromEntries(p.events.map((e) => [e.kind === "message" ? e.wamid : e.wamid, e]));
    expect(Object.keys(by)).toEqual(["a", "b", "c", "d", "f", "g"]);
    expect(by.b).toMatchObject({ type: "audio", mediaId: "999990", mime: "audio/ogg; codecs=opus" });
    expect(by.c).toMatchObject({ type: "document", filename: "exame.pdf", body: "exame" });
    expect(by.d).toMatchObject({ body: "Quero agendar" });
    expect((by.f as InboundMessage).body).toContain("Localização");
    expect((by.g as InboundMessage).body).toContain("não suportada");
  });
  it("sem phone_number_id o envelope é inválido", () => {
    expect(parseWebhook({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { messages: [] } }] }] }).valid).toBe(false);
  });
});

// ───────── Coexistência: o que a clínica escreve pelo app do celular chega em smb_message_echoes
function echoEnvelope(echoes: unknown[], field = "smb_message_echoes", pid = "PID_A") {
  return { object: "whatsapp_business_account", entry: [{ id: "WABA1", changes: [{ field, value: {
    messaging_product: "whatsapp", metadata: { display_phone_number: "559286342828", phone_number_id: pid }, message_echoes: echoes,
  } }] }] };
}
const echoMsg = (id: string, extra: Record<string, unknown> = {}) => ({ from: "559286342828", to: "5541999998888", id, timestamp: "1765360100", type: "text", text: { body: "Olá, aqui é a clínica" }, ...extra });

describe("coexistência: smb_message_echoes", () => {
  it("o parser lê eco de texto e de mídia (legenda + media id)", () => {
    const p = parseWebhook(echoEnvelope([echoMsg("wamid.E1"), echoMsg("wamid.E2", { type: "image", text: undefined, image: { id: "MEDIA99999", mime_type: "image/jpeg", caption: "receita" } })]));
    expect(p.phoneNumberIds).toEqual(["PID_A"]);
    expect(p.events[0]).toMatchObject({ kind: "echo", phoneNumberId: "PID_A", wamid: "wamid.E1", to: "5541999998888", type: "text", body: "Olá, aqui é a clínica", mediaId: null });
    expect(p.events[1]).toMatchObject({ kind: "echo", type: "image", body: "receita", mediaId: "MEDIA99999", mime: "image/jpeg" });
    expect((p.events[0] as EchoMessage).ts.toISOString()).toBe(new Date(1765360100 * 1000).toISOString());
  });
  it("eco gravado: 200, uma saída, sem passar pelo caminho de entrada nem de status", async () => {
    const { deps, echoes } = makeDeps();
    const r = await post(echoEnvelope([echoMsg("wamid.E1")]), deps);
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toMatchObject({ echoes: 1, messages: 0, duplicates: 0 });
    expect(echoes[0]).toMatchObject({ wamid: "wamid.E1", to: "5541999998888" });
    expect(deps.ingest).not.toHaveBeenCalled();
    expect(deps.afterIngest).toHaveBeenCalledTimes(1);
  });
  it("eco duplicado (reentrega da Meta): conta como duplicado e não grava outra vez", async () => {
    const { deps, echoes } = makeDeps();
    await post(echoEnvelope([echoMsg("wamid.E1")]), deps);
    const r = await post(echoEnvelope([echoMsg("wamid.E1")]), deps);
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toMatchObject({ echoes: 0, duplicates: 1 });
    expect(echoes).toHaveLength(1);
  });
  it("eco com assinatura errada = 401 e nada é gravado", async () => {
    const { deps } = makeDeps();
    expect((await post(echoEnvelope([echoMsg("wamid.E1")]), deps, "outro-segredo-qualquer-0000")).status).toBe(401);
    expect(deps.ingestEcho).not.toHaveBeenCalled();
  });
  it("clínica fora do plano ou número desconhecido: 200 e nada gravado", async () => {
    const { deps } = makeDeps({ resolvePhone: async () => ({ clinicId: "clinic-a", appSecret: SECRET, entitled: false }) });
    expect((await post(echoEnvelope([echoMsg("wamid.E1")]), deps)).status).toBe(200);
    expect(deps.ingestEcho).not.toHaveBeenCalled();
    const o = makeDeps();
    expect((await post(echoEnvelope([echoMsg("wamid.E1")], "smb_message_echoes", "PID_FORA"), o.deps)).status).toBe(200);
    expect(o.deps.ingestEcho).not.toHaveBeenCalled();
  });
  it("history, smb_app_state_sync e account_update: 200 e ignorados, sem importar nada", async () => {
    for (const field of ["history", "smb_app_state_sync", "account_update"]) {
      const { deps } = makeDeps();
      const r = await post(echoEnvelope([echoMsg("wamid.H1")], field), deps);
      expect(r.status).toBe(200);
      expect(deps.ingest).not.toHaveBeenCalled();
      expect(deps.ingestEcho).not.toHaveBeenCalled();
      expect(deps.applyStatus).not.toHaveBeenCalled();
    }
    // account_update real não traz metadata nenhum
    const { deps } = makeDeps();
    const body = { object: "whatsapp_business_account", entry: [{ id: "W", changes: [{ field: "account_update", value: { event: "PARTNER_ADDED" } }] }] };
    expect((await post(body, deps)).status).toBe(200);
  });
  it("history junto de eco no mesmo envelope: só o eco é gravado", async () => {
    const { deps, echoes } = makeDeps();
    const o = echoEnvelope([echoMsg("wamid.E1")]);
    (o.entry[0].changes as unknown[]).push({ field: "history", value: { metadata: { phone_number_id: "PID_A" }, history: [{ threads: [] }] } });
    expect((await post(o, deps)).status).toBe(200);
    expect(echoes).toHaveLength(1);
  });
  it("eco de reação ou sem destino/wamid é ignorado", () => {
    const p = parseWebhook(echoEnvelope([echoMsg("wamid.R", { type: "reaction" }), echoMsg("", {}), echoMsg("wamid.N", { to: undefined })]));
    expect(p.events).toHaveLength(0);
  });
});
