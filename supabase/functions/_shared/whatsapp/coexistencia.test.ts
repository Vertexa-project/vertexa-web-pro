// Coexistência (Quadro #2577): es_config / es_complete da função whatsapp-admin. Sem rede e sem banco: tudo injetado.
import { describe, expect, it, vi } from "vitest";

import { DbError, handleAdmin, type AdminDeps, type EsEnv } from "./admin.ts";
import type { FetchLike } from "./graph.ts";

const CLINIC = "11111111-1111-4111-8111-111111111111";
const ENV: EsEnv = { appId: "1140599082313568", appSecret: "SEGREDO_DA_PLATAFORMA_ABCDEF123456", configId: "999000111222" };
const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const COMPLETE = { action: "es_complete", clinic_id: CLINIC, code: "AQBcodeDoPopup1234567890", waba_id: "257700000009999", phone_number_id: "257700000000001" };

function make(over: Partial<AdminDeps> = {}, fetchImpl?: FetchLike) {
  const calls: Array<{ url: string; method: string; auth: string | null }> = [];
  const f: FetchLike = fetchImpl ?? (async (u, init) => {
    calls.push({ url: u, method: init?.method ?? "GET", auth: ((init?.headers ?? {}) as Record<string, string>).Authorization ?? null });
    if (u.includes("oauth/access_token")) return res(200, { access_token: "TOKEN_DE_NEGOCIO_DA_CLINICA_123456" });
    if (u.includes("/subscribed_apps")) return res(200, { success: true });
    if (u.includes("/phone_numbers")) return res(200, { data: [{ id: "257700000000001" }] });
    if (u.includes("257700000000001?fields")) return res(200, { display_phone_number: "+55 92 98634-2828", verified_name: "Clínica da Dra. Juliana", quality_rating: "GREEN", is_on_biz_app: true, platform_type: "CLOUD_API" });
    return res(404, { error: { code: 100, message: "x" } });
  });
  const saveConnection = vi.fn(async () => undefined);
  const applyCheck = vi.fn(async () => undefined);
  const d = {
    fetchImpl: f, esEnv: () => ENV, saveConnection, applyCheck, checkAccess: vi.fn(async () => undefined),
    secrets: async () => null, prepare: async () => [], retry: async () => "", pending: async () => [],
    dispatch: { claim: async () => null, finish: async () => undefined, secrets: async () => null },
    mediaRef: async () => { throw new Error("no"); }, media: { token: async () => null, upload: async () => undefined, markStored: async () => undefined },
    signedUrl: async () => "", ...over,
  } as AdminDeps;
  return { d, calls, saveConnection, applyCheck };
}

describe("es_config", () => {
  it("com os 3 segredos: liga e devolve só app_id e config_id (nunca o secret)", async () => {
    const r = await handleAdmin({ action: "es_config", clinic_id: CLINIC }, make().d);
    expect(r).toEqual({ status: 200, body: { enabled: true, app_id: ENV.appId, config_id: ENV.configId } });
    expect(JSON.stringify(r.body)).not.toContain(ENV.appSecret as string);
  });
  it("falta qualquer um dos 3: desligado e sem expor nada", async () => {
    for (const k of ["appId", "appSecret", "configId"] as const) {
      const r = await handleAdmin({ action: "es_config", clinic_id: CLINIC }, make({ esEnv: () => ({ ...ENV, [k]: null }) }).d);
      expect(r.body).toEqual({ enabled: false, app_id: null, config_id: null });
    }
  });
  it("só admin da clínica com plano (checkAccess admin=true); recepção/sem plano é barrado", async () => {
    const m = make();
    await handleAdmin({ action: "es_config", clinic_id: CLINIC }, m.d);
    expect(m.d.checkAccess).toHaveBeenCalledWith(CLINIC, true);
    expect((await handleAdmin({ action: "es_config", clinic_id: CLINIC }, make({ checkAccess: async () => { throw new DbError("WA_ADMIN_ONLY"); } }).d)).status).toBe(403);
    expect((await handleAdmin({ action: "es_config", clinic_id: CLINIC }, make({ checkAccess: async () => { throw new DbError("WA_PLAN_REQUIRED"); } }).d)).status).toBe(403);
  });
});

describe("es_complete", () => {
  it("troca o code, inscreve o app, lê o número, grava como o usuário e confere; NÃO chama /register", async () => {
    const m = make();
    const r = await handleAdmin(COMPLETE, m.d);
    expect(r).toEqual({ status: 200, body: { connected: true, display_phone: "+55 92 98634-2828", verified_name: "Clínica da Dra. Juliana", coexistence: true } });
    expect(m.calls[0].url).toContain("/v23.0/oauth/access_token?");
    expect(m.calls[0].url).toContain("client_id=1140599082313568");
    expect(m.calls[0].url).toContain("code=AQBcodeDoPopup1234567890");
    const sub = m.calls.find((c) => c.url.includes("/subscribed_apps"));
    expect(sub).toMatchObject({ method: "POST", auth: "Bearer TOKEN_DE_NEGOCIO_DA_CLINICA_123456" });
    expect(m.calls.some((c) => c.url.includes("/register"))).toBe(false);
    expect(m.saveConnection).toHaveBeenCalledWith({ clinicId: CLINIC, phoneNumberId: "257700000000001", wabaId: "257700000009999", appSecret: ENV.appSecret, accessToken: "TOKEN_DE_NEGOCIO_DA_CLINICA_123456" });
    expect(m.applyCheck).toHaveBeenCalledWith(CLINIC, true, "+55 92 98634-2828", "Clínica da Dra. Juliana", "GREEN", null);
    expect(JSON.stringify(r.body)).not.toContain("TOKEN_DE_NEGOCIO");
  });
  it("número que não está no app do celular: coexistence=false", async () => {
    const f: FetchLike = async (u) => (u.includes("oauth") ? res(200, { access_token: "TOKEN_DE_NEGOCIO_DA_CLINICA_123456" }) : u.includes("subscribed_apps") ? res(200, { success: true }) : u.includes("/phone_numbers") ? res(200, { data: [{ id: "257700000000001" }] }) : res(200, { display_phone_number: "+55 41 3000-0000", verified_name: "X" }));
    expect((await handleAdmin(COMPLETE, make({}, f).d)).body).toMatchObject({ connected: true, coexistence: false });
  });
  it("troca recusada pela Meta: mensagem amigável, nada gravado, token da Meta não vaza", async () => {
    const m = make({}, async () => res(400, { error: { code: 100, message: "Invalid verification code format." } }));
    const r = await handleAdmin(COMPLETE, m.d);
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ error: "META_CODE_REJECTED" });
    expect(String(r.body.message)).toContain("tente de novo");
    expect(m.saveConnection).not.toHaveBeenCalled();
    expect(m.applyCheck).not.toHaveBeenCalled();
    expect(JSON.stringify(r.body)).not.toContain(ENV.appSecret as string);
  });
  it("Meta fora do ar na troca: 502 e nada gravado", async () => {
    const m = make({}, async () => res(503, {}));
    expect((await handleAdmin(COMPLETE, m.d)).status).toBe(502);
    expect(m.saveConnection).not.toHaveBeenCalled();
  });
  it("falha ao inscrever o app na WABA: erro amigável e nada gravado", async () => {
    const f: FetchLike = async (u) => (u.includes("oauth") ? res(200, { access_token: "TOKEN_DE_NEGOCIO_DA_CLINICA_123456" }) : res(403, { error: { code: 200, message: "perm" } }));
    const m = make({}, f);
    const r = await handleAdmin(COMPLETE, m.d);
    expect(r).toMatchObject({ status: 422, body: { error: "META_PERMISSION" } });
    expect(m.saveConnection).not.toHaveBeenCalled();
  });
  it("número que não pertence à WABA informada: 422 e nada gravado", async () => {
    const f: FetchLike = async (u) => (u.includes("oauth") ? res(200, { access_token: "TOKEN_DE_NEGOCIO_DA_CLINICA_123456" }) : u.includes("subscribed_apps") ? res(200, { success: true }) : u.includes("/phone_numbers") ? res(200, { data: [{ id: "OUTRO" }] }) : res(200, { display_phone_number: "1" }));
    const m = make({}, f);
    expect((await handleAdmin(COMPLETE, m.d)).body).toMatchObject({ error: "WA_PHONE_NOT_IN_WABA" });
    expect(m.saveConnection).not.toHaveBeenCalled();
  });
  describe("a Meta devolve só a conta (evento documentado da coexistência)", () => {
    const only = { ...COMPLETE, phone_number_id: null };
    const list = (data: unknown[], syncStatus = 200) => {
      const posts: string[] = [];
      const f: FetchLike = async (u, init) => {
        if (u.includes("oauth")) return res(200, { access_token: "TOKEN_DE_NEGOCIO_DA_CLINICA_123456" });
        if (u.includes("subscribed_apps")) return res(200, { success: true });
        if (u.includes("/phone_numbers")) return res(200, { data });
        if (u.includes("/smb_app_data")) { posts.push(`${u.split("/").at(-2)}:${JSON.parse(String(init?.body)).sync_type}`); return res(syncStatus, syncStatus === 200 ? { request_id: "1" } : { error: { code: 100 } }); }
        return res(200, { display_phone_number: "+55 92 98634-2828", verified_name: "Clínica", quality_rating: "GREEN", is_on_biz_app: true });
      };
      return { ...make({}, f), posts };
    };
    it("um número só: conecta com ele e pede a sincronização da Meta", async () => {
      const m = list([{ id: "257700000000001" }]);
      expect(await handleAdmin(only, m.d)).toMatchObject({ status: 200, body: { connected: true, coexistence: true } });
      expect(m.saveConnection).toHaveBeenCalledWith(expect.objectContaining({ phoneNumberId: "257700000000001", wabaId: "257700000009999" }));
      expect(m.posts).toEqual(["257700000000001:smb_app_state_sync", "257700000000001:history"]);
    });
    it("dois números: escolhe o que está no app do celular", async () => {
      const m = list([{ id: "257700000000002", is_on_biz_app: false }, { id: "257700000000003", is_on_biz_app: true }]);
      expect((await handleAdmin(only, m.d)).status).toBe(200);
      expect(m.saveConnection).toHaveBeenCalledWith(expect.objectContaining({ phoneNumberId: "257700000000003" }));
    });
    it("nenhum ou vários sem distinção: explica e não grava", async () => {
      for (const [data, error] of [[[], "WA_NO_PHONE"], [[{ id: "257700000000002" }, { id: "257700000000003" }], "WA_MANY_PHONES"]] as const) {
        const m = list([...data]);
        expect(await handleAdmin(only, m.d)).toMatchObject({ status: 422, body: { error } });
        expect(m.saveConnection).not.toHaveBeenCalled();
      }
    });
    it("sincronização recusada não derruba a conexão", async () => {
      expect((await handleAdmin(only, list([{ id: "257700000000001" }], 400).d)).body).toMatchObject({ connected: true });
    });
  });
  it("env ausente: 409 feature_disabled, sem falar com a Meta", async () => {
    const m = make({ esEnv: () => ({ ...ENV, configId: null }) });
    const r = await handleAdmin(COMPLETE, m.d);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ error: "feature_disabled" });
    expect(m.calls).toHaveLength(0);
  });
  it("não-admin ou fora do plano: barrado antes de qualquer chamada", async () => {
    for (const [hint, status] of [["WA_ADMIN_ONLY", 403], ["WA_FORBIDDEN", 403], ["WA_PLAN_REQUIRED", 403]] as const) {
      const m = make({ checkAccess: async () => { throw new DbError(hint); } });
      expect((await handleAdmin(COMPLETE, m.d)).status).toBe(status);
      expect(m.calls).toHaveLength(0);
    }
  });
  it("a gravação como o usuário também recusa (admin/plano no banco) e número já usado vira 409", async () => {
    const m = make({ saveConnection: async () => { throw new DbError("WA_PHONE_IN_USE"); } });
    expect((await handleAdmin(COMPLETE, m.d)).status).toBe(409);
    expect(m.applyCheck).not.toHaveBeenCalled();
  });
  it("formato inválido: 422 sem chamar a Meta", async () => {
    for (const bad of [{ code: "" }, { code: "curto" }, { code: "x y z 1234567890" }, { waba_id: "abc" }, { waba_id: "12" }, { phone_number_id: "1; drop" }, { phone_number_id: "" }, { code: 123 }]) {
      const m = make();
      const r = await handleAdmin({ ...COMPLETE, ...bad }, m.d);
      expect(r.status).toBe(422);
      expect(m.calls).toHaveLength(0);
    }
    expect((await handleAdmin({ ...COMPLETE, clinic_id: "x" }, make().d)).status).toBe(422);
  });
});
